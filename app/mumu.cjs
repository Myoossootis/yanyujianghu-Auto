const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const execute = promisify(require("node:child_process").execFile);
const { Device, gamePackage } = require("./adb.cjs");

function installation() {
  const roots = ["C:", "D:", "E:"].flatMap((d) =>
    ["Program Files/Netease", "NetEase", "Program Files (x86)/Netease"].map((p) =>
      path.join(d + "/", p, "MuMu Player 12"),
    ),
  );
  const root = roots.find((dir) => fs.existsSync(path.join(dir, "nx_main", "MuMuManager.exe")));
  if (!root) throw Error("未找到 MuMu 12，请检查模拟器安装位置");
  return root;
}
function configuredPort(root, index) {
  // A stopped instance may omit adb_port. Use its own persisted ADB mapping,
  // never assume that a particular port belongs to the first player.
  const file = path.join(root, "vms", "MuMuPlayer-12.0-" + index, "configs", "vm_config.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")).vm.nat.port_forward.adb.host_port;
  } catch {
    return null;
  }
}
function players(data, fallback) {
  const rows = data?.index != null ? [data] : Object.values(data || {});
  return rows.flatMap((row) => {
    if (!/^\d+$/.test(row?.index)) return [];
    const index = Number(row.index);
    if (!Number.isSafeInteger(index)) return [];
    const ready = row.is_android_started === true;
    const port = Number(row.adb_port) || (!ready && Number(fallback(index)));
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return [];
    return [
      {
        index,
        port,
        name: row.name || "MuMu " + index,
        ready,
        running: ready || row.is_process_started === true,
      },
    ];
  });
}
function manager(signal) {
  const root = installation();
  async function command(args) {
    try {
      const { stdout } = await execute(path.join(root, "nx_main", "MuMuManager.exe"), args, {
        windowsHide: true,
        timeout: 18000,
        signal,
      });
      const output = stdout.trim();
      const data = output ? JSON.parse(output) : {};
      if (Number(data.error_code)) throw Error();
      return data;
    } catch {
      signal?.throwIfAborted();
      throw Error(
        "MuMu 管理器未能" + (args[0] === "info" ? "读取实例" : "启动应用或实例") + "，请检查模拟器",
      );
    }
  }
  return {
    list: async () => players(await command(["info", "-v", "all"]), (index) => configuredPort(root, index)),
    control: (index, ...args) => command(["control", "-v", String(index), ...args]),
  };
}
async function discover() {
  return manager().list();
}
async function probe(p, signal) {
  const device = new Device(p.port, signal, undefined, p.channel);
  try {
    return await device.gameState();
  } catch {
    signal?.throwIfAborted();
    return "booting";
  } finally {
    device.close();
  }
}
async function launchGame(p, progress, signal, options = {}) {
  const pkg = gamePackage(p.channel);
  const { api = manager(signal), status = probe, wait = delay, now = Date.now } = options;
  signal?.throwIfAborted();
  const list = await api.list();
  const matches = list.filter((row) => row.port === p.port);
  if (matches.length !== 1) throw Error("端口 " + p.port + " 未对应唯一 MuMu 实例，请在方案设置中查找实例");
  const target = matches[0];
  const end = now() + 120000;
  signal?.throwIfAborted();
  if (!target.running) {
    progress("正在启动 MuMu");
    await api.control(target.index, "launch");
  }
  if (!target.ready) {
    progress("等待安卓就绪");
    for (;;) {
      if (now() >= end) throw Error("MuMu 启动超时，请检查模拟器窗口");
      await wait(1500, undefined, { signal });
      const rows = await api.list();
      const current = rows.find((row) => row.index === target.index);
      if (!current) continue;
      if (current.port !== p.port || rows.filter((row) => row.port === p.port).length !== 1)
        throw Error("MuMu 端口已变化，请在方案设置中重新选择实例");
      if (current.ready) break;
    }
  }
  progress("正在连接 MuMu");
  let opened = false;
  let missing = 0;
  while (now() < end) {
    signal?.throwIfAborted();
    const state = await status(p, signal);
    signal?.throwIfAborted();
    if (state === "active") return opened ? "烟雨江湖已启动" : "烟雨江湖已在运行";
    if (state === "missing" && ++missing >= 3)
      throw Error("此实例未找到 " + p.channel + " 版烟雨江湖，请检查安装和游戏渠道");
    if (!opened && state === "installed") {
      progress("正在启动烟雨江湖");
      await api.control(target.index, "app", "launch", "-pkg", pkg);
      opened = true;
    }
    await wait(1200, undefined, { signal });
  }
  throw Error(opened ? "尚未检测到游戏画面，请检查 MuMu 窗口" : "MuMu 连接超时，请检查本地 ADB");
}
module.exports = { discover, launchGame, players };
