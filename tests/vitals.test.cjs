const assert = require("node:assert/strict");
const test = require("node:test");
const { existsSync } = require("node:fs");
const { setup } = require("../app/plans.cjs");
const { createReader, readEnergy } = require("../app/vitals.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
function drawHud(c, width, amount, limit) {
  const height = (width * 9) / 16;
  c.phone.setScreen({ width, height, left: 0, right: 0, top: 0, bottom: 0, densityDpi: 320 });
  const image = { width, height, data: Buffer.alloc(width * height * 4) };
  const pixels = new Uint32Array(image.data.buffer, image.data.byteOffset, width * height);
  const { 加号, 银两, 元宝 } = c.上侧,
    zoom = 银两.zoom;
  function write(x, letters, color) {
    for (const t of letters) {
      const glyph = c.ImageSet.Money[t];
      const w = Math.round((glyph?.width || 13) * zoom),
        h = Math.round((glyph?.height || 21) * zoom);
      const y0 = Math.round(36 * zoom - h / 2);
      for (let y = 0; y < h; y++)
        for (let i = 0; i < w; i++) {
          const lit =
            t === "/"
              ? Math.abs(i - ((h - 1 - y) * (w - 1)) / (h - 1)) < 1.1
              : glyph.data[
                  Math.floor(((y + 0.5) * glyph.height) / h) * glyph.width +
                    Math.floor(((i + 0.5) * glyph.width) / w)
                ];
          if (lit) pixels[(y0 + y) * width + x + i] = color;
        }
      x += w + Math.round(4 * zoom);
    }
  }
  write(加号.x - Math.round(176 * zoom), amount + "/" + limit, 0xa1ff56);
  write(银两.x + 10, "1025两207文", 0xffffff);
  write(元宝.x + 10, "183两", 0xfff000);
  return image;
}
for (const width of [1280, 1600, 1920, 2560])
  local("HUD reads stamina including overflow, silver and ingots at " + width, () => {
    const c = setup({ getStorage() {}, setStorage() {} });
    const read = createReader(),
      profile = { dpi: 320 };
    for (const [current, max] of [
      [270, 280],
      [280, 280],
      [1679, 280],
      [0, 280],
      [1, 180],
    ]) {
      const image = drawHud(c, width, current, max);
      assert.deepEqual(read(image, profile), {
        energy: { current, max },
        silver: "1025两207文",
        ingots: 183,
      });
      image.data.fill(0);
      assert.equal(read(image, profile), null);
    }
  });
test("stamina requires a diagonal divider and valid numeric bounds", () => {
  const width = 110,
    height = 30,
    data = Array(width * height).fill(0);
  const box = { width, height, data };
  assert.equal(
    readEnergy(box, 1, () => "123"),
    null,
  );
  for (let i = 0; i < 18; i++) {
    const row = i * width;
    data[row + 10] = data[row + 40 + Math.round((17 - i) * 0.6)] = data[row + 70] = 255;
  }
  for (const [a, b] of [
    ["", "120"],
    ["90", "0"],
    ["9两", "280"],
    ["-1", "280"],
  ]) {
    const nums = [a, b];
    assert.equal(
      readEnergy(box, 1, () => nums.shift()),
      null,
    );
  }
  const nums = ["0", "280"];
  assert.deepEqual(
    readEnergy(box, 1, () => nums.shift()),
    { current: 0, max: 280 },
  );
});
