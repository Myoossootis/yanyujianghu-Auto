const { shape, mask, offset, matches } = require("./ink.cjs");
const { frame } = require("./recognition.cjs");
const { trialOnFrame } = require("./jiuyou-trial.cjs");
const { confirmPoint } = require("./jiuyou.cjs");

// The exit dialog is centered on the play field, not the entire display.
// Its rewards change. Only the fixed copy and both choices are compared.
const leaveTitle =
  "454411322021441141401331002110000300016434430254312235314333141000322000431021334543003110113031443334220311101042200322";
const retain =
  "433211432311421010221200233433322344743264535454326443543400435343123244747554734342544223323300333434553355742253646543646433533400343644203545643244643345224233435510344445553545010000000111000000000020000000000010";
const keepPlaying =
  "332301255122320030436514061441565320635254571445522243004262755806323156553453441434123752234403137255552516324335437526";
const leaveNow =
  "336302221024542044425556010320367740455166883634401776115563758833356027872254645788337652467740515016363253154465415040";
function exitPrompt(c, h) {
  const o = { x: c.地形.centerX, y: Math.round(h.getDeviceInfo().height / 2), zoom: c.右侧.城市.zoom };
  const read = (a, f, n = 20) => shape(mask(h, a, f), n, 6);
  if (
    !matches(
      read(offset(o, -97, -175, 177, 57), (r, g, b) => r > 215 && g > 210 && b > 200),
      leaveTitle,
    )
  )
    return null;
  if (
    !matches(
      read(offset(o, -295, -115, 580, 42), (r, g, b) => r > 94 && r > g * 1.18 && g < 138 && b < 115, 36),
      retain,
    )
  )
    return null;
  if (
    !matches(
      read(offset(o, -256, 106, 160, 47), (r, g, b) => r < 125 && g < 82 && b < 68),
      keepPlaying,
    )
  )
    return null;
  const right = offset(o, 78, 109, 154, 40);
  if (
    !matches(
      read(right, (r, g, b) => r > 84 && r > g * 1.56 && g < 103 && b < 87),
      leaveNow,
    )
  )
    return null;
  return { x: Math.round(right.x + right.width / 2), y: Math.round(right.y + right.height / 2) };
}
async function confirmExit(c, h) {
  const first = await frame(h, () => exitPrompt(c, h));
  if (!first) throw Error("九幽 · 未确认离开活动和保留收益提示");
  h.sleep(260);
  const second = await frame(h, () => exitPrompt(c, h));
  if (!second || second.x !== first.x || second.y !== first.y) throw Error("九幽 · 退出提示发生变化，已停止");
  c.v6.zdjl.click(h, second);
}

// Normalized contrast of the two jambs, lintel, dark opening and threshold.
// The camera stops following the hero at the edge of the map. Scan the
// terrain for the actual doorway instead of extrapolating one more tile.
const arch =
  "245442233322475367533343576334476432566346543742487631344751465530002852287540002853176430002864256530112864443345663653445454774842444444333521";
function stoneDoor(screen, terrain, k) {
  const { width, height, data } = screen;
  const w = Math.round(48 * k),
    h = Math.round(72 * k);
  const left = Math.max(0, Math.ceil(terrain.left + 300 * k));
  const right = Math.min(width, Math.floor(terrain.right));
  const top = Math.max(0, Math.ceil(terrain.top)),
    bottom = Math.min(height, Math.floor(terrain.bottom));
  if (!(w >= 24 && h >= 36 && right - left >= w && bottom - top >= h)) return null;
  // Integral image for the green channel. Sample only the play field.
  const stride = right - left + 1;
  const sum = new Uint32Array(stride * (bottom - top + 1));
  for (let y = top; y < bottom; y++) {
    let row = 0,
      i = (y - top + 1) * stride + 1;
    for (let x = left; x < right; x++, i++) {
      row += data[(y * width + x) * 4 + 1];
      sum[i] = sum[i - stride] + row;
    }
  }
  const xs = Array.from({ length: 13 }, (_, i) => Math.round((i * w) / 12));
  const ys = Array.from({ length: 13 }, (_, i) => Math.round((i * h) / 12));
  const mean = (p, x, y, r, b) => {
    const i = p + ys[y] * stride,
      j = p + ys[b] * stride;
    return (
      (sum[j + xs[r]] - sum[j + xs[x]] - sum[i + xs[r]] + sum[i + xs[x]]) /
      ((xs[r] - xs[x]) * (ys[b] - ys[y]))
    );
  };
  const cells = new Float64Array(144),
    step = Math.max(1, Math.round(2 * k));
  let best,
    ambiguous = false;
  for (let x = right - w; x >= left; x -= step)
    for (let y = top; y <= bottom - h; y += step) {
      const p = (y - top) * stride + x - left;
      const hole = mean(p, 5, 5, 8, 8);
      if (
        hole > 32 ||
        mean(p, 1, 5, 3, 8) < hole * 1.9 + 5 ||
        mean(p, 9, 5, 10, 8) < hole * 1.9 + 5 ||
        mean(p, 5, 2, 8, 4) < hole * 1.5 + 4 ||
        mean(p, 5, 9, 8, 10) < hole * 1.5 + 4
      )
        continue;
      let total = 0,
        squares = 0;
      for (let i = 0; i < 144; i++) {
        const a = i % 12,
          b = Math.floor(i / 12),
          v = mean(p, a, b, a + 1, b + 1);
        total += v;
        squares += v * v;
        cells[i] = v;
      }
      const avg = total / 144,
        sd = Math.sqrt(squares / 144 - avg * avg);
      if (!(sd >= 4)) continue;
      let error = 0;
      for (let i = 0; i < 144; i++)
        error += Math.abs(Math.min(9, Math.max(0, 4 + (2 * (cells[i] - avg)) / sd)) - Number(arch[i]));
      if (error / 144 > 0.93) continue;
      if (best && (Math.abs(x - best.x) > w / 2 || Math.abs(y - best.y) > h / 2)) ambiguous = true;
      if (!best || error < best.error) best = { x, y, error };
    }
  if (!best || ambiguous) return null;
  return { x: best.x + Math.round(w / 2), y: best.y + Math.round(h * 0.62) };
}

// Observed junctions on the right-hand corridor. A staircase is a waypoint,
// never proof of an exit. Each walk must reach the next observed coordinate.
const turns = [
  [8, 16],
  [11, 15],
  [16, 14],
  [17, 9],
  [16, 4],
  [18, 1],
];
function nextMove(c, h, view) {
  const { x, y } = view;
  const i = turns.findIndex(([a, b]) => a === x && b === y);
  const grid = c.phone.grid,
    field = c.地形;
  const k = grid.width / 90;
  if (i < 0 || i === turns.length - 1) {
    const door = stoneDoor(h.getFrame(), field, k);
    if (!door) return null;
    return { door: true, point: door };
  }
  const [a, b] = turns[i + 1],
    dx = a - x,
    dy = b - y;
  const point = {
    x: Math.round(field.centerX + grid.width * (dx - dy)),
    y: Math.round(field.centerY + grid.height * (dx + dy)),
  };
  if (
    point.x < field.left + 300 * k ||
    point.x > field.right - 46 * k ||
    point.y < field.top + 46 * k ||
    point.y > field.bottom - 46 * k
  )
    return null;
  const patch = h.getScreenAreaColors(offset({ ...point, zoom: k / 1.2 }, -43, -45, 86, 86));
  let red = 0,
    visible = 0;
  for (const pixel of patch.data) {
    const r = pixel >> 16,
      g = (pixel >> 8) & 255,
      b = pixel & 255;
    if (r > 110 && r > g * 2 && r > b * 2) red++;
    if (g >= 4) visible++;
  }
  if (red > 24 * k * k || visible < patch.data.length * 0.1) return null;
  return { point, x: a, y: b };
}
async function exitStep(c, h) {
  return frame(h, async () => {
    if (exitPrompt(c, h)) return { prompt: true };
    const view = await trialOnFrame(c, h);
    if (!view || view.quick || view.floor === 1) return null;
    return { view, move: nextMove(c, h, view) };
  });
}
async function seekExit(c, h, io, read = () => exitStep(c, h)) {
  let expected;
  for (let n = 0; n <= turns.length; n++) {
    let previous, current;
    for (let i = 0; i < 18; i++) {
      if (i) h.sleep(280);
      const next = await read();
      if (next?.prompt) return;
      const v = next?.view;
      if (!v || expected?.door || (expected && (v.x !== expected.x || v.y !== expected.y))) {
        previous = null;
        continue;
      }
      if (previous && previous.view.x === v.x && previous.view.y === v.y && previous.view.floor === v.floor) {
        if (!next.move && !previous.move)
          throw Error("九幽 · 未看清右侧通道或石门，请走到石门附近后从断点继续");
        if (
          next.move &&
          previous.move &&
          Math.abs(next.move.point.x - previous.move.point.x) <= 4 &&
          Math.abs(next.move.point.y - previous.move.point.y) <= 4
        ) {
          current = next;
          break;
        }
      }
      previous = next;
    }
    if (!current)
      throw Error("九幽 · 未确认" + (expected?.door ? "离开活动提示" : "通道坐标") + "，已停止寻路");
    expected = current.move;
    io.log(
      expected.door
        ? "九幽 · 已识别石门，核对结算提示"
        : "九幽 · 沿右侧通道前往 (" + expected.x + ", " + expected.y + ")",
    );
    c.v6.zdjl.click(h, expected.point);
    h.sleep(expected.door ? 850 : 1650);
  }
  throw Error("九幽 · 未找到出口，已停止寻路");
}
async function settle(c, h, io) {
  await confirmExit(c, h);
  h.sleep(2300);
  await confirmPoint(c, h, io, "鬼市", 20, 3, "已离开试炼");
}
module.exports = { exitPrompt, confirmExit, stoneDoor, nextMove, seekExit, settle };
