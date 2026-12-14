const $ = (s) => document.querySelector(s);
const paths = {
  energy: "M13 2 4 14h7l-1 8 10-13h-8z",
  silver: "M3 7c0-5 18-5 18 0s-18 5-18 0v10c0 5 18 5 18 0V7M3 12c0 5 18 5 18 0",
  gold: "M2 9q10 5 20 0l-4 9H6zM7 10a5 5 0 0 1 10 0",
  home: "M4 5h16v15H4zM8 3v4m8-4v4M4 10h16M8 15l2 2 5-4",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  log: "M5 4h14v16H5zM9 8h6M9 12h6M9 16h4",
  tune: "M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z",
  right: "m9 6 6 6-6 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  device: "M3 4h18v13H3zM8 21h8m-4-4v4",
  play: "M7 4l12 8-12 8z",
  plus: "M5 12h14M12 5v14",
  close: "M5 5l14 14M19 5 5 19",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  map: "M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  leaf: "M20 3C19 7 3 3 4 14c1 8 19 10 16-11zM3 21 15 10",
  bag: "M5 8h14l2 13H3zM9 10V6a3 3 0 1 1 6 0v4",
  check: "M4 12l5 5L20 6",
  mount: "M2 19l8-14 5 9 3-6 5 11zM7 11l3 2 3-2",
  edit: "M5 15 17 3l4 4L9 19l-5 1zM14 6l4 4",
  moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12",
  pause: "M8 5v14M16 5v14",
  stop: "M5 5h14v14H5z",
  refresh: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0",
};
const icon = (k) =>
  k
    ? '<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[k] +
      '"/></svg>'
    : "";
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll(">", "&gt;");
const btn = (cmd, text, k = "", cls = "", attrs = "") =>
  '<button data-do="' + esc(cmd) + '" class="' + cls + '" ' + attrs + ">" + icon(k) + esc(text) + "</button>";
const tool = (cmd, k, label) => btn(cmd, "", k, "plain", 'title="' + label + '" aria-label="' + label + '"');
const tag = (text, cls = "") => '<span class="tag ' + cls + '">' + esc(text) + "</span>";
const options = (items, active) =>
  items.map((x) => "<option " + (x === active ? "selected" : "") + ">" + esc(x) + "</option>").join("");
const checked = (b) => (b ? "checked" : "");
const request = window.desk.request;
let state,
  tasks = [],
  travelFields = [],
  problem,
  view = "home",
  group = "全部",
  cadence = "all",
  cycling = false,
  waiting = "",
  query = "",
  run = false,
  launchText = "",
  paused = false,
  status = {},
  locationInfo,
  frame,
  vitals,
  escort,
  toastTimer,
  ask = false,
  activeName,
  scanText = "",
  scanOrigin = "",
  discovery = 0;
const sections = { home: "今日行程", grid: "任务库", log: "运行记录", tune: "方案设置" };
const p = () => state.profiles.find((x) => x.id === state.active);
const def = (name) => tasks.find((d) => d.name === name);
const enabled = () =>
  p()
    .queue.filter((t) => t.enabled !== false)
    .sort((a, b) => Number(!!a.loop) - Number(!!b.loop));
const clockText = (ms) => {
  const d = new Date(ms);
  return (
    (d.toDateString() === new Date().toDateString() ? "" : "明天 ") +
    d.toLocaleTimeString("zh-CN", { hour12: false })
  );
};
function queueBlocks(q = p().queue) {
  const blocks = new Map();
  q.forEach((t, i) => {
    const d = def(t.name);
    const name = d?.family || t.name;
    const key = JSON.stringify([name, !!t.loop]);
    if (!blocks.has(key)) blocks.set(key, { name, i, d, loop: !!t.loop, ids: [] });
    blocks.get(key).ids.push(i);
  });
  return [...blocks.values()].sort((a, b) => Number(a.loop) - Number(b.loop));
}
function blockFor(index) {
  return queueBlocks().find((b) => b.ids.includes(index));
}
function nextTo(index, delta) {
  const list = queueBlocks();
  const from = list.findIndex((b) => b.ids.includes(index)),
    to = from + delta;
  if (from < 0 || list[from].loop !== list[to]?.loop) return;
  [list[from], list[to]] = [list[to], list[from]];
  const q = p().queue;
  p().queue = list.flatMap((b) => b.ids.map((i) => q[i]));
}
function blockStatus(names) {
  const states = names.map((name) => status[name]);
  const active = states.find((s) => ["current", "error", "stop"].includes(s?.state));
  if (active || names.length === 1) return active || states[0];
  const waiting = states.filter((s) => s?.state === "waiting").sort((a, b) => a.next - b.next)[0];
  if (waiting) return waiting;
  const done = states.filter(Boolean).length;
  if (!done) return;
  return {
    state: done < names.length ? "partial" : states.every((s) => s?.state === "skip") ? "skip" : "done",
    text: "已处理 " + done + " / " + names.length + " 项",
  };
}
const modal = $("#modal");
function notify(text) {
  if (modal.open) {
    let warn =
      modal.querySelector(".notice") ||
      modal.insertBefore(document.createElement("p"), modal.lastElementChild);
    warn.className = "notice";
    warn.textContent = text;
    return;
  }
  clearTimeout(toastTimer);
  $("#toast").textContent = text;
  $("#toast").style.display = "block";
  toastTimer = setTimeout(() => ($("#toast").style.display = "none"), 3200);
}
function show(title, body, actions, wide = false, tools = "") {
  modal.className = wide ? "wide" : "";
  modal.innerHTML =
    '<div class="bar"><h2>' +
    esc(title) +
    "</h2>" +
    tools +
    (ask ? "" : tool("dismiss", "close", "关闭")) +
    "</div>" +
    body +
    '<div class="buttons">' +
    actions +
    "</div>";
  if (!modal.open) modal.showModal();
}
function hide() {
  modal.close();
  ask = false;
}
modal.addEventListener("cancel", (e) => {
  if (ask) e.preventDefault();
});
function take(info) {
  ({ state, tasks, travelFields = [], problem } = info);
  render();
}
async function save() {
  try {
    await request("save", {
      profiles: state.profiles,
      active: state.active,
      accepted: state.accepted,
    });
  } catch (err) {
    if (!run) take(await request("init"));
    throw err;
  }
}
function tile(d) {
  let key = "home",
    klass = "";
  if (d.group === "诊断") {
    key = d.name === "定位检查" ? "pin" : "map";
    klass = "c";
  } else if (["采集资源", "航海"].includes(d.group)) {
    key = "leaf";
  } else if (["购物", "商会", "收取资源"].includes(d.name)) {
    key = "bag";
    klass = "b";
  } else if (["副本", "野外首领", "挑战", "势力"].includes(d.group)) {
    key = "mount";
    klass = "d";
  } else {
    key = "moon";
    klass = "b";
  }
  return '<span class="tile ' + klass + '">' + icon(key) + "</span>";
}
function detail(t, d) {
  return [baseDetail(t, d), ...fieldSummary(t, d)].filter(Boolean).join(" · ");
}
function trialRecorded() {
  return Schedule.attempted(state.cooldowns?.[Schedule.cooldownKey(p())]);
}
function baseDetail(t, d) {
  if (d.weekly) return (trialRecorded() ? "本周已记录" : "每周一次") + " · 快捷战斗 · 全选攻击 · 出口结算";
  if (d.hunt || d.training) return taskTrainingDetail(t, d);
  if (t.name === "运镖")
    return t.escortMode === "partner"
      ? "伙伴运镖 · 空闲 90 级 · 约 5 分钟后领银"
      : "亲自运镖 · 洛阳 · shute 原路线";
  if (t.name === "采集") {
    const order = routeOrder(t);
    if (!order.length) return "选择资源点并排好顺序";
    const points = order.map((i) => d.points[i]).filter(Boolean);
    const cities = [...new Set(points.map((x) => x.map))];
    return (
      (cities.length === 1 ? cities[0] : cities.length + " 张地图") +
      " · " +
      points.map((x) => x.item).join(" → ")
    );
  }
  if (t.name === "定位检查") return "只读识别地图与坐标";
  if (t.name === "世界地图巡检") return "打开世界地图后返回";
  if (t.name === "商会") return "洛阳（31，12） · 商会驻使 · 付款提货";
  if (t.name === "收取资源") return "傀儡收取 · 需手动确认";
  const text = d.points.length ? pointCountText(t, d) : d.map;
  return [text, t.value ?? d.options[0], d.cd ? "冷却 " + d.cd : d.time].filter(Boolean).join("  ·  ");
}
function header() {
  $("#heading").textContent = sections[view];
  $("#nav").innerHTML = Object.entries(sections)
    .map(([k, name]) => btn("view:" + k, name, k, k === view ? "active" : ""))
    .join("");
  $("#profiles").innerHTML =
    icon("user") +
    '<select aria-label="切换方案" id="profile" ' +
    (run || launchText ? "disabled" : "") +
    ">" +
    state.profiles
      .map(
        (x) =>
          '<option value="' +
          x.id +
          '" ' +
          (x.id === state.active ? "selected" : "") +
          ">" +
          esc(x.name) +
          "</option>",
      )
      .join("") +
    "</select>" +
    (run && view !== "home"
      ? btn("stop", "停止执行", "stop", "stop")
      : btn("new", "新方案", "plus", "", run || launchText ? "disabled" : ""));
  $("#schedule").innerHTML = btn(
    "view:tune",
    p().scheduled ? "每天 " + p().at : "未启用定时",
    "clock",
    "plain",
  );
}
function render() {
  header();
  if (problem) {
    $("#content").innerHTML =
      '<div class="panel empty"><h2>载入任务数据</h2><p>' +
      esc(problem) +
      "</p><br>" +
      btn("import", "选择 .zjs 文件", "plus", "primary") +
      "</div>";
    return;
  }
  if (view === "home") home();
  if (view === "grid") library();
  if (view === "tune") settings();
  if (view === "log") {
    $("#content").innerHTML =
      '<section class="panel fill"><div class="bar"><h2>最近 250 条</h2>' +
      btn("clear", "清空记录", "", "plain", run ? "disabled" : "") +
      '</div><div class="log scroll" id="log"></div></section>';
    logs();
  }
}
function travelSummary(a) {
  const r = a.roleInfo || {};
  return [
    a.ticket ? "优先使用马车票" : "不用马车票",
    a.carter ? "允许花银两乘车（跨 " + (a.travel?.carterThroughCount ?? 2) + " 图起）" : "不花银两乘车",
    a.useJump === false ? "不使用轻功" : a.autoRole !== false ? "自动识别轻功" : r.jump || "不使用轻功",
  ].join(" · ");
}
function roleLabel(info) {
  return [
    info.guild === "无" ? "未入门派" : info.guild,
    "激发 " + (info.jump || "未激发"),
    "备用 " + (info.standby || "未设置"),
  ].join(" · ");
}
function basicsBar() {
  const a = p();
  const item = (name, value) =>
    '<span class="travelItem' +
    (value ? " on" : "") +
    '">' +
    name +
    "<b>" +
    esc(value === true ? "开" : value || "关") +
    "</b></span>";
  return (
    '<button type="button" class="panel basicsBar" data-do="basics" aria-haspopup="dialog" title="' +
    esc(travelSummary(a) + (a.roleInfo ? " · " + roleLabel(a.roleInfo) : "")) +
    '" ' +
    (run ? "disabled" : "") +
    "><strong>" +
    icon("tune") +
    "基础设置</strong>" +
    item("马车票", !!a.ticket) +
    item("银两乘车", !!a.carter) +
    item("轻功", a.useJump === false ? false : a.roleInfo?.jump || (a.autoRole !== false ? "自动" : false)) +
    icon("right") +
    "</button>"
  );
}
function home() {
  const date = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" }).format(
    new Date(),
  );
  $("#content").innerHTML =
    '<div class="home"><div class="column"><section class="hero"><div class="sub">' +
    esc(date) +
    "　/　" +
    esc(p().role) +
    (p().roleInfo ? "　/　" + esc(p().roleInfo.guild === "无" ? "未入门派" : p().roleInfo.guild) : "") +
    "</div><h2>" +
    esc(p().name) +
    '</h2><div class="title" id="summary"></div></section>' +
    basicsBar() +
    '<section class="panel fill"><div class="bar queueBar"><div class="title"><h2>执行队列</h2><div id="phaseJump"></div></div><label class="checkAll"><input type="checkbox" id="queueAll" data-bulk="all">全选</label>' +
    btn("view:grid", "添加任务", "plus", "link", run ? "disabled" : "") +
    '</div><div class="queue scroll" id="queue"></div><div class="progress"><div id="meter"></div></div><div id="controls" class="footer"></div></section></div>' +
    '<div class="column"><section class="panel device" id="device"></section><section class="panel fill"><div class="bar"><h2>运行动态</h2>' +
    btn("view:log", "全部记录", "", "link") +
    '</div><div class="log scroll" id="log"></div></section></div></div>';
  queue();
  device();
  logs();
}
function selectionBox(el, count, total, locked = false) {
  if (!el) return;
  el.checked = total > 0 && count === total;
  el.indeterminate = count > 0 && count < total;
  el.disabled = locked || !total;
}
function queue() {
  if (!$("#queue")) return;
  const top = $("#queue").scrollTop;
  const list = enabled(),
    once = list.filter((t) => !t.loop),
    loops = list.length - once.length,
    done = once.filter((x) => ["done", "skip"].includes(status[x.name]?.state)).length;
  const pending = !run && state.checkpoints[p().id];
  const checks = Object.values(pending?.review || {}).flat().length;
  const current = pending?.current;
  const pausedAt = current
    ? current.name + " · " + (current.index + 1) + "/" + current.total
    : "有未完成的行程";
  $("#summary").innerHTML =
    (pending
      ? tag("待继续", "warn")
      : tag(
          run
            ? paused
              ? "已暂停"
              : scanText
                ? "识别角色"
                : cycling
                  ? waiting
                    ? "冷却中"
                    : "循环中"
                  : "执行中"
            : "已选 " + list.length + " 项",
        )) +
    '<span class="sub">' +
    (pending
      ? esc(pausedAt) + (checks ? " · 待核对 " + checks + " 笔" : "")
      : run
        ? scanText
          ? esc(scanText)
          : cycling
            ? esc(waiting || (activeName ? "正在执行 · " + activeName : "循环任务准备中"))
            : escort
              ? '<span id="escortStatus">' + esc(escortText()) + "</span>"
              : done + " / " + once.length + " 项已处理"
        : p().scheduled
          ? "每日 " + esc(p().at)
          : loops
            ? "一次性 " + once.length + " 项 · 循环 " + loops + " 项"
            : "手动启动") +
    "</span>";
  $("#meter").style.width = (cycling ? 100 : once.length ? (100 * done) / once.length : 0) + "%";
  const q = p().queue;
  const blocks = queueBlocks();
  $("#phaseJump").innerHTML =
    blocks.some((b) => b.loop) && blocks.some((b) => !b.loop)
      ? btn("phase:once", "一次性", "check", "link", 'title="跳到一次性任务"') +
        btn("phase:loop", "循环", "refresh", "link", 'title="跳到循环任务"')
      : "";
  $("#queue").innerHTML =
    blocks
      .map(({ d, name, i, ids, loop }, pos) => {
        if (!d) return "";
        const t = q[i],
          names = ids.filter((j) => q[j].enabled !== false).map((j) => q[j].name);
        const s = blockStatus(names);
        const first = blocks[pos - 1]?.loop !== loop;
        const title = loop ? "循环任务" : "一次性任务";
        const caption =
          d.family === "副本"
            ? dungeonCaption(ids.map((j) => q[j]))
            : d.family
              ? ids
                  .map((j) => q[j].name + (q[j].enabled === false && names.length ? "（关）" : ""))
                  .join("、")
              : detail(t, d);
        return (
          (first
            ? '<div class="phase ' +
              (loop ? "repeat" : "") +
              '">' +
              icon(loop ? "refresh" : "check") +
              "<b>" +
              title +
              "</b><small>" +
              (loop
                ? "按冷却执行，直至停止"
                : blocks.some((b) => b.d?.weekly)
                  ? "按顺序执行，周常每周一次"
                  : "每次行程执行一遍") +
              "</small>" +
              (blocks[0].loop !== blocks.at(-1).loop
                ? '<label class="checkAll"><input type="checkbox" data-bulk="' +
                  (loop ? "loop" : "once") +
                  '">本组全选</label>'
                : "") +
              "</div>"
            : "") +
          '<div class="row ' +
          (s?.state === "current" ? "current" : "") +
          '"><input type="checkbox" aria-label="' +
          esc(name) +
          '" data-toggle="' +
          i +
          '" ' +
          checked(names.length > 0) +
          " " +
          (run ? "disabled" : "") +
          ">" +
          tile(d) +
          '<div class="details" data-do="edit:' +
          i +
          '"><strong>' +
          esc(name) +
          "</strong><small>" +
          esc(s?.text || caption) +
          "</small></div>" +
          (s
            ? tag(
                {
                  done: "已完成",
                  skip: "已跳过",
                  error: "异常",
                  current: paused ? "已暂停" : "执行中",
                  stop: "已停止",
                  partial: "处理中",
                  waiting: "待循环",
                }[s.state],
                s.state === "error" ? "error" : s.state === "skip" ? "warn" : "",
              )
            : "") +
          (run
            ? ""
            : (t.name === "采集" && !s ? btn("edit:" + i, "编辑路线", "", "link routeLink") : "") +
              '<div class="tools">' +
              (!first ? tool("up:" + i, "up", "上移") : "") +
              (blocks[pos + 1]?.loop === loop ? tool("down:" + i, "down", "下移") : "") +
              tool("edit:" + i, "tune", "任务设置") +
              tool("remove:" + i, "close", "移出队列") +
              "</div>") +
          "</div>"
        );
      })
      .join("") ||
    '<div class="empty">还没有安排任务<br>' + btn("view:grid", "去任务库挑选", "plus", "link") + "</div>";
  selectionBox($("#queueAll"), list.length, q.length, run);
  for (const key of ["once", "loop"]) {
    const subset = q.filter((t) => !!t.loop === (key === "loop"));
    selectionBox(
      $('[data-bulk="' + key + '"]'),
      subset.filter((t) => t.enabled !== false).length,
      subset.length,
      run,
    );
  }
  for (const b of blocks)
    if (b.ids.length > 1)
      selectionBox(
        $('[data-toggle="' + b.i + '"]'),
        b.ids.filter((i) => q[i].enabled !== false).length,
        b.ids.length,
        run,
      );
  $("#queue").scrollTop = top;
  $("#controls").innerHTML = run
    ? btn(paused ? "continue" : "pause", paused ? "继续执行" : "暂停", paused ? "play" : "pause", "primary") +
      (scanText || escort
        ? ""
        : btn("skip", cycling ? "移出本次循环" : "跳过当前", "", "", activeName ? "" : "disabled")) +
      btn("stop", "停止", "stop", "stop")
    : launchText
      ? btn("start", "等待游戏启动", "clock", "primary", "disabled")
      : state.checkpoints[p().id]
        ? btn("discard", "放弃断点", "close") + btn("retry", "断点继续", "refresh", "primary")
        : btn(
            "start",
            "开始执行" + (list.length ? "  ·  " + list.length + " 项" : ""),
            "play",
            "primary",
            list.length ? "" : "disabled",
          );
}
function escortText() {
  const left = Math.max(0, Math.ceil((escort.until - Date.now()) / 1000));
  const time = Math.floor(left / 60) + " 分 " + String(left % 60).padStart(2, "0") + " 秒";
  const stages = {
    confirming: "正在确认派出",
    running: left ? "预计 " + time + " 后送达" : "正在核对送达",
    claiming: "正在领银",
    done: "已领银",
  };
  return escort.name + " · " + stages[escort.phase];
}
function sameRole(sample) {
  const a = p();
  return (
    sample &&
    sample.id === a.id &&
    sample.role === a.role &&
    sample.port === a.port &&
    sample.channel === a.channel
  );
}
function recovery(energy, now = Date.now()) {
  if (!energy) return "等待读取体力";
  if (energy.current >= energy.max) return "体力已满";
  const min = Math.max(0, Math.ceil((energy.until - now) / 60000));
  return min ? "约 " + Math.floor(min / 60) + " 小时 " + (min % 60) + " 分钟回满" : "预计已回满";
}
function updateVitals(e) {
  if (!sameRole(e)) return;
  const energy = e.values.energy,
    old = sameRole(vitals) && vitals.values.energy;
  if (energy && energy.current < energy.max)
    energy.until =
      old?.current === energy.current && old.max === energy.max && old.until > e.at
        ? old.until
        : e.at + (energy.max - energy.current) * 240000;
  vitals = e;
  renderVitals();
}
function renderVitals() {
  const root = $("#vitals");
  if (!root) return;
  const sample = sameRole(vitals) ? vitals : null;
  const { energy, silver, ingots } = sample?.values || {};
  const cell = (key, label, value) =>
    "<div><small>" + icon(key) + label + "</small><strong>" + value + "</strong></div>";
  root.innerHTML =
    cell(
      "energy",
      "体力",
      energy ? esc(energy.current) + "<span> / " + esc(energy.max) + "</span>" : "— / —",
    ) +
    cell(
      "silver",
      "银两",
      silver ? esc(silver).replace(/[两文]/g, (unit) => "<span>" + unit + "</span>") : "—",
    ) +
    cell("gold", "元宝", esc(ingots ?? "—")) +
    '<small class="recovery"><span id="recoveryText" title="体力低于上限时，按每 4 分钟恢复 1 点估算">' +
    recovery(energy) +
    "</span><span>" +
    (sample
      ? "上次读取 " + new Date(sample.at).toLocaleTimeString("zh-CN", { hour12: false })
      : "可点只读定位刷新") +
    "</span></small>";
}
function refreshTimes() {
  if (escort && $("#escortStatus")) $("#escortStatus").textContent = escortText();
  if (state && sameRole(vitals) && $("#recoveryText"))
    $("#recoveryText").textContent = recovery(vitals.values.energy);
}
window.setInterval?.(refreshTimes, 1000);
function choosePlayer(list) {
  if (!list.length) return notify("未找到 MuMu 实例，可在方案设置中手动填写端口");
  const current = list.filter((x) => x.port === p().port);
  const hint =
    current.length === 1
      ? "当前方案使用端口 " + p().port
      : "端口 " + p().port + " 无法匹配唯一实例，请重新选择。";
  show(
    "选择 MuMu 实例",
    "<p>" +
      hint +
      "</p>" +
      list
        .map((x) => {
          const duplicate = list.filter((row) => row.port === x.port).length > 1;
          return (
            '<div class="field"><span>' +
            esc(x.name) +
            (x.version ? " · 安卓 " + esc(x.version) : "") +
            (x.ready === false ? (x.running ? " · 启动中" : " · 未启动") : "") +
            "</span>" +
            (duplicate
              ? tag("端口冲突 " + x.port, "idle")
              : x.port === p().port
                ? tag("当前 " + x.port)
                : btn("port:" + x.port, "端口 " + x.port, "device")) +
            "</div>"
          );
        })
        .join(""),
    "",
  );
}
function device() {
  if (!$("#device")) return;
  const loc = locationInfo;
  const busy = run || launchText;
  const label = launchText ? "启动中" : frame ? (run ? "接收画面" : "上次画面") : run ? "连接中" : "未连接";
  $("#device").innerHTML =
    '<div class="bar"><div class="title"><h2><button class="player" data-do="discover" title="切换 MuMu 实例" ' +
    (busy ? "disabled" : "") +
    ">MuMu" +
    icon("down") +
    "</button></h2><small>:" +
    p().port +
    " · " +
    esc(p().channel === "TapTap" ? "TapTap" : "yuedong") +
    "</small></div>" +
    tag(label, frame || busy ? "" : "idle") +
    "</div>" +
    '<div class="preview" aria-live="polite">' +
    (launchText
      ? icon("refresh") + "<strong>" + esc(launchText) + "</strong><small>自动进入当前选区的已选角色</small>"
      : frame
        ? '<img alt="上次采集的画面" data-do="photo" title="' +
          frame.width +
          " × " +
          frame.height +
          '" src="' +
          frame.url +
          '">' +
          (loc?.ok
            ? '<span class="mapLocation">' + esc(loc.map + " (" + loc.x + ", " + loc.y + ")") + "</span>"
            : "")
        : run
          ? icon("refresh") + "<strong>正在连接 MuMu</strong><small>请保持角色停在游戏主界面</small>"
          : icon("device") +
            "<strong>等待游戏画面</strong><small>点击「启动游戏」即可打开 MuMu 和烟雨江湖</small>") +
    "</div>" +
    '<section id="vitals" aria-label="角色状态"></section><div class="bar"><div class="deviceActions">' +
    (launchText
      ? btn("cancelLaunch", "停止等待", "stop", "", 'title="停止等待，保留已打开的窗口"')
      : btn(
          "launch",
          "启动游戏",
          "play",
          "",
          run ? "disabled" : 'title="打开 MuMu 和烟雨江湖，自动进入已选角色"',
        )) +
    btn(
      "recognize",
      "识别角色",
      "user",
      "",
      busy ? "disabled" : 'title="打开主角面板，读取门派、激发和备用轻功"',
    ) +
    btn("inspect", "只读定位", "pin", "", busy ? "disabled" : "") +
    "</div></div>";
  renderVitals();
}
function logs() {
  if (!$("#log")) return;
  $("#log").innerHTML =
    state.history
      .slice(0, view === "log" ? 250 : 35)
      .map(
        (x) =>
          '<div class="entry ' +
          esc(x.level) +
          '"><time>' +
          esc(
            new Date(x.time).toLocaleTimeString("zh-CN", {
              hour12: false,
              ...(view === "log" ? { month: "2-digit", day: "2-digit" } : {}),
            }),
          ) +
          "</time><span>" +
          esc(x.text) +
          "</span></div>",
      )
      .join("") ||
    '<div class="empty">' + icon("log") + "暂无运行记录<br>定位结果和每项任务的进度将显示在这里</div>";
}
function library() {
  const cats = ["全部", ...new Set(tasks.filter((t) => !t.reason).map((d) => d.group)), "不可用"];
  $("#content").innerHTML =
    '<div class="bar" style="padding:0 0 14px"><input class="search" id="search" type="search" placeholder="搜索任务、地图或关键词" value="' +
    esc(query) +
    '">' +
    '<div class="segments" aria-label="筛选执行方式">' +
    [
      ["all", "全部方式"],
      ["once", "仅一次"],
      ["loop", "可循环"],
    ]
      .map(([key, text]) =>
        btn(
          "cadence:" + key,
          text,
          "",
          key === cadence ? "selected" : "",
          'aria-pressed="' + (key === cadence) + '"',
        ),
      )
      .join("") +
    "</div>" +
    btn("view:home", "查看队列  ·  " + queueBlocks().length + " 组", "home") +
    '</div><div class="filters">' +
    cats.map((x) => btn("filter:" + x, x, "", group === x ? "active" : "")).join("") +
    '</div><div class="library scroll" id="items"></div>';
  $("#search").oninput = (e) => {
    query = e.target.value;
    cards();
  };
  cards();
}
function cards() {
  const seen = new Set();
  $("#items").innerHTML =
    tasks
      .map((d, i) => {
        if (group === "不可用" ? !d.reason : d.reason || (group !== "全部" && group !== d.group)) return "";
        if (cadence !== "all" && (cadence === "loop") !== !!d.repeatable) return "";
        if (d.family && seen.has(d.family)) return "";
        if (d.family) seen.add(d.family);
        const members = d.family ? tasks.filter((x) => x.family === d.family) : [d];
        const names = members.map((x) => x.name);
        const cds = [...new Set(members.map((x) => x.cd))];
        const caption =
          d.family === "副本"
            ? "勾选副本并分配每日 4 次机会，可设置难度、水牢和钥匙。"
            : d.family
              ? names.join("、")
              : d.desc || d.name;
        const places =
          d.family === "副本"
            ? members.length + " 项可选 · 每日 4 次"
            : d.family
              ? members.length + " 处可选"
              : d.name === "采集"
                ? new Set(d.points.map((x) => x.item)).size + " 种材料"
                : d.points.length
                  ? d.points.length + " 项可选"
                  : d.map;
        if (
          ![
            d.family,
            d.group,
            ...members.flatMap((x) => [x.name, x.map, x.desc]),
            ...d.points.map((x) => [x.map, x.site, x.item].join(" ")),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim())
        )
          return "";
        const j = p().queue.findIndex((t) => names.includes(t.name));
        return (
          '<section class="panel card ' +
          (j >= 0 ? "chosen" : "") +
          '"><div class="title">' +
          tile(d) +
          '<div class="details"><strong>' +
          esc(d.family || d.name) +
          "</strong><small>" +
          esc([d.group, places, d.time].filter(Boolean).join(" · ")) +
          "</small></div></div><p>" +
          esc(caption) +
          '</p><div class="bar"><small class="' +
          (d.repeatable ? "cycleLabel" : "singleLabel") +
          '">' +
          icon(d.weekly ? "home" : d.repeatable ? "refresh" : "check") +
          esc(
            d.weekly
              ? trialRecorded()
                ? "本周已记录"
                : "每周一次"
              : d.repeatable
                ? "可循环 · " + (cds.length > 1 ? "按点冷却" : d.cd)
                : "一次性" + (d.cd ? " · " + d.cd : ""),
          ) +
          "</small>" +
          (d.reason
            ? tag(d.reason, "warn")
            : btn(
                j < 0 ? "add:" + i : "edit:" + j,
                d.family
                  ? j < 0
                    ? d.family === "副本"
                      ? "选择副本"
                      : "选择地点"
                    : "修改选择"
                  : j < 0
                    ? "加入队列"
                    : "已加入",
                d.family ? "tune" : j < 0 ? "plus" : "check",
                "link",
                run ? "disabled" : "",
              )) +
          "</div></section>"
        );
      })
      .join("") || '<div class="empty">未找到匹配的任务</div>';
}
function field(title, content, hint = "") {
  return (
    '<label class="field"><span>' +
    title +
    (hint ? "<small>" + hint + "</small>" : "") +
    "</span>" +
    content +
    "</label>"
  );
}
const basicSwitches = {
  useJump: ["寻路使用轻功", "按路线使用已激发和备用轻功"],
  autoRole: ["任务前自动识别", "读取主角门派、激发和备用轻功"],
  ticket: ["允许使用马车票", "跨图时检查包袱，优先使用有效车票"],
  carter: ["允许乘坐马车", "可通过驿站乘车，会消耗银两"],
  small: ["小视野模式", "与游戏内的视野设置保持一致"],
  key: ["使用刘氏别院钥匙", "允许在刘氏别院消耗钥匙"],
  scheduled: ["每日计划", "每天按本机时间启动。请保持程序打开、角色在线。"],
};
function settingSwitch(k, quick = false) {
  const [title, hint] = basicSwitches[k];
  return field(
    title,
    '<input type="checkbox" role="switch" aria-label="' +
      title +
      '" class="switch" data-' +
      (quick ? "basic" : "prop") +
      '="' +
      k +
      '" ' +
      checked(p()[k] ?? (k === "autoRole" || k === "useJump")) +
      ">",
    hint,
  );
}
function roleReadout() {
  const a = p(),
    info = a.roleInfo;
  const r = info || {};
  const value = (title, text) => "<div><small>" + title + "</small><strong>" + esc(text) + "</strong></div>";
  const hint = info?.at
    ? "上次识别 " + new Date(info.at).toLocaleString("zh-CN", { hour12: false })
    : info
      ? "沿用上次方案，识别后更新"
      : "请让角色停在游戏主界面。识别会自动翻页并返回。";
  return (
    '<div class="roleReadout" data-identified="' +
    !!info?.at +
    '" title="' +
    esc(hint) +
    '">' +
    value("所属门派", info ? (r.guild === "无" ? (r.at ? "未入门派" : "待识别") : r.guild) : "待识别") +
    value("已激发轻功", r.jump || (r.at ? "未激发" : "待识别")) +
    value("备用轻功", r.standby || (r.at ? "未设置" : "待识别")) +
    btn("recognize", r.at ? "重新识别" : "立即识别", "refresh", "", run ? "disabled" : "") +
    "</div>"
  );
}
function openBasics() {
  show(
    "基础设置",
    '<div class="basicsBody"><section data-basics-page="0">' +
      roleReadout() +
      '<div class="basicsGroups"><section><h3>' +
      icon("map") +
      "寻路与交通</h3>" +
      settingSwitch("useJump", true) +
      settingSwitch("ticket", true) +
      settingSwitch("carter", true) +
      "</section><section><h3>" +
      icon("user") +
      "角色与任务</h3>" +
      settingSwitch("autoRole", true) +
      settingSwitch("small", true) +
      settingSwitch("key", true) +
      '</section></div><div class="dailyOptions">' +
      settingSwitch("scheduled", true) +
      '<input type="time" data-basic="at" aria-label="每日启动时间" required value="' +
      esc(p().at || "08:00") +
      '"></div></section>' +
      moreBasics() +
      '<div class="basicHint" role="status"></div></div>',
    '<span class="basicPlan">' +
      icon("user") +
      esc(p().name) +
      "</span>" +
      btn("dismiss", "取消") +
      btn("saveBasics", "保存设置", "check", "primary"),
    false,
    choicesBar("basicsPage", ["常用设置", "进阶寻路", "战前阵法"], 0),
  );
  modal.className = "basicsModal";
  updateBasics();
}
function moreBasics() {
  const f = p().formations;
  const names = ["不切换", ...(def("复位阵法")?.options || [])];
  const rows = tasks
    .filter((d) => d.fight && !d.reason)
    .map((d) =>
      field(
        esc(d.name),
        '<select data-formation="' +
          esc(d.name) +
          '">' +
          options(names, f?.tasks[d.name] || names[0]) +
          "</select>",
      ),
    )
    .join("");
  return (
    '<section class="advanced" data-basics-page="1" hidden><h3>跨图距离、移速与地图权限</h3>' +
    '<div class="advancedGrid">' +
    optionRows(travelFields, p().travel) +
    "</div></section>" +
    '<section class="advanced" data-basics-page="2" hidden><h3>按任务指定阵法<small id="formationStatus"></small></h3>' +
    '<div class="advancedGrid">' +
    field(
      "按任务切换阵法",
      '<input class="switch" type="checkbox" id="formationOn" ' + checked(f?.enabled) + ">",
    ) +
    field(
      "月底暂停天数",
      '<input type="number" min="0" max="27" required id="monthEnd" value="' + esc(f?.days ?? 0) + '">',
      "0 表示不暂停",
    ) +
    '</div><small class="puppetHelp">仅影响已指定阵法的战斗任务。伙伴运镖不换阵。需要恢复阵法时，请在队尾添加「复位阵法」。月底暂停也适用于复位。</small>' +
    '<div class="arraySearch"><input type="search" id="arraySearch" placeholder="搜索任务或阵法" aria-label="搜索任务或阵法"><label class="checkAll"><input type="checkbox" id="arraysInQueue">仅看队列</label></div>' +
    '<div class="advancedGrid arrayList scroll">' +
    rows +
    '</div><small id="arrayEmpty" hidden>没有匹配的战斗任务</small></section>'
  );
}
function filterArrays() {
  const query = $("#arraySearch").value.trim(),
    inQueue = $("#arraysInQueue").checked,
    current = new Set(p().queue.map((t) => t.name));
  let count = 0;
  for (const item of modal.querySelectorAll("[data-formation]")) {
    const name = item.dataset.formation,
      match = (!inQueue || current.has(name)) && (name.includes(query) || item.value.includes(query));
    item.closest(".field").hidden = !match;
    if (match) count++;
  }
  $("#arrayEmpty").hidden = count > 0;
  $(".arrayList").scrollTop = 0;
}
function readBasics() {
  const draft = {};
  for (const el of modal.querySelectorAll("[data-basic]")) {
    draft[el.dataset.basic] = el.type === "checkbox" ? el.checked : el.value;
  }
  draft.travel = readFields(travelFields);
  const tasks = {};
  for (const el of modal.querySelectorAll("[data-formation]")) {
    if (el.selectedIndex > 0) tasks[el.dataset.formation] = el.value;
  }
  const enabled = $("#formationOn").checked,
    days = $("#monthEnd").valueAsNumber;
  draft.formations = enabled || days || Object.keys(tasks).length ? { enabled, days, tasks } : undefined;
  return draft;
}
function basicsChanges(a, draft) {
  const execution =
    ["ticket", "carter", "key", "small"].some((k) => !!a[k] !== draft[k]) ||
    ["autoRole", "useJump"].some((k) => (a[k] !== false) !== draft[k]) ||
    ["travel", "formations"].some((k) => JSON.stringify(a[k]) !== JSON.stringify(draft[k]));
  const time = (a.at || "08:00") !== draft.at;
  return {
    execution,
    changed: execution || time || !!a.scheduled !== draft.scheduled,
    confirm: draft.scheduled && (!a.scheduled || execution || time),
  };
}
function updateBasics() {
  const draft = readBasics();
  const count = Object.keys(draft.formations?.tasks || {}).length;
  $("#formationStatus").textContent =
    (draft.formations?.enabled ? "已开启" : "已关闭") + " · 指定 " + count + " 项";
  const { execution, changed, confirm } = basicsChanges(p(), draft);
  const warnings = [];
  const invalid = modal.querySelector("input:invalid");
  if (invalid) {
    const title = invalid.closest(".field")?.querySelector("span")?.firstChild.textContent || "时间";
    warnings.push(
      "请核对" +
        title +
        (invalid.type === "number" ? "，范围 " + invalid.min + " 至 " + invalid.max : "") +
        "。",
    );
  }
  if (state.checkpoints[p().id] && execution)
    warnings.push("断点会保留。只有设置与中断时一致，才能继续原行程。");
  if (confirm) warnings.push("下一步请确认每日计划。取消确认会保留设置并关闭定时。");
  const hint = modal.querySelector(".basicHint");
  hint.textContent = warnings.join(" ");
  hint.hidden = !warnings.length;
  const commit = modal.querySelector('[data-do="saveBasics"]');
  const scan = modal.querySelector('[data-do="recognize"]');
  scan.disabled = changed;
  scan.title = changed ? "请先保存或取消设置修改" : "只查看角色与轻功面板，不更换功法";
  commit.disabled = !changed || !!modal.querySelector("input:invalid");
  commit.innerHTML = icon("check") + (confirm ? "保存并核对计划" : "保存设置");
}
async function saveBasics() {
  const a = p(),
    draft = readBasics();
  const { execution, changed, confirm } = basicsChanges(a, draft);
  if (!changed || modal.querySelector("input:invalid")) return;
  if (confirm && !enabled().length) return notify("请先在队列中勾选要定时运行的任务");
  modal.querySelector('[data-do="saveBasics"]').disabled = true;
  Object.assign(a, draft, { scheduled: draft.scheduled && !confirm });
  try {
    await save();
  } catch (err) {
    if (!run) hide();
    throw err;
  }
  if (run) return;
  hide();
  if (execution) status = {};
  render();
  if (confirm) return confirmRun("scheduled");
  notify("已保存「" + a.name + "」的基础设置");
}
function settings() {
  const a = p();
  const select = (k, title, arr) =>
    field(title, '<select data-prop="' + k + '">' + options(arr, a[k]) + "</select>");
  const text = (k, title) =>
    field(title, '<input type="text" maxlength="18" data-prop="' + k + '" value="' + esc(a[k]) + '">');
  $("#content").innerHTML =
    '<div class="settings scroll"><section class="panel"><div class="bar" style="padding:0"><h2>当前方案</h2><div class="buttons">' +
    btn("copy", "复制方案", "", "link") +
    btn("delete", "删除", "", "plain", state.profiles.length === 1 ? "disabled" : "") +
    "</div></div>" +
    text("name", "方案名称") +
    text("role", "角色备注") +
    roleReadout() +
    settingSwitch("autoRole") +
    settingSwitch("useJump") +
    field(
      "单点超时（分钟）",
      '<input type="number" min="1" max="90" data-prop="timeout" value="' + a.timeout + '">',
      "超时后停止，保留上一个已完成点位",
    ) +
    '</section><section class="panel"><h2>模拟器与游戏</h2>' +
    select("channel", "游戏渠道", ["TapTap", "原脚本（yuedong）"]) +
    field(
      "MuMu 本地端口",
      '<div class="tools">' +
        btn("discover", "查找实例", "search") +
        '<input id="port" style="width:100px" type="number" min="1024" max="65535" value="' +
        a.port +
        '"></div>',
      "仅连接 127.0.0.1，不启动或切换游戏",
    ) +
    field(
      "屏幕 DPI",
      '<input data-prop="dpi" type="number" min="80" max="960" placeholder="自动读取" value="' +
        (a.dpi || "") +
        '">',
      "留空时自动读取 MuMu 的屏幕密度",
    ) +
    settingSwitch("small") +
    settingSwitch("ticket") +
    settingSwitch("carter") +
    settingSwitch("key") +
    field("进阶寻路与战前阵法", btn("basics", "基础设置", "tune")) +
    '</section><section class="panel"><h2>每日计划</h2>' +
    settingSwitch("scheduled") +
    field("本机时间", '<input type="time" data-prop="at" value="' + esc(a.at) + '">') +
    '</section><div class="sub">设置更改后自动保存到本机。角色备注用于区分冷却记录，不会自动切换游戏账号。</div></div>';
  if (run)
    $("#content")
      .querySelectorAll("input,select,button")
      .forEach((x) => (x.disabled = true));
}
let editing,
  pointQuery = "";
const confirmationHints = {
  九幽: "九幽将用当前队伍消耗本周挑战机会，快捷战斗后直接退出结算。休息可能产生客栈费用。",
  购物: "按清单自动支付银两，不使用元宝。",
  商会: "商会自动支付整批银两货款，费用另计，不下新订单。",
  收取资源: "收取资源需在场确认。这会收取已放置傀儡的产出。想让角色亲自采集，请选「采集」。",
};
function routeOrder(t) {
  const chosen = Object.keys(t.selected || {}).map(Number);
  return [...new Set([...(t.order || []), ...chosen])].filter((i) => chosen.includes(i));
}
function routeEditor() {
  const { t, d, i } = editing;
  t.order = routeOrder(t);
  editing.map = "";
  const maps = [...new Set(d.points.map((x) => x.map))];
  show(
    "逐点采集",
    "<p>一次性任务 · 按材料选择地点，按右侧顺序逐点采集。遇到空点会跳过，全程不用傀儡。</p>" +
      '<div class="routeEditor"><section><div class="routeFilter"><select id="routeMap" aria-label="筛选地图"><option value="">全部地图</option>' +
      options(maps, "") +
      '</select><input id="pointSearch" type="search" placeholder="找材料、地图或坐标"></div>' +
      '<div class="routeHead"><small id="matchCount"></small>' +
      btn("routeAll", "添加本图", "", "link", 'id="routeAll" disabled') +
      '</div><div class="scroll" id="points"></div></section>' +
      '<section><div class="routeHead"><strong id="pointSummary"></strong>' +
      btn("reset", "清空路线", "", "link") +
      '</div><div id="routeList" class="scroll"></div></section></div>',
    (i >= 0 ? btn("remove:" + i, "移出队列", "", "plain") : "") +
      btn("dismiss", "取消") +
      btn("commit", i < 0 ? "加入队列" : "保存路线", "check", "primary"),
    true,
  );
  modal.classList.add("routeModal");
  $("#pointSearch").oninput = (e) => {
    pointQuery = e.target.value;
    points();
    $("#points").scrollTop = 0;
  };
  $("#routeMap").onchange = (e) => {
    editing.map = e.target.value;
    points();
    $("#points").scrollTop = 0;
  };
  points();
}
function renderRoute() {
  const { t, d } = editing;
  t.order = routeOrder(t);
  for (const group of $("#points").querySelectorAll("details[data-material]")) {
    const indexes = editing.buckets[Number(group.dataset.material)];
    const n = indexes.filter((i) => t.selected[i]).length;
    group.querySelector("small").textContent = n + " / " + indexes.length + " 处";
    group.classList.toggle("selected", n > 0);
    group.querySelector("button").textContent = n === indexes.length ? "清除" : "全选";
  }
  $("#pointSummary").textContent = "采集路线 · " + t.order.length + " 个点";
  $("#routeList").innerHTML =
    t.order
      .map((index, step) => {
        const x = d.points[index];
        return (
          '<div class="routeStop"><span class="stepNo">' +
          (step + 1) +
          '</span><div class="details"><strong>' +
          esc(x.item) +
          "</strong><small>" +
          esc(x.map + " (" + x.site.replace("_", ", ") + ")") +
          '</small></div><div class="tools">' +
          (step > 0 ? tool("routeUp:" + index, "up", "上移") : "") +
          (step < t.order.length - 1 ? tool("routeDown:" + index, "down", "下移") : "") +
          tool("routeDrop:" + index, "close", "移除点位") +
          "</div></div>"
        );
      })
      .join("") || '<div class="empty">' + icon("leaf") + "在左侧勾选要采集的材料</div>";
}
function modeButtons(loop, index, label) {
  const target = index == null ? "task" : index;
  return (
    '<div class="segments" role="group" aria-label="' +
    esc(label) +
    '执行方式">' +
    [false, true]
      .map((on) =>
        btn(
          "mode:" + target + ":" + (on ? "loop" : "once"),
          on ? "循环" : "一次",
          "",
          !!loop === on ? "selected" : "",
          'aria-pressed="' + (!!loop === on) + '"',
        ),
      )
      .join("") +
    "</div>"
  );
}
function dungeonUsage() {
  return Dungeons.usage(state.dungeonLedger?.[Dungeons.key(p())]);
}
function dungeonCaption(list) {
  const active = list.filter((t) => t.enabled !== false);
  const shown = active.length ? active : list;
  return (
    (active.length ? "" : "未启用 · ") +
    shown.reduce((sum, t) => sum + Dungeons.count(t), 0) +
    "/4 次 · " +
    shown
      .map(
        (t) =>
          t.name +
          (t.name === "武林大会" ? "·" + (t.value || "追忆").slice(0, 2) : "") +
          " ×" +
          Dungeons.count(t),
      )
      .join("、")
  );
}
function dungeonEditor(d, i) {
  const list = p().queue.filter((t) => def(t.name)?.family === "副本");
  editing = {
    d,
    i,
    dungeons: structuredClone(list),
    key: !!p().key,
    active: !list.length || list.some((t) => t.enabled !== false),
  };
  show(
    "副本",
    '<div class="quotaBar"><div id="dungeonMeter"></div><strong id="dungeonQuota" aria-live="polite"></strong><span></span></div><div class="dungeonGrid"><section><div class="pickHead">可选副本<small>每项 1–3 次</small></div><div id="dungeonChoices" class="scroll"></div></section>' +
      '<section><div class="pickHead">执行清单' +
      btn("clearDungeons", "清空", "", "link") +
      '</div><div id="dungeonList" class="scroll"></div></section></div>' +
      '<small class="dungeonNote">按清单顺序执行。多次挑战会按 shute 流程重置副本。仅统计本机确认进本的次数，手动完成的请自行扣除。</small>',
    '<label class="checkAll"><input id="dungeonActive" type="checkbox">启用本组</label>' +
      btn("dismiss", "取消") +
      btn("commit", i < 0 ? "加入队列" : "保存设置", "check", "primary"),
  );
  modal.className = "dungeonModal";
  renderDungeons();
}
function renderDungeons() {
  const { dungeons: list, active } = editing;
  const quota = list.reduce((n, t) => n + Dungeons.count(t), 0);
  const left = Dungeons.limit - quota,
    today = Dungeons.limit - dungeonUsage();
  const choices = $("#dungeonChoices"),
    rows = $("#dungeonList");
  const y = choices.scrollTop,
    top = rows.scrollTop;
  $("#dungeonQuota").textContent =
    "已安排 " + quota + " / 4 次 · " + (left < 0 ? "超出 " + -left + " 次" : "还可分配 " + left + " 次");
  $("#dungeonQuota").classList.toggle("invalid", left < 0);
  $("#dungeonMeter").innerHTML = Array.from(
    { length: Dungeons.limit },
    (_, i) => '<i class="' + (i < quota ? "filled" : "") + '"></i>',
  ).join("");
  $(".quotaBar span").textContent = "本机今日已进 " + dungeonUsage() + " 次 · 余 " + today + " 次";
  $(".quotaBar span").classList.toggle("invalid", today < quota);
  choices.innerHTML = Dungeons.names
    .map((name, index) => {
      const d = def(name),
        chosen = list.some((t) => t.name === name);
      return (
        '<label class="dungeonChoice' +
        (chosen ? " selected" : "") +
        '" title="' +
        esc(d.desc) +
        '"><input type="checkbox" data-dungeon="' +
        index +
        '" ' +
        checked(chosen) +
        (!chosen && left <= 0 ? " disabled" : "") +
        "><span><strong>" +
        esc(name) +
        "</strong><small>" +
        esc(d.map) +
        "</small></span></label>"
      );
    })
    .join("");
  rows.innerHTML =
    list
      .map((t, index) => {
        const d = def(t.name),
          n = Dungeons.count(t),
          tournament = t.name === "武林大会";
        const step = (delta, disabled) =>
          btn(
            (delta < 0 ? "fewer:" : "more:") + index,
            delta < 0 ? "−" : "+",
            "",
            "",
            'aria-label="' +
              (delta < 0 ? "减少" : "增加") +
              esc(t.name) +
              '次数" ' +
              (disabled ? "disabled" : ""),
          );
        const fields = d.fields ? optionRows(d.fields, t.settings) : "";
        return (
          '<div class="dungeonEntry"><div class="dungeonCount"><strong>' +
          esc(t.name) +
          (t.enabled === false && active ? " · 已停用" : "") +
          "</strong><div>" +
          step(-1, n === 1) +
          "<b>" +
          n +
          "</b>" +
          step(1, n === 3 || left <= 0) +
          "</div></div>" +
          (tournament
            ? '<div class="trainingLine">难度' +
              choicesBar("tournament", ["追忆", "登峰"], t.value?.startsWith("登峰") ? 1 : 0) +
              "</div>"
            : "") +
          fields +
          (t.name === "刘氏别院"
            ? field(
                "使用顾离的钥匙",
                '<input type="checkbox" class="switch" id="instanceKey" ' + checked(editing.key) + ">",
                "与基础设置同步，会消耗钥匙",
              )
            : "") +
          "</div>"
        );
      })
      .join("") || '<div class="empty">' + icon("mount") + "从左侧勾选副本</div>";
  choices.scrollTop = y;
  rows.scrollTop = top;
  const enabledCount = list.filter((t) => t.enabled !== false).length;
  $("#dungeonActive").checked = active;
  $("#dungeonActive").indeterminate = enabledCount > 0 && enabledCount < list.length;
  modal.querySelector('[data-do="commit"]').disabled = !list.length || left < 0;
}
function stashDungeonFields() {
  for (const t of editing.dungeons) {
    const fields = def(t.name).fields;
    if (!fields) continue;
    const values = readFields(fields);
    if (values) t.settings = values;
    else delete t.settings;
  }
  if ($("#instanceKey")) editing.key = $("#instanceKey").checked;
}
function saveDungeons(q) {
  stashDungeonFields();
  const list = editing.dungeons;
  if (!list.length || list.reduce((sum, t) => sum + Dungeons.count(t), 0) > Dungeons.limit) return false;
  if (list.some((t) => t.name === "刘氏别院")) p().key = editing.key;
  // Keep old slots (including interleaved non-dungeon tasks) intact.
  let pos = 0,
    after = q.length;
  for (let j = 0; j < q.length; j++) {
    if (def(q[j].name)?.family !== "副本") continue;
    if (!list.some((t) => t.name === q[j].name)) q.splice(j--, 1);
    else q[j] = list[pos++];
    after = j + 1;
  }
  q.splice(after, 0, ...list.slice(pos));
  return true;
}
function familyEditor(d, i) {
  const options = tasks
    .filter((x) => x.family === d.family)
    .sort((a, b) => a.map.localeCompare(b.map, "zh-CN"));
  const list = options.map((x) => {
    const current = p().queue.find((t) => t.name === x.name);
    return { def: x, chosen: !!current, loop: !!current?.loop, enabled: current?.enabled !== false };
  });
  editing = { d, i, members: list };
  show(
    d.family,
    '<div class="familyBar"><span>每处可分别设置一次或循环</span><label class="checkAll"><input id="memberAll" type="checkbox">全选</label></div><div id="memberList"></div>' +
      '<div class="memberHint" id="memberHint"></div>',
    btn("dismiss", "取消") + btn("commit", i < 0 ? "加入队列" : "保存设置", "check", "primary"),
  );
  modal.classList.add("familyModal");
  renderMembers();
}
function renderMembers() {
  const { members } = editing;
  $("#memberList").innerHTML = members
    .map(({ def: d, chosen, enabled, loop }, i) => {
      const hint = [
        d.x >= 0 ? d.map + " (" + d.x + ", " + d.y + ")" : d.map,
        d.cd,
        d.time,
        chosen && !enabled ? "未启用" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return (
        '<div class="memberRow' +
        (chosen ? " chosen" : "") +
        '"><label><input type="checkbox" data-member="' +
        i +
        '" ' +
        checked(chosen) +
        "><span><strong>" +
        esc(d.name) +
        "</strong><small>" +
        esc(hint) +
        "</small></span></label>" +
        modeButtons(loop, i, d.name) +
        "</div>"
      );
    })
    .join("");
  const selected = members.filter((x) => x.chosen),
    looping = selected.filter((x) => x.loop).length;
  const notes = [...new Set(selected.map((x) => x.def.desc).filter(Boolean))];
  selectionBox($("#memberAll"), selected.length, members.length);
  $("#memberHint").textContent = [
    "已选 " + selected.length + " 处 · 一次 " + (selected.length - looping) + " · 循环 " + looping,
    looping ? "循环持续至手动停止" : "",
    ...notes,
  ]
    .filter(Boolean)
    .join("　");
  modal.querySelector('[data-do="commit"]').disabled = !selected.length;
}
function saveMembers(q, members) {
  // Keep existing slots in place. Other tasks may be interleaved in an old
  // plan and their order is part of its resume signature.
  for (const member of members) {
    const name = member.def.name;
    const index = q.findIndex((t) => t.name === name);
    if (!member.chosen) {
      if (index >= 0) q.splice(index, 1);
      continue;
    }
    const t = index < 0 ? { name, enabled: true } : q[index];
    if (member.loop) t.loop = true;
    else delete t.loop;
    if (index < 0) {
      const previous = q.findLastIndex((x) => def(x.name)?.family === member.def.family);
      q.splice(previous < 0 ? q.length : previous + 1, 0, t);
    }
  }
}
function optionRows(fields, values) {
  return fields
    .map((f) => {
      const value = values?.[f.key] ?? f.initial;
      const attr = ' data-setting="' + esc(f.key) + '" aria-label="' + esc(f.label) + '"';
      let input;
      if (f.options?.length <= 5) {
        return (
          '<div class="field compactChoice"><span>' +
          esc(f.label) +
          '</span><div role="group"' +
          attr +
          ">" +
          choicesBar("field-" + f.key, f.labels, f.options.indexOf(value)) +
          "</div></div>"
        );
      }
      if (f.options)
        input = "<select" + attr + ">" + options(f.labels, f.labels[f.options.indexOf(value)]) + "</select>";
      else if (f.min != null)
        input =
          '<input type="number" required' +
          attr +
          ' min="' +
          f.min +
          '" max="' +
          f.max +
          '" step="' +
          f.step +
          '" value="' +
          esc(value) +
          '">';
      else input = '<input type="checkbox" class="switch" role="switch"' + attr + " " + checked(value) + ">";
      return field(esc(f.label), input, esc(f.hint));
    })
    .join("");
}
function readFields(fields) {
  const result = {};
  for (const f of fields) {
    const el = modal.querySelector('[data-setting="' + f.key + '"]');
    const index =
      f.options?.length <= 5
        ? [...el.querySelectorAll("button")].findIndex((b) => b.getAttribute("aria-pressed") === "true")
        : el.selectedIndex;
    const value = f.options ? f.options[index] : f.min != null ? el.valueAsNumber : el.checked;
    if (value !== f.initial && !el.disabled) result[f.key] = value;
  }
  return Object.keys(result).length ? result : undefined;
}
function syncFields(d, t) {
  if (!d.fields || editing?.dungeons) return;
  $("#taskFields").hidden = t.escortMode === "partner";
  for (const f of d.fields)
    if (f.requires) {
      const el = $('[data-setting="' + f.key + '"]');
      el.disabled = !$('[data-setting="' + f.requires + '"]').checked;
      if (el.disabled) el.checked = false;
    }
}
function fieldSummary(t, d) {
  const parts = [];
  if (d.tea) parts.push(typeof t.teaActor === "number" ? "第 " + t.teaActor + " 位" : t.teaActor || "主角");
  for (const f of d.fields || []) {
    const value = t.settings?.[f.key] ?? f.initial;
    if (f.options) {
      const label = f.labels[f.options.indexOf(value)];
      parts.push(
        f.key.endsWith("TryCount")
          ? "最多 " + label
          : f.key === "alchemyDailyNumber"
            ? "丹方 " + label
            : label,
      );
    } else if (f.min != null) {
      if (value !== f.initial)
        parts.push(f.label.replace("（%）", "") + " " + value + (f.label.includes("%") ? "%" : ""));
    } else if (value || f.initial) {
      if (f.key === "isDrinkTeaWithLearning") parts.push(value ? "直接喝茶" : "无突破时中断");
      else parts.push((value ? "" : "不") + f.label);
    }
  }
  const array = p().formations;
  if (array?.enabled && array.tasks[t.name] && t.escortMode !== "partner") parts.push(array.tasks[t.name]);
  return parts;
}
function escortOptions(t) {
  const partner = t.escortMode === "partner";
  const option = (key, active, title, sub) =>
    '<button type="button" data-do="escort:' +
    key +
    '" aria-pressed="' +
    active +
    '"><span>' +
    title +
    "</span><small>" +
    sub +
    "</small></button>";
  return (
    '<div class="escortChoices" role="group" aria-label="运镖方式">' +
    option("self", !partner, "亲自运镖", "沿用 shute 路线") +
    option("partner", partner, "伙伴运镖", "约 5 分钟后领银") +
    "</div>" +
    '<p class="escortHint">' +
    (partner
      ? "自动选择没有出战标的 90 级伙伴。在镖局等待送达，领取报酬后继续队列。找不到合适伙伴时停止。"
      : "由主角亲自押镖。接镖后按 shute 原流程识别目的地、赶路并交镖。") +
    "</p>"
  );
}
function taskTrainingDetail(t, d) {
  if (d.hunt) {
    const count = t.beatCount ?? d.hunt.count;
    return [t.value ?? d.options[0], count + " 组", "预计 " + count * d.hunt.cost + " 体力"].join(" · ");
  }
  const x = t.puppet ?? d.training.defaults;
  return [
    x.slot ? "第 " + x.slot + " 位" : x.actor,
    x.kind,
    x.rounds.join(" + ") + " 具",
    x.repair === false ? "不修复" : "自动修复",
  ].join(" · ");
}
function huntControls(d, t) {
  const { cost, count, max } = d.hunt,
    n = t.beatCount ?? count;
  return (
    '<section class="huntBudget"><div class="pair">' +
    '<label>体力预算<input type="number" id="huntEnergy" min="' +
    cost +
    '" max="' +
    cost * max +
    '" value="' +
    n * cost +
    '"></label>' +
    '<span>⇄</span><label>打野组数<input type="number" id="huntCount" min="1" max="' +
    max +
    '" value="' +
    esc(n) +
    '"></label></div>' +
    '<div class="presets">' +
    [60, 120, 144, 150, 240].map((x) => btn("budget:" + x, x + " 点")).join("") +
    '</div><small id="huntInfo" aria-live="polite"></small></section>'
  );
}
function syncHunt(byCount = false) {
  const { cost, max } = editing.d.hunt,
    energy = $("#huntEnergy"),
    count = $("#huntCount");
  const input = byCount ? count : energy,
    other = byCount ? energy : count;
  const valid = input.value !== "" && input.checkValidity() && Number.isInteger(input.valueAsNumber);
  other.value = valid ? (byCount ? input.valueAsNumber * cost : Math.floor(input.valueAsNumber / cost)) : "";
  const n = count.valueAsNumber,
    used = n * cost;
  const info = $("#huntInfo");
  info.classList.toggle("invalid", !valid);
  info.textContent = valid
    ? energy.valueAsNumber === used
      ? "每组 " + cost + " 点，预计消耗 " + used + " 点体力。"
      : "按 " + n + " 整组保存，预计消耗 " + used + " 点体力。"
    : byCount
      ? "请填写 1 至 " + max + " 的整数组数。"
      : "请填写 " + cost + " 至 " + cost * max + " 的整数体力。";
  for (const button of modal.querySelectorAll('[data-do^="budget:"]'))
    button.setAttribute(
      "aria-pressed",
      String(valid && Number(button.dataset.do.split(":")[1]) === energy.valueAsNumber),
    );
  return valid ? n : 0;
}
const puppetSets = [[5], [4, 1], [2, 2, 1], [1, 1, 1, 1, 1]];
function choicesBar(key, labels, active) {
  return (
    '<div class="segments">' +
    labels
      .map((label, i) =>
        btn(key + ":" + i, label, "", i === active ? "selected" : "", "aria-pressed=" + (i === active)),
      )
      .join("") +
    "</div>"
  );
}
function actorControls() {
  const { d, trainee: x, actorMode: mode } = editing;
  const { actors } = d.training ?? d.tea;
  const key = d.training ? "puppet" : "tea";
  const actor =
    mode === 1
      ? '<div class="actorGrid scroll">' +
        actors
          .map((name, i) =>
            btn(key + "Actor:" + i, name, "", "", 'aria-pressed="' + (name === x.actor) + '"'),
          )
          .join("") +
        "</div>"
      : mode === 2
        ? '<div class="trainingLine"><small>角色列表顺序</small>' +
          choicesBar(key + "Slot", ["第 1 位", "第 2 位", "第 3 位", "第 4 位"], x.slot - 1) +
          "</div>"
        : "";
  return (
    '<div class="trainingLine"><b>' +
    (d.training ? "训练角色" : "喝茶角色") +
    "</b>" +
    choicesBar(key + "Mode", ["主角", "伙伴", "按位置"], mode) +
    "</div>" +
    actor
  );
}
function puppetControls() {
  const { d, trainee: x, rounds } = editing;
  const { kinds } = d.training;
  return (
    actorControls() +
    '<div class="trainingLine"><b>训练类型</b>' +
    choicesBar("puppetKind", kinds, kinds.indexOf(x.kind)) +
    "</div>" +
    '<div class="trainingLine"><b>每轮数量</b><small id="roundInfo" aria-live="polite"></small></div>' +
    '<div class="presets">' +
    puppetSets.map((set, i) => btn("puppetSet:" + i, set.join(" + "))).join("") +
    "</div>" +
    '<div class="rounds">' +
    rounds
      .map(
        (n, i) =>
          "<label>第 " +
          (i + 1) +
          ' 轮<input type="number" data-round="' +
          i +
          '" min="0" max="5" value="' +
          esc(n) +
          '"></label>',
      )
      .join("") +
    "</div>" +
    '<label id="puppetWarning" hidden><input type="checkbox" id="roundAck"><span></span></label>' +
    '<small class="puppetHelp">填 0 跳过该轮。优先选普通版，其次选改型。</small>'
  );
}
function checkRounds() {
  const a = editing.rounds,
    ns = a.filter((n) => n > 0),
    sum = ns.reduce((s, n) => s + n, 0);
  const invalid = a.some((n) => !Number.isInteger(n) || n < 0 || n > 5) || !sum;
  const notes = [];
  if (sum > 5) notes.push("总数超过 5 具");
  if (ns.length > 1 && ns.at(-1) !== 1) notes.push("使用改型时末轮建议只打 1 具");
  const warn = notes.length > 0 && !invalid;
  $("#puppetWarning").hidden = !warn;
  $("#puppetWarning span").textContent = notes.join("，") + "。确认按此配置训练";
  const info = $("#roundInfo");
  info.classList.toggle("invalid", invalid || warn);
  info.textContent = invalid ? "每轮填 0 至 5，至少训练 1 具" : ns.length + " 轮 · 共 " + sum + " 具";
  for (const [i, set] of puppetSets.entries())
    $('[data-do="puppetSet:' + i + '"]').setAttribute(
      "aria-pressed",
      String(!invalid && set.join() === ns.join()),
    );
  return invalid ? null : ns;
}
function changeTraining(key, index) {
  const { d, trainee: x } = editing;
  if (key.endsWith("Mode")) {
    editing.actorMode = index;
    x.slot = index === 2 ? x.slot || 1 : 0;
    if (index !== 1) x.actor = "主角";
  }
  if (key.endsWith("Actor")) x.actor = (d.training ?? d.tea).actors[index];
  if (key.endsWith("Slot")) x.slot = index + 1;
  if (key === "puppetKind") x.kind = d.training.kinds[index];
  if (key === "puppetSet") editing.rounds = Array.from({ length: 5 }, (_, j) => puppetSets[index][j] ?? 0);
  const top = $(".actorGrid")?.scrollTop;
  if (d.tea) $("#teaControls").innerHTML = actorControls();
  else $("#puppetControls").innerHTML = puppetControls();
  if (top && $(".actorGrid")) $(".actorGrid").scrollTop = top;
  if (d.training) checkRounds();
  $('[data-do="' + key + ":" + index + '"]')?.focus({ preventScroll: true });
}
function saveTraining(d, t) {
  if (d.hunt) {
    const count = syncHunt();
    if (!count) return notify("请核对打野体力与组数");
    if (count === d.hunt.count) delete t.beatCount;
    else t.beatCount = count;
  }
  if (d.training) {
    const rounds = checkRounds();
    if (!rounds) return notify("请核对各轮傀儡数量");
    const x = editing.trainee;
    if (editing.actorMode === 1 && !d.training.actors.includes(x.actor)) return notify("请选择一位训练伙伴");
    const settings = { actor: x.actor, slot: x.slot, kind: x.kind, rounds };
    if (!$("#puppetRepair").checked) settings.repair = false;
    if (!$("#puppetWarning").hidden) {
      if (!$("#roundAck").checked) {
        $("#roundAck").focus();
        return false;
      }
      settings.confirmed = true;
    }
    if (JSON.stringify(settings) === JSON.stringify(d.training.defaults)) delete t.puppet;
    else t.puppet = settings;
  }
  return true;
}
function weeklyRoute() {
  const points = [
    ["洛阳 · 水井", "夜间直接下井，其他时辰先休息", "27, 31"],
    ["鬼市 · 摆渡人", "从井底走到渡口，摆渡后上岸", "3, 7 → 5, 17"],
    ["黄泉路 · 神秘老者", "使用当前队伍进入九幽试炼", "20, 4"],
    ["快捷战斗", "按本次通关进度领取加成", "全选攻击"],
    ["石门 · 退出结算", "沿右侧通道找出口，保留已获收益", "不再挑战"],
  ];
  return (
    '<div class="title">' +
    tag("周常") +
    tag(trialRecorded() ? "本周已记录" : "每周一次") +
    tag("夜间") +
    '</div><ol class="weeklyRoute">' +
    points
      .map(
        ([title, desc, coords]) =>
          "<li><div><b>" + title + "</b><small>" + desc + "</small></div><span>" + coords + "</span></li>",
      )
      .join("") +
    "</ol><small>北京时间每周一 05:00 重置。" +
    (trialRecorded() ? "本周不会再次开启试炼。" : "不占每日 4 次副本额度。") +
    "</small>"
  );
}
function edit(d, i = -1) {
  if (run) return;
  pointQuery = "";
  if (d.family === "副本") return dungeonEditor(d, i);
  if (d.family) return familyEditor(d, i);
  if (i < 0 && ["购物", "商会"].includes(d.name)) i = p().queue.findIndex((x) => x.name === d.name);
  const t = i < 0 ? { name: d.name, enabled: true, selected: {} } : structuredClone(p().queue[i]);
  t.selected ??= {};
  editing = { d, t, i };
  if (d.training || d.tea) {
    const x = (editing.trainee = d.tea
      ? {
          actor: typeof t.teaActor === "string" ? t.teaActor : "主角",
          slot: typeof t.teaActor === "number" ? t.teaActor : 0,
        }
      : structuredClone(t.puppet ?? d.training.defaults));
    editing.actorMode = x.slot ? 2 : x.actor === "主角" ? 0 : 1;
    if (d.training) editing.rounds = Array.from({ length: 5 }, (_, j) => x.rounds[j] ?? 0);
  }
  if (d.name === "采集") return routeEditor();
  const multi = d.points.length > 0;
  show(
    d.name,
    (d.weekly
      ? weeklyRoute()
      : d.name === "运镖"
        ? '<div class="title">' +
          tag("洛阳 · 扬威镖局") +
          tag("一次性", "idle") +
          '</div><div id="escortMode">' +
          escortOptions(t) +
          "</div>"
        : d.training
          ? '<div class="title">' +
            tag("泰安镇 · 6, 40") +
            tag("一次性", "idle") +
            '</div><section id="puppetControls">' +
            puppetControls() +
            "</section>" +
            field(
              "训练后自动修复",
              '<input type="checkbox" class="switch" role="switch" id="puppetRepair" ' +
                checked(t.puppet?.repair !== false) +
                ">",
              "尝试修复傀儡，可能消耗材料",
            )
          : d.hunt
            ? '<div class="title">' + tag("每组 6 体力") + tag("一次性", "idle") + "</div><br>"
            : multi
              ? ""
              : "<p>" +
                esc(d.desc || d.name) +
                '</p><div class="title">' +
                [d.group, d.map, d.x >= 0 ? d.x + ", " + d.y : "", d.time, d.cd]
                  .filter(Boolean)
                  .map((x) => tag(x))
                  .join("") +
                (d.repeatable ? "" : tag("一次性", "idle")) +
                "</div><br>") +
      (d.repeatable
        ? '<div class="modeRow"><div>执行方式<small>循环会按冷却重复，直到手动停止</small></div><div id="taskMode">' +
          modeButtons(t.loop, null, t.name) +
          "</div></div>"
        : "") +
      (d.options.length
        ? field(
            d.hunt
              ? "打野地图"
              : d.name === "弹琴"
                ? "曲谱"
                : d.name === "复位阵法"
                  ? "目标阵法"
                  : d.group === "副本"
                    ? "副本次数"
                    : "执行选项",
            '<select id="option">' + options(d.options, t.value ?? d.options[0]) + "</select>",
          )
        : "") +
      (d.hunt ? huntControls(d, t) : "") +
      (d.tea ? '<section id="teaControls">' + actorControls() + "</section>" : "") +
      (d.fields ? '<section id="taskFields">' + optionRows(d.fields, t.settings) + "</section>" : "") +
      (multi ? pickEditor(d) : "") +
      (!multi && confirmationHints[d.name]
        ? '<div class="notice">' + confirmationHints[d.name] + "</div>"
        : ""),
    (i >= 0 ? btn("remove:" + i, d.name === "购物" ? "移出购物" : "移出队列", "", "plain") : "") +
      btn("dismiss", "取消") +
      btn("commit", i < 0 ? "加入队列" : "保存设置", "check", "primary"),
  );
  if (d.hunt) syncHunt();
  syncFields(d, t);
  if (d.training || d.tea) {
    modal.className = "puppetModal";
    if (d.training) {
      checkRounds();
      $("#roundAck").checked = editing.trainee.confirmed === true;
    }
    $('.actorGrid [aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }
  if (d.points.length) {
    modal.className = "pickModal";
    points();
    $("#pointSearch").oninput = (e) => {
      pointQuery = e.target.value;
      points();
      $("#points").scrollTop = 0;
    };
  }
}
function pointCountText(t, d) {
  const ids = Object.keys(t.selected || {});
  if (d.name !== "木人") return ids.length + " 项明细";
  const n = ids.filter((i) => d.points[i] && pointAvailable(d, d.points[i])).length;
  return n + " 处木人 · 按门派筛选";
}
function pointAvailable(d, x) {
  const plan = p(),
    guild = plan.roleInfo?.guild;
  if (x.guild && x.guild !== guild) return false;
  if (x.requires && !plan.travel?.[x.requires]) return false;
  return !(d.name === "宰杀" && guild === "太乙教" && x.item === "猪");
}
function chamberOption() {
  const task = def("商会");
  if (!task || task.reason) return "";
  const previous = p().queue.find((t) => t.name === task.name);
  const active = !!previous && previous.enabled !== false;
  editing.chamber = { active, initial: active, exists: !!previous };
  return (
    '<label class="chamberOption"><input id="chamber" type="checkbox" ' +
    checked(active) +
    "><strong>商会 · 洛阳（31，12）</strong><span>商会驻使" +
    icon("right") +
    "付款提货" +
    icon("right") +
    "支付货款</span>" +
    "<small>独立任务 · 自动用银两整批提货，货款另计</small></label>"
  );
}
function shopSummary() {
  const { t, d, i, chamber } = editing;
  const count = Object.keys(t.selected).length;
  const changed = chamber.active !== chamber.initial;
  const commit = modal.querySelector('[data-do="commit"]');
  commit.disabled = !count && !changed;
  let summary;
  let label = i < 0 ? "加入队列" : "保存设置";
  if (count) {
    summary = "已选 " + count + " 项 · " + estimate(d, t);
    if (chamber.active) summary += " · 商会货款另计";
    else if (changed) summary += " · 停用商会";
  } else {
    if (changed) label = !chamber.active ? "停用商会" : chamber.exists ? "启用商会" : "加入商会";
    if (i >= 0) summary = "保留原购物清单，移除请点「移出购物」";
    else if (changed) summary = chamber.active ? "仅加入商会 · 整批货款以游戏画面为准" : "商会将保留在队列中";
    else summary = chamber.active ? "商会已启用，可继续选择商品" : "可单选商会，也可勾选普通商品";
  }
  $("#pointSummary").textContent = summary;
  commit.innerHTML = icon("check") + label;
}
function pickEditor(d) {
  let excluded = 0;
  if (d.name === "木人") {
    for (const i of Object.keys(editing.t.selected)) {
      if (d.points[i] && !pointAvailable(d, d.points[i])) {
        delete editing.t.selected[i];
        excluded++;
      }
    }
  }
  editing.maps = ["", ...new Set(d.points.filter((x) => pointAvailable(d, x)).map((x) => x.map))];
  editing.place = 0;
  const shopping = d.name === "购物";
  const tips = {
    木人: "仅列出通用点和已识别门派的木人。切换角色后请重新识别。",
    贝壳: "在基础设置的进阶寻路中开启鸣沙岛可增加 2 处点位。",
    鱼群: "在基础设置的进阶寻路中开启西霞岛以东可增加 2 处点位。",
  };
  return (
    (shopping ? chamberOption() : "") +
    '<div class="pickTop"><input id="pointSearch" type="search" placeholder="' +
    (shopping ? "搜索商品、商店或地图" : "搜索地图、资源或坐标") +
    '"><small>' +
    esc(
      excluded
        ? "已排除其他门派的 " + excluded + " 处木人，保存时只保留当前清单。"
        : tips[d.name] || confirmationHints[d.name] || d.desc || d.name,
    ) +
    "</small></div>" +
    '<div class="pickGrid"><section><div class="pickHead">地图</div><div class="scroll" id="pickMaps"></div></section>' +
    '<section><div class="pickHead"><label class="checkAll"><input type="checkbox" id="pickAll"><span id="pickCount"></span></label>' +
    (shopping ? '<small class="priceHeading">单价</small><small class="qtyHeading">数量</small>' : "") +
    '</div><div class="scroll" id="points"></div></section>' +
    '<section><div class="pickHead"><b>已选清单</b>' +
    btn("reset", shopping ? "清空商品" : "全部清空", "", "link") +
    '</div><div class="scroll" id="pickList"></div></section></div>' +
    '<div id="pointSummary"></div>'
  );
}
function pickRow(x, i, t) {
  const price = x.price != null;
  return (
    '<div class="pickRow"><label><input type="checkbox" data-point="' +
    i +
    '" ' +
    checked(t.selected[i]) +
    "><span>" +
    esc(x.item) +
    "</span></label>" +
    (price
      ? "<small>" +
        esc(x.price) +
        ' 两</small><input aria-label="' +
        esc(x.item) +
        '数量" type="number" min="1" max="' +
        x.max +
        '" data-qty="' +
        i +
        '" value="' +
        (t.selected[i] || 1) +
        '" ' +
        (t.selected[i] ? "" : "disabled") +
        ">"
      : "<small>" + esc(x.site.replace("_", ", ")) + "</small>") +
    "</div>"
  );
}
function renderPickRows() {
  const { d, t, maps, place } = editing;
  const top = $("#points").scrollTop;
  const words = pointQuery.replaceAll("，", ",").trim().split(/\s+/);
  const groups = new Map();
  editing.matches = [];
  editing.counts = new Map();
  editing.filtered = new Set();
  d.points.forEach((x, i) => {
    if (!pointAvailable(d, x)) return;
    const name = [x.map, x.site.replace("_", ","), x.item].join(" ");
    if (!words.every((w) => name.includes(w))) return;
    editing.filtered.add(i);
    for (const key of ["", x.map]) editing.counts.set(key, (editing.counts.get(key) || 0) + 1);
    if (place && x.map !== maps[place]) return;
    editing.matches.push(i);
    const section = d.name === "购物" ? x.map + " · " + x.site : x.map;
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push(i);
  });
  editing.sections = [...groups.values()];
  $("#points").innerHTML =
    [...groups]
      .map(
        ([name, ids], i) =>
          '<label class="pickGroup"><input type="checkbox" data-section="' +
          i +
          '" aria-label="全选' +
          esc(name) +
          '">' +
          esc(name) +
          "<small>" +
          ids.length +
          " 项</small></label>" +
          ids.map((j) => pickRow(d.points[j], j, t)).join(""),
      )
      .join("") || '<div class="empty">当前地图无匹配项</div>';
  pointSummary();
  $("#points").scrollTop = top;
}
function estimate(d, t) {
  let total = 0;
  for (const [idx, n] of Object.entries(t.selected || {})) {
    const price = d.points[idx]?.price;
    if (!Number.isFinite(price) || price <= 0 || !Number.isInteger(n) || n < 1) return "金额待核实";
    total += Math.round(price * 1000) * n;
  }
  return "预计 " + total / 1000 + " 两";
}
function pointSummary() {
  const { d, t, maps, place, matches, counts, sections } = editing;
  const mapsTop = $("#pickMaps").scrollTop,
    listTop = $("#pickList").scrollTop;
  if (editing.chamber) shopSummary();
  else
    $("#pointSummary").textContent =
      "已选 " + Object.keys(t.selected).length + " 项" + (d.name === "购物" ? " · " + estimate(d, t) : "");
  const chosen = Object.keys(t.selected),
    totals = new Map();
  const selectedCount = (ids) => ids.filter((i) => t.selected[i]).length;
  selectionBox($("#pickAll"), selectedCount(matches), matches.length);
  $("#pickCount").textContent =
    (place || pointQuery.trim() ? "全选当前" : "全选") + " · " + matches.length + " 项";
  sections.forEach((ids, i) => selectionBox($('[data-section="' + i + '"]'), selectedCount(ids), ids.length));
  $("#pickList").innerHTML =
    chosen
      .map((i) => {
        const x = d.points[i];
        if (editing.filtered.has(Number(i)))
          for (const key of ["", x.map]) totals.set(key, (totals.get(key) || 0) + 1);
        return (
          '<div class="picked"><div class="details"><strong>' +
          esc(x.item) +
          (pointAvailable(d, x) ? "" : " · 当前不可用") +
          (x.price != null ? " × " + t.selected[i] : "") +
          "</strong><small>" +
          esc(x.map + " · " + x.site.replace("_", ", ")) +
          "</small></div>" +
          tool("pickDrop:" + i, "close", "移除所选项") +
          "</div>"
        );
      })
      .join("") || '<div class="empty">' + icon("bag") + "从中间列表勾选</div>";
  $("#pickMaps").innerHTML = maps
    .map((map, i) => {
      const n = totals.get(map) || 0;
      return (
        '<button data-do="pickMap:' +
        i +
        '" class="' +
        (i === place ? "chosen" : "") +
        '" aria-pressed="' +
        (i === place) +
        '">' +
        esc(map || "全部地图") +
        "<small>" +
        (n ? "<b>" + n + "</b> / " : "") +
        (counts.get(map) || 0) +
        "</small></button>"
      );
    })
    .join("");
  $("#pickMaps").scrollTop = mapsTop;
  $("#pickList").scrollTop = listTop;
}
function points() {
  const { d, t } = editing;
  if (d.name === "采集") {
    const buckets = new Map();
    const opened = new Set([...$("#points").querySelectorAll("details[open]")].map((x) => x.dataset.name));
    editing.matches = [];
    d.points.forEach((x, index) => {
      const place = x.map + " (" + x.site.replace("_", ", ") + ")";
      if (editing.map && x.map !== editing.map) return;
      if (!(place + x.item).replaceAll(" ", "").includes(pointQuery.replaceAll(" ", "").replace("，", ",")))
        return;
      editing.matches.push(index);
      if (!buckets.has(x.item)) buckets.set(x.item, []);
      buckets.get(x.item).push(index);
    });
    const choice = (i, nested) => {
      const x = d.points[i],
        coords = "(" + x.site.replace("_", ", ") + ")";
      return (
        '<label class="choice"><input type="checkbox" data-point="' +
        i +
        '" ' +
        checked(t.selected[i]) +
        "><span>" +
        esc(nested ? x.map : x.item) +
        "</span><small>" +
        esc(nested ? coords : x.map + " " + coords) +
        "</small></label>"
      );
    };
    editing.buckets = [...buckets.values()];
    const entries = editing.buckets.map((indexes, n) => {
      if (indexes.length === 1) return choice(indexes[0], false);
      const label = d.points[indexes[0]].item;
      const open = opened.has(label) || !!pointQuery.trim() || !!editing.map;
      return (
        '<details class="material" data-material="' +
        n +
        '" data-name="' +
        esc(label) +
        '" ' +
        (open ? "open" : "") +
        "><summary>" +
        icon("right") +
        "<b>" +
        esc(label) +
        "</b><small></small>" +
        btn("material:" + n, "全选", "", "link") +
        "</summary>" +
        indexes.map((i) => choice(i, true)).join("") +
        "</details>"
      );
    });
    $("#points").innerHTML = entries.join("") || '<div class="empty">没有匹配的资源点</div>';
    $("#matchCount").textContent = entries.length + " 种材料 · " + editing.matches.length + " 个点";
    $("#routeAll").disabled = !entries.length;
    $("#routeAll").textContent = pointQuery.trim() ? "全选匹配项" : editing.map ? "全选本图" : "全选";
    renderRoute();
    return;
  }
  renderPickRows();
}
function taskPreview(t) {
  const d = def(t.name);
  if (d.weekly)
    return esc(
      t.name +
        " · " +
        (trialRecorded() ? "本周已记录，不再开启" : "每周一次 · 快捷战斗 · 全选攻击 · 出口结算"),
    );
  if (d.training || d.hunt) return esc(t.name + " · " + detail(t, d));
  if (t.name === "运镖") return esc(detail(t, d));
  if (t.name === "商会") return esc("商会 · " + baseDetail(t, d));
  if (t.name === "采集")
    return (
      esc("逐点采集 · " + routeOrder(t).length + " 个点") +
      "<br><small>" +
      routeOrder(t)
        .map((i) => {
          const x = d.points[i];
          return esc(x.map + " " + x.item + " (" + x.site.replace("_", ",") + ")");
        })
        .join(" → ") +
      "</small>"
    );
  const parts = [t.name];
  if (d.family === "副本")
    parts.push(t.name === "武林大会" ? (t.value ?? d.options[0]) : Dungeons.count(t) + " 次");
  else if (d.options.length) parts.push(t.value ?? d.options[0]);
  if (d.points.length) parts.push(pointCountText(t, d));
  if (t.name === "购物") parts.push("全单" + estimate(d, t));
  return esc([...parts, ...fieldSummary(t, d)].join(" · "));
}
function reviewNotice(discard = false) {
  const pending = state.checkpoints[p().id];
  const rounds = pending?.round;
  let progress = "";
  if (rounds) {
    const unit = rounds.name === "打野" ? "组" : "轮";
    progress =
      '<div class="notice">' +
      esc(rounds.name) +
      " · 已计入 " +
      esc(rounds.used) +
      " / " +
      esc(rounds.total) +
      " " +
      unit +
      "。" +
      (discard ? "重新开始会重置进度，请先核对消耗。" : "继续时会跳过已计入的部分，请核对最后一次的结果。") +
      "</div>";
  }
  const trip = pending?.escort;
  const note = trip
    ? '<div class="notice">' +
      esc(trip.name) +
      " · " +
      (discard
        ? "放弃进度后，请在游戏里核对运镖状态和报酬，避免再次接镖。"
        : trip.phase === "claiming"
          ? "已尝试领银，请先在游戏内核对。"
          : trip.phase === "confirming"
            ? "可保留万青山的派镖回执。若已点过，请展开左侧运镖任务。继续时不会重复派出。"
            : "继续时仅核对本趟进度，不会重复派出。") +
      "</div>"
    : pending?.current?.name === "运镖" && !discard
      ? '<div class="notice">本断点没有伙伴派出记录。若已另行完成，请放弃断点，避免再次接镖。</div>'
      : "";
  const records = Object.values(state.checkpoints[p().id]?.review || {}).flat();
  if (!records.length) return progress + note;
  return (
    progress +
    note +
    '<div class="notice"><strong>请在游戏内核对以下操作</strong><br>' +
    (discard
      ? "放弃断点会清除这些记录，重新执行时可能重复扣款或领取。"
      : "上次已记录操作，结果未知。继续时会跳过这些操作，漏掉的项目请手动补做。") +
    '<div class="choices">' +
    records.map(esc).join("<br>") +
    "</div></div>"
  );
}
function confirmRun(mode) {
  const list = enabled();
  const requested = Dungeons.total(list);
  if (requested > Dungeons.limit) {
    const i = p().queue.findIndex((t) => def(t.name)?.family === "副本");
    return edit(def(p().queue[i].name), i);
  }
  const once = list.filter((t) => !t.loop),
    loops = list.filter((t) => t.loop);
  const reminders = list
    .map((t) =>
      t.name === "九幽" && mode !== "scheduled" && trialRecorded()
        ? "本周九幽已记录，不会再次开启试炼。"
        : confirmationHints[t.name],
    )
    .filter(Boolean);
  const review = mode === "resume" ? reviewNotice() : "";
  const pending = mode === "resume" && state.checkpoints[p().id];
  const current = pending?.current;
  if (mode === "resume" && !review && current?.name !== "九幽")
    reminders.unshift("上次中断的点位会重新执行，请先核对已完成的操作。");
  const last = current
    ? [current.name, current.point, current.index + 1 + "/" + current.total].join(" · ")
    : "";
  show(
    mode === "scheduled" ? "启用每日计划" : mode === "resume" ? "确认从断点继续" : "确认本次行程",
    '<p>请确认 MuMu 内已登录正确角色。程序会在后台操作游戏，可能消耗游戏资源。使用自动化可能违反游戏规则，存在账号风险。</p><div class="notice">' +
      esc(p().role) +
      " · " +
      esc(p().channel) +
      " · " +
      p().port +
      "<br>" +
      esc(travelSummary(p())) +
      (requested
        ? "<br>副本已安排 " +
          requested +
          " / 4 次，本机今日已进 " +
          dungeonUsage() +
          " 次，达到上限会跳过剩余副本"
        : "") +
      (p().key ? "<br>允许在刘氏别院使用钥匙" : "") +
      (p().formations?.enabled && p().formations.days
        ? "<br>月底最后 " + esc(p().formations.days) + " 天暂停换阵"
        : "") +
      (mode === "scheduled" ? "<br>每日 " + esc(p().at) + " 启动，存在未完成记录时跳过" : "") +
      (pending?.startedAt
        ? "<br>开始于 " + esc(new Date(pending.startedAt).toLocaleString("zh-CN", { hour12: false }))
        : "") +
      (last ? "<br>中断于 " + esc(last) : "") +
      "</div>" +
      review +
      '<div class="choices"><p>' +
      (once.length ? "<b>一次性任务</b><br>" + once.map(taskPreview).join("<br>") : "") +
      (loops.length
        ? (once.length ? "<br><br>" : "") +
          "<b>循环任务</b><br>" +
          loops.map((t) => taskPreview(t) + " · " + esc(def(t.name).cd)).join("<br>")
        : "") +
      "</p></div>" +
      (loops.length
        ? '<div class="notice">先完成一次性任务，再按各点冷却循环，直至手动停止。循环期间不会再次启动每日计划。' +
          (loops.length > 1 || loops.some((t) => Object.keys(t.selected || {}).length > 1)
            ? "多个循环点同时启用时，需移动的点位最短间隔为 15 分钟。"
            : "") +
          "</div>"
        : "") +
      (reminders.length ? '<div class="notice">' + reminders.join("<br>") + "</div>" : "") +
      "<p>程序不会输入账号密码。关闭窗口或点击停止即可中止后续输入。</p>",
    btn("dismiss", "取消") +
      btn("accept:" + mode, mode === "scheduled" ? "确认启用" : "确认运行", "play", "primary"),
  );
}
function picture(area) {
  if (!frame) return "";
  const a = area;
  return (
    '<div class="photo" style="max-width:' +
    (58 * frame.width) / frame.height +
    'vh;margin-inline:auto"><img src="' +
    frame.url +
    '">' +
    (a
      ? '<div class="target" style="left:' +
        (a.x / frame.width) * 100 +
        "%;top:" +
        (a.y / frame.height) * 100 +
        "%;width:" +
        (a.width / frame.width) * 100 +
        "%;height:" +
        (a.height / frame.height) * 100 +
        '%"></div>'
      : "") +
    "</div>"
  );
}
async function change(e) {
  const el = e.target,
    { toggle, prop, point, qty, bulk } = el.dataset;
  if (el.id === "chamber") {
    editing.chamber.active = el.checked;
    shopSummary();
    return;
  }
  if (el.dataset.dungeon != null || el.id === "dungeonActive") {
    stashDungeonFields();
    const list = editing.dungeons;
    if (el.id === "dungeonActive") {
      editing.active = el.checked;
      for (const t of list) t.enabled = el.checked;
    } else {
      const name = Dungeons.names[Number(el.dataset.dungeon)];
      if (el.checked) {
        if (list.reduce((n, t) => n + Dungeons.count(t), 0) < Dungeons.limit)
          list.push({ name, enabled: editing.active });
      } else editing.dungeons = list.filter((t) => t.name !== name);
    }
    renderDungeons();
    if (el.dataset.dungeon != null && el.checked)
      $("#dungeonList").scrollTop = $("#dungeonList").scrollHeight;
    return;
  }
  if (el.id === "memberAll") {
    for (const member of editing.members) member.chosen = el.checked;
    renderMembers();
    return;
  }
  if (el.id === "pickAll" || el.dataset.section != null) {
    const ids = el.id === "pickAll" ? editing.matches : editing.sections[Number(el.dataset.section)];
    const selected = editing.t.selected;
    for (const i of ids) {
      if (el.checked) selected[i] ??= 1;
      else delete selected[i];
    }
    points();
    return;
  }
  if (el.dataset.member != null) {
    editing.members[Number(el.dataset.member)].chosen = el.checked;
    renderMembers();
    return;
  }
  if (point != null || qty != null) {
    const i = point ?? qty,
      t = editing.t,
      n = modal.querySelector('[data-qty="' + i + '"]');
    if (point != null && n) n.disabled = !el.checked;
    if (point != null && !el.checked) delete t.selected[i];
    else {
      if (n && (!n.checkValidity() || !Number.isInteger(Number(n.value)) || Number(n.value) < 1)) {
        n.value = 1;
      }
      t.selected[i] = n ? Number(n.value) : 1;
    }
    if (editing.d.name === "采集") renderRoute();
    else pointSummary();
    return;
  }
  if (run) return;
  if (
    el.checked &&
    (bulk === "all" || bulk === "once" || (toggle != null && def(p().queue[toggle].name)?.family === "副本"))
  ) {
    const q = p().queue;
    if (q.reduce((n, t) => n + Dungeons.count(t), 0) > Dungeons.limit) {
      queue();
      const i = q.findIndex((t) => def(t.name)?.family === "副本");
      return edit(def(q[i].name), i);
    }
  }
  if (el.id === "profile") {
    state.active = Number(el.value);
    status = {};
    frame = locationInfo = null;
  } else if (el.id === "port") {
    if (!el.value || !el.checkValidity()) {
      el.value = p().port;
      return notify("请输入有效的端口");
    }
    if (p().port !== Number(el.value)) p().roleInfo = null;
    p().port = Number(el.value);
    frame = locationInfo = null;
  } else if (bulk) {
    for (const t of p().queue) if (bulk === "all" || !!t.loop === (bulk === "loop")) t.enabled = el.checked;
    status = {};
  } else if (toggle != null) {
    const t = p().queue[toggle];
    if (el.checked && def(t.name).points.length && !Object.keys(t.selected || {}).length) {
      el.checked = false;
      edit(def(t.name), Number(toggle));
      editing.t.enabled = true;
      return;
    }
    for (const j of blockFor(Number(toggle)).ids) p().queue[j].enabled = el.checked;
    status = {};
  } else if (prop) {
    if (!el.checkValidity() || (!el.value.trim() && el.type !== "checkbox" && prop !== "dpi")) {
      settings();
      return notify("请填写有效的设置值");
    }
    if (prop === "scheduled" && el.checked) {
      el.checked = false;
      if (!enabled().length) return notify("请先选好定时任务");
      return confirmRun("scheduled");
    }
    if (prop === "channel") frame = locationInfo = null;
    if ((prop === "channel" || prop === "role") && p()[prop] !== el.value.trim()) p().roleInfo = null;
    p()[prop] =
      el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value.trim();
  } else return;
  if (
    (el.id === "port" || toggle != null || bulk || (prop && prop !== "at" && prop !== "scheduled")) &&
    p().scheduled
  ) {
    p().scheduled = false;
    notify("配置已更改，请重新启用每日计划");
    if (view === "tune") settings();
  }
  await save();
  if (toggle != null || bulk) {
    // Keep the scroll container mounted. Replacing the whole home page
    // loses the position and breaks rapid consecutive selections.
    header();
    queue();
    $(bulk ? '[data-bulk="' + bulk + '"]' : '[data-toggle="' + toggle + '"]')?.focus?.({
      preventScroll: true,
    });
  } else if (prop || el.id === "port") {
    header();
    if (view === "tune" && ["role", "channel", "port"].includes(prop || el.id)) {
      const row = $(".settings .roleReadout");
      if (row) row.outerHTML = roleReadout();
    }
  } else render();
}
async function action(cmd) {
  const [k, s] = cmd.split(":"),
    i = Number(s),
    q = p().queue;
  if (k === "cancelLaunch") return request("cancelLaunch");
  if (
    launchText &&
    (["launch", "discover", "port", "new", "start", "retry", "recognize", "inspect"].includes(k) ||
      (k === "view" && s === "tune"))
  )
    return notify("正在启动游戏，请稍候");
  if (k === "launch" && !run) {
    discovery++;
    launchText = "正在查找模拟器";
    header();
    queue();
    device();
    try {
      const message = await request("launch");
      if (!modal.open && !run && view === "home" && message?.instances) choosePlayer(message.instances);
      else if (!modal.open && typeof message === "string") notify(message);
    } finally {
      launchText = "";
      header();
      queue();
      device();
    }
    return;
  }
  if (k === "dismiss") {
    hide();
    return;
  }
  if (k === "answer") {
    hide();
    return request("answer", s === "true" ? true : s === "false" ? false : i);
  }
  if (k === "view") {
    view = s;
    render();
    return;
  }
  if (k === "filter") {
    group = s;
    library();
    return;
  }
  if (k === "cadence") {
    cadence = s;
    library();
    return;
  }
  if (k === "phase") {
    $(s === "loop" ? "#queue .phase.repeat" : "#queue .phase")?.scrollIntoView({ block: "start" });
    return;
  }
  if (k === "photo") return show("画面预览", picture(), "", true);
  if (["stop", "skip", "pause", "continue"].includes(k)) {
    if (modal.open) hide();
    return request("control", k);
  }
  if (run) return;
  if (k === "import") {
    const info = await request("import");
    if (info) take(info);
    return;
  }
  if (k === "clear") {
    await request("clear");
    state.history = [];
    logs();
    return;
  }
  if (k === "discard")
    return show(
      "放弃断点",
      reviewNotice(true) + "<p>下次运行将从第一项开始，已保存的冷却时间会保留。</p>",
      btn("dismiss", "取消") + btn("discardNow", "确认放弃", "", "stop"),
    );
  if (k === "discardNow") {
    await request("discard");
    delete state.checkpoints[p().id];
    hide();
    queue();
    return;
  }
  if (k === "inspect") return request("run", "inspect");
  if (k === "recognize") {
    if (modal.open && basicsChanges(p(), readBasics()).changed) return;
    scanOrigin = modal.open ? "basics" : view;
    try {
      await request("run", "recognize");
    } catch (err) {
      scanOrigin = "";
      throw err;
    }
    return;
  }
  if (k === "basics") return openBasics();
  if (k === "saveBasics") return saveBasics();
  if (k === "start" || k === "retry") {
    const mode = k === "retry" ? "resume" : "start";
    const bad = enabled().find((t) => def(t.name).points.length && !Object.keys(t.selected || {}).length);
    if (bad) return edit(def(bad.name), q.indexOf(bad));
    if (mode === "resume" || enabled().some((t) => t.name !== "定位检查")) return confirmRun(mode);
    return request("run", mode);
  }
  if (k === "accept") {
    hide();
    state.accepted = true;
    if (s === "scheduled") {
      p().scheduled = true;
      await save();
      render();
      return;
    }
    await save();
    return request("run", s);
  }
  if (k === "new" || k === "copy")
    return show(
      k === "new" ? "新建方案" : "复制当前方案",
      '<input id="newName" type="text" maxlength="18" placeholder="方案名称" value="' +
        (k === "copy" ? esc(p().name + " 副本") : "") +
        '">',
      btn("dismiss", "取消") + btn("create:" + k, "确定", "check", "primary"),
    );
  if (k === "delete")
    return show(
      "删除方案",
      "<p>确认删除「" + esc(p().name) + "」及其队列？</p>",
      btn("dismiss", "保留") + btn("drop", "删除", "", "stop"),
    );
  if (k === "discover") {
    notify("正在读取 MuMu 实例…");
    const id = state.active;
    const origin = view;
    const ticket = ++discovery;
    const expired = () =>
      ticket !== discovery ||
      id !== state.active ||
      run ||
      launchText ||
      ask ||
      modal.open ||
      view !== origin;
    let list;
    try {
      list = await request("discover");
    } catch (err) {
      if (expired()) return;
      throw err;
    }
    if (expired()) return;
    return choosePlayer(list);
  }
  if (k === "edit") return edit(def(q[i].name), i);
  if (k === "add") return edit(tasks[i]);
  if (k === "budget" && editing?.d.hunt) {
    $("#huntEnergy").value = i;
    syncHunt();
    return;
  }
  if ((k.startsWith("puppet") && editing?.d.training) || (k.startsWith("tea") && editing?.d.tea))
    return changeTraining(k, i);
  if (k.startsWith("field-") || k === "basicsPage") {
    const group =
      k === "basicsPage"
        ? modal.querySelector(".bar .segments")
        : modal.querySelector('[data-setting="' + k.slice(6) + '"]');
    if (k === "basicsPage") {
      for (const section of modal.querySelectorAll("[data-basics-page]"))
        section.hidden = section.dataset.basicsPage !== s;
      $(".basicsBody").scrollTop = 0;
    }
    for (const [index, b] of [...group.querySelectorAll("button")].entries()) {
      b.setAttribute("aria-pressed", String(index === i));
      b.classList.toggle("selected", index === i);
    }
    return;
  }
  if (k === "escort" && editing?.d.name === "运镖") {
    if (s === "partner") editing.t.escortMode = "partner";
    else delete editing.t.escortMode;
    $("#escortMode").innerHTML = escortOptions(editing.t);
    syncFields(editing.d, editing.t);
    $('#escortMode [aria-pressed="true"]')?.focus?.({ preventScroll: true });
    return;
  }
  if (["clearDungeons", "fewer", "more", "tournament"].includes(k) && editing?.dungeons) {
    stashDungeonFields();
    const list = editing.dungeons;
    if (k === "clearDungeons") editing.dungeons = [];
    else {
      const t = k === "tournament" ? list.find((t) => t.name === "武林大会") : list[i];
      const before = Dungeons.count(t);
      if (k === "more" && list.reduce((n, t) => n + Dungeons.count(t), 0) >= Dungeons.limit) return;
      const n = before + (k === "more" ? 1 : k === "fewer" ? -1 : 0);
      if (n < 1 || n > 3) return;
      const mode = k === "tournament" ? ["追忆", "登峰"][i] : (t.value || "追忆").toString().slice(0, 2);
      t.value = t.name === "武林大会" ? mode + "-" + n + "次" : n;
    }
    renderDungeons();
    return;
  }
  if (k === "pickMap") {
    editing.place = i;
    renderPickRows();
    $("#points").scrollTop = 0;
    return;
  }
  if (k === "pickDrop") {
    delete editing.t.selected[i];
    renderPickRows();
    return;
  }
  if (k === "mode") {
    const loop = cmd.endsWith(":loop");
    if (s === "task") {
      if (loop) editing.t.loop = true;
      else delete editing.t.loop;
      $("#taskMode").innerHTML = modeButtons(loop, null, editing.t.name);
    } else {
      editing.members[i].chosen = true;
      editing.members[i].loop = loop;
      renderMembers();
    }
    return;
  }
  if (k === "material") {
    const selected = editing.t.selected,
      ids = editing.buckets[i];
    const remove = ids.every((j) => selected[j]);
    for (const j of ids) {
      if (remove) delete selected[j];
      else selected[j] = 1;
      $('#points [data-point="' + j + '"]').checked = !remove;
    }
    renderRoute();
    return;
  }
  if (["routeUp", "routeDown", "routeDrop", "routeAll"].includes(k)) {
    const { t } = editing;
    if (k === "routeAll") {
      for (const index of editing.matches) t.selected[index] = 1;
    } else if (k === "routeDrop") delete t.selected[i];
    else {
      const from = t.order.indexOf(i),
        to = from + (k === "routeUp" ? -1 : 1);
      if (from < 0 || to < 0 || to >= t.order.length) return;
      [t.order[from], t.order[to]] = [t.order[to], t.order[from]];
    }
    points();
    if (k === "routeUp" || k === "routeDown")
      $("#routeList").children[t.order.indexOf(i)]?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (k === "reset") {
    editing.t.selected = {};
    points();
    return;
  }
  if (k === "commit") {
    const { d, t, i: idx, chamber } = editing;
    if (editing.dungeons) {
      if (!saveDungeons(q)) return notify("请安排 1 至 4 次副本");
    } else if (editing.members) {
      if (!editing.members.some((m) => m.chosen)) return notify("请先选择地点");
      saveMembers(q, editing.members);
    } else if (chamber && !Object.keys(t.selected).length) {
      // A chamber-only edit must not create or replace an ordinary shopping list.
      if (chamber.active === chamber.initial) return;
    } else {
      if (d.points.length && !Object.keys(t.selected).length) return notify("请先勾选明细");
      if (
        d.points.length &&
        Object.keys(t.selected).some((i) => !d.points[i] || !pointAvailable(d, d.points[i]))
      )
        return notify("请先移除不可用点位，或核对角色门派和进阶寻路设置");
      if ((d.hunt || d.training) && !saveTraining(d, t)) return;
      if (d.fields) {
        const partner = t.escortMode === "partner";
        if (!partner && $("#taskFields input:invalid"))
          return $("#taskFields input:invalid").reportValidity();
        const values = !partner && readFields(d.fields);
        if (values) t.settings = values;
        else delete t.settings;
      }
      if (d.tea) {
        const { actor, slot } = editing.trainee;
        if (editing.actorMode === 1 && !d.tea.actors.includes(actor)) return notify("请选择一位喝茶伙伴");
        if (slot || actor !== "主角") t.teaActor = slot || actor;
        else delete t.teaActor;
      }
      if (d.options.length) t.value = d.options[$("#option").selectedIndex];
      if (idx < 0) q.push(t);
      else q[idx] = t;
    }
    if (chamber && chamber.active !== chamber.initial) {
      const current = q.find((x) => x.name === "商会");
      if (current) current.enabled = chamber.active;
      else if (chamber.active) q.push({ name: "商会", enabled: true });
    }
    hide();
  } else if (k === "port") {
    if (p().port !== i) p().roleInfo = null;
    p().port = i;
    frame = locationInfo = null;
    hide();
  } else if (k === "drop") {
    state.profiles = state.profiles.filter((x) => x.id !== state.active);
    state.active = state.profiles[0].id;
    frame = locationInfo = null;
    hide();
  } else if (k === "create") {
    const name = $("#newName").value.trim();
    if (!name) return notify("请输入方案名称");
    const a = { ...structuredClone(p()), id: Date.now(), name, scheduled: false };
    a.roleInfo = null;
    if (s !== "copy") a.queue = [{ name: "定位检查" }];
    state.profiles.push(a);
    state.active = a.id;
    frame = locationInfo = null;
    hide();
  } else if (k === "remove") {
    for (const j of blockFor(i).ids.reverse()) q.splice(j, 1);
    hide();
  } else if (k === "up" || k === "down") nextTo(i, k === "up" ? -1 : 1);
  else return;
  status = {};
  const invalidated = p().scheduled && k !== "drop";
  if (invalidated) p().scheduled = false;
  await save();
  if (view === "grid" && k === "commit") {
    const scroll = $("#items").scrollTop;
    render();
    $("#items").scrollTop = scroll;
    notify("队列已更新");
  } else if (view === "home" && ["commit", "up", "down", "remove"].includes(k)) {
    header();
    queue();
  } else render();
  if (invalidated) notify("队列或设备已更改，请重新启用每日计划");
}
function event(e) {
  if (e.type === "launch") {
    launchText = e.text;
    device();
    return;
  }
  if (e.type === "jiuyou") {
    (state.cooldowns[Schedule.cooldownKey(p())] ??= {})[Schedule.trial] = e.at;
    status.九幽 = { state: "current", text: e.settled ? "已退出结算" : "本周已记录 · 快捷战斗" };
  }
  if (e.type === "round") {
    const { name, used, total } = e.info;
    if (e.dungeonToday) (state.dungeonLedger ??= {})[Dungeons.key(p())] = e.dungeonToday;
    const text = e.dungeonToday
      ? name + " · 第 " + used + " / " + total + " 次 · 今日 " + e.dungeonToday.used + " / 4"
      : name === "打野"
        ? "第 " + used + " / " + total + " 组 · 预计 " + used * def(name).hunt.cost + " 体力"
        : "第 " + used + " / " + total + " 轮";
    status[name] = { state: "current", text };
  }
  if (e.type === "vitals") {
    updateVitals(e);
    return;
  }
  if (e.type === "escort") {
    escort = e.info;
    status.运镖 = {
      state: "current",
      text:
        escort.name +
        " · " +
        (escort.phase === "running"
          ? "预计 " + clockText(escort.until) + " 送达"
          : escortText().split(" · ").at(-1)),
    };
  }
  if (e.type === "record") {
    state.history.unshift(e.item);
    state.history.length = Math.min(250, state.history.length);
    logs();
    return;
  }
  if (e.type === "frame") {
    if (e.idle) locationInfo = null;
    frame = e;
    device();
    return;
  }
  if (e.type === "location") {
    locationInfo = e.info;
    device();
    return;
  }
  if (e.type === "start") {
    escort = null;
    discovery++;
    hide();
    scanText = e.scan ? "正在连接 MuMu" : "";
    if (e.mode !== "recognize") scanOrigin = "";
    run = true;
    cycling = false;
    waiting = "";
    paused = false;
    status = {};
    frame = locationInfo = null;
    activeName = null;
    view = "home";
    render();
    return;
  }
  if (e.type === "scanning") {
    scanText = e.text;
    queue();
    return;
  }
  if (e.type === "role") {
    p().roleInfo = e.info;
    scanText = "";
    render();
    return;
  }
  if (e.type === "ask") {
    ask = true;
    show(
      e.title || "需要确认",
      picture(frame?.area) + "<p>" + esc(e.text) + "</p>",
      btn("stop", "停止", "", "stop") +
        (e.items
          ? e.items.map((x, i) => btn("answer:" + i, x)).join("")
          : btn("answer:false", "取消") + btn("answer:true", "确认", "check", "primary")),
      true,
    );
    return;
  }
  if (e.type === "cycleStart") {
    cycling = true;
    delete state.checkpoints[p().id];
  }
  if (e.type === "cycleResult" || e.type === "cycleWait") {
    activeName = null;
    const next = e.name + " · 下次 " + clockText(e.next);
    status[e.name] = { state: "waiting", text: next, next: e.next };
    if (e.type === "cycleWait") {
      waiting = next;
      status[e.name].text = e.point ? e.point + " · 下次 " + clockText(e.next) : next;
    }
  }
  if (e.type === "progress") {
    scanText = "";
    escort = state.checkpoints[p().id]?.escort && e.name === "运镖" ? state.checkpoints[p().id].escort : null;
    waiting = "";
    activeName = e.name;
    status[e.name] = {
      state: "current",
      text: (def(e.name)?.family ? e.name + " · " : "") + e.point + " · " + (e.index + 1) + " / " + e.total,
    };
  }
  if (e.type === "pause") paused = e.on;
  if (e.type === "result") {
    escort = null;
    activeName = null;
    status[e.name] = { state: e.status, text: "完成 " + e.complete + " · 跳过 " + e.skipped };
  }
  if (["end", "stopped", "failure"].includes(e.type)) {
    escort = null;
    if (modal.open) hide();
    const origin = scanOrigin;
    scanOrigin = scanText = "";
    run = false;
    cycling = false;
    waiting = "";
    for (const s of Object.values(status)) {
      if (s.state === "waiting") {
        s.state = "stop";
        s.text = "已退出循环";
      }
    }
    paused = false;
    activeName = null;
    state.checkpoints = e.checkpoints;
    if (e.cooldowns) state.cooldowns = e.cooldowns;
    if (e.name) status[e.name] = { state: e.type === "failure" ? "error" : "stop", text: e.text };
    if (e.type === "failure") notify(e.text);
    if (origin === "tune" && e.type === "end") view = "tune";
    render();
    if (origin && e.type === "end" && p().roleInfo) {
      if (origin === "basics") openBasics();
      else notify(roleLabel(p().roleInfo));
    }
    return;
  }
  queue();
  if (e.type === "progress") $(".row.current")?.scrollIntoView({ block: "nearest" });
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-do]");
  if (el && !el.disabled) action(el.dataset.do).catch((err) => notify(err.message));
});
document.addEventListener("change", (e) => change(e).catch((err) => notify(err.message)));
modal.addEventListener("input", (e) => {
  if (e.target.id === "arraySearch" || e.target.id === "arraysInQueue") return filterArrays();
  if (e.target.id === "huntEnergy" || e.target.id === "huntCount") syncHunt(e.target.id === "huntCount");
  if (e.target.dataset.round != null) {
    $("#roundAck").checked = false;
    editing.rounds[Number(e.target.dataset.round)] = e.target.valueAsNumber;
    checkRounds();
  }
  if (modal.classList.contains("basicsModal")) updateBasics();
  else if (e.target.dataset.setting && editing?.d) syncFields(editing.d, editing.t);
});
window.desk.subscribe(event);
request("init")
  .then(take)
  .catch((err) => notify(err.message));
