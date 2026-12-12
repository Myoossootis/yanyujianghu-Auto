const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup, prepare, catalog, expand } = require("../app/plans.cjs");
const { initial, beginRun, nextSettings, signature } = require("../app/state.cjs");
const { withTaskOptions } = require("../app/task-options.cjs");
const { createHost, configure, perform } = require("../app/engine.cjs");
const { synthetic } = require("./fixture.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
const host = { getStorage() {}, setStorage() {} };
const formations = { enabled: true, days: 3, tasks: { 聚贤庄: "梅花阵", 打野: "四象阵" } };
const travel = {
  carterThroughCount: 4,
  jumpMarkUpExt: 20,
  isSleepInGuildWithTicket: false,
  isYangTianLingPathOptimize: true,
  isSupportDongHai2: true,
  isSupportMingShaDao: true,
};
const make = (queue, plan = {}) => {
  const c = setup(host, plan),
    v = c.v6;
  const actions = prepare(c, { queue }).flatMap((g) => g.actions);
  return { c, v, actions };
};
test("advanced options and task details invalidate an old schedule or checkpoint", () => {
  const s = initial(),
    p = s.profiles[0];
  p.queue = [{ name: "喝茶" }];
  const key = signature(p.port, p);
  beginRun(s, "start", p);
  assert.equal(signature(p.port, { ...p, travel: undefined, formations: undefined }), key);
  for (const change of [
    { travel },
    { formations },
    { queue: [{ name: "喝茶", teaActor: 3 }] },
    { queue: [{ name: "喝茶", settings: { isDrinkTeaWithLearning: false } }] },
  ]) {
    const other = { ...p, ...change, scheduled: true };
    assert.throws(() => beginRun(s, "resume", other), /配置已更改/);
    assert.throws(() => nextSettings(s, { profiles: [other], active: p.id }), /定时/);
  }
});
local("each active editor has a task control or a plan control and matches the loaded shute defaults", () => {
  const c = setup(host),
    v = c.v6;
  const { tasks, travelFields } = catalog(c);
  const editable = tasks.filter((t) => !t.reason && v.action.configs[t.name]?.editFun);
  assert.deepEqual(
    editable.filter((d) => !d.points.length && !d.fields && !d.hunt && !d.training).map((d) => d.name),
    ["复位阵法"],
  );
  for (const d of tasks.filter((d) => d.fields)) {
    const target = d.name.endsWith("运镖") ? v.role.jump : v.role.ext;
    for (const f of d.fields) {
      assert.equal(target[f.key], f.initial, d.name + "/" + f.key);
      if (f.options) assert.equal(f.labels.length, f.options.length);
    }
  }
  for (const f of travelFields)
    assert.equal((f.key === "jumpMarkUpExt" ? v.role.jump : v.role.ext)[f.key], f.initial);
  assert.equal(tasks.filter((t) => !t.reason && t.fight).length, 37);
});
local("every optional map is appended and the original point ids never shift", () => {
  const c = setup(host);
  const get = (c) =>
    Object.fromEntries(
      catalog(c)
        .tasks.filter((d) => ["贝壳", "鱼群", "木人"].includes(d.name))
        .map((d) => [d.name, d.points]),
    );
  const points = get(c);
  const all = setup(host, { travel, roleInfo: { guild: "剑王阁" } });
  assert.deepEqual(get(all), points);
  assert.deepEqual(get(all), points);
  assert.equal(all.v6.data.runtime.guild, "剑王阁");
  assert.equal(all.v6.role.ext.isSupportMingShaDao, true);
  assert.equal(c.v6.role.ext.isSupportMingShaDao, false);
  assert.deepEqual(
    points.木人.map((x) => x.map),
    [
      "凤鸣集",
      "姑苏",
      "洛阳",
      "南阳渡",
      "双王镇",
      "幽州",
      "嵩山",
      "太乙山",
      "明月山",
      "落霞镇",
      "鄯善",
      "仰天岭",
      "屋山",
    ],
  );
  for (const [name, count, map] of [
    ["贝壳", 13, "鸣沙岛"],
    ["鱼群", 14, "东海2"],
  ]) {
    assert.deepEqual(
      points[name].slice(count).map((x) => x.map),
      [map, map],
    );
    const queue = [{ name, selected: { [count - 1]: 1, [count]: 1, [count + 1]: 1 } }];
    assert.throws(() => prepare(c, { queue }), /进阶寻路/);
    assert.deepEqual(
      Array.from(prepare(all, { queue })[0].actions, (a) => a.id).sort(),
      points[name]
        .slice(count - 1)
        .map((x) => x.actionId)
        .sort(),
    );
  }
});
local("Shaolin, Wushan and common poles enforce the recognized school", () => {
  for (const [guild, index, map] of [
    ["剑王阁", 12, "屋山"],
    ["少林寺", 6, "嵩山"],
    ["极乐谷", 11, "仰天岭"],
  ]) {
    const queue = [{ name: "木人", selected: { 0: 1, [index]: 1 } }];
    const { actions } = make(queue, { roleInfo: { guild } });
    assert.deepEqual(actions.map((a) => a.map).sort(), ["凤鸣集", map].sort());
    const other = make(queue, { roleInfo: { guild: "太乙教" } });
    assert.deepEqual(
      other.actions.map((a) => a.map),
      ["凤鸣集"],
    );
    assert.throws(
      () => make([{ name: "木人", selected: { [index]: 1 } }], { roleInfo: { guild: "太乙教" } }),
      /仅限/,
    );
  }
});
local("a legacy all-poles queue stays unchanged and only includes the current school", () => {
  const selected = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i, 1]));
  const queue = [{ name: "木人", selected }, { name: "定位检查" }],
    original = structuredClone(queue);
  const { actions } = make(queue, { roleInfo: { guild: "极乐谷" } });
  // shute chooses the route within the group. The following task stays last.
  assert.equal(actions.at(-1).name, "定位检查");
  assert.deepEqual(
    actions
      .slice(0, -1)
      .map((a) => a.map)
      .sort(),
    ["凤鸣集", "姑苏", "洛阳", "南阳渡", "双王镇", "幽州", "仰天岭"].sort(),
  );
  assert.deepEqual(queue, original);
});
local("travel and formation configuration reaches role, runtime and route expansion", () => {
  const { v } = make([{ name: "打野" }], { travel, formations });
  for (const k of Object.keys(travel))
    assert.equal((k === "jumpMarkUpExt" ? v.role.jump : v.role.ext)[k], travel[k]);
  assert(v.data.runtime.isSupportDongHai2 && v.data.runtime.isSupportMingShaDao);
  assert.equal(v.role.battleArray.getActionBattleArray("打野"), "四象阵");
  assert.equal(v.role.battleArray.getActionBattleArray("厂狱"), "不切换");
  assert.equal(v.role.battleArray.dontSwitchMonthEnd, 3);
  const off = setup(host, { formations: { ...formations, enabled: false } }).v6;
  assert.equal(off.role.battleArray.getActionBattleArray("打野"), "不切换");
  assert.equal(off.role.battleArray.dontSwitchMonthEnd, 0);
});
local("reject cross-task injections, inconsistent item use and unsupported ranges", () => {
  const c = setup(host),
    { tasks } = catalog(c);
  for (const [name, settings, extra] of [
    ["血池", { isJuHunGeBringInBloodPill: true }],
    ["厂狱", { isChangyuSave: 1 }],
    ["厂狱", { isLiuShiBieYuanUseKey: true }],
    ["喝茶", {}, { teaActor: 5 }],
    ["喝茶", {}, { teaActor: "未知" }],
    ["打野", {}, { teaActor: 1 }],
    ["南阳药铺", { alchemyDailyNumber: 2.5 }],
    ["聚贤庄", { juXianZhuangTryCount: 6 }],
    ["观浪试炼", { guanLangShiLianPlayTune: "未知" }],
    ["弹琴", { playTuneNumber: 19 }],
    ["运镖", { escortMarkUp: 11 }],
    ["运镖", { isFastEscort: true }, { escortMode: "partner" }],
    ["巨鲸帮运镖", { isFastEscort: true }],
    ["八角莲", JSON.parse('{"__proto__":true}')],
    ["世界地图巡检", { isChangyuSave: true }],
  ])
    assert.throws(
      () =>
        expand(
          c.v6,
          tasks.find((d) => d.name === name),
          { name, settings, ...extra },
        ),
      /无效|不支持|伙伴运镖/,
      name,
    );
  for (const profile of [
    { travel: { isUseReturnCharm: true } },
    { travel: { carterThroughCount: 0 } },
    { formations: { ...formations, days: 28 } },
    { formations: { ...formations, tasks: { 定位检查: "梅花阵" } } },
    { formations: { ...formations, tasks: { 打野: "未录入" } } },
  ])
    assert.throws(() => setup(host, profile), /无效|不支持/);
});
local("tea accepts shute names or slots, and direct mode is independent of puppet selection", async () => {
  const { v, actions } = make([
    { name: "喝茶", loop: true, teaActor: "商昊乾", settings: { isDrinkTeaWithLearning: false } },
    { name: "乙型傀儡" },
  ]);
  const read = () => [v.role.ext.teaActorName, v.role.ext.teaActorNumber, v.role.ext.isDrinkTeaWithLearning];
  await withTaskOptions(
    v,
    actions.find((a) => a.name === "喝茶"),
    () => {
      assert.deepEqual(read(), ["商昊乾", 0, false]);
      assert.equal(v.role.ext.puppetActorName, "主角");
    },
  );
  assert.deepEqual(read(), ["主角", 0, true]);
  assert.deepEqual(make([{ name: "喝茶", teaActor: 4 }]).actions[0].desktopOptions, {
    teaActorName: "主角",
    teaActorNumber: 4,
  });
});
local("disabled music and changed attempt limit are honored by the original trial loop", async () => {
  const {
    c,
    v,
    actions: [a],
  } = make([
    {
      name: "天刀偷矿",
      settings: {
        isTianDaoTouKuangRest: false,
        tianDaoTouKuangTryCount: 5,
        tianDaoTouKuangPlayTune: "",
      },
    },
  ]);
  configure(c, host, {}, { width: 1600, height: 900 }, { log() {} });
  const exec = v.executor.get(a);
  let count = 0;
  const idle = async () => {};
  v.go.toSleepAsync = v.music.playZuneAsync = () => assert.fail("disabled");
  v.go.farAsync = v.popup.openObjectDialogAsync = v.api.clickButtonAndCheckAsync = idle;
  v.popup.fightingAsync = async () => {
    count++;
  };
  v.api.getXYAsync = v.api.getMapXYAsync = async () => ({ isSuccess: false });
  v.zdjl.sleep = () => {};
  await assert.rejects(
    withTaskOptions(v, a, () => exec.doExecuteAsync(host, a)),
    (e) => e instanceof v.error.Defeated,
  );
  assert.equal(count, 5);
  assert.equal(v.role.ext.tianDaoTouKuangTryCount, 3);
  assert.equal(v.role.ext.tianDaoTouKuangPlayTune, "渔樵问答");
});
local("pharmacy passes selected recipe index or the automatic name to shute", async () => {
  for (const number of [0, 4]) {
    const {
      v,
      actions: [a],
    } = make([{ name: "南阳药铺", settings: { alchemyDailyNumber: number } }]);
    v.api.getMoneyAsync = async () => 0;
    v.api.findImageAsync = v.popup.openNpcDialogAsync = async () => true;
    v.api.clickButtonAndCheckAsync = v.popup.closeDialogAsync = v.go.toAsync = async () => {};
    let result;
    v.motion.cookingOrPharmacyAsync = async (_, kind, index) => {
      result = [kind, index];
      throw Error("observed");
    };
    await assert.rejects(
      withTaskOptions(v, a, () => v.executor.get(a).doExecuteAsync(host, a)),
      /observed/,
    );
    assert.deepEqual(result, ["炼丹", number || "十全大补丸"]);
  }
});
local("escort routing and instance choices do not leak after success or exceptions", async () => {
  const queue = [
    { name: "运镖", settings: { escortMarkUp: 90, escortMarkUpExt: 200, isFastEscort: true } },
    { name: "巨鲸帮运镖" },
    { name: "厂狱", settings: { isChangyuSave: true } },
    { name: "刘氏别院", settings: { isLiuShiBieYuanSearch: false } },
    { name: "血池", settings: { isJuHunGeUseBloodPill: true, isJuHunGeBringInBloodPill: true } },
    { name: "八角莲", settings: { isBaJiaoLianAdvance: true } },
  ];
  const { v, actions } = make(queue, { key: true });
  const baseline = v.role.jump.escortStepTime;
  await assert.rejects(
    withTaskOptions(v, actions[0], () => {
      assert.equal(v.role.jump.totalEscortMarkUp, 290);
      assert(v.role.jump.isFastEscort);
      assert.notEqual(v.role.jump.escortStepTime, baseline);
      throw Error("abort");
    }),
    /abort/,
  );
  assert.equal(v.role.jump.escortStepTime, baseline);
  for (const a of actions.slice(1)) {
    await withTaskOptions(v, a, () => {
      assert(!v.role.jump.isFastEscort);
      assert(v.role.ext.isLiuShiBieYuanUseKey);
      for (const [k, val] of Object.entries(queue.find((t) => t.name === a.name).settings || {}))
        assert.equal(v.role.ext[k], val);
    });
    assert(!v.role.ext.isChangyuSave && !v.role.ext.isJuHunGeUseBloodPill && !v.role.ext.isBaJiaoLianAdvance);
  }
});
local(
  "perform applies task preparation, song fallback and formation only for the intended task",
  async () => {
    const shot = synthetic(1600, 900),
      profile = {
        formations,
        queue: [
          { name: "弹琴", value: "酒狂", settings: { playTuneNumber: 17 } },
          { name: "聚贤庄", settings: { juXianZhuangPlayTune: "梅花三弄", isJuXianZhuangRest: false } },
        ],
      };
    const io = {
      profile,
      log() {},
      sleep() {},
      emit() {},
      call(k) {
        assert.equal(k, "frame");
        return shot;
      },
    };
    const h = createHost(io),
      c = setup(h, profile),
      v = c.v6;
    const actions = prepare(c, profile).map((g) => g.actions[0]);
    configure(c, h, profile, shot, io);
    const music = [],
      switches = [];
    v.api.switchBattleArrayAsync = async (_, name) => {
      if (v.role.battleArray.isEnabledSwitch) switches.push(name);
      return true;
    };
    v.music.playZuneAsync = async (_, song) => {
      music.push([song, v.role.ext.playTuneNumber]);
      return true;
    };
    v.go.toSleepAsync = () => assert.fail("rest disabled");
    v.go.farAsync = async () => {};
    v.executor.聚贤庄.prototype.doExecuteAsync = async () => true;
    for (const a of actions) await perform(c, h, a, io);
    assert.deepEqual(music, [
      ["酒狂", 17],
      ["梅花三弄", 1],
    ]);
    assert.deepEqual(switches, ["梅花阵", "梅花阵"]);
    assert.equal(v.role.ext.juXianZhuangPlayTune, "平沙落雁");
  },
);
