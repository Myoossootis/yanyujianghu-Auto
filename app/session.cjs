const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { Device } = require("./adb.cjs");
const { roundTotal } = require("./training.cjs");
const Dungeons = require("./ui/dungeons.js");
const Schedule = require("./ui/schedule.js");
class Session {
  constructor({ profile, resume, cooldowns, port, emit, preview, device, scan }) {
    this.emit = emit;
    this.scan = scan;
    this.preview = preview;
    this.profile = {
      ...profile,
      queue: [...(profile.queue || [])].sort((a, b) => Number(!!a.loop) - Number(!!b.loop)),
    };
    this.deferred = {};
    this.resume = new Set(resume);
    this.cooldowns = { ...cooldowns };
    this.abort = new AbortController();
    this.device = device || new Device(port, this.abort.signal, undefined, profile.channel);
    this.pauseEpoch = 0;
    this.frameEpoch = -1;
    this.started = Date.now();
    this.working = 0;
    this.last = Date.now();
    this.tick = setInterval(() => {
      const now = Date.now();
      if (!this.paused && !this.question && !this.waiting) this.working += now - this.last;
      this.last = now;
      if (this.working > 1000 * 60 * (profile.timeout || 20))
        this.finish("failure", "单个点位执行超时，已停止");
    }, 1000);
  }
  async start() {
    try {
      const detected = await this.device.check();
      if (this.ended) return;
      if (this.device instanceof Device) {
        const dpi = this.profile.dpi || detected || 240;
        this.profile = { ...this.profile, dpi };
        this.emit({ type: "log", text: "已连接 MuMu · 屏幕密度 " + dpi + " DPI" });
      }
      if (!this.ended) this.launch();
    } catch (e) {
      this.finish("failure", e.message);
    }
  }
  launch() {
    const shared = new SharedArrayBuffer(8);
    this.flags = new Int32Array(shared);
    Atomics.store(this.flags, 0, this.paused ? 1 : 0);
    const worker = (this.worker = new Worker(path.join(__dirname, "worker.cjs"), {
      workerData: {
        profile: this.profile,
        resume: [...this.resume],
        cooldowns: this.cooldowns,
        deferred: this.deferred,
        shared,
        scan: this.scan,
      },
    }));
    worker.on("message", (msg) => {
      if (this.worker !== worker || this.ended) return;
      switch (msg.type) {
        case "rpc":
          this.pending = this.rpc(msg, worker);
          return;
        case "progress":
          this.waiting = false;
          this.working = 0;
          this.active = msg.name;
          break;
        case "cycleWait":
          this.active = null;
          this.waiting = true;
          this.working = 0;
          break;
        case "result":
          this.active = null;
          break;
        case "checkpoint":
          if (this.profile.pendingRound?.name === msg.name) delete this.profile.pendingRound;
          if (msg.name === "运镖" && !msg.point) delete this.profile.pendingEscort;
          this.resume.add(msg.checkpoint);
          if (msg.cd) this.cooldowns[msg.id] = msg.cd;
          break;
        case "end":
        case "failure":
          this.finish(msg.type, msg.text);
          return;
      }
      this.emit(msg);
    });
    worker.on("error", (e) => {
      if (worker === this.worker) this.finish("failure", e.message);
    });
    worker.on("exit", () => {
      if (worker === this.worker && !this.ended) this.finish("failure", "执行线程提前退出");
    });
  }
  async capture() {
    const frame = await this.device.frame();
    if (this.lastFrame && (frame.width !== this.lastFrame.width || frame.height !== this.lastFrame.height))
      throw Error("模拟器分辨率发生变化，请重新定位");
    return frame;
  }
  async rpc({ method, params }, worker) {
    if (this.ended || worker !== this.worker) return;
    try {
      let result;
      if (method === "frame") {
        // A capture started before or during a pause cannot authorize a later tap.
        const epoch = this.paused ? -1 : this.pauseEpoch;
        result = await this.capture();
        if (this.ended || worker !== this.worker) return;
        this.lastFrame = result;
        this.frameEpoch = epoch;
        if (!this.lastPreview || Date.now() - this.lastPreview > 1200) {
          this.preview(result);
          this.lastPreview = Date.now();
        }
      } else if (method === "role") {
        if (!this.scan || this.active || this.paused || this.frameEpoch !== this.pauseEpoch)
          throw Error("角色识别已中断，请重新识别");
        if (this.emit({ type: "role", info: params }) !== true) throw Error("未能保存本次角色识别结果");
        this.profile.roleInfo = params;
        this.scan = "";
        this.working = 0;
        result = true;
      } else if (method === "cycleStart") {
        if (this.active || !this.profile.queue.some((t) => t.enabled !== false && t.loop))
          throw Error("循环队列无效");
        if (!this.cycling && this.emit({ type: "cycleStart" }) !== true)
          throw Error("一次性任务进度未保存，未启动循环");
        this.cycling = true;
        this.profile.queue = this.profile.queue.filter((t) => t.loop);
        this.working = 0;
        result = true;
      } else if (method === "cycleResult") {
        if (!this.cycling || this.active !== params.name) throw Error("循环任务已切换");
        if (this.emit({ ...params, type: "cycleResult" }) !== true) throw Error("循环结果保存失败");
        if (params.cd) this.cooldowns[params.id] = params.cd;
        this.deferred[params.id] = params.next;
        this.active = null;
        result = true;
      } else if (method === "round") {
        const task = this.profile.queue.find((t) => t.name === this.active && t.enabled !== false);
        const previous = this.profile.pendingRound;
        if (
          !task ||
          params.name !== this.active ||
          params.total !== roundTotal(task) ||
          (previous && previous.name !== params.name) ||
          params.used !== (previous?.used ?? 0) + 1 ||
          params.used > params.total
        )
          throw Error("轮次与配置不符，已阻止重复执行");
        if (this.paused || this.frameEpoch !== this.pauseEpoch) throw Error("画面已过期，未开始下一轮");
        const dungeon = Dungeons.names.includes(task.name) && Dungeons.record(this.profile.dungeonToday);
        if (this.emit({ type: "round", info: params }) !== true) throw Error("未能保存本轮进度");
        if (dungeon) this.profile.dungeonToday = dungeon;
        this.profile.pendingRound = params;
        this.working = 0;
        result = true;
      } else if (method === "jiuyou") {
        if (
          this.active !== "九幽" ||
          !this.profile.queue.some((t) => t.name === "九幽" && t.enabled !== false && !t.loop)
        )
          throw Error("当前任务不允许开始九幽试炼");
        if (this.paused || !this.lastFrame || this.frameEpoch !== this.pauseEpoch)
          throw Error("九幽确认画面已过期，未继续操作");
        const settled = params?.settled === true;
        if (!settled && Schedule.attempted(this.cooldowns)) throw Error("本周已记录九幽试炼，未再次确认");
        const at = Date.now();
        if (this.emit({ type: "jiuyou", at, settled }) !== true)
          throw Error(settled ? "九幽已退出，保存结算记录失败" : "本周已记录试炼或记录写入失败，未确认进入");
        this.cooldowns[Schedule.trial] = at;
        result = true;
      } else if (method === "escort") {
        if (
          this.active !== "运镖" ||
          !this.profile.queue.some(
            (t) => t.name === "运镖" && t.escortMode === "partner" && t.enabled !== false,
          )
        )
          throw Error("当前任务不允许派出伙伴");
        if (this.paused || this.frameEpoch !== this.pauseEpoch) throw Error("运镖画面已过期，未继续操作");
        const previous = this.profile.pendingEscort;
        const transitions = {
          start: ["confirming"],
          confirming: ["running", "claiming"],
          running: ["running", "claiming"],
          claiming: ["done"],
        };
        if (
          !transitions[previous?.phase ?? "start"]?.includes(params.phase) ||
          !params.name ||
          (previous && params.name !== previous.name) ||
          !Number.isSafeInteger(params.until)
        )
          throw Error("运镖状态不符，已阻止重复操作");
        if (this.emit({ type: "escort", info: params }) !== true) throw Error("保存运镖断点失败");
        this.profile.pendingEscort = params;
        this.waiting = params.phase === "running";
        result = true;
      } else if (method === "protect") {
        const { point, checkpoint, label } = params;
        if (
          !["购物", "收取资源", "商会"].includes(this.active) ||
          !point.startsWith(this.active + "/") ||
          !checkpoint.startsWith("attempt/" + point + "/") ||
          this.resume.has(checkpoint)
        )
          throw Error("本次已记录该操作或任务已切换，已阻止重复点击");
        if (this.paused || this.frameEpoch !== this.pauseEpoch) throw Error("画面已过期，未发送操作");
        // Wait for the same synchronous disk write used by normal checkpoints.
        // If it fails, the worker must never get permission to dispatch the tap.
        result = this.emit({ type: "checkpoint", name: this.active, checkpoint, point, label });
        if (result !== true) throw Error("无法保存操作记录，已取消点击");
        this.resume.add(checkpoint);
      } else if (method === "input") {
        if (this.paused) throw Error("暂停期间拦截输入，请重新检查画面");
        if (this.active === "定位检查") throw Error("定位模式禁止输入");
        if (this.frameEpoch !== this.pauseEpoch)
          throw Error("继续后尚未重新识别画面，已拦截输入。请回到主界面后从断点继续");
        await this.device.input(params);
      } else if (method === "ask") {
        this.question = true;
        // Confirm the actual frame that the worker will use for its before/after comparison.
        const { useLastFrame, ...question } = params;
        const frame = useLastFrame ? this.lastFrame : await this.capture();
        if (this.ended || worker !== this.worker) return;
        if (!frame) throw Error("缺少确认画面，请重新定位");
        this.lastFrame = frame;
        this.preview(frame, question.area);
        this.emit({ type: "ask", ...question });
        return;
      } else throw Error("不支持的请求");
      this.reply(worker, { result });
    } catch (e) {
      if (this.ended || worker !== this.worker) return;
      this.question = false;
      this.reply(worker, { error: e.message });
    }
  }
  reply(worker, message) {
    if (this.ended || worker !== this.worker) return;
    worker.postMessage(message);
    Atomics.store(this.flags, 1, 1);
    Atomics.notify(this.flags, 1);
  }
  answer(result) {
    if (!this.ended && this.question) {
      this.question = false;
      this.reply(this.worker, { result });
    }
  }
  pause(on) {
    if (this.ended || this.question) return;
    if (on && !this.paused) this.pauseEpoch++;
    this.paused = on;
    if (this.worker) {
      Atomics.store(this.flags, 0, on ? 1 : 0);
      Atomics.notify(this.flags, 0);
    }
    this.emit({ type: "pause", on });
  }
  async skip() {
    if (!this.active || this.ended || this.question || this.skipping) return;
    if (this.active === "运镖" && this.profile.pendingEscort) return;
    this.skipping = true;
    const name = this.active;
    if (this.profile.pendingRound?.name === name) delete this.profile.pendingRound;
    const old = this.worker;
    this.worker = null;
    if (this.cycling) {
      // Other jobs, including earlier ones, may still be due later.
      this.profile.queue = this.profile.queue.filter((t) => t.name !== name);
    } else {
      // Discard the whole consumed prefix. A previously skipped task must not run again.
      this.profile.queue = this.profile.queue.slice(this.profile.queue.findIndex((t) => t.name === name) + 1);
      const checkpoint = "skip/" + name;
      this.resume.add(checkpoint);
      this.emit({ type: "checkpoint", name, checkpoint, id: "", cd: 0 });
    }
    this.emit({ type: "result", name, status: "skip", skipped: 1, complete: 0 });
    this.active = null;
    // Terminating the worker alone does not finish the device request it already submitted.
    await Promise.all([old.terminate(), this.pending]);
    if (this.ended) return;
    this.skipping = false;
    if (!this.profile.queue.some((t) => t.enabled !== false)) return this.finish("end");
    this.launch();
  }
  finish(type, text) {
    if (this.ended) return;
    this.ended = true;
    this.question = false;
    clearInterval(this.tick);
    this.abort.abort();
    if (this.worker) {
      Atomics.store(this.flags, 0, 2);
      Atomics.notify(this.flags, 0);
      Atomics.notify(this.flags, 1);
      this.worker.terminate();
    }
    this.emit({ type, text, name: this.active });
  }
}
module.exports = { Session };
