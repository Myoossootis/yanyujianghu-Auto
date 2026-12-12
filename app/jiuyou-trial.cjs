const { matches, mask, offset, shape } = require("./ink.cjs");
const { frame } = require("./recognition.cjs");

// 地图 and the left trial panel are independent anchors. The shute map
// dictionary does not include 九幽, but its coordinate reader works here.
const city = "006000000032020468360005323329006060006756649033060004373469171060006559459630044304336336";
const heading =
  "030000121031022032424640033440012721353203400647505103013460044003535032630044642140066870313400703050450556603452432232";
const wideHeading =
  "040000221030032023324730033430023711453203300757405103014560033003545032540054642230066770313401602050350656613342442222";
const quick =
  "304003375104052022206378075861084520232062450447721526204320437718475056253376873155034740333710032024122431623541500210";
const titleInk = (r, g, b) => r > 188 && g > 180 && b > 160;
const optionInk = (r, g, b) => r > 195 && g > 176 && b > 122;
function panel(c, h) {
  const map = c.右侧.城市;
  const origin = { x: c.phone.screen.left || 0, y: c.phone.screen.top || 0, zoom: map.zoom };
  const name = shape(
    mask(h, map, (r, g, b) => r > 171 && g > 145 && b > 98),
    15,
    6,
  );
  if (!matches(name, city, 1.08)) return null;
  const text = offset(origin, 50, 87, 284, 42);
  const line = shape(mask(h, text, titleInk), 24, 6);
  if (!line) return null;
  const k = map.zoom * 1.2;
  const first = text.x + line.x1;
  const prefix = shape(mask(h, { ...text, x: first, width: Math.round(130 * k) }, titleInk), 20, 6);
  if (![heading, wideHeading].some((pattern) => matches(prefix, pattern, 1.1))) return null;
  // The heading expands equally to the left and right as the floor grows.
  // Use shute's number reader between 第 and 关, without assuming a fixed floor.
  let floor;
  const w = line.w - Math.round(194 * k);
  if (w >= 9 * k) {
    const area = h.getScreenAreaColors({ ...text, x: first + Math.round(164 * k), width: w });
    for (const scale of [1, 1.1, 0.95]) {
      const n = c.v6.api._getNumber(area, k * scale, "Money");
      if (/^[1-9]\d{0,2}$/.test(n)) {
        floor = Number(n);
        break;
      }
    }
  }
  const btn = offset(origin, 86, 522, 217, 55);
  return { floor, quick: matches(shape(mask(h, btn, optionInk), 20, 6), quick, 1.08) ? btn : null };
}
async function trialOnFrame(c, h) {
  const view = panel(c, h);
  if (!view || (await c.v6.popup.isDialogOpenedAsync(h))) return null;
  const xy = await c.v6.api.getXYAsync(h);
  return xy.isSuccess ? { ...view, x: xy.x, y: xy.y } : null;
}
async function trialView(c, h) {
  return frame(h, () => trialOnFrame(c, h));
}
async function quickBattle(c, h) {
  const view = await trialView(c, h);
  if (!view?.quick || !(view.floor === 1 || (!view.floor && view.x === 2 && view.y === 10)))
    throw Error("九幽 · 未确认入口和快捷战斗按钮");
  const b = view.quick;
  c.v6.zdjl.click(h, { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
}
const quickTitle =
  "202001245202021000203153033451042310113042330134530225202030416614255124243144643043012540213620003033212331422531400030";
const cancelLabel = "556344005044244663260000355342633501508227456074001094487683861051855810431320343006";
const startLabel = "244442006004000323400274143225455201778778464464025535530802400076522545024003745775";
function quickDialog(c, h) {
  const { width, height } = h.getDeviceInfo();
  const center = { x: Math.round(width / 2), y: Math.round(height / 2), zoom: c.右侧.城市.zoom };
  const white = (r, g, b) => r > 205 && g > 195 && b > 185;
  const dark = (r, g, b) => r < 123 && g < 88 && b < 77;
  const title = offset(center, -99, -197, 174, 56);
  const cancel = offset(center, -228, 131, 105, 44);
  const start = offset(center, 98, 131, 108, 44);
  if (
    !matches(shape(mask(h, title, white), 20, 6), quickTitle, 1.05) ||
    !matches(shape(mask(h, cancel, dark), 14, 6), cancelLabel, 1.05) ||
    !matches(shape(mask(h, start, dark), 14, 6), startLabel, 1.05)
  )
    return null;
  return start;
}
async function startQuick(c, h) {
  const button = await frame(h, () => quickDialog(c, h));
  if (!button) throw Error("九幽 · 未确认快捷战斗和左右选项");
  c.v6.zdjl.click(h, {
    x: Math.round(button.x + button.width / 2),
    y: Math.round(button.y + button.height / 2),
  });
}
const resultTitle =
  "203002255102142011203165053551062410122042320214520325102120426505254135143235532032020540211700012023231433423542400120";
const closeLabel = "053450003244461566520042262722552200537847427744005176070267300087360767117812402505";
function quickResult(c, h) {
  const { width, height } = h.getDeviceInfo();
  const center = { x: Math.round(width / 2), y: Math.round(height / 2), zoom: c.右侧.城市.zoom };
  const title = offset(center, -97, -212, 194, 50),
    close = offset(center, -78, 148, 124, 47);
  if (
    !matches(
      shape(
        mask(h, title, (r, g, b) => r > 205 && g > 195 && b > 185),
        20,
        6,
      ),
      resultTitle,
      1.05,
    )
  )
    return null;
  return matches(
    shape(
      mask(h, close, (r, g, b) => r < 123 && g < 88 && b < 77),
      14,
      6,
    ),
    closeLabel,
    1.05,
  )
    ? close
    : null;
}
async function closeQuick(c, h) {
  const button = await frame(h, () => quickResult(c, h));
  if (!button) throw Error("九幽 · 尚未识别到快捷战斗结算的关闭按钮");
  c.v6.zdjl.click(h, {
    x: Math.round(button.x + button.width / 2),
    y: Math.round(button.y + button.height / 2),
  });
}
module.exports = { trialOnFrame, trialView, quickBattle, quickDialog, startQuick, quickResult, closeQuick };
