// Keep this OCR context separate from shute's purchase balance and its adaptive thresholds.
const { setup } = require("./plans.cjs");
const { crop } = require("./ink.cjs");
function columns({ data, width, height }, cut) {
  const spans = [];
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if ((data[y * width + x] & 255) < cut) continue;
      let span = spans.at(-1);
      if (!span || x > span.right + 1) {
        span = { left: x, right: x, top: y, bottom: y, count: 0 };
        spans.push(span);
      }
      span.right = x;
      span.top = Math.min(span.top, y);
      span.bottom = Math.max(span.bottom, y);
      span.count++;
    }
  }
  return spans;
}
// Compare the whole printed number with shute's digit masks. Its fast
// money OCR can silently drop a narrow leading 1 after MuMu rescaling.
function recognize(box, letters, zoom) {
  const { width, height, data } = box;
  let best = 0,
    text = "";
  for (const cut of [200, 180, 215, 165, 230]) {
    const spans = columns(box, cut);
    let quality = 0,
      result = "";
    for (const { left, right, top, bottom, count } of spans) {
      const w = right - left + 1,
        h = bottom - top + 1;
      let score = 0,
        second = 0,
        char = "";
      for (const key of "0123456789两文") {
        const t = letters[key];
        if (Math.abs(w - t.width * zoom) > 2.2 || Math.abs(h - t.height * zoom) > 2.8) continue;
        let both = 0,
          lit = 0;
        for (let y = 0; y < h; y++) {
          const row = Math.floor(((y + 0.5) * t.height) / h) * t.width;
          for (let x = 0; x < w; x++) {
            if (!t.data[row + Math.floor(((x + 0.5) * t.width) / w)]) continue;
            lit++;
            if ((data[(top + y) * width + left + x] & 255) >= cut) both++;
          }
        }
        const fit = (2 * both) / (count + lit);
        if (fit > score) {
          second = score;
          score = fit;
          char = key;
        } else second = Math.max(second, fit);
      }
      if (score < 0.59 || score - second < 0.022) {
        result = "";
        break;
      }
      quality += score;
      result += char;
    }
    if (result && quality / result.length > best) {
      best = quality / result.length;
      text = result;
      if (best > 0.98) break;
    }
  }
  return text;
}
function slash(area, k) {
  for (const cutoff of [210, 215, 205, 225, 195]) {
    for (const { left, right, top, bottom, count } of columns(area, cutoff).slice(1, -1)) {
      const w = right - left + 1,
        h = bottom - top + 1;
      if (w < 7 * k || w > 15 * k || h < 13 * k || h > 24 * k || count > w * h * 0.37) continue;
      // In a slash every lit pixel must belong to the same rising stroke.
      let diagonal = true;
      for (let y = 0; y < h && diagonal; y++)
        for (let x = 0; x < w; x++) {
          if (
            area.data[(top + y) * area.width + left + x] >= cutoff &&
            Math.abs((x + 0.5) / w + (y + 0.5) / h - 1) >= 0.29
          ) {
            diagonal = false;
            break;
          }
        }
      if (diagonal) return [left, right];
    }
  }
}
function readEnergy(area, k, ocr) {
  const divider = slash(area, k);
  if (!divider) return null;
  function part(left, right) {
    const data = [];
    for (let y = 0; y < area.height; y++)
      data.push(...area.data.slice(y * area.width + left, y * area.width + right));
    return ocr({ width: right - left, height: area.height, data });
  }
  const current = part(0, divider[0]),
    max = part(divider[1] + 1, area.width);
  if (!/^\d{1,5}$/.test(current) || !/^\d{1,4}$/.test(max) || !Number(max)) return null;
  return { current: Number(current), max: Number(max) };
}
function channel(box, color) {
  return { ...box, data: box.data.map((p) => color(p >> 16, (p >> 8) & 255, p & 255)) };
}
function readVitals(c, screen) {
  const bar = c.上侧,
    zoom = bar.银两.zoom,
    k = zoom * 1.2;
  const ocr = (box) => recognize(box, c.ImageSet.Money, zoom);
  // The original crop cuts off a fourth digit when stamina exceeds its cap.
  const stamina = crop(screen, {
    x: bar.加号.x - Math.round(223 * k),
    y: Math.round(9 * k),
    width: Math.round(224 * k),
    height: Math.round(42 * k),
  });
  const energy = readEnergy(
    channel(stamina, (r, g, b) => (r < g * 0.76 && b < g * 0.52 ? g : 0)),
    k,
    ocr,
  );
  const silver = ocr(crop(screen, bar.银两));
  const ingots = ocr(channel(crop(screen, bar.元宝), (r, g, b) => (r > 110 && b < 135 ? g : 0)));
  const values = {};
  if (energy) values.energy = energy;
  if (/^(?:\d+两(?:\d{1,3}文)?|\d{1,3}文)$/.test(silver)) values.silver = silver;
  if (/^\d+两$/.test(ingots)) values.ingots = Number(ingots.slice(0, -1));
  return Object.keys(values).length ? values : null;
}
function createReader() {
  const c = setup({ getStorage() {}, setStorage() {} });
  let last;
  return (screen, profile) => {
    const { width, height } = screen;
    if (width < 1280 || height < 720 || height >= width) return null;
    const key = [width, height, profile.small, profile.dpi].join("/");
    if (key !== last) {
      c.phone.setScreen({
        width,
        height,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        densityDpi: profile.dpi || 240,
        isSmallViewMode: !!profile.small,
      });
      last = key;
    }
    return readVitals(c, screen);
  };
}
module.exports = { recognize, readEnergy, readVitals, createReader };
