const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");

const checksum = "8892fe1eaebec2371b60e7784cb52a7f4e593654c4f668c85a4bf5b3812624fd";
const sourcePath = path.join(__dirname, "../reference/shute-v6.zjs");
function verify(bytes) {
  if (createHash("sha256").update(bytes).digest("hex") !== checksum)
    throw Error("脚本版本未匹配，请使用已解析的 shute 明文第六版。");
}
function guardShop(code) {
  // This exact edition has one synchronous purchase call inside an async loop.
  // Wait for the desktop's independent checks before allowing that single tap.
  const tap = "v6.zdjl.click(n,购物框.购买);";
  const parts = code.split(tap);
  if (parts.length !== 2) throw Error("无法定位购物确认步骤，已停止加载");
  return parts.join("await window.checkPurchase(this,n,t,i,k,r);" + tap);
}
function guardEscort(code) {
  // The newer client asks who will escort between picking the grade and
  // reading the destination. Only a verified partner payout ends the action here.
  const pick =
    'await v6.api.clickButtonAndCheckAsync(n,i,"低、中、高级镖"),await v6.popup.clickDialogForFastAsync(n,v6.cd300),v6.zdjl.sleep(n,v6.cd600),';
  const route = "if(u=await this.getMissionAsync(n),u)break;v6.maps.supportJumpImprove(!1);";
  const head = "for(i=v6.base.clone(e),i.y-=对话框.按钮.height,";
  for (const part of [head, pick, route])
    if (code.split(part).length !== 2) throw Error("无法定位运镖步骤，已停止加载");
  return code
    .replace(head, head.slice(4))
    .replace(pick, pick.slice(0, -1) + ";if(await window.chooseEscort(n))return true;for(")
    .replace(route, route.replace("break;", "break;if(u===true)return true;"));
}
function patchOnce(code, original, replacement, label) {
  const parts = code.split(original);
  if (parts.length !== 2) throw Error("无法定位" + label + "步骤，已停止加载");
  return parts.join(replacement);
}
function guardGhostMarket(code) {
  // Step 48 already handles travel, night, the well and map loading. Only
  // this route needs a verified ferry instead of assuming button one worked.
  const well = 'await v6.popup.openObjectDialogAsync(n);let t=await v6.api.findImageAsync(n,"下井");';
  const ferry =
    "await v6.go.toAsync(n,3,7);await v6.popup.openNpcDialogAsync(n);" +
    'await v6.api.clickButtonAndCheckAsync(n,对话框.按钮1);v6.cursor={map:"鬼市",x:5,y:17}';
  code = patchOnce(code, well, "if(window.jiuyou)await window.jiuyou.well();" + well, "鬼市水井");
  const exit = 'else if(r=="鬼市"&&u=="洛阳")';
  // Keep step 48's route selection and final map verification. The hook
  // already waits for the load and checks the actual well coordinates.
  code = patchOnce(
    code,
    exit,
    'else if(r=="鬼市"&&u=="洛阳"&&window.leaveMarket){await window.leaveMarket();y=true;}' + exit,
    "鬼市返程",
  );
  return patchOnce(
    code,
    ferry,
    "if(window.jiuyou)await window.jiuyou.ferry();else{" + ferry + "}",
    "鬼市摆渡",
  );
}
function guardHunt(code) {
  // Count a group before navigation can trigger it. Keep the original route
  // order across a resume, including the wrap back to the first target.
  const head = "for(l=0,r<=0&&(r=v6.role.ext.beatCount);l<r;)for(f=0;f<u.length;f++)if(o=u[f],";
  return patchOnce(
    code,
    head,
    'if(!u.length)throw new v6.error.Stop("当前地图没有匹配的打野点");' +
      'for(l=0,r<=0&&(r=v6.role.ext.beatCount);l<r;)for(f=0;f<u.length;f++)if(l>=r)break;else if(l<window.roundOffset)l++;else if(o=u[f],window.beginRound("打野",l+1,r),',
    "打野",
  );
}
function guardPuppet(code) {
  const start = "for(h=0;h<r.length;h++){if(f=r[h],await v6.popup.openObjectDialogAsync(n),";
  const choose = 'await v6.api.clickButtonAndCheckAsync(n,p,"选择傀儡数量");';
  const improved = 'await v6.api.clickButtonAndCheckAsync(n,p,"选择乙型傀儡改")';
  const repair =
    'for(e=0;e<2;e++){if(await v6.popup.openObjectDialogAsync(n),w=await v6.api.findImageAsync(n,"修复傀儡"';
  code = patchOnce(code, repair, repair.replace("e<2", "!t.skipPuppetRepair&&e<2"), "训练后修复");
  // Step 49 has a separate template for 五具 in slot five. Matching 四具
  // does not establish that the fifth choice is available.
  code = patchOnce(code, "v6.const.numbers[f>=5?4:f]", "v6.const.numbers[f]", "傀儡数量识别");
  code = patchOnce(code, start, start.replace("h=0", "h=window.roundOffset||0"), "傀儡轮次");
  code = patchOnce(code, choose, 'window.beginRound("乙型傀儡",h+1,r.length);' + choose, "傀儡数量");
  // p is the previous quantity button. o is the newly matched 乙型傀儡改 button.
  return patchOnce(code, improved, improved.replace("(n,p,", "(n,o,"), "乙型傀儡改");
}
function load(host = {}, log = () => {}) {
  if (!fs.existsSync(sourcePath)) throw Error("请先导入本地 shute 第六版源码");
  const bytes = fs.readFileSync(sourcePath);
  verify(bytes);
  const rows = bytes.toString("utf8").trimEnd().split(/\r?\n/);
  const quiet = () => {};
  const context = vm.createContext(
    {
      zdjl: host,
      console: {
        assert: quiet,
        log: quiet,
        info: quiet,
        clear: quiet,
        warn: quiet,
        error: (...a) => log(a.join(" ")),
      },
    },
    { codeGeneration: { strings: false, wasm: false } },
  );
  vm.runInContext("var window=globalThis;", context);
  // Only the pinned local edition. No registration list, menus, external scripts or startup code.
  for (let i = 5; i <= 53; i++) {
    if ([10, 38, 39, 40, 41, 42].includes(i)) continue;
    const step = JSON.parse(rows[i]);
    let code = step.jsCode;
    if (i === 29) code = guardHunt(code);
    if (i === 32) code = guardPuppet(guardEscort(guardShop(code)));
    if (i === 48) code = guardGhostMarket(code);
    vm.runInContext(code, context, { filename: "shute-" + i + ".js", timeout: 4000 });
  }
  return context;
}
module.exports = { load, verify, sourcePath };
