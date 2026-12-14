const { setup, prepare, applyRole, syncJumpRouting } = require("./plans.cjs");
const { recognizeRole } = require("./recognition.cjs");
const { cycleSlots, runCycles, isSkipped } = require("./cycles.cjs");
const { gatherNode } = require("./gather.cjs");
const { escortStep } = require("./escort.cjs");
const { roundTotal } = require("./training.cjs");
const { withTaskOptions } = require("./task-options.cjs");
const Dungeons = require("./ui/dungeons.js");
const { weekly, scene } = require("./jiuyou-flow.cjs");
const { chamber, chamberScreen, wen } = require("./chamber.cjs");
const { leaveMarket } = require("./ghost-market.cjs");
const Schedule = require("./ui/schedule.js");
const { crop, changedPixels, mask, shape, matches, offset } = require("./ink.cjs");
function createHost(io) {
  let current,
    stamp = 0,
    frozen = false,
    screen,
    stopError;
  const storage = new Map(),
    vars = new Map();
  function stop(message) {
    // Legacy actions sometimes catch exceptions and retry. A declined prompt
    // must remain a hard stop even when the original caller swallows the error.
    stopError ??= Error(message);
    throw stopError;
  }
  function rpc(...args) {
    if (stopError) throw stopError;
    try {
      const result = io.call(...args);
      if (args[0] === "ask") stamp = 0;
      return result;
    } catch (error) {
      stopError = error;
      throw error;
    }
  }
  function getFrame(force = false) {
    if (stopError) throw stopError;
    if (!current || force || (!frozen && Date.now() - stamp > 65)) {
      current = rpc("frame");
      if (screen && (screen.width !== current.width || screen.height !== current.height)) {
        // Some original actions catch failed colour reads and try a tap anyway.
        stop("模拟器分辨率发生变化，请重新定位");
      }
      screen = current;
      stamp = Date.now();
    }
    return current;
  }
  function input(...values) {
    if (frozen) throw Error("只读检查期间禁止输入");
    rpc("input", values.map(Math.trunc));
    stamp = 0;
  }
  const host = {
    getStorage: (k) => storage.get(k),
    setStorage: (k, v) => storage.set(k, v),
    removeStorage: (k) => storage.delete(k),
    getVar: (k) => vars.get(k),
    setVar: (k, v) => vars.set(k, v),
    getScreenAreaColors: (box) => crop(getFrame(), box),
    getScreenAreaColorsAsync: async (box) => crop(getFrame(), box),
    getScreenColor: (x, y) => crop(getFrame(), { x, y, width: 1, height: 1 }).data[0],
    getDeviceInfo: () => ({
      screenWidth: screen.width,
      screenHeight: screen.height,
      width: screen.width,
      height: screen.height,
      densityDpi: io.profile.dpi || 240,
      screenRotation: 1,
      clientType: "android",
      appVersion: "26.5.0",
      battery: 100,
    }),
    click: (x, y) => input(x, y),
    swipe: (a, b, x, y, t) => input(a, b, x, y, t || 300),
    sleep: (ms) => {
      if (stopError) throw stopError;
      io.sleep(Math.max(0, Number(ms) || 0));
    },
    runAction: (action) => {
      if (action.type === "系统提示") {
        io.log(
          String(action.promptText || "")
            .replace(/<[^>]*>/g, "")
            .replace(/^#MD /, ""),
        );
        return;
      }
      throw Error("需要手动处理：" + (action.desc || action.type));
    },
    runActionAsync: async (action) => host.runAction(action),
    select: ({ title, items }) => {
      const index = rpc("ask", { title, items: [...items] });
      if (!Number.isInteger(index) || items[index] == null) throw Error("未选择目的地");
      return { index, item: items[index] };
    },
    writeFile: () => {
      /* Never export internal screenshot/debug buffers. */
    },
    getFrame,
    stop,
    freeze: (value) => {
      frozen = value;
    },
    rpc,
    assertHealthy() {
      if (stopError) throw stopError;
    },
  };
  return host;
}
// ADB can lose its reply after the device has acted. Record intent before
// dispatch and never infer a successful purchase from this record alone.
function protect(host, action, item, label) {
  const point = action.name + "/" + action.id;
  const checkpoint = "attempt/" + point + "/" + item;
  if (host.rpc("protect", { point, checkpoint, label }) !== true)
    host.stop("未能保存本次操作记录，已取消点击");
  return true;
}
function excludeAttempts(action, resume, log) {
  const prefix = "attempt/" + action.name + "/" + action.id + "/";
  if (action.name === "商会" && resume.has(prefix + "付款")) {
    log("商会 · 上次已记录付款操作，请核对银两及货物，本次不再支付");
    return true;
  }
  if (action.name === "收取资源" && resume.has(prefix + "领取")) {
    log("收取资源 · 上次已确认操作，请核对奖励，本次不重复领取");
    return true;
  }
  if (action.name !== "购物") return false;
  const remaining = {};
  for (const [item, count] of Object.entries(action.shopping)) {
    if (resume.has(prefix + item))
      log(action.map + action.placeName + " · 请核对上次的 " + item + " × " + count + "，本次不再购买");
    else remaining[item] = count;
  }
  if (!Object.keys(remaining).length) return true;
  action.shopping = remaining;
  action.objectName = JSON.stringify(remaining);
  return false;
}
async function checkPurchase(c, host, exec, action, item, balance, unitPrice) {
  const v = c.v6;
  const { name, number, price } = item;
  const listing = v.data.good.getPriceAndNumber(action.map, action.placeName, name);
  if (
    action.name !== "购物" ||
    action.map !== v.map ||
    !listing ||
    !Number.isInteger(number) ||
    number < 1 ||
    number > listing.number ||
    action.shopping[name] !== number ||
    !Number.isFinite(price) ||
    price <= 0 ||
    listing.price !== price ||
    unitPrice !== price
  )
    host.stop("购物明细或单价未核实，已取消购买");
  // shute reads the balance before opening the shop and deducts each
  // preceding purchase. Compare in 文 to avoid decimal rounding errors.
  const cost = Math.round(price * 1000) * number;
  const reserve = Math.max(0.5, Number(v.data.setting.shopWhenMoney) || 0.5);
  if (!Number.isFinite(balance) || Math.round(balance * 1000) < cost + Math.round(reserve * 1000))
    host.stop("无法确认余额或购买后不足 " + reserve + " 两，已取消购买");

  // Compare the selected item's detail pane, excluding the scrolling list,
  // quantity controls and button animations. Price alone cannot identify it.
  const { 主体, 购买, 添加, 价格 } = c.购物框;
  const area = { x: 购买.x, y: 主体.y, width: 购买.width, height: 添加.y - 主体.y };
  async function sample() {
    host.freeze(true);
    try {
      const frame = host.getFrame(true);
      if (!(await v.popup.isShopOpenedAsync(host))) host.stop("未识别到商店，已取消购买");
      if ((await exec._isGoldAsync(host)) !== false) host.stop("无法确认使用银两，已取消购买");
      // Require an explicit silver unit, even when the gold icon is absent.
      const total = wen(v.api._getPrice(host.getScreenAreaColors(价格), 价格.zoom));
      if (total !== cost) host.stop("商品币种或总价与计划不符，已取消购买");
      return crop(frame, area).data;
    } finally {
      host.freeze(false);
    }
  }
  const before = await sample();
  host.sleep(200);
  if (changedPixels(before, await sample(), 0.003)) host.stop("商品发生变化，已取消购买");
  protect(
    host,
    action,
    name,
    action.map + action.placeName + " · " + name + " × " + number + " · " + cost / 1000 + " 两",
  );
}
function configure(c, host, profile, frame, io) {
  const { v6: v, phone } = c;
  const { width, height } = frame;
  if (width < 1280 || height < 720 || height >= width)
    throw Error("请进入游戏横屏，使用至少 1280 × 720 的分辨率");
  const rect = {
    width,
    height,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    densityDpi: profile.dpi || 240,
    isSmallViewMode: !!profile.small,
  };
  phone.setScreen(rect);
  phone.screenRotation = 1;
  v.screen.gameBound = rect;
  v.data.runtime.dpi = rect.densityDpi;
  const z = v.zdjl;
  z.setDangerousZone(c.保存区域.保存区域, phone.screen);
  z.dangerousZone.minY = z.dangerousZone.y;
  z.stop = (_, msg) => host.stop(msg || "原脚本中止任务");
  z.confirm = (_, text, title) => host.rpc("ask", { text, title });
  z.alert = (_, text, title) => {
    io.log([title, text].filter(Boolean).join(" · "));
    if (host.rpc("ask", { title: title || "需要手动处理", text: text + "。处理完毕后确认继续。" }) !== true)
      host.stop("已取消继续执行");
  };
  c.checkPurchase = (exec, _, action, item, balance, unitPrice) =>
    checkPurchase(c, host, exec, action, item, balance, unitPrice);
  c.leaveMarket = () => leaveMarket(c, host, io);
  c.beginRound = (name, used, total) => {
    if (host.rpc("round", { name, used, total }) !== true) host.stop("无法保存本轮进度，已停止");
  };
  z.select = (_, title, items) => host.select({ title, items });
  z.getZdjlFoldFileNames = () => [];
  syncJumpRouting(v);
  return rect;
}
// Three different maps share the title 山洞. On a fresh run shute has
// no preceding travel step to disambiguate them. Read the terrain label,
// which stays visible even after the bear has been defeated.
function caveMap(c, host, pos) {
  const maps = c.v6.maps;
  const candidates = maps.getMapNamesByDisplayName("山洞").filter((name) => {
    const map = maps.mapData[name];
    return map?.arr[pos.x]?.[pos.y] > 0;
  });
  if (candidates.length === 1) return candidates[0];
  if (!candidates.includes("长白山熊洞")) return null;
  const box = offset(c.右侧.图标, 76, 3, 78, 36);
  for (const cut of [115, 130, 145]) {
    const text = shape(
      mask(host, box, (r) => r < cut),
      12,
      6,
    );
    if (
      !text ||
      text.w < box.width * 0.53 ||
      text.w > box.width * 0.81 ||
      text.h < box.height * 0.47 ||
      text.h > box.height * 0.85
    )
      continue;
    if (
      matches(text, "359520207557677970007552022500205522355950005555355550205525200050002002", 1.55) ||
      matches(text, "699970207559979992007559325520505559399970005599399950505559255550022005", 1.55)
    )
      return "长白山熊洞";
  }
  return null;
}
async function locate(c, host, io) {
  const v = c.v6;
  host.freeze(true);
  try {
    const frame = host.getFrame(true);
    const main = (await v.popup.isInMainAsync(host)) && !(await v.popup.isDialogOpenedAsync(host));
    const pos = main ? await v.api.getMapXYAsync(host, 160) : null;
    if (pos?.isSuccess && pos.map === "山洞") {
      const name = caveMap(c, host, pos);
      if (!name) throw Error("同名山洞无法区分，请露出右侧地名或离开山洞后重试");
      pos.map = name;
    }
    const m = pos?.isSuccess && v.maps.mapData[pos.map];
    const ok = !!m && pos.x >= 0 && pos.x < m.width && pos.y >= 0 && pos.y < m.height;
    const info = { width: frame.width, height: frame.height, main, ok };
    if (ok) Object.assign(info, { map: pos.map, x: pos.x, y: pos.y, score: pos.mapNameScore });
    io.emit({ type: "location", info });
    if (!ok)
      throw Error(
        main ? "地图或坐标未识别，请检查右侧遮挡及游戏视野" : "没有识别到主界面，请关闭弹窗并确认已登录",
      );
    return info;
  } finally {
    host.freeze(false);
  }
}
async function stable(c, host, io) {
  const a = await locate(c, host, io);
  host.sleep(260);
  const b = await locate(c, host, io);
  if (a.map !== b.map || a.x !== b.x || a.y !== b.y) throw Error("角色仍在移动或画面不稳定，请停稳后重试");
  // Do not let the first reading resolve its own ambiguous second frame.
  c.v6.cursor = { map: b.map, x: b.x, y: b.y };
  return b;
}
async function collectionSample(c, host, area) {
  host.freeze(true);
  try {
    const frame = host.getFrame(true);
    if (!(await c.v6.popup.isInWorldMapAsync(host))) return null;
    return crop(frame, area).data;
  } finally {
    host.freeze(false);
  }
}
async function world(c, host, action) {
  const v = c.v6;
  await v.popup.openWorldMapAsync(host, false);
  if (!(await v.popup.isInWorldMapAsync(host))) throw Error("世界地图未出现");
  if (action.name === "收取资源") {
    const area = c.世界地图.收取资源;
    const before = await collectionSample(c, host, area);
    if (!before) throw Error("确认前已离开世界地图");
    const yes = host.rpc("ask", {
      title: "确认收取资源",
      text: "请核对画面右下角高亮处。收取资源与返回家宅共用该位置，只有显示收取按钮时才继续。",
      area,
      useLastFrame: true,
    });
    const after = await collectionSample(c, host, area);
    if (yes !== true) {
      if (after) await v.popup.closeWorldMapAsync(host);
      // No collection tap was sent. The user may inspect this button again
      // when explicitly resuming, unlike a point already handled in game.
      const error = new v.error.ActionDisabled("未确认领取按钮");
      error.retryOnResume = true;
      throw error;
    }
    if (!after) throw Error("确认期间已离开世界地图");
    if (changedPixels(before, after, 0.2)) throw Error("确认期间按钮发生变化，已取消点击");
    protect(host, action, "领取", "世界地图 · 收取资源");
    v.zdjl.click(host, area);
    host.sleep(1300);
    if (
      !host.rpc("ask", {
        title: "核对领取结果",
        text: "是否已看到成功领取或今日已领取的提示？没有提示时请取消，本次不会重复点击。",
      })
    )
      throw Error("领取结果未确认");
  }
  if (await v.popup.isInWorldMapAsync(host)) await v.popup.closeWorldMapAsync(host);
  if (!(await v.popup.isInMainAsync(host))) throw Error("尚未返回主界面");
}
async function executePoint(c, exec, host, io) {
  const v = c.v6;
  // Some shute executors return true even after a failed resource lookup.
  // Remember that result without interrupting dialog closure or the return
  // trip from 八角莲. Never apply these checks to navigation or cleanup.
  const restore = [];
  let skipped;
  function skip(message) {
    skipped ??= new v.error.ActionDisabled(message);
    return skipped;
  }
  function observe(target, key, onResult) {
    const original = target[key];
    const own = Object.hasOwn(target, key);
    target[key] = async function (...args) {
      const value = await original.apply(this, args);
      onResult(value, ...args);
      return value;
    };
    restore.push(() => {
      if (own) target[key] = original;
      else delete target[key];
    });
  }
  try {
    observe(exec, "doExecuteAsync", (result) => {
      if (result === false) throw Error("动作未确认成功");
    });
    if (exec.action.name === "采集") {
      const original = v.motion.gatherAsync;
      v.motion.gatherAsync = async function (...args) {
        // Keep shute's resource-specific routing. Only its ordinary timed
        // harvest is replaced with a one-tap action and progress checks.
        if (args[1] !== 1 || !args[2]) {
          // Special flowers use a dialogue instead of the stock panel.
          // shute's default search also includes slot three, where a puppet can sit.
          const open = v.popup.openObjectDialogAsync;
          v.popup.openObjectDialogAsync = (client, _, ...options) =>
            open.call(v.popup, client, c.右侧.图标2, ...options);
          try {
            return await original.apply(this, args);
          } finally {
            v.popup.openObjectDialogAsync = open;
          }
        }
        try {
          return await gatherNode(c, host, exec.action, io.log);
        } catch (error) {
          if (!(error instanceof v.error.ActionDisabled)) throw error;
          skipped ??= error;
          return false;
        }
      };
      restore.push(() => {
        v.motion.gatherAsync = original;
      });
    }
    observe(v.motion, "gatherAsync", (result) => {
      if (result === false) skip("未确认采集完成，已跳过该点位");
    });
    observe(v.motion, "netFishAsync", (result) => {
      if (result === false) skip("未识别到打捞目标，已跳过该点位");
    });
    if (exec instanceof v.executor.搜索)
      observe(v.popup, "openBuildingDialogAsync", (result) => {
        // The original search would still look for and click a button.
        if (result === false) throw skip("未识别到目标建筑，已取消搜索");
      });
    observe(v.api, "clickButtonAndCheckAsync", (result, _, button, label) => {
      if (result === false && ["采集按钮", "搜索按钮", "打捞", "洒下鱼饵", "泡温泉"].includes(label))
        skip("未确认“" + label + "”点击生效，已跳过该点位");
    });
    let missingFlute = false;
    if (exec instanceof v.executor.泡温泉)
      observe(v.popup, "searchPackageAsync", (result, _, item) => {
        if (item === "吹笛" && !result?.isSuccess) missingFlute = true;
      });
    // Failed faction attempts are retried internally. Count successful
    // hand-ins only after the executor has exhausted its own retry loop.
    const faction = exec instanceof v.executor.拘魂阁 || exec instanceof v.executor.六扇门;
    let completed = 0;
    if (faction)
      observe(exec, "executeCircleAsync", (result) => {
        if (result === true) completed++;
      });
    if ((await exec.executeAsync(host)) === false) throw Error("动作未确认成功");
    host.assertHealthy();
    if (faction && completed < 3) skip("仅确认交差 " + completed + "/3 次，本项未完成");
    if (missingFlute) {
      if (await v.popup.isPackageOpenedAsync(host)) {
        await v.popup.closePackageDialogAsync(host);
        if (await v.popup.isPackageOpenedAsync(host)) throw Error("请手动关闭包袱");
      }
      skip("未在包袱中识别到吹笛道具，请检查长白山宝藏前置任务");
    }
  } catch (error) {
    if (!skipped || error !== skipped) throw error;
  } finally {
    for (const reset of restore) reset();
  }
  return skipped;
}
// Keep shute's own entry, reset and exit handling. A returned entry (even
// false, meaning no reset) is the point where shute has verified the map.
async function dungeonStep(c, a, profile, execute) {
  const v = c.v6;
  const clone = v.motion.cloneMotionAsync,
    enter = v.hit.进副本;
  let seen = 0,
    used = c.roundOffset;
  const ensureSlot = () => {
    if (Dungeons.usage(profile.dungeonToday) >= Dungeons.limit)
      throw new v.error.ActionDisabled("本机今日已记录 4 次副本");
    if (used >= a.dungeonCount) throw Error("已达到本项副本次数");
  };
  v.motion.cloneMotionAsync = async function (...args) {
    if (seen++ < c.roundOffset) return false;
    ensureSlot();
    return clone.apply(this, args);
  };
  v.hit.进副本 = async function (...args) {
    ensureSlot();
    const reset = await enter.apply(this, args);
    c.beginRound(a.name, ++used, a.dungeonCount);
    profile.dungeonToday = Dungeons.record(profile.dungeonToday);
    return reset;
  };
  try {
    return await execute();
  } finally {
    v.motion.cloneMotionAsync = clone;
    v.hit.进副本 = enter;
  }
}
async function perform(c, host, a, io) {
  const v = c.v6;
  // The saved journey can still be on the dispatch receipt. Its own
  // two-frame depot check handles both the dialog and the main screen.
  if (a.name === "运镖" && io.profile.pendingEscort) {
    await escortStep(c, host, io, a);
    return "已核对伙伴运镖进度";
  }
  if (a.name === "九幽" || a.name === "商会") {
    if (v.role.jump.type === v.const.speed.escort) v.role.jump.type = v.const.speed.walk;
    syncJumpRouting(v);
    if (a.name === "商会")
      return chamber(
        c,
        host,
        io,
        () => stable(c, host, io),
        (label) => protect(host, a, "付款", label),
      );
    return weekly(c, host, io, () => stable(c, host, io));
  }
  const pos = await stable(c, host, io);
  if (a.name === "定位检查") return pos.map + " (" + pos.x + ", " + pos.y + ")";
  if (a.name === "世界地图巡检" || a.name === "收取资源") {
    await world(c, host, a);
    return "已确认返回主界面";
  }
  if (a.name === "打野" || a.name === "乙型傀儡" || a.dungeonCount) {
    const pending = io.profile.pendingRound;
    c.roundOffset = 0;
    if (pending?.name === a.name) {
      const task = io.profile.queue.find((t) => t.name === a.name);
      if (
        pending.total !== roundTotal(task) ||
        !Number.isInteger(pending.used) ||
        pending.used < 1 ||
        pending.used > pending.total
      )
        throw Error("轮次断点与设置不符，请核对本次行程");
      c.roundOffset = pending.used;
      if (c.roundOffset === pending.total) return "上次已尝试全部轮次，未重复执行，请核对游戏结果";
      io.log(a.name + " · 从第 " + (pending.used + 1) + (a.name === "打野" ? " 组" : " 轮") + " 继续");
    }
  }
  if (a.dungeonCount && Dungeons.usage(io.profile.dungeonToday) >= Dungeons.limit)
    throw new v.error.ActionDisabled("本机今日已记录 4 次副本");
  v.action.manager.actions = [a];
  v.action.manager.next();
  v.action.manager.activeAction = a;
  if (v.role.jump.type === v.const.speed.escort) v.role.jump.type = v.const.speed.walk;
  syncJumpRouting(v);
  v.role.battleArray.isEnabledSwitch =
    a.name === "复位阵法" ||
    (a.escortMode !== "partner" && v.role.battleArray.getActionBattleArray(a.name) !== "不切换");
  v.role.curProject = { id: 1, name: io.profile.name, [a.stage]: { [a.name]: a.value } };
  return withTaskOptions(v, a, () => performAction(c, host, a, io));
}
async function performAction(c, host, a, io) {
  const v = c.v6;
  if (a.requireTime && !v.data.runtime.gameTime) {
    const time = await v.time.getGameTimeAsync(host);
    if (time.isSuccess) v.time.setGameTime(time.time);
    else throw Error("无法识别时辰，请检查右侧时辰显示");
  }
  const exec = v.executor.get(a);
  let skipped;
  try {
    if ((await exec.beginAsync(host)) === false) throw Error("未满足执行条件");
    host.assertHealthy();
    const execute = () => executePoint(c, exec, host, io);
    skipped =
      a.name === "运镖"
        ? await escortStep(c, host, io, a, execute)
        : a.dungeonCount
          ? await dungeonStep(c, a, io.profile, execute)
          : await execute();
  } catch (error) {
    if (!(error instanceof v.error.ActionCompleted)) throw error;
    skipped = error;
  }
  host.assertHealthy();
  if ((await exec.completeAsync(host, a)) === false) throw Error("未完成收尾");
  host.assertHealthy();
  // Restore jump and formation even for previously completed or missed
  // points, but do not start a fresh cooldown for either case.
  const cd = a.cd;
  try {
    if (skipped && cd) a.cd = "";
    await exec.endAsync(host, a);
  } finally {
    if (skipped && cd) a.cd = cd;
  }
  if (skipped) throw skipped;
  return "执行流程已结束";
}
function pointLabel(a) {
  if (a.name === "打野") return a.value;
  return a.map === "原地"
    ? "原地"
    : [a.map, ...(a.x >= 0 && a.y >= 0 ? [a.x, a.y] : []), ...(a.name === "采集" ? [a.objectName] : [])].join(
        " ",
      );
}
async function run(io) {
  const host = createHost(io),
    p = io.profile;
  // A fresh scan must happen before expanding guild-specific points or
  // changing shute's maps for a particular jump. Format the maps only once.
  const c = setup(host, io.scan ? { ...p, roleInfo: null } : p),
    v = c.v6;
  if (io.scan) configure(c, host, p, host.getFrame(), io);
  // Never open the role panel over a recognized interaction or a pending payment.
  const enabled = p.queue.filter((t) => t.enabled !== false);
  const onlyWeekly = enabled.length === 1 && enabled[0].name === "九幽";
  const skipScan =
    io.scan === "before" &&
    (p.pendingEscort ||
      ((onlyWeekly || p.pendingTrial) && Schedule.attempted(io.cooldowns)) ||
      ((p.pendingTrial || enabled[0]?.name === "九幽") && (await scene(c, host))) ||
      ((p.pendingChamber || enabled[0]?.name === "商会") &&
        (io.resume?.some((id) => id.startsWith("attempt/商会/")) ||
          ["menu", "empty", "bill"].includes(await chamberScreen(c, host)))));
  if (skipScan && !onlyWeekly) applyRole(c, host, p);
  if (io.scan && !skipScan) {
    const result = await recognizeRole(c, host, (text) => io.emit({ type: "scanning", text }));
    host.assertHealthy();
    const roleInfo = { ...result, at: Date.now() };
    applyRole(c, host, { ...p, roleInfo });
    if (host.rpc("role", roleInfo) !== true) throw Error("未能记录识别结果");
    p.roleInfo = roleInfo;
    if (io.scan === "only") return;
  }
  const groups = prepare(c, p);
  const resume = new Set(io.resume);
  if (!groups.length) throw Error("请选择至少一项任务");
  if (!io.scan) configure(c, host, p, host.getFrame(), io);
  for (const [id, time] of Object.entries(io.cooldowns || {}))
    if (id !== Schedule.trial) v.data.actionExecuteTime.setEndTime(host, id, time);
  const loops = cycleSlots(
    v,
    groups.filter((g) => g.task.loop),
    io.cooldowns,
    io.deferred,
  );
  for (const { task, actions } of groups.filter((g) => !g.task.loop)) {
    const name = task.name;
    if (resume.has("skip/" + name)) {
      io.emit({ type: "result", name, status: "skip", complete: 0, skipped: actions.length });
      continue;
    }
    if (name === "木人" && Object.keys(task.selected).length > actions.length)
      io.log("木人 · 已按" + v.role.guild + "筛选，可执行 " + actions.length + " 处");
    let skipped = 0,
      complete = 0;
    for (const [index, a] of actions.entries()) {
      const checkpoint = name + "/" + a.id;
      const skippedPoint = "skip-point/" + checkpoint;
      if (resume.has(skippedPoint)) {
        skipped++;
        continue;
      }
      if (resume.has(checkpoint)) {
        complete++;
        continue;
      }
      if (resume.size && excludeAttempts(a, resume, io.log)) {
        skipped++;
        continue;
      }
      io.emit({
        type: "progress",
        name,
        index,
        total: actions.length,
        point: pointLabel(a),
      });
      try {
        // A few definitions only expose the circle executor. In one-shot
        // mode it must not travel to a cooling point and wait there.
        if (a.stage === "circle" && a.cd && io.cooldowns?.[a.id] + v.time.formatTime(a.cd) > Date.now())
          throw new v.error.InCD(a.name);
        const msg = await perform(c, host, a, io);
        host.assertHealthy();
        io.emit({ type: "checkpoint", name, checkpoint, id: a.id, cd: a.cd ? Date.now() : 0 });
        complete++;
        io.log(name + " · " + msg);
      } catch (err) {
        host.assertHealthy();
        if (isSkipped(v, err)) {
          skipped++;
          if (!err.retryOnResume)
            io.emit({ type: "checkpoint", name, checkpoint: skippedPoint, id: a.id, cd: 0 });
          const reason = (err.message || "").replace(/^无法执行的任务[:：]\s*/, "");
          io.log(name + " · 已跳过" + (reason ? " · " + reason : ""));
        } else throw err;
      }
    }
    io.emit({
      type: "result",
      name,
      status: skipped === actions.length ? "skip" : "done",
      complete,
      skipped,
    });
  }
  if (!loops.length) return;
  if (host.rpc("cycleStart", {}) !== true) throw Error("未能保存一次性任务进度");
  v.data.runtime.isUseCarter = false;
  v.data.runtime.isUseReturnCharm = false;
  await runCycles(v, loops, {
    wait({ name, action, next }) {
      io.emit({ type: "cycleWait", name, point: pointLabel(action), next });
      // Recheck wall time after a pause or system sleep, without taking screenshots.
      while (next > Date.now()) host.sleep(Math.min(next - Date.now(), 1000));
    },
    async execute({ name, action, index, total }) {
      io.emit({ type: "progress", name, point: pointLabel(action), index, total, loop: true });
      await perform(c, host, action, io);
      host.assertHealthy();
    },
    result(info) {
      if (host.rpc("cycleResult", info) !== true) throw Error("循环冷却记录未保存，已停止");
    },
  });
}
module.exports = { createHost, configure, crop, locate, stable, perform, run, excludeAttempts, dungeonStep };
