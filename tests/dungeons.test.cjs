const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup, catalog, prepare } = require("../app/plans.cjs");
const { initial, beginRun, finishRun, nextSettings, migrate } = require("../app/state.cjs");
const { Session } = require("../app/session.cjs");
const { dungeonStep } = require("../app/engine.cjs");
const Dungeons = require("../app/ui/dungeons.js");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
const host = { getStorage() {}, setStorage() {} };
const queue = [
  { name: "燕王府" },
  { name: "采集" },
  { name: "武林大会", value: "登峰-2次" },
  { name: "厂狱", value: 1 },
  { name: "刘氏别院", value: 3, enabled: false },
];
test("four shared slots include tournament difficulty and exclude disabled entries and imperial tombs", () => {
  assert.equal(Dungeons.total([...queue, { name: "帝陵", value: "士人殿2次" }]), 4);
  assert.equal(Dungeons.total([{ name: "武林大会" }, { name: "燕王府", value: 3 }]), 4);
  for (const t of [
    { name: "血衣楼", value: "2" },
    { name: "武林大会", value: "追忆-4次" },
    { name: "厂狱", loop: true },
    { name: "厂狱", value: 0 },
  ]) {
    assert.throws(() => Dungeons.validate([t]), /副本/);
  }
  assert.throws(() => Dungeons.validate([...queue, { name: "枯骨门" }]), /4 次/);
});
test("over-budget legacy profiles remain editable but cannot start or be scheduled", () => {
  const state = initial(),
    p = state.profiles[0];
  p.queue = [...queue, { name: "天一教" }];
  assert.throws(() => beginRun(state, "start", p), /4 次/);
  assert.deepEqual(state.checkpoints, {});
  assert.throws(() => nextSettings(state, { active: p.id, profiles: [{ ...p, scheduled: true }] }), /4 次/);
  assert.doesNotThrow(() => nextSettings(state, state));
  const legacy = structuredClone(state);
  legacy.profiles[0].scheduled = true;
  assert.equal(migrate(legacy).profiles[0].scheduled, false);
  assert.deepEqual(legacy.profiles[0].queue, p.queue);
  assert.match(legacy.history[0].text, /暂停定时/);
  p.queue.pop();
  assert.deepEqual(beginRun(state, "start", p), []);
  assert.throws(
    () => beginRun(state, "resume", { ...p, queue: [{ name: "武林大会", value: "登峰-1次" }] }),
    /配置已更改/,
  );
});
test("confirmed entries share one local day across plans and survive finish or discarded checkpoints", () => {
  const state = initial(),
    p = state.profiles[0],
    key = Dungeons.key(p);
  assert.equal(Dungeons.key({ ...p, id: 8, name: "晚间" }), key);
  for (const change of [{ port: 16416 }, { role: "第二角色" }, { channel: "原脚本（yuedong）" }])
    assert.notEqual(Dungeons.key({ ...p, ...change }), key);
  const now = new Date(2026, 11, 12, 23, 59, 50),
    tomorrow = new Date(2026, 11, 13, 0, 0);
  let record;
  for (let i = 1; i <= 4; i++) {
    record = Dungeons.record(record, now);
    assert.equal(Dungeons.usage(record, now), i);
  }
  assert.throws(() => Dungeons.record(record, now), /4 次/);
  state.dungeonLedger = { [key]: record };
  beginRun(state, "start", p, now);
  finishRun(state, "start", p, "end", true);
  assert.equal(
    Dungeons.usage(nextSettings(state, { ...state, dungeonLedger: {} }).dungeonLedger[key], now),
    4,
  );
  assert.equal(Dungeons.usage(record, tomorrow), 0);
  assert.equal(Dungeons.record(record, tomorrow).used, 1);
  assert.throws(() => Dungeons.usage({ ...record, used: -1 }, now), /记录异常/);
});
test("session refuses duplicate, out-of-budget and unpersisted dungeon entries", async () => {
  let reply,
    ack = false;
  const s = new Session({
    profile: {
      queue: [{ name: "武林大会", value: "追忆-3次" }],
      dungeonToday: { ...Dungeons.record(), used: 3 },
    },
    device: {},
    emit: (e) => e.type === "round" && ack,
  });
  const worker = (s.worker = {});
  s.active = "武林大会";
  s.frameEpoch = s.pauseEpoch;
  s.reply = (_, data) => (reply = data);
  const send = async (used) => {
    await s.rpc({ method: "round", params: { name: s.active, used, total: 3 } }, worker);
    return reply;
  };
  try {
    assert.match((await send(1)).error, /保存/);
    assert.equal(s.profile.dungeonToday.used, 3);
    ack = true;
    assert.equal((await send(1)).result, true);
    assert.match((await send(1)).error, /轮次/);
    assert.match((await send(2)).error, /4 次/);
    assert.equal(s.profile.dungeonToday.used, 4);
  } finally {
    s.worker = null;
    s.finish("end");
  }
});
local("every shute dungeon is in the single group, with all original option values", () => {
  const c = setup(host),
    tasks = catalog(c).tasks;
  const group = tasks.filter((d) => d.group === "副本" && !d.reason);
  assert.deepEqual(group.map((d) => d.name).sort(), [...Dungeons.names].sort());
  assert.equal(group.length, 12);
  assert.throws(
    () =>
      prepare(c, {
        queue: [
          { name: "血衣楼", value: 3 },
          { name: "武林大会", value: "追忆-2次" },
        ],
      }),
    /4 次/,
  );
  for (const d of group) {
    assert.equal(d.family, "副本");
    assert.equal(d.repeatable, false);
    for (const value of d.options) {
      const task = { name: d.name, value };
      const [action] = prepare(c, { queue: [task] })[0].actions;
      assert.equal(action.dungeonCount, Dungeons.count(task));
      assert.equal(action.value, value);
    }
  }
});
function scenario(t, used = 0, offset = 0) {
  const c = setup(host),
    v = c.v6,
    profile = { queue: [t], dungeonToday: { ...Dungeons.record(), used } };
  const [a] = prepare(c, profile)[0].actions;
  const calls = [],
    hits = [];
  c.roundOffset = offset;
  c.beginRound = (name, index, total) => calls.push([name, index, total]);
  v.hit.进副本 = async (_, __, info) => {
    hits.push(info);
    return false;
  };
  v.motion.cloneMotionAsync = async (n, t, route) => v.hit.进副本(n, t, route[0]);
  const exec = v.executor.get(a);
  const play = () => dungeonStep(c, a, profile, () => exec.doExecuteAsync(host, a));
  return { c, v, profile, calls, hits, play };
}
local("original three-run loops for all twelve choices skip the counted prefix on resume", async () => {
  for (const name of Dungeons.names) {
    const value = name === "武林大会" ? "登峰-3次" : 3;
    const { v, profile, calls, hits, play } = scenario({ name, value }, 2, 1);
    const before = v.hit.进副本;
    await play();
    assert.deepEqual(
      calls,
      [
        [name, 2, 3],
        [name, 3, 3],
      ],
      name,
    );
    assert.equal(profile.dungeonToday.used, 4);
    assert(hits.every((i) => i.type === "进副本" && i.isMultipleTime));
    if (name === "武林大会") assert(hits.every((i) => i.mode === "登峰"));
    assert.equal(v.hit.进副本, before);
  }
});
local("a fourth confirmed entry blocks the next call, and a failed entry never costs a slot", async () => {
  const t = { name: "燕王府", value: 3 };
  const { v, profile, calls, hits, play } = scenario(t, 3);
  await assert.rejects(play(), (e) => e instanceof v.error.ActionDisabled);
  assert.equal(hits.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(profile.dungeonToday.used, 4);
  const second = scenario(t, 2);
  const prior = (second.v.hit.进副本 = async () => {
    throw Error("not entered");
  });
  await assert.rejects(second.play(), /not entered/);
  assert.equal(second.calls.length, 0);
  assert.equal(second.profile.dungeonToday.used, 2);
  assert.equal(second.v.hit.进副本, prior);
});
local("a failed checkpoint stops work before any further dungeon action", async () => {
  const { c, v, play, hits } = scenario({ name: "武林大会", value: "追忆-3次" });
  const clone = v.motion.cloneMotionAsync;
  c.beginRound = () => {
    throw Error("write failed");
  };
  await assert.rejects(play(), /write failed/);
  assert.equal(hits.length, 1);
  assert.equal(v.motion.cloneMotionAsync, clone);
});
