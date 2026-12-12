const { mask, offset, shape, matches } = require("./ink.cjs");
const { frame } = require("./recognition.cjs");

// Only the two name glyphs are compared. Neither the amount nor the
// number of rewards is fixed. Recognise the whole grid before every tap.
const names = {
  攻击: "00040011002000584733105685630516561000500005253202537555173280002050316522920030505000262630366660",
  速度: "31255200223822002652007370805084260063838360499400505660515555005486806432100150665022366923265366",
  气血: "17333200013000543333001553304366620065675326666200605623000023006056230000240061562300000753987988",
  防御: "88022001622033656866251581448507000057622345085605626333750526016262267242240064635240502200453220",
  命中: "00571000002200385595201156223333322063563927656700502409226505004678662445240000230000030000002300",
  韧性: "35245500501030450056026253507835560267647267743602642150238226016124620565070060015002030300506666",
};
const teal = (r, g, b) => r > 104 && g > 149 && b > 149 && g > r * 1.18;
function bonusGrid(c, h) {
  const { width, height } = h.getDeviceInfo();
  const origin = { x: Math.round(width / 2), y: Math.round(height / 2), zoom: c.右侧.城市.zoom };
  const k = origin.zoom * 1.2;
  const found = new Map();
  for (const y of [-76, 235])
    for (const x of [-260, -40, 180]) {
      const box = offset(origin, x, y, 135, 27);
      const amount = shape(mask(h, box, teal), 20, 6);
      if (!amount || amount.w < 80 * k || amount.h < 15 * k) return null;
      const prefix = shape(mask(h, { ...box, x: box.x + amount.x1, width: Math.round(51 * k) }, teal), 14, 7);
      const possible = Object.keys(names).filter((name) => matches(prefix, names[name], 1.12));
      if (possible.length !== 1 || found.has(possible[0])) return null;
      found.set(possible[0], offset(origin, x + 67, y - 125, 1, 1));
    }
  const attack = found.get("攻击");
  const left = { x: c.phone.screen.left || 0, y: c.phone.screen.top || 0, zoom: origin.zoom };
  // The covered HUD still visibly updates after each choice. Comparing
  // the digit mask also works when a new selection screen looks identical.
  const meter = mask(
    h,
    offset(left, 118, 289, 75, 33),
    (r, g, b) => Math.min(r, g, b) >= 26 && Math.max(r, g, b) < 115,
  );
  const digits = shape(meter, 14, 6);
  return { attack, meter: digits && digits.w >= 22 * k && digits.h >= 13 * k ? meter.bits : null };
}
function changed(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let n = 0;
  for (let i = 0; i < a.length; i++) n += a[i] !== b[i];
  return n > a.length * 0.013;
}
async function chooseAttack(c, h, io, read = () => frame(h, () => bonusGrid(c, h))) {
  let selected = 0;
  let current = await read();
  while (current?.attack) {
    if (!current.meter) throw Error("九幽 · 看不清攻击加成，已停止选择");
    let before;
    for (let i = 0; i < 6; i++) {
      h.sleep(290);
      const next = await read();
      if (!next?.meter || next.attack.x !== current.attack.x || next.attack.y !== current.attack.y) break;
      if (!changed(current.meter, next.meter)) {
        before = next;
        break;
      }
      current = next;
    }
    if (!before) throw Error("九幽 · 加成选项发生变化，已停止选择");
    c.v6.zdjl.click(h, { x: before.attack.x, y: before.attack.y });
    let absent = 0,
      updated,
      confirmed = false;
    for (let i = 0; i < 12; i++) {
      h.sleep(i ? 320 : 700);
      current = await read();
      if (!current) {
        updated = null;
        if (++absent >= 3) break;
        continue;
      }
      absent = 0;
      if (changed(before.meter, current.meter)) {
        if (updated && !changed(updated, current.meter)) {
          confirmed = true;
          break;
        }
        updated = current.meter;
      } else updated = null;
    }
    if (current && !confirmed) throw Error("九幽 · 攻击加成未变化，未重复点击");
    if (!current && absent < 3) throw Error("九幽 · 加成选择尚未稳定");
    selected++;
    io.log("九幽 · 已选择攻击 " + selected + " 次");
  }
  return selected;
}
module.exports = { bonusGrid, changed, chooseAttack };
