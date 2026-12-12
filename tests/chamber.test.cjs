const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { setup, catalog, prepare } = require("../app/plans.cjs");
const { perform, run, createHost, configure, excludeAttempts } = require("../app/engine.cjs");
const { wen, amount, money, payBill, invoice } = require("../app/chamber.cjs");
const { Session } = require("../app/session.cjs");
const local = existsSync(require("../app/shute.cjs").sourcePath) ? test : test.skip;
const profile = { queue: [{ name: "商会" }], dpi: 320 };
const point = "商会/商会_洛阳_31_12",
  checkpoint = "attempt/" + point + "/付款";
const stub = { getStorage() {}, setStorage() {} };
local("chamber pickup has no shopping list and never changes normal shute expansion", () => {
  const c = setup(stub);
  const task = catalog(c).tasks.find((t) => t.name === "商会");
  assert.deepEqual(task.points, []);
  assert(!task.repeatable);
  const shop = { name: "购物", selected: { 1: 2 } };
  const orders = prepare(c, { queue: [shop, ...profile.queue] });
  assert.deepEqual({ ...orders[0].actions[0].shopping }, { 止血散: 2 });
  assert.deepEqual(orders[1].actions, [{ name: "商会", id: "商会_洛阳_31_12", map: "洛阳", x: 31, y: 12 }]);
  assert.throws(() => prepare(c, { queue: [{ name: "商会", loop: true }] }), /只支持执行一次/);
  assert.throws(() => prepare(c, { queue: [...profile.queue, ...profile.queue] }), /重复/);
  assert(!excludeAttempts(orders[0].actions[0], new Set([checkpoint]), () => {}));
  assert(excludeAttempts(orders[1].actions[0], new Set([checkpoint]), () => {}));
});
test("silver totals are integer wen and require explicit currency units", () => {
  for (const [text, n] of [
    ["5两3文", 5003],
    ["18两", 18000],
    ["50文", 50],
    ["0文", 0],
  ]) {
    assert.equal(wen(text), n);
    assert.equal(amount(n), text);
  }
  for (const text of ["", "10", "1元宝", "5两2", "1两1000文", "10文3两", null, undefined])
    assert.equal(wen(text), null);
});
function payment({ reply = true, saved = true, change = {}, balance = 15750, fail = false } = {}) {
  const log = [];
  const c = {
    v6: {
      data: { setting: { shopWhenMoney: 0.5 } },
      zdjl: {
        click(h, p) {
          log.push(["tap", p]);
          if (fail) throw Error("设备断开");
        },
      },
    },
  };
  const bill = {
    balance,
    cost: 12345,
    button: { x: 920, y: 709 },
    goods: [0x333333, 0x135ab8],
    area: { x: 12, y: 13, width: 30, height: 50 },
  };
  const h = {
    sleep() {},
    rpc(method, data) {
      log.push([method, data]);
      return reply;
    },
  };
  return {
    log,
    execute: () =>
      payBill(
        c,
        h,
        (label) => {
          log.push(["save", label]);
          return saved;
        },
        () => (log.length ? { ...bill, ...change } : bill),
      ),
  };
}
test("a warehouse preview must be confirmed and saved before the single charge", async () => {
  const s = payment();
  assert.deepEqual(await s.execute(), { balance: 15750, cost: 12345, left: 3405 });
  assert.deepEqual(
    s.log.map((e) => e[0]),
    ["ask", "save", "tap"],
  );
  assert(s.log[0][1].useLastFrame);
  assert.match(s.log[0][1].text, /12两345文.*15两750文.*3两405文/);
  assert.match(s.log[1][1], /商会.*12两345文/);
});
test("insufficient silver, refusal or an unacknowledged checkpoint never pays", async () => {
  for (const opts of [
    { balance: 12844 },
    { reply: false },
    { reply: 1 },
    { saved: false },
    { saved: null },
    { saved: Promise.resolve(true) },
  ]) {
    const s = payment(opts);
    await assert.rejects(s.execute(), /未付款|取消付款/);
    assert(!s.log.some((e) => e[0] === "tap"));
  }
});
test("a changed item at the same price, different price, balance or layout invalidates the preview", async () => {
  for (const change of [
    { goods: [0x333333, 0x112233] },
    { cost: 12344 },
    { balance: 16750 },
    { button: { x: 888, y: 709 } },
  ]) {
    const s = payment({ change });
    await assert.rejects(s.execute(), /发生变化/);
    assert.deepEqual(
      s.log.map((e) => e[0]),
      ["ask"],
    );
  }
});
test("the session checks freshness and records the specific warehouse charge only once", async () => {
  let ok = false,
    reply;
  const s = new Session({ profile, device: {}, emit: (e) => e.type === "checkpoint" && ok });
  const worker = (s.worker = {});
  s.reply = (_, value) => (reply = value);
  const request = async () => {
    await s.rpc({ method: "protect", params: { point, checkpoint, label: "商会 · 整批提货" } }, worker);
    return reply;
  };
  try {
    s.active = "购物";
    assert.match((await request()).error, /重复点击/);
    s.active = "商会";
    assert.match((await request()).error, /过期/);
    s.frameEpoch = s.pauseEpoch;
    assert.match((await request()).error, /保存/);
    ok = true;
    assert.equal((await request()).result, true);
    assert.match((await request()).error, /重复点击/);
  } finally {
    s.worker = null;
    s.finish("end");
  }
});
local("lost payment reply skips the entire chamber on resume, including role scan", async () => {
  const s = payment({ fail: true });
  await assert.rejects(s.execute(), /设备断开/);
  assert.deepEqual(
    s.log.map((e) => e[0]),
    ["ask", "save", "tap"],
  );
  const events = [];
  await run({
    profile,
    scan: "before",
    resume: [checkpoint],
    emit: (e) => events.push(e),
    log() {},
    sleep() {},
    call(method) {
      assert.equal(method, "frame");
      return { width: 1600, height: 900, data: Buffer.alloc(1600 * 900 * 4) };
    },
  });
  assert.deepEqual(events, [{ type: "result", name: "商会", status: "skip", complete: 0, skipped: 1 }]);
});

function digits(c, text, z, width = 197, height = 38) {
  const data = new Array(width * height).fill(0);
  let x0 = 4;
  for (const key of text) {
    const g = c.ImageSet.Money[key],
      w = Math.round(g.width * z),
      h = Math.round(g.height * z);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (g.data[Math.floor(((y + 0.5) * g.height) / h) * g.width + Math.floor(((x + 0.5) * g.width) / w)])
          data[(y + Math.round((height - h) / 2)) * width + x + x0] = 0xffffff;
    x0 += w + 4;
  }
  return { width, height, data };
}
local("warehouse reads narrow ones with two readers and fails closed on disagreement", () => {
  const c = setup(stub),
    area = digits(c, "11两345文", 0.95);
  assert.equal(money(c, area, 1), 11345);
  assert.equal(money(c, digits(c, "100两", 0.95), 1), 100000);
  assert.equal(money(c, digits(c, "1两40文", 0.95), 1), 1040);
  c.v6.api._getNumber = () => "1两345文";
  assert.equal(money(c, area, 1), null);
});
// Synthetic ink regions and the local shute number templates are sufficient
// to exercise the actual payment and post-payment branch without a device.
function region(code, n, on = 0x27150c, off = 0xffffff) {
  const width = n * 5,
    height = (code.length / n) * 4,
    data = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const level = +code[Math.floor(y / 4) * n + Math.floor(x / 5)];
      data.push(((x % 5) + 5 * (y % 4)) * 9 < level * 20 ? on : off);
    }
  return { width, height, data };
}
function warehouse(after = "48两250文") {
  const calls = [];
  const screen = { width: 1600, height: 900, data: Buffer.alloc(1600 * 900 * 4) };
  const io = {
    profile,
    log() {},
    emit() {},
    sleep() {},
    call(k, p) {
      if (k === "frame") return screen;
      calls.push([k, p]);
      return true;
    },
  };
  const h = createHost(io),
    c = setup(h, profile),
    v = c.v6;
  configure(c, h, profile, h.getFrame(), io);
  const action = prepare(c, profile)[0].actions[0];
  const field = c.上侧.银两;
  const hud = digits(c, after, field.zoom, field.width, field.height);
  const pixels = new Uint32Array(screen.data.buffer);
  for (let y = 0; y < field.height; y++)
    for (let x = 0; x < field.width; x++)
      pixels[(field.y + y) * 1600 + field.x + x] = hud.data[y * field.width + x];
  const silver = region(
    "763733651000365665597257265425697572036447508750017579986500022245348610399600289810152000023100000067000000",
    12,
    0x427baa,
  );
  const boxes = {
    "643,130": region(
      "144400150000500024216572005330053501553211352554644645605773466600423004250157723234003320032301657545161054500456031040",
      20,
    ),
    "812,681": region(
      "030000303004321141305654043351457402636636520623510223225352314303233026561242400760031040224313545275660313503715424346",
      20,
    ),
    "387,660": region(
      "356564004657442353521077685503341300573736690572017656640737200041504005037710562163",
      14,
    ),
    "387,718": region(
      "164555002352226872670057555626557800285470876688015576901652570006449045313300150050",
      14,
    ),
    "461,658": silver,
    "461,716": silver,
    "524,663": digits(c, "11两750文", 0.95),
    "524,721": digits(c, "60两", 0.95),
    "398,203": { data: [0x123456, 0x880011] },
  };
  const blank = { width: 1, height: 1, data: [0xffffff] };
  const name = region(
    "234210160036030023423554116150364732758548660565634605016565344402555117483055843675016450460500545054550165500667505545",
    20,
  );
  const paid = () => calls.some(([k]) => k === "input");
  h.getScreenAreaColors = (b) =>
    paid() ? (b.x === 1444 && b.y === 472 ? name : blank) : boxes[[b.x, b.y]] || blank;
  v.popup.isInMainAsync = paid;
  v.popup.isDialogOpenedAsync = () => false;
  v.api.getMapXYAsync = () => ({ isSuccess: true, map: "洛阳", x: 31, y: 12 });
  v.api.findImageAsync = () => true;
  return { calls, c, h, boxes, buy: () => perform(c, h, action, io) };
}
local(
  "the actual chamber action resumes an open warehouse, pays once and verifies the HUD balance",
  async () => {
    const f = warehouse();
    assert.equal(invoice(f.c, f.h)?.cost, 11750);
    assert.match(await f.buy(), /提货完成.*11两750文.*48两250文/);
    assert.deepEqual(
      f.calls.map(([k]) => k),
      ["ask", "protect", "input"],
    );
    assert.equal(f.calls[1][1].checkpoint, checkpoint);
    assert.deepEqual(f.calls[2][1], [920, 709]);
  },
);
local("both silver icons, heading, payment label and price labels must all be present", () => {
  const f = warehouse();
  for (const key of ["461,658", "461,716", "643,130", "812,681", "387,660", "387,718"]) {
    const original = f.boxes[key];
    delete f.boxes[key];
    assert.equal(invoice(f.c, f.h), null);
    f.boxes[key] = original;
  }
});
local("a wrong post-payment balance stops with a pending review instead of paying again", async () => {
  const f = warehouse("47两");
  await assert.rejects(f.buy(), /未确认提货后余额/);
  assert.deepEqual(
    f.calls.map(([k]) => k),
    ["ask", "protect", "input"],
  );
});
