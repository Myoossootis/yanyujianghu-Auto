const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { setup, catalog, prepare } = require("../app/plans.cjs");
const { cycleSlots, runCycles } = require("../app/cycles.cjs");
const { run, perform, configure, createHost } = require("../app/engine.cjs");
const { initial, beginRun, nextSettings } = require("../app/state.cjs");
const { Session } = require("../app/session.cjs");
const { synthetic } = require("./fixture.cjs");
const local = existsSync(sourcePath) ? test : test.skip;
const stub = { getStorage() {}, setStorage() {} };
const minute = 60000;
const model = {
  time: { formatTime: Number },
  error: {
    ActionDisabled: class extends Error {},
    InCD: class extends Error {},
    ActionCompleted: class extends Error {},
  },
};
function group(name, cd, map = "华山", count = 1) {
  return {
    task: { name, loop: true },
    actions: Array.from({ length: count }, (_, i) => ({ id: name + i, stage: "circle", name, map, cd })),
  };
}
test("cooldown scheduling waits for each point and never replays an earlier task while it cools", async () => {
  const groups = [group("果", 120 * minute, "华山", 2), group("琴", 5 * minute, "原地")];
  let now = 1e10;
  const start = now;
  const slots = cycleSlots(model, groups, { 果0: start - 118 * minute });
  const attempts = [],
    results = [],
    waits = [];
  await assert.rejects(
    runCycles(model, slots, {
      now: () => now,
      wait(slot) {
        waits.push(slot.next);
        now = slot.next;
      },
      execute(slot) {
        attempts.push([slot.action.id, (now - start) / minute]);
      },
      result(info) {
        results.push(info);
        if (now - start >= 120 * minute) throw Error("done");
      },
    }),
    /done/,
  );
  assert.deepEqual(attempts.slice(0, 5), [
    ["果1", 0],
    ["琴0", 0],
    ["果0", 2],
    ["琴0", 5],
    ["琴0", 10],
  ]);
  assert.deepEqual(attempts.at(-1), ["果1", 120]);
  assert(waits.length > 20);
  assert.equal(results[0].cd, start);
  assert.equal(results[0].next, start + 120 * minute);
});
test("shute applies a 15 minute travel minimum only in a combined cycle", () => {
  const quick = group("草", 5 * minute),
    music = group("琴", 5 * minute, "原地");
  assert.equal(cycleSlots(model, [quick])[0].delay, 5 * minute);
  assert.deepEqual(
    cycleSlots(model, [quick, music]).map((s) => s.delay),
    [15 * minute, 5 * minute],
  );
  assert.throws(() => cycleSlots(model, [group("未知", 0)]), /不能循环/);
  assert.throws(() => cycleSlots(model, [group("无效", "错误")]), /无效/);
});
test("an empty point backs off locally, a hard failure stops the loop, neither is credited", async () => {
  const slots = cycleSlots(model, [group("苹果", 120 * minute)]);
  let now = 1e10,
    attempts = 0;
  const results = [];
  await assert.rejects(
    runCycles(model, slots, {
      now: () => now,
      wait(slot) {
        assert.equal(slot.next - now, 120 * minute);
        now = slot.next;
      },
      execute() {
        if (++attempts === 1) throw new model.error.ActionDisabled("未找到资源");
        throw Error("失去定位");
      },
      result(e) {
        results.push(e);
      },
    }),
    /失去定位/,
  );
  assert.equal(attempts, 2);
  assert.equal(results.length, 1);
  assert.equal(results[0].cd, 0);
  assert.equal(results[0].skipped, "未找到资源");
  assert.equal(cycleSlots(model, [group("苹果", 120 * minute)], {}, { 苹果0: now })[0].next, now);
});
test("changing execution mode invalidates the previous checkpoint and schedule, restoring it allows resume", () => {
  const s = initial(),
    p = s.profiles[0];
  p.queue = [{ name: "华山苹果" }];
  beginRun(s, "start", p);
  const changed = { ...p, queue: [{ name: "华山苹果", loop: true }] };
  assert.throws(() => beginRun(s, "resume", changed), /配置/);
  assert.throws(() => nextSettings(s, { active: p.id, profiles: [{ ...changed, scheduled: true }] }), /定时/);
  assert.deepEqual(beginRun(s, "resume", p), []);
});
local(
  "all 38 available shute cycle definitions expand with actual cooldowns, any other loop is rejected",
  () => {
    const c = setup(stub, { travel: { isSupportDongHai2: true, isSupportMingShaDao: true } }),
      all = catalog(c).tasks.filter((t) => !t.reason);
    const repeat = all.filter((t) => t.repeatable);
    assert.equal(repeat.length, 38);
    assert.equal(all.filter((t) => t.family && t.family !== "副本").length, 17);
    assert.equal(all.filter((t) => t.family === "副本").length, 12);
    assert.equal(new Set(all.map((t) => t.family || t.name)).size, 62);
    assert.deepEqual(
      all.filter((t) => t.weekly).map((t) => t.name),
      ["九幽"],
    );
    assert.equal(new Set(all.find((t) => t.name === "采集").points.map((x) => x.item)).size, 31);
    const entry = (t) => ({
      name: t.name,
      loop: true,
      selected: Object.fromEntries(t.points.map((_, i) => [i, 1])),
    });
    const queue = repeat.map(entry);
    queue.splice(1, 0, { name: "定位检查" }, { name: "世界地图巡检" });
    const groups = prepare(c, { queue });
    assert.deepEqual(
      groups.slice(0, 2).map((g) => g.task.name),
      ["定位检查", "世界地图巡检"],
    );
    const slots = cycleSlots(c.v6, groups.slice(2));
    assert.equal(new Set(slots.map((s) => s.action.id)).size, slots.length);
    assert(slots.every((s) => s.action.stage === "circle" && s.delay > 0));
    for (const t of all.filter((t) => !t.repeatable))
      assert.throws(() => prepare(c, { queue: [entry(t)] }), /只支持执行一次/);
    assert.throws(() => prepare(c, { queue: [{ name: "华山苹果", loop: "false" }] }), /无效/);
  },
);
local("legacy bear and apple settings stay one-shot and keep their original action identifiers", () => {
  const c = setup(stub);
  const queue = ["成都熊", "华山苹果", "长白山苹果"].map((name) => ({ name }));
  const once = prepare(c, { queue }).map((x) => x.actions[0]);
  const loops = prepare(c, { queue: queue.map((x) => ({ ...x, loop: true })) }).map((x) => x.actions[0]);
  assert(once.every((a) => a.stage !== "circle"));
  assert.deepEqual(
    once.map((a) => a.id),
    loops.map((a) => a.id),
  );
  assert.notEqual(loops[1].id, loops[2].id);
});
local("a circle-only shute executor run once skips a cooling point without waiting or moving", async () => {
  const profile = { queue: [{ name: "弹琴" }] },
    shot = synthetic(1280, 720),
    events = [];
  const id = prepare(setup(stub), profile)[0].actions[0].id;
  await run({
    profile,
    cooldowns: { [id]: Date.now() },
    emit(e) {
      events.push(e);
    },
    log() {},
    sleep() {
      assert.fail("waited");
    },
    call(method) {
      assert.equal(method, "frame");
      return shot;
    },
  });
  assert.equal(events.at(-1).status, "skip");
  assert.equal(events.filter((e) => e.type === "checkpoint")[0].cd, 0);
});
local(
  "a repeated shute executor can run again with the same object after its previous cooldown",
  async () => {
    const profile = { queue: [{ name: "复位阵法", value: "梅花阵", loop: true }] };
    const shot = synthetic(1600, 900);
    const io = {
      profile,
      emit() {},
      log() {},
      sleep() {},
      call(method) {
        assert.equal(method, "frame");
        return shot;
      },
    };
    const host = createHost(io),
      c = setup(host, profile),
      v = c.v6;
    const a = prepare(c, profile)[0].actions[0];
    configure(c, host, profile, shot, io);
    let switched = 0;
    v.api.switchBattleArrayAsync = async (_, name) => {
      if (name === "梅花阵") switched++;
      return true;
    };
    for (let i = 0; i < 2; i++) {
      v.data.actionExecuteTime.setEndTime(host, a.id, Date.now() - 6 * minute);
      await perform(c, host, a, io);
      assert(v.data.actionExecuteTime.getEndTime(a.id) > Date.now() - minute);
    }
    assert.equal(switched, 2);
  },
);
local(
  "worker finishes one-shot items first, waits without input or timeout and can pause or stop",
  { timeout: 15000 },
  async (t) => {
    const profile = { queue: [{ name: "华山苹果", loop: true }, { name: "定位检查" }] };
    const id = prepare(setup(stub), profile)[1].actions[0].id;
    const shot = synthetic(1280, 720),
      events = [],
      ready = Promise.withResolvers();
    let frames = 0;
    const session = new Session({
      profile,
      cooldowns: { [id]: Date.now() },
      preview() {},
      device: {
        check() {},
        frame() {
          frames++;
          return shot;
        },
        input() {
          assert.fail("unexpected input");
        },
      },
      emit(e) {
        events.push(e.type);
        if (e.type === "cycleWait") ready.resolve(e);
        if (e.type === "failure") ready.reject(Error(e.text));
        return true;
      },
    });
    t.after(() => session.finish("stopped"));
    await session.start();
    const wait = await ready.promise;
    assert(wait.next > Date.now() + 119 * minute);
    assert(events.indexOf("checkpoint") >= 0 && events.indexOf("cycleStart") > events.indexOf("checkpoint"));
    assert.deepEqual(
      session.profile.queue.map((x) => x.name),
      ["华山苹果"],
    );
    const n = frames;
    session.pause(true);
    session.pause(false);
    session.profile.timeout = 0.001;
    await new Promise((resolve) => setTimeout(resolve, 1150));
    assert.equal(session.ended, undefined);
    assert.equal(frames, n);
    session.finish("stopped");
    assert.equal(events.at(-1), "stopped");
  },
);
test("the worker only accepts saved loop results for its active task", async (t) => {
  const queue = [{ name: "喝茶" }, { name: "华山苹果", loop: true }];
  const replies = [];
  let allow = false;
  const s = new Session({
    profile: { queue },
    emit() {
      return allow;
    },
  });
  t.after(() => s.finish("stopped"));
  s.flags = new Int32Array(new SharedArrayBuffer(8));
  const w = (s.worker = { terminate() {} });
  s.reply = (_, msg) => replies.push(msg);
  const call = (method, params) => s.rpc({ method, params }, w);
  await call("cycleStart", {});
  assert.match(replies.pop().error, /未保存/);
  assert.equal(s.profile.queue.length, 2);
  allow = true;
  await call("cycleStart", {});
  assert(replies.pop().result);
  assert.equal(s.profile.queue.length, 1);
  s.active = "华山苹果";
  const point = { name: "华山苹果", id: "apple", cd: 60000, next: 7260000 };
  await call("cycleResult", { ...point, name: "别处" });
  assert.match(replies.pop().error, /已切换/);
  allow = false;
  await call("cycleResult", point);
  assert.match(replies.pop().error, /保存失败/);
  assert(!s.cooldowns.apple);
  allow = true;
  await call("cycleResult", point);
  assert(replies.pop().result);
  assert.equal(s.cooldowns.apple, 60000);
  assert.equal(s.deferred.apple, 7260000);
  assert.equal(s.active, null);
});
test("removing an active repeat leaves both earlier and later repeats eligible", async (t) => {
  const queue = ["甲", "乙", "丙"].map((name) => ({ name, loop: true }));
  const events = [];
  const session = new Session({
    profile: { queue },
    emit(e) {
      events.push(e.type);
      return true;
    },
  });
  t.after(() => session.finish("stopped"));
  session.active = "乙";
  session.cycling = true;
  session.worker = { terminate() {} };
  session.launch = () => {};
  await session.skip();
  assert.deepEqual(
    session.profile.queue.map((t) => t.name),
    ["甲", "丙"],
  );
  assert(!events.includes("checkpoint"));
});
