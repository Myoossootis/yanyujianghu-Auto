const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup, prepare, catalog } = require("../app/plans.cjs");
const { run, configure } = require("../app/engine.cjs");
const { initial, due, cooldownKey } = require("../app/state.cjs");
const { trial, attempted } = require("../app/ui/schedule.js");
const { jiuyou, elderVisible, ferryButton } = require("../app/jiuyou.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
const queue = [{ name: "九幽" }];

test("the trial week rolls over on Monday 05:00 in China, including across years", () => {
  const end = new Date("2027-01-04T04:59:59.999+08:00");
  const record = { [trial]: Date.parse("2026-12-28T05:00:00+08:00") };
  assert(attempted(record, end));
  assert(!attempted(record, new Date(+end + 1)));
  assert(!attempted({}, end));
  assert(attempted({ [trial]: +end + 1 }, end), "a clock rollback never enables another tap");
});

test("a scheduled weekly-only plan stays idle after confirmation and does not block daily tasks", () => {
  const s = initial(),
    p = s.profiles[0],
    now = new Date(2026, 11, 12, 10, 15);
  Object.assign(p, { queue, scheduled: true, at: "10:15" });
  s.accepted = true;
  s.cooldowns[cooldownKey(p)] = { [trial]: now.getTime() - 3600000 };
  assert(!due(s, now));
  assert(due(s, new Date(2026, 11, 14, 10, 15)));
  assert.equal(cooldownKey(p), cooldownKey({ ...p, id: 55 }));
  assert.notEqual(cooldownKey(p), cooldownKey({ ...p, role: "other" }));
  p.queue = [...queue, { name: "打野", enabled: false }];
  assert(!due(s, now));
  p.queue[1].enabled = true;
  assert(due(s, now));
});

local("the weekly approach is a single independent action outside the four dungeon entries", () => {
  const c = setup({ getStorage() {}, setStorage() {} });
  const d = catalog(c).tasks.find((t) => t.name === "九幽");
  assert.equal(d.group, "周常");
  assert.equal(d.time, "夜间");
  assert(!d.repeatable);
  const groups = prepare(c, { queue: [...queue, { name: "厂狱", value: 3 }, { name: "天一教", value: 1 }] });
  assert.equal(groups[0].actions[0].id, trial);
  assert.throws(() => prepare(c, { queue: [{ name: "九幽", loop: true }] }), /一次/);
});

local("same-week runs skip 九幽 without any taps or renewed cooldown", async () => {
  const events = [];
  await run({
    profile: { queue },
    cooldowns: { [trial]: Date.now() },
    scan: "before",
    sleep() {},
    log() {},
    emit: (e) => events.push(e),
    call(method) {
      assert.equal(method, "frame");
      return { width: 1600, height: 900, data: Buffer.alloc(1600 * 900 * 4) };
    },
  });
  assert.equal(events.find((e) => e.type === "result").status, "skip");
  assert(!events.some((e) => e.cd || e.type === "scanning"));
});

// Synthetic intensity cells exercise the normalized text reader. No captured game frames.
function inkGrid(code, cols, light = false) {
  const width = cols * 5,
    height = (code.length / cols) * 4,
    data = new Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const digit = +code[Math.floor(y / 4) * cols + Math.floor(x / 5)];
      const fill = ((x % 5) + 5 * (y % 4)) * 9 < digit * 20;
      data[y * width + x] = fill === light ? 0xffffff : 0;
    }
  return { width, height, data };
}
const elderInk = inkGrid(
  "211402604202532046234676405242026800057114874273432696515855666543956238651276552245245471123201265421230054240165401554",
  20,
);
const blank = { width: 100, height: 24, data: new Array(2400).fill(0xffffff) };
test("the team prompt must match twice and persist before sending its only tap", async () => {
  const { confirmTeam } = require("../app/jiuyou-dialog.cjs");
  const boxes = {
    名字: inkGrid(
      "354624455325552245535432563743531156412663324504565212452115622245132751248513144554563415545554341327270265450445305442",
      20,
    ),
    行1: inkGrid(
      "311123123000120110121211323323353202321101212133621454443201120221232221321432434100131121122111432432354101122122222121301211211100001210111201",
      24,
    ),
    按钮1: inkGrid(
      "344247440002410050000605705500000000900028538585702690029200553384746000600465000753858560028528054002253060600242620064",
      20,
      true,
    ),
    按钮2: inkGrid(
      "475742221002412133140828132450010022544207270715200240665559082701660002106522493858428620013065555920052512520222700029",
      20,
      true,
    ),
    按钮3: { ...blank, data: blank.data.map(() => 0) },
  };
  boxes.按钮4 = boxes.按钮3;
  const calls = [];
  const h = { getScreenAreaColors: (b) => b, freeze() {}, getFrame() {}, sleep() {} };
  const c = {
    对话框: boxes,
    v6: {
      popup: { isDialogOpenedAsync: () => true },
      api: { getMapXYAsync: () => ({ isSuccess: true, map: "鬼市", x: 20, y: 4 }) },
      zdjl: {
        click(_, b) {
          assert.equal(b, boxes.按钮1);
          calls.push("click");
        },
      },
    },
  };
  await assert.rejects(
    confirmTeam(c, h, () => false),
    /未重复点击/,
  );
  assert.deepEqual(calls, []);
  await confirmTeam(c, h, () => {
    calls.push("reserve");
    return true;
  });
  assert.deepEqual(calls, ["reserve", "click"]);
  h.sleep = () => {
    boxes.行1 = blank;
  };
  await assert.rejects(
    confirmTeam(c, h, () => assert.fail()),
    /画面发生变化/,
  );
  assert.equal(calls.length, 2);
});
test("a saved trial resumes at the exact leave prompt and verifies two stable Ghost Market frames", async () => {
  const { weekly } = require("../app/jiuyou-flow.cjs");
  const title = inkGrid(
    "454411322021441141401331002110000300016434430254312235314333141000322000431021334543003110113031443334220311101042200322",
    20,
    true,
  );
  const message = inkGrid(
    "433211432311421010221200233433322344743264535454326443543400435343123244747554734342544223323300333434553355742253646543646433533400343644203545643244643345224233435510344445553545010000000111000000000020000000000010",
    36,
    true,
  );
  const left = inkGrid(
    "332301255122320030436514061441565320635254571445522243004262755806323156553453441434123752234403137255552516324335437526",
    20,
  );
  const right = inkGrid(
    "336302221024542044425556010320367740455166883634401776115563758833356027872254645788337652467740515016363253154465415040",
    20,
    true,
  );
  for (const part of [message, right]) part.data = part.data.map((p) => (p ? 0x94210d : 0));
  for (const k of [0.8, 1, 1.2]) {
    const reads = [],
      taps = [],
      saved = [];
    const origin = Math.round(696 * k);
    const parts = new Map(
      [
        [-97, title],
        [-295, message],
        [-256, left],
        [78, right],
      ].map(([x, p]) => [origin + Math.round(x * k), p]),
    );
    const h = {
      getScreenAreaColors: (b) => parts.get(b.x) || blank,
      freeze() {},
      getFrame: () => ({ width: 1600 * k, height: 900 * k }),
      getDeviceInfo: () => ({ height: 900 * k }),
      sleep() {},
      rpc(type, p) {
        saved.push([type, p]);
        return true;
      },
    };
    const c = {
      地形: { centerX: origin },
      右侧: { 城市: { zoom: k / 1.2 } },
      v6: {
        zdjl: { click: (_, b) => taps.push(b) },
        popup: { isInMainAsync: () => true, isDialogOpenedAsync: () => false },
        api: {
          getMapXYAsync() {
            reads.push("pos");
            return { isSuccess: true, map: "鬼市", x: 20, y: reads.length === 1 ? 1 : 3 };
          },
        },
      },
    };
    const io = { profile: { pendingTrial: true }, cooldowns: { [trial]: Date.now() }, log() {}, emit() {} };
    assert.match(await weekly(c, h, io, () => assert.fail("must not restart from elder")), /返回鬼市/);
    assert.equal(taps.length, 1);
    assert(Math.abs(taps[0].x - 851 * k) <= 1 && Math.abs(taps[0].y - 579 * k) <= 1);
    assert.equal(reads.length, 3);
    assert.deepEqual(saved, [["jiuyou", { settled: true }]]);
    const { exitPrompt } = require("../app/jiuyou-exit.cjs");
    parts.set(origin + Math.round(78 * k), left);
    assert.equal(exitPrompt(c, h), null);
  }
});
test("an NPC icon alone or unrelated text cannot identify the elder", () => {
  const icon = { x: 0, y: 0, zoom: 5 / 6 };
  assert(elderVisible({ getScreenAreaColors: () => elderInk }, icon));
  for (const sample of [
    blank,
    { ...blank, data: blank.data.map(() => 0) },
    { ...elderInk, data: [...elderInk.data].reverse() },
  ])
    assert(!elderVisible({ getScreenAreaColors: () => sample }, icon));
});

// Use step 48's actual throughAsync branch and clock decision. Only replace
// the device, route segments and their observed game state.
function routeFixture(start = { map: "洛阳", x: 10, y: 9 }, hour = 2) {
  const calls = [],
    positions = [];
  const screen = { width: 1600, height: 900 };
  const h = {
    getStorage() {},
    setStorage() {},
    sleep() {},
    freeze() {},
    getFrame: () => screen,
    getScreenAreaColors: () => elderInk,
    getScreenAreaColorsAsync: async (b) => ({ ...b, data: new Array(b.width * b.height).fill(0) }),
    click() {
      throw Error("unexpected click");
    },
  };
  const c = setup(h),
    v = c.v6;
  const io = {
    log() {},
    emit(e) {
      if (e.type === "location") positions.push([e.info.map, e.info.x, e.info.y]);
    },
  };
  configure(c, h, {}, screen, io);
  const state = {
    pos: { ...start },
    dialog: !!start.dialog,
    elder: true,
    well: true,
    boat: true,
    land: true,
  };
  v.cursor = { map: start.map, x: start.x, y: start.y };
  v.image.utils.isSame = () => false;
  v.go.byTicketAsync = async () => false;
  v.time.getGameTimeAsync = async () => ({ isSuccess: true, time: hour });
  v.go.toSleepAsync = async (h, time, map) => {
    calls.push(["时辰", time, map, await v.time.checkSleepAsync(h, time)]);
  };
  v.go.toAsync = async (h, x, y) => {
    calls.push(["走", x, y]);
    if (x === 20 && state.stuck) {
      state.stuck--;
      return v.cursor;
    }
    state.pos = { map: v.map, x, y };
    v.cursor = { ...state.pos };
  };
  v.popup.isInMainAsync = async () => !state.dialog;
  v.popup.isDialogOpenedAsync = async () => state.dialog;
  v.popup.openObjectDialogAsync = async () => {
    calls.push(["水井"]);
    return (state.dialog = true);
  };
  v.popup.closeDialogAsync = async () => (state.dialog = false);
  v.popup.openNpcDialogAsync = async () => {
    assert.deepEqual(state.pos, { map: "鬼市", x: 3, y: 7 }, "never open the elder or any other NPC");
    calls.push(["摆渡人"]);
    return (state.dialog = true);
  };
  v.api.getMapXYAsync = async () => ({ isSuccess: true, ...state.pos });
  v.api.findImageAsync = async (h, name) => {
    if (name === "人物") return state.elder;
    if (name === "下井") return state.well;
    if (name === "摆渡") return state.boat;
    throw Error(name);
  };
  v.api.clickButtonAndCheckAsync = async (h, b, name) => {
    assert(b && state.dialog);
    calls.push([name]);
    state.dialog = false;
    if (name === "下井") state.pos = { map: "鬼市", x: 2, y: 6 };
    else if (name === "摆渡") {
      if (state.land) state.pos = { map: "鬼市", x: 5, y: 17 };
    } else throw Error("unexpected button " + name);
  };
  return { state, v, h, c, calls, positions, execute: () => jiuyou(c, h, io, start) };
}

local("step 48 uses its original night rule, verifies the crossing and stops at the elder", async () => {
  const r = routeFixture();
  assert.match(await r.execute(), /已到神秘老者/);
  assert.deepEqual(r.calls, [
    ["时辰", "夜间", "洛阳", ""],
    ["走", 27, 31],
    ["水井"],
    ["下井"],
    ["走", 3, 7],
    ["摆渡人"],
    ["摆渡"],
    ["走", 20, 4],
  ]);
  assert.deepEqual(r.positions, [
    ["洛阳", 27, 31],
    ["鬼市", 2, 6],
    ["鬼市", 3, 7],
    ["鬼市", 5, 17],
    ["鬼市", 20, 4],
  ]);
  assert.equal(r.c.jiuyou, undefined);
});

local("a day start asks shute to sleep and does not use a previous task's cached time", async () => {
  const r = routeFixture(undefined, 7);
  r.v.time.setGameTime(1);
  await r.execute();
  assert.deepEqual(r.calls[0], ["时辰", "夜间", "洛阳", "睡到子时"]);
});

local("an unknown well or boat stops before a tap, and the hooks are always released", async () => {
  for (const [field, button] of [
    ["well", "下井"],
    ["boat", "摆渡"],
  ]) {
    const r = routeFixture();
    r.state[field] = false;
    await assert.rejects(r.execute(), new RegExp(button));
    assert(!r.calls.some((a) => a[0] === button));
    assert(!r.c.jiuyou);
  }
});

local("a failed crossing never starts the walk to the elder or sends a second ferry tap", async () => {
  const r = routeFixture({ map: "鬼市", x: 2, y: 6 });
  r.state.land = false;
  await assert.rejects(r.execute(), /未确认已上岸/);
  assert.deepEqual(r.calls, [["走", 3, 7], ["摆渡人"], ["摆渡"]]);
});
local("resume at the ferry dialog, delayed shore or elder only walks the remaining route", async () => {
  const crossing = routeFixture({ map: "鬼市", x: 3, y: 7, dialog: true });
  await crossing.execute();
  assert.deepEqual(crossing.calls, [["摆渡"], ["走", 20, 4]]);
  const shore = routeFixture({ map: "鬼市", x: 5, y: 17 });
  shore.state.stuck = 1;
  await shore.execute();
  assert.deepEqual(shore.calls, [
    ["走", 20, 4],
    ["走", 20, 4],
  ]);
  const elder = routeFixture({ map: "鬼市", x: 20, y: 4 });
  await elder.execute();
  assert.deepEqual(elder.calls, []);
  elder.state.elder = false;
  await assert.rejects(elder.execute(), /未确认神秘老者/);
});
local("the extra ferry match requires both title and button at the exact Ghost Market landing", async () => {
  const r = routeFixture({ map: "鬼市", x: 3, y: 7, dialog: true });
  r.state.boat = false;
  const who = inkGrid(
    "365553456520440062115551215053007321565112404300522138621412335065235626156354255655536555552055",
    16,
  );
  const boat = inkGrid(
    "132455401314473477355760113672720425854023358472672574511033523204143720135244614225553011526557",
    16,
    true,
  );
  const d = r.c.对话框;
  r.h.getScreenAreaColors = (box) => (box === d.名字 ? who : boat);
  assert.equal(await ferryButton(r.c, r.h), d.按钮1);
  r.state.pos.map = "洛阳";
  assert(!(await ferryButton(r.c, r.h)));
  r.state.pos.map = "鬼市";
  for (const part of [d.名字, d.按钮1]) {
    r.h.getScreenAreaColors = (box) => (box === part ? blank : box === d.名字 ? who : boat);
    assert(!(await ferryButton(r.c, r.h)));
  }
});
