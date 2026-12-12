const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { initial, migrate, beginRun, nextSettings, due, cooldownKey } = require("../app/state.cjs");
const { Device } = require("../app/adb.cjs");
const morning = new Date(2026, 11, 12, 8, 0, 10);

test("TapTap defaults and the old game channel never share checkpoints or cooldowns", () => {
  const state = initial();
  const p = state.profiles[0];
  const tap = structuredClone(p);
  assert.equal(tap.channel, "TapTap");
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
async function viewModel(tasks = [], queue) {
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
  vm.runInContext(fs.readFileSync(require.resolve("../app/ui/ui.js"), "utf8"), ui);
  await new Promise((resolve) => setImmediate(resolve));
  return { ui, node, saved: () => state, finish: () => finishDiscovery([{ name: "MuMu", port: 16416 }]) };
}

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
  assert.match(dialog.innerHTML, /购物需在场逐笔确认/);
  assert.equal(node("#pointSummary").textContent, "已选 2 项 · 预计 0.425 两");
  await ui.action("dismiss");
  await ui.action("start");
  assert.match(dialog.innerHTML, /购物 · 2 项明细 · 全单预计 0\.425 两/);
  assert.match(dialog.innerHTML, /购物需在场逐笔确认/);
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

test("delayed discovery must not replace an active input confirmation", async () => {
  const { ui, finish, node } = await viewModel();
  await ui.action("view:tune");
  const discovery = ui.action("discover");
  ui.event({ type: "start" });
  ui.event({ type: "ask", title: "确认收取资源", text: "核对画面" });
  finish();
  await discovery;
  assert.match(node("#modal").innerHTML, /确认收取资源/);
  assert.doesNotMatch(node("#modal").innerHTML, /选择正在运行的实例/);
});
