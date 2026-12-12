// Shared by the queue, the scheduler and the route worker.
const Schedule = (() => {
  function cooldownKey(p) {
    const key = [p.port, p.role];
    if (p.channel !== "原脚本（yuedong）") key.push(p.channel);
    return JSON.stringify(key);
  }
  const trial = "weekly/九幽/试炼";
  // Monday 05:00 in China is Sunday 21:00 UTC, independent of the PC time zone.
  function weekStart(now) {
    const date = new Date(now.getTime() + 3 * 3600000);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    return date.getTime() - 3 * 3600000;
  }
  function thisWeek(stamp, now = new Date()) {
    return Number.isSafeInteger(stamp) && stamp >= weekStart(now) && stamp <= now.getTime();
  }
  const attempted = (cooldowns, now = new Date()) =>
    thisWeek(cooldowns?.[trial], now) || cooldowns?.[trial] > now.getTime();
  return { cooldownKey, trial, attempted, thisWeek, weekStart };
})();
if (typeof module !== "undefined") module.exports = Schedule;
