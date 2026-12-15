const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { setup } = require("../app/plans.cjs");
const { crop } = require("../app/ink.cjs");
const { synthetic } = require("./fixture.cjs");
const { enterGame, entryReader } = require("../app/entry.cjs");
const local = existsSync(sourcePath) ? test : test.skip;

// Simulate the TapTap server picker using the observed 16:9 layout.
// No names, screenshots or login information are stored.
function picker(width, missing = "", overlay = "") {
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
  function badge(t, left, top) {
    const w = Math.round((t.width * width) / 1920),
      h = Math.round((t.height * width) / 1920);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (t.data[Math.floor(((y + 0.5) * t.height) / h) * t.width + Math.floor(((x + 0.5) * t.width) / w)])
          pixels[(Math.round(top * scale) + y) * width + Math.round(left * scale) + x] = 0xffffffff;
  }
  rect(24, 702, 68, 74, 0x224c83);
  if (missing !== "icon") badge(c.ImageSet.SpecIcon.年龄限制, 34, 712);
  if (overlay === "corner") {
    rect(1191, 30, 75, 58, 0x666666);
    badge(c.ImageSet.SpecIcon.关闭华为广告, 1195, 31);
  }
  if (overlay === "notice") {
    rect(1318, 126, 66, 66, 0xff0000);
    rect(381, 236, 1000, 1, 0xffffff);
  }
  return { data, width, height };
}
local("a Huawei close-icon match on the TapTap title must not block a stable start", async () => {
  const page = picker(1600, "", "corner");
  const host = {
    getStorage() {},
    setStorage() {},
    getScreenAreaColorsAsync: async (area) => crop(page, area),
  };
  const c = setup(host, { channel: "TapTap" });
  c.phone.setScreen({ width: 1600, height: 900, left: 0, right: 0, top: 0, bottom: 0, densityDpi: 320 });
  assert.equal(await c.v6.popup.isAdDialogOpenedAsync(host), true);
  const f = scenario([page, page, page, synthetic(1600, 900)]);
  f.options.read = entryReader({ channel: "TapTap" });
  assert.match(await f.run(), /已进入/);
  assert.deepEqual(f.taps, [[799, 721]]);
});
local("notice, hidden start or missing consent still prevent entry on TapTap", async () => {
  const read = entryReader({ channel: "TapTap" });
  assert.equal(await read(picker(1600, "", "notice"), 320), null);
  assert.equal(await read(picker(1600, "start", "corner"), 320), null);
  assert.equal((await read(picker(1600, "check", "corner"), 320)).state, "unchecked");
});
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
const offlineLog = { state: "offlineLog", tap: [1240, 158] };
const activity = { state: "activity", tap: [1377, 110] };

// Paint coarse ink densities only. No account details or actual game frames.
function panelFrame(panel, missing) {
  const data = Buffer.alloc(1600 * 900 * 4);
  const pixels = new Uint32Array(data.buffer, data.byteOffset, 1600 * 900);
  pixels.fill(0xff808080);
  function stamp(x, y, w, h, rows, color) {
    for (let j = 0; j < h; j++) {
      const row = rows[Math.floor((j * rows.length) / h)];
      for (let i = 0; i < w; i++) {
        const density = Number(row[Math.floor((i * row.length) / w)]);
        if ((i + j * 4) % 9 < density) pixels[(y + j) * 1600 + x + i] = color;
      }
    }
    pixels[y * 1600 + x + w - 1] = pixels[(y + h - 1) * 1600 + x] = color;
  }
  const log = panel === offlineLog;
  if (missing !== "close")
    stamp(
      log ? 1211 : 1348,
      log ? 134 : 87,
      log ? 57 : 58,
      log ? 47 : 45,
      ["00000058", "00000198", "78300697", "59813981", "28978920", "02999300", "00599100", "00668400"],
      0xffff0000,
    );
  if (missing !== "title") {
    if (log)
      stamp(
        713,
        190,
        173,
        35,
        [
          "35531143411555012621",
          "55651537621525113533",
          "47750545621535106753",
          "36640543731636101322",
          "56660332811514135512",
          "44450425251655110377",
        ],
        0xff101010,
      );
    else
      stamp(
        741,
        121,
        120,
        39,
        ["334500004240", "114000002163", "256510015555", "126400003243", "240400005543", "233400002333"],
        0xffffffff,
      );
  }
  return { width: 1600, height: 900, data };
}
local("startup panels require their own title and close mark together", async () => {
  const read = entryReader({ channel: "TapTap" });
  for (const panel of [offlineLog, activity]) {
    assert.deepEqual(await read(panelFrame(panel), 320), panel);
    for (const missing of ["title", "close"]) assert.equal(await read(panelFrame(panel, missing), 320), null);
  }
});
local("TapTap startup passes through both panels and a brief glimpse of the map", async () => {
  const page = picker(1600, "", "corner"),
    log = panelFrame(offlineLog),
    event = panelFrame(activity),
    hud = synthetic(1600, 900);
  const f = scenario([page, page, log, log, log, hud, event, event, event, hud, hud]);
  delete f.options.read;
  assert.match(await f.run(), /已进入/);
  assert.deepEqual(f.taps, [selected.tap, offlineLog.tap, activity.tap]);
  assert.deepEqual(f.shown, [hud]);
});
test("activity at launch is closed once even if the panel persists or reappears", async () => {
  const f = scenario([activity, activity, {}, activity, activity, main]);
  await f.run();
  assert.deepEqual(f.taps, [activity.tap]);
  const stopped = scenario([activity]);
  stopped.options.wait = async () => stopped.controller.abort();
  await assert.rejects(stopped.run(), { name: "AbortError" });
  assert.deepEqual(stopped.taps, []);
});
test("an offline log needs two stable frames and never permits another start", async () => {
  const normal = scenario([selected, selected, {}, offlineLog, offlineLog, offlineLog, main]);
  assert.match(await normal.run(), /已进入/);
  assert.deepEqual(normal.taps, [selected.tap, offlineLog.tap]);
  const transient = scenario([offlineLog, {}, selected, selected, main]);
  await transient.run();
  assert.deepEqual(transient.taps, []);
  const shifted = scenario([offlineLog, { ...offlineLog, tap: [1240, 180] }, main]);
  await shifted.run();
  assert.deepEqual(shifted.taps, []);
  const stuck = scenario([offlineLog]);
  await assert.rejects(stuck.run(), /离线日志/);
  assert.deepEqual(stuck.taps, [offlineLog.tap]);
});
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
