const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { once } = require("node:events");
const { Device } = require("../app/adb.cjs");
const { Session } = require("../app/session.cjs");

const foreground = "  mCurrentFocus=Window{abc u0 com.lanjing.yanyu.lanjing/.MainActivity}";

test("the initial focus probe reads density once and gives a valid override priority", async () => {
  for (const [response, expected] of [
    ["Physical density: 240\r\nOverride density: 320", 320],
    ["Override density: 280\nPhysical density: 320", 280],
    ["Physical density: 360", 360],
    ["Physical density: 360\nOverride density: 0", 360],
    ["Override density: 320", 320],
    ["wm: inaccessible", undefined],
    ["Physical density: 320dpi", undefined],
    ["", undefined],
  ]) {
    const commands = [];
    const device = new Device(16384, null, async (port, command) => {
      assert.equal(port, 16384);
      commands.push(command);
      return Buffer.from(foreground + "\r\n" + response + "\r\n");
    });
    assert.equal(await device.check(), expected);
    assert.equal(commands.length, 1);
    assert.match(commands[0], /mCurrentFocus=.*; wm density$/);
  }
});

test("other lines cannot supply a matching game package for a different foreground activity", async () => {
  const read = async () => "mCurrentFocus=Window{abc u0 other.app/.Main}\n" + foreground;
  await assert.rejects(new Device(16384, null, read).check(), /渠道/);
});

test("only real Device sessions set and report the worker density before launch", async () => {
  for (const [profile, response, expected] of [
    [{}, "Physical density: 240\nOverride density: 320", 320],
    [{ dpi: 0 }, "Physical density: 360", 360],
    [{ dpi: 280 }, "Override density: 320", 280],
    [{}, "unknown", 240],
    [{}, null, undefined],
  ]) {
    const device =
      response == null ? { check() {} } : new Device(16384, null, async () => foreground + "\n" + response);
    const events = [];
    const session = new Session({ profile, device, emit: (e) => events.push(e) });
    session.launch = () => events.push({ type: "launch", dpi: session.profile.dpi });
    try {
      await session.start();
      assert.deepEqual(events, [
        ...(expected ? [{ type: "log", text: "已连接 MuMu · 屏幕密度 " + expected + " DPI" }] : []),
        { type: "launch", dpi: expected },
      ]);
    } finally {
      session.finish("stopped");
    }
  }
});

// Construct the peer's wire data independently of the client's encoder.
function frame(tag, from, to, body = "") {
  const data = Buffer.from(body);
  const h = Buffer.alloc(24);
  h.write(tag);
  h.writeUInt32LE(from, 4);
  h.writeUInt32LE(to, 8);
  h.writeUInt32LE(data.length, 12);
  h.writeUInt32LE(
    data.reduce((sum, byte) => sum + byte, 0),
    16,
  );
  h.writeUInt32LE(~h.readUInt32LE(0) >>> 0, 20);
  return Buffer.concat([h, data]);
}

async function loopback(t, respond) {
  const controller = new AbortController();
  const sockets = [];
  const messages = [];
  const closed = Promise.withResolvers();
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.setNoDelay(true);
    socket.on("close", () => closed.resolve());
    socket.on("error", (err) => {
      if (err.code !== "ECONNRESET") throw err;
    });
    let pending = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 24) {
        const end = 24 + pending.readUInt32LE(12);
        if (pending.length < end) break;
        const msg = {
          tag: pending.toString("ascii", 0, 4),
          from: pending.readUInt32LE(4),
          to: pending.readUInt32LE(8),
          body: pending.toString("utf8", 24, end),
        };
        pending = pending.subarray(end);
        messages.push(msg);
        if (msg.tag === "CNXN") socket.write(frame("CNXN", 0x01000000, 65536, "device::\0"));
        else respond(socket, msg, controller);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    controller.abort();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const device = new Device(server.address().port, controller.signal);
  return { device, controller, sockets, messages, closed: closed.promise };
}

test(
  "one ADB connection isolates two streams despite split late CLSE and WRTE",
  { timeout: 5000 },
  async (t) => {
    const close = frame("CLSE", 41, 1);
    const late = frame("WRTE", 41, 1, "旧数据");
    const peer = await loopback(t, (socket, { tag, from }) => {
      if (tag === "OPEN" && from === 1) {
        socket.write(Buffer.concat([frame("OKAY", 41, 1), frame("WRTE", 41, 1, "一\n")]));
      } else if (tag === "OKAY" && from === 1) {
        // Leave half a duplicate header buffered while the next command is submitted.
        socket.write(Buffer.concat([close, close.subarray(0, 11)]));
      } else if (tag === "OPEN" && from === 2) {
        socket.write(Buffer.concat([close.subarray(11), frame("OKAY", 42, 2), late.subarray(0, 26)]));
        const timer = setTimeout(() => {
          socket.write(Buffer.concat([late.subarray(26), close, frame("WRTE", 42, 2, "二\n")]));
        }, 10);
        socket.once("close", () => clearTimeout(timer));
      } else if (tag === "OKAY" && from === 2) {
        socket.write(frame("CLSE", 42, 2));
      }
    });
    assert.equal((await peer.device.exec("echo 一")).toString(), "一\n");
    assert.equal((await peer.device.exec("echo 二")).toString(), "二\n");
    assert.equal(peer.sockets.length, 1);
    assert(!peer.sockets[0].destroyed);
    peer.controller.abort();
    await peer.closed;
    assert.equal(peer.messages.filter((m) => m.tag === "CNXN").length, 1);
    assert.deepEqual(
      peer.messages.filter((m) => m.tag === "OPEN"),
      [
        { tag: "OPEN", from: 1, to: 0, body: "exec:echo 一\0" },
        { tag: "OPEN", from: 2, to: 0, body: "exec:echo 二\0" },
      ],
    );
    assert.deepEqual(
      peer.messages.filter((m) => m.tag === "OKAY").map((m) => [m.from, m.to]),
      [
        [1, 41],
        [2, 42],
      ],
    );
  },
);

test("a disconnect after partial output rejects the command without replay", { timeout: 5000 }, async (t) => {
  const peer = await loopback(t, (socket, { tag, from }) => {
    if (tag === "OPEN")
      socket.end(Buffer.concat([frame("OKAY", 41, from), frame("WRTE", 41, from, "partial")]));
  });
  await assert.rejects(async () => peer.device.exec("echo 一"));
  await peer.closed;
  assert.equal(peer.sockets.length, 1);
  assert.equal(peer.messages.filter((m) => m.tag === "OPEN").length, 1);
});

test(
  "aborting an active stream closes its socket and blocks later commands",
  { timeout: 5000 },
  async (t) => {
    const peer = await loopback(t, (socket, { tag, from }, controller) => {
      if (tag === "OPEN") {
        socket.write(frame("OKAY", 41, from));
        controller.abort();
      }
    });
    await assert.rejects(async () => peer.device.exec("echo 一"));
    assert(peer.controller.signal.aborted);
    await peer.closed;
    await assert.rejects(async () => peer.device.exec("echo 二"));
    assert.equal(peer.sockets.length, 1);
    assert.equal(peer.messages.filter((m) => m.tag === "OPEN").length, 1);
  },
);
