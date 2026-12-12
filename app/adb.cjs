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
// MuMu can take several seconds to accept the first stream. Use a single
// transport per run, with one outstanding command and a new stream ID per call.
class Connection {
  constructor(port, signal) {
    this.port = port;
    this.signal = signal;
    this.sequence = 0;
    this.pending = Buffer.alloc(0);
    this.cancel = () => this.close(Error("已停止"));
  }
  open() {
    const socket = (this.socket = net.createConnection({ host: "127.0.0.1", port: this.port }));
    this.signal?.addEventListener("abort", this.cancel, { once: true });
    socket.setNoDelay(true);
    socket.on("error", (err) => this.close(Error("MuMu 连接失败，请检查本地 ADB 端口 (" + err.code + ")")));
    socket.on("close", () => this.close(Error("设备连接中断")));
    socket.on("connect", () => socket.write(packet("CNXN", 0x01000001, 1024 * 1024, "host::\0")));
    socket.on("data", (data) => this.receive(data));
  }
  close(error = Error("设备连接已关闭")) {
    if (this.error) return;
    this.error = error;
    this.signal?.removeEventListener("abort", this.cancel);
    this.socket?.destroy();
    if (this.active) {
      clearTimeout(this.active.timer);
      this.active.reject(error);
      this.active = null;
    }
  }
  async exec(command) {
    if (!Number.isInteger(this.port) || this.port < 1024 || this.port > 65535) throw Error("请检查 ADB 端口");
    this.signal?.throwIfAborted();
    if (this.error) throw this.error;
    if (this.active) throw Error("设备请求尚未结束");
    return new Promise((resolve, reject) => {
      // A cold local connection can take over 30 s on MuMu. Only extend
      // the opening read; never resend a tap or wait longer to acknowledge it.
      const startup = !this.socket && command === focus + "; wm density";
      const timer = setTimeout(() => this.close(Error("MuMu 响应超时")), startup ? 45000 : 12000);
      this.active = { resolve, reject, timer, command, id: ++this.sequence, chunks: [], size: 0 };
      if (!this.socket) this.open();
      else {
        this.socket.ref();
        this.openStream();
      }
    });
  }
  openStream() {
    this.socket.write(packet("OPEN", this.active.id, 0, "exec:" + this.active.command + "\0"));
  }
  receive(data) {
    let buf = this.pending.length ? Buffer.concat([this.pending, data]) : data;
    while (!this.error && buf.length >= 24) {
      const tag = buf.toString("ascii", 0, 4),
        remote = buf.readUInt32LE(4),
        local = buf.readUInt32LE(8),
        length = buf.readUInt32LE(12);
      if (length > 1024 * 1024 || (buf.readUInt32LE(0) ^ buf.readUInt32LE(20)) !== -1)
        return this.close(Error("端口没有返回 ADB 数据"));
      if (buf.length < length + 24) break;
      const body = buf.subarray(24, 24 + length);
      buf = buf.subarray(24 + length);
      const a = this.active;
      if (tag === "AUTH") return this.close(Error("设备要求 ADB 授权，请在 MuMu 设置中检查本地连接"));
      if (tag === "CNXN" && !this.ready && a) {
        this.ready = true;
        this.openStream();
        continue;
      }
      // MuMu may repeat CLSE after the previous request has completed.
      if (local > 0 && local <= this.sequence && (!a || local < a.id)) continue;
      if (!this.ready || !a || a.id !== local || (a.remote && remote !== a.remote))
        return this.close(Error("设备响应与当前请求不符"));
      if (tag === "OKAY" && remote) a.remote = remote;
      else if (tag === "WRTE" && a.remote) {
        a.size += length;
        if (a.size > 48 * 1024 * 1024) return this.close(Error("设备响应过大"));
        a.chunks.push(body);
        this.socket.write(packet("OKAY", a.id, remote));
      } else if (tag === "CLSE" && a.remote) {
        this.active = null;
        clearTimeout(a.timer);
        this.socket.unref();
        a.resolve(Buffer.concat(a.chunks, a.size));
      } else return this.close(Error("ADB 请求被拒绝"));
    }
    this.pending = buf.length ? buf : Buffer.alloc(0);
  }
}
async function readStream(port, command, signal) {
  const connection = new Connection(port, signal);
  try {
    return await connection.exec(command);
  } finally {
    connection.close();
  }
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
  constructor(port, signal, read, channel) {
    this.pkg = gamePackage(channel);
    const connection = read ? null : new Connection(port, signal);
    this.exec = read ? (cmd) => read(port, cmd, signal) : (cmd) => connection.exec(cmd);
    this.close = () => connection?.close();
  }
  async check() {
    const lines = (await this.exec(focus + "; wm density")).toString().split(/\r?\n/);
    const active = lines.find((line) => /^\s*mCurrentFocus=/.test(line));
    if (!active?.split(/\s+/).some((token) => token.startsWith(this.pkg + "/")))
      throw Error("请核对方案中的游戏渠道，在所选 MuMu 内打开烟雨江湖并进入角色主界面");
    let physical;
    for (const line of lines) {
      const match = /^(Physical|Override) density:\s*(\d+)$/.exec(line.trim());
      if (!match) continue;
      const dpi = Number(match[2]);
      if (!Number.isSafeInteger(dpi) || dpi <= 0) continue;
      if (match[1] === "Override") return dpi;
      physical = dpi;
    }
    return physical;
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
