const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { once } = require("node:events");
const { existsSync } = require("node:fs");
const { sourcePath, verify } = require("../app/shute.cjs");
const { synthetic } = require("./fixture.cjs");
const { setup, catalog, expand, prepare } = require("../app/plans.cjs");
const { run, createHost, configure, crop, perform } = require("../app/engine.cjs");
const { Session } = require("../app/session.cjs");
const { Device, packet, readStream, decodeFrame } = require("../app/adb.cjs");
const { initial, due, signature, dayKey } = require("../app/state.cjs");
const local = existsSync(sourcePath) ? test : test.skip;
const fakeHost = { getStorage() {}, setStorage() {} };
test("reject unrecognized ZJS", () => assert.throws(() => verify(Buffer.from("test")), /版本/));
test("scheduled run is opt-in and once per local day", () => {
  const state = initial(),
    p = state.profiles[0],
    now = new Date(2026, 11, 12, 8, 0, 50);
  assert(!due(state, now));
  p.scheduled = true;
  assert(!due(state, now));
  state.accepted = true;
  assert(due(state, now));
  state.last[1] = dayKey(now);
  assert(!due(state, now));
  assert(due(state, new Date(2026, 11, 13, 8, 0, 30)));
  assert(!due(state, new Date(2026, 11, 13, 8, 1)));
  const key = signature(16384, p);
  p.queue[1].enabled = true;
  assert.notEqual(signature(16384, p), key);
});
test("screencap 12/16 byte headers and channels", () => {
  for (const size of [12, 16]) {
    const raw = Buffer.alloc(size + 8);
    raw.writeUInt32LE(2);
    raw.writeUInt32LE(1, 4);
    raw.writeUInt32LE(1, 8);
    raw.set([255, 0, 0, 0, 1, 2, 3, 0], size);
    const shot = decodeFrame(raw);
    assert.deepEqual(crop(shot, { x: 0, y: 0, width: 2, height: 1 }).data, [0xff0000, 0x010203]);
    assert.throws(() => crop(shot, { x: 1, y: 0, width: 2, height: 1 }));
  }
  assert.throws(() => decodeFrame(Buffer.alloc(25)));
});
test("loopback fixture validates ADB stream fragmentation and acknowledgements", async () => {
  let served = false;
  const server = net.createServer((s) => {
    let pending = Buffer.alloc(0);
    s.on("data", (data) => {
      pending = Buffer.concat([pending, data]);
      while (pending.length >= 24 && pending.length >= 24 + pending.readUInt32LE(12)) {
        const n = 24 + pending.readUInt32LE(12),
          tag = pending.toString("ascii", 0, 4);
        if (tag === "CNXN") s.write(packet("CNXN", 0x01000000, 4096, "device::\0"));
        if (tag === "OPEN") {
          served = pending.toString("utf8", 24, n) === "exec:screencap\0";
          const out = Buffer.concat([packet("OKAY", 7, 1), packet("WRTE", 7, 1, "pixels")]);
          s.write(out.subarray(0, 29));
          setTimeout(() => s.write(out.subarray(29)), 5);
        }
        if (tag === "OKAY") s.end(packet("CLSE", 7, 1));
        pending = pending.subarray(n);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    assert.equal((await readStream(server.address().port, "screencap")).toString(), "pixels");
    assert(served);
  } finally {
    server.close();
  }
});
test("out of bounds, invalid duration and wrong app block input", async () => {
  let count = 0;
  const device = new Device(0, null, async () => {
    count++;
    return Buffer.from("mCurrentFocus=another.app/");
  });
  device.size = { width: 1280, height: 720 };
  await assert.rejects(device.check(), /主界面/);
  await assert.rejects(device.input([1280, 3]), /超出/);
  await assert.rejects(device.input([4, 3, 2, 1, -1]), /时长/);
  assert.equal(count, 1);
  await assert.rejects(device.input([5, 5]), /中止/);
});
local("all public actions expand and resolve in a fresh runtime", () => {
  const c = setup(fakeHost),
    all = catalog(c).tasks;
  assert.equal(all.length, 97);
  assert.equal(all.filter((d) => d.reason).length, 12);
  const queue = all
    .filter((d) => !d.reason)
    .map((d) => ({ name: d.name, selected: d.points.length ? { 0: 1 } : {} }));
  // Expand all public definitions across legal four-entry dungeon plans.
  const regular = queue.filter((t) => !all.find((d) => d.name === t.name && d.group === "副本"));
  const dungeons = queue.filter((t) => !regular.includes(t));
  const groups = prepare(c, { queue: regular });
  for (let i = 0; i < dungeons.length; i += 4)
    groups.push(...prepare(c, { queue: dungeons.slice(i, i + 4) }));
  assert.equal(groups.length, 85);
  assert.equal(groups.find((g) => g.task.name === "采集").actions.length, 1);
  assert.equal(groups.find((g) => g.task.name === "购物").actions.length, 1);
  for (const d of all.filter((d) => d.reason)) assert.throws(() => expand(c.v6, d, {}));
  const buy = all.find((d) => d.name === "购物");
  assert.throws(() => expand(c.v6, buy, {}), /勾选/);
  assert.throws(() => expand(c.v6, buy, { selected: { 0: 99999 } }), /数量/);
});
local("screen boundary and save area are protected", () => {
  const c = setup(fakeHost);
  configure(c, fakeHost, {}, { width: 1600, height: 900 }, {});
  assert(c.v6.zdjl.isInDangerousZone(1599, 899));
  assert(c.v6.zdjl.isInDangerousZone(-1, 15));
  assert(!c.v6.zdjl.isInDangerousZone(810, 420));
});
local(
  "standard executor propagates the selected option and records cooldown only after success",
  async () => {
    const shot = synthetic(1600, 900);
    const { io } = fixture(shot, ["复位阵法"]);
    const host = createHost(io),
      c = setup(host),
      v = c.v6;
    io.profile.queue[0].value = "梅花阵";
    const action = prepare(c, io.profile)[0].actions[0];
    configure(c, host, {}, shot, io);
    const changes = [];
    v.api.switchBattleArrayAsync = async (_, name) => {
      changes.push(name);
      return name !== "梅花阵";
    };
    await assert.rejects(perform(c, host, action, io));
    assert(!v.data.actionExecuteTime.getEndTime(action.id));
    v.api.switchBattleArrayAsync = async (_, name) => {
      changes.push(name);
      return true;
    };
    await perform(c, host, action, io);
    assert.equal(changes.filter((n) => n === "梅花阵").length, 2);
    assert(v.data.actionExecuteTime.getEndTime(action.id) > 0);
    await assert.rejects(perform(c, host, action, io), (err) => err instanceof v.error.InCD);
  },
);
function fixture(shot, names) {
  const events = [],
    inputs = [];
  const io = {
    profile: { queue: names.map((name) => ({ name })) },
    emit: (e) => events.push(e),
    sleep() {},
    log() {},
    call(k, d) {
      if (k === "frame") return shot;
      if (k === "input") inputs.push(d);
    },
  };
  return { io, events, inputs };
}
for (const w of [1280, 1600, 1920])
  local("real shute OCR, generated pixels at " + w, async () => {
    const { io, events, inputs } = fixture(synthetic(w, (w * 9) / 16), ["定位检查"]);
    await run(io);
    assert.deepEqual(inputs, []);
    const loc = events.filter((e) => e.type === "location");
    assert.equal(loc.length, 2);
    for (const { info } of loc) assert.deepEqual([info.map, info.x, info.y], ["成都", 12, 23]);
  });
function snowCave(width) {
  const shot = synthetic(width, (width * 9) / 16, "(3,2)", "", "山洞");
  const pixels = new Uint32Array(shot.data.buffer, shot.data.byteOffset, width * shot.height);
  const k = width / 1600;
  // Tiny terrain glyph mask, independent of the native map and digit masks.
  const label = [
    ".#########........#######.",
    ".....##........#..#.....##",
    "###########.......#.......",
    ".#.#.#.##.#.......#######.",
    ".....#............#.......",
    "...#...##......#..#.###..#",
    "..#....###........#.#.##.#",
    "..########........#.#....#",
    "..#......#........#.###..#",
    "..########.....#..#......#",
    ".........#........#......#",
    "..#......#................",
  ];
  for (let y = Math.floor(400 * k); y < 442 * k; y++) {
    for (let x = Math.floor(1480 * k); x < 1566 * k; x++) {
      const bit = label[Math.floor((y / k - 410) / 2)]?.[Math.floor((x / k - 1498) / 2)];
      pixels[y * width + x] = bit === "#" ? 0xff573e26 : 0xffe8d9c3;
    }
  }
  return shot;
}
local("the snow terrain resolves 山洞 (3,2) on both frames without a previous route", async () => {
  for (const width of [1280, 1600, 1920]) {
    const { io, events, inputs } = fixture(snowCave(width), ["定位检查"]);
    await run(io);
    const positions = events
      .filter((e) => e.type === "location")
      .map(({ info }) => [info.map, info.x, info.y]);
    assert.deepEqual(positions, [
      ["长白山熊洞", 3, 2],
      ["长白山熊洞", 3, 2],
    ]);
    assert.deepEqual(inputs, []);
  }
});
local("an ambiguous cave or a lost terrain label never inherits the first frame's guess", async () => {
  const blank = synthetic(1600, 900, "(3,2)", "", "山洞");
  for (const first of [blank, snowCave(1600)]) {
    const { io, inputs } = fixture(first, ["世界地图巡检"]);
    let n = 0;
    io.call = (k, d) => (k === "frame" ? (++n < 3 ? first : blank) : inputs.push(d));
    await assert.rejects(run(io), /同名山洞/);
    assert.deepEqual(inputs, []);
  }
});
local("blank image, motion and portrait never tap", async () => {
  const shot = synthetic(),
    other = synthetic(1920, 1080, "(13,23)");
  const { io, inputs } = fixture(shot, ["世界地图巡检"]);
  let n = 0;
  io.call = (k, d) => (k === "frame" ? (++n < 3 ? shot : other) : inputs.push(d));
  await assert.rejects(run(io), /移动/);
  shot.data.fill(0);
  n = 0;
  await assert.rejects(run(io), /主界面/);
  shot.width = 900;
  shot.height = 1600;
  n = 0;
  await assert.rejects(run(io), /横屏/);
  assert.deepEqual(inputs, []);
});
local("world map state transitions, collect confirmation and checkpoint resume", async () => {
  const shot = synthetic(1600, 900),
    map = { ...shot, data: Buffer.alloc(shot.data.length, Buffer.from([0, 148, 229, 255])) };
  const { io, inputs, events } = fixture(shot, ["世界地图巡检", "收取资源"]);
  let onMap = false,
    accept = false;
  io.call = (k, d) => {
    if (k === "frame") return onMap ? map : shot;
    if (k === "ask") return accept;
    if (k === "protect") {
      assert.equal(d.label, "世界地图 · 收取资源");
      assert.equal(inputs.at(-1), "open");
      return true;
    }
    const [button] =
      Object.entries(shot.areas).find(
        ([, b]) => Math.trunc(b.centerX) === d[0] && Math.trunc(b.centerY) === d[1],
      ) || [];
    assert(button);
    if (button === "open") onMap = true;
    if (button === "close") onMap = false;
    inputs.push(button);
  };
  await run(io);
  assert.deepEqual(inputs, ["open", "close", "open", "close"]);
  io.resume = events.filter((x) => x.type === "checkpoint").map((x) => x.checkpoint);
  assert.equal(io.resume.length, 1);
  accept = true;
  inputs.length = 0;
  await run(io);
  assert.deepEqual(inputs, ["open", "collect", "close"]);
});
local("worker round-trip, pause, resume and stop before any tap", async () => {
  const shot = synthetic(1280, 720);
  let calls = 0;
  const device = {
    check() {},
    frame() {
      calls++;
      return shot;
    },
    input() {
      throw Error("unexpected input");
    },
  };
  const events = [];
  let end;
  const finished = new Promise((resolve) => (end = resolve));
  const s = new Session({
    profile: { queue: [{ name: "定位检查" }] },
    device,
    emit: (e) => {
      events.push(e);
      if (e.type === "end" || e.type === "failure") end(e.type);
    },
    preview() {},
  });
  let timer;
  try {
    await s.start();
    s.pause(true);
    await new Promise((r) => setTimeout(r, 280));
    assert.equal(calls, 0);
    s.pause(false);
    assert.equal(
      await Promise.race([
        finished,
        new Promise((resolve) => (timer = setTimeout(() => resolve("timeout"), 7000))),
      ]),
      "end",
    );
    assert.equal(events.filter((x) => x.type === "location").length, 2);
  } finally {
    clearTimeout(timer);
    s.finish("stopped");
  }
  const second = new Session({
    profile: { queue: [{ name: "世界地图巡检" }] },
    device,
    emit: () => {},
    preview() {},
  });
  const count = calls;
  await second.start();
  second.finish("stopped");
  assert.equal(calls, count);
});
