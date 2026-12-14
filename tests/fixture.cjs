const { setup } = require("../app/plans.cjs");
function synthetic(width = 1920, height = 1080, xy = "(12,23)", price = "", city = "成都") {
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
  paint(s.右侧.城市, [s.ImageSet.Map[city] || s.ImageSet.MapExt[city]]);
  if (price)
    paint(
      s.购物框.价格,
      [...price].map((key) => s.ImageSet.Price[key]),
    );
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
// Synthetic, in-memory game panels. All glyphs come from the user's local
// shute templates; there are no user screenshots or bundled credentials.
function rolePanels(width = 1600, height = 900) {
  const c = setup({ getStorage() {}, setStorage() {} });
  c.phone.setScreen({ width, height, left: 0, right: 0, top: 0, bottom: 0, densityDpi: 320 });
  const ro = c.角色框;
  let pixels;
  function fill(box, color) {
    for (let y = box.y; y < box.y + box.height; y++)
      pixels.fill(color | 0xff000000, y * width + box.x, y * width + box.x + box.width);
  }
  function glyph(box, letter, color) {
    const w = Math.round(letter.width * box.zoom),
      h = Math.round(letter.height * box.zoom);
    const x0 = box.centerX - Math.floor(w / 2),
      y0 = box.centerY - Math.floor(h / 2);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (
          letter.data[
            Math.floor(((y + 0.5) * letter.height) / h) * letter.width +
              Math.floor(((x + 0.5) * letter.width) / w)
          ]
        )
          pixels[(y0 + y) * width + x0 + x] = color | 0xff000000;
      }
  }
  function panel() {
    const data = Buffer.alloc(width * height * 4);
    pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
    pixels.fill(0xffa29887);
    for (const rect of [ro.块, ro.块2, ro.块3]) fill(rect, 0xf4deba);
    fill(ro.离开, 0xdd0000);
    return { width, height, data };
  }
  function guild(name) {
    const screen = panel();
    fill(ro.角色名称, 0xffdd00);
    fill(ro.门派名称, 0xf4deba);
    if (name) glyph(ro.门派名称, c.ImageSet.GuildName[name], 0x301800);
    return screen;
  }
  function page(rows, offset = 0) {
    const screen = panel();
    for (const [i, [name, mark]] of rows.entries()) {
      const centerY = ro.功法名称.centerY + Math.round(i * 136 * ro.功法名称.zoom + offset);
      const center = (box) => ({ ...box, y: centerY - Math.floor(box.height / 2), centerY });
      const label = center(ro.功法名称);
      fill(
        { ...label, y: centerY - Math.round(label.height * 0.39), height: Math.round(label.height * 0.78) },
        0x101010,
      );
      if (name) glyph(label, c.ImageSet.Jump[name], 0xffffff);
      if (mark) fill(center(ro.是否激发), mark === "red" ? 0xd12417 : 0x2589de);
    }
    return screen;
  }
  return { c, ro, guild, page };
}
function roleDevice() {
  const { c, ro, guild, page } = rolePanels(),
    home = synthetic(1600, 900);
  const sheets = [
    page([["雁行功", "red"], ["疾行步"], ["草上飞"], ["健行步"]]),
    page([["草上飞"], ["健行步"], ["水上漂", "blue"], ["轻纵术"]], 50),
  ];
  let current = home;
  function input([x, y, endX, endY]) {
    const at = (box) => x === box.centerX && y === box.centerY;
    if (current === home && at(c.下侧.角色)) current = guild("太乙教");
    else if (current !== home && at(ro.轻功入口)) current = sheets[0];
    else if (current !== home && at(ro.离开)) current = home;
    else if (sheets.includes(current) && x === endX && x > ro.功法列表.x && x < ro.功法列表.right)
      current = sheets[Number(y > endY)];
    else throw Error("离线模拟器拒绝未知操作");
  }
  return { check() {}, frame: () => current, input };
}
// In-memory glyph masks for dialog tests. No device captures are stored.
function region(code, n, on = 0x27150c, off = 0xffffff) {
  const width = n * 5,
    height = (code.length / n) * 4,
    data = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const level = +code[Math.floor(y / 4) * n + Math.floor(x / 5)];
      data.push(((x % 5) + 5 * (y % 4)) * 9 < level * 20 ? on : off);
    }
  return { width, height, data };
}
module.exports = { synthetic, rolePanels, roleDevice, region };
