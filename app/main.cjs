const { app, BrowserWindow, ipcMain, nativeImage, dialog, Menu } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { Session } = require("./session.cjs");
const { Device } = require("./adb.cjs");
const { discover, launchGame } = require("./mumu.cjs");
const { createReader } = require("./vitals.cjs");
const { catalog, setup, prepare } = require("./plans.cjs");
const Dungeons = require("./ui/dungeons.js");
const Schedule = require("./ui/schedule.js");
const { reserveTrial, finishTrial } = require("./jiuyou-store.cjs");
const { verify, sourcePath } = require("./shute.cjs");
const {
  initial,
  read,
  save,
  beginRun,
  finishRun,
  nextSettings,
  due,
  dayKey,
  cooldownKey,
  scanMode,
  recordRole,
} = require("./state.cjs");

const offline = process.env.YANYU_OFFLINE === "1";
// Only an explicit live scene may read MuMu from the isolated desktop check.
const liveCheck = offline && process.env.YANYU_SCENE === "live";
const data = offline ? process.env.YANYU_OFFLINE_DIR : path.join(__dirname, "../data");
if (
  offline &&
  (!data ||
    !path.isAbsolute(data) ||
    data !== process.env.TEMP ||
    !fs.existsSync(path.join(data, ".desktop-check-owner")))
) {
  console.error("离线验证需要独立的工作目录，请运行 tools/check-desktop.ps1");
  process.exit(1);
}
const profileDir = path.join(data, "browser");
fs.mkdirSync(profileDir, { recursive: true });
app.setPath("userData", profileDir);
app.setPath("sessionData", profileDir);
app.setPath("crashDumps", path.join(profileDir, "crashes"));
app.commandLine.appendSwitch("disable-http-cache");
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
app.setName("烟雨行记");
if (!app.requestSingleInstanceLock()) app.quit();
let win, state, session, clock, launching;
function emit(message) {
  if (win && !win.isDestroyed()) win.webContents.send("event", message);
}
function persist() {
  if (!offline) save(data, state);
}
function profile() {
  return state.profiles.find((p) => p.id === state.active);
}
function log(text, level = "info") {
  const item = { time: Date.now(), text: String(text).slice(0, 450), level };
  if (state.history[0]?.text === item.text && Date.now() - state.history[0].time < 1500) return;
  state.history.unshift(item);
  state.history.length = Math.min(250, state.history.length);
  emit({ type: "record", item });
}
function config() {
  try {
    return { state, ...catalog(setup({ getStorage() {}, setStorage() {} })) };
  } catch (e) {
    return { state, tasks: [], guilds: [], jumps: [], problem: e.message };
  }
}
let readVitals,
  lastVitals = 0,
  polling;
function showVitals(screen, p) {
  try {
    readVitals ??= createReader();
    const values = readVitals(screen, p);
    if (!values || (!values.energy && !(values.silver && values.ingots != null))) return;
    lastVitals = Date.now();
    emit({
      type: "vitals",
      id: p.id,
      port: p.port,
      role: p.role,
      channel: p.channel,
      at: lastVitals,
      values,
    });
    return true;
  } catch {
    // A hidden HUD must not block an action or alter its OCR thresholds.
  }
}
async function pollVitals() {
  if (
    offline ||
    session ||
    launching ||
    polling ||
    !win?.isVisible() ||
    win.isMinimized() ||
    Date.now() - lastVitals < 60000
  )
    return;
  const p = profile();
  lastVitals = Date.now();
  const device = (polling = new Device(p.port, undefined, undefined, p.channel));
  try {
    await device.check();
    if (session || p !== profile()) return;
    const shot = await device.frame();
    // The server picker and loading screens have no character HUD. Verify
    // focus again before showing an unrecognised frame from an idle poll.
    if (session || launching || p !== profile()) return;
    if (!showVitals(shot, p)) await device.check();
    if (!session && !launching && p === profile()) preview(shot, undefined, true);
  } catch {
    // MuMu may be closed or showing another app. Leave the dated sample in place.
  } finally {
    device.close();
    polling = null;
  }
}
async function openGame() {
  if (offline) throw Error("离线检查不会启动模拟器");
  if (launching || session) throw Error("请等待当前操作结束");
  const p = profile();
  const controller = (launching = new AbortController());
  const progress = (text) => emit({ type: "launch", text });
  polling?.close();
  try {
    progress("正在查找模拟器");
    const message = await launchGame(p, progress, controller.signal);
    const device = new Device(p.port, controller.signal, undefined, p.channel);
    try {
      await device.check();
      const shot = await device.frame();
      showVitals(shot, p);
      preview(shot, undefined, true);
    } catch {
      controller.signal.throwIfAborted();
      lastVitals = 0;
      log("游戏已启动，暂未获取预览，请进入角色后点只读定位", "warn");
    } finally {
      device.close();
    }
    log(message + " · " + p.channel + " · 端口 " + p.port, "ok");
    return message;
  } catch (err) {
    if (controller.signal.aborted) return "已停止等待，已打开的窗口会保留";
    log("启动游戏 · " + err.message, "error");
    if (err.instances) return { instances: err.instances };
    throw err;
  } finally {
    launching = null;
    progress("");
  }
}
function preview({ data, width, height }, area, idle = false) {
  if (!idle) showVitals({ data, width, height }, profile());
  const pic = nativeImage.createFromBitmap(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
    width,
    height,
  });
  const url =
    "data:image/jpeg;base64," +
    pic
      .resize({ width: Math.min(width, 860) })
      .toJPEG(84)
      .toString("base64");
  emit({ type: "frame", width, height, url, area, idle });
}
function start(mode) {
  if (launching) throw Error("正在启动游戏，请稍候");
  const mockRole = offline && !liveCheck && mode === "recognize";
  if (offline && !mockRole && mode !== (liveCheck ? "inspect" : "fixture"))
    throw Error(liveCheck ? "窗口验证只允许定位检查" : "离线检查不会连接设备");
  if (session) throw Error("已有任务正在执行");
  const p = structuredClone(profile());
  if (mode === "inspect") p.queue = [{ name: "定位检查" }];
  const scan = scanMode(p, mode);
  const standalone = scan === "only";
  if (standalone) p.queue = [];
  const enabled = p.queue.filter((t) => t.enabled !== false);
  if (!standalone && !enabled.length) throw Error("请先勾选任务");
  // Defer guild-dependent expansion until the worker has identified the hero.
  if (!scan) prepare(setup({ getStorage() {}, setStorage() {} }, p), p);
  const writes = enabled.some((x) => x.name !== "定位检查");
  if (liveCheck && writes) throw Error("窗口验证只允许定位检查");
  if (writes && !state.accepted) throw Error("请先阅读并确认运行提示");
  const resume = standalone ? [] : beginRun(state, mode, p);
  const role = cooldownKey(p);
  const cooldowns = standalone ? {} : (state.cooldowns[role] ||= {});
  const began = Date.now();
  let trip = !standalone && mode !== "inspect" && state.checkpoints[p.id];
  // Only a saved run can supply the escort cursor. Never read it from the editor.
  delete p.pendingEscort;
  delete p.pendingRound;
  p.pendingTrial = mode === "resume" && trip?.current?.name === "九幽";
  p.pendingChamber = mode === "resume" && trip?.current?.name === "商会";
  const dungeonKey = Dungeons.key(p);
  p.dungeonToday = state.dungeonLedger?.[dungeonKey];
  if (mode === "resume" && trip?.round) p.pendingRound = trip.round;
  if (mode === "resume" && trip?.escort) p.pendingEscort = trip.escort;
  if (trip && mode !== "resume") trip.startedAt = began;
  let progressed = false;
  function event(e) {
    switch (e.type) {
      case "scanning":
        log(e.text);
        break;
      case "cycleStart": {
        // Looping has no finite cursor. Commit the completed one-shot phase
        // before the first repeat, while keeping all per-role cooldowns.
        const checkpoints = { ...state.checkpoints };
        delete checkpoints[p.id];
        const next = { ...state, checkpoints };
        if (!offline) save(data, next);
        state = next;
        trip = null;
        progressed = true;
        log("已进入循环阶段，按各点冷却时间执行，点击停止结束");
        emit(e);
        return true;
      }
      case "cycleResult":
        if (e.cd) cooldowns[e.id] = e.cd;
        log(
          e.name +
            (e.skipped ? " · 本次跳过 · " + e.skipped : " · 本次完成") +
            " · 下次 " +
            new Date(e.next).toLocaleTimeString("zh-CN", { hour12: false }),
          e.skipped ? "warn" : "ok",
        );
        persist();
        emit(e);
        return true;
      case "cycleWait":
        log("等待冷却 · " + e.name + " · " + new Date(e.next).toLocaleTimeString("zh-CN", { hour12: false }));
        break;
      case "role": {
        const info = e.info;
        const updated = recordRole(state, p, scan, info);
        if (!offline) save(data, updated);
        state = updated;
        if (trip) trip = state.checkpoints[p.id];
        log(
          "门派 " +
            info.guild +
            " · 激发 " +
            (info.jump || "未激发") +
            " · 备用 " +
            (info.standby || "未设置"),
          "ok",
        );
        emit(e);
        return true;
      }
      case "log":
        log(e.text);
        return;
      case "jiuyou": {
        if (offline || !trip || trip.current?.name !== "九幽") return false;
        if (!e.settled && Schedule.attempted(cooldowns)) return false;
        const write = e.settled ? finishTrial : reserveTrial;
        if (!write(data, p, new Date(e.at))) return false;
        cooldowns[Schedule.trial] = e.at;
        persist();
        if (!e.settled) log("九幽 · 已记录本周试炼，使用当前队伍");
        emit(e);
        return true;
      }
      case "round":
      case "escort": {
        const name = e.type === "escort" ? "运镖" : e.info.name;
        if (!trip || trip.current?.name !== name) throw Error("当前任务断点已失效");
        const next = {
          ...state,
          checkpoints: { ...state.checkpoints, [p.id]: { ...trip, [e.type]: e.info } },
        };
        if (e.type === "round" && Dungeons.names.includes(name)) {
          e.dungeonToday = Dungeons.record(state.dungeonLedger?.[dungeonKey]);
          next.dungeonLedger = { ...state.dungeonLedger, [dungeonKey]: e.dungeonToday };
        }
        if (!offline) save(data, next);
        state = next;
        trip = state.checkpoints[p.id];
        emit(e);
        if (e.dungeonToday)
          log(name + " · 已进本，本机今日 " + e.dungeonToday.used + " / " + Dungeons.limit + " 次");
        return true;
      }
      case "checkpoint": {
        if (mode === "inspect") return;
        const pending = state.checkpoints[p.id];
        if (pending.round?.name === e.name && !e.point) delete pending.round;
        if (e.name === "运镖" && !e.point) delete pending.escort;
        pending.points.push(e.checkpoint);
        if (e.point) {
          pending.review ??= {};
          (pending.review[e.point] ??= []).push(e.label);
          log((e.name === "收取资源" ? "已确认操作" : "已记录付款操作") + " · " + e.label);
        } else if (pending.review) {
          delete pending.review[e.checkpoint];
        }
        if (!e.point) delete pending.current;
        if (e.cd) cooldowns[e.id] = e.cd;
        try {
          persist();
          return true;
        } catch (err) {
          session.finish("failure", "无法写入断点，已停止 · " + err.message);
          return false;
        }
      }
      case "location":
        if (e.info.ok) log("定位成功 · " + e.info.map + "  (" + e.info.x + ", " + e.info.y + ")");
        break;
      case "progress":
        progressed = true;
        if (trip) trip.current = { name: e.name, point: e.point, index: e.index, total: e.total };
        log(e.name + " · " + e.point + " · " + (e.index + 1) + "/" + e.total);
        break;
      case "result":
        log(e.name + " · 完成 " + e.complete + "，跳过 " + e.skipped, e.skipped ? "warn" : "ok");
        break;
      case "pause":
        log(e.on ? "已暂停" : "已继续");
        break;
      case "ask":
        log(e.title || "等待确认", "warn");
        break;
      case "failure":
      case "stopped":
      case "end":
        if (!standalone) finishRun(state, mode, p, e.type, progressed);
        session = null;
        log(
          (e.type === "end"
            ? standalone
              ? "角色识别完成"
              : "队列已结束"
            : e.type === "stopped"
              ? "已停止"
              : (e.name || (scan && !progressed ? "角色识别" : "连接检查")) + " · " + e.text) +
            " · " +
            Math.round((Date.now() - began) / 1000) +
            " 秒",
          e.type === "failure" ? "error" : "info",
        );
        try {
          persist();
        } catch (err) {
          e.type = "failure";
          e.text = "进度未能保存，重启前请核对已执行的任务 · " + err.message;
          log(e.text, "error");
        }
        e.checkpoints = state.checkpoints;
        e.cooldowns = state.cooldowns;
        break;
    }
    emit(e);
  }
  try {
    persist();
  } catch (err) {
    if (!standalone) finishRun(state, mode, p, "failure", progressed);
    throw err;
  }
  let device;
  if (mockRole) device = require("../tests/fixture.cjs").roleDevice();
  else if (offline && !liveCheck) {
    const shot = require("../tests/fixture.cjs").synthetic(1600, 900);
    device = {
      check() {},
      frame() {
        return shot;
      },
    };
  }
  session = new Session({ profile: p, resume, cooldowns, port: p.port, emit: event, preview, device, scan });
  if (offline && !mockRole) {
    session.device.input = () => {
      throw Error("窗口验证禁止输入");
    };
  }
  emit({ type: "start", mode, scan });
  log(
    (standalone
      ? "识别角色"
      : mode === "inspect"
        ? "只读定位"
        : mode === "scheduled"
          ? "定时运行"
          : "开始运行") +
      " · " +
      p.name +
      " · " +
      p.channel +
      " · 端口 " +
      p.port,
  );
  session.start();
}
async function handle(method, arg) {
  if (method === "init") return config();
  if (liveCheck && !(method === "run" && arg === "inspect") && !(method === "control" && arg === "stop"))
    throw Error("窗口验证只允许定位检查");
  if (method === "control") {
    if (!session) return;
    if (arg === "stop") session.finish("stopped");
    else if (arg === "skip") await session.skip();
    else session.pause(arg === "pause");
    return;
  }
  if (method === "answer") return session?.answer(arg);
  if (session) throw Error("请先停止当前任务");
  if (method === "launch") return openGame();
  if (method === "cancelLaunch") return launching?.abort();
  if (method === "save") {
    const next = nextSettings(state, arg);
    const target = next.profiles.find((p) => p.id === next.active);
    if (launching && (next.active !== state.active || cooldownKey(target) !== cooldownKey(profile())))
      throw Error("启动期间不能切换方案或设备");
    if (!offline) save(data, next);
    const before = profile();
    state = next;
    if (before.id !== state.active || cooldownKey(before) !== cooldownKey(profile())) lastVitals = 0;
    return;
  }
  if (
    method === "run" &&
    (["inspect", "start", "resume", "recognize"].includes(arg) || (offline && arg === "fixture"))
  )
    return start(arg);
  if (method === "discover" && !offline) return discover();
  if (method === "clear") {
    state.history = [];
    persist();
    return;
  }
  if (method === "discard") {
    const next = { ...state, checkpoints: { ...state.checkpoints } };
    delete next.checkpoints[state.active];
    if (!offline) save(data, next);
    state = next;
    return;
  }
  if (method === "import" && !offline) {
    const chosen = await dialog.showOpenDialog(win, {
      title: "导入 shute 明文第六版",
      filters: [{ name: "自动精灵", extensions: ["zjs"] }],
    });
    if (chosen.canceled) return;
    const bytes = fs.readFileSync(chosen.filePaths[0]);
    verify(bytes);
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.writeFileSync(sourcePath, bytes, { flag: "wx" });
    return config();
  }
  throw Error("不支持该操作");
}
ipcMain.handle("request", async (e, method, arg) => {
  if (e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame) return;
  try {
    return { value: await handle(method, arg) };
  } catch (err) {
    return { error: err.message };
  }
});
app.on("second-instance", () => {
  win?.restore();
  win?.focus();
});
app.whenReady().then(() => {
  try {
    state = offline ? initial() : read(data);
  } catch (e) {
    dialog.showErrorBox("读取方案失败", e.message);
    app.quit();
    return;
  }
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    title: "烟雨行记",
    icon: path.join(__dirname, "../desktop/Yanyu.ico"),
    width: 1280,
    height: 832,
    minWidth: 1030,
    minHeight: 685,
    show: false,
    backgroundColor: "#f6f6f1",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: offline,
      partition: offline ? "memory" : undefined,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("render-process-gone", () => {
    session?.finish("stopped");
    app.quit();
  });
  win.on("close", () => {
    clearInterval(clock);
    launching?.abort();
    polling?.close();
    session?.finish("stopped");
  });
  win.once("ready-to-show", () => {
    if (!offline) {
      win.show();
      void pollVitals();
    }
  });
  const loaded = win.loadFile(path.join(__dirname, "ui/index.html"));
  if (offline)
    loaded
      .then(() => require("../tests/desktop.cjs")(win))
      .then(() => app.quit())
      .catch((e) => {
        console.error(e.stack);
        app.exit(1);
      });
  if (!offline)
    clock = setInterval(() => {
      const now = new Date();
      if (launching || !due(state, now)) {
        void pollVitals();
        return;
      }
      state.last[state.active] = dayKey(now);
      try {
        if (session || state.checkpoints[state.active])
          log("定时运行已跳过，存在运行中或待恢复的任务", "warn");
        else start("scheduled");
      } catch (e) {
        log(e.message, "error");
      }
      try {
        persist();
      } catch (err) {
        log("定时记录未能保存 · " + err.message, "error");
      }
    }, 5000);
});
app.on("window-all-closed", () => app.quit());
