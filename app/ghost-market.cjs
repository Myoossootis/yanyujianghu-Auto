const { confirmPoint, ferryButton } = require("./jiuyou.cjs");
const { mask, matches, offset, shape } = require("./ink.cjs");
const { frame } = require("./recognition.cjs");

function verify(c, h, io, map, x, y, label) {
  return confirmPoint(c, h, io, map, x, y, label, undefined, "鬼市返程");
}

// The two shores are disconnected. Never send the far destination to
// _toPlanningPathAsync: its fallback can project it outside the viewport.
async function walk(c, h, io, x, y) {
  const v = c.v6,
    field = c.地形;
  const map = v.maps.getMapData("鬼市");
  if (v.map !== "鬼市" || !map.arr[v.x]?.[v.y]) throw Error("鬼市返程 · 起点不在已知道路上");
  if (v.x === x && v.y === y) return;
  // A previous trip or jump can leave cached neighbours on the shared map.
  // Use fresh neighbours and only plain walkable tiles on this shore.
  const path = v.AStar.search(v.x, v.y, x, y, { ...map, surrounds: {} }, v.maps.walkJumpPathThreshold + 1);
  if (!path?.length || path.at(-1).x !== x || path.at(-1).y !== y)
    throw Error("鬼市返程 · 未找到步行路线，已停止");
  const k = c.phone.grid.width / 90;
  for (let i = 0; i < path.length - 1; ) {
    let next, point;
    for (let j = Math.min(i + 3, path.length - 1); j > i; j--) {
      const p = path[j];
      const pixel = v.screen.getPositionOfScreen("鬼市", v.x, v.y, p.x, p.y);
      if (
        pixel.x > field.left + 320 * k &&
        pixel.x < field.right - 46 * k &&
        pixel.y > field.top + 46 * k &&
        pixel.y < field.bottom - 46 * k
      ) {
        next = j;
        point = pixel;
        break;
      }
    }
    if (!point) throw Error("鬼市返程 · 下一段超出可见地形，未点击");
    v.zdjl.click(h, point);
    h.sleep(400 + 240 * (next - i));
    const p = path[next];
    await verify(c, h, io, "鬼市", p.x, p.y, "步行");
    i = next;
  }
}

// The other two options here are 搜索 and 施展轻功. Verify the well title
// and 攀爬 instead of assuming that any first option takes us to Luoyang.
async function climbButton(c, h) {
  return frame(h, async () => {
    const d = c.对话框,
      v = c.v6;
    if (!(await v.popup.isDialogOpenedAsync(h))) return null;
    const pos = await v.api.getMapXYAsync(h, 160);
    if (!pos.isSuccess || pos.map !== "鬼市" || pos.x !== 2 || pos.y !== 6) return null;
    const title = shape(
      mask(h, offset(d, 38, 19, 102, 41), (r, g, b) => r < 174 && g < 118 && b < 105),
      16,
      6,
    );
    const first = shape(
      mask(h, d.按钮1, (r, g, b) => r > 195 && g > 176 && b > 122),
      16,
      6,
    );
    return matches(
      title,
      "025765003345533445143460504553166725458270342474640422365224325564465634451251554451750355556655",
    ) &&
      matches(
        first,
        "172637300544355128354851052354403657572005325430137465100535555235373551243151000237221031301454",
      )
      ? d.按钮1
      : null;
  });
}

async function choose(h, read, label) {
  let seen = false;
  for (let i = 0; i < 8; i++) {
    if (i) h.sleep(260);
    const button = await read();
    if (seen && button) return button;
    seen = !!button;
  }
  throw Error("鬼市返程 · 未确认「" + label + "」，未点击其他选项");
}

async function climb(c, h, io) {
  const v = c.v6;
  const button = await choose(h, () => climbButton(c, h), "攀爬");
  v.zdjl.click(h, button);
  v.zdjl.sleepLoadMap(h);
  await verify(c, h, io, "洛阳", 27, 31, "已出井");
}

async function leaveMarket(c, h, io) {
  const v = c.v6;
  await verify(c, h, io, "鬼市", v.x, v.y, "起点");
  if (v.x > 4) {
    await walk(c, h, io, 5, 17);
    if (!(await v.popup.openNpcDialogAsync(h))) throw Error("鬼市返程 · 未找到摆渡人");
    const button = await choose(h, () => ferryButton(c, h, true), "摆渡");
    v.zdjl.click(h, button);
    v.zdjl.sleepLoadMap(h);
    await verify(c, h, io, "鬼市", 3, 7, "已上岸");
  }
  await walk(c, h, io, 2, 6);
  if (!(await v.popup.openBuildingDialogAsync(h))) throw Error("鬼市返程 · 未打开井底出口");
  await climb(c, h, io);
}
module.exports = { leaveMarket };
