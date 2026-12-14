const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { initial, migrate, beginRun, nextSettings, due, cooldownKey } = require("../app/state.cjs");
const { Device } = require("../app/adb.cjs");
const local = fs.existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
const morning = new Date(2026, 11, 12, 8, 0, 10);

test("only new profiles start with automatic DPI and the suggested gathering route disabled", () => {
  const state = initial();
  const p = state.profiles[0];
  assert.equal(p.dpi, 0);
  assert.deepEqual(p.queue, [
    { name: "定位检查", enabled: true },
    { name: "采集", enabled: false, selected: { 30: 1, 29: 1 }, order: [30, 29] },
    { name: "世界地图巡检", enabled: false },
  ]);
  const legacy = [
    { name: "收取资源", enabled: true },
    { name: "采集", selected: { 1: 1, 18: 1 } },
    { name: "南阳药铺", enabled: false },
  ];
  for (const [id, dpi] of [
    [2, undefined],
    [3, null],
    [4, 320],
  ]) {
    const plan = { ...p, id, dpi, queue: structuredClone(legacy) };
    if (dpi === undefined) delete plan.dpi;
    state.profiles.push(plan);
  }
  migrate(state);
  assert.deepEqual(
    state.profiles.map((plan) => plan.dpi),
    [0, 240, 240, 320],
  );
  for (const plan of state.profiles.slice(1)) assert.deepEqual(plan.queue, legacy);
});

test("automatic and fixed DPI settings cannot share checkpoints or scheduled consent", () => {
  for (const dpi of [0, 240, 320]) {
    const state = initial();
    const p = state.profiles[0];
    p.dpi = dpi;
    beginRun(state, "start", p);
    for (const next of [0, 240, 320, null, undefined]) {
      const changed = { ...p, dpi: next, scheduled: true };
      const resume = () => beginRun(state, "resume", changed);
      const schedule = () => nextSettings(state, { active: 1, profiles: [changed] });
      if (dpi === (next ?? 240)) {
        assert.deepEqual(resume(), []);
        assert.doesNotThrow(schedule);
      } else {
        assert.throws(resume, /配置已更改/);
        assert.throws(schedule, /定时/);
      }
    }
  }
});

test("legacy gathering checkpoints use numeric order and reject reordered routes", () => {
  const state = initial();
  const p = state.profiles[0];
  const task = { name: "采集", selected: { 30: 1, 2: 1, 11: 1 } };
  p.queue = [task];
  p.dpi = 240;
  const key = JSON.stringify([
    p.port,
    p.role,
    p.id,
    p.queue,
    p.guild,
    false,
    "",
    false,
    false,
    false,
    null,
    p.channel,
  ]);
  state.checkpoints[p.id] = { key, points: ["采集/已完成点位"] };
  for (const order of [[2, 11, 30], [2, 2, 99, 11], [2], []]) {
    const edited = { ...p, queue: [{ ...task, order }], scheduled: true };
    assert.deepEqual(beginRun(state, "resume", edited), ["采集/已完成点位"]);
    assert.doesNotThrow(() => nextSettings(state, { active: 1, profiles: [edited] }));
  }
  const reversed = { ...p, queue: [{ ...task, order: [30, 11, 2] }], scheduled: true };
  assert.throws(() => beginRun(state, "resume", reversed), /配置已更改/);
  assert.throws(() => nextSettings(state, { active: 1, profiles: [reversed] }), /定时/);
  assert(!Object.hasOwn(task, "order"));
  assert.equal(state.checkpoints[p.id].key, key);
});

test("a new reverse route cannot resume with the same points in the implicit order", () => {
  const state = initial();
  const p = state.profiles[0];
  p.queue[1].enabled = true;
  beginRun(state, "start", p);
  const edited = structuredClone(p);
  delete edited.queue[1].order;
  assert.throws(() => beginRun(state, "resume", edited), /配置已更改/);
  edited.queue[1].order = [30, 30, 71];
  assert.deepEqual(beginRun(state, "resume", edited), []);
});

test("TapTap defaults and the old game channel never share checkpoints or cooldowns", () => {
  const state = initial();
  const p = state.profiles[0];
  const tap = structuredClone(p);
  assert.equal(tap.channel, "TapTap");
  delete p.dpi;
  tap.dpi = 240;
  delete p.channel;
  delete p.port;
  state.port = 16384;
  const key = JSON.stringify([16384, p.role, p.id, p.queue, p.guild, null, null, null, null, null, null]);
  state.checkpoints[1] = { key, points: ["skip/运镖"] };
  migrate(state);
  assert.equal(p.channel, "原脚本（yuedong）");
  assert.equal(cooldownKey(p), JSON.stringify([16384, p.role]));
  assert.notEqual(cooldownKey(p), cooldownKey(tap));
  assert.deepEqual(beginRun(state, "resume", p), ["skip/运镖"]);
  assert.throws(() => beginRun(state, "resume", tap), /配置已更改/);
  assert.throws(() => nextSettings(state, { active: 1, profiles: [{ ...tap, scheduled: true }] }), /定时/);
});

test("each channel checks the complete focused package at startup and before every tap", async () => {
  for (const [channel, suffix] of [
    ["TapTap", "lanjing"],
    ["原脚本（yuedong）", "yuedong"],
  ]) {
    const pkg = "com.lanjing.yanyu." + suffix;
    let focus = pkg;
    const read = async (port, command) => {
      assert.equal(port, 16384);
      assert.match(command, /mCurrentFocus=/);
      assert.doesNotMatch(command, /grep -m/);
      if (command.startsWith("if ")) {
        assert(command.includes("grep -Fq ' " + pkg + "/'"));
        return Buffer.from(focus === pkg ? "YY_OK" : "YY_FOCUS");
      }
      return Buffer.from("mCurrentFocus=Window{123 u0 " + focus + "/.MainActivity}");
    };
    const device = new Device(16384, null, read, channel);
    device.size = { width: 1600, height: 900 };
    await device.check();
    await device.input([120, 150]);
    for (const mismatched of [
      "com.taptap",
      "other." + pkg,
      pkg + ".alt",
      "com.lanjing.yanyu." + (suffix === "lanjing" ? "yuedong" : "lanjing"),
    ]) {
      focus = mismatched;
      await assert.rejects(device.check(), /渠道/);
      await assert.rejects(device.input([120, 150]), /中止/);
    }
  }
  assert.throws(() => new Device(16384, null, undefined, "unknown"), /渠道/);
});

test("older global ports migrate without transferring unattended consent", () => {
  const state = initial();
  const profile = state.profiles[0];
  delete profile.port;
  profile.scheduled = true;
  state.port = 16416;
  state.accepted = true;
  state.profiles.push({ ...profile, id: 2 });
  migrate(state);
  for (const p of state.profiles) {
    assert.equal(p.port, 16416);
    assert.equal(p.scheduled, false);
  }
  assert.equal(due(state, morning), false);
  assert.equal(migrate(state).history.length, 2);
});

test("manual starts cannot erase checkpoints or duplicate a scheduled start", () => {
  const state = initial();
  const p = state.profiles[0];
  p.scheduled = state.accepted = true;
  beginRun(state, "start", p, morning);
  assert(!due(state, morning));
  state.checkpoints[1].points.push("购物/购物_成都_16_14", "skip/运镖");
  const original = structuredClone(state.checkpoints);
  for (const mode of ["start", "scheduled"]) assert.throws(() => beginRun(state, mode, p), /断点/);
  assert.deepEqual(beginRun(state, "inspect", p), []);
  assert.throws(() => beginRun(state, "resume", { ...p, port: 16416 }), /配置已更改/);
  assert.deepEqual(state.checkpoints, original);
  assert.deepEqual(beginRun(state, "resume", p), original[1].points);
});

test("legacy checkpoints accept restored defaults but preserve the task order, points and device", () => {
  const state = initial();
  const p = state.profiles[0];
  const queue = [{ name: "定位检查" }, { name: "购物", selected: { 12: 2, 35: 1 } }];
  const key = JSON.stringify([
    p.port,
    p.role,
    p.id,
    queue,
    p.guild,
    null,
    null,
    null,
    null,
    null,
    null,
    p.channel,
  ]);
  state.checkpoints[p.id] = { key, points: ["定位检查/定位检查"] };
  Object.assign(p, {
    small: false,
    jump: "",
    ticket: false,
    carter: false,
    key: false,
    dpi: 240,
    queue: [
      { selected: {}, enabled: true, name: "定位检查" },
      { selected: { 35: 1, 12: 2 }, name: "购物", enabled: true },
    ],
  });
  const original = structuredClone(state.checkpoints);
  assert.deepEqual(beginRun(state, "resume", p), original[p.id].points);
  for (const change of [
    { small: true },
    { jump: "雁行功" },
    { ticket: true },
    { carter: true },
    { key: true },
    { dpi: 320 },
    { port: 16416 },
    { channel: "原脚本（yuedong）" },
    { role: "其他角色" },
    { guild: "少林寺" },
    { queue: [...queue].reverse() },
    { queue: [queue[0], { ...queue[1], enabled: false }] },
    { queue: [queue[0], { ...queue[1], selected: { 12: 3, 35: 1 } }] },
    { queue: [queue[0], { ...queue[1], selected: { 12: 2, 37: 1 } }] },
  ]) {
    const changed = { ...p, ...change, scheduled: true };
    assert.throws(() => beginRun(state, "resume", changed), /配置已更改/);
    assert.throws(() => nextSettings(state, { active: p.id, profiles: [changed] }), /定时/);
  }
  assert.deepEqual(state.checkpoints, original);
  state.checkpoints[p.id].key = "not JSON";
  assert.throws(() => beginRun(state, "resume", p), /配置已更改/);
});

local("only the exact typed default from shute can replace an implicit task option", () => {
  const state = initial();
  const p = state.profiles[0];
  p.dpi = 240;
  p.queue = [{ name: "厂狱" }, { name: "养鸡" }];
  beginRun(state, "start", p);
  const queue = [
    { name: "厂狱", value: 1 },
    { name: "养鸡", value: "鱼饵5份" },
  ];
  const edited = { ...p, queue, scheduled: true };
  assert.deepEqual(beginRun(state, "resume", edited), []);
  assert.doesNotThrow(() => nextSettings(state, { active: p.id, profiles: [edited] }));
  for (const [index, value] of [
    [0, 2],
    [0, "1"],
    [1, "米1份"],
  ]) {
    const changed = structuredClone(edited);
    changed.queue[index].value = value;
    assert.throws(() => beginRun(state, "resume", changed), /配置已更改/);
    assert.throws(() => nextSettings(state, { active: p.id, profiles: [changed] }), /定时/);
  }
  state.checkpoints[p.id].key = JSON.stringify([
    p.port,
    p.role,
    p.id,
    queue,
    p.guild,
    false,
    "",
    false,
    false,
    false,
    240,
    p.channel,
  ]);
  assert.deepEqual(beginRun(state, "resume", p), []);
});

test("a scheduled profile cannot silently change devices through a save", () => {
  const state = initial();
  state.profiles[0].scheduled = true;
  const draft = structuredClone(state);
  draft.profiles[0].port = 16416;
  assert.throws(() => nextSettings(state, draft), /定时/);
  draft.profiles[0].scheduled = false;
  const saved = nextSettings(state, draft);
  assert.equal(saved.profiles[0].port, 16416);
  assert.equal(state.profiles[0].port, 16384);
  draft.profiles[0].port = 1023;
  assert.throws(() => nextSettings(state, draft), /端口/);
});

// Exercise the renderer event handlers with an in-memory view, no Electron profile or device.
async function viewModel(tasks = [], queue, launch) {
  let state = initial();
  if (queue) state.profiles[0].queue = queue;
  state.profiles.push({ ...structuredClone(state.profiles[0]), id: 2, name: "B" });
  state.accepted = state.profiles[0].scheduled = true;
  const nodes = new Map();
  const node = (key) => {
    if (!nodes.has(key))
      nodes.set(key, {
        style: {},
        addEventListener() {},
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
      });
    return nodes.get(key);
  };
  let finishDiscovery;
  const request = async (method, arg) => {
    if (launch && ["launch", "cancelLaunch"].includes(method)) return launch(method);
    if (method === "init") return { state: structuredClone(state), tasks, guilds: ["无"], jumps: [] };
    if (method === "save") {
      state = nextSettings(state, structuredClone(arg));
      return;
    }
    if (method === "discover")
      return new Promise((resolve) => {
        finishDiscovery = resolve;
      });
    throw Error(method);
  };
  const ui = vm.createContext({
    document: { addEventListener() {}, querySelector: node },
    window: { desk: { request, subscribe() {} } },
    structuredClone,
    setTimeout() {},
    clearTimeout() {},
  });
  vm.runInContext(fs.readFileSync(require.resolve("../app/ui/dungeons.js"), "utf8"), ui);
  vm.runInContext(fs.readFileSync(require.resolve("../app/ui/schedule.js"), "utf8"), ui);
  vm.runInContext(fs.readFileSync(require.resolve("../app/ui/ui.js"), "utf8"), ui);
  await new Promise((resolve) => setImmediate(resolve));
  return { ui, node, saved: () => state, finish: () => finishDiscovery([{ name: "MuMu", port: 16416 }]) };
}

test("recovery starts only below the cap, uses 4 minutes per point and does not reset on polling", async () => {
  const { ui, node } = await viewModel([], []);
  const at = Date.now();
  const sample = (current, time = at, id = 1) =>
    ui.event({
      type: "vitals",
      id,
      role: "默认角色",
      channel: "TapTap",
      port: 16384,
      at: time,
      values: { energy: { current, max: 280 }, silver: "8文", ingots: 0 },
    });
  const recovery = (now) => ui.recovery(vm.runInContext("vitals.values.energy", ui), now);
  sample(1679);
  assert.equal(recovery(at), "体力已满");
  sample(280);
  assert.equal(recovery(at), "体力已满");
  sample(263);
  assert.match(recovery(at), /1 小时 8 分钟回满/);
  sample(263, at + 60000);
  assert.match(recovery(at + 60000), /1 小时 7 分钟回满/);
  sample(0, at);
  assert.match(recovery(at), /18 小时 40 分钟回满/);
  sample(279, at);
  assert.match(recovery(at), /0 小时 4 分钟回满/);
  assert.match(recovery(at + 239999), /0 小时 1 分钟回满/);
  assert.equal(recovery(at + 240000), "预计已回满");
  sample(2, at, 2);
  assert.match(node("#vitals").innerHTML, /279/);
  await ui.change({ target: { id: "profile", value: "2", dataset: {} } });
  assert.doesNotMatch(node("#vitals").innerHTML, /279|8文/);
});

test("a regular task can opt into cooldown repetition and switch back without changing the old key", async () => {
  const { ui, node, saved } = await viewModel(
    [{ name: "喝茶", options: [], points: [], cd: "20分钟", repeatable: true }],
    [{ name: "喝茶" }],
  );
  const p = saved().profiles[0];
  beginRun(saved(), "start", p);
  await ui.action("edit:0");
  await ui.action("mode:task:loop");
  await ui.action("commit");
  assert.equal(saved().profiles[0].queue[0].loop, true);
  assert.match(node("#queue").innerHTML, /循环任务/);
  assert.equal(saved().profiles[0].scheduled, false);
  assert.throws(() => beginRun(saved(), "resume", saved().profiles[0]), /配置/);
  await ui.action("edit:0");
  await ui.action("mode:task:once");
  await ui.action("commit");
  assert.deepEqual(beginRun(saved(), "resume", saved().profiles[0]), []);
});
test("mixed queue shows the waiting point and clears the loop on stop", async () => {
  const tasks = ["华山苹果", "长白山苹果"].map((name) => ({
    name,
    options: [],
    points: [],
    family: "果蔬采摘",
    repeatable: true,
    cd: "2小时",
  }));
  const { ui, node } = await viewModel(tasks, [{ name: "长白山苹果", loop: true }, { name: "华山苹果" }]);
  assert.match(node("#queue").innerHTML, /一次性任务[\s\S]*华山苹果[\s\S]*循环任务[\s\S]*长白山苹果/);
  ui.event({ type: "start", mode: "start" });
  ui.event({ type: "cycleStart" });
  ui.event({ type: "cycleWait", name: "长白山苹果", point: "长白山 35 29", next: Date.now() + 7200000 });
  assert.match(node("#summary").innerHTML, /冷却中[\s\S]*长白山苹果/);
  assert.match(node("#queue").innerHTML, /长白山 35 29 · 下次/);
  assert.match(node("#controls").innerHTML, /移出本次循环/);
  ui.event({ type: "stopped", checkpoints: {} });
  assert.doesNotMatch(node("#controls").innerHTML, /断点继续/);
  assert.match(node("#queue").innerHTML, /已退出循环/);
});

test("home basics show the default travel policy and cannot be edited during a run", async () => {
  const { ui, node } = await viewModel();
  const home = node("#content");
  assert.match(home.innerHTML, /data-do="basics"/);
  assert.match(home.innerHTML, /不用马车票 · 不花银两乘车 · 自动识别轻功/);
  ui.event({ type: "start" });
  assert.match(home.innerHTML, /data-do="basics"[^>]*disabled/);
  await ui.action("basics");
  assert(!node("#modal").open);
});

test("home settings only modify the selected plan and retain an existing checkpoint", async () => {
  const { ui, node, saved } = await viewModel();
  const [plan, other] = saved().profiles;
  beginRun(saved(), "start", plan);
  const pending = structuredClone(saved().checkpoints);
  ui.event({ type: "stopped", checkpoints: pending });
  const dialog = node("#modal");
  const draft = {
    ticket: true,
    carter: false,
    small: false,
    key: false,
    autoRole: true,
    useJump: true,
    scheduled: false,
    at: "08:00",
  };
  dialog.querySelectorAll = (selector) =>
    selector !== "[data-basic]"
      ? []
      : Object.entries(draft).map(([basic, value]) => ({
          dataset: { basic },
          type: typeof value === "boolean" ? "checkbox" : "text",
          value,
          checked: value,
        }));
  dialog.querySelector = (selector) => (selector === "input:invalid" ? null : node(selector));
  Object.assign(node('[data-basic="at"]'), { validity: { valid: true }, reportValidity: () => true });
  await ui.action("basics");
  assert.match(node(".basicHint").textContent, /断点会保留/);
  await ui.action("saveBasics");
  const next = saved();
  assert.equal(next.profiles[0].ticket, true);
  assert.equal(next.profiles[0].carter, false);
  assert.equal(next.profiles[0].scheduled, false);
  assert.deepEqual(next.profiles[1], other);
  assert.deepEqual(next.checkpoints, pending);
  assert.throws(() => beginRun(next, "resume", next.profiles[0]), /配置已更改/);
  draft.ticket = false;
  await ui.action("basics");
  await ui.action("saveBasics");
  assert.deepEqual(beginRun(saved(), "resume", saved().profiles[0]), []);
});

test("restoring controls and saving an untouched task keeps the run resumable", async () => {
  const { ui, saved } = await viewModel(
    [{ name: "收取资源", options: [], points: [] }],
    [{ name: "收取资源" }],
  );
  beginRun(saved(), "start", saved().profiles[0]);
  const resume = () => beginRun(saved(), "resume", saved().profiles[0]);
  const change = (prop, type, value, checked) =>
    ui.change({ target: { dataset: { prop }, type, value, checked, checkValidity: () => true } });
  for (const prop of ["small", "ticket", "carter", "key"]) {
    await change(prop, "checkbox", "on", true);
    assert.throws(resume, /配置已更改/);
    await change(prop, "checkbox", "on", false);
    assert.deepEqual(resume(), []);
  }
  await change("dpi", "number", "320");
  assert.throws(resume, /配置已更改/);
  await change("dpi", "number", "240");
  assert.throws(resume, /配置已更改/);
  await change("dpi", "number", "0");
  for (const prop of ["autoRole", "useJump"]) {
    await change(prop, "checkbox", "on", false);
    assert.throws(resume, /配置已更改/);
    await change(prop, "checkbox", "on", true);
    assert.deepEqual(resume(), []);
  }
  await ui.action("edit:0");
  await ui.action("commit");
  assert.deepEqual(saved().profiles[0].queue[0].selected, {});
  assert.deepEqual(resume(), []);
});

const previewTasks = [
  {
    name: "购物",
    options: [],
    points: [
      { map: "成都", site: "1_2", item: "甲", price: 0.1, max: 10 },
      { map: "成都", site: "1_2", item: "乙", price: 0.025, max: 10 },
    ],
  },
  { name: "收取资源", options: [], points: [] },
  { name: "钓鱼", options: ["默认", "鱼饵 <5>"], points: [] },
  { name: "副本", options: ["一次", "两次"], points: [] },
];

test("editing and starting show the same purchase estimate and attended steps", async () => {
  const { ui, node } = await viewModel(previewTasks, [
    { name: "购物", selected: { 0: 3, 1: 5 } },
    { name: "收取资源" },
    { name: "钓鱼", value: "鱼饵 <5>" },
    { name: "副本" },
  ]);
  const dialog = node("#modal");
  await ui.action("edit:0");
  assert.match(dialog.innerHTML, /按清单自动支付银两，不使用元宝/);
  assert.equal(node("#pointSummary").textContent, "已选 2 项 · 预计 0.425 两");
  await ui.action("dismiss");
  await ui.action("start");
  assert.match(dialog.innerHTML, /购物 · 2 项明细 · 全单预计 0\.425 两/);
  assert.match(dialog.innerHTML, /按清单自动支付银两，不使用元宝/);
  assert.match(dialog.innerHTML, /收取资源需在场确认/);
  assert.match(dialog.innerHTML, /钓鱼 · 鱼饵 &lt;5&gt;/);
  assert.match(dialog.innerHTML, /副本 · 一次/);
  assert.doesNotMatch(dialog.innerHTML, /中断的点位/);
  await ui.action("dismiss");
  ui.event({ type: "stopped", checkpoints: { 1: { id: 1, points: [] } } });
  await ui.action("retry");
  assert.match(dialog.innerHTML, /上次中断的点位会重新执行，请先核对/);
  assert.match(dialog.innerHTML, /全单预计 0\.425 两/);
  assert.match(dialog.innerHTML, /data-do="accept:resume"/);
});

test("resume and discard explain the difference for unverified payments", async () => {
  const { ui, node } = await viewModel(previewTasks, [{ name: "购物", selected: { 0: 3, 1: 5 } }]);
  const review = { "购物/成都": ["成都药铺 · 甲 × 3 · 0.3 两", "成都药铺 · 乙 <待核对>"] };
  const current = { name: "购物", point: "成都 16 14", index: 0, total: 1 };
  ui.event({
    type: "stopped",
    checkpoints: { 1: { id: 1, points: [], review, current, startedAt: morning.getTime() } },
  });
  assert.match(node("#summary").innerHTML, /待核对 2 笔/);
  await ui.action("retry");
  const dialog = node("#modal");
  assert.match(dialog.innerHTML, /中断于 购物 · 成都 16 14 · 1\/1/);
  assert.match(dialog.innerHTML, /继续时会跳过/);
  assert.match(dialog.innerHTML, /甲 × 3 · 0\.3 两/);
  assert.match(dialog.innerHTML, /乙 &lt;待核对&gt;/);
  assert.doesNotMatch(dialog.innerHTML, /中断的点位会重新执行/);
  await ui.action("dismiss");
  await ui.action("discard");
  assert.match(dialog.innerHTML, /可能重复扣款/);
  assert.match(dialog.innerHTML, /甲 × 3 · 0\.3 两/);
});

test("schedule confirmation includes only enabled tasks and their prompts", async () => {
  const { ui, node } = await viewModel(previewTasks, [
    { name: "购物", enabled: false, selected: { 0: 3 } },
    { name: "收取资源" },
  ]);
  await ui.change({
    target: {
      type: "checkbox",
      value: "on",
      checked: true,
      dataset: { prop: "scheduled" },
      checkValidity: () => true,
    },
  });
  const html = node("#modal").innerHTML;
  assert.match(html, /data-do="accept:scheduled"/);
  assert.match(html, /收取资源需在场确认/);
  assert.doesNotMatch(html, /购物|预计|中断的点位/);
});

test("switching plans restores the original port and leaves the other schedule intact", async () => {
  const { ui, saved, node } = await viewModel();
  const change = (id, value) => ui.change({ target: { id, value, dataset: {}, checkValidity: () => true } });
  await change("profile", "2");
  await change("port", "16416");
  await change("profile", "1");
  assert.equal(saved().profiles[0].port, 16384);
  assert.equal(saved().profiles[1].port, 16416);
  assert(due(saved(), morning));
  assert.match(node("#device").innerHTML, /:16384/);
  const pending = { 1: { id: 1, points: ["skip/运镖"] } };
  ui.event({ type: "stopped", checkpoints: pending });
  assert.doesNotMatch(node("#controls").innerHTML, /data-do="start"/);
  assert.match(node("#controls").innerHTML, /data-do="retry"/);
});

test("launch locks duplicate actions without starting a queue, then restores the resume button", async () => {
  const calls = [];
  const job = Promise.withResolvers();
  const { ui, node } = await viewModel([], [], (method) => {
    calls.push(method);
    if (method === "cancelLaunch") job.resolve("已停止等待");
    return job.promise;
  });
  ui.event({ type: "stopped", checkpoints: { 1: { id: 1, points: ["skip/运镖"] } } });
  const launch = ui.action("launch");
  ui.event({ type: "launch", text: "等待安卓就绪" });
  assert.match(node("#device").innerHTML, /等待安卓就绪.*停止等待/s);
  assert.match(node("#profiles").innerHTML, /id="profile" disabled/);
  assert.match(node("#controls").innerHTML, /disabled/);
  await ui.action("launch");
  await ui.action("start");
  await ui.action("cancelLaunch");
  await launch;
  assert.deepEqual(calls, ["launch", "cancelLaunch"]);
  assert.match(node("#device").innerHTML, /启动游戏/);
  assert.match(node("#controls").innerHTML, /断点继续/);
  ui.event({ type: "start" });
  await ui.action("launch");
  assert.equal(calls.length, 2);
});
test("a failed launch restores the game button and keeps the existing plan", async () => {
  const { ui, node, saved } = await viewModel([], [], () => {
    throw Error("未安装");
  });
  const original = structuredClone(saved());
  await assert.rejects(ui.action("launch"), /未安装/);
  assert.match(node("#device").innerHTML, /data-do="launch"/);
  assert.deepEqual(saved(), original);
});
test("the home device picker switches only the selected plan and clears its stale preview", async () => {
  const { ui, node, saved, finish } = await viewModel();
  ui.event({ type: "frame", url: "old-frame" });
  assert.match(node("#device").innerHTML, /data-do="discover"/);
  const discovery = ui.action("discover");
  finish();
  await discovery;
  assert.match(node("#modal").innerHTML, /port:16416/);
  assert.equal(saved().profiles[0].port, 16384);
  const queue = structuredClone(saved().profiles[0].queue);
  await ui.action("port:16416");
  assert.equal(saved().profiles[0].port, 16416);
  assert.equal(saved().profiles[0].scheduled, false);
  assert.equal(saved().profiles[1].port, 16384);
  assert.deepEqual(saved().profiles[0].queue, queue);
  assert.doesNotMatch(node("#device").innerHTML, /old-frame/);
});
test("launch mismatch presents Android versions and disallows ambiguous ports without changing the plan", async () => {
  const { ui, node, saved } = await viewModel([], [], () => ({
    instances: [
      { name: "MuMu", version: "15.0", port: 16416 },
      { name: "A", port: 16448 },
      { name: "B", port: 16448 },
    ],
  }));
  await ui.action("launch");
  const html = node("#modal").innerHTML;
  assert.match(html, /16384.*安卓 15.0.*port:16416.*端口冲突/s);
  assert.doesNotMatch(html, /port:16448/);
  await ui.action("dismiss");
  assert.equal(saved().profiles[0].port, 16384);
  assert.equal(saved().profiles[0].scheduled, true);
});
test("delayed discovery must not replace an active input confirmation", async () => {
  const { ui, finish, node } = await viewModel();
  await ui.action("view:tune");
  const discovery = ui.action("discover");
  ui.event({ type: "start" });
  ui.event({ type: "ask", title: "确认收取资源", text: "核对画面" });
  finish();
  await discovery;
  assert.match(node("#modal").innerHTML, /确认收取资源/);
  assert.doesNotMatch(node("#modal").innerHTML, /选择 MuMu 实例/);
});
