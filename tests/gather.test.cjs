const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { setup, prepare } = require("../app/plans.cjs");
const { createHost, configure, perform, run } = require("../app/engine.cjs");
const { stockEmpty, resourceButton, inProgress, gatherNode, herbLine } = require("../app/gather.cjs");
const { synthetic } = require("./fixture.cjs");

const local = existsSync(sourcePath) ? test : test.skip;

function fixture(name, frame = synthetic(1600, 900)) {
  const events = [];
  const io = {
    profile: { queue: [{ name, selected: { 0: 1 } }] },
    call(method) {
      assert.equal(method, "frame");
      return frame;
    },
    emit(e) {
      events.push(e);
    },
    sleep() {},
    log() {},
  };
  return { events, io };
}

function point(name, frame) {
  const { io } = fixture(name, frame);
  const host = createHost(io);
  const c = setup(host, io.profile);
  const [action] = prepare(c, io.profile)[0].actions;
  configure(c, host, io.profile, host.getFrame(), io);
  const v = c.v6;
  // Exercise the real executor, without travelling to the destination.
  v.go.farAsync = async () => true;
  const performPoint = () => perform(c, host, action, io);
  const skipped = async () => {
    const cd = action.cd;
    await assert.rejects(performPoint(), (err) => err instanceof v.error.ActionDisabled);
    assert.equal(action.cd, cd);
    assert(!v.data.actionExecuteTime.getEndTime(action.id));
  };
  return { c, host, v, action, performPoint, skipped };
}

function pixels(width, height, color) {
  return { width, height, data: new Uint32Array(width * height).fill(color) };
}

// Draw right-aligned digits on a light panel, including a two-digit count ending in zero.
function stock(value) {
  const image = pixels(1000, 220, 0xe8dbc2);
  for (const [i, digit] of [...String(value)].reverse().entries()) {
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 18; x++) {
        const outline = x < 2 || x >= 16 || y < 2 || y >= 18;
        const ink = digit === "1" ? x >= 16 : outline || (digit === "8" && y === 10);
        if (ink) image.data[(191 + y) * image.width + 961 - i * 24 + x] = 0x472d22;
      }
    }
  }
  return image;
}

function button(ink = 0xffedc3) {
  const image = pixels(240, 60, 0x68341c);
  // Synthetic light strokes roughly matching the spacing of the four characters.
  const heights = [9, 14, 11, 5, 12, 16, 8, 7, 13, 12, 3, 15, 16, 9];
  for (const [i, h] of heights.entries()) {
    for (let y = 0; y < h; y++) {
      const start = (22 + y) * image.width + 50 + 10 * i;
      image.data.fill(ink, start, start + 10);
    }
  }
  return image;
}

function progress(span) {
  const image = pixels(100, 40, 0xdbc8af);
  for (let y = 18; y <= 23; y++) {
    const start = y * image.width + 10;
    image.data.fill(0xd4822d, start, start + Math.floor(span / 2));
    image.data.fill(0x291f19, start + Math.floor(span / 2), start + span);
  }
  return image;
}

// Approximate the two herb-basket messages with coarse dark stripes. No
// captured pixels or text from a player's device are required by these tests.
function basketMessage(line) {
  const heights = [
    [7, 9, 11, 9, 10, 12, 8, 8, 7, 7, 1, 8, 10, 12, 9, 8, 9, 11, 8, 7, 11, 10, 14, 5, 0, 0, 0, 0, 0, 0, 0, 1],
    [
      8, 10, 8, 8, 10, 10, 7, 2, 4, 7, 11, 7, 11, 10, 14, 4, 5, 10, 11, 10, 15, 8, 9, 10, 10, 9, 8, 11, 11, 1,
      8, 4,
    ],
  ];
  const image = pixels(864, 176, 0xead7b2);
  for (const [i, height] of heights[line].entries()) {
    for (let y = 0; y < height; y++) {
      const start = (20 + y) * image.width + i * 27;
      image.data.fill(0x382418, start, start + 27);
    }
  }
  return image;
}

test("herb notices are distinguished from each other and ordinary blank dialogs", () => {
  assert.equal(herbLine(basketMessage(0)), 0);
  assert.equal(herbLine(basketMessage(1)), 1);
  assert.equal(herbLine(pixels(864, 176, 0xead7b2)), -1);
});

test("the stock counter distinguishes a lone zero from 1, 8, 10 and a blank panel", () => {
  assert(stockEmpty(stock(0)));
  for (const n of [1, 8, 10, ""]) assert(!stockEmpty(stock(n)));
});

test("resource text must contrast with the button and a progress bar must span most of the row", () => {
  assert(resourceButton(button()));
  assert(!resourceButton(button(0x996132)));
  assert(!resourceButton(pixels(240, 60, 0xffffff)));
  assert(inProgress(progress(74)));
  assert(!inProgress(progress(46)));
});

class Skipped extends Error {}

function nodeFixture(states, { slot = 2, x = 25, choice } = {}) {
  const panel = { 按钮: "collect", 主体: "stock", 进度条: "bar" };
  const dialog = { 主体: "dialog" };
  const blank = pixels(864, 176, 0xead7b2);
  const main = ["main", "closed", "noEntry", "moved"];
  const icons = { 图标2: "resource", 图标3: "puppet" };
  const action = { map: "洛阳", x: 25, y: 2, objectName: "甘草" };
  const clicks = [],
    logs = [],
    frames = [];
  let state,
    frozen = false;
  const host = {
    freeze(on) {
      frozen = on;
    },
    getFrame(force) {
      assert(force && frozen);
      assert(frames.length < states.length, "unexpected extra frame");
      state = states[frames.length];
      frames.push(state);
    },
    getScreenAreaColors(area) {
      assert(frozen);
      if (area === panel.按钮) return state === "unknown" ? button(0x73482e) : button();
      if (area === panel.主体) return stock(state === "empty" ? 0 : 1);
      if (area === panel.进度条) return progress(state === "busy" ? 74 : 0);
      if (area === dialog.主体) {
        if (state === "herbs") return basketMessage(0);
        if (state === "basket") return basketMessage(1);
        return blank;
      }
      assert.fail("unexpected sample area " + area);
    },
    sleep() {},
  };
  const v6 = {
    error: { ActionDisabled: Skipped },
    api: { getMapXYAsync: async () => ({ ...action, x: state === "moved" ? x - 1 : x, isSuccess: true }) },
    popup: {
      isInMainAsync: async () => main.includes(state),
      isDialogOpenedAsync: async () => !main.includes(state),
      existedButtonAsync: async (_, box, index = 0) => {
        assert(frozen);
        return choice === (box === panel ? "resource" : "dialog" + index);
      },
      existedIconAsync: async (_, symbol, area) => {
        assert.equal(symbol, "八卦");
        assert.equal(area, icons.图标2);
        return state !== "noEntry" && area === icons["图标" + slot] ? area : null;
      },
      clickPanelForCloseDialogAsync: async () => {
        assert(!frozen);
        clicks.push("dismiss");
      },
    },
    zdjl: {
      click(_, area) {
        assert(!frozen);
        clicks.push(area);
      },
    },
  };
  const collect = () =>
    gatherNode({ v6, 采集框: panel, 对话框: dialog, 右侧: icons }, host, action, (text) => logs.push(text));
  return { collect, clicks, logs, frames };
}

test("missing resources and a puppet in slot three never trigger clicks", async () => {
  for (const slot of [null, 3]) {
    const node = nodeFixture(["main"], { slot });
    await assert.rejects(node.collect(), Skipped);
    assert.deepEqual(node.clicks, []);
  }
});

test("harvest waits for two closed frames and verifies zero stock before reporting success", async () => {
  const states = [
    "main",
    "ready",
    "idle",
    "busy",
    "closed",
    "busy",
    "idle",
    "closed",
    "closed",
    "main",
    "empty",
    "closed",
  ];
  const node = nodeFixture(states);
  assert.equal(await node.collect(), true);
  assert.deepEqual(node.frames, states);
  assert.deepEqual(node.clicks, ["resource", "collect", "resource", "dismiss"]);
  assert.equal(node.logs.filter((line) => line.includes("采集中")).length, 1);
  assert.match(node.logs.at(-1), /已核实剩余资源为 0/);
});

const ordinary = ["main", "ready", "busy", "closed", "closed"];
const interrupted = ["main", "ready", "busy", "herbs", "basket", "closed", "closed"];

test("ordinary progress never authorizes a blind second harvest if stock is nonzero", async () => {
  const node = nodeFixture([...ordinary, "main", "ready"]);
  await assert.rejects(node.collect(), /仍有资源/);
  assert.deepEqual(node.clicks, ["resource", "collect", "resource"]);
});

test("lost entry, changed position and unknown buttons fail the post-harvest check", async () => {
  for (const [after, reason] of [
    [["noEntry"], /无法复核余量/],
    [["moved"], /核实到达/],
    [["main", "unknown"], /按钮/],
  ]) {
    const node = nodeFixture([...ordinary, ...after]);
    await assert.rejects(node.collect(), reason);
    assert.deepEqual(
      node.clicks,
      after.length === 1 ? ["resource", "collect"] : ["resource", "collect", "resource"],
    );
  }
});

test("a herb basket advances both recognized lines and stops at zero stock", async () => {
  const node = nodeFixture([...interrupted, "main", "empty", "closed"]);
  assert.equal(await node.collect(), true);
  assert.deepEqual(node.clicks, ["resource", "collect", "dialog", "dialog", "resource", "dismiss"]);
  assert(node.logs.some((line) => line.includes("捡到药篓")));
});

test("only the complete herb notice sequence allows one retry with verified remaining stock", async () => {
  const node = nodeFixture([...interrupted, ...ordinary, "main", "empty", "closed"]);
  assert.equal(await node.collect(), true);
  assert.deepEqual(node.clicks, [
    "resource",
    "collect",
    "dialog",
    "dialog",
    "resource",
    "collect",
    "resource",
    "dismiss",
  ]);
  const stalled = nodeFixture([...interrupted, ...interrupted, "main", "ready"]);
  await assert.rejects(stalled.collect(), /仍有资源/);
  assert.equal(stalled.clicks.filter((tap) => tap === "collect").length, 2);
});

test("incomplete, repeated or reversed herb messages do not authorize another collection", async () => {
  const incomplete = nodeFixture(["main", "ready", "busy", "herbs", "closed", "closed", "main", "ready"]);
  await assert.rejects(incomplete.collect(), /仍有资源/);
  assert.deepEqual(incomplete.clicks, ["resource", "collect", "dialog", "resource"]);
  for (const messages of [["basket"], ["herbs", "herbs"]]) {
    const node = nodeFixture(["main", "ready", "busy", ...messages]);
    await assert.rejects(node.collect(), /未确认的画面/);
    assert.deepEqual(
      node.clicks,
      messages.length === 1 ? ["resource", "collect"] : ["resource", "collect", "dialog"],
    );
  }
});

test("an interactive choice blocks even a matching herb notification", async () => {
  for (const choice of ["dialog0", "dialog1", "resource"]) {
    const node = nodeFixture(["main", "ready", "busy", "herbs"], { choice });
    await assert.rejects(node.collect(), /未确认的画面/);
    assert.deepEqual(node.clicks, ["resource", "collect"]);
  }
});

test("a panel that stays idle after the first tap stops without a second tap", async () => {
  const node = nodeFixture(["main", "ready", ...Array(100).fill("idle")]);
  await assert.rejects(node.collect(), /没有出现采集进度/);
  assert.deepEqual(node.clicks, ["resource", "collect"]);
});

test("a zero count only dismisses the panel and marks the node skipped", async () => {
  const node = nodeFixture(["main", "empty", "closed"]);
  await assert.rejects(node.collect(), (err) => err instanceof Skipped && err.message.includes("0"));
  assert.deepEqual(node.clicks, ["resource", "dismiss"]);
});

test("position drift, unexpected dialogs and unknown buttons cannot trigger a harvest", async () => {
  const moved = nodeFixture(["main"], { x: 24 });
  await assert.rejects(moved.collect(), /核实到达/);
  assert.deepEqual(moved.clicks, []);
  const popup = nodeFixture(["popup"]);
  await assert.rejects(popup.collect(), /弹窗/);
  assert.deepEqual(popup.clicks, []);
  const unknown = nodeFixture(["main", "unknown"]);
  await assert.rejects(unknown.collect(), /按钮/);
  assert.deepEqual(unknown.clicks, ["resource"]);
});

local("missing kitchen skips the point without any input or cooldown", async () => {
  const { io, events } = fixture("木炭", synthetic(1600, 900, "(17,11)"));
  await run(io);
  const checkpoint = events.find((e) => e.type === "checkpoint");
  assert.equal(checkpoint.checkpoint, "skip-point/木炭/木炭_成都_17_11");
  assert.equal(checkpoint.cd, 0);
  assert.deepEqual(events.at(-1), { type: "result", name: "木炭", status: "skip", complete: 0, skipped: 1 });
});

local("an unconfirmed search still closes dialogs and does not block a later successful search", async () => {
  const { v, action, performPoint, skipped } = point("硝石");
  let closes = 0;
  let effective = false;
  v.popup.openBuildingDialogAsync = async () => true;
  v.api.findImageAsync = async (_, name) => name === "搜索";
  v.api.clickButtonAndCheckAsync = async () => effective;
  v.popup.closeLongTimeDialogAsync = async () => ++closes;
  const click = v.api.clickButtonAndCheckAsync;
  await skipped();
  assert.equal(closes, 2);
  assert.equal(v.api.clickButtonAndCheckAsync, click);
  effective = true;
  await performPoint();
  assert(v.data.actionExecuteTime.getEndTime(action.id) > 0);
});

local("missing resource in a derived gather executor does not start its cooldown", async () => {
  const { v, skipped } = point("观荷");
  const gather = v.motion.gatherAsync;
  v.popup.openObjectDialogAsync = async () => false;
  await skipped();
  assert.equal(v.motion.gatherAsync, gather);
});

local("special flower collection cannot fall back to the puppet slot", async () => {
  const { c, v, action, skipped } = point("采集");
  action.objectName = "阴阳花";
  let calls = 0;
  const open = (v.popup.openObjectDialogAsync = async (_, area) => {
    calls++;
    assert.equal(area, c.右侧.图标2);
    return false;
  });
  await skipped();
  assert.equal(calls, 1);
  assert.equal(v.popup.openObjectDialogAsync, open);
});

local("failed harvest clicks are not masked by a successful dialog close", async () => {
  // The first catalog entry is 成都 (31,8). Keep the real position OCR at the target.
  const { c, host, v, skipped } = point("采集", synthetic(1920, 1080, "(31,8)"));
  const clicks = [];
  const sample = host.getScreenAreaColors;
  host.getScreenAreaColors = (area) => {
    if (area === c.采集框.按钮) return button();
    if (area === c.采集框.主体) return stock(1);
    return sample(area);
  };
  v.popup.existedIconAsync = async () => c.右侧.图标2;
  v.popup.isDialogOpenedAsync = async () => clicks.length === 1;
  v.zdjl.click = (_, area) => clicks.push(area.name);
  await skipped();
  assert.deepEqual(clicks, ["右侧.图标2", "采集框.按钮"]);
});

local("missing sea resources are skipped even when the fishing executor returns true", async () => {
  const { v, skipped } = point("珊瑚");
  v.popup.openNpcDialogAsync = v.popup.openObjectDialogAsync = async () => false;
  await skipped();
});

local("a failed harvest still allows the original return trip from the maze", async () => {
  const { v, skipped } = point("八角莲");
  const visits = [];
  v.go.closeStepByStepRandomMapAsync = async (_, target) => {
    visits.push(target.x);
    v.cursor = { map: "迷林大山", ...target };
  };
  v.motion.gatherAsync = async () => false;
  v.api.getMapXYAsync = async () => ({ map: "南岭", x: 21, y: 1, isSuccess: true });
  await skipped();
  assert.deepEqual(visits, [12, 0]);
});

local("an actual executor exception takes priority over a missed point and restores the hooks", async () => {
  const { v, performPoint } = point("抓虾");
  const problem = Error("dialog still open");
  v.popup.openBuildingDialogAsync = async () => true;
  v.api.findImageAsync = async () => true;
  v.api.clickButtonAndCheckAsync = async () => false;
  v.popup.closeLongTimeDialogAsync = async () => {
    throw problem;
  };
  const open = v.popup.openBuildingDialogAsync;
  await assert.rejects(performPoint(), (err) => err === problem);
  assert.equal(v.popup.openBuildingDialogAsync, open);
});

local("a missing flute leaves the inventory closed and the hot spring cooldown untouched", async () => {
  const { v, skipped } = point("泡温泉");
  let opened = false;
  v.popup.openPackageAsync = async () => (opened = true);
  v.popup.searchPackageAsync = async () => ({ isSuccess: false });
  v.popup.isPackageOpenedAsync = async () => opened;
  v.popup.closePackageDialogAsync = async () => {
    opened = false;
    return true;
  };
  await skipped();
  assert.equal(opened, false);
});

for (const name of ["拘魂阁", "六扇门"]) {
  local(name + " requires three successful hand-ins but allows retries", async () => {
    const { v, action, skipped, performPoint } = point(name);
    const exec = v.executor.get(action);
    v.executor.get = () => exec;
    let attempts = 0;
    exec.executeCircleAsync = async () => ++attempts <= 2;
    await skipped();
    assert.equal(attempts, 10);
    attempts = 0;
    exec.executeCircleAsync = async () => ++attempts > 1;
    await performPoint();
    assert.equal(attempts, 4);
  });
}
