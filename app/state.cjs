const fs = require("node:fs");
const path = require("node:path");
function initial() {
  return {
    port: 16384,
    active: 1,
    profiles: [
      {
        id: 1,
        name: "日常方案",
        role: "默认角色",
        guild: "无",
        timeout: 20,
        at: "08:00",
        queue: [
          { name: "定位检查", enabled: true },
          { name: "世界地图巡检", enabled: false },
          { name: "收取资源", enabled: false },
          { name: "采集", enabled: false, selected: {} },
          { name: "南阳药铺", enabled: false },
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
function due(state, now) {
  const p = state.profiles.find((x) => x.id === state.active);
  if (!p?.scheduled || !state.accepted || state.last[p.id] === dayKey(now)) return false;
  const [hour, min] = p.at.split(":").map(Number);
  return now.getHours() === hour && now.getMinutes() === min;
}
function signature(port, p) {
  return JSON.stringify([
    port,
    p.role,
    p.id,
    p.queue,
    p.guild,
    p.small,
    p.jump,
    p.ticket,
    p.carter,
    p.key,
    p.dpi,
  ]);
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
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : initial();
}
module.exports = { initial, dayKey, due, signature, save, read };
