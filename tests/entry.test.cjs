const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { setup } = require("../app/plans.cjs");
const { synthetic } = require("./fixture.cjs");
const { enterGame, entryReader } = require("../app/entry.cjs");
const local = existsSync(sourcePath) ? test : test.skip;

// Simulate the TapTap server picker using the observed 16:9 layout.
// No names, screenshots or login information are stored.
function picker(width, missing = "") {
  const height = (width * 9) / 16;
  const data = Buffer.alloc(width * height * 4);
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  pixels.fill(0xffdddabe);
  const scale = width / 1600;
  function rect(x, y, w, h, color) {
    for (let j = Math.round(y * scale); j < Math.round((y + h) * scale); j++)
      pixels.fill(
        color | 0xff000000,
        j * width + Math.round(x * scale),
        j * width + Math.round((x + w) * scale),
      );
  }
  rect(580, 610, 410, 54, 0x080807);
  rect(607, 628, 41, 10, 0xeeeeee);
  rect(931, 626, 53, 12, 0xffffff);
  if (missing !== "role") rect(730, 631, 156, 9, 0xffe322);
  if (missing !== "start") for (let j = 0; j < 4; j++) rect(690 + j * 61, 696, 16, 46, 0x221a10);
  if (missing !== "check") rect(495, 773, 11, 20, 0xf33609);
  const c = setup({ getStorage() {}, setStorage() {} });
  const t = c.ImageSet.SpecIcon.年龄限制;
  rect(24, 702, 68, 74, 0x224c83);
  if (missing !== "icon") {
    const w = Math.round((t.width * width) / 1920),
      h = Math.round((t.height * width) / 1920);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (t.data[Math.floor(((y + 0.5) * t.height) / h) * t.width + Math.floor(((x + 0.5) * t.width) / w)])
          pixels[(Math.round(712 * scale) + y) * width + Math.round(34 * scale) + x] = 0xffffffff;
  }
  return { data, width, height };
}
for (const width of [1280, 1600, 1920, 2560]) {
  local("start screen and in-game HUD are distinct at " + width, async () => {
    const read = entryReader({});
    const result = await read(picker(width), 320);
    assert.equal(result?.state, "ready");
    assert(Math.abs(result.tap[0] - width / 2) < 3);
    assert(Math.abs(result.tap[1] - width * 0.45) < 5);
    assert.equal((await read(synthetic(width, (width * 9) / 16), 320)).state, "main");
  });
}
local(
  "requires a character, title, and a native shute badge; agreements are never auto-checked",
  async () => {
    const read = entryReader({});
    for (const key of ["role", "start", "icon"]) assert.equal(await read(picker(1600, key), 320), null);
    assert.equal((await read(picker(1600, "check"), 320)).state, "unchecked");
  },
);

function scenario(pages) {
  const taps = [],
    shown = [],
    controller = new AbortController();
  let time = 0;
  const device = {
    check: async () => 320,
    frame: async () => (pages.length > 1 ? pages.shift() : pages[0]),
    input: async (tap) => taps.push(tap),
  };
  const options = {
    read: async (page) => page,
    now: () => time,
    wait: async (ms) => {
      time += ms;
    },
  };
  return {
    taps,
    shown,
    controller,
    device,
    options,
    run: () =>
      enterGame(
        device,
        {},
        () => {},
        controller.signal,
        (shot) => shown.push(shot),
        options,
      ),
  };
}
const selected = { state: "ready", server: [0, 0, 0], tap: [799, 721] };
const main = { state: "main" };
local("offline startup plays through loading, stable selection, delayed transition and HUD", async () => {
  const page = picker(1600),
    hud = synthetic(1600, 900);
  const f = scenario([{ width: 0, height: 0 }, page, page, page, page, hud]);
  delete f.options.read;
  assert.match(await f.run(), /已进入/);
  assert.deepEqual(f.taps, [[799, 721]]);
  assert.equal(f.shown[0], hud);
});
test("already in game, changing selection and missing consent never dispatch taps", async () => {
  for (const pages of [
    [main],
    [selected, { ...selected, server: [0xffffff, 0, 0] }, main],
    [selected, {}, main],
  ]) {
    const f = scenario(pages);
    await f.run();
    assert.deepEqual(f.taps, []);
  }
  const f = scenario([{ state: "unchecked" }]);
  await assert.rejects(f.run(), /协议/);
  assert.deepEqual(f.taps, []);
});
test("unknown screen times out; stalled selection and lost acknowledgements never retry the tap", async () => {
  const none = scenario([{}]);
  await assert.rejects(none.run(), /未识别/);
  assert.deepEqual(none.taps, []);
  const f = scenario([selected]);
  await assert.rejects(f.run(), /已点一次/);
  assert.equal(f.taps.length, 1);
  const lost = scenario([selected]);
  lost.device.input = async (tap) => {
    lost.taps.push(tap);
    throw Error("连接中断");
  };
  await assert.rejects(lost.run(), /连接中断/);
  assert.equal(lost.taps.length, 1);
});
test("stop during recognition blocks a late tap", async () => {
  const f = scenario([selected]);
  f.options.wait = async () => f.controller.abort();
  await assert.rejects(f.run(), { name: "AbortError" });
  assert.deepEqual(f.taps, []);
});
