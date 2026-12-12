const Dungeons = require("./ui/dungeons.js");
// The original menu saves these fields on the role, outside of the map
// selector. The desktop keeps them with each plan and uses a fresh shute VM.
const hunt = { cost: 6, count: 40, max: 3000 };
const kinds = ["套路", "内功", "轻功"];
const defaults = { actor: "主角", slot: 0, kind: "内功", rounds: [1, 1, 1, 1, 1] };
function trainingOptions(c, name) {
  if (name === "打野") return { hunt };
  if (name === "乙型傀儡" || name === "喝茶") {
    const actors = Object.keys(c.ImageSet.ActorName).filter((k) => c.ImageSet.ActorName[k]?.name === k);
    if (name === "喝茶") return { tea: { actors } };
    return { training: { actors, kinds, defaults } };
  }
  return {};
}
function configureTraining(v, d, t) {
  if ((t.beatCount !== undefined && !d.hunt) || (t.puppet !== undefined && !d.training))
    throw Error("训练参数与任务不匹配");
  if (d.hunt) {
    const count = t.beatCount === undefined ? hunt.count : t.beatCount;
    if (!Number.isInteger(count) || count < 1 || count > hunt.max)
      throw Error("打野组数须为 1 至 " + hunt.max + " 的整数");
    v.role.ext.beatCount = count;
  }
  if (!d.training) return;
  const p = t.puppet === undefined ? defaults : t.puppet;
  if (
    !p ||
    (p.repair !== undefined && typeof p.repair !== "boolean") ||
    !kinds.includes(p.kind) ||
    !Number.isInteger(p.slot) ||
    p.slot < 0 ||
    p.slot > 4 ||
    !(p.actor === "主角" || (p.slot === 0 && d.training.actors.includes(p.actor)))
  )
    throw Error("乙型傀儡训练角色或类型无效");
  if (
    !Array.isArray(p.rounds) ||
    p.rounds.length < 1 ||
    p.rounds.length > 5 ||
    !Array.from(p.rounds).every((n) => Number.isInteger(n) && n >= 1 && n <= 5)
  )
    throw Error("乙型傀儡可训练 1 至 5 轮，每轮 1 至 5 具");
  if (
    (p.rounds.reduce((sum, n) => sum + n, 0) > 5 || (p.rounds.length > 1 && p.rounds.at(-1) !== 1)) &&
    p.confirmed !== true
  )
    throw Error("请在乙型傀儡设置中核对轮次和数量");
  const ext = v.role.ext;
  ext.puppetActorName = p.actor;
  ext.puppetActorNumber = p.slot;
  ext.puppetTrainingType = p.kind;
  for (let i = 0; i < 5; i++) ext["puppetNumber" + i] = p.rounds[i] ?? 0;
}
function roundTotal(t) {
  if (t.name === "打野") return t.beatCount ?? hunt.count;
  if (t.name === "乙型傀儡") return (t.puppet ?? defaults).rounds.length;
  return Dungeons.count(t);
}
module.exports = { trainingOptions, configureTraining, roundTotal };
