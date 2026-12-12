// Shared by the renderer, the main process and the shute worker.
const Dungeons = (() => {
  const limit = 4;
  const names = [
    "血衣楼",
    "墨门遗迹",
    "铁仞门",
    "枯骨门",
    "天一教",
    "燕王府",
    "厂狱",
    "刘氏别院",
    "碧游教",
    "碧游总坛·普通",
    "碧游总坛·追魂",
    "武林大会",
  ];
  function count(t) {
    if (!names.includes(t.name)) return 0;
    const n =
      t.value == null
        ? 1
        : t.name === "武林大会"
          ? Number(/^(?:追忆|登峰)-([1-3])次$/.exec(t.value)?.[1])
          : t.value;
    if (t.loop) throw Error(t.name + " · 副本只支持执行一次，不能循环");
    if (!Number.isInteger(n) || n < 1 || n > 3) throw Error(t.name + " · 副本每项可安排 1 至 3 次");
    return n;
  }
  function total(queue) {
    return queue.reduce((n, t) => n + (t.enabled === false ? 0 : count(t)), 0);
  }
  function validate(queue) {
    if (total(queue) > limit) throw Error("副本每日合计最多 4 次，请在副本卡中调整次数");
  }
  // The game account itself is never read. As for cooldowns, the same
  // instance, channel and character note share one allowance across plans.
  const key = (p) => JSON.stringify([p.port, p.channel, p.role]);
  const day = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
  function usage(record, now) {
    if (record?.day !== day(now)) return 0;
    if (!Number.isInteger(record.used) || record.used < 0 || record.used > limit)
      throw Error("副本次数记录异常");
    return record.used;
  }
  function record(record, now = new Date()) {
    const used = usage(record, now);
    if (used >= limit) throw Error("本机今日已记录 4 次副本，停止进本");
    return { day: day(now), used: used + 1 };
  }
  return { limit, names, count, total, validate, key, usage, record };
})();
if (typeof module !== "undefined") module.exports = Dungeons;
