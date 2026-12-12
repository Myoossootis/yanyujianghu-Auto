const { mask, shape, matches } = require("./ink.cjs");
const { frame } = require("./recognition.cjs");

// Normalized title and button ink from the TapTap dialogue layout. These
// options are not in shute 6's DialogButton set (阵法试炼 is unrelated).
const title =
  "354624455325552245535432563743531156412663324504565212452115622245132751248513144554563415545554341327270265450445305442";
const labels = {
  九幽试炼:
    "040001222030052044535750033532035822662003300667526123015450043003555231440055633130066662314502613150251455513342332332",
  试炼记录:
    "301411252111342044600368123521000030225051240336504323313452335302257212521145333134034131123000332145532423332565305332",
  试炼商店:
    "302412263124542047330356133500220210320262240225403766203464324402345232132055334255043232443523500333222421214243223453",
  打听: "060021001112211444507852558551365635000006000090003306365554684100900036463427210600009000000062060037001580000002500600",
};
const trialLabels = {
  开始试炼:
    "244303022021032032310430053330025731563214510448745104026550355413322121540054531330034322323412613131200524313351432332",
  玩法介绍:
    "524402032100600043662000003652161511424363651214004202516422204302365303030173563043000430040300132354252437612303015456",
  离开: "555585555002454454200215560400000600600005575726001348458322255775541012171072215337071430004500600052332223300251003000",
};
const confirmation = {
  确认: "344247440002410050000605705500000000900028538585702690029200553384746000600465000753858560028528054002253060600242620064",
  取消: "475742221002412133140828132450010022544207270715200240665559082701660002106522493858428620013065555920052512520222700029",
};
const teamLine =
  "311123123000120110121211323323353202321101212133621454443201120221232221321432434100131121122111432432354101122122222121301211211100001210111201";
const brown = (r, g, b) => r < 174 && g < 118 && b < 105;
const cream = (r, g, b) => r > 195 && g > 176 && b > 122;
function menu(d, h) {
  if (!matches(shape(mask(h, d.名字, brown), 20, 6), title, 1.05)) return null;
  const buttons = [1, 2, 3, 4].map((i) => shape(mask(h, d["按钮" + i], cream), 20, 6));
  const fits = (set) => Object.values(set).every((code, i) => matches(buttons[i], code, 1.05));
  if (fits(labels)) return "elder";
  if (fits(trialLabels)) return "trial";
  if (fits(confirmation) && !buttons[2] && matches(shape(mask(h, d.行1, brown), 24, 6), teamLine, 0.95))
    return "confirm";
  return null;
}
async function dialogue(c, h) {
  return frame(h, async () => {
    const v = c.v6;
    if (!(await v.popup.isDialogOpenedAsync(h))) return null;
    const p = await v.api.getMapXYAsync(h, 160);
    return p.isSuccess && p.map === "鬼市" && p.x === 20 && p.y === 4 ? menu(c.对话框, h) : null;
  });
}
async function chooseTrial(c, h) {
  if ((await dialogue(c, h)) !== "elder") throw Error("九幽 · 未确认神秘老者的试炼菜单");
  // Single input only. The next screen can have a different first button.
  c.v6.zdjl.click(h, c.对话框.按钮1);
}
async function startTrial(c, h) {
  if ((await dialogue(c, h)) !== "trial") throw Error("九幽 · 未确认开始试炼菜单");
  h.sleep(260);
  if ((await dialogue(c, h)) !== "trial") throw Error("九幽 · 试炼选项发生变化");
  c.v6.zdjl.click(h, c.对话框.按钮1);
}
async function confirmTeam(c, h, reserve) {
  if ((await dialogue(c, h)) !== "confirm") throw Error("九幽 · 未确认当前队伍进入提示");
  h.sleep(260);
  if ((await dialogue(c, h)) !== "confirm") throw Error("九幽 · 确认画面发生变化");
  if (reserve() !== true) throw Error("九幽 · 本周已操作过确认，未重复点击");
  c.v6.zdjl.click(h, c.对话框.按钮1);
}
module.exports = { dialogue, chooseTrial, startTrial, confirmTeam };
