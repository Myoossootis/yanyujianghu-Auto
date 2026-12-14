const { escortView } = require("./escort-vision.cjs");
const travel = 5 * 60_000;

// Two fresh, agreeing frames before input. Animation, unreadable text and
// an unexpected dialog are not permission to try a different button.
async function stable(h, read, accept, message, attempts = 7) {
  let previous;
  for (let i = 0; i < attempts; i++) {
    if (i) h.sleep(280);
    const value = await read();
    if (!accept(value)) {
      previous = undefined;
      continue;
    }
    const key = JSON.stringify(value);
    if (previous === key) return value;
    previous = key;
  }
  throw Error(message);
}
async function selectPartner(h, view) {
  const page = () => stable(h, view.roster, (rows) => !!rows?.length, "伙伴列表未稳定或姓名未识别，未派出");
  const seen = new Set();
  for (let i = 0; i < 16; i++) {
    const rows = await page();
    const row = rows.find((r) => r.eligible);
    if (row) {
      if (!row.selected) {
        view.select(row.y);
        h.sleep(480);
      }
      const checked = await stable(
        h,
        view.roster,
        (list) => list?.some((r) => r.name === row.name && r.y === row.y && r.eligible && r.selected),
        "伙伴姓名、等级、出战标或确定按钮发生变化，未派出",
      );
      return checked.find((r) => r.y === row.y);
    }
    const key = JSON.stringify(rows.map((r) => [r.name, r.y]));
    if (seen.has(key)) break;
    seen.add(key);
    view.scroll();
    h.sleep(690);
  }
  throw Error("未找到可确认的 90 级未出战伙伴，未派出。请核对伙伴列表");
}
function record(h, info) {
  if (h.rpc("escort", info) !== true) throw Error("无法记录伙伴运镖进度，已停止");
  return info;
}
async function waitAndCollect(h, view, log, pending, now = Date.now) {
  const { name, phase, until: savedUntil } = pending;
  if (phase === "done") return;
  if (phase === "claiming") throw Error("上次已尝试领取报酬，请核对银两和伙伴归队状态，未重复领取或接镖");
  if (
    !["confirming", "running"].includes(phase) ||
    !Number.isSafeInteger(savedUntil) ||
    savedUntil > now() + travel + 60_000
  )
    throw Error("运镖断点无效，请核对游戏内的运镖状态");
  const active = ({ acceptReceipt = false, afterTap = false } = {}) =>
    stable(
      h,
      () => view.status(acceptReceipt),
      (s) => ["ready", "running"].includes(s?.state) || (acceptReceipt && s?.state === "receipt"),
      afterTap
        ? "点击回执后未确认运镖进度，请核对万青山对话和左侧任务栏，再从断点继续，未重复派出"
        : "请在洛阳 (33, 13) 保留万青山的派镖回执，或展开左侧运镖任务后从断点继续，未重复派出",
      afterTap ? 16 : 7,
    );
  // The first tap can finish rendering the text without closing the dialog.
  // Require two fresh depot + NPC + receipt checks again before advancing it.
  // A manual dismissal can go straight to running/ready at either check.
  let state = await active({ acceptReceipt: phase === "confirming" });
  if (state.state === "receipt") {
    log("已核对万青山的派镖回执，正在等待运镖任务出现");
    view.depart();
    h.sleep(1400);
    state = await active({ acceptReceipt: true, afterTap: true });
    if (state.state === "receipt") {
      log("万青山的回执仍在，已再次核对，补点一次对话正文");
      view.depart(true);
      h.sleep(1400);
      state = await active({ afterTap: true });
    }
  }
  // Confirmation may predate the actual departure by minutes. Give the
  // first verified journey its full window, without extending running retries.
  const until = phase === "confirming" && state.state === "running" ? now() + travel : savedUntil;
  if (state.state === "running") {
    record(h, { phase: "running", name, until });
    log(
      name +
        " 已出发 · 预计 " +
        new Date(until).toLocaleTimeString("zh-CN", { hour12: false }) +
        " 送达，等待领银",
    );
    // The ETA is only for pacing. Never open the NPC until the task says 已到目的地.
    while (state.state === "running") {
      const left = until - now();
      if (left < -60_000) throw Error("等待超时，尚未确认镖车送达。请核对任务栏后从断点继续");
      const next = now() + Math.min(15000, Math.max(1800, left));
      while (now() < next) h.sleep(Math.min(1000, next - now()));
      state = await active();
    }
  }
  if (!(state.money >= 0)) throw Error("未识别到领银前的银两，未点击领取");
  log(name + " 已送达 · 正在核对万青山的报酬");
  view.open();
  h.sleep(700);
  await stable(h, view.dialog, (s) => s === "reward", "未识别到万青山的「领取报酬」，未点击其他选项");
  record(h, { phase: "claiming", name, until });
  view.collect();
  h.sleep(1150);
  const final = await stable(
    h,
    view.status,
    (s) => s?.state === "" && s.money > state.money,
    "已尝试领银，未确认运镖任务消失和银两增加，请手动核对",
  );
  const wen = Math.round(final.money * 1000) - Math.round(state.money * 1000);
  record(h, { phase: "done", name, until });
  log(name + " 运镖完成 · 银两增加 " + Math.floor(wen / 1000) + " 两 " + (wen % 1000) + " 文");
}
async function chooseEscort(h, view, log, partner, now = Date.now) {
  const kind = await stable(
    h,
    view.dialog,
    (s) => s === "choice" || s === "mission",
    "未确认万青山的运镖方式或目的地，请检查对话框",
  );
  if (kind === "mission") {
    if (partner) throw Error("没有伙伴运镖选项，未改为亲自运镖，请核对镖单");
    return false;
  }
  view.choose(partner);
  h.sleep(690);
  if (!partner) {
    await stable(h, view.dialog, (s) => s === "mission", "尚未确认亲自运镖的目的地对话，请检查游戏画面");
    log("亲自运镖 · 交由 shute 识别目的地并送镖");
    return false;
  }
  const { name, y } = await selectPartner(h, view);
  log("已核对 " + name + " · 90 级 · 未出战");
  // Persist before the irreversible input. A resumed worker only observes
  // the existing mission and can never repeat selection or confirmation.
  const pending = record(h, { phase: "confirming", name, until: now() + travel });
  view.confirm(y);
  h.sleep(800);
  await waitAndCollect(h, view, log, pending, now);
  return true;
}
async function escortStep(c, h, io, action, execute) {
  const view = escortView(c, h),
    partner = action.escortMode === "partner";
  const pending = io.profile.pendingEscort;
  if (pending) {
    if (!partner) throw Error("伙伴运镖仍有断点，请核对运镖方式");
    return waitAndCollect(h, view, io.log, pending);
  }
  const status = await view.status();
  if (!status) throw Error("未确认洛阳扬威镖局 (33, 13)，未尝试接镖");
  if (status.state) throw Error("当前已有运镖任务，请先核对任务或从伙伴运镖断点继续");
  c.chooseEscort = () => chooseEscort(h, view, io.log, partner);
  try {
    return await execute();
  } finally {
    delete c.chooseEscort;
  }
}
module.exports = { escortStep, chooseEscort, selectPartner, waitAndCollect };
