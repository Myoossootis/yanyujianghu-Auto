const $ = (s) => document.querySelector(s);
const paths = {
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
  guilds,
  jumps,
  problem,
  view = "home",
  group = "全部",
  query = "",
  run = false,
  paused = false,
  status = {},
  locationInfo,
  frame,
  toastTimer,
  ask = false,
  activeName,
  discovery = 0;
const sections = { home: "今日行程", grid: "任务库", log: "运行记录", tune: "方案设置" };
const p = () => state.profiles.find((x) => x.id === state.active);
const def = (name) => tasks.find((d) => d.name === name);
const enabled = () => p().queue.filter((t) => t.enabled !== false);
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
function show(title, body, actions, wide = false) {
  modal.className = wide ? "wide" : "";
  modal.innerHTML =
    '<div class="bar"><h2>' +
    esc(title) +
    "</h2>" +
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
  ({ state, tasks, guilds, jumps, problem } = info);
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
  } else if (["购物", "收取资源"].includes(d.name)) {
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
  if (t.name === "收取资源") return "傀儡收取 · 需手动确认";
  const text = d.points.length ? Object.keys(t.selected || {}).length + " 项明细" : d.map;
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
    (run ? "disabled" : "") +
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
      : btn("new", "新方案", "plus", "", run ? "disabled" : ""));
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
  return [
    a.ticket ? "优先使用马车票" : "不用马车票",
    a.carter ? "允许花银两乘车" : "不花银两乘车",
    a.jump || "不使用轻功",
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
    esc(travelSummary(a)) +
    '" ' +
    (run ? "disabled" : "") +
    "><strong>" +
    icon("tune") +
    "基础设置</strong>" +
    item("马车票", !!a.ticket) +
    item("银两乘车", !!a.carter) +
    item("轻功", a.jump) +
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
    "</div><h2>" +
    esc(p().name) +
    '</h2><div class="title" id="summary"></div></section>' +
    basicsBar() +
    '<section class="panel fill"><div class="bar"><h2>执行队列</h2>' +
    btn("view:grid", "添加任务", "plus", "link", run ? "disabled" : "") +
    '</div><div class="queue scroll" id="queue"></div><div class="progress"><div id="meter"></div></div><div id="controls" class="footer"></div></section></div>' +
    '<div class="column"><section class="panel device" id="device"></section><section class="panel fill"><div class="bar"><h2>运行动态</h2>' +
    btn("view:log", "全部记录", "", "link") +
    '</div><div class="log scroll" id="log"></div></section></div></div>';
  queue();
  device();
  logs();
}
function queue() {
  if (!$("#queue")) return;
  const list = enabled(),
    done = list.filter((x) => ["done", "skip"].includes(status[x.name]?.state)).length;
  const pending = !run && state.checkpoints[p().id];
  const checks = Object.values(pending?.review || {}).flat().length;
  const current = pending?.current;
  const pausedAt = current
    ? current.name + " · " + (current.index + 1) + "/" + current.total
    : "有未完成的行程";
  $("#summary").innerHTML =
    (pending
      ? tag("待继续", "warn")
      : tag(run ? (paused ? "已暂停" : "执行中") : "已选 " + list.length + " 项")) +
    '<span class="sub">' +
    (pending
      ? esc(pausedAt) + (checks ? " · 待核对 " + checks + " 笔" : "")
      : run
        ? done + " / " + list.length + " 项已处理"
        : p().scheduled
          ? "每日 " + esc(p().at)
          : "手动启动") +
    "</span>";
  $("#meter").style.width = (list.length ? (100 * done) / list.length : 0) + "%";
  const q = p().queue;
  $("#queue").innerHTML =
    q
      .map((t, i) => {
        const d = def(t.name),
          s = status[t.name];
        if (!d) return "";
        return (
          '<div class="row ' +
          (s?.state === "current" ? "current" : "") +
          '"><input type="checkbox" aria-label="' +
          esc(t.name) +
          '" data-toggle="' +
          i +
          '" ' +
          checked(t.enabled !== false) +
          " " +
          (run ? "disabled" : "") +
          ">" +
          tile(d) +
          '<div class="details" data-do="edit:' +
          i +
          '"><strong>' +
          esc(t.name) +
          "</strong><small>" +
          esc(s?.text || detail(t, d)) +
          "</small></div>" +
          (s
            ? tag(
                {
                  done: "已完成",
                  skip: "已跳过",
                  error: "异常",
                  current: paused ? "已暂停" : "执行中",
                  stop: "已停止",
                }[s.state],
                s.state === "error" ? "error" : s.state === "skip" ? "warn" : "",
              )
            : "") +
          (run
            ? ""
            : (t.name === "采集" && !s ? btn("edit:" + i, "编辑路线", "", "link routeLink") : "") +
              '<div class="tools">' +
              (i ? tool("up:" + i, "up", "上移") : "") +
              (i !== q.length - 1 ? tool("down:" + i, "down", "下移") : "") +
              tool("edit:" + i, "tune", "任务设置") +
              tool("remove:" + i, "close", "移出队列") +
              "</div>") +
          "</div>"
        );
      })
      .join("") ||
    '<div class="empty">还没有安排任务<br>' + btn("view:grid", "去任务库挑选", "plus", "link") + "</div>";
  $("#controls").innerHTML = run
    ? btn(paused ? "continue" : "pause", paused ? "继续执行" : "暂停", paused ? "play" : "pause", "primary") +
      btn("skip", "跳过当前", "", "", activeName ? "" : "disabled") +
      btn("stop", "停止", "stop", "stop")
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
function device() {
  if (!$("#device")) return;
  const loc = locationInfo;
  $("#device").innerHTML =
    '<div class="bar"><div class="title"><h2>MuMu 12</h2><small>:' +
    p().port +
    " · " +
    esc(p().channel === "TapTap" ? "TapTap" : "yuedong") +
    "</small></div>" +
    tag(frame ? (run ? "接收画面" : "上次画面") : run ? "连接中" : "未连接", frame || run ? "" : "idle") +
    "</div>" +
    '<div class="preview">' +
    (frame
      ? '<img alt="上次采集的画面" data-do="photo" src="' + frame.url + '">'
      : run
        ? icon("refresh") + "<strong>正在连接 MuMu</strong><small>请保持角色停在游戏主界面</small>"
        : icon("device") + "<strong>等待游戏画面</strong><small>进入角色主界面后，点击只读定位</small>") +
    "</div>" +
    '<div class="bar"><small>' +
    esc(
      loc?.ok
        ? loc.map + "  (" + loc.x + ", " + loc.y + ")"
        : frame
          ? frame.width + " × " + frame.height
          : "本地 ADB 连接",
    ) +
    "</small>" +
    btn("inspect", "只读定位", "pin", "", run ? "disabled" : "") +
    "</div>";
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
    btn("view:home", "查看队列  ·  " + p().queue.length, "home") +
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
  $("#items").innerHTML =
    tasks
      .map((d, i) => {
        if (group === "不可用" ? !d.reason : d.reason || (group !== "全部" && group !== d.group)) return "";
        if (
          ![d.name, d.map, d.desc, d.group, ...d.points.map((x) => [x.map, x.site, x.item].join(" "))]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim())
        )
          return "";
        const j = p().queue.findIndex((t) => t.name === d.name);
        return (
          '<section class="panel card ' +
          (j >= 0 ? "chosen" : "") +
          '"><div class="title">' +
          tile(d) +
          '<div class="details"><strong>' +
          esc(d.name) +
          "</strong><small>" +
          esc([d.group, d.map, d.cd].filter(Boolean).join(" · ")) +
          "</small></div></div><p>" +
          esc(d.desc || d.name) +
          '</p><div class="bar"><small>' +
          esc(d.points.length ? d.points.length + " 项可选" : d.time || "不限时辰") +
          "</small>" +
          (d.reason
            ? tag(d.reason, "warn")
            : btn(
                j < 0 ? "add:" + i : "edit:" + j,
                j < 0 ? "加入队列" : "已加入",
                j < 0 ? "plus" : "check",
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
      checked(p()[k]) +
      ">",
    hint,
  );
}
function settingSelect(k, quick = false) {
  const light = k === "jump";
  const title = light ? "已激发轻功" : "所属门派";
  const list = light ? ["不使用轻功", ...jumps] : guilds;
  const value = p()[k] || (light ? "不使用轻功" : "无");
  return field(
    title,
    '<select aria-label="' +
      title +
      '" data-' +
      (quick ? "basic" : "prop") +
      '="' +
      k +
      '">' +
      options(list, value) +
      "</select>",
  );
}
function openBasics() {
  show(
    "基础设置",
    '<div class="basicsBody"><div class="basicsGroups"><section><h3>' +
      icon("map") +
      "寻路与交通</h3>" +
      settingSelect("jump", true) +
      settingSwitch("ticket", true) +
      settingSwitch("carter", true) +
      "</section><section><h3>" +
      icon("user") +
      "角色与任务</h3>" +
      settingSelect("guild", true) +
      settingSwitch("small", true) +
      settingSwitch("key", true) +
      '</section></div><div class="dailyOptions">' +
      settingSwitch("scheduled", true) +
      '<input type="time" data-basic="at" aria-label="每日启动时间" required value="' +
      esc(p().at || "08:00") +
      '"></div><div class="basicHint" role="status"></div></div>',
    '<span class="basicPlan">' +
      icon("user") +
      esc(p().name) +
      "</span>" +
      btn("dismiss", "取消") +
      btn("saveBasics", "保存设置", "check", "primary"),
  );
  modal.className = "basicsModal";
  updateBasics();
}
function readBasics() {
  const draft = {};
  for (const el of modal.querySelectorAll("[data-basic]")) {
    draft[el.dataset.basic] = el.type === "checkbox" ? el.checked : el.value === "不使用轻功" ? "" : el.value;
  }
  return draft;
}
function basicsChanges(a, draft) {
  const execution =
    ["ticket", "carter", "key", "small"].some((k) => !!a[k] !== draft[k]) ||
    (a.jump || "") !== draft.jump ||
    (a.guild || "无") !== draft.guild;
  const time = (a.at || "08:00") !== draft.at;
  return {
    execution,
    changed: execution || time || !!a.scheduled !== draft.scheduled,
    confirm: draft.scheduled && (!a.scheduled || execution || time),
  };
}
function updateBasics() {
  const draft = readBasics();
  const { execution, changed, confirm } = basicsChanges(p(), draft);
  const warnings = [];
  if (state.checkpoints[p().id] && execution)
    warnings.push("断点会保留。只有设置与中断时一致，才能继续原行程。");
  if (confirm) warnings.push("下一步请确认每日计划。取消确认会保留设置并关闭定时。");
  const hint = modal.querySelector(".basicHint");
  hint.textContent = warnings.join(" ");
  hint.hidden = !warnings.length;
  const commit = modal.querySelector('[data-do="saveBasics"]');
  commit.disabled = !changed || !modal.querySelector('[data-basic="at"]').validity.valid;
  commit.innerHTML = icon("check") + (confirm ? "保存并核对计划" : "保存设置");
}
async function saveBasics() {
  const a = p(),
    draft = readBasics();
  const { execution, changed, confirm } = basicsChanges(a, draft);
  if (!changed || !modal.querySelector('[data-basic="at"]').reportValidity()) return;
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
    settingSelect("guild") +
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
    settingSelect("jump") +
    settingSwitch("ticket") +
    settingSwitch("carter") +
    settingSwitch("key") +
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
  购物: "购物需在场逐笔确认商品、数量和金额。",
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
    "<p>角色亲自采集，按右侧顺序逐点前往。遇到空点会跳过，全程不用傀儡。</p>" +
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
function edit(d, i = -1) {
  if (run) return;
  pointQuery = "";
  const t = i < 0 ? { name: d.name, enabled: true, selected: {} } : structuredClone(p().queue[i]);
  t.selected ??= {};
  editing = { d, t, i };
  if (d.name === "采集") return routeEditor();
  show(
    d.name,
    "<p>" +
      esc(d.desc || d.name) +
      '</p><div class="title">' +
      [d.group, d.map, d.x >= 0 ? d.x + ", " + d.y : "", d.time, d.cd]
        .filter(Boolean)
        .map((x) => tag(x))
        .join("") +
      "</div><br>" +
      (d.options.length
        ? field(
            "执行选项",
            '<select id="option">' + options(d.options, t.value ?? d.options[0]) + "</select>",
          )
        : "") +
      (d.points.length
        ? '<input type="search" id="pointSearch" placeholder="筛选地图、资源或商店"><div class="choices" id="points"></div><div class="bar"><span id="pointSummary"></span>' +
          btn("reset", "清空选择", "", "link") +
          "</div>"
        : "") +
      (confirmationHints[d.name] ? '<div class="notice">' + confirmationHints[d.name] + "</div>" : ""),
    (i >= 0 ? btn("remove:" + i, "移出队列", "", "plain") : "") +
      btn("dismiss", "取消") +
      btn("commit", i < 0 ? "加入队列" : "保存设置", "check", "primary"),
  );
  if (d.points.length) {
    points();
    $("#pointSearch").oninput = (e) => {
      pointQuery = e.target.value;
      points();
    };
  }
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
  const { d, t } = editing;
  $("#pointSummary").textContent =
    "已选 " + Object.keys(t.selected).length + " 项" + (d.name === "购物" ? " · " + estimate(d, t) : "");
}
function points() {
  const { d, t } = editing;
  if (d.name === "采集") {
    const entries = [];
    editing.matches = [];
    d.points.forEach((x, index) => {
      const place = x.map + " (" + x.site.replace("_", ", ") + ")";
      if (editing.map && x.map !== editing.map) return;
      if (!(place + x.item).replaceAll(" ", "").includes(pointQuery.replaceAll(" ", "").replace("，", ",")))
        return;
      editing.matches.push(index);
      entries.push(
        '<label class="choice"><input type="checkbox" data-point="' +
          index +
          '" ' +
          checked(t.selected[index]) +
          "><span>" +
          esc(x.item) +
          "</span><small>" +
          esc(place) +
          "</small></label>",
      );
    });
    $("#points").innerHTML = entries.join("") || '<div class="empty">没有匹配的资源点</div>';
    $("#matchCount").textContent = entries.length + " 个资源点";
    $("#routeAll").disabled = (!editing.map && !pointQuery.trim()) || !entries.length;
    $("#routeAll").textContent = pointQuery.trim() ? "添加匹配项" : "添加本图";
    renderRoute();
    return;
  }
  $("#points").innerHTML =
    d.points
      .map((x, i) => {
        const name = [x.map, x.site.replace("_", ","), x.item].join(" · ");
        if (!name.includes(pointQuery.trim())) return "";
        return (
          '<label class="choice"><input data-point="' +
          i +
          '" type="checkbox" ' +
          checked(t.selected[i]) +
          "><span>" +
          esc(name) +
          "</span>" +
          (x.price !== undefined
            ? "<small>" +
              x.price +
              ' 两</small><input type="number" min="1" max="' +
              x.max +
              '" data-qty="' +
              i +
              '" value="' +
              (t.selected[i] || 1) +
              '" ' +
              (t.selected[i] ? "" : "disabled") +
              ">"
            : "") +
          "</label>"
        );
      })
      .join("") || "<p>没有匹配项</p>";
  pointSummary();
}
function taskPreview(t) {
  const d = def(t.name);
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
  if (d.options.length) parts.push(t.value ?? d.options[0]);
  if (d.points.length) parts.push(Object.keys(t.selected || {}).length + " 项明细");
  if (t.name === "购物") parts.push("全单" + estimate(d, t));
  return esc(parts.join(" · "));
}
function reviewNotice(discard = false) {
  const records = Object.values(state.checkpoints[p().id]?.review || {}).flat();
  if (!records.length) return "";
  return (
    '<div class="notice"><strong>请在游戏内核对以下操作</strong><br>' +
    (discard
      ? "放弃断点会清除这些记录，重新执行时可能重复扣款或领取。"
      : "上次已确认，结果未知。继续时会跳过这些操作，漏掉的项目请手动补做。") +
    '<div class="choices">' +
    records.map(esc).join("<br>") +
    "</div></div>"
  );
}
function confirmRun(mode) {
  const list = enabled();
  const reminders = list.map((t) => confirmationHints[t.name]).filter(Boolean);
  const review = mode === "resume" ? reviewNotice() : "";
  const pending = mode === "resume" && state.checkpoints[p().id];
  const current = pending?.current;
  if (mode === "resume" && !review) reminders.unshift("上次中断的点位会重新执行，请先核对已完成的操作。");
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
      (p().key ? "<br>允许在刘氏别院使用钥匙" : "") +
      (mode === "scheduled" ? "<br>每日 " + esc(p().at) + " 启动，存在未完成记录时跳过" : "") +
      (pending?.startedAt
        ? "<br>开始于 " + esc(new Date(pending.startedAt).toLocaleString("zh-CN", { hour12: false }))
        : "") +
      (last ? "<br>中断于 " + esc(last) : "") +
      "</div>" +
      review +
      '<div class="choices"><p>' +
      list.map(taskPreview).join("<br>") +
      "</p></div>" +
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
    { toggle, prop, point, qty } = el.dataset;
  if (point != null || qty != null) {
    const i = point ?? qty,
      t = editing.t,
      n = modal.querySelector('[data-qty="' + i + '"]');
    if (point != null && n) n.disabled = !el.checked;
    if (point != null && !el.checked) delete t.selected[i];
    else {
      if (n && !n.checkValidity()) {
        n.value = 1;
      }
      t.selected[i] = n ? Number(n.value) : 1;
    }
    if (editing.d.name === "采集") renderRoute();
    else pointSummary();
    return;
  }
  if (run) return;
  if (el.id === "profile") {
    state.active = Number(el.value);
    status = {};
    frame = locationInfo = null;
  } else if (el.id === "port") {
    if (!el.value || !el.checkValidity()) {
      el.value = p().port;
      return notify("请输入有效的端口");
    }
    p().port = Number(el.value);
    frame = locationInfo = null;
  } else if (toggle != null) {
    const t = p().queue[toggle];
    if (el.checked && def(t.name).points.length && !Object.keys(t.selected || {}).length) {
      el.checked = false;
      edit(def(t.name), Number(toggle));
      editing.t.enabled = true;
      return;
    }
    t.enabled = el.checked;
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
    p()[prop] =
      el.type === "checkbox"
        ? el.checked
        : el.type === "number"
          ? Number(el.value)
          : el.value === "不使用轻功"
            ? ""
            : el.value.trim();
  } else return;
  if (
    (el.id === "port" || toggle != null || (prop && prop !== "at" && prop !== "scheduled")) &&
    p().scheduled
  ) {
    p().scheduled = false;
    notify("配置已更改，请重新启用每日计划");
    if (view === "tune") settings();
  }
  await save();
  if (prop || el.id === "port") header();
  else render();
}
async function action(cmd) {
  const [k, s] = cmd.split(":"),
    i = Number(s),
    q = p().queue;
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
    const ticket = ++discovery;
    const expired = () =>
      ticket !== discovery || id !== state.active || run || ask || modal.open || view !== "tune";
    let list;
    try {
      list = await request("discover");
    } catch (err) {
      if (expired()) return;
      throw err;
    }
    if (expired()) return;
    if (!list.length) return notify("未找到运行中的实例，可手动填写端口");
    return show(
      "选择正在运行的实例",
      list
        .map(
          (x) =>
            '<div class="field">' +
            esc(x.name) +
            btn("port:" + x.port, "端口 " + x.port, "device") +
            "</div>",
        )
        .join(""),
      "",
    );
  }
  if (k === "edit") return edit(def(q[i].name), i);
  if (k === "add") return edit(tasks[i]);
  if (["routeUp", "routeDown", "routeDrop", "routeAll"].includes(k)) {
    const { t } = editing;
    if (k === "routeAll") {
      if (!editing.map && !pointQuery.trim()) return;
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
    const { d, t, i: idx } = editing;
    if (d.points.length && !Object.keys(t.selected).length) return notify("请先勾选明细");
    if (d.options.length) t.value = d.options[$("#option").selectedIndex];
    if (idx < 0) q.push(t);
    else q[idx] = t;
    hide();
  } else if (k === "port") {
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
    if (s !== "copy") a.queue = [{ name: "定位检查" }];
    state.profiles.push(a);
    state.active = a.id;
    frame = locationInfo = null;
    hide();
  } else if (k === "remove") {
    q.splice(i, 1);
    hide();
  } else if (k === "up" || k === "down") q.splice(i + (k === "up" ? -1 : 1), 0, q.splice(i, 1)[0]);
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
  } else render();
  if (invalidated) notify("队列或设备已更改，请重新启用每日计划");
}
function event(e) {
  if (e.type === "record") {
    state.history.unshift(e.item);
    state.history.length = Math.min(250, state.history.length);
    logs();
    return;
  }
  if (e.type === "frame") {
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
    discovery++;
    hide();
    run = true;
    paused = false;
    status = {};
    frame = locationInfo = null;
    activeName = null;
    view = "home";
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
  if (e.type === "progress") {
    activeName = e.name;
    status[e.name] = { state: "current", text: e.point + " · " + (e.index + 1) + " / " + e.total };
  }
  if (e.type === "pause") paused = e.on;
  if (e.type === "result") {
    activeName = null;
    status[e.name] = { state: e.status, text: "完成 " + e.complete + " · 跳过 " + e.skipped };
  }
  if (["end", "stopped", "failure"].includes(e.type)) {
    if (modal.open) hide();
    run = false;
    paused = false;
    activeName = null;
    state.checkpoints = e.checkpoints;
    if (e.name) status[e.name] = { state: e.type === "failure" ? "error" : "stop", text: e.text };
    if (e.type === "failure") notify(e.text);
    render();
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
  if (e.target.dataset.basic) updateBasics();
});
window.desk.subscribe(event);
request("init")
  .then(take)
  .catch((err) => notify(err.message));
