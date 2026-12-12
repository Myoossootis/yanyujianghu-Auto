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
    const code = i === 32 ? guardEscort(guardShop(step.jsCode)) : step.jsCode;
    vm.runInContext(code, context, { filename: "shute-" + i + ".js", timeout: 4000 });
  }
  return context;
}
module.exports = { load, verify, sourcePath };
