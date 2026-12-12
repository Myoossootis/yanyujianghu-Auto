const net = require("node:net");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

async function discover() {
  const roots = ["C:", "D:", "E:"].flatMap((d) =>
    ["Program Files/Netease", "NetEase", "Program Files (x86)/Netease"].map((p) =>
      path.join(d + "/", p, "MuMu Player 12"),
    ),
  );
  for (const root of roots) {
    const manager = path.join(root, "nx_main", "MuMuManager.exe");
    if (!fs.existsSync(manager)) continue;
    const { stdout } = await promisify(execFile)(manager, ["info", "-v", "all"], {
      windowsHide: true,
      timeout: 18000,
    });
    const data = JSON.parse(stdout.replace(/^\uFEFF/, ""));
    const rows = data.adb_port ? [data] : Object.values(data);
    return rows
      .filter((i) => i.is_android_started && Number(i.adb_port) > 0)
      .map((i) => ({ name: i.name || "MuMu " + i.index, port: Number(i.adb_port), index: Number(i.index) }));
  }
  return [];
}
function packet(command, a, b, body = "") {
  const data = Buffer.from(body);
  const header = Buffer.alloc(24);
  header.write(command);
  header.writeUInt32LE(a, 4);
  header.writeUInt32LE(b, 8);
  header.writeUInt32LE(data.length, 12);
  let crc = 0;
  for (const v of data) crc += v;
  header.writeUInt32LE(crc >>> 0, 16);
  header.writeUInt32LE(~header.readUInt32LE(0) >>> 0, 20);
  return Buffer.concat([header, data]);
}
// One local, unprivileged ADB stream per operation. No shared adb server or emulator settings.
function readStream(port, command, signal) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("请检查 ADB 端口");
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    let pending = Buffer.alloc(0),
      total = 0,
      opened = false,
      done = false;
    const chunks = [];
    const timer = setTimeout(() => finish(Error("MuMu 响应超时")), 12000);
    const cancel = () => finish(Error("已停止"));
    signal?.addEventListener("abort", cancel, { once: true });
    function finish(error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      socket.destroy();
      if (error) reject(error);
      else resolve(Buffer.concat(chunks, total));
    }
    socket.setNoDelay(true);
    socket.on("error", (err) => finish(Error("MuMu 连接失败，请检查本地 ADB 端口 (" + err.code + ")")));
    socket.on("close", () => finish(Error("设备连接中断")));
    socket.on("connect", () => socket.write(packet("CNXN", 0x01000000, 65536, "host::\0")));
    socket.on("data", (buf) => {
      pending = pending.length ? Buffer.concat([pending, buf]) : buf;
      while (!done && pending.length >= 24) {
        const tag = pending.toString("ascii", 0, 4),
          id = pending.readUInt32LE(4),
          size = pending.readUInt32LE(12);
        if (size > 1024 * 1024 || (pending.readUInt32LE(0) ^ pending.readUInt32LE(20)) !== -1)
          return finish(Error("端口没有返回 ADB 数据"));
        if (pending.length < 24 + size) break;
        const body = pending.subarray(24, 24 + size);
        pending = pending.subarray(24 + size);
        if (tag === "CNXN" && !opened) socket.write(packet("OPEN", 1, 0, "exec:" + command + "\0"));
        else if (tag === "AUTH") return finish(Error("设备要求 ADB 授权，请在 MuMu 设置中检查本地连接"));
        else if (tag === "OKAY") opened = true;
        else if (tag === "WRTE" && opened) {
          total += size;
          if (total > 48 * 1024 * 1024) return finish(Error("设备响应过大"));
          chunks.push(body);
          socket.write(packet("OKAY", 1, id));
        } else if (tag === "CLSE" && opened) finish();
        else finish(Error("ADB 请求被拒绝"));
      }
    });
  });
}
function decodeFrame(raw) {
  if (raw.length < 16) throw Error("画面为空，请检查 MuMu 截图权限");
  const width = raw.readUInt32LE(0),
    height = raw.readUInt32LE(4),
    format = raw.readUInt32LE(8);
  const offset = raw.length - width * height * 4;
  if (!width || !height || ![12, 16].includes(offset) || ![1, 2, 5].includes(format))
    throw Error("截图格式不支持，需 RGBA、RGBX 或 BGRA");
  const data = raw.subarray(offset);
  for (let i = 0; i < data.length; i += 4) {
    if (format !== 5) {
      const r = data[i];
      data[i] = data[i + 2];
      data[i + 2] = r;
    }
    data[i + 3] = 255;
  }
  return { width, height, data };
}
function gamePackage(channel = "TapTap") {
  if (channel === "TapTap") return "com.lanjing.yanyu.lanjing";
  if (channel === "原脚本（yuedong）") return "com.lanjing.yanyu.yuedong";
  throw Error("请选择支持的游戏渠道");
}
// Read the whole dump. Closing its pipe early can append a broken-pipe
// diagnostic to an otherwise successful input acknowledgement on MuMu.
const focus = "dumpsys window | grep 'mCurrentFocus=' | head -n 1";
class Device {
  constructor(port, signal, read = readStream, channel) {
    this.pkg = gamePackage(channel);
    this.exec = (cmd) => read(port, cmd, signal);
  }
  async check() {
    const value = (await this.exec(focus)).toString();
    if (
      !value.includes("mCurrentFocus=") ||
      !value.split(/\s+/).some((token) => token.startsWith(this.pkg + "/"))
    )
      throw Error("请核对方案中的游戏渠道，在所选 MuMu 内打开烟雨江湖并进入角色主界面");
  }
  async frame() {
    const shot = decodeFrame(await this.exec("screencap"));
    this.size = { width: shot.width, height: shot.height };
    return shot;
  }
  async input(values) {
    if (!this.size || ![2, 5].includes(values.length) || !values.every(Number.isInteger))
      throw Error("输入参数无效");
    for (let i = 0; i < values.length - 1; i += 2) {
      if (
        values[i] < 0 ||
        values[i + 1] < 0 ||
        values[i] >= this.size.width ||
        values[i + 1] >= this.size.height
      )
        throw Error("输入超出游戏画面");
    }
    if (values.length === 5 && (values[4] < 1 || values[4] > 10000)) throw Error("滑动时长无效");
    const input = "input " + (values.length === 2 ? "tap " : "swipe ") + values.join(" ");
    const guard = focus + " | grep -Fq ' " + this.pkg + "/'";
    const result = await this.exec(
      "if " + guard + "; then " + input + " && echo YY_OK; else echo YY_FOCUS; fi",
    );
    if (result.toString().trim() !== "YY_OK") throw Error("输入已中止，请检查游戏窗口和 ADB 权限");
  }
}
module.exports = { discover, readStream, decodeFrame, Device, packet, gamePackage };
