const { app, BrowserWindow, ipcMain, nativeImage, dialog, Menu } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { Session } = require("./session.cjs");
const { discover } = require("./adb.cjs");
const { catalog, setup, prepare } = require("./plans.cjs");
const { verify, sourcePath } = require("./shute.cjs");
const { initial, read, save, signature, due, dayKey } = require("./state.cjs");

const offline = process.env.YANYU_OFFLINE === "1";
const data = path.join(__dirname, "../data");
const profileDir = path.join(data, "browser");
fs.mkdirSync(profileDir, { recursive: true });
app.setPath("userData", profileDir);
app.setPath("sessionData", profileDir);
app.setPath("crashDumps", path.join(profileDir, "crashes"));
app.commandLine.appendSwitch("disable-http-cache");
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
app.setName("烟雨行记");
if (!app.requestSingleInstanceLock()) app.quit();
let win, state, session, clock;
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
function preview({ data, width, height }, area) {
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
  emit({ type: "frame", width, height, url, area });
}
function start(mode) {
  if (offline && mode !== "fixture") throw Error("离线检查不会连接设备");
  if (session) throw Error("已有任务正在执行");
  const p = structuredClone(profile());
  if (mode === "inspect") p.queue = [{ name: "定位检查" }];
  const actions = prepare(setup({ getStorage() {}, setStorage() {} }, p), p);
  if (!actions.length) throw Error("请先勾选任务");
  const writes = actions.some((x) => x.task.name !== "定位检查");
  if (writes && !state.accepted) throw Error("请先阅读并确认运行提示");
  const key = signature(state.port, p);
  if (mode === "resume" && state.checkpoints[p.id]?.key !== key)
    throw Error("配置已更改，请放弃旧断点后重新开始");
  if (mode !== "inspect" && mode !== "resume")
    state.checkpoints[p.id] = { key, points: [], id: p.id, plan: p.name };
  const role = JSON.stringify([state.port, p.role]);
  const cooldowns = (state.cooldowns[role] ||= {});
  const resume = mode === "resume" ? state.checkpoints[p.id].points : [];
  const began = Date.now();
  function event(e) {
    switch (e.type) {
      case "log":
        log(e.text);
        return;
      case "checkpoint":
        if (mode !== "inspect") state.checkpoints[p.id].points.push(e.checkpoint);
        if (e.cd) cooldowns[e.id] = e.cd;
        persist();
        return;
      case "location":
        if (e.info.ok) log("定位成功 · " + e.info.map + "  (" + e.info.x + ", " + e.info.y + ")");
        break;
      case "progress":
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
        if (e.type === "end" && mode !== "inspect") delete state.checkpoints[p.id];
        session = null;
        log(
          (e.type === "end"
            ? "队列已结束"
            : e.type === "stopped"
              ? "已停止"
              : (e.name || "连接检查") + " · " + e.text) +
            " · " +
            Math.round((Date.now() - began) / 1000) +
            " 秒",
          e.type === "failure" ? "error" : "info",
        );
        persist();
        e.checkpoints = state.checkpoints;
        break;
    }
    emit(e);
  }
  persist();
  let device;
  if (offline) {
    const shot = require("../tests/fixture.cjs").synthetic(1600, 900);
    device = {
      check() {},
      frame() {
        return shot;
      },
      input() {
        throw Error("禁止输入");
      },
    };
  }
  session = new Session({ profile: p, resume, cooldowns, port: state.port, emit: event, preview, device });
  emit({ type: "start", mode });
  log(
    (mode === "inspect" ? "只读定位" : mode === "scheduled" ? "定时运行" : "开始运行") +
      " · " +
      p.name +
      " · 端口 " +
      state.port,
  );
  session.start();
}
async function handle(method, arg) {
  if (method === "init") return config();
  if (method === "control") {
    if (!session) return;
    if (arg === "stop") session.finish("stopped");
    else if (arg === "skip") await session.skip();
    else session.pause(arg === "pause");
    return;
  }
  if (method === "answer") return session?.answer(arg);
  if (session) throw Error("请先停止当前任务");
  if (method === "save") {
    if (
      !Array.isArray(arg.profiles) ||
      !arg.profiles.some((p) => p.id === arg.active) ||
      !Number.isInteger(arg.port) ||
      arg.port < 1024 ||
      arg.port > 65535
    )
      throw Error("配置无效，请检查端口与方案");
    const next = {
      ...state,
      port: arg.port,
      active: arg.active,
      profiles: arg.profiles,
      accepted: arg.accepted === true,
    };
    for (const id of Object.keys(next.checkpoints))
      if (!next.profiles.some((p) => String(p.id) === id)) delete next.checkpoints[id];
    if (!offline) save(data, next);
    state = next;
    return;
  }
  if (method === "run" && (["inspect", "start", "resume"].includes(arg) || (offline && arg === "fixture")))
    return start(arg);
  if (method === "discover" && !offline) return discover();
  if (method === "clear") {
    state.history = [];
    persist();
    return;
  }
  if (method === "discard") {
    delete state.checkpoints[state.active];
    persist();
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
    session?.finish("stopped");
  });
  win.once("ready-to-show", () => {
    if (!offline) win.show();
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
      if (!due(state, new Date())) return;
      state.last[state.active] = dayKey(new Date());
      try {
        persist();
        if (session || state.checkpoints[state.active])
          log("定时运行已跳过，存在运行中或待恢复的任务", "warn");
        else start("scheduled");
      } catch (e) {
        log(e.message, "error");
      }
    }, 5000);
});
app.on("window-all-closed", () => app.quit());
