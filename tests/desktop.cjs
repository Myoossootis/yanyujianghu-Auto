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
        switches: [...root.querySelectorAll('[role="switch"][data-basic]')].map((el) => [
          el.dataset.basic,
          el.checked,
        ]),
        selects: [...root.querySelectorAll("select")].filter((el) => el.offsetWidth).length,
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
  async function checkVitals() {
    await run(() => {
      const { id, role, channel, port } = p();
      const sample = { type: "vitals", id, role, port, channel, at: Date.now() };
      event({
        ...sample,
        values: { energy: { current: 1080, max: 280 }, silver: "1234两567文", ingots: 183 },
      });
    });
    assert.match(
      await run(() => document.querySelector("#vitals").textContent),
      /1080 \/ 280.*1234两567文.*183.*体力已满/,
    );
    if (scene === "vitals") return shot();
    const info = await run(() => {
      const { id, role, channel, port } = p();
      const sample = { type: "vitals", id, role, port, channel, at: Date.now() };
      event({ ...sample, values: { energy: { current: 263, max: 280 }, silver: "2文", ingots: 0 } });
      event({ ...sample, port: 9999, values: { energy: { current: 280, max: 280 } } });
      const txt = document.querySelector("#vitals").textContent;
      const fits = [...document.querySelectorAll("#vitals,#vitals strong,#device")].every(
        (el) => el.scrollWidth <= el.clientWidth + 1,
      );
      return { txt, fits };
    });
    assert.match(info.txt, /263 \/ 280.*2文.*元宝0.*1 小时 8 分钟回满/);
    assert(info.fits);
  }
  async function pickTask(name) {
    await wc.executeJavaScript(`(()=>{
        const title=${JSON.stringify(name)};
        const box=document.querySelector("#search");
        box.value=title;box.dispatchEvent(new Event("input"));
        [...document.querySelectorAll(".card")].find(c=>c.querySelector("strong").textContent===title).querySelector(".link").click();
      })()`);
    await ready("#modal[open]");
  }
  const input = (selector, value) =>
    wc.executeJavaScript(`(()=>{
      const el=document.querySelector(${JSON.stringify(selector)});
      el.value=${JSON.stringify(value)};el.dispatchEvent(new Event("input",{bubbles:true}));
    })()`);
  async function checkTraining() {
    await click("view:grid");
    if (scene !== "puppet") {
      await pickTask("打野");
      assert.equal(await run(() => document.querySelector("#huntEnergy").value), "240");
      await input("#huntEnergy", 100);
      assert.equal(await run(() => document.querySelector("#huntCount").value), "16");
      assert.match(await run(() => document.querySelector("#huntInfo").textContent), /96/);
      await input("#huntCount", 25);
      assert.equal(await run(() => document.querySelector("#huntEnergy").value), "150");
      await click("budget:144");
      await run(() => (document.querySelector("#option").selectedIndex = 1));
      if (scene === "hunt") return shot();
      await input("#huntEnergy", 5);
      await click("commit");
      assert(await run(() => document.querySelector("#modal").open));
      await input("#huntEnergy", 100);
      await click("commit");
      await pickTask("打野");
      assert.equal(await run(() => document.querySelector("#huntEnergy").value), "96");
      assert.equal(await run(() => document.querySelector("#option").selectedIndex), 1);
      await click("dismiss");
    }
    await pickTask("乙型傀儡");
    assert(await run(() => document.querySelector("#puppetRepair").checked));
    await run(() => document.querySelector("#puppetRepair").click());
    await click("puppetMode:1");
    await click("puppetActor:8");
    await click("puppetKind:2");
    await click("puppetSet:2");
    assert.match(await run(() => document.querySelector("#roundInfo").innerText), /3 轮.*5 具/);
    assert(
      await run(
        () =>
          document.querySelector("#modal").scrollHeight <= document.querySelector("#modal").clientHeight + 1,
      ),
    );
    if (scene === "puppet") return shot();
    await input('[data-round="3"]', 1);
    assert(await run(() => !document.querySelector("#puppetWarning").hidden));
    await click("commit");
    assert(await run(() => document.querySelector("#modal").open));
    await run(() => document.querySelector("#roundAck").click());
    await input('[data-round="3"]', 0);
    assert(
      await run(
        () => document.querySelector("#puppetWarning").hidden && !document.querySelector("#roundAck").checked,
      ),
    );
    await click("commit");
    await pickTask("乙型傀儡");
    assert(await run(() => !document.querySelector("#puppetRepair").checked));
    assert.equal(
      await run(() => document.querySelector(".actorGrid [aria-pressed=true]").textContent),
      "商昊乾",
    );
    await click("puppetMode:2");
    await click("puppetSlot:3");
    await click("dismiss");
    await click("view:home");
    const q = await run(() => p().queue);
    assert.equal(q.find((t) => t.name === "打野").beatCount, 16);
    assert.deepEqual(q.find((t) => t.name === "乙型傀儡").puppet, {
      actor: "商昊乾",
      slot: 0,
      kind: "轻功",
      rounds: [2, 2, 1],
      repair: false,
    });
    await click("start");
    const confirm = await run(() => document.querySelector("#modal").innerText);
    assert.match(confirm, /十方集.*16 组.*96 体力/);
    assert.match(confirm, /商昊乾.*轻功.*2 \+ 2 \+ 1.*不修复/);
    await click("dismiss");
  }
  async function checkOptions() {
    const set = (key, value) => input('[data-setting="' + key + '"]', value);
    const toggle = (selector) =>
      wc.executeJavaScript("document.querySelector(" + JSON.stringify(selector) + ").click()");
    const field = (key) => toggle('[data-setting="' + key + '"]');
    const plan = () =>
      run(async () => {
        const { state } = await window.desk.request("init");
        return state.profiles.find((x) => x.id === state.active);
      });
    const layout = async () =>
      assert(
        await run(() => {
          const m = document.querySelector("#modal");
          return (
            m.scrollWidth === m.clientWidth &&
            m.getBoundingClientRect().bottom <= innerHeight &&
            ![...m.querySelectorAll(".advancedGrid,.field,.basicsBody")].some(
              (el) => el.scrollWidth > el.clientWidth + 1,
            )
          );
        }),
      );
    await click("view:home");
    await click("basics");
    await click("basicsPage:1");
    assert(
      await run(
        () =>
          document.querySelector('[data-do="basicsPage:1"].selected') &&
          document.querySelector('[data-setting="jumpMarkUpExt"]').offsetWidth > 0,
      ),
    );
    await set("carterThroughCount", 21);
    assert(await run(() => document.querySelector('[data-do="saveBasics"]').disabled));
    await set("carterThroughCount", 4);
    await set("jumpMarkUpExt", 20);
    await field("isSupportMingShaDao");
    await layout();
    if (scene === "travel") return shot();
    await click("basicsPage:2");
    assert(
      await run(
        () =>
          document.querySelector('[data-do="basicsPage:2"].selected') &&
          document.querySelector("#monthEnd").offsetWidth > 0,
      ),
    );
    await toggle("#formationOn");
    await input("#monthEnd", 3);
    await input('[data-formation="聚贤庄"]', "梅花阵");
    await input("#arraySearch", "聚贤庄");
    assert.deepEqual(
      await run(() =>
        [...document.querySelectorAll("[data-formation]")]
          .filter((el) => el.offsetWidth)
          .map((el) => el.dataset.formation),
      ),
      ["聚贤庄"],
    );
    await layout();
    if (scene === "formations") return shot();
    await toggle("#arraysInQueue");
    assert(await run(() => !document.querySelector("#arrayEmpty").hidden));
    await click("basicsPage:0");
    await click("saveBasics");
    const saved = await plan();
    assert.deepEqual(saved.travel, { carterThroughCount: 4, jumpMarkUpExt: 20, isSupportMingShaDao: true });
    assert.deepEqual(saved.formations, { enabled: true, days: 3, tasks: { 聚贤庄: "梅花阵" } });
    await click("basics");
    await click("basicsPage:2");
    assert.equal(await run(() => document.querySelector('[data-formation="聚贤庄"]').value), "梅花阵");
    await toggle("#formationOn");
    await click("dismiss");
    assert.deepEqual((await plan()).formations, saved.formations);
    await click("view:grid");
    await pickTask("聚贤庄");
    await field("isJuXianZhuangRest");
    await set("juXianZhuangPlayTune", "不弹琴");
    await click("field-juXianZhuangTryCount:4");
    await layout();
    if (scene === "trial") return shot();
    await click("commit");
    await pickTask("聚贤庄");
    assert.equal(
      await run(() => document.querySelector('[data-setting="juXianZhuangPlayTune"]').value),
      "不弹琴",
    );
    await click("dismiss");
    await pickTask("喝茶");
    await click("teaMode:1");
    await click("teaActor:8");
    await layout();
    if (scene === "tea") return shot();
    await click("commit");
    await pickTask("喝茶");
    assert.equal(
      await run(() => document.querySelector(".actorGrid [aria-pressed=true]").textContent),
      "商昊乾",
    );
    await click("teaMode:2");
    await click("teaSlot:2");
    await field("isDrinkTeaWithLearning");
    await click("commit");
    await pickTask("血池");
    const requires = () =>
      run(() => {
        const el = document.querySelector('[data-setting="isJuHunGeBringInBloodPill"]');
        return [el.disabled, el.checked];
      });
    assert.deepEqual(await requires(), [true, false]);
    await field("isJuHunGeUseBloodPill");
    await field("isJuHunGeBringInBloodPill");
    assert.deepEqual(await requires(), [false, true]);
    await field("isJuHunGeUseBloodPill");
    assert.deepEqual(await requires(), [true, false]);
    await click("commit");
    await pickTask("南阳药铺");
    await click("field-alchemyDailyNumber:4");
    await layout();
    await click("commit");
    await pickTask("副本");
    await toggle('[data-dungeon="7"]');
    await toggle("#instanceKey");
    await field("isLiuShiBieYuanSearch");
    await click("commit");
    await pickTask("贝壳");
    await toggle("#pickAll");
    assert.equal(await run(() => Object.keys(editing.t.selected).length), 15);
    await click("dismiss");
    await pickTask("鱼群");
    await toggle("#pickAll");
    assert.equal(await run(() => Object.keys(editing.t.selected).length), 14);
    await click("dismiss");
    await pickTask("木人");
    await toggle("#pickAll");
    assert.equal(
      await run(() => Object.keys(editing.t.selected).length),
      saved.roleInfo?.guild && saved.roleInfo.guild !== "无" ? 7 : 6,
    );
    await click("dismiss");
    await click("view:home");
    const updated = await plan();
    const task = (name) => updated.queue.find((t) => t.name === name);
    assert.equal(updated.key, !saved.key);
    assert.deepEqual(task("刘氏别院").settings, { isLiuShiBieYuanSearch: false });
    assert.equal(task("喝茶").teaActor, 3);
    assert.deepEqual(task("喝茶").settings, { isDrinkTeaWithLearning: false });
    assert.equal(task("南阳药铺").settings.alchemyDailyNumber, 4);
    assert.equal(task("血池").settings, undefined);
    assert.deepEqual(task("聚贤庄").settings, {
      isJuXianZhuangRest: false,
      juXianZhuangPlayTune: "",
      juXianZhuangTryCount: 5,
    });
    await click("start");
    const preview = await run(() => document.querySelector("#modal").innerText);
    assert.match(preview, /聚贤庄.*不弹琴.*最多 5 次.*梅花阵/);
    assert.match(preview, /喝茶.*第 3 位.*无突破时中断/);
    assert.match(preview, /南阳药铺.*第 4 个/);
    await click("dismiss");
  }
  async function checkWeekly() {
    await click("view:grid");
    await input("#search", "");
    await click("filter:周常");
    await checkLibrary();
    assert.equal(await run(() => document.querySelectorAll(".card").length), 1);
    assert.match(await run(() => document.querySelector(".card").innerText), /每周一次/);
    await pickTask("九幽");
    await ready("#modal[open] .weeklyRoute");
    assert.equal(await run(() => document.querySelectorAll(".weeklyRoute li").length), 5);
    assert.equal(await run(() => document.querySelectorAll("#taskMode, #modal select").length), 0);
    assert.match(await run(() => document.querySelector(".weeklyRoute").innerText), /3, 7 → 5, 17/);
    assert.match(
      await run(() => document.querySelector("#modal").innerText),
      /神秘老者[\s\S]*快捷战斗[\s\S]*全选攻击[\s\S]*石门[\s\S]*05:00/,
    );
    assert(
      await run(() => {
        const m = document.querySelector("#modal");
        return m.scrollWidth <= m.clientWidth && m.getBoundingClientRect().bottom <= innerHeight;
      }),
    );
    if (scene === "weekly") return shot();
    await click("commit");
    await click("filter:全部");
    await click("view:home");
    assert.equal(
      await run(() => p().queue.filter((t) => t.name === "九幽" && t.enabled && !t.loop).length),
      1,
    );
    assert.match(await run(() => document.querySelector("#queue").innerText), /每周一次.*快捷战斗.*出口结算/);
    await click("start");
    await ready("#modal[open]");
    assert.match(await run(() => document.querySelector("#modal").innerText), /当前队伍消耗本周挑战机会/);
    await click("dismiss");
    await run(() => {
      (state.cooldowns[Schedule.cooldownKey(p())] ??= {})[Schedule.trial] = Date.now();
      queue();
    });
    assert.match(await run(() => document.querySelector("#queue").innerText), /本周已记录/);
  }
  async function checkDungeons() {
    await click("view:grid");
    await run(() => {
      const f = document.querySelector("#search");
      f.value = "追魂";
      f.dispatchEvent(new Event("input"));
    });
    assert.deepEqual(
      await run(() => [...document.querySelectorAll(".card strong")].map((el) => el.textContent)),
      ["副本"],
    );
    await pickTask("副本");
    const choose = (idx) =>
      wc.executeJavaScript("document.querySelector('[data-dungeon=\"" + idx + "\"]').click()");
    const meter = () => run(() => document.querySelector("#dungeonQuota").innerText);
    await click("clearDungeons");
    assert(await run(() => document.querySelector('#modal [data-do="commit"]').disabled));
    assert.equal(await run(() => document.querySelectorAll("[data-dungeon]").length), 12);
    await choose(6);
    await run(() => document.querySelector('[data-setting="isChangyuSave"]').click());
    await choose(7);
    await choose(11);
    await click("tournament:1");
    await click("more:2");
    assert.match(await meter(), /4 \/ 4 次/);
    assert.equal(await run(() => document.querySelectorAll("[data-dungeon]:disabled").length), 9);
    assert(await run(() => [...document.querySelectorAll('[data-do^="more:"]')].every((el) => el.disabled)));
    assert(await run(() => document.querySelector('[data-setting="isChangyuSave"]').checked));
    assert(
      await run(() => {
        const m = document.querySelector("#modal"),
          left = document.querySelector("#dungeonChoices");
        return (
          m.scrollWidth === m.clientWidth &&
          m.scrollHeight <= m.clientHeight + 1 &&
          left.scrollWidth === left.clientWidth &&
          left.scrollHeight <= left.clientHeight + 1
        );
      }),
    );
    if (scene === "dungeons") return shot();
    await click("fewer:2");
    await choose(0);
    assert.match(await meter(), /4 \/ 4 次/);
    await choose(0);
    await click("more:2");
    await click("commit");
    await click("view:home");
    const titles = await run(() =>
      [...document.querySelectorAll("#queue .row strong")].map((el) => el.textContent),
    );
    assert.equal(titles.filter((t) => t === "副本").length, 1);
    const items = () => run(() => p().queue.filter((t) => def(t.name).family === "副本"));
    const chosen = await items();
    assert.equal(chosen.length, 3);
    assert.equal(chosen.find((t) => t.name === "厂狱").settings.isChangyuSave, true);
    assert.equal(chosen.find((t) => t.name === "武林大会").value, "登峰-2次");
    await run(() => document.querySelector('input[aria-label="副本"]').click());
    await wait(120);
    assert((await items()).every((t) => !t.enabled));
    const idx = await run(() => p().queue.findIndex((t) => def(t.name).family === "副本"));
    await click("edit:" + idx);
    assert(await run(() => !document.querySelector("#dungeonActive").checked));
    assert.match(await meter(), /4 \/ 4 次/);
    await click("commit");
    assert((await items()).every((t) => !t.enabled));
    await click("edit:" + idx);
    await click("clearDungeons");
    await click("dismiss");
    assert.equal((await items()).length, 3);
    await run(() => document.querySelector('input[aria-label="副本"]').click());
    await wait(120);
    await click("start");
    const text = await run(() => document.querySelector("#modal").innerText);
    assert.match(text, /副本已安排 4 \/ 4 次/);
    assert.match(text, /武林大会.*登峰-2次/);
    await click("dismiss");
  }
  async function checkEscort() {
    await click("view:grid");
    await run(() => {
      const q = document.querySelector("#search");
      q.value = "押镖";
      q.dispatchEvent(new Event("input"));
    });
    await run(() =>
      [...document.querySelectorAll(".card")]
        .find((c) => c.querySelector("strong").textContent === "运镖")
        .querySelector(".link")
        .click(),
    );
    await ready('[data-do="escort:self"][aria-pressed="true"]');
    await input('[data-setting="escortMarkUp"]', 90);
    await run(() => document.querySelector('[data-setting="isFastEscort"]').click());
    await click("escort:partner");
    assert(await run(() => document.querySelector("#taskFields").hidden));
    assert.match(await run(() => document.querySelector("#escortMode").innerText), /没有出战标的 90 级/);
    if (scene === "escort") return shot();
    await click("commit");
    await click("view:home");
    assert.match(await run(() => document.querySelector("#queue").innerText), /伙伴运镖/);
    const index = await run(() => p().queue.findIndex((t) => t.name === "运镖"));
    assert.equal(await run(() => p().queue.find((t) => t.name === "运镖").settings), undefined);
    await click("edit:" + index);
    await ready('[data-do="escort:partner"][aria-pressed="true"]');
    await click("escort:self");
    await click("dismiss");
    await click("start");
    assert.match(await run(() => document.querySelector("#modal").innerText), /伙伴运镖/);
    await click("dismiss");
    const resumed = await run(() => {
      const info = { name: "甲", phase: "confirming", until: Date.now() - 600000 };
      const saved = state.checkpoints;
      state.checkpoints = { [p().id]: { escort: info, current: { name: "运镖" } } };
      const notice = reviewNotice();
      event({ type: "start", mode: "resume", scan: "before" });
      event({ type: "progress", name: "运镖", point: "洛阳 33 13", index: 0, total: 1 });
      event({ type: "escort", info: { ...info, phase: "running", until: Date.now() + 300000 } });
      const summary = document.querySelector("#summary").innerText;
      event({ type: "end", checkpoints: saved });
      return { notice, summary };
    });
    assert.match(resumed.notice, /派镖回执.*不会重复派出/);
    assert.match(resumed.summary, /甲.*预计.*后送达/);
    await click("edit:" + index);
    await click("escort:self");
    await input('[data-setting="escortMarkUp"]', 90);
    await input('[data-setting="escortMarkUpExt"]', 50);
    await click("commit");
    assert.deepEqual(await run(() => p().queue.find((t) => t.name === "运镖").settings), {
      escortMarkUp: 90,
      escortMarkUpExt: 50,
    });
    assert.match(await run(() => document.querySelector("#queue").innerText), /亲自运镖/);
  }
  async function checkShop() {
    await click("view:grid");
    const queue = () => run(() => p().queue);
    const baseline = await queue();
    const toggleChamber = () => run(() => document.querySelector("#chamber").click());
    await run(() =>
      [...document.querySelectorAll(".card")]
        .find((c) => c.querySelector("strong").textContent === "购物")
        .querySelector(".link")
        .click(),
    );
    await ready("#pickAll");
    assert.equal(await run(() => document.querySelector("#chamber").checked), false);
    assert.match(await run(() => document.querySelector(".chamberOption").innerText), /商会.*洛阳（31，12）/);
    assert.equal(await run(() => document.querySelectorAll("#points [data-point]").length), 313);
    await run(() =>
      [...document.querySelectorAll("#pickMaps button")]
        .find((el) => el.innerText.startsWith("杭州"))
        .click(),
    );
    await run(() => document.querySelector("#points [data-section]").click());
    assert(await run(() => document.querySelector("#pickAll").indeterminate));
    const n = await run(() => document.querySelectorAll(".picked").length);
    assert(n > 0);
    const estimate = await run(() => document.querySelector("#pointSummary").textContent);
    await toggleChamber();
    assert.equal(
      await run(() => document.querySelector("#pointSummary").textContent),
      estimate + " · 商会货款另计",
    );
    assert(
      await run(() =>
        ["#modal", ".chamberOption", ".pickGrid", "#pickList", "#pickMaps", "#points"].every((s) => {
          const el = document.querySelector(s);
          return el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1;
        }),
      ),
    );
    assert(
      await run(() => {
        const panel = document.querySelector("#modal");
        return (
          panel.scrollHeight <= panel.clientHeight + 1 &&
          document.querySelector("#points").clientHeight >= 150 &&
          document.querySelector("#pointSummary").getBoundingClientRect().right <
            document.querySelector("#modal .buttons button").getBoundingClientRect().left
        );
      }),
    );
    if (scene === "shop") return shot();
    await run(() => {
      const qty = document.querySelector("#points [data-qty]:enabled");
      qty.value = "2";
      qty.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.match(await run(() => document.querySelector(".picked").innerText), /止血散 × 2/);
    await run(() => {
      const el = document.querySelector("#pointSearch");
      el.value = "西湖龙井";
      el.dispatchEvent(new Event("input"));
    });
    assert(await run(() => document.querySelectorAll("#points [data-point]").length > 0));
    await run(() => {
      const el = document.querySelector("#pickAll");
      if (el.checked) el.click();
      el.click();
    });
    assert(await run(() => document.querySelector("#pickAll").checked));
    assert.match(
      await run(() => document.querySelector("#pickMaps .chosen small").innerText),
      /^1\s*\/\s*1$/,
    );
    await run(() => {
      const el = document.querySelector("#pointSearch");
      el.value = "";
      el.dispatchEvent(new Event("input"));
    });
    assert((await run(() => document.querySelectorAll(".picked").length)) >= n);
    const scrolled = await run(() => {
      const rows = document.querySelector("#points");
      rows.scrollTop = 450;
      return rows.scrollTop;
    });
    await run(() => document.querySelector("#pickAll").click());
    assert(await run(() => document.querySelector("#pickAll").checked));
    assert.equal(await run(() => document.querySelector("#points").scrollTop), scrolled);
    assert.equal(await run(() => document.querySelector("#points [data-qty]").value), "2");
    await run(() => document.querySelector(".picked button").click());
    assert(await run(() => document.querySelector("#pickAll").indeterminate));
    await click("reset");
    assert.equal(await run(() => document.querySelectorAll(".picked").length), 0);
    assert(await run(() => document.querySelector("#chamber").checked));
    assert.doesNotMatch(await run(() => document.querySelector("#pointSummary").innerText), /预计/);
    await click("dismiss");
    assert.deepEqual(await queue(), baseline);

    // A warehouse pickup needs no products. Its direct task card edits the same row.
    await pickTask("购物");
    assert(await run(() => document.querySelector('#modal [data-do="commit"]').disabled));
    await toggleChamber();
    await click("commit");
    assert.deepEqual(await queue(), [...baseline, { name: "商会", enabled: true }]);
    await pickTask("商会");
    assert.match(
      await run(() => document.querySelector("#modal").innerText),
      /商会自动支付整批银两货款.*不下新订单/,
    );
    assert.equal(await run(() => document.querySelectorAll("#taskMode, #pickAll").length), 0);
    await click("remove:" + baseline.length);
    assert.deepEqual(await queue(), baseline);

    // Both selections are independent tasks. Reopening must not duplicate either one.
    await pickTask("购物");
    await run(() => document.querySelector("#points [data-point]").click());
    await toggleChamber();
    await click("commit");
    const combined = await queue();
    assert.deepEqual(
      combined.map((t) => t.name),
      [...baseline.map((t) => t.name), "购物", "商会"],
    );
    const shopping = combined[baseline.length];
    assert.equal(Object.keys(shopping.selected).length, 1);
    assert(combined.slice(-2).every((t) => t.enabled && !t.loop));
    await pickTask("购物");
    assert(await run(() => document.querySelector("#chamber").checked));
    await toggleChamber();
    await click("reset");
    await click("dismiss");
    assert.deepEqual(await queue(), combined);
    await click("view:home");
    await click("start");
    const text = await run(() => document.querySelector("#modal").innerText);
    assert.match(text, /购物 · 1 项明细 · 全单预计.*两/);
    assert.match(text, /商会 · 洛阳（31，12） · 商会驻使 · 付款提货/);
    assert.match(text, /商会自动支付整批银两货款，费用另计/);
    assert.match(text, /按清单自动支付银两，不使用元宝/);
    assert.doesNotMatch(text, /逐笔确认|商会需在场/);
    await click("dismiss");

    // Restore the ordinary list after an empty edit, and preserve disabled state and order.
    await run(() => document.querySelector('#queue [aria-label="购物"]').click());
    await click("edit:" + baseline.length);
    await click("reset");
    await toggleChamber();
    assert.match(await run(() => document.querySelector("#pointSummary").textContent), /保留原购物清单/);
    await click("commit");
    const disabled = [...baseline, { ...shopping, enabled: false }, { name: "商会", enabled: false }];
    assert.deepEqual(await queue(), disabled);
    await click("edit:" + baseline.length);
    assert.equal(await run(() => document.querySelector("#chamber").checked), false);
    await click("commit");
    assert.deepEqual(await queue(), disabled);
    await click("edit:" + baseline.length);
    await toggleChamber();
    await click("commit");
    const persisted = await run(async () => {
      const { state } = await window.desk.request("init");
      return state.profiles.find((plan) => plan.id === state.active).queue;
    });
    assert.deepEqual(persisted, [
      ...baseline,
      { ...shopping, enabled: false },
      { name: "商会", enabled: true },
    ]);
    await click("remove:" + baseline.length);
    assert.deepEqual(await queue(), [...baseline, { name: "商会", enabled: true }]);
    await click("remove:" + baseline.length);
    assert.deepEqual(await queue(), baseline);
  }
  async function checkQueueScroll() {
    await run(async () => {
      const info = await window.desk.request("init");
      const { profiles, active } = info.state;
      const current = profiles.find((x) => x.id === active);
      current.scheduled = false;
      current.queue = info.tasks
        .filter((x) => !x.reason && !x.family && !x.points.length)
        .slice(0, 20)
        .map((x) => ({ name: x.name, enabled: false, loop: !!x.repeatable }));
      await window.desk.request("save", { profiles, active });
      take(await window.desk.request("init"));
    });
    await ready("#queueAll");
    const before = await run(() => {
      const q = document.querySelector("#queue");
      q.scrollTop = q.scrollHeight - 12;
      return q.scrollTop;
    });
    assert(before > 0);
    for (let i = 0; i < 2; i++) {
      await run(() => [...document.querySelectorAll("#queue [data-toggle]")].at(-2).click());
      await wait(120);
      assert.equal(await run(() => document.querySelector("#queue").scrollTop), before);
      assert.equal(await run(() => document.querySelector("#queueAll").indeterminate), i === 0);
    }
    await run(() => document.querySelector("#queueAll").click());
    await wait(150);
    assert(await run(() => [...document.querySelectorAll("#queue [data-toggle]")].every((el) => el.checked)));
    assert.equal(await run(() => document.querySelector("#queue").scrollTop), before);
    await run(() => document.querySelector("#queueAll").click());
    await wait(150);
    assert(
      await run(() => [...document.querySelectorAll("#queue [data-toggle]")].every((el) => !el.checked)),
    );
    await run(() => document.querySelector('[data-bulk="loop"]').click());
    await wait(120);
    assert(await run(() => p().queue.some((t) => t.loop) && p().queue.every((t) => t.enabled === t.loop)));
    assert(await run(() => document.querySelector("#queueAll").indeterminate));
    await run(() => document.querySelector('[data-bulk="once"]').click());
    await wait(120);
    assert(await run(() => document.querySelector("#queueAll").checked));
    assert.equal(await run(() => document.querySelector("#queue").scrollTop), before);
  }
  async function shot() {
    if (scene === "smoke" && process.env.YANYU_CAPTURE !== "1") return;
    await run(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => img.decode()));
      for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
    });
    // The hidden compositor may still be showing the previous tab. Request
    // a frame after the final interaction before reading the scene.
    await wc.capturePage().catch((e) => {
      if (!/UnknownVizError/.test(e.message)) throw e;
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
  if (["puppet", "hunt"].includes(scene)) return checkTraining();
  if (["travel", "formations", "trial", "tea"].includes(scene)) return checkOptions();
  if (scene === "dungeons") return checkDungeons();
  if (scene === "weekly") return checkWeekly();
  if (scene === "vitals") return checkVitals();
  if (scene === "escort") return checkEscort();
  if (scene === "shop") return checkShop();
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
  if (scene === "smoke") {
    await shot();
    await ready('#device [data-do="discover"]:enabled');
    await run(() => choosePlayer([{ name: "MuMu安卓设备-1", port: 16416, version: "15.0" }]));
    await ready('#modal[open] [data-do="port:16416"]');
    await click("port:16416");
    assert.match(await run(() => document.querySelector("#device").innerText), /:16416/);
    const actions = await run(() =>
      [...document.querySelectorAll(".deviceActions button")].map((el) => ({
        label: el.innerText.trim(),
        fits: el.scrollWidth <= el.clientWidth + 1,
      })),
    );
    assert.deepEqual(
      actions.map((x) => x.label),
      ["启动游戏", "识别角色", "只读定位"],
    );
    assert(actions.every((x) => x.fits));
    await click("launch");
    assert.match(await run(() => document.querySelector("#toast").textContent), /离线检查不会启动模拟器/);
    await ready('[data-do="launch"]:enabled');
  }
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
  assert.equal(await run(() => document.querySelectorAll(".card").length), 62);
  await checkLibrary();
  await click("cadence:loop");
  assert.equal(await run(() => document.querySelectorAll(".card").length), 26);
  assert.equal(await run(() => document.querySelectorAll(".card .singleLabel").length), 0);
  await click("cadence:once");
  assert.equal(await run(() => document.querySelectorAll(".card").length), 36);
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
  await checkShop();
  await checkVitals();
  await checkEscort();
  await checkTraining();
  await checkOptions();
  await checkDungeons();
  await checkWeekly();
  await checkQueueScroll();
  console.log("PASS desktop");
};
