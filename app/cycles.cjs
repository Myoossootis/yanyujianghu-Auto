// shute's CircleAction runs only after the ordinary queue. Use its per-point
// cooldowns, but wait outside the device so pause, stop and timeout stay usable.
function cycleSlots(v, groups, cooldowns = {}, deferred = {}) {
  const slots = groups.flatMap(({ task, actions }) =>
    actions.map((action, index) => ({ name: task.name, action, index, total: actions.length })),
  );
  for (const slot of slots) {
    const a = slot.action;
    if (a.stage !== "circle" || !a.cd) throw Error(a.name + " · 不能循环");
    const delay = v.time.formatTime(a.cd);
    if (!Number.isFinite(delay) || delay <= 0) throw Error(a.name + " · 冷却时间无效");
    // Same travel floor as shute step 32. Short stationary jobs are exempt.
    slot.delay = slots.length > 1 && !a.map.includes("原地") ? Math.max(900000, delay) : delay;
    const last = cooldowns[a.id];
    slot.next = Math.max(last ? last + slot.delay : 0, deferred[a.id] || 0);
    if (!Number.isFinite(slot.next)) throw Error(a.name + " · 冷却记录无效");
  }
  return slots;
}
function isSkipped(v, err) {
  return (
    err instanceof v.error.ActionDisabled ||
    err instanceof v.error.InCD ||
    err instanceof v.error.ActionCompleted
  );
}
async function runCycles(v, slots, { now = Date.now, wait, execute, result }) {
  while (slots.length) {
    const slot = slots.reduce((a, b) => (a.next <= b.next ? a : b));
    if (slot.next > now()) {
      await wait(slot);
      continue;
    }
    let skipped = "";
    try {
      await execute(slot);
    } catch (err) {
      if (!isSkipped(v, err)) throw err;
      skipped = err.message || "未满足执行条件";
    }
    // Never count an unsuccessful lookup as a harvest. Give it a local
    // retry time anyway, otherwise an empty point would be tapped in a loop.
    const end = now();
    slot.next = end + slot.delay;
    await result({ name: slot.name, id: slot.action.id, cd: skipped ? 0 : end, next: slot.next, skipped });
  }
}
module.exports = { cycleSlots, runCycles, isSkipped };
