const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { Device } = require("./adb.cjs");
class Session {
  constructor({ profile, resume, cooldowns, port, emit, preview, device }) {
    this.emit = emit;
    this.preview = preview;
    this.profile = profile;
    this.resume = new Set(resume);
    this.cooldowns = { ...cooldowns };
    this.abort = new AbortController();
    this.device = device || new Device(port, this.abort.signal);
    this.started = Date.now();
    this.working = 0;
    this.last = Date.now();
    this.tick = setInterval(() => {
      const now = Date.now();
      if (!this.paused && !this.question) this.working += now - this.last;
      this.last = now;
      if (this.working > 1000 * 60 * (profile.timeout || 20))
        this.finish("failure", "单个点位执行超时，已停止");
    }, 1000);
  }
  async start() {
    try {
      await this.device.check();
      if (!this.ended) this.launch();
    } catch (e) {
      this.finish("failure", e.message);
    }
  }
  launch() {
    const shared = new SharedArrayBuffer(8);
    this.flags = new Int32Array(shared);
    const worker = (this.worker = new Worker(path.join(__dirname, "worker.cjs"), {
      workerData: { profile: this.profile, resume: [...this.resume], cooldowns: this.cooldowns, shared },
    }));
    worker.on("message", (msg) => {
      if (this.worker !== worker || this.ended) return;
      switch (msg.type) {
        case "rpc":
          this.rpc(msg, worker);
          return;
        case "progress":
          this.working = 0;
          this.active = msg.name;
          break;
        case "result":
          this.active = null;
          break;
        case "checkpoint":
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
  async rpc({ method, params }, worker) {
    try {
      let result;
      if (method === "frame") {
        result = await this.device.frame();
        if (this.ended || worker !== this.worker) return;
        this.lastFrame = result;
        if (!this.lastPreview || Date.now() - this.lastPreview > 1200) {
          this.preview(result);
          this.lastPreview = Date.now();
        }
      } else if (method === "input") {
        if (this.paused) throw Error("暂停期间拦截输入，请重新检查画面");
        if (this.active === "定位检查") throw Error("定位模式禁止输入");
        await this.device.input(params);
      } else if (method === "ask") {
        this.question = true;
        this.lastFrame = await this.device.frame();
        if (this.ended || worker !== this.worker) return;
        this.preview(this.lastFrame, params.area);
        this.emit({ type: "ask", ...params });
        return;
      } else throw Error("不支持的请求");
      this.reply(worker, { result });
    } catch (e) {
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
    if (this.question) {
      this.question = false;
      this.reply(this.worker, { result });
    }
  }
  pause(on) {
    if (!this.worker || this.ended || this.question) return;
    this.paused = on;
    Atomics.store(this.flags, 0, on ? 1 : 0);
    Atomics.notify(this.flags, 0);
    this.emit({ type: "pause", on });
  }
  async skip() {
    if (!this.active || this.ended || this.question || this.skipping) return;
    this.skipping = true;
    const name = this.active;
    const old = this.worker;
    this.worker = null;
    // Discard the whole consumed prefix. A previously skipped task must not run again.
    this.profile.queue = this.profile.queue.slice(this.profile.queue.findIndex((t) => t.name === name) + 1);
    this.emit({ type: "result", name, status: "skip", skipped: 1, complete: 0 });
    this.active = null;
    this.paused = false;
    await old.terminate();
    if (this.ended) return;
    this.skipping = false;
    if (!this.profile.queue.some((t) => t.enabled !== false)) return this.finish("end");
    this.emit({ type: "pause", on: false });
    this.launch();
  }
  finish(type, text) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.tick);
    this.abort.abort();
    if (this.worker) {
      Atomics.store(this.flags, 0, 2);
      Atomics.notify(this.flags, 0);
      this.worker.terminate();
    }
    this.emit({ type, text, name: this.active });
  }
}
module.exports = { Session };
