// Ordinary resource nodes use a stock counter and a timed progress bar.
// A puppet can occupy the adjacent slot. Never search down the list or use
// the world-map collect action if a local node isn't available.
function stockEmpty({ width, height, data }) {
  // Dark strokes of the right-aligned final digit, relative to the stock
  // panel. A single zero is a narrow, closed ring with a clear centre.
  const ink = (x, y) => ((data[y * width + x] >>> 8) & 255) < 146;
  const x0 = Math.round(width * 0.925),
    x1 = Math.round(width * 0.989);
  const y0 = Math.round(height * 0.85),
    y1 = Math.round(height * 0.965);
  let left = x1,
    right = x0,
    top = y1,
    bottom = y0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (ink(x, y)) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  const w = right - left + 1,
    h = bottom - top + 1;
  if (w < width * 0.013 || w > width * 0.025 || h < height * 0.065 || h > height * 0.112) return false;
  let solid = 0;
  for (let y = top; y <= bottom; y++) {
    const mid = (y - top) / h;
    if (mid < 0.29 || mid > 0.66) continue;
    let a = false,
      b = false;
    for (let x = left; x <= right; x++)
      if (ink(x, y)) {
        const offset = (x - left) / w;
        if (offset < 0.34) a = true;
        else if (offset > 0.65) b = true;
        else return false;
      }
    if (a && b) solid++;
  }
  return solid >= h * 0.23;
}
function resourceButton({ width, height, data }) {
  // Horizontal distribution of the four light characters on the brown
  // button, normalized for the game's render scale.
  const expected = [0, 0, 0, 0, 0, 15, 22, 18, 8, 20, 26, 14, 12, 22, 20, 4, 25, 27, 15, 0, 0, 0, 0, 0];
  const counts = new Uint32Array(expected.length);
  for (let i = 0; i < data.length; i++) {
    if (((data[i] >>> 8) & 255) > 162) counts[Math.floor(((i % width) * counts.length) / width)]++;
  }
  const error = expected.reduce(
    (sum, n, i) => sum + Math.abs(n - (100 * counts[i] * counts.length) / (width * height)),
    0,
  );
  return error < 135;
}
function inProgress({ data, width, height }) {
  const y = Math.floor(height * 0.52);
  let pixels = 0;
  for (let x = Math.floor(width * 0.1); x < width * 0.9; x++) {
    const c = data[y * width + x],
      r = c >> 16,
      g = (c >> 8) & 255,
      b = c & 255;
    if ((r < 80 && g < 64 && b < 60) || (r > 150 && r > g + 45 && g > b + 30)) pixels++;
  }
  return pixels > width * 0.58;
}
async function sample(c, host, read) {
  host.freeze(true);
  try {
    host.getFrame(true);
    return await read(c.v6, c.采集框);
  } finally {
    host.freeze(false);
  }
}
// An herb basket interrupts the timer. The two non-interactive lines are
// identified by the distribution of ink along the first row of text.
const herbLines = [
  [
    180, 230, 293, 231, 271, 332, 228, 207, 198, 183, 23, 223, 266, 322, 232, 228, 234, 291, 227, 178, 292,
    279, 366, 123, 0, 0, 0, 0, 0, 0, 0, 40,
  ],
  [
    212, 262, 209, 207, 273, 278, 191, 61, 106, 201, 306, 191, 288, 270, 377, 101, 144, 273, 285, 277, 415,
    214, 232, 259, 275, 248, 216, 309, 305, 15, 204, 101,
  ],
];
function herbLine({ width, height, data }) {
  const bars = new Uint32Array(32);
  for (let y = Math.round(height * 0.08); y < height * 0.29; y++) {
    for (let x = 0; x < width; x++)
      if (((data[y * width + x] >>> 8) & 255) < 140) bars[Math.floor((32 * x) / width)]++;
  }
  const scale = (866 * 176) / (width * height);
  return herbLines.findIndex(
    (line) => line.reduce((n, value, i) => n + Math.abs(value - bars[i] * scale), 0) < 890,
  );
}
async function gatherNode(c, host, action, log) {
  const v = c.v6,
    panel = c.采集框;
  const label = action.map + " · " + action.objectName + " (" + action.x + ", " + action.y + ")";
  const skip = (why) => {
    throw new v.error.ActionDisabled(label + " · " + why);
  };
  let resumed = false;
  for (let attempt = 0; attempt <= 2; attempt++) {
    const icon = await sample(c, host, async () => {
      if (!(await v.popup.isInMainAsync(host)) || (await v.popup.isDialogOpenedAsync(host)))
        throw Error("到达资源点后有弹窗，请先检查画面");
      const pos = await v.api.getMapXYAsync(host, 160);
      if (!pos.isSuccess || pos.map !== action.map || pos.x !== action.x || pos.y !== action.y)
        throw Error("未能核实到达 " + label + "，已停止采集");
      // shute uses its own realm's Array constructor. Pass a single region.
      return v.popup.existedIconAsync(host, "八卦", c.右侧.图标2, panel);
    });
    if (!icon) {
      if (attempt) throw Error(label + " · 采集后无法复核余量");
      skip("没有识别到资源入口");
    }
    v.zdjl.click(host, c.右侧.图标2);
    host.sleep(650);
    const status = await sample(c, host, async () => {
      if (!(await v.popup.isDialogOpenedAsync(host, panel))) return "missing";
      if (!resourceButton(host.getScreenAreaColors(panel.按钮))) return "unknown";
      return stockEmpty(host.getScreenAreaColors(panel.主体)) ? "empty" : "ready";
    });
    if (status === "missing") throw Error(label + " · 资源窗口未打开，请检查画面");
    if (status === "unknown") throw Error(label + " · 不是可确认的资源采集按钮，已停止");
    if (status === "empty") {
      await v.popup.clickPanelForCloseDialogAsync(host);
      host.sleep(400);
      if (
        await sample(
          c,
          host,
          async () =>
            (await v.popup.isDialogOpenedAsync(host, panel)) || !(await v.popup.isInMainAsync(host)),
        )
      )
        throw Error("资源窗口未关闭，请检查画面");
      if (attempt) {
        log(label + " · 已核实剩余资源为 0");
        return true;
      }
      skip("剩余资源为 0");
    }
    if (attempt && (!resumed || attempt === 2)) throw Error(label + " · 仍有资源，已停止，请检查采集条件");
    resumed = false;
    v.zdjl.click(host, panel.按钮);
    let started = false,
      clear = 0,
      nextLine = 0;
    for (let i = 0; i < 100; i++) {
      host.sleep(i === 0 ? 400 : 650);
      const state = await sample(c, host, async () => {
        if (!(await v.popup.isDialogOpenedAsync(host, panel)) && !(await v.popup.isDialogOpenedAsync(host)))
          return (await v.popup.isInMainAsync(host)) ? "closed" : "unknown";
        if (started && c.对话框) {
          const line = herbLine(host.getScreenAreaColors(c.对话框.主体));
          if (line >= 0) {
            if (
              line !== nextLine ||
              (await v.popup.existedButtonAsync(host, c.对话框)) ||
              (await v.popup.existedButtonAsync(host, c.对话框, 1)) ||
              (await v.popup.existedButtonAsync(host, panel))
            )
              return "unknown";
            return "herbs";
          }
        }
        return inProgress(host.getScreenAreaColors(panel.进度条)) ? "busy" : "open";
      });
      if (state === "unknown") throw Error(label + " · 遇到未确认的画面，请人工检查");
      if (state !== "closed") clear = 0;
      if (state === "herbs") {
        log(label + (nextLine === 0 ? " · 采药遇到奇遇" : " · 捡到药篓，准备复核余量"));
        v.zdjl.click(host, c.对话框.主体);
        resumed = ++nextLine === 2;
        continue;
      }
      if (state === "busy" && !started) {
        started = true;
        log(label + " · 采集中");
      }
      if (state === "closed") {
        if (!started) skip("未检测到采集进度，请核实是否已采完");
        if (++clear === 2) break;
      }
      if (!started && i >= 4) throw Error(label + " · 没有出现采集进度，已停止，未重复点击");
    }
    if (clear !== 2) throw Error(label + " · 采集等待超时，请检查是否有奇遇或弹窗");
  }
}
module.exports = { stockEmpty, resourceButton, inProgress, gatherNode, herbLine };
