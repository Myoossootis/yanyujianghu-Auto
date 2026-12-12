// Fields in shute's secondary dialogs are not part of action.selectItems.
// Use the same definitions for rendering and validating a saved queue.
const flag = (key, label, initial = false, hint = "", requires) => ({ key, label, initial, hint, requires });
const range = (key, label, initial, min, max, step = 1, hint = "") => ({
  key,
  label,
  initial,
  min,
  max,
  step,
  hint,
});
const choice = (key, label, initial, options, labels) => ({ key, label, initial, options, labels });
const fights = {
  聚贤庄: ["JuXianZhuang", true, "平沙落雁"],
  观浪试炼: ["GuanLangShiLian", false, "渔樵问答"],
  天刀偷矿: ["TianDaoTouKuang", true, "渔樵问答"],
};
const escort = [
  range("escortMarkUp", "运镖等级", 0, 0, 300, 10, "0 为自动识别，每档 10 级"),
  range("escortMarkUpExt", "额外速度加成（%）", 0, 0, 500, 50, "仅填写已有加成，每档 50%"),
];
const definitions = {
  运镖: [...escort, flag("isFastEscort", "快速运镖", false, "仅适合途中不会遇战的路线")],
  巨鲸帮运镖: escort,
  喝茶: [
    flag("isDrinkTeaWithLearning", "没有功法突破时直接喝茶", true, "关闭后遇到这种情况会中断，需要手动处理"),
  ],
  南阳药铺: [
    choice(
      "alchemyDailyNumber",
      "丹方位置",
      0,
      [0, 1, 2, 3, 4],
      ["自动", "第 1 个", "第 2 个", "第 3 个", "第 4 个"],
    ),
  ],
  血池: [
    flag("isJuHunGeUseBloodPill", "投入血丹", false, "会尝试消耗一颗，需自行炼制"),
    flag(
      "isJuHunGeBringInBloodPill",
      "无法牵引精华时中断",
      false,
      "开启投入血丹后可选",
      "isJuHunGeUseBloodPill",
    ),
  ],
  厂狱: [flag("isChangyuSave", "营救水牢囚犯", false, "需能击败洪仙芝")],
  刘氏别院: [flag("isLiuShiBieYuanSearch", "搜索尹茂的屋子", true)],
  八角莲: [flag("isBaJiaoLianAdvance", "增强搜索", false, "常规路线无法到达时搜索可行路径")],
  弹琴: [range("playTuneNumber", "备用曲谱序号", 1, 1, 18, 1, "识别不到曲名时按序号弹奏")],
};
function fieldsFor(v, name) {
  if (Object.hasOwn(fights, name)) {
    const [id, rest, song] = fights[name],
      prefix = id[0].toLowerCase() + id.slice(1);
    return [
      flag("is" + id + "Rest", "战前休息", rest, "按原脚本睡觉补气血"),
      choice(prefix + "PlayTune", "战前弹琴", song, ["", ...v.const.tunes], ["不弹琴", ...v.const.tunes]),
      choice(prefix + "TryCount", "最多尝试", 3, [1, 2, 3, 4, 5], ["1 次", "2 次", "3 次", "4 次", "5 次"]),
    ];
  }
  return definitions[name];
}
function validateFields(fields, values, name) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw Error(name + " · 设置无效");
  for (const [key, val] of Object.entries(values)) {
    const f = fields?.find((f) => f.key === key);
    if (!f) throw Error(name + " · 含不支持的设置");
    const ok = f.options
      ? f.options.includes(val)
      : f.min != null
        ? Number.isInteger(val) && val >= f.min && val <= f.max && (val - f.min) % f.step === 0
        : typeof val === "boolean";
    if (!ok || (val && f.requires && values[f.requires] !== true))
      throw Error(name + " · " + f.label + "设置无效");
  }
}
function taskOverrides(def, task) {
  const result = {};
  if (task.settings !== undefined) {
    validateFields(def.fields, task.settings, task.name);
    if (task.escortMode === "partner" && Object.keys(task.settings).length)
      throw Error("伙伴运镖不使用亲自运镖的速度设置");
    Object.assign(result, task.settings);
  }
  if (task.teaActor !== undefined) {
    const x = task.teaActor;
    if (!def.tea || !(def.tea.actors.includes(x) || (Number.isInteger(x) && x >= 1 && x <= 4)))
      throw Error("喝茶角色无效");
    result.teaActorName = typeof x === "string" ? x : "主角";
    result.teaActorNumber = typeof x === "number" ? x : 0;
  }
  return result;
}
// Some fields (e.g. music fallback and escort speed) are shared by several
// executors. Scope overrides to the entire action including begin and end.
async function withTaskOptions(v, action, execute) {
  const target = ["运镖", "巨鲸帮运镖"].includes(action.name) ? v.role.jump : v.role.ext;
  const before = {};
  try {
    for (const [key, val] of Object.entries(action.desktopOptions || {})) {
      before[key] = target[key];
      target[key] = val;
    }
    return await execute();
  } finally {
    Object.assign(target, before);
  }
}
const travelFields = [
  range("carterThroughCount", "乘车最少跨图数", 2, 1, 20, 1, "开启银两乘车后生效"),
  range("jumpMarkUpExt", "额外移速加成（%）", 0, 0, 500, 1, "仅填写装备等额外加成"),
  flag("isSleepInGuildWithTicket", "有车票时优先回门派睡觉", true),
  flag("isYangTianLingPathOptimize", "允许乘车前往极乐谷", false, "仅适用于加入过极乐谷的角色"),
  flag("isSupportMingShaDao", "鸣沙岛", false, "解锁后可选岛上的贝壳点"),
  flag("isSupportDongHai2", "西霞岛以东", false, "完成右使的委托后可选东海深处的鱼群"),
];
function configureExtras(c, profile) {
  const v = c.v6;
  if (profile.travel !== undefined) {
    validateFields(travelFields, profile.travel, "进阶寻路");
    for (const [key, value] of Object.entries(profile.travel)) {
      if (key === "jumpMarkUpExt") v.role.jump.jumpMarkUpExt = value;
      else v.role.ext[key] = value;
    }
  }
  const f = profile.formations;
  if (f === undefined) return;
  if (
    !f ||
    typeof f.enabled !== "boolean" ||
    !Number.isInteger(f.days) ||
    f.days < 0 ||
    f.days > 27 ||
    !f.tasks ||
    typeof f.tasks !== "object" ||
    Array.isArray(f.tasks)
  )
    throw Error("战前阵法设置无效");
  for (const [name, formation] of Object.entries(f.tasks)) {
    const cfg = v.action.configs[name];
    if (
      !cfg?.isNeedFight ||
      cfg.isHidden ||
      !Object.hasOwn(v.executor, name) ||
      typeof formation !== "string" ||
      !c.ImageSet.BattleArrayName[formation]?.data
    )
      throw Error("战前阵法或任务无效");
    if (f.enabled) v.role.battleArray.setActionBattleArray(name, formation);
  }
  if (f.enabled) v.role.battleArray.dontSwitchMonthEnd = f.days;
}
module.exports = { fieldsFor, taskOverrides, withTaskOptions, travelFields, configureExtras };
