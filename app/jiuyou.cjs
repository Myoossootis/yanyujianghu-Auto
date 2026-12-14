const { matches, mask, offset, shape } = require("./ink.cjs");
const { frame } = require("./recognition.cjs");

// Ink density of 神秘老者 in the second sidebar row, anchored on shute's
// NPC icon. Never open this dialog during the approach phase.
const elderName =
  "211402604202532046234676405242026800057114874273432696515855666543956238651276552245245471123201265421230054240165401554";
function elderVisible(h, icon) {
  const k = icon.zoom * 1.2;
  const text = mask(h, offset(icon, 36, 3, 117, 35), (r, g, b) => r < 140 && g < 107 && b < 92);
  const sig = shape(text, 20, 6);
  return (
    !!sig &&
    sig.w >= 98 * k &&
    sig.w <= 115 * k &&
    sig.h >= 19 * k &&
    sig.h <= 30 * k &&
    sig.count > 600 * k * k &&
    matches(sig, elderName, 1.1)
  );
}

// The current TapTap font scores about 62 on shute's 摆渡 template.
// Keep the original threshold and corroborate the newer button and title.
function ferryText(d, h) {
  const who = shape(
    mask(h, d.名字, (r, g, b) => r < 174 && g < 118 && b < 105),
    16,
    6,
  );
  const text = shape(
    mask(h, d.按钮1, (r, g, b) => r > 195 && g > 176 && b > 122),
    16,
    6,
  );
  return (
    matches(
      who,
      "365553456520440062115551215053007321565112404300522138621412335065235626156354255655536555552055",
      1.05,
    ) &&
    matches(
      text,
      "132455401314473477355760113672720425854023358472672574511033523204143720135244614225553011526557",
      1.05,
    )
  );
}
async function ferryButton(c, h, returning = false) {
  return frame(h, async () => {
    const v = c.v6,
      d = c.对话框;
    if (!(await v.popup.isDialogOpenedAsync(h))) return null;
    const pos = await v.api.getMapXYAsync(h, 160);
    const [x, y] = returning ? [5, 17] : [3, 7];
    if (!pos.isSuccess || pos.map !== "鬼市" || pos.x !== x || pos.y !== y) return null;
    const original = await v.api.findImageAsync(h, "摆渡", c.ImageSet.DialogButton, d.按钮1, 60);
    return original || (ferryText(d, h) ? d.按钮1 : null);
  });
}

// A shute cursor can be a prediction. Confirm position and UI together on
// fresh frames, especially after changing maps or waiting for the boat.
async function confirmPoint(c, h, io, map, x, y, label, verify, context = "九幽") {
  const v = c.v6;
  let seen = 0,
    last;
  for (let i = 0; i < 14; i++) {
    if (i) h.sleep(300);
    h.freeze(true);
    try {
      const screen = h.getFrame(true);
      if ((await v.popup.isInMainAsync(h)) && !(await v.popup.isDialogOpenedAsync(h))) {
        const pos = await v.api.getMapXYAsync(h, 140);
        if (pos.isSuccess) last = pos;
        if (pos.isSuccess && pos.map === map && pos.x === x && pos.y === y && (!verify || (await verify()))) {
          if (++seen < 2) continue;
          v.cursor = { map, x, y };
          io.emit({
            type: "location",
            info: {
              width: screen.width,
              height: screen.height,
              main: true,
              ok: true,
              map,
              x,
              y,
              score: pos.mapNameScore,
            },
          });
          io.log(context + " · " + label + " · " + map + " (" + x + ", " + y + ")");
          return;
        }
      }
      seen = 0;
    } finally {
      h.freeze(false);
    }
  }
  const actual = last ? "，最后识别到" + last.map + " (" + last.x + ", " + last.y + ")" : "";
  throw Error(context + " · 未确认" + label + " " + map + " (" + x + ", " + y + ")" + actual);
}

async function jiuyou(c, h, io, start) {
  const v = c.v6;
  const check = (...args) => confirmPoint(c, h, io, ...args);
  async function cross() {
    for (let i = 0; i < 6; i++) {
      if (i) h.sleep(260);
      const button = await ferryButton(c, h);
      if (!button) continue;
      await v.api.clickButtonAndCheckAsync(h, button, "摆渡");
      // On resume there is no surrounding throughAsync to wait out the
      // boat animation. The HUD can say (5,17) before walking is available.
      if (start.map === "鬼市") v.zdjl.sleepLoadMap(h);
      await check("鬼市", 5, 17, "已上岸");
      return;
    }
    throw Error("九幽 · 未识别到「摆渡」，已停在渡口");
  }
  async function ferry() {
    if (start.dialog) return cross();
    if (v.x === 2 && v.y === 6) await check("鬼市", 2, 6, "井底");
    if (v.x !== 3 || v.y !== 7) await v.go.toAsync(h, 3, 7);
    await check("鬼市", 3, 7, "渡口");
    if (!(await v.popup.openNpcDialogAsync(h))) throw Error("九幽 · 渡口没有找到摆渡人");
    await cross();
  }
  if (start.map !== "鬼市") {
    // Step 48 decides when and where to sleep. Drop earlier tasks' time
    // estimates so its night check samples the actual in-game clock.
    v.data.runtime.gameTime = 0;
    c.jiuyou = { well: () => check("洛阳", 27, 31, "水井"), ferry };
    try {
      io.log("九幽 · 前往洛阳，按 shute 夜间条件下井");
      await v.go.farAsync(h, undefined, { map: "鬼市", x: 5, y: 17 }, true, 1, "九幽渡口");
    } finally {
      delete c.jiuyou;
    }
  } else if ([2, 3].includes(start.x) && [6, 7].includes(start.y)) {
    await ferry();
  }
  if (v.map !== "鬼市") throw Error("九幽 · 尚未进入鬼市");
  if (v.x !== 20 || v.y !== 4) {
    await v.go.toAsync(h, 20, 4);
    if (v.map === "鬼市" && v.x === 5 && v.y === 17) {
      await check("鬼市", 5, 17, "仍在渡口，重新寻路");
      await v.go.toAsync(h, 20, 4);
    }
  }
  const icon = c.右侧.图标2;
  await check(
    "鬼市",
    20,
    4,
    "神秘老者",
    async () =>
      elderVisible(h, icon) && !!(await v.api.findImageAsync(h, "人物", c.ImageSet.InfoButton, icon, 120)),
  );
  return "已到神秘老者处";
}
module.exports = { elderVisible, ferryButton, confirmPoint, jiuyou };
