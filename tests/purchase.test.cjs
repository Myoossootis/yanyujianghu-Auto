const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { setup, prepare } = require("../app/plans.cjs");
const { createHost, configure, perform, run, excludeAttempts } = require("../app/engine.cjs");
const { synthetic } = require("./fixture.cjs");

const local = existsSync(sourcePath) ? test : test.skip;

// Use the pinned script's actual shop executor and click path. Only the device,
// recognition results and user's answer are supplied by this in-memory fixture.
function shop({
  balance = 2,
  total = 0.4,
  answer = true,
  after = total,
  gold = false,
  open = true,
  replace = false,
  twoItems = false,
  store = () => true,
  resume = [],
  lostReply = false,
} = {}) {
  const frame = synthetic(1600, 900);
  const events = [];
  const selected = twoItems ? { 0: 1, 1: 2 } : { 1: 2 };
  const profile = { queue: [{ name: "购物", selected }] };
  const charge = () => {
    if (twoItems && action.shopping.解毒丹 && !events.includes("pay")) return 0.2;
    return events.includes("ask") ? after : total;
  };
  const io = {
    profile,
    call(method, data) {
      if (method === "frame") return frame;
      if (method === "protect") {
        events.push("save");
        return store(data);
      }
      if (method === "ask") {
        events.push("ask");
        if (replace) {
          const { x, y, width } = data.area;
          const start = (y + 40) * frame.width + x;
          for (let row = 0; row < 30; row++) {
            const offset = (start + row * frame.width) * 4;
            frame.data.fill(255, offset, offset + width * 4);
          }
        }
        return answer;
      }
      if (method === "input") {
        const button = c.购物框.购买;
        if (data[0] === button.centerX && data[1] === button.centerY) {
          balance -= charge();
          events.push("pay");
          if (lostReply) throw Error("设备断开");
        }
        return;
      }
      throw Error("Unexpected device call " + method);
    },
    sleep() {},
    log() {},
    emit() {},
  };
  const host = createHost(io);
  const c = setup(host, profile);
  const v = c.v6;
  const [action] = prepare(c, profile)[0].actions;
  assert.equal(action.shopping.止血散, 2);
  const skip = excludeAttempts(action, new Set(resume), io.log);
  configure(c, host, profile, host.getFrame(), io);
  v.cursor = { map: action.map, x: action.x, y: action.y };
  const exec = v.executor.get(action);
  v.popup.existedIconAsync = v.popup.openShopDialogAsync = v.popup.closeShopDialogAsync = async () => true;
  v.popup.isShopOpenedAsync = async () => open;
  v.api.getMoneyAsync = async () => balance;
  v.api.getPriceAsync = async () => charge();
  v.api.checkPriceAsync = async (_, price) => total !== 0 && (price === 0.2 || price === total);
  // The original item search already tests the currency once before adding units.
  let checks = 0;
  exec._isGoldAsync = async () => ++checks > 1 && gold;
  return { events, action, skip, buy: () => exec.doExecuteAsync(host, action) };
}

local("shop pays once after confirming two units at the expected total", async () => {
  const { events, buy } = shop();
  assert.equal(await buy(), true);
  assert.deepEqual(events, ["ask", "save", "pay"]);
});

local("a single shop visit requires a new confirmation for every item", async () => {
  const { events, buy } = shop({ twoItems: true });
  assert.equal(await buy(), true);
  assert.deepEqual(events, ["ask", "save", "pay", "ask", "save", "pay"]);
});

local("the next item is blocked if earlier purchases have depleted the budget", async () => {
  const { events, buy } = shop({ twoItems: true, balance: 1 });
  await assert.rejects(buy());
  assert.deepEqual(events, ["ask", "save", "pay"]);
});

local("a failed checkpoint prevents a confirmed payment", async () => {
  for (const store of [
    () => false,
    () => undefined,
    () => {
      throw Error("磁盘写入失败");
    },
  ]) {
    const { events, buy } = shop({ store });
    await assert.rejects(buy());
    assert.deepEqual(events, ["ask", "save"]);
  }
});

local("a lost payment reply excludes just that item when resuming the same shop", async () => {
  const records = [];
  const store = (attempt) => {
    records.push(attempt);
    return true;
  };
  const first = shop({ twoItems: true, lostReply: true, store });
  await assert.rejects(first.buy(), /设备断开/);
  assert.deepEqual(first.events, ["ask", "save", "pay"]);
  assert.equal(records.length, 1);
  assert.match(records[0].label, /成都药铺.*解毒丹 × 1.*0\.2 两/);
  const resume = () => JSON.parse(JSON.stringify(records.map((x) => x.checkpoint)));
  const second = shop({ twoItems: true, store, resume: resume() });
  assert(!second.skip);
  assert.deepEqual(second.action.shopping, { 止血散: 2 });
  assert.equal(second.action.objectName, '{"止血散":2}');
  assert.equal(await second.buy(), true);
  assert.deepEqual(second.events, ["ask", "save", "pay"]);
  assert.match(records[1].label, /止血散 × 2/);
  const third = shop({ twoItems: true, resume: resume() });
  assert(third.skip);
  const events = [];
  await run({
    profile: { queue: [{ name: "购物", selected: { 0: 1, 1: 2 } }] },
    resume: resume(),
    call(kind) {
      assert.equal(kind, "frame");
      return { width: 1600, height: 900 };
    },
    emit(e) {
      events.push(e);
    },
    log() {},
    sleep() {},
  });
  assert.deepEqual(events, [{ type: "result", name: "购物", status: "skip", complete: 0, skipped: 1 }]);
});

for (const [reason, options] of [
  ["unreadable balance", { balance: -1 }],
  ["insufficient reserve", { balance: 0.8 }],
  ["zero price", { total: 0 }],
  ["overcharge", { total: 0.6 }],
  ["gold currency at checkout", { gold: true }],
  ["missing shop", { open: false }],
  ["cancelled confirmation", { answer: false }],
  ["non-boolean confirmation", { answer: 1 }],
  ["price change during confirmation", { after: 0.6 }],
  ["item change at the same price", { replace: true }],
]) {
  local("shop blocks payment on " + reason, async () => {
    const { events, buy } = shop(options);
    await assert.rejects(buy());
    assert(!events.includes("pay"));
    if ("after" in options || "answer" in options || options.replace) assert.deepEqual(events, ["ask"]);
  });
}

local("cancelling a manual intervention prevents subsequent input even if the action catches it", () => {
  const calls = [];
  const io = {
    profile: {},
    log() {},
    call(method) {
      calls.push(method);
      return false;
    },
  };
  const host = createHost(io);
  const c = setup(host);
  configure(c, host, {}, { width: 1600, height: 900 }, io);
  assert.throws(() => c.v6.zdjl.alert(host, "请处理特殊 NPC 对话"));
  assert.throws(() => host.click(800, 450));
  assert.deepEqual(calls, ["ask"]);
});

local("an already completed action restores its setup without extending cooldown", async () => {
  const frame = synthetic(1600, 900);
  const io = {
    profile: { queue: [{ name: "泡温泉" }] },
    call(method) {
      assert.equal(method, "frame");
      return frame;
    },
    sleep() {},
    log() {},
    emit() {},
  };
  const host = createHost(io);
  const c = setup(host, io.profile);
  const [action] = prepare(c, io.profile)[0].actions;
  configure(c, host, io.profile, host.getFrame(), io);
  const exec = c.v6.executor.get(action);
  const completed = new c.v6.error.ActionCompleted("泡温泉CD中");
  let restored = false;
  c.v6.executor.get = () => exec;
  exec.beginAsync = async () => true;
  exec.doExecuteAsync = async () => {
    throw completed;
  };
  exec.completeAsync = async () => (restored = true);
  await assert.rejects(perform(c, host, action, io), (err) => err === completed);
  assert(restored && action.isFinish);
  assert.equal(action.cd, "12小时");
  assert(!c.v6.data.actionExecuteTime.getEndTime(action.id));
});

local("resume preserves a skipped point even if the previous cooldown has expired", async () => {
  const frame = synthetic(1600, 900);
  const events = [];
  const id = "复位阵法_原地_-1_-1";
  const io = {
    profile: { queue: [{ name: "复位阵法" }] },
    cooldowns: { [id]: Date.now() },
    call(method) {
      assert.equal(method, "frame");
      return frame;
    },
    sleep() {},
    log() {},
    emit(e) {
      events.push(e);
    },
  };
  await run(io);
  io.resume = events.filter((e) => e.type === "checkpoint").map((e) => e.checkpoint);
  assert.deepEqual(io.resume, ["skip-point/复位阵法/" + id]);
  io.cooldowns = {};
  events.length = 0;
  await run(io);
  assert.deepEqual(events, [{ type: "result", name: "复位阵法", status: "skip", complete: 0, skipped: 1 }]);
});
