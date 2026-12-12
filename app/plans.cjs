const { load } = require("./shute.cjs");
const { trainingOptions, configureTraining } = require("./training.cjs");
const { fieldsFor, taskOverrides, travelFields, configureExtras } = require("./task-options.cjs");
const { gamePackage } = require("./adb.cjs");
const Dungeons = require("./ui/dungeons.js");
const Schedule = require("./ui/schedule.js");
const special = ["定位检查", "世界地图巡检"];
// Only fold the display. Keep the original task names and point IDs on disk,
// so an existing checkpoint and its cooldowns still refer to the same place.
const families = {
  果蔬采摘: ["华山苹果", "长白山苹果", "泰安镇山楂", "明月山香蕉", "明月山莲藕"],
  鲜花采摘: ["明月山杜鹃花", "明月山玉兰花", "明月山牡丹花", "明月山紫丁香"],
  野外药草: ["敦煌龙骨草", "昆仑山藏红花", "大雪山红景天"],
  毒虫采集: ["红绒蚁", "绿蝎子"],
  刷熊: ["成都熊", "长白山熊", "天山熊"],
};
const familyOf = new Map(
  Object.entries(families).flatMap(([family, names]) => names.map((name) => [name, family])),
);
const descriptions = {
  打野: "选择地图和体力预算，每组按 6 点计算。默认 40 组，共 240 点体力。",
  乙型傀儡: "选择训练角色和修炼类型，设置每轮数量与训练后自动修复。",
  运镖: "洛阳扬威镖局押镖。可亲自运镖，或派空闲的 90 级伙伴运镖并等待领银。",
  刘氏别院: "需要能移动 5 格的轻功。钥匙开关与首页基础设置同步。",
  南阳药铺: "银两不足 20 两时打工。默认寻找十全大补丸，也可指定丹方位置。",
  聚贤庄: "设置战前准备，成功后结束本次挑战。",
  天刀偷矿: "仅限非天刀门弟子。选择战前准备和最多尝试次数。",
  观浪试炼: "在归云岛挑战黎山老母，成功后结束本次试炼。",
  血池: "需晋升冥使。默认浸泡血池，不投入血丹。",
  喝茶: "按角色姓名或列表位置选择喝茶对象，使用列表中的第一份茶叶。",
  复位阵法: "将阵法还原为指定阵法。可在基础设置中为不同任务配置战前阵法。",
  采集: "按所选顺序步行到各资源点，逐点采集药材、纤维、矿石和木材。",
  收取资源: "使用已放置的傀儡收取资源，默认关闭。领取前后需手动确认。",
  购物: "在任务设置中选择商店、商品和数量，每笔购买前手动确认。",
  宰杀: "在任务设置中选择猪、牛、羊的点位，优先使用“庖丁解牛”。",
};
function syncJumpRouting(v) {
  // Mirror shute's ActionManager: a previous action may have temporarily
  // disabled jump paths for an escort or after a failed jump.
  v.maps.supportJumpImprove(
    v.data.setting.isEnabledJump && v.data.setting.isEnabledAdvanceJump && v.data.runtime.isEnabledJump,
  );
}
function applyRole(c, host, profile) {
  const v = c.v6;
  const { guild, jump, standby } = profile.roleInfo || {};
  const enabled = profile.useJump !== false && !!jump;
  v.role.guild = guild || "无";
  v.data.setting.setEnabledJump(host, enabled);
  v.data.setting.setIsEnabledAdvanceJump(host, enabled);
  v.data.setting.setIsEnabledSwiftJump(host, false);
  v.data.runtime.isEnabledJump = enabled;
  syncJumpRouting(v);
  if (!enabled) return;
  const j = v.role.jump;
  const names = [jump, ...(standby ? [standby] : [])];
  if (
    standby === jump ||
    names.some((name) => name === "无法识别" || !Object.hasOwn(v.jump.jumpInfoDic, name))
  )
    throw Error("轻功信息无效，请重新识别角色");
  // In shute's normal movement mode these two equipped skills are the only
  // candidates. Other learned skills must never be equipped during a scan.
  j.jumpNames = names;
  j.selected = jump;
  j.standby = standby || "";
  j.cur = jump;
  for (const m of Object.values(v.maps.mapData))
    if (m.arr && m.jump) v.jump.formatMapJumpConfigs(m.jump, j.getJumpInfo());
  // updateJumpLandform resets the crossed tile, but previously cached
  // neighbours can still omit it, including those of an alias map.
  for (const m of Object.values(v.maps.mapData)) {
    if (m.surrounds) for (const key of Object.keys(m.surrounds)) delete m.surrounds[key];
  }
}
function setup(host, profile = {}, log) {
  const c = load(host, log),
    { v6: v } = c;
  for (const key of ["setting", "appData", "clickCount", "verify"]) v.data[key].load(host);
  v.data.setting.setLogOuputFile(host, false);
  v.console.writeLog = () => {};
  v.data.setting.set(host, "isSmallViewMode", !!profile.small);
  v.data.setting.set(host, "minToastTime", 0);
  v.data.runtime.startupTime = Date.now();
  v.data.runtime.clientType = "android";
  v.data.runtime.isSimulator = true;
  v.role.load(host);
  Object.assign(v.role.ext, {
    isUseTicket: !!profile.ticket,
    isUseCarter: !!profile.carter,
    isUseReturnCharm: false,
    isAutoRelogin: false,
    isAutoRestart: false,
    appPackage: gamePackage(profile.channel),
    isLiuShiBieYuanUseKey: !!profile.key,
    isChangyuSave: false,
  });
  configureExtras(c, profile);
  v.data.runtime.initRole(v.role);
  applyRole(c, host, profile);
  v.data.actionExecuteTime = new v.data.ActionExecuteTime(v.role.id);
  v.data.actionExecuteTime.load(host);
  v.data.actionCache = new v.data.ActionCache(v.role.id, 1);
  return c;
}
function groupOf(j) {
  if (j.group) return j.group.replace(/boss/i, "首领");
  if (["木炭", "抓虾", "养鸡", "硝石", "采集", "宰杀", "酸菜", "碱水", "观荷", "钓鱼"].includes(j.name))
    return "采集资源";
  if (["运镖", "巨鲸帮运镖", "拘魂阁", "六扇门", "血池", "苍狼门俸禄", "藏经阁"].includes(j.name))
    return "势力";
  return "日常";
}
function choices(v, name) {
  const points = [];
  for (const map of v.const.mapNames) {
    const m = v.maps.getMapData(map);
    if (name === "购物") {
      for (const [shop, list] of Object.entries(m.shop || {})) {
        if (!Array.isArray(list) || !v.maps.findResource(map, shop)) continue;
        for (const item of list) {
          const price = v.data.good.getInfo(item) && v.data.good.getPriceAndNumber(map, shop, item);
          if (price) points.push({ map, site: shop, item, price: price.price, max: price.number });
        }
      }
    } else {
      for (const item of name === "采集" ? v.const.materials : v.const.annimals)
        for (const r of v.maps.findResources(map, item) || [])
          points.push({ map, site: r.x + "_" + r.y, item });
    }
  }
  return points;
}
function catalog(c) {
  const v = c.v6;
  const tasks = special.map((name, i) => ({
    name,
    group: "诊断",
    map: "原地",
    desc: i ? "打开世界地图，核对界面后返回主界面" : "仅读取地图、坐标及主界面标记",
    options: [],
    points: [],
  }));
  tasks.push({
    name: "商会",
    group: "日常",
    map: "洛阳",
    x: 31,
    y: 12,
    desc: "找商会驻使付款提货。单独核对货款，确认后支付。",
    repeatable: false,
    options: [],
    points: [],
  });
  tasks.push({
    name: "九幽",
    group: "周常",
    map: "鬼市",
    x: 20,
    y: 4,
    time: "夜间",
    desc: "夜入鬼市，以当前队伍快捷战斗。加成全选攻击，找到出口后结算。",
    weekly: true,
    repeatable: false,
    options: [],
    points: [],
  });
  for (const config of Object.values(v.action.configs)) {
    const j = config._json;
    const name = j.name;
    const points = ["购物", "采集", "宰杀"].includes(name) ? choices(v, name) : [];
    const options = j.selectItems.filter((x) => x && typeof x !== "boolean");
    const reason = j.isHidden
      ? "原版隐藏"
      : j.file
        ? "缺少外部脚本"
        : !Object.hasOwn(v.executor, name)
          ? "无执行器"
          : "";
    const entry = {
      name,
      ...trainingOptions(c, name),
      fields: fieldsFor(v, name),
      fight: !!j.isNeedFight,
      family: Dungeons.names.includes(name) ? "副本" : familyOf.get(name),
      repeatable: !!(!reason && j.stages.circle && j.cd),
      group: groupOf(j),
      desc: descriptions[name] ?? j.desc,
      map: j.map || "多地",
      x: j.x,
      y: j.y,
      cd: j.cd,
      time: j.requireTime,
      reason,
      options,
      points,
      stages: Object.keys(j.stages),
    };
    if (!reason && !points.length && !j.map) {
      // Give point indices the same meaning for every guild. Only the matching guild can execute them.
      entry.points = actionPoints(v, entry);
    }
    tasks.push(entry);
  }
  return {
    tasks,
    travelFields,
    guilds: Object.keys(v.const.guildMap),
    jumps: Object.keys(v.jump.jumpInfoDic).filter((x) => x !== "无法识别"),
  };
}
// Keep every point from earlier versions at its numeric index, even if
// the source inserts an optional map in the middle of its own map list.
function actionPoints(v, entry) {
  const name = entry.name,
    guild = v.role.guild,
    ext = v.role.ext;
  const gate = { 木人: "isHitWuShanWoodenPole", 贝壳: "isSupportMingShaDao", 鱼群: "isSupportDongHai2" }[
    name
  ];
  const original = gate && ext[gate],
    points = new Map();
  function append(g, requires) {
    v.role.guild = g;
    for (const a of expand(v, entry, { name, value: entry.options[0] ?? true })) {
      if (points.has(a.id)) continue;
      points.set(a.id, {
        map: a.map,
        site: a.x + "_" + a.y,
        item: a.objectName || name,
        actionId: a.id,
        ...(g !== "无" ? { guild: g } : {}),
        ...(requires ? { requires } : {}),
      });
    }
  }
  try {
    if (gate) ext[gate] = false;
    append("无");
    if (name === "木人") {
      for (const g of Object.keys(v.const.guildMap)) append(g);
      ext[gate] = true;
      append("剑王阁");
    } else if (gate) {
      ext[gate] = true;
      append("无", gate);
    }
    return [...points.values()];
  } finally {
    v.role.guild = guild;
    if (gate) ext[gate] = original;
  }
}
function gatherRoute(actions, points, task) {
  // shute expands in map order. Identify each generated action by its actual
  // resource, since neither the material nor the coordinates alone are unique.
  const key = (map, site, item) => JSON.stringify([map, site, item]);
  const selected = new Map();
  for (const index of Object.keys(task.selected)) {
    const { map, site, item } = points[index];
    selected.set(key(map, site, item), Number(index));
  }
  if (actions.length !== Object.keys(task.selected).length) throw Error("采集 · 生成的点位数量与选择不符");
  const remaining = new Map();
  for (const action of actions) {
    const index = selected.get(key(action.map, action.x + "_" + action.y, action.objectName));
    if (index === undefined || remaining.has(index)) throw Error("采集 · 生成的资源点与选择不符");
    remaining.set(index, action);
  }
  if (!Array.isArray(task.order)) return actions;
  const route = [];
  for (const index of task.order) {
    if (!remaining.has(index)) continue;
    route.push(remaining.get(index));
    remaining.delete(index);
  }
  return [...route, ...remaining.values()];
}
function expand(v, def, task) {
  const name = def.name;
  if (task.escortMode !== undefined && (name !== "运镖" || !["partner", "self"].includes(task.escortMode)))
    throw Error("运镖方式无效");
  if (def.reason) throw Error(name + " · " + def.reason);
  const overrides = taskOverrides(def, task);
  configureTraining(v, def, task);
  if (task.loop != null && typeof task.loop !== "boolean") throw Error("任务执行方式无效");
  if (task.loop && !def.repeatable) throw Error(name + " · 只支持执行一次");
  const value = def.options.length ? (task.value ?? def.options[0]) : true;
  if (def.options.length && !def.options.includes(value)) throw Error("无效的任务参数");
  if (special.includes(name)) return [{ name, id: name, map: "原地" }];
  if (name === "商会") return [{ name, id: "商会_洛阳_31_12", map: def.map, x: def.x, y: def.y }];
  if (name === "九幽") return [{ name, id: Schedule.trial, map: def.map, x: def.x, y: def.y, weekly: true }];
  const chosen = new Set();
  if (def.points.length) {
    const area = { 采集: "_materials", 宰杀: "_annimals", 购物: "_goods" }[name];
    if (area) v.role.config.json[area] = {};
    for (const [index, count] of Object.entries(task.selected || {})) {
      const p = def.points[index];
      if (
        !/^(0|[1-9]\d*)$/.test(index) ||
        !p ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > (p.max || 1)
      )
        throw Error("无效的点位或数量");
      if (p.requires && !v.role.ext[p.requires]) throw Error(name + " · 请先在进阶寻路中启用" + p.map);
      // Old versions saved every guild's pole on "select all". Keep the
      // saved selection intact and use the guild of this particular run.
      if (p.guild && p.guild !== v.role.guild) continue;
      if (name === "木人" && p.map === "屋山") v.role.ext.isHitWuShanWoodenPole = true;
      if (area) v.role[area.slice(1)].setValue(p.map, p.site, p.item, count);
      else chosen.add(p.actionId);
    }
    if (Object.keys(task.selected || {}).length === 0) throw Error(name + " · 请在任务设置中勾选明细");
    if (name === "木人" && !chosen.size) throw Error("所选木人仅限其他门派，请核对角色或改选通用点");
  }
  const stage = task.loop
    ? "circle"
    : def.stages?.includes("byOrder")
      ? "byOrder"
      : def.stages?.includes("around")
        ? "around"
        : "circle";
  v.role.curProject = { id: 1, name: "行程", [stage]: { [name]: value } };
  const actions = v.action.manager._makeActions(v.role).filter((a) => !chosen.size || chosen.has(a.id));
  if (!actions.length) throw Error(name + " · 当前角色没有可执行点位");
  if (chosen.size && actions.length !== chosen.size) throw Error(name + " · 点位与门派不符，请核对角色设置");
  if (name === "宰杀" && actions.length !== Object.keys(task.selected).length)
    throw Error("请检查当前门派能否执行所选点位");
  for (const a of actions) {
    if (def.family === "副本") a.dungeonCount = Dungeons.count(task);
    if (name === "乙型傀儡" && task.puppet?.repair === false) a.skipPuppetRepair = true;
    if (Object.keys(overrides).length) a.desktopOptions = overrides;
    a.stage = stage;
    if (name === "运镖") a.escortMode = task.escortMode ?? "self";
    if (task.loop && !(a.cd && v.time.formatTime(a.cd) > 0)) throw Error(name + " · 缺少有效冷却时间");
  }
  return name === "采集" ? gatherRoute(actions, def.points, task) : actions;
}
function prepare(c, profile) {
  Dungeons.validate(profile.queue);
  const all = catalog(c).tasks;
  const seen = new Set();
  return profile.queue
    .filter((t) => t.enabled !== false)
    .sort((a, b) => Number(!!a.loop) - Number(!!b.loop))
    .map((task) => {
      const def = all.find((x) => x.name === task.name);
      if (!def || seen.has(task.name)) throw Error("任务名称无效或重复");
      seen.add(task.name);
      const actions = expand(c.v6, def, task);
      for (const a of actions)
        if (!["九幽", "商会", ...special].includes(a.name) && !c.v6.executor.get(a))
          throw Error("未找到执行器 " + a.name);
      return { task, actions };
    });
}
module.exports = { setup, catalog, expand, prepare, applyRole, syncJumpRouting };
