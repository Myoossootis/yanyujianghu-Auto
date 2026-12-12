const { setup } = require("../app/plans.cjs");
function synthetic(width = 1920, height = 1080, xy = "(12,23)") {
  const s = setup({ getStorage() {}, setStorage() {} });
  s.phone.setScreen({ width, height, left: 0, right: 0, top: 0, bottom: 0, densityDpi: 240 });
  const data = Buffer.alloc(width * height * 4);
  const pixels = new Uint32Array(data.buffer);
  pixels.fill(0xff000000);
  function paint(box, letters) {
    const zoom = box.zoom;
    let x0 = box.centerX - Math.round((letters.reduce((n, l) => n + l.width + 4, 0) * zoom) / 2);
    for (const t of letters) {
      const w = Math.round(t.width * zoom),
        h = Math.round(t.height * zoom);
      const y0 = box.centerY - Math.floor(h / 2) + (t.name === "," ? 7 : 0);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (
            t.data[Math.floor(((y + 0.5) * t.height) / h) * t.width + Math.floor(((x + 0.5) * t.width) / w)]
          )
            pixels[(y + y0) * width + x0 + x] = 0xffffffff;
      x0 += w + Math.round(4 * zoom);
    }
  }
  paint(s.上侧.加号, [s.ImageSet.SpecIcon.加号]);
  paint(s.右侧.城市, [s.ImageSet.Map.成都]);
  paint(
    s.右侧.坐标,
    [...xy].map((k) => s.ImageSet.XY[k]),
  );
  return {
    width,
    height,
    data,
    areas: { open: s.底部.地图, close: s.世界地图.返回, collect: s.世界地图.收取资源 },
  };
}
module.exports = { synthetic };
