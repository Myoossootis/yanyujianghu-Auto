const { setTimeout: delay } = require("node:timers/promises");
const { setup } = require("./plans.cjs");
const { crop, offset, changedPixels } = require("./ink.cjs");

function fraction(pixels, matches) {
  let count = 0;
  for (const rgb of pixels) if (matches(rgb >> 16, (rgb >> 8) & 255, rgb & 255)) count++;
  return count / pixels.length;
}
const dark = (r, g, b) => r < 85 && g < 85 && b < 85;
const white = (r, g, b) => r > 175 && g > 175 && b > 175;
const gold = (r, g, b) => r > 170 && g > 130 && b < 115;
const red = (r, g, b) => r > 150 && g < 105 && b < 85;

// Only read pixels in this context. The launch controller owns the single
// possible tap, so shute cannot accept agreements or confirm other dialogs.
function entryReader(profile) {
  let shot, layout;
  const host = {
    getStorage() {},
    setStorage() {},
    getScreenAreaColorsAsync: async (area) => crop(shot, area),
  };
  const c = setup(host, profile);
  const v = c.v6;
  return async (frame, dpi) => {
    shot = frame;
    const { width, height } = shot;
    if (width < 1280 || height < 720 || width <= height) return null;
    const size = [width, height, dpi].join("/");
    if (layout !== size) {
      c.phone.setScreen({
        width,
        height,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        densityDpi: profile.dpi || dpi || 240,
        isSmallViewMode: !!profile.small,
      });
      layout = size;
    }
    if (await v.popup.isInMainAsync(host)) return { state: "main" };
    const login = c.登录界面;
    const start = login.开始游戏;
    const read = (x, y, w, h) => crop(shot, offset(start, x, y, w, h)).data;
    // White district and switch labels flank the selected gold character
    // on a black strip. An empty district or a new character is not eligible.
    const server = read(-80, -84, 400, 38);
    if (
      fraction(server, dark) < 0.58 ||
      fraction(read(-80, -84, 85, 38), white) < 0.022 ||
      fraction(read(220, -84, 100, 38), white) < 0.022 ||
      fraction(read(14, -84, 208, 38), gold) < 0.018
    )
      return null;
    // The four brush characters sit slightly higher than the older hit box.
    for (let i = 0; i < 4; i++) {
      const ink = fraction(read(i * 61, -12, 61, 54), dark);
      if (ink < 0.04 || ink > 0.62) return null;
    }
    const icon = (name) => v.api.existedImageAsync(host, name, undefined, undefined, 76, 96, true);
    if (!(await icon("年龄限制")) && !(await icon("登录上传"))) return null;
    if ((await v.popup.isNoticeDialogOpenedAsync(host)) || (await v.popup.isAdDialogOpenedAsync(host)))
      return null;
    if (fraction(crop(shot, login.勾选框).data, red) < 0.025) return { state: "unchecked" };
    return { state: "ready", server, tap: [start.centerX, start.centerY - Math.round(18 * start.zoom)] };
  };
}

async function enterGame(device, profile, progress, signal, show, options = {}) {
  const { read = entryReader(profile), wait = delay, now = Date.now } = options;
  let previous,
    sent = false;
  let end = now() + 45000;
  progress("正在识别开始游戏界面");
  while (now() < end) {
    signal.throwIfAborted();
    const dpi = await device.check();
    const shot = await device.frame();
    const page = await read(shot, dpi);
    signal.throwIfAborted();
    if (page?.state === "main") {
      show(shot);
      return sent ? "已进入角色主界面" : "角色已在游戏中";
    }
    if (!sent && page?.state === "unchecked") {
      show(shot);
      throw Error("请在游戏中阅读并自行确认协议，再点「启动游戏」");
    }
    if (!sent && page?.state === "ready") {
      if (
        previous &&
        previous.width === shot.width &&
        previous.height === shot.height &&
        previous.dpi === dpi &&
        !changedPixels(previous.server, page.server, 0.025)
      ) {
        if (now() >= end) break;
        sent = true;
        await device.input(page.tap);
        progress("已点击开始游戏，等待角色进入");
        end = now() + 45000;
      } else previous = { width: shot.width, height: shot.height, dpi, server: page.server };
    } else previous = null;
    await wait(previous && !sent ? 350 : 1000, undefined, { signal });
  }
  throw Error(
    sent
      ? "已点一次开始游戏，未确认进入角色，请检查游戏提示"
      : "未识别到已选角色，请检查登录、公告或选区画面",
  );
}
module.exports = { entryReader, enterGame };
