const fs = require("node:fs");
const path = require("node:path");
const { gamePackage } = require("./adb.cjs");
const Dungeons = require("./ui/dungeons.js");
const { cooldownKey, attempted, trial } = require("./ui/schedule.js");
const { readTrials } = require("./jiuyou-store.cjs");
function initial() {
  return {
    active: 1,
    profiles: [
      {
        id: 1,
        port: 16384,
        channel: "TapTap",
        dpi: 0,
        name: "日常方案",
        role: "默认角色",
        guild: "无",
        timeout: 20,
        at: "08:00",
        queue: [
          { name: "定位检查", enabled: true },
          { name: "采集", enabled: false, selected: { 30: 1, 29: 1 }, order: [30, 29] },
          { name: "世界地图巡检", enabled: false },
        ],
      },
    ],
    history: [],
    cooldowns: {},
    checkpoints: {},
    last: {},
  };
}
function dayKey(now) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
}
function scanMode(profile, mode) {
  if (mode === "recognize") return "only";
  if (!["start", "resume", "scheduled"].includes(mode) || profile.autoRole === false) return "";
  const stationary = ["定位检查", "世界地图巡检", "收取资源"];
  return profile.queue.some((t) => t.enabled !== false && !stationary.includes(t.name)) ? "before" : "";
}
function recordRole(state, p, scan, info) {
  const current = state.profiles.find((x) => x.id === state.active);
  if (!["only", "before"].includes(scan) || current?.id !== p.id || cooldownKey(current) !== cooldownKey(p))
    throw Error("当前方案已切换，识别结果未应用");
  const updated = {
    ...state,
    profiles: state.profiles.map((x) => (x.id === p.id ? { ...x, roleInfo: info } : x)),
  };
  // A standalone scan can inspect another character. Only the active run
  // can bind its checkpoint to the guild used for task expansion.
  const trip = scan === "before" && state.checkpoints[p.id];
  if (trip) {
    if (trip.guild && trip.guild !== info.guild) throw Error("门派与断点记录不符，请核对当前角色");
    updated.checkpoints = { ...state.checkpoints, [p.id]: { ...trip, guild: info.guild } };
  }
  return updated;
}
function due(state, now) {
  const p = state.profiles.find((x) => x.id === state.active);
  if (!p?.scheduled || !state.accepted || state.last[p.id] === dayKey(now)) return false;
  if (
    p.queue?.some((t) => t.name === "九幽" && t.enabled !== false) &&
    !p.queue.some((t) => t.name !== "九幽" && t.enabled !== false) &&
    attempted(state.cooldowns?.[cooldownKey(p)], now)
  )
    return false;
  const [hour, min] = p.at.split(":").map(Number);
  return now.getHours() === hour && now.getMinutes() === min;
}
// The editor writes the first option on save, even when the user did not
// change it. Only the pinned catalog can establish which value is equivalent.
let firstOptions;
function taskParameter(name, value) {
  if (value == null) return null;
  if (!firstOptions) {
    const { sourcePath } = require("./shute.cjs");
    if (!fs.existsSync(sourcePath)) return value;
    const { setup, catalog } = require("./plans.cjs");
    const { tasks } = catalog(setup({ getStorage() {}, setStorage() {} }));
    firstOptions = new Map(tasks.map((t) => [t.name, t.options[0] ?? true]));
  }
  return value === firstOptions.get(name) ? null : value;
}
function signature(port, p) {
  // Match the defaults in plans.setup, plans.expand and engine.configure.
  const queue = p.queue.map(({ name, enabled, selected, value, ...other }) => {
    if (name === "采集") {
      // Legacy shute emits selected points in numeric catalog order. Ignore
      // removed and duplicate entries, then append the remaining selections.
      const points = new Set(
        Object.keys(selected ?? {})
          .map(Number)
          .sort((a, b) => a - b),
      );
      const order = Array.isArray(other.order) ? other.order : [];
      other.order = [...new Set([...order, ...points])].filter((index) => points.has(index));
    }
    return {
      name,
      enabled: enabled !== false,
      selected: selected ?? {},
      value: taskParameter(name, value),
      ...other,
    };
  });
  return JSON.stringify([
    port,
    p.role,
    p.id,
    queue,
    p.guild || "无",
    !!p.small,
    p.jump || "",
    !!p.ticket,
    !!p.carter,
    !!p.key,
    p.dpi ?? 240,
    ...(p.channel === "原脚本（yuedong）" ? [] : [p.channel]),
    ...(p.autoRole === false || p.useJump === false
      ? [{ autoRole: p.autoRole !== false, useJump: p.useJump !== false }]
      : []),
    ...(p.travel || p.formations ? [{ travel: p.travel, formations: p.formations }] : []),
  ]);
}
function matchesCheckpoint(saved, current) {
  if (saved === current) return true;
  // Older checkpoints kept raw control values. Rebuild the old key from
  // its own settings, never from the currently selected profile.
  try {
    const row = JSON.parse(saved);
    if (!Array.isArray(row) || (row.length !== 11 && row.length !== 12)) return false;
    const [
      port,
      role,
      id,
      queue,
      guild,
      small,
      jump,
      ticket,
      carter,
      key,
      dpi,
      channel = "原脚本（yuedong）",
    ] = row;
    const previous = { role, id, queue, guild, small, jump, ticket, carter, key, dpi, channel };
    return signature(port, previous) === current;
  } catch {
    return false;
  }
}
function migrate(state) {
  // Older versions shared one global port. An inactive plan may have been
  // approved on a different instance, so do not reuse its schedule blindly.
  for (const p of state.profiles) {
    p.channel ??= "原脚本（yuedong）";
    // Missing DPI in an old plan meant fixed 240. Only explicit zero is auto.
    p.dpi ??= 240;
    gamePackage(p.channel);
    if (p.scheduled && Dungeons.total(p.queue) > Dungeons.limit) {
      p.scheduled = false;
      state.history.unshift({
        time: Date.now(),
        level: "warn",
        text: p.name + " · 副本安排超过每日 4 次，已暂停定时。请打开副本卡调整。",
      });
    }
    // Keep the old manual fields in the checkpoint signature. Import their
    // values once. An explicit null means the user changed characters.
    if (p.roleInfo === undefined && (p.jump || (p.guild && p.guild !== "无")))
      p.roleInfo = { guild: p.guild || "无", jump: p.jump || "", standby: "", at: 0 };
    if (p.port == null) {
      p.port = state.port ?? 16384;
      if (p.scheduled) {
        p.scheduled = false;
        state.history.unshift({
          time: Date.now(),
          level: "warn",
          text: p.name + " · 已升级为独立端口，请核对 MuMu 实例后重新开启定时。",
        });
      }
    }
  }
  delete state.port;
  return state;
}
function nextSettings(state, arg) {
  if (!Array.isArray(arg.profiles) || !arg.profiles.some((p) => p.id === arg.active))
    throw Error("请选择有效的方案");
  const ids = new Set();
  for (const p of arg.profiles) {
    if (ids.has(p.id) || !Number.isSafeInteger(p.id) || !Array.isArray(p.queue))
      throw Error("方案编号或队列无效");
    ids.add(p.id);
    gamePackage(p.channel);
    if (!Number.isInteger(p.port) || p.port < 1024 || p.port > 65535) throw Error("请输入有效的本地端口");
    if (p.scheduled && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.at)) throw Error("定时时间无效");
    const prev = state.profiles.find((x) => x.id === p.id);
    // Only the scanner owns observations. Never accept stale renderer data
    // when changing roles or emulator instances, or duplicating a profile.
    if (!prev || cooldownKey(prev) !== cooldownKey(p)) p.roleInfo = null;
    else if (prev.roleInfo !== undefined) p.roleInfo = prev.roleInfo;
    else delete p.roleInfo;
    if (p.scheduled && (!prev || signature(prev.port, prev) !== signature(p.port, p)))
      throw Error("执行配置已更改，请核对设备并重新启用定时");
    if (p.scheduled) Dungeons.validate(p.queue);
  }
  const next = { ...state, profiles: arg.profiles, active: arg.active, accepted: arg.accepted === true };
  for (const field of ["checkpoints", "last"]) {
    next[field] = Object.fromEntries(Object.entries(state[field]).filter(([id]) => ids.has(Number(id))));
  }
  return next;
}
function beginRun(state, mode, p, now = new Date()) {
  if (mode === "inspect") return [];
  const key = signature(p.port, p);
  const pending = state.checkpoints[p.id];
  if (mode === "resume" && !matchesCheckpoint(pending?.key, key))
    throw Error("配置已更改，请还原设置或放弃断点后重新开始");
  Dungeons.validate(p.queue);
  if (
    mode === "resume" &&
    (pending.escort || !scanMode(p, mode)) &&
    pending.guild &&
    pending.guild !== (p.roleInfo?.guild || "无")
  )
    throw Error("当前门派与断点不符，请核对角色");
  if (mode !== "resume" && pending) throw Error("已有未完成的行程，请继续执行或先放弃断点");
  if (due(state, now)) state.last[p.id] = dayKey(now);
  if (pending) return pending.points;
  state.checkpoints[p.id] = { key, points: [], id: p.id, plan: p.name };
  return [];
}
function finishRun(state, mode, p, outcome, progressed) {
  if (mode === "inspect") return;
  // The worker announces progress before acting, but records the point only after it finishes.
  const unused = mode !== "resume" && !progressed && state.checkpoints[p.id]?.points.length === 0;
  if (outcome === "end" || unused) delete state.checkpoints[p.id];
}
function save(dir, state) {
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, "plans.json");
  const draft = dest + ".pending";
  try {
    fs.writeFileSync(draft, JSON.stringify(state, null, 2), { flush: true });
    fs.renameSync(draft, dest);
  } finally {
    if (fs.existsSync(draft)) fs.unlinkSync(draft);
  }
}
function read(dir) {
  const file = path.join(dir, "plans.json");
  const state = fs.existsSync(file) ? migrate(JSON.parse(fs.readFileSync(file, "utf8"))) : initial();
  for (const [key, { at }] of Object.entries(readTrials(dir))) {
    const cd = (state.cooldowns[key] ??= {});
    cd[trial] = Math.max(cd[trial] || 0, at);
  }
  return state;
}
module.exports = {
  scanMode,
  recordRole,
  initial,
  dayKey,
  due,
  signature,
  cooldownKey,
  save,
  read,
  migrate,
  nextSettings,
  beginRun,
  finishRun,
};
