const fs = require("node:fs");
const path = require("node:path");
const Schedule = require("./ui/schedule.js");

// Keep the irreversible tap separate from queue edits, retries and
// discarded checkpoints. Only the local main process writes this file.
function readTrials(dir) {
  const file = path.join(dir, "jiuyou.json");
  if (!fs.existsSync(file)) return {};
  const entries = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    !entries ||
    typeof entries !== "object" ||
    Array.isArray(entries) ||
    !Object.entries(entries).every(
      ([key, x]) => key.startsWith("[") && Number.isSafeInteger(x?.at) && x.at > 0,
    )
  )
    throw Error("九幽记录异常，未开启试炼");
  return entries;
}
function recordTrial(dir, p, now, settled) {
  const key = Schedule.cooldownKey(p);
  const file = path.join(dir, "jiuyou.json"),
    draft = file + ".pending";
  fs.mkdirSync(dir, { recursive: true });
  const fd = fs.openSync(draft, "wx");
  let closed = false;
  try {
    const entries = readTrials(dir);
    const prev = entries[key];
    if (prev && (prev.at > now.getTime() || (!settled && Schedule.thisWeek(prev.at, now)))) return false;
    entries[key] = { at: now.getTime(), stage: settled ? "settled" : "confirming" };
    fs.writeFileSync(fd, JSON.stringify(entries, null, 2));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    closed = true;
    fs.renameSync(draft, file);
    return true;
  } finally {
    if (!closed) fs.closeSync(fd);
    if (fs.existsSync(draft)) fs.unlinkSync(draft);
  }
}
const reserveTrial = (dir, p, now = new Date()) => recordTrial(dir, p, now, false);
const finishTrial = (dir, p, now = new Date()) => recordTrial(dir, p, now, true);
module.exports = { readTrials, reserveTrial, finishTrial };
