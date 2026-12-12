const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup, prepare, catalog } = require("../app/plans.cjs");
const { createHost, configure } = require("../app/engine.cjs");
const { initial, beginRun, nextSettings } = require("../app/state.cjs");
const { Session } = require("../app/session.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
function scenario(queue) {
  const calls = [],
    steps = [];
  const io = {
    profile: { queue },
    log() {},
    sleep() {},
    call(kind, info) {
      assert.equal(kind, "round");
      calls.push([info.name, info.used, info.total]);
      return true;
    },
  };
  const h = createHost(io),
    c = setup(h),
    v = c.v6;
  const actions = prepare(c, io.profile).map((g) => g.actions[0]);
  configure(c, h, io.profile, { width: 1600, height: 900 }, io);
  v.zdjl.sleep = () => {};
  return { h, c, v, calls, steps, actions };
}
const puppet = { actor: "商昊乾", slot: 0, kind: "轻功", rounds: [2, 2, 1] };
test("editing the actor, rounds, map or budget invalidates both resume and schedule", () => {
  const s = initial(),
    p = s.profiles[0];
  p.queue = [
    { name: "打野", beatCount: 25 },
    { name: "乙型傀儡", puppet },
  ];
  beginRun(s, "start", p);
  assert.deepEqual(beginRun(s, "resume", p), []);
  for (const [index, change] of [
    [0, { beatCount: 24 }],
    [0, { value: "十方集(90级)" }],
    [1, { puppet: { ...puppet, actor: "主角" } }],
    [1, { puppet: { ...puppet, rounds: [5] } }],
  ]) {
    const alt = structuredClone(p);
    Object.assign(alt.queue[index], change);
    alt.scheduled = true;
    assert.throws(() => beginRun(s, "resume", alt), /配置已更改/);
    assert.throws(() => nextSettings(s, { profiles: [alt], active: alt.id }), /定时/);
  }
});
local("old plans preserve shute defaults and expose the original actor list", () => {
  const { c, v } = scenario([{ name: "打野" }, { name: "乙型傀儡" }]);
  const { tasks } = catalog(c),
    meta = tasks.find((d) => d.name === "乙型傀儡").training;
  assert.equal(meta.actors.length, 31);
  assert(meta.actors.includes("商昊乾"));
  assert.equal(v.role.ext.beatCount, 40);
  assert.equal(v.role.ext.puppetActorName, "主角");
  assert.equal(v.role.ext.puppetActorNumber, 0);
  assert.equal(v.role.ext.puppetTrainingType, "内功");
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => v.role.ext["puppetNumber" + i]),
    [1, 1, 1, 1, 1],
  );
});
local("real shute hunt loops preserve the selected map, cost and route when resuming", async () => {
  const { c, h, v, calls, steps, actions } = scenario([
    { name: "打野", value: "十方集(90级)", beatCount: 12 },
  ]);
  const exec = v.executor.get(actions[0]);
  Object.getPrototypeOf(Object.getPrototypeOf(exec)).beginAsync = async () => true;
  v.go.farAsync = async (_, from, o) => {
    assert.equal(calls.length, steps.length + 1);
    steps.push([o.map, o.x, o.y]);
  };
  let fights = 0;
  v.popup.fightingAsync = async () => {
    fights++;
  };
  await exec.beginAsync(h);
  assert.equal(exec.mapName, "十方集");
  assert.equal(exec.beatName, "90级");
  assert.equal(await exec.doExecuteAsync(h), true);
  assert.equal(fights, 12);
  assert.deepEqual(
    calls,
    Array.from({ length: 12 }, (_, i) => ["打野", i + 1, 12]),
  );
  assert(steps.every(([map]) => map === "十方集"));
  const path = steps.splice(0);
  c.roundOffset = 7;
  calls.length = 0;
  fights = 0;
  assert.equal(await exec.doExecuteAsync(h), true);
  assert.equal(fights, 5);
  assert.deepEqual(steps, path.slice(7));
  assert.deepEqual(calls[0], ["打野", 8, 12]);
});
local("missing targets or failed saves stop the real route before the first move", async () => {
  const { c, v, h } = scenario([{ name: "打野", beatCount: 1 }]);
  v.go.farAsync = async () => assert.fail("moved");
  await assert.rejects(v.motion.beatWildMonsterAsync(h, "十方集", "不存在的目标"), /没有匹配的打野点/);
  h.rpc = () => false;
  await assert.rejects(v.motion.beatWildMonsterAsync(h, "十方集", "90级"), /无法保存本轮/);
});
local("invalid settings cannot silently fall back to default consumption", () => {
  const c = setup({ getStorage() {}, setStorage() {} });
  const check = (t) => prepare(c, { queue: [t] });
  for (const beatCount of [null, 0, -1, 1.5, 3001, "25"])
    assert.throws(() => check({ name: "打野", beatCount }), /打野组数/);
  for (const change of [
    { actor: "陌生角色" },
    { slot: 1 },
    { slot: 5, actor: "主角" },
    { kind: "未知" },
    { rounds: [1, 0] },
    { rounds: [] },
    { rounds: [3, 3] },
    { rounds: [1.5] },
    { rounds: [-1, 1] },
    { repair: 0 },
  ])
    assert.throws(() => check({ name: "乙型傀儡", puppet: { ...puppet, ...change } }), /乙型傀儡/);
  assert.throws(() => check({ name: "喝茶", beatCount: 7 }), /不匹配/);
  assert.throws(() => check({ name: "乙型傀儡", puppet: { ...puppet, rounds: [3, 2] } }), /核对轮次/);
  assert.doesNotThrow(() =>
    check({ name: "乙型傀儡", puppet: { ...puppet, rounds: [3, 3], confirmed: true } }),
  );
});
for (const improved of [false, true])
  local(
    "puppet executor uses detected " + (improved ? "improved" : "normal") + " button with saved round counts",
    async () => {
      const { c, h, v, actions, calls } = scenario([{ name: "乙型傀儡", puppet }]);
      const exec = v.executor.get(actions[0]);
      c.roundOffset = improved ? 1 : 0;
      const normal = { id: "normal" },
        other = { id: "improved" },
        quantities = [];
      let selected = 0;
      exec.selectRoleAsync = async (_h, name, slot) => {
        assert.equal(name, "商昊乾");
        assert.equal(slot, 0);
        return true;
      };
      v.popup.openObjectDialogAsync =
        v.popup.clickDialogForFastAsync =
        v.popup.closeLongTimeDialogAsync =
          async () => {};
      v.popup.isDialogOpenedAsync = v.popup.existedButtonAsync = v.popup.fightingAsync = async () => true;
      v.api.findImageAsync = async (_, label) => {
        if (label === "修复傀儡") return null;
        if (label === "乙型傀儡") return improved ? null : normal;
        if (label === "乙型傀儡改") return other;
        return c.对话框.按钮;
      };
      v.api.clickButtonAndCheckAsync = async (_, button, label) => {
        if (label === "选择修炼类型") assert.equal(button, c.对话框.按钮3);
        if (label === "选择傀儡数量") {
          assert.equal(calls.length, quantities.length + 1);
          quantities.push(button === c.对话框.按钮 ? 1 : button === c.对话框.按钮2 ? 2 : -1);
        }
        if (label.startsWith("选择乙型")) {
          assert.equal(button, improved ? other : normal);
          selected++;
        }
        return true;
      };
      assert.equal(await exec.doExecuteAsync(h, actions[0]), true);
      assert.deepEqual(quantities, puppet.rounds.slice(c.roundOffset));
      assert.equal(selected, quantities.length);
      assert.deepEqual(
        calls.map((x) => x[1]),
        [1, 2, 3].slice(c.roundOffset),
      );
    },
  );
local("all 13 hunt options reach a matching target and stop after one group", async () => {
  const { h, c, v } = scenario([{ name: "打野", beatCount: 1 }]);
  v.executor.ActionExecutor.prototype.beginAsync = async () => true;
  const options = catalog(c).tasks.find((d) => d.hunt).options;
  assert.equal(options.length, 13);
  for (const value of options) {
    const action = prepare(c, { queue: [{ name: "打野", value, beatCount: 1 }] })[0].actions[0];
    const exec = v.executor.get(action),
      hits = [];
    v.go.farAsync = async (_, from, point) => hits.push(point.map + "(" + point.name + ")");
    v.popup.fightingAsync = async () => true;
    await exec.beginAsync(h);
    await exec.doExecuteAsync(h);
    assert.deepEqual(hits, [value]);
  }
});
local("five puppets require the fifth label, and disabling repair skips both repair passes", async () => {
  const {
    h,
    c,
    v,
    actions: [a],
    calls,
  } = scenario([{ name: "乙型傀儡", puppet: { ...puppet, rounds: [5], repair: false } }]);
  const exec = v.executor.get(a);
  exec.selectRoleAsync = async () => true;
  v.popup.openObjectDialogAsync =
    v.popup.clickDialogForFastAsync =
    v.popup.closeLongTimeDialogAsync =
    v.popup.isDialogOpenedAsync =
    v.popup.existedButtonAsync =
    v.popup.fightingAsync =
      async () => true;
  const clicks = [];
  let available = false;
  v.api.findImageAsync = async (_, label) => {
    if (label === "修复傀儡" || label === "四具") assert.fail(label);
    if (label === "五具" && !available) return null;
    return c.对话框.按钮;
  };
  v.api.clickButtonAndCheckAsync = async (_, button, label) => {
    if (label === "选择傀儡数量") clicks.push(button);
    return true;
  };
  await assert.rejects(exec.doExecuteAsync(h, a), /5具/);
  assert.equal(calls.length, 0);
  assert.equal(clicks.length, 0);
  available = true;
  assert.equal(await exec.doExecuteAsync(h, a), true);
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0], c.对话框.按钮5);
  assert.deepEqual(calls, [["乙型傀儡", 1, 1]]);
});
local("position mode clears any named companion and zeroes all unused rounds", () => {
  const { v } = scenario([
    { name: "乙型傀儡", puppet: { actor: "主角", slot: 4, kind: "套路", rounds: [5] } },
  ]);
  const ext = v.role.ext;
  assert.equal(ext.puppetActorNumber, 4);
  assert.equal(ext.puppetTrainingType, "套路");
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => ext["puppetNumber" + i]),
    [5, 0, 0, 0, 0],
  );
});
test("the session accepts only successive groups after a fresh frame and confirmed checkpoint write", async () => {
  let ack = false,
    reply;
  const s = new Session({
    profile: { queue: [{ name: "打野", beatCount: 3 }] },
    device: {},
    emit: (e) => e.type === "round" && ack,
  });
  const worker = (s.worker = {});
  s.reply = (_, data) => (reply = data);
  s.active = "打野";
  async function send(used, total = 3) {
    await s.rpc({ method: "round", params: { name: "打野", used, total } }, worker);
    return reply;
  }
  try {
    assert.match((await send(1)).error, /过期/);
    s.frameEpoch = s.pauseEpoch;
    assert.match((await send(1)).error, /保存/);
    assert.equal(s.profile.pendingRound, undefined);
    ack = true;
    assert.equal((await send(1)).result, true);
    assert.match((await send(1)).error, /轮次/);
    assert.match((await send(3)).error, /轮次/);
    assert.match((await send(2, 4)).error, /轮次/);
    assert.equal((await send(2)).result, true);
  } finally {
    s.worker = null;
    s.finish("end");
  }
});
