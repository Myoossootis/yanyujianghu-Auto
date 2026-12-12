const { setup, prepare } = require("./plans.cjs");
function crop(frame, box) {
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map(Math.trunc);
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width < 1 ||
    height < 1 ||
    x < 0 ||
    y < 0 ||
    x + width > frame.width ||
    y + height > frame.height
  )
    throw Error("识别区域超出画面：" + (box.name || [x, y, width, height].join(",")));
  const src = new Uint32Array(frame.data.buffer, frame.data.byteOffset, frame.width * frame.height);
  const data = new Array(width * height);
  for (let row = 0; row < height; row++) {
    const start = (row + y) * frame.width + x;
    for (let col = 0; col < width; col++) data[row * width + col] = src[start + col] & 0xffffff;
  }
  return { x, y, width, height, data };
}
function createHost(io) {
  let current,
    stamp = 0,
    frozen = false,
    screen,
    stopError;
  const storage = new Map(),
    vars = new Map();
  function rpc(...args) {
    if (stopError) throw stopError;
    try {
      return io.call(...args);
    } catch (error) {
      stopError = error;
      throw error;
    }
  }
  function getFrame(force = false) {
    if (!current || force || (!frozen && Date.now() - stamp > 65)) {
      current = rpc("frame");
      if (screen && (screen.width !== current.width || screen.height !== current.height))
        throw Error("模拟器分辨率发生变化，请重新定位");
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
    sleep: (ms) => io.sleep(Math.max(0, Number(ms) || 0)),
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
  z.stop = (_, msg) => {
    throw Error(msg || "原脚本中止任务");
  };
  z.confirm = (_, text, title) => host.rpc("ask", { text, title });
  z.alert = (_, text, title) => io.log([title, text].filter(Boolean).join(" · "));
  z.select = (_, title, items) => host.select({ title, items });
  z.getZdjlFoldFileNames = () => [];
  v.maps.supportJumpImprove(false);
  return rect;
}
async function locate(c, host, io) {
  const v = c.v6;
  host.freeze(true);
  try {
    const frame = host.getFrame(true);
    const main = await v.popup.isInMainAsync(host);
    const pos = main ? await v.api.getMapXYAsync(host, 160) : null;
    const m = pos?.isSuccess && v.maps.mapData[pos.map];
    const ok = !!m && pos.x >= 0 && pos.x < m.width && pos.y >= 0 && pos.y < m.height;
    const info = { width: frame.width, height: frame.height, main, ok };
    if (ok) Object.assign(info, { map: pos.map, x: pos.x, y: pos.y, score: pos.mapNameScore });
    io.emit({ type: "location", info });
    if (!ok)
      throw Error(
        main ? "地图或坐标未识别，请检查右侧遮挡及游戏视野" : "没有识别到主界面，请关闭弹窗并确认已登录",
      );
    v.cursor = { map: pos.map, x: pos.x, y: pos.y };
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
  return b;
}
async function world(c, host, collect) {
  const v = c.v6;
  await v.popup.openWorldMapAsync(host, false);
  if (!(await v.popup.isInWorldMapAsync(host))) throw Error("世界地图未出现");
  if (collect) {
    const area = c.世界地图.收取资源;
    const sample = () => crop(host.getFrame(true), area).data;
    const before = sample();
    const yes = host.rpc("ask", {
      title: "确认收取资源",
      text: "请核对画面右下角高亮处。收取资源与返回家宅共用该位置，只有显示收取按钮时才继续。",
      area,
    });
    if (!yes) {
      await v.popup.closeWorldMapAsync(host);
      throw new v.error.ActionDisabled("未确认领取按钮");
    }
    if (!(await v.popup.isInWorldMapAsync(host))) throw Error("确认期间已离开世界地图");
    const after = sample();
    let changed = 0;
    for (let i = 0; i < after.length; i++) if (Math.abs((after[i] & 255) - (before[i] & 255)) > 24) changed++;
    if (changed > after.length / 5) throw Error("确认期间按钮发生变化，已取消点击");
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
async function perform(c, host, a, io) {
  const v = c.v6;
  const pos = await stable(c, host, io);
  if (a.name === "定位检查") return pos.map + " (" + pos.x + ", " + pos.y + ")";
  if (a.name === "世界地图巡检" || a.name === "收取资源") {
    await world(c, host, a.name === "收取资源");
    return "已确认返回主界面";
  }
  v.action.manager.actions = [a];
  v.action.manager.next();
  v.action.manager.activeAction = a;
  if (v.role.jump.type === v.const.speed.escort) v.role.jump.type = v.const.speed.walk;
  v.role.battleArray.isEnabledSwitch = a.name === "复位阵法";
  v.role.curProject = { id: 1, name: io.profile.name, [a.stage]: { [a.name]: a.value } };
  if (a.requireTime && !v.data.runtime.gameTime) {
    const time = await v.time.getGameTimeAsync(host);
    if (time.isSuccess) v.time.setGameTime(time.time);
    else throw Error("无法识别时辰，请检查右侧时辰显示");
  }
  const exec = v.executor.get(a);
  if ((await exec.beginAsync(host)) === false) throw Error("未满足执行条件");
  let outcome;
  const execute = exec.doExecuteAsync.bind(exec);
  exec.doExecuteAsync = async (...args) => (outcome = await execute(...args));
  if ((await exec.executeAsync(host)) === false || outcome === false) throw Error("动作未确认成功");
  host.assertHealthy();
  if ((await exec.completeAsync(host, a)) === false) throw Error("未完成收尾");
  await exec.endAsync(host, a);
  return "执行流程已结束";
}
async function run(io) {
  const host = createHost(io),
    p = io.profile;
  const c = setup(host, p),
    v = c.v6;
  const groups = prepare(c, p);
  if (!groups.length) throw Error("请选择至少一项任务");
  const frame = host.getFrame();
  configure(c, host, p, frame, io);
  for (const [id, time] of Object.entries(io.cooldowns || {}))
    v.data.actionExecuteTime.setEndTime(host, id, time);
  for (const { task, actions } of groups) {
    const name = task.name;
    let skipped = 0,
      complete = 0;
    for (const [index, a] of actions.entries()) {
      const checkpoint = name + "/" + a.id;
      if (io.resume?.includes(checkpoint)) {
        complete++;
        continue;
      }
      io.emit({
        type: "progress",
        name,
        index,
        total: actions.length,
        point: a.map === "原地" ? "原地" : [a.map, a.x, a.y].join(" "),
      });
      try {
        const msg = await perform(c, host, a, io);
        host.assertHealthy();
        io.emit({ type: "checkpoint", name, checkpoint, id: a.id, cd: a.cd ? Date.now() : 0 });
        complete++;
        io.log(name + " · " + msg);
      } catch (err) {
        host.assertHealthy();
        if (
          err instanceof v.error.ActionDisabled ||
          err instanceof v.error.InCD ||
          err instanceof v.error.ActionCompleted
        ) {
          skipped++;
          io.log(name + " · " + (err.message || "已跳过"));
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
}
module.exports = { createHost, configure, crop, locate, stable, perform, run };
