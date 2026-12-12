const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { createHost, configure, run } = require("../app/engine.cjs");
const { setup, applyRole } = require("../app/plans.cjs");
const { initial, scanMode, nextSettings, beginRun, recordRole, migrate } = require("../app/state.cjs");
const { readGuild, readPage, addRows, scanJumps } = require("../app/recognition.cjs");
const { rolePanels, roleDevice } = require("./fixture.cjs");
const local = existsSync(sourcePath) ? test : test.skip;
const both = { guild: "极乐谷", jump: "天外天化身", standby: "水上漂" };

function panelReader(w = 1600, h = 900) {
  const panels = rolePanels(w, h),
    c = panels.c;
  let shot = panels.guild("无");
  const io = {
    profile: { dpi: 320 },
    call(method) {
      assert.equal(method, "frame");
      return shot;
    },
    sleep() {},
    log() {},
  };
  const host = createHost(io);
  configure(c, host, io.profile, host.getFrame(), io);
  host.freeze(true);
  return {
    host,
    ...panels,
    show(screen) {
      shot = screen;
      host.getFrame(true);
    },
  };
}
test("automatic scans are restricted to role-dependent runs and never enter read-only inspections", () => {
  const p = initial().profiles[0];
  for (const mode of ["start", "resume", "inspect", "scheduled", "fixture"])
    assert.equal(scanMode(p, mode), "");
  p.queue.push({ name: "收取资源" }, { name: "世界地图巡检" });
  assert.equal(scanMode(p, "start"), "");
  p.queue[1].enabled = true;
  for (const mode of ["start", "resume", "scheduled"]) assert.equal(scanMode(p, mode), "before");
  assert.equal(scanMode(p, "inspect"), "");
  p.autoRole = false;
  assert.equal(scanMode(p, "start"), "");
  assert.equal(scanMode(p, "recognize"), "only");
});
test("changing instance, channel or role invalidates results and a copy does not inherit another role", () => {
  const s = initial(),
    p = s.profiles[0];
  p.roleInfo = { ...both, at: 42 };
  for (const change of [{ port: 16416 }, { channel: "原脚本（yuedong）" }, { role: "其他" }, { id: 2 }]) {
    const q = { ...p, ...change };
    assert(!nextSettings(s, { active: q.id, profiles: [q] }).profiles[0].roleInfo);
  }
  const keep = nextSettings(s, { active: p.id, profiles: [{ ...p, ticket: true, roleInfo: null }] });
  assert.deepEqual(keep.profiles[0].roleInfo, p.roleInfo);
});
test("scanning itself preserves previous checkpoints, switching off route options requires review", () => {
  const s = initial(),
    p = s.profiles[0];
  p.queue[1].enabled = true;
  beginRun(s, "start", p);
  const q = { ...p, roleInfo: both };
  assert.deepEqual(beginRun(s, "resume", q), []);
  for (const flag of ["useJump", "autoRole"]) {
    assert.throws(() => beginRun(s, "resume", { ...q, [flag]: false }), /配置已更改/);
    assert.throws(
      () => nextSettings(s, { active: p.id, profiles: [{ ...q, [flag]: false, scheduled: true }] }),
      /定时/,
    );
  }
});
test("legacy selections are imported only once, never inherited by a different character", () => {
  const s = initial(),
    p = s.profiles[0];
  Object.assign(p, { guild: "少林寺", jump: "雁行功" });
  migrate(s);
  assert.equal(p.roleInfo.jump, "雁行功");
  assert.equal(p.roleInfo.at, 0);
  const q = { ...p, role: "角色二" };
  const updated = nextSettings(s, { active: q.id, profiles: [q] });
  assert.equal(migrate(JSON.parse(JSON.stringify(updated))).profiles[0].roleInfo, null);
});
test("only a running trip binds a guild, and another character cannot replace its checkpoint", () => {
  const s = initial(),
    p = s.profiles[0];
  p.queue[1].enabled = true;
  beginRun(s, "start", p);
  s.checkpoints[p.id].points.push("one");
  const trip = recordRole(s, p, "before", both);
  assert.equal(s.checkpoints[p.id].guild, undefined);
  assert.equal(trip.checkpoints[p.id].guild, both.guild);
  const other = { ...both, guild: "太乙教" };
  const inspected = recordRole(trip, p, "only", other);
  assert.deepEqual(inspected.checkpoints, trip.checkpoints);
  assert.deepEqual(inspected.profiles[0].roleInfo, other);
  assert.throws(() => recordRole(inspected, p, "before", other), /门派与断点/);
  assert.throws(() => recordRole(trip, { ...p, port: 16416 }, "only", other), /已切换/);
  assert.deepEqual(beginRun(trip, "resume", trip.profiles[0]), ["one"]);
});
test("a conflicting or duplicated badge is never silently used", () => {
  for (const rows of [
    [
      { name: "甲", active: true },
      { name: "乙", active: true },
    ],
    [
      { name: "甲", standby: true },
      { name: "甲", active: true },
    ],
    [{ name: "", active: true }],
    [{ name: "乙", standby: true, active: true }],
  ])
    assert.throws(() => addRows({}, rows), /不一致|冲突/);
});
for (const [w, h] of [
  [1280, 720],
  [1600, 900],
  [1920, 1080],
]) {
  local(w + " × " + h + " detects each local guild template and all shute jump names", async () => {
    const { c, host, show, guild, page } = panelReader(w, h);
    const guilds = Object.keys(c.v6.const.guildMap);
    assert.equal(guilds.length, 8);
    for (const g of guilds) {
      show(guild(g));
      assert.equal(await readGuild(c, host), g);
    }
    show(guild(null));
    assert.equal(await readGuild(c, host), null);
    const skills = Object.keys(c.v6.jump.jumpInfoDic).filter((k) => k !== "无法识别");
    assert.equal(skills.length, 54);
    for (let i = 0; i < skills.length; i += 4) {
      const items = skills.slice(i, i + 4);
      show(page(items.map((name, index) => [name, index === 0 ? "red" : index === 1 ? "blue" : null])));
      const rows = await readPage(c, host);
      assert.deepEqual(
        rows?.map((r) => r.name),
        items,
      );
      const flags = {};
      addRows(flags, rows);
      assert.deepEqual(flags, { jump: items[0], standby: items[1] });
    }
  });
}
local("a partial page containing a backup and an unreadable marked name is not accepted", async () => {
  const { c, host, page, show } = panelReader();
  show(page([["凌波微步"], ["踏浪行"], [null, "blue"]], 46));
  assert.equal(await readPage(c, host), null);
  show(page([["凌波微步"], ["踏浪行"], ["雁行功", "red"], ["水上漂", "blue"]], 54));
  const out = {};
  addRows(out, await readPage(c, host));
  assert.deepEqual(out, { jump: "雁行功", standby: "水上漂" });
});
function simulateList(create) {
  const { host, c, page, show } = panelReader();
  const pages = create(page);
  let index = 0;
  show(pages[0]);
  host.freeze(false);
  host.swipe = (_, y, x, to) => {
    index = to < y ? Math.min(index + 1, pages.length - 1) : 0;
    show(pages[index]);
  };
  return scanJumps(c, host, () => {});
}
local("short lists with no backup distinguish no active jump from a missed page", async () => {
  for (const count of [1, 2, 3, 4]) {
    const items = [["雁行功", "red"], ["水上漂"], ["凌波微步"], ["草上飞"]].slice(0, count);
    assert.deepEqual(await simulateList((page) => [page(items)]), { jump: "雁行功", standby: "" });
  }
  assert.deepEqual(await simulateList((page) => [page([["雁行功"]])]), { jump: "", standby: "" });
});
local("a missing drag followed by an overlapping final page is retried", async () => {
  const first = [["雁行功", "red"], ["天外天化身"], ["踏浪行"], ["草上飞"]];
  const result = await simulateList((page) => {
    const top = page(first);
    return [top, top, page([["踏浪行"], ["草上飞"], ["水上漂"], ["疾行步"]], 54)];
  });
  assert.deepEqual(result, { jump: "雁行功", standby: "" });
});
local("a remembered final page and a lost first swipe cannot hide the primary jump", async () => {
  const { host, c, page, show } = panelReader();
  const top = page([["雁行功", "red"], ["踏浪行"], ["草上飞"], ["健行步"]]);
  const last = page([["草上飞"], ["健行步"], ["水上漂", "blue"], ["轻纵术"]], 54);
  let attempts = 0;
  show(last);
  host.freeze(false);
  host.swipe = (_, y, x, to) => {
    if (to < y) show(last);
    else if (++attempts > 1) show(top);
  };
  assert.deepEqual(await scanJumps(c, host, () => {}), { jump: "雁行功", standby: "水上漂" });
  assert(attempts >= 3);
});
local("blocked screens, missing guilds and a failed save halt before task execution", async () => {
  const panel = rolePanels().guild(null);
  for (const failure of ["blocked", "guild", "save"]) {
    const device = roleDevice(),
      taps = [],
      events = [];
    const p = { queue: [{ name: "定位检查" }], roleInfo: both, dpi: 320 };
    await assert.rejects(
      run({
        profile: p,
        scan: "before",
        sleep() {},
        log() {},
        emit(e) {
          events.push(e.type);
        },
        call(method, args) {
          if (method === "role") return false;
          if (method === "frame" && (failure === "blocked" || (failure === "guild" && taps.length === 1)))
            return panel;
          if (method === "input" && args.length === 2) taps.push(args);
          return device[method](args);
        },
      }),
      /主界面|主角门派|记录识别结果/,
    );
    assert(!events.some((e) => ["progress", "location", "checkpoint"].includes(e)));
    assert.equal(taps.length, { blocked: 0, guild: 2, save: 3 }[failure]);
    if (taps.length) assert.deepEqual(taps.at(-1), [1524, 799]);
    assert.deepEqual(p.roleInfo, both);
  }
});
local("unrelated pages cannot hide an overlooked backup", async () => {
  await assert.rejects(
    simulateList((page) => [page([["凌波微步", "red"], ["踏浪行"]]), page([["疾行步"], ["水上漂", "blue"]])]),
    /完整核对/,
  );
});
local(
  "standalone recognition never enters a pending task, and the preflight continues after capture",
  async () => {
    for (const scan of ["only", "before"]) {
      const device = roleDevice(),
        events = [],
        inputs = [];
      const io = {
        profile: { queue: [{ name: scan === "only" ? "不可执行" : "定位检查" }], dpi: 320 },
        scan,
        sleep() {},
        log() {},
        emit(e) {
          events.push(e);
        },
        call(method, args) {
          if (method === "role") {
            events.push({ type: "role", info: args });
            return true;
          }
          if (method === "input") inputs.push(args);
          return device[method](args);
        },
      };
      await run(io);
      assert.deepEqual(
        inputs.filter((x) => x.length === 2),
        [
          [164, 849],
          [1189, 661],
          [1524, 799],
        ],
      );
      const role = events.find((e) => e.type === "role").info;
      assert.deepEqual([role.guild, role.jump, role.standby], ["太乙教", "雁行功", "水上漂"]);
      const completed = events.filter((e) => e.type === "checkpoint");
      assert.equal(completed.length, scan === "only" ? 0 : 1);
      if (completed.length) assert.equal(completed[0].name, "定位检查");
    }
  },
);
local("the detected active and backup are available to shute trip planning", () => {
  const host = { getStorage() {}, setStorage() {} };
  const c = setup(host),
    v = c.v6;
  c.phone.setScreen({ width: 1600, height: 900, left: 0, right: 0, top: 0, bottom: 0, densityDpi: 320 });
  const map = v.maps.getMapData("空绝谷");
  assert.equal(v.AStar.search(13, 17, 21, 5, map).length, 0);
  applyRole(c, host, { roleInfo: both });
  const jumps = v.role.jump.getJumpInfo();
  assert.equal(v.data.runtime.guild, "极乐谷");
  assert.equal(jumps.selected, both.jump);
  assert.equal(jumps.standby, both.standby);
  const route = v.AStar.search(13, 17, 21, 5, map);
  const steps = v.AStar.pointsToSteps(route, "空绝谷", 5);
  assert(steps.some((s) => s.type === "轻功" && s.start.y === 9 && s.end.y === 7));
  for (const [place, from, to, skill] of [
    ["空绝谷", [21, 9], [21, 7], both.jump],
    ["成都", [1, 15], [1, 13], both.standby],
  ]) {
    const list = v.maps.getJumpConfigListByPosition(place, ...from, ...to);
    assert(list.some((x) => v.jump.getBestJump(x, jumps)?.name === skill));
  }
  const off = setup(host, { roleInfo: both, useJump: false });
  assert.equal(off.v6.role.guild, "极乐谷");
  assert.equal(off.v6.data.runtime.isEnabledJump, false);
  assert.equal(off.v6.role.jump.getJumpInfo().standby, null);
});
