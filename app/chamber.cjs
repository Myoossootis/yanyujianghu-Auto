const { frame } = require("./recognition.cjs");
const { mask, shape, offset, matches, changedPixels } = require("./ink.cjs");
const { recognize, readVitals } = require("./vitals.cjs");

// The envoy and the warehouse are not part of shute's normal shop UI.
const ink = {
  驻使: "234210160036030023423554116150364732758548660565634605016565344402555117483055843675016450460500545054550165500667505545",
  商会驻使:
    "345430252055660165525141434443544365232542315513254573744124335235334552525341343331354335635363515665454355533555546555",
  付款提货:
    "040302522012543041334225126255456532636051241243220455303033313302213045352065553003024260035620241320240123233323515224",
  订单贸易:
    "324420303025253024440014136652323340355550230325522341202754302302575116553066664223045653124120344420520003001513200426",
  已提货:
    "030450540351433203332622404543133002254362576453572240242224406514302534356436246213240561302562543435635522500213023120143122353354261530020204505511323411223033324221",
  待购商品:
    "051261015532000225122005445033457502335443143233400500503744563254532205756530064450052557025247320521432045545605030400623342044243204054050500530221105104223220343345",
  离开: "444447644444300034444444444012127537306200000009000550000515752631900001223922276222155459744442000422572225623456258327722900000183000550005306555552090000373000033000",
  货仓仓库:
    "144400150000500024216572005330053501553211352554644645605773466600423004250157723234003320032301657545161054500456031040",
  支付货款:
    "030000303004321141305654043351457402636636520623510223225352314303233026561242400760031040224313545275660313503715424346",
  花费: "356564004657442353521077685503341300573736690572017656640737200041504005037710562163",
  拥有: "164555002352226872670057555626557800285470876688015576901652570006449045313300150050",
  银两: "763733651000365665597257265425697572036447508750017579986500022245348610399600289810152000023100000067000000",
};
const brown = (r, g, b) => r < 158 && g < 108 && b < 94;
const cream = (r, g, b) => r > 195 && g > 176 && b > 122;
const silver = (r, g, b) => b > r + 14 && g > r + 7;
const atEnvoy = (p) => p.isSuccess && p.map === "洛阳" && p.x === 31 && p.y === 12;
function label(h, box, key, color, cols = 20, rows = 6) {
  return matches(shape(mask(h, box, color), cols, rows), ink[key], 1.0);
}
async function envoy(c, h) {
  const v = c.v6,
    d = c.对话框,
    icon = c.右侧.图标2;
  if (await v.popup.isDialogOpenedAsync(h)) {
    if (!label(h, d.名字, "商会驻使", (r, g, b) => r < 174 && g < 118 && b < 105)) return null;
    if (!atEnvoy(await v.api.getMapXYAsync(h, 160))) return null;
    if (label(h, d.按钮1, "付款提货", cream) && label(h, d.按钮2, "订单贸易", cream)) return "menu";
    // Omit the gender-specific form of address before 今日已将货物都提走了.
    if (
      label(h, d.按钮1, "待购商品", cream, 28) &&
      label(h, d.按钮2, "离开", cream, 28) &&
      label(h, offset(d.行1, 66, 0, 310, 31), "已提货", (r, g, b) => r < 174 && g < 118 && b < 105, 28)
    )
      return "empty";
    return null;
  }
  if (
    (await v.popup.isInMainAsync(h)) &&
    label(h, offset(icon, 36, 3, 117, 35), "驻使", (r, g, b) => r < 140 && g < 107 && b < 92) &&
    (await v.api.findImageAsync(h, "人物", c.ImageSet.InfoButton, icon, 120)) &&
    atEnvoy(await v.api.getMapXYAsync(h, 160))
  )
    return "envoy";
  return null;
}
function wen(text) {
  const fields = /^(?:(\d{1,6})两)?(?:(\d{1,3})文)?$/.exec(text);
  if (!fields || !text) return null;
  return Number(fields[1] || 0) * 1000 + Number(fields[2] || 0);
}
function amount(n) {
  const a = Math.floor(n / 1000),
    b = n % 1000;
  return (a ? a + "两" : "") + (b || !a ? b + "文" : "");
}
// The labels are white with a black outline on parchment. Require the
// whole glyph span reader and shute's money reader to agree, including units.
function money(c, area, k) {
  const digits = { ...area, data: area.data.map((p) => (p >> 16 < (p & 255) + 16 ? p & 255 : 0)) };
  const values = new Set();
  let paired = false;
  // A narrow 1 or round 0 can disappear during resampling. Only try the
  // fallback scales on missing evidence, never to overrule a conflict.
  for (const [index, scale] of [0.93, 0.97, 1, 0.91, 0.92].entries()) {
    if (index >= 2 && paired) break;
    const zoom = scale * k;
    const a = recognize(digits, c.ImageSet.Money, zoom);
    const b = c.v6.api._getNumber(area, zoom, "Money");
    if (a) values.add(a);
    if (b) values.add(b);
    if (values.size > 1) return null;
    if (a && a === b) paired = true;
  }
  return paired && values.size === 1 ? wen([...values][0]) : null;
}
function invoice(c, h) {
  const { width, height } = h.getDeviceInfo(),
    zoom = c.右侧.城市.zoom,
    k = zoom * 1.2;
  const origin = { x: Math.round(width / 2 - 62 * k), y: Math.round(height / 2), zoom };
  const box = (...args) => offset(origin, ...args);
  if (!label(h, box(-95, -320, 190, 48), "货仓仓库", brown)) return null;
  const pay = box(74, 231, 215, 55);
  if (!label(h, pay, "支付货款", (r, g, b) => r < 114 && g < 75 && b < 68)) return null;
  if (
    !label(h, box(-351, 210, 75, 41), "花费", brown, 14) ||
    !label(h, box(-351, 268, 75, 41), "拥有", brown, 14)
  )
    return null;
  for (const y of [208, 266]) if (!label(h, box(-277, y, 59, 49), "银两", silver, 12, 9)) return null;
  const read = (y) => money(c, h.getScreenAreaColors(box(-214, y, 197, 38)), k);
  const cost = read(213),
    balance = read(271);
  if (!cost || balance == null) return null;
  const area = box(-351, -250, 701, 560);
  return {
    area,
    cost,
    balance,
    goods: h.getScreenAreaColors(box(-340, -247, 680, 430)).data,
    button: { x: Math.round(pay.x + pay.width / 2), y: Math.round(pay.y + pay.height / 2) },
  };
}
function sameBill(a, b) {
  return (
    !!a &&
    !!b &&
    a.cost === b.cost &&
    a.balance === b.balance &&
    a.button.x === b.button.x &&
    a.button.y === b.button.y &&
    !changedPixels(a.goods, b.goods, 0.0001)
  );
}
async function payBill(c, h, protect, read = () => frame(h, () => invoice(c, h))) {
  const first = await read();
  if (!first) throw Error("商会 · 未识别货仓、银两或金额，未付款");
  const reserve = Math.round(1000 * Math.max(0.5, Number(c.v6.data.setting.shopWhenMoney) || 0.5));
  const left = first.balance - first.cost;
  if (left < reserve) throw Error("商会 · 余额不足或付款后不足 " + amount(reserve) + "，未付款");
  h.sleep(280);
  if (!sameBill(first, await read())) throw Error("商会 · 货物或金额尚未稳定，未付款");
  const label = "商会 · 洛阳整批提货 · " + amount(first.cost);
  if (
    h.rpc("ask", {
      title: "确认支付商会货款",
      text:
        "本批共 " +
        amount(first.cost) +
        "，现有 " +
        amount(first.balance) +
        "，付款后剩 " +
        amount(left) +
        "。请核对货仓清单，确认后支付整批货款。",
      area: first.area,
      useLastFrame: true,
    }) !== true
  )
    throw Error("商会 · 已取消付款");
  const current = await read();
  if (!sameBill(first, current)) throw Error("商会 · 确认期间货物、金额或画面发生变化，未付款");
  if (protect(label) !== true) throw Error("商会 · 付款记录保存失败，未付款");
  c.v6.zdjl.click(h, current.button);
  return { balance: first.balance, cost: first.cost, left };
}
async function chamberScreen(c, h) {
  return frame(h, async () => (invoice(c, h) ? "bill" : await envoy(c, h)));
}
async function waitFor(h, read, states, where) {
  let last;
  for (let i = 0; i < 14; i++) {
    if (i) h.sleep(270);
    const current = await read();
    if (states.includes(current) && current === last) return current;
    last = current;
  }
  throw Error("商会 · 未确认" + where + "，已停止，请核对游戏画面");
}
async function verifyDelivery(c, h, left) {
  let hits = 0;
  for (let i = 0; i < 14; i++) {
    h.sleep(i ? 310 : 1150);
    const ok = await frame(h, async () => {
      if ((await envoy(c, h)) !== "envoy") return false;
      const silver = readVitals(c, h.getFrame())?.silver;
      return wen(silver) === left;
    });
    if (ok && ++hits === 2) return;
    if (!ok) hits = 0;
  }
  throw Error(
    "商会 · 已点击支付，未确认提货后余额 " + amount(left) + "，请核对货物与银两。断点继续不会重复付款",
  );
}
async function chamber(c, h, io, locate, protect) {
  const v = c.v6,
    read = () => chamberScreen(c, h);
  let state = await read();
  if (!state) {
    await locate();
    io.log("商会 · 前往洛阳 (31, 12) 寻找商会驻使");
    await v.go.farAsync(h, undefined, { map: "洛阳", x: 31, y: 12 }, true, 1, "商会驻使");
    state = "envoy";
  }
  if (state === "envoy") {
    await waitFor(h, read, ["envoy"], "洛阳 (31, 12) 商会驻使");
    v.zdjl.click(h, c.右侧.图标2);
    state = "menu";
  }
  if (state === "menu") {
    await waitFor(h, read, ["menu"], "商会驻使的付款提货选项");
    io.log("商会 · 查看本批货物和货款");
    v.zdjl.click(h, c.对话框.按钮1);
    h.sleep(750);
    state = await waitFor(h, read, ["bill", "empty"], "货仓清单、银两或今日提货状态");
  }
  if (state === "empty") {
    await waitFor(h, read, ["empty"], "今日已提货提示和离开按钮");
    v.zdjl.click(h, c.对话框.按钮2);
    await waitFor(h, read, ["envoy"], "返回洛阳主界面");
    throw new v.error.ActionDisabled("今日货物已提走，未付款");
  }
  if (state !== "bill") throw Error("商会 · 非货仓画面，未付款");
  const bill = await payBill(c, h, protect);
  await verifyDelivery(c, h, bill.left);
  return "整批提货完成 · 已支付 " + amount(bill.cost) + " · 余额 " + amount(bill.left);
}
module.exports = {
  envoy,
  wen,
  amount,
  money,
  invoice,
  sameBill,
  payBill,
  chamberScreen,
  verifyDelivery,
  chamber,
};
