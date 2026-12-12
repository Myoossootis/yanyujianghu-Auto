function crop(frame, box) {
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map(Math.trunc);
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width < 1 ||
    height < 1 ||
    x < 0 ||
    y < 0 ||
    x + width > frame.width ||
    y + height > frame.height
  )
    throw Error("识别区域超出画面：" + (box.name || [x, y, width, height].join(",")));
  const src = new Uint32Array(frame.data.buffer, frame.data.byteOffset, frame.width * frame.height);
  const data = new Array(width * height);
  for (let row = 0; row < height; row++) {
    const start = (row + y) * frame.width + x;
    for (let col = 0; col < width; col++) data[row * width + col] = src[start + col] & 0xffffff;
  }
  return { x, y, width, height, data };
}
function changedPixels(before, after, fraction) {
  if (before.length !== after.length) return true;
  let changed = 0;
  for (let i = 0; i < after.length; i++) {
    for (let shift = 0; shift <= 16; shift += 8) {
      if (Math.abs(((after[i] >> shift) & 255) - ((before[i] >> shift) & 255)) > 24) {
        if (++changed > after.length * fraction) return true;
        break;
      }
    }
  }
  return false;
}
// Normalized ink density in regions anchored to the shute layout.
function lines(bits, width, height, n, m) {
  let x1 = width,
    y1 = height,
    x2 = -1,
    y2 = -1,
    count = 0;
  for (let i = 0; i < bits.length; i++)
    if (bits[i]) {
      let x = i % width,
        y = Math.floor(i / width);
      x1 = Math.min(x1, x);
      x2 = Math.max(x2, x);
      y1 = Math.min(y1, y);
      y2 = Math.max(y2, y);
      count++;
    }
  if (!count) return null;
  const w = x2 - x1 + 1,
    h = y2 - y1 + 1;
  const out = new Array(n * m).fill(0),
    tot = new Array(n * m).fill(0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = Math.floor((y * m) / h) * n + Math.floor((x * n) / w);
      tot[k]++;
      out[k] += bits[(y1 + y) * width + x + x1];
    }
  return { w, h, x1, y1, count, code: out.map((v, i) => Math.round((v * 9) / (tot[i] || 1))).join("") };
}
function delta(a, b) {
  if (!a || a.length !== b?.length) return 9;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

function mask(h, box, color) {
  const { width, height, data } = h.getScreenAreaColors(box);
  return { width, height, bits: data.map((k) => +color(k >> 16, (k >> 8) & 255, k & 255)) };
}
function shape({ bits, width, height }, n, m) {
  return lines(bits, width, height, n, m);
}
function matches(a, pattern, tolerance = 1.05) {
  return delta(a?.code, pattern) < tolerance;
}
function offset(box, x, y, width, height) {
  const k = box.zoom * 1.2;
  return {
    x: box.x + Math.round(x * k),
    y: box.y + Math.round(y * k),
    width: Math.round(width * k),
    height: Math.round(height * k),
  };
}
module.exports = { crop, changedPixels, mask, shape, matches, offset };
