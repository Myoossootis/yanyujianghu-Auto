const assert = require("node:assert/strict");
module.exports = async function testDesktop(win) {
  const wc = win.webContents;
  const scene = process.env.YANYU_SCENE || "smoke";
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
  async function checkBasics() {
    await click("basics");
    await ready("#modal[open] .roleReadout");
    const clean = await run(() => {
      const root = document.querySelector("#modal[open]");
      return {
        switches: [...root.querySelectorAll('[role="switch"]')].map((el) => [el.dataset.basic, el.checked]),
        selects: root.querySelectorAll("select").length,
        readout: [...root.querySelectorAll(".roleReadout strong")].map((el) => el.innerText),
        disabled: root.querySelector('[data-do="saveBasics"]').disabled,
        clipped: root.scrollWidth > root.clientWidth || root.getBoundingClientRect().bottom > innerHeight,
      };
    });
    assert.deepEqual(clean, {
      switches: [
        ["useJump", true],
        ["ticket", false],
        ["carter", false],
        ["autoRole", true],
        ["small", false],
        ["key", false],
        ["scheduled", false],
      ],
      selects: 0,
      readout: ["待识别", "待识别", "待识别"],
      disabled: true,
      clipped: false,
    });
    await run(() => document.querySelector('[data-basic="carter"]').click());
    await click("dismiss");
    const active = () =>
      run(async () => {
        const { state } = await window.desk.request("init");
        return state.profiles.find((p) => p.id === state.active);
      });
    assert(!(await active()).carter);
    await click("basics");
    await run(() => document.querySelector('#modal [data-do="recognize"]').click());
    await ready('#modal[open] .roleReadout[data-identified="true"] [data-do="recognize"]');
    assert.deepEqual(
      await run(() => [...document.querySelectorAll("#modal .roleReadout strong")].map((el) => el.innerText)),
      ["太乙教", "雁行功", "水上漂"],
    );
    await run(() => {
      for (const k of ["ticket", "key", "small"]) document.querySelector('[data-basic="' + k + '"]').click();
      for (const [k, v] of Object.entries({ at: "09:17" })) {
        const control = document.querySelector('[data-basic="' + k + '"]');
        control.value = v;
        control.dispatchEvent(new Event("input", { bubbles: true }));
        control.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await click("saveBasics");
    const saved = await active();
    assert.deepEqual(
      [
        saved.ticket,
        saved.carter,
        saved.small,
        saved.key,
        saved.roleInfo.jump,
        saved.roleInfo.standby,
        saved.roleInfo.guild,
        saved.at,
      ],
      [true, false, true, true, "雁行功", "水上漂", "太乙教", "09:17"],
    );
    assert.deepEqual(
      await run(() => [...document.querySelectorAll(".basicsBar b")].map((el) => el.textContent)),
      ["开", "关", "雁行功"],
    );
    await click("view:tune");
    assert(
      await run(
        () =>
          !document.querySelector('[data-prop="jump"],[data-prop="guild"]') &&
          document.querySelector(".settings .roleReadout").textContent.includes("水上漂") &&
          document.querySelector('[data-prop="ticket"]').checked &&
          !document.querySelector('[data-prop="carter"]').checked,
      ),
    );
    await run(() => document.querySelector('[data-prop="carter"]').click());
    await click("view:home");
    await click("basics");
    assert(await run(() => document.querySelector('[data-basic="carter"]').checked));
    await run(() => document.querySelector('[data-basic="scheduled"]').click());
    await click("saveBasics");
    await ready('[data-do="accept:scheduled"]');
    assert.match(await run(() => document.querySelector("#modal").innerText), /允许花银两乘车/);
    assert.match(await run(() => document.querySelector("#modal").innerText), /09:17/);
    assert(!(await active()).scheduled);
    await click("accept:scheduled");
    assert((await active()).scheduled);
    await click("basics");
    await run(() => document.querySelector('[data-basic="carter"]').click());
    await click("saveBasics");
    await ready('[data-do="accept:scheduled"]');
    await click("dismiss");
    assert(!(await active()).scheduled);
    assert(!(await active()).carter);
  }
  async function checkLibrary() {
    const failures = await run(async () => {
      await document.fonts.ready;
      const list = document.querySelector("#items");
      const clip = list.getBoundingClientRect();
      const issues = [];
      for (const [index, card] of list.querySelectorAll(".card").entries()) {
        const box = card.getBoundingClientRect();
        const minHeight = parseFloat(getComputedStyle(card).minHeight);
        const button = card.querySelector("button.link");
        const bounds = button.getBoundingClientRect();
        // Cards outside the scroll viewport still need room for the entire button.
        const height = Math.min(bounds.bottom, box.bottom) - Math.max(bounds.top, box.top);
        if (!(minHeight >= 150 && box.height >= minHeight && height >= 24))
          issues.push({
            task: card.querySelector("strong").textContent,
            minHeight,
            card: box.height,
            height,
          });
        if (index === 0) {
          const visible =
            Math.min(bounds.bottom, clip.bottom, innerHeight) - Math.max(bounds.top, clip.top, 0);
          const target = document.elementFromPoint(
            bounds.left + bounds.width / 2,
            bounds.top + bounds.height / 2,
          );
          if (visible < 24 || !button.contains(target))
            issues.push({ firstButton: visible, hit: target?.tagName });
        }
      }
      return issues.slice(0, 3);
    });
    assert.deepEqual(failures, [], "任务卡片或按钮被压缩、遮挡");
  }
  async function checkRoute(expected) {
    const { rows, overflow } = await run(() => {
      const modal = document.querySelector("#modal[open]");
      const route = modal.querySelector("#routeList");
      return {
        rows: [...route.children].map((row) => row.innerText),
        overflow: [modal, modal.querySelector("#points"), route]
          .filter((el) => !el.clientWidth || el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.id, el.clientWidth, el.scrollWidth]),
      };
    });
    assert.deepEqual(overflow, [], "采集编辑器出现横向溢出");
    assert.equal(rows.length, expected.length, "路线行数不符");
    expected.forEach((item, i) => assert(rows[i].includes(item), "路线顺序不符 " + rows.join(" → ")));
  }
  async function reorderRoute() {
    await checkRoute(["粗麻", "甘草"]);
    assert.match(await run(() => document.querySelector("#matchCount").textContent), /31 种材料 · 72 个点/);
    assert.equal(await run(() => document.querySelectorAll('#points details[data-name="甘草"]').length), 1);
    await run(() => document.querySelector('#points details[data-name="甘草"] button').click());
    assert.equal(
      await run(() => document.querySelectorAll('#points details[data-name="甘草"] :checked').length),
      6,
    );
    await run(() => document.querySelector('#points details[data-name="甘草"] button').click());
    await checkRoute(["粗麻"]);
    await run(() => document.querySelector('#points [data-point="29"]').click());
    await run(() => {
      const search = document.querySelector("#pointSearch");
      search.value = "甘草";
      search.dispatchEvent(new Event("input"));
    });
    assert(await run(() => document.querySelector('#points [data-point="29"]')?.checked));
    assert(await run(() => !document.querySelector('#points [data-point="30"]')));
    await checkRoute(["粗麻", "甘草"]);
    await click("routeUp:29");
    await checkRoute(["甘草", "粗麻"]);
  }
  async function shot() {
    if (scene === "smoke" && process.env.YANYU_CAPTURE !== "1") return;
    await run(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => img.decode()));
    });
    wc.invalidate();
    await wait(320);
    let pic;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        pic = await wc.capturePage();
        if (!pic.isEmpty()) break;
      } catch (e) {
        if (!/UnknownVizError/.test(e.message) || attempt === 2) throw e;
      }
      wc.invalidate();
      await wait(200);
    }
    assert(!pic.isEmpty(), "窗口截图为空");
    await new Promise((resolve, reject) => {
      process.stdout.write("SCREEN=" + pic.toJPEG(90).toString("base64") + "\n", (err) =>
        err ? reject(err) : resolve(),
      );
    });
  }
  if (process.env.YANYU_WIDTH && process.env.YANYU_HEIGHT)
    win.setSize(Number(process.env.YANYU_WIDTH), Number(process.env.YANYU_HEIGHT));
  await ready("#queue");
  if (scene === "live") {
    const location = await run(async () => {
      let timer;
      try {
        return await new Promise((resolve, reject) => {
          let info;
          timer = setTimeout(() => reject(Error("等待 MuMu 定位超时")), 45000);
          window.desk.subscribe((e) => {
            if (e.type === "location") info = e.info;
            if (e.type === "end") resolve(info);
            if (["ask", "failure", "stopped"].includes(e.type)) reject(Error(e.text || "定位未完成"));
          });
          window.desk.request("run", "inspect").catch(reject);
        });
      } catch (err) {
        await window.desk.request("control", "stop");
        throw err;
      } finally {
        clearTimeout(timer);
      }
    });
    assert(location?.ok && location.main && location.map, "尚未识别地图");
    assert(Number.isInteger(location.x) && Number.isInteger(location.y), "尚未识别坐标");
    await ready("#device .preview img");
    await ready('[data-do="start"]');
    const text = await run(() => document.querySelector("#device").innerText);
    assert(text.includes(location.map) && text.includes("(" + location.x + ", " + location.y + ")"));
    return shot();
  }
  if (scene === "home") return shot();
  if (scene === "basics" || scene === "recognized") {
    await click("basics");
    await ready('[data-basic="ticket"]');
    if (scene === "recognized") {
      await run(() => document.querySelector('#modal [data-do="recognize"]').click());
      await ready('#modal[open] .roleReadout[data-identified="true"] [data-do="recognize"]');
      assert.match(await run(() => document.querySelector("#modal .roleReadout").textContent), /水上漂/);
      await wc.capturePage();
      await wait(320);
    }
    return shot();
  }
  if (["grid", "tune", "edit", "route", "new"].includes(scene)) {
    const [cmd, selector] = {
      grid: ["view:grid", "#items .card"],
      tune: ["view:tune", "#port"],
      edit: ["edit:1", "#points [data-point]"],
      route: ["edit:1", "#routeList"],
      new: ["new", "#newName"],
    }[scene];
    await click(cmd);
    await ready(selector);
    if (scene === "grid") await checkLibrary();
    if (scene === "edit") await checkRoute(["粗麻", "甘草"]);
    if (scene === "route") await reorderRoute();
    return shot();
  }
  assert.deepEqual(
    await run(() => [...document.querySelectorAll(".queue .row strong")].map((el) => el.textContent)),
    ["定位检查", "采集", "世界地图巡检"],
  );
  assert.deepEqual(
    await run(() => [...document.querySelectorAll("#queue [data-toggle]")].map((el) => el.checked)),
    [true, false, false],
  );
  if (scene === "smoke") await shot();
  await run(() => window.desk.request("run", "fixture"));
  await ready(".preview img");
  await ready(".row .tag");
  await ready('[data-do="start"]');
  assert.match(await run(() => document.querySelector("#device").innerText), /成都/);
  assert.match(await run(() => document.querySelector(".row .tag").innerText), /已完成/);
  if (scene === "preview") return shot();
  if (scene === "log" || scene === "photo") {
    await click(scene === "log" ? "view:log" : "photo");
    await ready(scene === "log" ? "#log" : "#modal img");
    return shot();
  }
  await click("view:grid");
  assert.equal(await run(() => document.querySelectorAll(".card").length), 71);
  await checkLibrary();
  await click("cadence:loop");
  assert.equal(await run(() => document.querySelectorAll(".card").length), 26);
  assert.equal(await run(() => document.querySelectorAll(".card .singleLabel").length), 0);
  await click("cadence:once");
  assert.equal(await run(() => document.querySelectorAll(".card").length), 45);
  await click("cadence:all");
  await run(() => {
    const f = document.querySelector("#search");
    f.value = "苹果";
    f.dispatchEvent(new Event("input"));
  });
  assert.deepEqual(
    await run(() => [...document.querySelectorAll(".card strong")].map((el) => el.textContent).sort()),
    ["果蔬采摘", "购物"].sort(),
  );
  await checkLibrary();
  await run(() =>
    [...document.querySelectorAll(".card")]
      .find((el) => el.querySelector("strong").textContent === "果蔬采摘")
      .querySelector(".link")
      .click(),
  );
  await ready("#memberList");
  assert.equal(await run(() => document.querySelectorAll("#memberList .memberRow").length), 5);
  assert(await run(() => document.querySelector('#modal [data-do="commit"]').disabled));
  await run(() =>
    [...document.querySelectorAll(".memberRow")]
      .find((row) => row.innerText.includes("华山苹果"))
      .querySelector("input")
      .click(),
  );
  await run(() =>
    [...document.querySelectorAll(".memberRow")]
      .find((row) => row.innerText.includes("长白山苹果"))
      .querySelector("button:last-child")
      .click(),
  );
  if (scene === "family") return shot();
  await click("commit");
  await click("view:home");
  assert.equal(await run(() => document.querySelectorAll(".queue .row").length), 5);
  assert.deepEqual(
    await run(() => [...document.querySelectorAll(".queue .phase b")].map((el) => el.textContent)),
    ["一次性任务", "循环任务"],
  );
  assert.match(await run(() => document.querySelector("#queue .row:last-child").innerText), /长白山苹果/);
  await click("phase:loop");
  assert(
    await run(
      () =>
        document.querySelector("#queue .phase.repeat").getBoundingClientRect().bottom <=
        document.querySelector("#queue").getBoundingClientRect().bottom + 1,
    ),
  );
  if (scene === "mixed") {
    await wait(1800);
    return shot();
  }
  await click("start");
  assert.match(
    await run(() => document.querySelector("#modal").innerText),
    /一次性任务[\s\S]*华山苹果[\s\S]*循环任务[\s\S]*长白山苹果[\s\S]*手动停止/,
  );
  await click("dismiss");
  await click("edit:3");
  await run(() =>
    [...document.querySelectorAll(".memberRow")]
      .find((row) => row.innerText.includes("长白山苹果"))
      .querySelector("button:first-child")
      .click(),
  );
  await click("commit");
  assert.equal(await run(() => document.querySelectorAll("#queue .row").length), 4);
  assert.equal(await run(() => document.querySelectorAll("#queue .phase").length), 1);
  assert.equal(await run(() => document.querySelectorAll("#queue .row:last-child input").length), 1);
  await run(() => document.querySelector("#queue .row:last-child input").click());
  await wait(80);
  const apples = await run(async () =>
    (await window.desk.request("init")).state.profiles[0].queue.filter((t) => t.name.endsWith("苹果")),
  );
  assert.equal(apples.length, 2);
  assert(apples.every((x) => !x.enabled && !x.loop));
  await click("edit:1");
  await reorderRoute();
  // Removing and reselecting one visible point leaves the other point intact.
  await run(() => document.querySelector('#points [data-point="29"]').click());
  await checkRoute(["粗麻"]);
  await run(() => document.querySelector('#points [data-point="29"]').click());
  await checkRoute(["粗麻", "甘草"]);
  await run(() =>
    document.querySelector('#points [data-point="29"]').dispatchEvent(new Event("change", { bubbles: true })),
  );
  await checkRoute(["粗麻", "甘草"]);
  await click("routeUp:29");
  await checkRoute(["甘草", "粗麻"]);
  await click("commit");
  const saved = await run(async () => {
    const { state } = await window.desk.request("init");
    return state.profiles.find((p) => p.id === state.active).queue[1];
  });
  assert.deepEqual(saved.order, [29, 30]);
  assert.deepEqual(saved.selected, { 29: 1, 30: 1 });
  await click("edit:1");
  await checkRoute(["甘草", "粗麻"]);
  await run(() => {
    const map = document.querySelector("#routeMap");
    map.value = "洛阳";
    map.dispatchEvent(new Event("change"));
  });
  await click("routeAll");
  await checkRoute(["甘草", "粗麻", "赤铜", "松木"]);
  await click("routeDrop:29");
  await checkRoute(["粗麻", "赤铜", "松木"]);
  await click("reset");
  assert.equal(await run(() => document.querySelectorAll(".routeStop").length), 0);
  await click("dismiss");
  await click("edit:1");
  await checkRoute(["甘草", "粗麻"]);
  await click("dismiss");
  await click("up:1");
  assert.equal(await run(() => document.querySelectorAll(".row strong")[0].textContent), "采集");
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
  await checkBasics();
  await click("edit:0");
  await checkRoute(["甘草", "粗麻"]);
  await click("dismiss");
  await click("view:grid");
  await run(() => {
    const search = document.querySelector("#search");
    search.value = "";
    search.dispatchEvent(new Event("input"));
  });
  await checkLibrary();
  assert.match(await run(() => window.desk.request("run", "inspect").catch((e) => e.message)), /离线检查/);
  console.log("PASS desktop");
};
