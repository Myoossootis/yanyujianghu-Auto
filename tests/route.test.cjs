const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { setup, catalog, expand, prepare } = require("../app/plans.cjs");

const local = existsSync(sourcePath) ? test : test.skip;
const selection = (indices) => Object.fromEntries(indices.map((i) => [i, 1]));
const resource = (a) => ({ map: a.map, site: a.x + "_" + a.y, item: a.objectName });

function fixture() {
  const c = setup({ getStorage() {}, setStorage() {} });
  const tasks = catalog(c).tasks;
  const def = tasks.find((d) => d.name === "采集");
  const route = (indices, order) =>
    expand(c.v6, def, { name: def.name, selected: selection(indices), order });
  return { c, tasks, def, route };
}

local("every shute gathering point expands alone with its exact map, coordinates and resource", () => {
  const { def, route } = fixture();
  assert.equal(def.points.length, 72);
  for (const [i, point] of def.points.entries()) {
    const actions = route([i], [i]);
    assert.deepEqual(Array.from(actions, resource), [point]);
  }
});

local("select all preserves legacy order or follows an explicit reversed route", () => {
  const { c, def, route } = fixture();
  const all = def.points.map((_, i) => i);
  const original = route(all);
  assert.deepEqual(Array.from(original, resource), def.points);
  assert.equal(new Set(Array.from(original, (a) => a.id)).size, all.length);
  const task = { name: "采集", selected: selection(all), order: [...all].reverse() };
  const [group] = prepare(c, { queue: [task] });
  assert.deepEqual(Array.from(group.actions, resource), [...def.points].reverse());
  assert.deepEqual(
    Array.from(group.actions, (a) => a.id),
    Array.from(original, (a) => a.id).reverse(),
  );
});

local("route ignores deselected or duplicate indices and appends missing points in shute order", () => {
  const { def, route } = fixture();
  const selected = [0, 3, 15, 26, 51];
  const order = Object.freeze([51, 26, 66, 26, -1, 1.5, 1000, "15", 0]);
  assert.deepEqual(
    Array.from(route(selected, order), resource),
    [51, 26, 0, 3, 15].map((i) => def.points[i]),
  );
  assert.deepEqual(Array.from(route(selected, []), resource), Array.from(route(selected), resource));
});

local("invalid gathering selections cannot silently change or shorten the route", () => {
  const { c, def } = fixture();
  for (const selected of [{}, { [-1]: 1 }, { [def.points.length]: 1 }, { 0: 0 }, { 0: 2 }, { length: 1 }])
    assert.throws(() => expand(c.v6, def, { name: def.name, selected }), /点位|勾选/);
});

local("missing, duplicated or misidentified generated resources fail validation", () => {
  const { c, route } = fixture();
  const [a, b] = route([0, 1]);
  for (const actions of [[a], [a, a], [a, { map: b.map, x: b.x, y: b.y, objectName: "错误的资源" }]]) {
    c.v6.action.manager._makeActions = () => actions;
    assert.throws(() => route([0, 1], [1, 0]), /采集/);
  }
});

local("desktop descriptions distinguish walking routes from optional puppet collection", () => {
  const { tasks } = fixture();
  const desc = (name) => tasks.find((d) => d.name === name).desc;
  assert.match(desc("采集"), /所选顺序步行/);
  assert.match(desc("收取资源"), /已放置的傀儡.*默认关闭/);
  for (const name of ["购物", "宰杀"]) assert.match(desc(name), /任务设置/);
});
