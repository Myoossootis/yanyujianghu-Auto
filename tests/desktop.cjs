const assert = require("node:assert/strict");
module.exports = async function testDesktop(win) {
  const wc = win.webContents;
  const run = (fn) => wc.executeJavaScript("(" + fn.toString() + ")()");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function ready(selector) {
    for (let i = 0; i < 80; i++) {
      if (await wc.executeJavaScript("!!document.querySelector(" + JSON.stringify(selector) + ")")) return;
      await wait(80);
    }
    throw Error("找不到 " + selector + ": " + (await run(() => document.body.innerText)));
  }
  const click = async (id) => {
    const s = '[data-do="' + id + '"]';
    await ready(s);
    await wc.executeJavaScript("document.querySelector(" + JSON.stringify(s) + ").click()");
    await wait(55);
  };
  async function shot() {
    if (process.env.YANYU_CAPTURE !== "1") return;
    await wait(250);
    const pic = await wc.capturePage();
    console.log("SCREEN=" + pic.toJPEG(80).toString("base64"));
  }
  await ready("#queue");
  assert.equal(await run(() => document.querySelectorAll(".queue .row").length), 5);
  await shot();
  await run(() => window.desk.request("run", "fixture"));
  await ready(".preview img");
  await ready(".row .tag");
  await ready('[data-do="start"]');
  assert.match(await run(() => document.querySelector("#device").innerText), /成都/);
  assert.match(await run(() => document.querySelector(".row .tag").innerText), /已完成/);
  await click("view:grid");
  assert.equal(await run(() => document.querySelectorAll(".card").length), 83);
  await run(() => {
    const f = document.querySelector("#search");
    f.value = "苹果";
    f.dispatchEvent(new Event("input"));
  });
  assert.equal(await run(() => document.querySelectorAll(".card").length), 2);
  await run(() => document.querySelector(".card .link").click());
  await click("commit");
  await click("view:home");
  assert.equal(await run(() => document.querySelectorAll(".queue .row").length), 6);
  await click("edit:3");
  await run(() => document.querySelector("[data-point]").click());
  await click("commit");
  await click("up:3");
  assert.equal(await run(() => document.querySelectorAll(".row strong")[2].textContent), "采集");
  await click("new");
  await run(() => {
    document.querySelector("#newName").value = "离线验证";
  });
  await click("create:new");
  assert.equal(await run(() => document.querySelector(".hero h2").textContent), "离线验证");
  await click("view:tune");
  await ready("#port");
  await click("delete");
  await click("drop");
  await click("view:home");
  win.setSize(1040, 700);
  await wait(220);
  assert(
    await run(
      () =>
        document.body.scrollWidth <= innerWidth &&
        document.querySelector(".footer").getBoundingClientRect().bottom < innerHeight,
    ),
  );
  await shot();
  assert.match(await run(() => window.desk.request("run", "inspect").catch((e) => e.message)), /离线检查/);
  console.log("PASS desktop");
};
