// Role identification is independent of the task queue. Read the actual title
// bands after a drag: MuMu can settle half a row away from shute's fixed grid.
function nameCenters({ width, height, y: top = 0, data }) {
  const groups = [];
  const first = Math.round(width * 0.32),
    last = Math.round(width * 0.67);
  for (let y = 0; y < height; y++) {
    let ink = 0;
    for (let x = first; x < last; x++) if (((data[y * width + x] >>> 8) & 255) < 55) ink++;
    if (ink < width * 0.15) continue;
    const g = groups.at(-1);
    if (!g || y - g.end > width * 0.047) groups.push({ start: y, end: y });
    else g.end = y;
  }
  return groups
    .filter(
      (g) =>
        g.end - g.start > width * 0.065 &&
        g.end - g.start < width * 0.135 &&
        g.start > 1 &&
        g.end < height - 2,
    )
    .map((g) => top + Math.round((g.start + g.end) / 2));
}
function atCenter(rect, y) {
  const top = Math.round(y - rect.height / 2);
  return { ...rect, top, y: top, centerY: y, bottom: top + rect.height };
}
async function frame(host, read) {
  host.freeze(true);
  try {
    host.getFrame(true);
    return await read();
  } finally {
    host.freeze(false);
  }
}
async function roleOpen(c, h) {
  return (await c.v6.popup.isBigDialogOpenedAsync(h)) && !!(await c.v6.api.findImageAsync(h, "角色框"));
}
async function main(c, h) {
  const pop = c.v6.popup;
  return (await pop.isInMainAsync(h)) && !(await pop.isDialogOpenedAsync(h)) && !(await roleOpen(c, h));
}
async function readGuild(c, h) {
  if (!(await roleOpen(c, h)) || (await c.v6.popup.isRoleDialogOpenedAsync(h)) !== "信息") return null;
  // getGuildNameAsync drops "无". Its underlying template can distinguish
  // that actual label from a failed read, which must never overwrite a guild.
  const box = c.角色框.门派名称;
  const match = async (region) => {
    const r = await c.v6.image.zdjl.recognizeAsync(h, region, c.ImageSet.GuildName);
    return r?.score >= 80 && Object.hasOwn(c.v6.const.guildMap, r.data) ? r.data : null;
  };
  const original = await match(box);
  if (original) return original;
  // At 720p rounding a single stroke can drop a name just under the
  // original threshold. Require agreement at two neighbouring scales.
  const matches = [];
  for (const factor of [0.985, 0.99, 1.01, 1.015]) {
    const name = await match({ ...box, zoom: box.zoom * factor });
    if (name) matches.push(name);
  }
  return matches.length >= 2 && new Set(matches).size === 1 ? matches[0] : null;
}
async function readPage(c, h) {
  if (!(await roleOpen(c, h))) return null;
  const ro = c.角色框,
    j = c.v6.image.jump;
  const centers = nameCenters(h.getScreenAreaColors(ro.功法列表));
  if (!centers.length || centers.length > 5) return null;
  const rows = [];
  for (const center of centers) {
    const spacing = center - (rows.at(-1)?.center || center);
    if (spacing && Math.abs(spacing - ro.功法格子.height) > ro.功法格子.height * 0.15) return null;
    const name = await j.recognizeJumpNameAsync(h, atCenter(ro.功法名称, center), 50);
    const flag = atCenter(ro.是否激发, center);
    const active = await j._isItemSelectedAsync(h, flag);
    const standby = await j._isItemStandbyAsync(h, flag);
    const known = name?.data && Object.hasOwn(c.v6.jump.jumpInfoDic, name.data) && name.data !== "无法识别";
    if (!known) {
      // Unknown decorative or newly released entries may remain in the list.
      // Never accept an unknown name on a marked row.
      if (active || standby) return null;
    }
    if (active && standby) return null;
    rows.push({ name: known ? name.data : "", active, standby, center });
  }
  if (!rows.some((r) => r.name)) return null;
  return rows;
}
function pageKey(rows) {
  return rows.map((r) => r.name + (r.active ? "*" : r.standby ? "+" : "")).join("/");
}
async function consistent(h, read, message) {
  let previous;
  for (let i = 0; i < 4; i++) {
    if (i) h.sleep(120);
    const result = await frame(h, read);
    if (Array.isArray(result)) {
      if (
        previous &&
        pageKey(result) === pageKey(previous) &&
        result.every((r, i) => Math.abs(r.center - previous[i].center) <= 2)
      )
        return result;
    } else if (result && result === previous) return result;
    previous = result;
  }
  throw Error(message);
}
function drag(c, h, down, slow = false) {
  const box = c.角色框.功法列表,
    step = c.角色框.功法格子.height;
  const x = Math.round(box.x + box.width * 0.52);
  const start = Math.round(box.y + box.height * (down ? 0.86 : 0.13));
  const end = Math.round(start + step * (down ? -2 : 3));
  h.swipe(x, start, x, end, down ? (slow ? 1650 : 1010) : 125);
  h.sleep(down ? 430 : 700);
}
function addRows(result, rows) {
  for (const row of rows) {
    const field = row.active ? "jump" : row.standby ? "standby" : null;
    if (!field) continue;
    if (!row.name || (row.active && row.standby) || (result[field] && result[field] !== row.name))
      throw Error("轻功标记不一致，请确认当前角色");
    result[field] = row.name;
  }
  if (result.jump && result.jump === result.standby) throw Error("激发和备用轻功的读数冲突");
}
async function scanJumps(c, h, progress) {
  const page = () => consistent(h, () => readPage(c, h), "轻功列表或标记不清晰，请检查游戏画面");
  let rows = await page();
  for (let pass = 0; pass < 3; pass++) {
    const out = { jump: "", standby: "" };
    // Return to the first page, including when the game remembered a previous scroll.
    let aligned = false;
    for (let i = 0; i < 8; i++) {
      drag(c, h, false);
      const top = await page();
      // A dropped swipe at the bottom can leave the last four names
      // unchanged. Check the position of the first title as well.
      const ro = c.角色框;
      aligned =
        pageKey(top) === pageKey(rows) &&
        Math.abs(top[0].center - ro.功法名称.centerY) < ro.功法格子.height * 0.16;
      rows = top;
      if (aligned) break;
    }
    if (!aligned) throw Error("未能确认轻功列表顶部");
    for (let index = 0; index < 36; index++) {
      addRows(out, rows);
      progress(
        "识别轻功 · 第 " +
          (index + 1) +
          " 屏" +
          (out.jump ? " · 激发 " + out.jump : "") +
          (out.standby ? " · 备用 " + out.standby : ""),
      );
      if (out.jump && out.standby) return out;
      const previous = rows;
      drag(c, h, true, pass > 0);
      rows = await page();
      if (pageKey(previous) === pageKey(rows)) {
        // A single ignored drag cannot prove an empty standby slot.
        drag(c, h, true, true);
        rows = await page();
        if (pageKey(previous) === pageKey(rows)) {
          const ro = c.角色框;
          const bottom = rows.at(-1).center - ro.功法列表.y;
          const gap = ro.功法列表.height - bottom;
          const end = gap / ro.功法格子.height;
          const short =
            rows.length <= 4 &&
            index === 0 &&
            end > 0.9 &&
            !(await frame(h, () => c.v6.image.jump._isMoreThanFourAsync(h)));
          if (short || (end > 0.42 && end < 0.88)) {
            if (!out.jump && out.standby) break;
            return out;
          }
          break;
        }
      }
      // Overlapping names prove that the swipe did not skip a page.
      if (!rows.some((r) => r.name && previous.some((t) => t.name === r.name))) break;
    }
    if (pass < 2) progress("未确认列表连续，正在重新核对轻功");
  }
  throw Error("未能完整核对轻功列表，已保留上次结果");
}
async function recognizeRole(c, h, progress) {
  const ro = c.角色框;
  const tap = (area) => h.click(area.centerX, area.centerY);
  if (!(await frame(h, () => main(c, h)))) throw Error("请先关闭弹窗并回到角色主界面");
  progress("正在读取主角门派");
  tap(c.下侧.角色);
  h.sleep(610);
  try {
    const guild = await consistent(h, () => readGuild(c, h), "未能识别主角门派，请确认角色面板显示的是主角");
    progress(guild === "无" ? "未加入门派 · 正在读取轻功" : guild + " · 正在读取轻功");
    tap(ro.轻功入口);
    h.sleep(650);
    const jumps = await scanJumps(c, h, progress);
    return { guild, ...jumps };
  } finally {
    if (await frame(h, () => roleOpen(c, h))) {
      tap(ro.离开);
      h.sleep(580);
    }
    if (!(await frame(h, () => main(c, h)))) throw Error("角色识别后未能回到主界面，请检查模拟器");
  }
}
module.exports = { recognizeRole, nameCenters, readGuild, readPage, scanJumps, addRows, frame };
