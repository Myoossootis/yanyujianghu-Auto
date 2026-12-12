const { frame } = require("./recognition.cjs");

// Normalized ink density, measured on the TapTap 1600 × 900 layout.
// The dialog and roster use shute's own anchors. Never select by slot alone.
const patterns = {
  partner:
    "030500050400011220054442340510152531132220354763524530642620224652055555220600042620150430051552220820065753045671163553225250040500273200054143122021020300101475031122",
  self: "126210031000023540062654242410377770111000434663575751355560326872144655105020310060041430050331358530367770046571272553115110322250263000052352305030266650214675052134",
  title: "11353101534673000000031244545236650120545331232101512221203123024256663331000022111121366210214204",
  timer:
    "351300610120502456003736053613558332330057460565336051554502495605862344505475035725025103705054440004060241100160400205",
  master: "333332355310261045254440024545460525642001644554044532611333555452444150030352535505416556055555",
  mission:
    "233330000253225102165030622565000130434036165065453353000243246333166065533553000242344235032167521233000240242253055036431524100364314245255133000000200000000001000000",
  ready:
    "444030023306320330202022367063100303330220657245466033030305530770361168432036144405230550642024423136220007320550332044313003133315230770332225213001025523120000425005",
  reward:
    "134552454000052671154312551510225682275240041432124560254440154230186656244440254440176771255532264440244350363540256422341520456561054360255422044341104212163642255422",
  thanks:
    "253575321457020000144025143030566352176000225132363040363567020000266043473061443352055276246356464031243467063000236157463030333252234000243125452020534242156000237103",
  level: [
    "38665200576620900057037002909000490550005659579906500059023248036000638702820075057025993000055500",
    "26864000266500930066028203929000390650005768668906500059025039055000557623830185348025993000055500",
  ],
  confirm: "000001100000000026310000162454500000256136302000000044312232000010224400000000003300000000022222",
};
const cream = (r, g, b) => r > 195 && g > 176 && b > 122;
const brown = (r, g, b) => r < 174 && g < 118 && b < 105;
const ink = (r, g, b) => r < 115 && g < 80 && b < 65;
const red = (r, g, b) => r > 86 && g < 60 && b < 42;
const gold = (r, g, b) => r > 218 && g > 201 && b > 115 && b < 180;
const yellow = (r, g, b) => r > 180 && g > 165 && b < 100;
const green = (r, g, b) => g > 146 && r > 65 && g > r * 1.07 && b < 78;
const white = (r, g, b) => r > 175 && g > 175 && b > 175;
const reward = (r, g, b) => r > 190 && g > 165 && b < 108;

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
function bands({ bits, width, height }, min) {
  const out = [];
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) n += bits[y * width + x];
    if (n < min) continue;
    const last = out.at(-1);
    if (!last || last.end < y - 1) out.push({ start: y, end: y });
    else last.end = y;
  }
  return out;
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
function idle90(level, mark, k) {
  const sig = shape(level, 14, 7);
  return (
    !!sig &&
    sig.w >= 31 * k &&
    sig.w <= 36 * k &&
    sig.h >= 15 * k &&
    sig.h <= 20 * k &&
    // The lower-left opening of 9 and empty centre of 0 distinguish 80 and 98.
    Number(sig.code[4 * 14]) < 3 &&
    Number(sig.code[3 * 14 + 10]) < 3 &&
    mark.bits.reduce((a, b) => a + b, 0) < 20 * k * k &&
    patterns.level.some((p) => matches(sig, p, 0.96))
  );
}
function confirmed(box, k) {
  const sig = shape(box, 12, 8);
  return !!sig && sig.count > 450 * k * k && matches(sig, patterns.confirm, 0.96);
}
async function readRoster(c, h) {
  const panel = c.角色选择框.主体,
    base = c.角色选择框.角色名称;
  const k = panel.zoom * 1.2;
  const area = offset(panel, 311, 5, 94, 605);
  const centers = bands(mask(h, area, ink), 1)
    .filter(({ start, end }) => end - start >= 13 * k && end - start <= 21 * k)
    .map(({ start, end }) => area.y + Math.round((start + end) / 2))
    .filter((y) => y >= panel.y + 41 * k && y <= panel.y + 562 * k);
  if (!centers.length || centers.length > 5 || centers.some((y, i) => i && y - centers[i - 1] < 94 * k))
    return null;
  const rows = [];
  for (const y of centers) {
    const row = { ...panel, y },
      top = y - Math.round(28 * k);
    const r = await c.v6.image.zdjl.recognizeAsync(
      h,
      { ...base, y: top, top, centerY: top + Math.floor(base.height / 2), bottom: top + base.height },
      c.ImageSet.ActorName,
    );
    const name = r?.score >= 80 ? r.data : null;
    const eligible =
      !!name &&
      idle90(mask(h, offset(row, 353, -19, 38, 39), ink), mask(h, offset(row, 1, -40, 37, 64), red), k);
    const selected = eligible && confirmed(mask(h, offset(row, 445, -44, 92, 96), gold), k);
    rows.push({ name, y, eligible, selected });
  }
  return rows.some((x) => x.name) ? rows : null;
}
function tracking(c, h) {
  // Anchor both the timer and the arrival text to the yellow 运镖 heading.
  const k = c.对话框.按钮1.zoom * 1.2;
  const origin = { x: 0, y: 0, zoom: c.对话框.按钮1.zoom };
  const area = offset(origin, 89, 139, 80, 521);
  const headings = bands(mask(h, area, yellow), 1);
  for (const { start, end } of headings) {
    if (end - start < 16 * k || end - start > 27 * k) continue;
    const at = { ...origin, y: area.y + start };
    const title = shape(mask(h, offset(at, 89, 0, 80, (end - start + 1) / k), yellow), 14, 7);
    if (!matches(title, patterns.title, 0.93)) continue;
    const line = (color, y, width, n, m) => shape(mask(h, offset(at, 61, y, width, 28), color), n, m);
    if (matches(line(white, 34, 194, 24, 7), patterns.ready)) return "ready";
    // A longer destination wraps and moves the timer down one line.
    for (const y of [96, 127, 65]) {
      if (at.y + (y + 28) * k > h.getFrame().height) continue;
      if (matches(line(green, y, 133, 20, 6), patterns.timer)) return "running";
    }
    return "unknown";
  }
  return "";
}
async function dialogKind(c, h) {
  const { v6: v, 对话框: d } = c;
  if (!(await v.popup.isDialogOpenedAsync(h))) return "";
  const who = shape(mask(h, d.名字, brown), 16, 6);
  if (!matches(who, patterns.master)) return "other";
  const first = mask(h, d.按钮1, cream),
    second = mask(h, d.按钮2, cream);
  const prefix = shape(mask(h, offset(d.行1, 0, 0, 245, 31), brown), 24, 7);
  const claim = shape(mask(h, d.按钮1, reward), 24, 7);
  if (matches(claim, patterns.reward) && matches(prefix, patterns.thanks, 1.18)) return "reward";
  const a = shape(first, 24, 7),
    b = shape(second, 24, 7);
  if (a || b) {
    const leave = await v.image.zdjl.recognizeAsync(h, d.按钮3, c.ImageSet.DialogButton);
    if (
      leave?.data === "离开" &&
      leave.score >= 80 &&
      matches(a, patterns.partner, 0.88) &&
      matches(b, patterns.self, 0.88)
    )
      return "choice";
    return "other";
  }
  if (matches(prefix, patterns.mission) || (await v.api.getEscortAsync(h))) return "mission";
  return "other";
}
function atDepot(pos) {
  return !!pos?.isSuccess && pos.map === "洛阳" && pos.x === 33 && pos.y === 13;
}
function escortView(c, h) {
  const v = c.v6,
    d = c.对话框,
    panel = c.角色选择框.主体;
  const tap = (box) => h.click(box.centerX, box.centerY);
  const point = (x, y) => [
    panel.x + Math.round(x * panel.zoom * 1.2),
    panel.y + Math.round(y * panel.zoom * 1.2),
  ];
  return {
    dialog: () => frame(h, () => dialogKind(c, h)),
    roster: () => frame(h, () => readRoster(c, h)),
    status: () =>
      frame(h, async () => {
        if ((await v.popup.isDialogOpenedAsync(h)) || !(await v.popup.isInMainAsync(h))) return null;
        if (!atDepot(await v.api.getMapXYAsync(h, 160))) return null;
        const state = tracking(c, h);
        return { state, money: state === "running" ? -1 : await v.api.getMoneyAsync(h, 250) };
      }),
    choose: (partner) => tap(partner ? d.按钮1 : d.按钮2),
    scroll: () => h.swipe(...point(194, 523), ...point(194, 188), 1100),
    select: (y) => h.click(point(178, 0)[0], y),
    confirm: (y) => h.click(point(489, 0)[0], y + Math.round(16 * panel.zoom * 1.2)),
    depart: () => tap(d),
    open: () => tap(c.右侧.图标2),
    collect: () => tap(d.按钮1),
  };
}
module.exports = { escortView, dialogKind, readRoster, tracking, idle90, confirmed };
