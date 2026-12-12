const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Session } = require("../app/session.cjs");
const { initial, read, cooldownKey } = require("../app/state.cjs");
const { readTrials, reserveTrial, finishTrial } = require("../app/jiuyou-store.cjs");
const { trial, attempted } = require("../app/ui/schedule.js");
const { bonusCount, play } = require("../app/jiuyou-flow.cjs");
const { chooseAttack } = require("../app/jiuyou-bonus.cjs");
const { stoneDoor, nextMove, seekExit, confirmExit } = require("../app/jiuyou-exit.cjs");

function withLedger(fn) {
  const root = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, "jiuyou-"));
  try {
    return fn(dir);
  } finally {
    assert.equal(path.dirname(fs.realpathSync(dir)), root);
    for (const name of ["jiuyou.json", "jiuyou.json.pending"]) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
    fs.rmdirSync(dir);
  }
}
test("a confirmation survives a crash before the plan save, even after switching profiles", () =>
  withLedger((dir) => {
    const p = initial().profiles[0],
      key = cooldownKey(p),
      now = new Date("2026-12-12T22:34:56+08:00");
    assert(reserveTrial(dir, p, now));
    assert.equal(readTrials(dir)[key].stage, "confirming");
    assert(attempted(read(dir).cooldowns[key], now));
    assert(!reserveTrial(dir, { ...p, id: 5 }, now));
    assert(reserveTrial(dir, { ...p, role: "乙" }, now));
    assert(finishTrial(dir, p, now));
    assert.equal(readTrials(dir)[key].stage, "settled");
    assert(!reserveTrial(dir, p, new Date("2026-12-14T04:59:59+08:00")));
    assert(reserveTrial(dir, p, new Date("2026-12-14T05:00:00+08:00")));
    assert.deepEqual(fs.readdirSync(dir), ["jiuyou.json"]);
  }));
test("a crossing of the reset during the trial also prevents another entry", () =>
  withLedger((dir) => {
    const p = initial().profiles[0];
    const start = new Date("2026-12-14T04:59:59+08:00"),
      end = new Date(+start + 2000);
    assert(reserveTrial(dir, p, start));
    assert(finishTrial(dir, p, end));
    assert(!reserveTrial(dir, p, end));
  }));
test("a bad ledger or another writer prevents entry and is never overwritten", () =>
  withLedger((dir) => {
    const p = initial().profiles[0],
      file = path.join(dir, "jiuyou.json");
    fs.writeFileSync(file, '{"__proto__":{"at":1}}');
    assert.throws(() => reserveTrial(dir, p), /记录异常/);
    assert.equal(fs.readFileSync(file, "utf8"), '{"__proto__":{"at":1}}');
    fs.writeFileSync(file + ".pending", "busy");
    assert.throws(() => reserveTrial(dir, p), /EEXIST/);
    assert.equal(fs.readFileSync(file + ".pending", "utf8"), "busy");
  }));
test("confirmation requires a fresh frame, an enabled weekly task and a successful save", async () => {
  let reply,
    ack = false;
  const s = new Session({
    profile: { queue: [{ name: "九幽" }] },
    device: {},
    emit: (e) => e.type === "jiuyou" && ack,
  });
  const worker = (s.worker = {});
  s.reply = (_, r) => (reply = r);
  const send = async (params = {}) => {
    await s.rpc({ method: "jiuyou", params }, worker);
    return reply;
  };
  try {
    assert.match((await send()).error, /当前任务/);
    s.active = "九幽";
    assert.match((await send()).error, /画面/);
    s.frameEpoch = s.pauseEpoch;
    s.lastFrame = {};
    assert.match((await send()).error, /写入失败/);
    assert(!s.cooldowns[trial]);
    ack = true;
    assert.equal((await send()).result, true);
    assert.match((await send()).error, /已记录/);
    assert.equal((await send({ settled: true })).result, true);
    assert.match((await send()).error, /已记录/);
  } finally {
    s.worker = null;
    s.finish("end");
  }
});

function sequence(screens, count = 25) {
  const calls = [],
    logs = [];
  const ops = { read: () => screens.shift(), sleep() {}, log: (msg) => logs.push(msg) };
  for (const name of [
    "approach",
    "choose",
    "start",
    "confirm",
    "openQuick",
    "runQuick",
    "closeQuick",
    "attack",
    "findExit",
    "settle",
  ])
    ops[name] = () => {
      calls.push(name);
      if (name === "attack") return count;
    };
  return { calls, logs, ops };
}
const observed = [
  { type: "elder" },
  { type: "trial" },
  { type: "confirm" },
  { type: "entry", floor: 1 },
  { type: "quick" },
  null,
  { type: "quick" },
  { type: "result" },
  { type: "bonus" },
  { type: "map", floor: 76 },
];
test("a complete route has one ordered action per screen, even with slow battle redraws", async () => {
  const { ops, calls, logs } = sequence([...observed]);
  assert.match(await play(null, ops), /返回鬼市/);
  assert.deepEqual(calls, [
    "approach",
    "choose",
    "start",
    "confirm",
    "openQuick",
    "runQuick",
    "closeQuick",
    "attack",
    "findExit",
    "settle",
  ]);
  assert.match(logs.join(""), /第 76 关.*预计 25 次.*攻击 25 次/);
});
test("resuming a result, bonus, corridor or exit prompt never restarts battle", async () => {
  for (const [i, order] of [
    [7, ["closeQuick", "attack", "findExit", "settle"]],
    [8, ["attack", "findExit", "settle"]],
    [9, ["findExit", "settle"]],
  ]) {
    const { ops, calls } = sequence(observed.slice(i + 1));
    await play(observed[i], ops);
    assert.deepEqual(calls, order);
  }
  const { ops, calls } = sequence([]);
  await play({ type: "exit" }, ops);
  assert.deepEqual(calls, ["settle"]);
});
test("unknown transitions and failed saves do not repeat a click or advance", async () => {
  const a = sequence([{ type: "map", floor: 1 }]);
  await assert.rejects(play({ type: "confirm" }, a.ops), /快捷战斗/);
  assert.deepEqual(a.calls, ["confirm"]);
  const b = sequence([{ type: "map", floor: 76 }]);
  await assert.rejects(play({ type: "quick" }, b.ops), /快捷战斗结算/);
  assert.deepEqual(b.calls, ["runQuick"]);
  const d = sequence([]);
  await assert.rejects(play({ type: "bonus" }, d.ops), /九幽地图/);
  assert.deepEqual(d.calls, ["attack"]);
});
test("three-win estimates are diagnostic only, including a variable number of attack bonuses", async () => {
  assert.equal(bonusCount(1, 76), 25);
  assert.equal(bonusCount(1, 75), 24);
  assert.equal(bonusCount(70, 76), 2);
  assert.equal(bonusCount(50, 49), null);
  assert.equal(bonusCount(1, undefined), null);
  const { ops, logs, calls } = sequence(observed.slice(4), 19);
  await play(observed[3], ops);
  assert.match(logs[0], /预计 25 次.*攻击 19 次/);
  assert.equal(calls.filter((x) => x === "attack").length, 1);
});
function actions() {
  const taps = [];
  return {
    taps,
    c: { v6: { zdjl: { click: (_, point) => taps.push(point) } } },
    h: { sleep() {} },
    io: { log() {} },
  };
}
const choice = (n) => ({
  attack: { x: 415 + n, y: 334 },
  meter: Array.from({ length: 500 }, (_, i) => +(i % 32 < n)),
});
test("one tap per stable grid, including a vanished frame and changing percentages", async () => {
  const { c, h, io, taps } = actions();
  const values = [0, 0, 0, null, 5, 5, 5, 14, 14, 14, 17, 17, 17, null, null, null];
  assert.equal(
    await chooseAttack(c, h, io, () => {
      const n = values.shift();
      return n === null ? null : choice(n);
    }),
    4,
  );
  assert.deepEqual(
    taps.map((t) => t.x),
    [415, 420, 429, 432],
  );
});
test("unchanged meter, missing meter and moving selection stop instead of blind clicks", async () => {
  for (const [read, n] of [
    [() => choice(1), 1],
    [() => ({ ...choice(1), meter: null }), 0],
  ]) {
    const { c, h, io, taps } = actions();
    await assert.rejects(chooseAttack(c, h, io, read), /加成/);
    assert.equal(taps.length, n);
  }
  const { c, h, io, taps } = actions();
  let i = 0;
  await assert.rejects(
    chooseAttack(c, h, io, () => choice(i++)),
    /选项发生变化/,
  );
  assert.equal(taps.length, 0);
});

// Synthetic grayscale cells model a dark stone doorway without storing screenshots.
const field = { left: 33, top: 65, right: 1360, bottom: 820, centerX: 696, centerY: 442 };
const door =
  "245442233322475367533343576334476432566346543742487631344751465530002852287540002853176430002864256530112864443345663653445454774842444444333521";
function viewport() {
  const screen = { width: 1600, height: 900, data: Buffer.alloc(1600 * 900 * 4) };
  function add(x, y, light = 8, code = door) {
    for (let j = 0; j < 72; j++)
      for (let i = 0; i < 48; i++) {
        const v = Number(code[12 * Math.floor(j / 6) + Math.floor(i / 4)]) * light;
        screen.data[((y + j) * 1600 + x + i) * 4 + 1] = v;
      }
  }
  return { screen, add };
}
test("finds a dark arch after camera clamping and rejects ambiguous or non-door scenery", () => {
  const { screen, add } = viewport();
  const find = () => stoneDoor(screen, field, 1);
  assert.equal(find(), null);
  add(502, 207, 8, "223344556677".repeat(12));
  assert.equal(find(), null);
  add(1110, 361, 5);
  const p = find();
  assert(p && Math.abs(p.x - 1134) <= 2 && Math.abs(p.y - 406) <= 2);
  add(701, 530);
  assert.equal(find(), null);
});
test("replays the right-hand corridor, then waits for a positive exit prompt", async () => {
  const { screen, add } = viewport();
  add(1110, 361);
  const { c, h, io, taps } = actions();
  c.地形 = field;
  c.phone = { grid: { width: 90, height: 45 } };
  h.getFrame = () => screen;
  h.getScreenAreaColors = () => ({ data: [0x171515] });
  const waypoints = [
    [8, 16],
    [11, 15],
    [16, 14],
    [17, 9],
    [16, 4],
    [18, 1],
  ];
  const read = () => {
    if (taps.length === waypoints.length) return { prompt: true };
    const [x, y] = waypoints[taps.length],
      view = { x, y, floor: 76 };
    return { view, move: nextMove(c, h, view) };
  };
  await seekExit(c, h, io, read);
  assert.deepEqual(
    taps.slice(0, 5).map((p) => [p.x, p.y]),
    [
      [1056, 532],
      [1236, 622],
      [1236, 262],
      [1056, 172],
      [1146, 397],
    ],
  );
  assert.equal(taps.length, 6);
  assert(Math.abs(taps[5].x - 1134) <= 2);
});
test("a red marker, different map or failed walk stops without repeating the target", async () => {
  const { c, h, io, taps } = actions();
  c.地形 = field;
  c.phone = { grid: { width: 90, height: 45 } };
  h.getFrame = () => viewport().screen;
  h.getScreenAreaColors = () => ({ data: Array(100).fill(0xcc1212) });
  const view = { x: 8, y: 16, floor: 76 };
  assert.equal(nextMove(c, h, view), null);
  h.getScreenAreaColors = () => ({ data: [0] });
  assert.equal(nextMove(c, h, view), null);
  assert.equal(nextMove(c, h, { x: 4, y: 4 }), null);
  const read = () => ({ view, move: { point: { x: 1056, y: 532 }, x: 11, y: 15 } });
  await assert.rejects(seekExit(c, h, io, read), /通道坐标/);
  assert.equal(taps.length, 1);
});
test("a missing exit title never sends a settlement tap", async () => {
  const { c, h, taps } = actions();
  c.地形 = field;
  c.右侧 = { 城市: { zoom: 5 / 6 } };
  h.freeze = () => {};
  h.getFrame = () => {};
  h.getDeviceInfo = () => ({ height: 900 });
  h.getScreenAreaColors = () => ({ width: 5, height: 5, data: Array(25).fill(0) });
  await assert.rejects(confirmExit(c, h), /保留收益/);
  assert.equal(taps.length, 0);
});
