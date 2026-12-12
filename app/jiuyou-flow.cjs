const { frame } = require("./recognition.cjs");
const { jiuyou, ferryButton } = require("./jiuyou.cjs");
const { dialogue, chooseTrial, startTrial, confirmTeam } = require("./jiuyou-dialog.cjs");
const {
  trialOnFrame,
  quickBattle,
  quickDialog,
  startQuick,
  quickResult,
  closeQuick,
} = require("./jiuyou-trial.cjs");
const { bonusGrid, chooseAttack } = require("./jiuyou-bonus.cjs");
const { exitPrompt, seekExit, settle } = require("./jiuyou-exit.cjs");
const Schedule = require("./ui/schedule.js");

// Overlays take precedence over the map underneath them. In particular,
// a frame from the quick battle animation must not authorize a map tap.
async function inside(c, h) {
  return frame(h, async () => {
    if (exitPrompt(c, h)) return { type: "exit" };
    if (quickResult(c, h)) return { type: "result" };
    if (quickDialog(c, h)) return { type: "quick" };
    if (bonusGrid(c, h)) return { type: "bonus" };
    const view = await trialOnFrame(c, h);
    if (!view) return null;
    return { ...view, type: view.quick ? "entry" : "map" };
  });
}
async function scene(c, h) {
  const inner = await inside(c, h);
  if (inner) return inner;
  const type = await dialogue(c, h);
  if (type) return { type };
  return (await ferryButton(c, h)) ? { type: "ferry" } : null;
}
function bonusCount(from, to) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from) return null;
  return Math.floor((to - 1) / 3) - Math.floor((from - 1) / 3);
}
// Each action owns exactly one transition. Poll the expected next screen,
// never repeat an input merely because the game is still animating.
async function play(start, ops) {
  let current = start,
    entered,
    choices = 0;
  async function until(types, label, attempts = 16, delay = 270) {
    for (let i = 0; i < attempts; i++) {
      ops.sleep(delay);
      const found = await ops.read(types);
      if (found && types.includes(found.type)) return found;
    }
    throw Error("九幽 · 未识别到" + label + "，已停止，请核对游戏画面后继续");
  }
  if (!current || current.type === "ferry") {
    await ops.approach(current?.type === "ferry");
    current = await until(["elder"], "神秘老者的菜单");
  }
  if (current.type === "elder") {
    await ops.choose();
    current = await until(["trial"], "开始试炼");
  }
  if (current.type === "trial") {
    await ops.start();
    current = await until(["confirm"], "当前队伍确认提示");
  }
  if (current.type === "confirm") {
    await ops.confirm();
    current = await until(["entry"], "九幽入口的快捷战斗", 28, 400);
  }
  if (current.type === "entry") {
    entered = current.floor || 1;
    await ops.openQuick();
    current = await until(["quick"], "快捷战斗窗口");
  }
  if (current.type === "quick") {
    await ops.runQuick();
    current = await until(["result"], "快捷战斗结算", 100, 850);
  }
  if (current.type === "result") {
    await ops.closeQuick();
    ops.sleep(1000);
    current = await until(["bonus", "map", "exit"], "加成或九幽地图");
  }
  if (current.type === "bonus") {
    choices = await ops.attack();
    if (!choices) throw Error("九幽 · 未确认攻击加成");
    current = await until(["map", "exit"], "加成后的九幽地图");
  }
  if (current.type === "map") {
    if (current.floor === 1) throw Error("九幽 · 未看到快捷战斗，已停在入口");
    const expected = bonusCount(entered, current.floor);
    if (current.floor)
      ops.log(
        "九幽 · 第 " +
          current.floor +
          " 关" +
          (expected == null ? "" : " · 预计 " + expected + " 次加成，实际选择攻击 " + choices + " 次"),
      );
    // The estimate only explains the run. It never drives a tap.
    await ops.findExit();
  } else if (current.type !== "exit") throw Error("九幽 · 未识别到可继续的试炼画面");
  await ops.settle();
  return "已确认离开，返回鬼市";
}
async function weekly(c, h, io, locate) {
  const used = Schedule.attempted(io.cooldowns);
  const current = used ? (io.profile.pendingTrial ? await inside(c, h) : null) : await scene(c, h);
  // Never discard a pending trial on a loading frame or an unknown overlay.
  // A verified ordinary map is safe for the remaining tasks in a mixed queue.
  if (used && io.profile.pendingTrial && !current) await locate();
  if (used && !current) throw new c.v6.error.ActionDisabled("本周已记录九幽试炼，未重复进入");
  const log = (msg) => io.log(msg);
  return play(current, {
    sleep: h.sleep,
    log,
    read: async (types) => {
      if (["elder", "trial", "confirm"].includes(types[0])) return { type: await dialogue(c, h) };
      return inside(c, h);
    },
    approach: async (ferry) => {
      const pos = ferry ? { map: "鬼市", x: 3, y: 7, dialog: true } : await locate();
      await jiuyou(c, h, io, pos);
      c.v6.zdjl.click(h, c.右侧.图标2);
    },
    choose: () => chooseTrial(c, h),
    start: () => startTrial(c, h),
    confirm: () => confirmTeam(c, h, () => h.rpc("jiuyou", {})),
    openQuick: () => quickBattle(c, h),
    runQuick: () => {
      log("九幽 · 开始快捷战斗，等待结算");
      return startQuick(c, h);
    },
    closeQuick: () => closeQuick(c, h),
    attack: () => chooseAttack(c, h, io),
    findExit: () => seekExit(c, h, io),
    settle: async () => {
      await settle(c, h, io);
      // Crossing Monday's reset or finishing a trial already open in-game
      // also consumes the current week. Never use this to authorize entry.
      if (h.rpc("jiuyou", { settled: true }) !== true) throw Error("九幽 · 已退出，结算记录未写入");
    },
  });
}
module.exports = { scene, bonusCount, play, weekly };
