const { test } = require("node:test");
const assert = require("node:assert/strict");
const { players, launchGame, configuredPort } = require("../app/mumu.cjs");
const { Device, gamePackage } = require("../app/adb.cjs");

const plan = { port: 16416, channel: "TapTap" };
const ready = { index: 1, port: 16416, ready: true, running: true };
const cold = { ...ready, ready: false, running: false };
const other = { ...ready, index: 0, port: 16384 };

test("MuMu single, multi and stopped players use the actual ADB mapping", () => {
  const stopped = { index: "1", name: "B", is_process_started: false, is_android_started: false };
  const active = { index: "0", name: "A", adb_port: "16384", is_android_started: true };
  const fallback = (index) => (index === 1 ? "16416" : null);
  assert.deepEqual(players(stopped, fallback), [{ ...cold, name: "B" }]);
  assert.deepEqual(players({ a: active, b: stopped }, fallback), [
    { ...other, name: "A" },
    { ...cold, name: "B" },
  ]);
  assert.deepEqual(players({ index: "../1" }, fallback), []);
  assert.deepEqual(players({ ...stopped, is_android_started: true }, fallback), []);
  assert.deepEqual(players({ ...stopped, index: "22" }, fallback), []);
});

test("Android 15 uses its own stopped mapping, never a leftover Android 12 directory", () => {
  const files = {
    readdirSync: () => ["MuMuPlayer-12.0-1", "MuMuPlayer-15.0-1", "MuMuPlayer-15.0-11"],
    readFileSync: (file) => {
      const host_port = file.includes("MuMuPlayer-15.0-1") ? 16416 : 16384;
      return JSON.stringify({ vm: { nat: { port_forward: { adb: { host_port } } } } });
    },
  };
  const port = (i, version) => configuredPort("root", i, version, files);
  const row = { index: "1", android_version: "15.0", is_android_started: false, name: "B" };
  assert.deepEqual(players({ 1: row }, port), [{ ...cold, version: "15.0", name: "B" }]);
  assert.equal(port(1, "12.0"), 16384);
  assert.equal(port(1), null);
  assert.equal(port(1, "13.0"), null);
  assert.equal(port(1, "../15.0"), null);
  files.readdirSync = () => ["MuMuPlayer-15.0-1"];
  assert.equal(port(1), 16416);
});

function scenario(lists, screens, profile = plan) {
  const actions = [],
    notes = [],
    controller = new AbortController();
  let time = 0;
  const options = {
    api: {
      list: async () => (lists.length > 1 ? lists.shift() : lists[0]),
      control: async (...args) => actions.push(args),
    },
    wait: async (ms) => {
      time += ms;
    },
    now: () => time,
    status: async () => (screens.length > 1 ? screens.shift() : screens[0]),
  };
  return {
    actions,
    notes,
    options,
    controller,
    run: () => launchGame(profile, (s) => notes.push(s), controller.signal, options),
  };
}

test("one cold boot and one game launch on the selected instance, then wait for real focus", async () => {
  const f = scenario(
    [[other, cold], [other], [other, ready]],
    ["booting", "installed", "installed", "active"],
  );
  assert.match(await f.run(), /已启动/);
  assert.deepEqual(f.actions, [
    [1, "launch"],
    [1, "app", "launch", "-pkg", "com.lanjing.yanyu.lanjing"],
  ]);
  assert.deepEqual(f.notes, ["正在启动 MuMu", "等待安卓就绪", "正在连接 MuMu", "正在启动烟雨江湖"]);
});
test("an instance booting externally is not restarted, and the original channel uses its own package", async () => {
  const f = scenario([[{ ...cold, running: true }], [ready]], ["installed", "active"], {
    ...plan,
    channel: "原脚本（yuedong）",
  });
  await f.run();
  assert.deepEqual(f.actions, [[1, "app", "launch", "-pkg", "com.lanjing.yanyu.yuedong"]]);
});
test("an existing foreground session is preserved", async () => {
  const f = scenario([[ready]], ["active"]);
  assert.match(await f.run(), /已在运行/);
  assert.deepEqual(f.actions, []);
});
test("no fallback to a different port, duplicate entry, unknown channel or missing app", async () => {
  for (const f of [
    scenario([[other]], []),
    scenario([[ready, { ...other, port: ready.port }]], []),
    scenario([[ready]], ["missing"]),
    scenario([[ready]], [], { ...plan, channel: "other" }),
  ]) {
    await assert.rejects(f.run(), /端口|渠道/);
    assert.deepEqual(f.actions, []);
  }
});
test("a removed instance returns fresh replacement choices without launching on a different port", async () => {
  const f = scenario([[ready]], [], { ...plan, port: 16384 });
  await assert.rejects(f.run(), { instances: [ready] });
  assert.deepEqual(f.actions, []);
});
test("a changed port during boot stops before opening a game", async () => {
  const f = scenario([[cold], [{ ...ready, port: 16666 }]], ["installed"]);
  await assert.rejects(f.run(), /端口已变化/);
  assert.deepEqual(f.actions, [[1, "launch"]]);
});
test("cancellation while probing cannot dispatch a late game launch", async () => {
  const f = scenario([[ready]], []);
  f.options.status = async () => {
    f.controller.abort();
    return "installed";
  };
  await assert.rejects(f.run(), { name: "AbortError" });
  assert.deepEqual(f.actions, []);
});
test("boot and focus timeouts are bounded and never cause repeated launch commands", async () => {
  const slow = scenario([[cold]], []);
  await assert.rejects(slow.run(), /启动超时/);
  assert.deepEqual(slow.actions, [[1, "launch"]]);
  const hidden = scenario([[ready]], ["installed"]);
  await assert.rejects(hidden.run(), /尚未检测到/);
  assert.equal(hidden.actions.length, 1);
});
test("the ADB probe checks the exact game activity and never issues input", async () => {
  const pkg = gamePackage(plan.channel);
  for (const [reply, state] of [
    ["package:/app/base.apk\n  mCurrentFocus=Window{abcd u0 " + pkg + "/.Main}", "active"],
    ["package:/app/base.apk\n  mCurrentFocus=Window{abcd u0 " + pkg + ".different/.Main}", "installed"],
    ["  mCurrentFocus=Window{abcd u0 unknown/.Home}", "missing"],
    ["", "booting"],
  ]) {
    const d = new Device(
      plan.port,
      undefined,
      async (port, cmd) => {
        assert.equal(port, plan.port);
        assert(cmd.startsWith("pm path " + pkg + "; dumpsys window"));
        return Buffer.from(reply);
      },
      plan.channel,
    );
    assert.equal(await d.gameState(), state);
  }
});
