const { setTimeout: delay } = require("node:timers/promises");
const { setup } = require("./plans.cjs");
const { crop, offset, changedPixels, mask, shape, matches } = require("./ink.cjs");

function fraction(pixels, matches) {
  let count = 0;
  for (const rgb of pixels) if (matches(rgb >> 16, (rgb >> 8) & 255, rgb & 255)) count++;
  return count / pixels.length;
}
const dark = (r, g, b) => r < 85 && g < 85 && b < 85;
const white = (r, g, b) => r > 175 && g > 175 && b > 175;
const gold = (r, g, b) => r > 170 && g > 130 && b < 115;
const red = (r, g, b) => r > 150 && g < 105 && b < 85;

// Normalized startup titles and close marks. A generic red X also occurs
// on unrelated popups, so require both shapes at their expected sizes.
const logTitle =
  "355311434115550126215565153762152511353347750545621535106753366405437316361013225666033281151413551244450425251655110377";
const logClose = "0000005600000088782005976981398128978920028992000059920001446400";
const activityTitle = "334500004240114000002163256510015555126400003243240400005543233400002333";
const startupPanels = [
  {
    state: "offlineLog",
    close: [394, -330, 84, 94],
    title: [-103, -273, 207, 63],
    color: dark,
    code: logTitle,
    width: 173,
    height: 35,
  },
  {
    state: "activity",
    close: [523, -377, 100, 100],
    title: [-84, -344, 168, 71],
    color: white,
    code: activityTitle,
    width: 120,
    height: 39,
  },
];
function startupPanel(shot) {
  const scale = Math.min(shot.width / 1600, shot.height / 900);
  const center = { x: shot.width / 2, y: shot.height / 2, zoom: scale / 1.2 };
  const host = { getScreenAreaColors: (area) => crop(shot, area) };
  for (const panel of startupPanels) {
    const box = offset(center, ...panel.close);
    const x = shape(mask(host, box, red), 8, 8);
    if (!matches(x, logClose, 0.85) || Math.abs(x.w / scale - 57) > 6 || Math.abs(x.h / scale - 47) > 6)
      continue;
    const title = shape(mask(host, offset(center, ...panel.title), panel.color), panel.code.length / 6, 6);
    if (
      !matches(title, panel.code, 0.95) ||
      Math.abs(title.w / scale - panel.width) > 8 ||
      Math.abs(title.h / scale - panel.height) > 5
    )
      continue;
    return {
      state: panel.state,
      tap: [Math.round(box.x + x.x1 + x.w / 2), Math.round(box.y + x.y1 + x.h / 2)],
    };
  }
  return null;
}

// Only read pixels in this context. The launch controller owns all taps,
// so shute cannot accept agreements or confirm other dialogs.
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
    const panel = startupPanel(shot);
    if (panel) return panel;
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
    if (await v.popup.isNoticeDialogOpenedAsync(host)) return null;
    // shute 6 discards its package check before matching the Huawei close
    // icon. The TapTap title artwork alone can match that template.
    if (v.role.ext.appPackage === "com.lanjing.yanyu.huawei" && (await v.popup.isAdDialogOpenedAsync(host)))
      return null;
    if (fraction(crop(shot, login.勾选框).data, red) < 0.025) return { state: "unchecked" };
    return { state: "ready", server, tap: [start.centerX, start.centerY - Math.round(18 * start.zoom)] };
  };
}

async function enterGame(device, profile, progress, signal, show, options = {}) {
  const { read = entryReader(profile), wait = delay, now = Date.now } = options;
  const sent = new Set();
  let previous,
    inGame = false,
    confirmingMain = false;
  let end = now() + 45000;
  progress("正在识别开始游戏界面");
  while (now() < end) {
    signal.throwIfAborted();
    const dpi = await device.check();
    const shot = await device.frame();
    const page = await read(shot, dpi);
    signal.throwIfAborted();
    if (page?.state === "main") {
      // A brief view of the map may precede the next startup panel.
      if (sent.size && !confirmingMain) {
        confirmingMain = true;
        previous = null;
        await wait(1000, undefined, { signal });
        continue;
      }
      show(shot);
      return sent.size ? "已进入角色主界面" : "角色已在游戏中";
    }
    confirmingMain = false;
    if (!sent.size && !inGame && page?.state === "unchecked") {
      show(shot);
      throw Error("请在游戏中阅读并自行确认协议，再点「启动游戏」");
    }
    const isPanel = startupPanels.some((panel) => panel.state === page?.state);
    if (isPanel) inGame = true;
    if ((isPanel || (!inGame && page?.state === "ready")) && !sent.has(page.state)) {
      if (
        previous?.state === page.state &&
        previous.width === shot.width &&
        previous.height === shot.height &&
        previous.dpi === dpi &&
        previous.tap[0] === page.tap[0] &&
        previous.tap[1] === page.tap[1] &&
        (isPanel || !changedPixels(previous.server, page.server, 0.025))
      ) {
        if (now() >= end) break;
        previous = null;
        sent.add(page.state);
        await device.input(page.tap);
        if (isPanel) {
          progress(
            "已点击关闭" + (page.state === "offlineLog" ? "离线日志" : "活动页") + "，正在核对角色主界面",
          );
        } else progress("已点击开始游戏，等待角色进入");
        end = now() + (isPanel ? 15000 : 45000);
      } else previous = { ...page, width: shot.width, height: shot.height, dpi };
    } else previous = null;
    await wait(previous ? 350 : 1000, undefined, { signal });
  }
  if (inGame) throw Error("已进入游戏，未确认角色主界面，请检查离线日志、活动页或其他弹窗");
  throw Error(
    sent.has("ready")
      ? "已点一次开始游戏，未确认进入角色，请检查游戏提示"
      : "未识别到已选角色，请检查登录、公告或选区画面",
  );
}
module.exports = { entryReader, enterGame };
