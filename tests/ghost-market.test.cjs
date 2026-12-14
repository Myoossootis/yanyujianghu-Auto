const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup } = require("../app/plans.cjs");
const { configure } = require("../app/engine.cjs");
const { region } = require("./fixture.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;

// Use shute's real step 48, map, pathfinder and projection. Simulate only
// what the game shows, the load transitions and the final walk in Luoyang.
function route(x, y, width = 1600) {
  const screen = { width, height: (width * 9) / 16 };
  const state = { map: "鬼市", x, y, dialog: "", taps: [], steps: [], arrivals: [] };
  const well = region(
    "025765003345533445143460504553166725458270342474640422365224325564465634451251554451750355556655",
    16,
  );
  const climb = region(
    "172637300544355128354851052354403657572005325430137465100535555235373551243151000237221031301454",
    16,
    0xffffff,
    0,
  );
  const h = {
    getStorage() {},
    setStorage() {},
    freeze() {},
    sleep() {},
    getFrame: () => screen,
    getScreenAreaColorsAsync: async (box) => ({ ...box, data: Array(box.width * box.height).fill(0) }),
    getScreenAreaColors(box) {
      if (box === c.对话框.按钮1) return state.wrongButton ? well : climb;
      return state.wrongTitle ? climb : well;
    },
    click(px, py) {
      assert.equal(state.map, "鬼市");
      if (state.dialog) {
        assert.deepEqual([px, py], [c.对话框.按钮1.centerX, c.对话框.按钮1.centerY]);
        state.taps.push(state.dialog);
        if (state.dialog === "摆渡") {
          if (!state.missedBoat) Object.assign(state, { x: 3, y: 7 });
        } else if (!state.missedWell) Object.assign(state, { map: "洛阳", x: 27, y: 31 });
        state.dialog = "";
        return;
      }
      const k = c.phone.grid.width / 90;
      assert(px > c.地形.left + 320 * k && px < c.地形.right && py > c.地形.top && py < c.地形.bottom);
      const camera = c.phone.getOffset("鬼市", state.x, state.y);
      const a = (px - c.地形.centerX - camera.x) / c.phone.grid.width;
      const b = (py - c.地形.centerY - camera.y) / c.phone.grid.height;
      const dx = Math.round((a + b) / 2),
        dy = Math.round((b - a) / 2);
      assert(Math.abs(dx) + Math.abs(dy) <= 3);
      state.steps.push([state.x + dx, state.y + dy]);
      if (!state.stuck) {
        state.x += dx;
        state.y += dy;
      }
    },
  };
  const c = setup(h),
    v = c.v6;
  configure(c, h, {}, screen, {
    log() {},
    emit(e) {
      if (e.type === "location") state.arrivals.push([e.info.map, e.info.x, e.info.y]);
    },
  });
  v.cursor = { map: "鬼市", x, y };
  v.go.byTicketAsync = v.go.byCarterAsync = v.go.byReturnCharmAsync = async () => false;
  v.image.utils.isSame = () => false;
  v.popup.isInMainAsync = () => !state.dialog;
  v.popup.isDialogOpenedAsync = () => !!state.dialog;
  v.api.getMapXYAsync = () => ({ isSuccess: true, map: state.map, x: state.x, y: state.y });
  v.api.testPositionAsync = () => ({
    isTestSuccess: state.map === "洛阳",
    isOcrSuccess: true,
    ...v.api.getMapXYAsync(),
  });
  v.popup.openNpcDialogAsync = () => {
    assert.deepEqual([state.x, state.y], [5, 17]);
    state.dialog = "摆渡";
    return true;
  };
  v.popup.openBuildingDialogAsync = () => {
    assert.deepEqual([state.x, state.y], [2, 6]);
    state.dialog = "攀爬";
    return true;
  };
  v.api.findImageAsync = (_, name) => {
    assert.equal(name, "摆渡");
    return state.noFerry ? null : c.对话框.按钮1;
  };
  v.go.toAsync = async (_, tx, ty) => {
    assert.deepEqual([state.map, state.x, state.y], ["洛阳", 27, 31]);
    assert.deepEqual([tx, ty], [31, 12]);
    state.taps.push("驻使门口");
    v.cursor = { map: "洛阳", x: tx, y: ty };
  };
  return {
    state,
    v,
    run: () => v.go.farAsync(h, undefined, { map: "洛阳", x: 31, y: 12 }, true, 1, "商会驻使"),
  };
}

local("chamber after Jiuyou and the (17,6) checkpoint both walk to the correct return ferry", async () => {
  for (const [x, y, width] of [
    [20, 3, 1600],
    [17, 6, 1600],
    [17, 6, 1280],
    [17, 6, 1920],
    [5, 17, 1600],
  ]) {
    const { state, v, run } = route(x, y, width);
    if (width === 1600) {
      const p = v.screen.getPositionOfScreen("鬼市", 17, 6, 5, 17);
      assert.deepEqual([p.x, p.y], [-1374, 397]);
    }
    v.maps.getMapData("鬼市").surrounds[x + "_" + y] = [];
    await run();
    assert.deepEqual(state.taps, ["摆渡", "攀爬", "驻使门口"]);
    assert.deepEqual(state.arrivals.slice(-4), [
      ["鬼市", 5, 17],
      ["鬼市", 3, 7],
      ["鬼市", 2, 6],
      ["洛阳", 27, 31],
    ]);
    if (x === 17) assert.deepEqual(state.steps[0], [15, 7]);
  }
});
local("resuming on the well side never crosses back", async () => {
  for (const [x, y] of [
    [3, 7],
    [2, 6],
  ]) {
    const { state, run } = route(x, y);
    await run();
    assert.deepEqual(state.taps, ["攀爬", "驻使门口"]);
  }
});
local("failed walk, unverified options or missed transitions stop before further actions", async () => {
  for (const [key, x, y, expected, actions] of [
    ["stuck", 17, 6, /未确认步行/, []],
    ["noFerry", 5, 17, /摆渡/, []],
    ["missedBoat", 5, 17, /已上岸/, ["摆渡"]],
    ["wrongTitle", 2, 6, /攀爬/, []],
    ["wrongButton", 2, 6, /攀爬/, []],
    ["missedWell", 2, 6, /已出井/, ["攀爬"]],
  ]) {
    const { state, run } = route(x, y);
    state[key] = true;
    await assert.rejects(run(), expected);
    assert.deepEqual(state.taps, actions);
    assert(state.steps.length <= 1);
  }
});
local("no path or offscreen projection never falls back to a remote tap", async () => {
  for (const invalid of ["route", "screen"]) {
    const { state, v, run } = route(17, 6);
    if (invalid === "route") v.AStar.search = () => [];
    else v.screen.getPositionOfScreen = () => ({ x: -1374, y: 397 });
    await assert.rejects(run(), /未找到步行路线|超出可见地形/);
    assert.deepEqual(state.steps, []);
    assert.deepEqual(state.taps, []);
  }
});
