const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup, prepare } = require("../app/plans.cjs");
const { initial, beginRun, nextSettings } = require("../app/state.cjs");
const { Session } = require("../app/session.cjs");
const { chooseEscort, selectPartner, waitAndCollect } = require("../app/escort.cjs");
const { idle90, readRoster, escortView } = require("../app/escort-vision.cjs");
const { createHost, configure, run } = require("../app/engine.cjs");
const { region } = require("./fixture.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
// Synthetic number strokes, separate from the companion name template.
const level = [
  "...#######..............######....",
  "..##########.........##########...",
  ".###.....#####......#####....#....",
  "###........###.....#.#........##..",
  "###........####....###.........#..",
  "###.........###..####..........##.",
  "###.........###....###.........###",
  ".##........####....#...........##.",
  ".##############..###...........###",
  "...##...###.###....###.........###",
  ".....###....###....###.........##.",
  "............###....###.........##.",
  "...........###.....#...........#..",
  "####......####.......##......###..",
  "#####....####........###....####..",
  ".###########..........########....",
  ".....#####..............#.........",
];
test("a battle tag, closed 9 or an 8 in the units digit rules out the companion", () => {
  const bits = level
    .join("")
    .split("")
    .map((x) => +(x === "#"));
  const mark = { bits: Array(37 * 64).fill(0) };
  const check = () => idle90({ width: 34, height: 17, bits }, mark, 1);
  assert(check());
  mark.bits.fill(1, 0, 100);
  assert(!check());
  mark.bits.fill(0);
  for (let y = 8; y <= 10; y++) bits.fill(1, y * 34 + 20, y * 34 + 33);
  assert(!check());
  bits.splice(
    0,
    bits.length,
    ...level
      .join("")
      .split("")
      .map((x) => +(x === "#")),
  );
  for (let y = 9; y <= 13; y++) bits.fill(1, y * 34, y * 34 + 3);
  assert(!check());
});
local(
  "roster reads offset rows, excludes deployed and unknown names, and rechecks the gold button",
  async () => {
    const width = 1600,
      height = 900;
    const screen = { width, height, data: Buffer.alloc(width * height * 4) },
      pixels = new Uint32Array(screen.data.buffer);
    pixels.fill(0xffdeb590);
    const io = {
      profile: {},
      log() {},
      call(k) {
        assert.equal(k, "frame");
        return screen;
      },
    };
    const h = createHost(io),
      c = setup(h);
    configure(c, h, io.profile, h.getFrame(), io);
    const rows = [243, 355, 468, 581, 694];
    const names = ["甲", "乙", "丙", "丁", "戊"];
    for (const cy of rows) {
      for (let j = 0; j < 17; j++)
        for (let x = 0; x < 34; x++)
          if (level[j][x] === "#") pixels[(cy - 8 + j) * width + 899 + x] = 0xff332011;
      if (cy !== 468 && cy !== 355)
        for (let j = 0; j < 40; j++)
          pixels.fill(0xff9a0c0d, (cy - 29 + j) * width + 548, (cy - 29 + j) * width + 572);
    }
    c.v6.image.zdjl.recognizeAsync = async (_, b) => {
      const idx = rows.indexOf(b.y + 28);
      assert(idx >= 0);
      return { data: names[idx], score: idx === 1 ? 62 : 94 };
    };
    h.freeze(true);
    const page = await readRoster(c, h);
    assert.deepEqual(
      page.map((r) => r.y),
      rows,
    );
    assert.deepEqual(
      page.filter((r) => r.eligible).map((r) => r.name),
      ["丙"],
    );
    assert(!page.some((r) => r.selected));
  },
);

test("daytime reflections do not block the receipt, but real options, wrong text and other maps do", async () => {
  const name = region(
    "333332355310261045254440024545460525642001644554044532611333555452444150030352535505416556055555",
    16,
  );
  const prefix = region(
    "233330000253225102165030622565000130434036165065453353000243246333166065533553000242344235032167521233000240242253055036431524100364314245255133000000200000000001000000",
    24,
  );
  const depot = { isSuccess: true, map: "洛阳", x: 33, y: 13 };
  const button = (n) => ({
    width: 211,
    height: 58,
    data: Array(211 * 58)
      .fill(0)
      .fill(0xffffff, 0, n),
  });
  const fields = [name, prefix, button(7), button(2)];
  const box = (x) => ({ x, y: 0, zoom: 1 / 1.2 });
  const c = {
    对话框: { 名字: box(0), 行1: box(1), 按钮1: box(2), 按钮2: box(3) },
    角色选择框: {},
    v6: {
      popup: { isDialogOpenedAsync: () => true },
      api: { getMapXYAsync: () => depot, getEscortAsync: () => "掌柜" },
    },
  };
  const view = escortView(c, { freeze() {}, getFrame() {}, getScreenAreaColors: (b) => fields[b.x] });
  assert.deepEqual(await view.status(true), { state: "receipt" });
  assert.equal(await view.status(), null);
  assert.equal(await view.dialog(), "mission");
  depot.y++;
  assert.equal(await view.status(true), null);
  depot.y--;
  for (let i = 0; i < fields.length; i++) {
    const previous = fields[i];
    fields[i] = i < 2 ? button(0) : button(211 * 20);
    assert.equal(await view.status(true), null);
    fields[i] = previous;
  }
});

local("the follow-up receipt tap lands inside the shute text line, away from dialog options", () => {
  const h = { getStorage() {}, setStorage() {}, click: (...args) => taps.push(args) };
  const c = setup(h),
    taps = [];
  for (const width of [1280, 1600, 1920]) {
    c.phone.setScreen({
      width,
      height: (width * 9) / 16,
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      densityDpi: 320,
    });
    const view = escortView(c, h);
    const d = c.对话框;
    view.depart();
    view.depart(true);
    assert.deepEqual(taps.splice(0), [
      [d.centerX, d.centerY],
      [d.行1.centerX, d.行1.centerY],
    ]);
    assert(d.行1.centerY < d.按钮1.y && d.行1.centerX !== d.centerX);
  }
});
test("resuming a saved dispatch checks the cached guild even when automatic scans are enabled", () => {
  const state = initial(),
    p = state.profiles[0];
  p.queue = [{ name: "运镖", escortMode: "partner" }];
  beginRun(state, "start", p);
  const trip = state.checkpoints[p.id];
  trip.escort = { phase: "confirming", name: "甲", until: 301000 };
  trip.guild = "太乙教";
  p.roleInfo = { guild: "极乐谷" };
  assert.throws(() => beginRun(state, "resume", p), /门派/);
  p.roleInfo.guild = trip.guild;
  assert.deepEqual(beginRun(state, "resume", p), []);
});

local(
  "a saved companion dispatch reaches its own screen checks before role scanning or navigation",
  async () => {
    const screen = { width: 1600, height: 900, data: Buffer.alloc(1600 * 900 * 4) };
    const events = [];
    const io = {
      profile: {
        queue: [{ name: "定位检查" }, { name: "运镖", escortMode: "partner" }],
        pendingEscort: { name: "甲", phase: "confirming", until: Date.now() },
      },
      scan: "before",
      resume: ["skip/定位检查"],
      emit: (e) => events.push(e.type),
      log() {},
      sleep() {},
      call(method) {
        assert.equal(method, "frame");
        return screen;
      },
    };
    await assert.rejects(run(io), /展开左侧/);
    assert.deepEqual(events, ["result", "progress"]);
    io.profile.pendingEscort.phase = "done";
    events.length = 0;
    await run(io);
    assert.deepEqual(events, ["result", "progress", "checkpoint", "result"]);
  },
);

test("changing the escort mode invalidates a checkpoint and a daily schedule", () => {
  const s = initial(),
    p = s.profiles[0];
  p.queue = [{ name: "运镖" }];
  beginRun(s, "start", p);
  const alt = { ...p, scheduled: true, queue: [{ name: "运镖", escortMode: "partner" }] };
  assert.throws(() => beginRun(s, "resume", alt), /配置已更改/);
  assert.throws(() => nextSettings(s, { active: s.active, profiles: [alt] }), /定时/);
  assert.deepEqual(beginRun(s, "resume", p), []);
});
local("escort choices preserve the shute action and do not affect other tasks", () => {
  const c = setup({ getStorage() {}, setStorage() {} });
  const action = (t) => prepare(c, { queue: [t] })[0].actions[0];
  const self = action({ name: "运镖" }),
    partner = action({ name: "运镖", escortMode: "partner" });
  assert.equal(self.escortMode, "self");
  assert.equal(partner.escortMode, "partner");
  assert.equal(partner.id, self.id);
  assert.equal(partner.value, self.value);
  assert.throws(() => action({ name: "运镖", escortMode: "auto" }), /方式/);
  assert.throws(() => action({ name: "巨鲸帮运镖", escortMode: "partner" }), /方式/);
  assert.throws(() => action({ name: "运镖", loop: true }), /一次/);
});
for (const partner of [true, false])
  local(
    "original shute executor takes only the " + (partner ? "partner" : "personal") + " branch",
    async () => {
      const h = {
        getStorage() {},
        setStorage() {},
        sleep() {},
        select() {
          assert.fail("unexpected destination picker");
        },
      };
      const c = setup(h),
        v = c.v6;
      c.phone.setScreen({ width: 1600, height: 900, left: 0, right: 0, top: 0, bottom: 0, densityDpi: 320 });
      const [a] = prepare(c, { queue: [{ name: "运镖", ...(partner ? { escortMode: "partner" } : {}) }] })[0]
        .actions;
      const calls = [];
      const steps = v.executor.get(a);
      v.popup.openNpcDialogAsync = v.popup.openSubmitNpcDialogAsync = async () => true;
      v.popup.closeDialogAsync =
        v.popup.closeLongTimeDialogAsync =
        v.popup.clickDialogForFastAsync =
          async () => {};
      v.zdjl.sleep = v.zdjl.toast = () => {};
      v.data.actionCache.save = () => {};
      v.api.getDialogTextLengthAsync = async () => 20;
      v.api.getEscortLevelAsync = async () => 1;
      v.api.findImageAsync = async () => c.对话框.按钮3;
      v.api.clickButtonAndCheckAsync = async (h, b, label) => calls.push(label);
      v.api.getEscortAsync = async () => {
        calls.push("读目的地");
        return "掌柜";
      };
      v.go.farAsync = async (h, from, to) => calls.push(to.map);
      c.chooseEscort = async () => {
        calls.push("方式");
        return partner;
      };
      assert.equal(await steps.executeAsync(h), true);
      assert.deepEqual(calls, [
        "运镖按钮",
        "低、中、高级镖",
        "方式",
        ...(partner ? [] : ["读目的地", "敦煌", "送镖"]),
      ]);
    },
  );
function fixture() {
  let time = 1000,
    stage = "choice",
    page = 0,
    selected = false,
    arrive = 301000;
  const log = [],
    calls = [],
    records = [];
  const h = {
    sleep(ms) {
      time += ms;
    },
    rpc(method, info) {
      assert.equal(method, "escort");
      records.push(info.phase);
      return true;
    },
  };
  const view = {
    dialog: () => stage,
    choose(partner) {
      calls.push(partner ? "伙伴" : "亲自");
      stage = partner ? "list" : "mission";
    },
    roster() {
      return page
        ? [
            { name: "甲", y: 243, eligible: false },
            { name: "乙", y: 468, eligible: true, selected },
          ]
        : [{ name: "甲", y: 197, eligible: false }];
    },
    scroll() {
      page++;
      calls.push("滑动");
    },
    select(y) {
      assert.equal(y, 468);
      selected = true;
      calls.push("选择");
    },
    confirm(y) {
      assert.equal(y, 468);
      assert.equal(records.at(-1), "confirming");
      calls.push("派出");
      stage = "mission";
    },
    depart() {
      calls.push("发车");
      stage = "main";
      arrive = time + 300000;
    },
    status(acceptReceipt) {
      if (stage === "mission") return acceptReceipt ? { state: "receipt" } : null;
      return stage === "paid"
        ? { state: "", money: 30.325 }
        : time < arrive
          ? { state: "running", money: -1 }
          : { state: "ready", money: 20.029 };
    },
    open() {
      assert(time >= arrive);
      stage = "reward";
      calls.push("打开");
    },
    collect() {
      assert.equal(records.at(-1), "claiming");
      stage = "paid";
      calls.push("领银");
    },
  };
  return {
    h,
    view,
    calls,
    records,
    log,
    now: () => time,
    run: (partner = true) =>
      chooseEscort(
        h,
        view,
        (x) => log.push(x),
        partner,
        () => time,
      ),
  };
}
test("partner scans extra pages, waits five minutes and verifies the actual payout", async () => {
  const f = fixture();
  assert.equal(await f.run(), true);
  assert.deepEqual(f.calls, ["伙伴", "滑动", "选择", "派出", "发车", "打开", "领银"]);
  assert.deepEqual(f.records, ["confirming", "running", "claiming", "done"]);
  assert.match(f.log.at(-1), /10 两 296 文/);
  assert(f.now() > 301000 && f.now() < 320000);
});
test("personal mode verifies the new dialog and defers the original route to shute", async () => {
  const f = fixture();
  assert.equal(await f.run(false), false);
  assert.deepEqual(f.calls, ["亲自"]);
  assert.equal(await f.run(false), false);
  await assert.rejects(f.run(true), /没有伙伴/);
  assert.deepEqual(f.calls, ["亲自"]);
});
test("a stuck or unrelated dialog cannot open a manual destination prompt", async () => {
  const f = fixture();
  f.view.dialog = () => "choice";
  await assert.rejects(f.run(false), /目的地对话/);
  f.view.dialog = () => "other";
  await assert.rejects(f.run(true), /未确认/);
  assert.deepEqual(f.calls, ["亲自"]);
});
test("no eligible idle companion or changing rows never sends a companion", async () => {
  const f = fixture();
  f.view.roster = () => [{ name: "甲", eligible: false, y: 228 }];
  await assert.rejects(selectPartner(f.h, f.view), /未找到/);
  assert.deepEqual(f.calls, ["滑动"]);
  f.view.roster = () => [
    {
      name: f.calls.includes("选择") ? "丙" : "乙",
      eligible: true,
      selected: f.calls.includes("选择"),
      y: 468,
    },
  ];
  await assert.rejects(f.run(), /姓名/);
  assert.deepEqual(f.records, []);
  assert(!f.calls.includes("派出"));
});
test("confirmation and payout must be recorded before a tap", async () => {
  for (const phase of ["confirming", "claiming"]) {
    const f = fixture(),
      save = f.h.rpc;
    f.h.rpc = (m, p) => (p.phase === phase ? false : save(m, p));
    await assert.rejects(f.run(), /记录/);
    assert(!f.calls.includes(phase === "claiming" ? "领银" : "派出"));
  }
});
test("late arrival, wrong payout menu and unchanged balance do not count as success", async () => {
  const a = fixture();
  a.view.status = () => ({ state: "running", money: -1 });
  await assert.rejects(a.run(), /超时/);
  assert(!a.calls.includes("打开"));
  const b = fixture();
  b.view.open = () => {};
  await assert.rejects(b.run(), /领取报酬/);
  assert(!b.calls.includes("领银"));
  const c = fixture();
  const status = c.view.status;
  c.view.status = (allow) => (c.calls.includes("领银") ? { state: "", money: 20.029 } : status(allow));
  await assert.rejects(c.run(), /银两增加/);
  assert.equal(c.records.at(-1), "claiming");
  assert.equal(c.calls.filter((x) => x === "领银").length, 1);
});
test("a delayed receipt can be advanced once without reselecting or redispatching the partner", async () => {
  const f = fixture(),
    read = f.view.status;
  f.h.sleep(1_300_000);
  f.view.status = (allow) => {
    if (f.calls.includes("发车")) return read(allow);
    return allow ? { state: "receipt" } : null;
  };
  const start = f.now();
  await waitAndCollect(f.h, f.view, () => {}, { name: "乙", phase: "confirming", until: 301000 }, f.now);
  assert.deepEqual(f.calls, ["发车", "打开", "领银"]);
  assert.deepEqual(f.records, ["running", "claiming", "done"]);
  assert(f.now() >= start + 300000);
});
test("a manually dismissed receipt can transition to running despite an expired original estimate", async () => {
  const f = fixture(),
    read = f.view.status;
  f.h.sleep(1_300_000);
  const arrival = f.now() + 80_000;
  let frames = 0;
  f.view.status = (allow) => {
    // A single receipt frame before a manual tap does not authorize a second tap.
    if (!frames++) return { state: "receipt" };
    return f.now() < arrival ? { state: "running", money: -1 } : read(allow);
  };
  await waitAndCollect(f.h, f.view, () => {}, { name: "乙", phase: "confirming", until: 301000 }, f.now);
  assert.deepEqual(f.calls, ["打开", "领银"]);
  assert.deepEqual(f.records, ["running", "claiming", "done"]);
  assert(f.now() >= arrival && f.now() < arrival + 20000);
});
test("a first tap that only reveals the receipt text allows one verified body tap, never a second dispatch", async () => {
  const f = fixture();
  const advance = f.view.depart,
    status = f.view.status;
  let taps = 0,
    checks = 0;
  f.view.status = (allow) => {
    const result = status(allow);
    if (result?.state === "receipt") checks++;
    return result;
  };
  f.view.depart = (retry = false) => {
    assert.equal(checks, 2);
    checks = 0;
    assert.equal(retry, taps++ === 1);
    if (retry) advance();
  };
  await f.run();
  assert.equal(taps, 2);
  assert.deepEqual(f.calls, ["伙伴", "滑动", "选择", "派出", "发车", "打开", "领银"]);
  assert.deepEqual(f.records, ["confirming", "running", "claiming", "done"]);
});
test("manual dismissal during the recheck and a slow tracker never cause a second tap", async () => {
  const f = fixture(),
    status = f.view.status;
  let frames = 0;
  f.view.status = (allow) => {
    if (f.calls.includes("发车")) {
      if (++frames === 1) return allow ? { state: "receipt" } : null;
      if (frames < 11) return null;
    }
    return status(allow);
  };
  await f.run();
  assert.deepEqual(f.calls, ["伙伴", "滑动", "选择", "派出", "发车", "打开", "领银"]);
});
test("an unexpected dialog after the first receipt tap stops with the confirming checkpoint intact", async () => {
  const f = fixture(),
    status = f.view.status;
  f.view.status = (allow) => (f.calls.includes("发车") ? null : status(allow));
  await assert.rejects(f.run(), /点击回执后未确认/);
  assert.deepEqual(f.records, ["confirming"]);
  assert.deepEqual(f.calls, ["伙伴", "滑动", "选择", "派出", "发车"]);
});
test("a stuck receipt is bounded to two taps and an underway checkpoint cannot advance it", async () => {
  for (const phase of ["confirming", "running"]) {
    const f = fixture();
    f.view.status = () => ({ state: "receipt" });
    await assert.rejects(
      waitAndCollect(f.h, f.view, () => {}, { name: "乙", phase, until: 301000 }, f.now),
      /未重复派出/,
    );
    assert.deepEqual(f.calls, phase === "confirming" ? ["发车", "发车"] : []);
    assert.deepEqual(f.records, []);
  }
});
test("resuming an already timed-out running journey does not grant an unbounded new wait", async () => {
  const f = fixture();
  f.h.sleep(1_300_000);
  f.view.status = () => ({ state: "running", money: -1 });
  const start = f.now();
  await assert.rejects(
    waitAndCollect(f.h, f.view, () => {}, { name: "乙", phase: "running", until: 301000 }, f.now),
    /等待超时/,
  );
  assert(f.now() - start < 1000);
  assert.deepEqual(f.calls, []);
});
test("resume can collect a verified delivery, never dispatch or repeat a claim", async () => {
  for (const phase of ["running", "confirming", "claiming", "done"]) {
    const f = fixture();
    f.h.sleep(400000);
    const work = waitAndCollect(f.h, f.view, () => {}, { name: "乙", phase, until: 301000 }, f.now);
    if (phase === "claiming") await assert.rejects(work, /已尝试/);
    else await work;
    assert.deepEqual(f.calls, ["running", "confirming"].includes(phase) ? ["打开", "领银"] : []);
  }
});
test("unreadable or obscured mission tracker does not trigger another dispatch", async () => {
  const f = fixture();
  f.view.status = () => null;
  await assert.rejects(
    waitAndCollect(f.h, f.view, () => {}, { name: "乙", phase: "confirming", until: 301000 }, f.now),
    /展开左侧/,
  );
  assert.deepEqual(f.calls, []);
});
test("the session excludes travel time, rejects stale frames and enforces phase order", async () => {
  const saved = [],
    q = [{ name: "运镖", escortMode: "partner" }];
  const s = new Session({
    profile: { queue: q },
    device: {},
    emit(e) {
      saved.push(e.info);
      return true;
    },
  });
  let reply;
  const worker = (s.worker = {});
  s.reply = (_, res) => {
    reply = res;
  };
  s.active = "运镖";
  const send = async (phase) => {
    await s.rpc({ method: "escort", params: { phase, name: "乙", until: 301000 } }, worker);
    return reply;
  };
  try {
    assert.match((await send("confirming")).error, /过期/);
    s.frameEpoch = s.pauseEpoch;
    assert.match((await send("claiming")).error, /状态不符/);
    assert.equal((await send("confirming")).result, true);
    assert.match((await send("confirming")).error, /状态不符/);
    assert.equal((await send("running")).result, true);
    assert.equal(s.waiting, true);
    assert.equal((await send("claiming")).result, true);
    assert.equal(s.waiting, false);
    assert.match((await send("claiming")).error, /状态不符/);
    assert.equal((await send("done")).result, true);
    assert.deepEqual(
      saved.map((x) => x.phase),
      ["confirming", "running", "claiming", "done"],
    );
  } finally {
    s.worker = null;
    s.finish("end");
  }
});
