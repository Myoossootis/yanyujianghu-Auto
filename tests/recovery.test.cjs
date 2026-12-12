const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { Session } = require("../app/session.cjs");
const { synthetic } = require("./fixture.cjs");
const local = existsSync(sourcePath) ? test : test.skip;

async function collect(saveResult, resume = []) {
  const { areas, ...main } = synthetic(1600, 900);
  const map = { ...main, data: Buffer.alloc(main.data.length, Buffer.from([0, 148, 229, 255])) };
  const events = [];
  const done = Promise.withResolvers();
  let onMap = false;
  const session = new Session({
    profile: { queue: [{ name: "收取资源" }] },
    resume,
    device: {
      check() {},
      frame: () => (onMap ? map : main),
      input([x, y]) {
        const button = Object.keys(areas).find(
          (key) => Math.trunc(areas[key].centerX) === x && Math.trunc(areas[key].centerY) === y,
        );
        events.push({ type: "input", button });
        if (button === "open") onMap = true;
        if (button === "close") onMap = false;
      },
    },
    preview() {},
    emit(e) {
      events.push(e);
      if (e.type === "checkpoint") return saveResult;
      if (e.type === "ask") {
        if (e.title === "确认收取资源") session.answer(true);
        else session.finish("stopped");
      }
      if (["end", "failure", "stopped"].includes(e.type)) done.resolve(e);
    },
  });
  const timer = setTimeout(() => session.finish("failure", "worker timed out"), 15000);
  let exited;
  try {
    await session.start();
    if (session.worker) exited = new Promise((resolve) => session.worker.once("exit", resolve));
    const terminal = await done.promise;
    const steps = events
      .filter((e) => ["input", "ask", "checkpoint"].includes(e.type))
      .map((e) => e.button ?? e.title ?? e.type);
    return { events, steps, terminal, resume: [...session.resume] };
  } finally {
    clearTimeout(timer);
    session.finish("stopped");
    await exited;
  }
}

local("collection requires an explicit synchronous save acknowledgement before tapping", async () => {
  for (const response of [false, undefined, Promise.resolve(true)]) {
    const run = await collect(response);
    assert.deepEqual(run.steps, ["open", "确认收取资源", "checkpoint"]);
    assert.equal(run.terminal.type, "failure");
    assert.match(run.terminal.text, /保存/);
    assert.deepEqual(run.resume, []);
  }
});

local("stopping at collection verification prevents a second tap without claiming completion", async () => {
  const first = await collect(true);
  assert.deepEqual(first.steps, ["open", "确认收取资源", "checkpoint", "collect", "核对领取结果"]);
  assert.equal(first.terminal.type, "stopped");
  const saved = first.events.find((e) => e.type === "checkpoint");
  assert.match(saved.point, /^收取资源\/.+/);
  assert.match(saved.label, /收取资源/);
  assert.equal(saved.checkpoint, "attempt/" + saved.point + "/领取");
  assert.deepEqual(first.resume, [saved.checkpoint]);
  assert(!first.events.some((e) => e.type === "result"));

  const retry = await collect(true, first.resume);
  assert.equal(retry.terminal.type, "end");
  assert.deepEqual(retry.steps, []);
  assert.deepEqual(retry.resume, first.resume);
  assert.deepEqual(
    retry.events.filter((e) => e.type === "result"),
    [{ type: "result", name: "收取资源", status: "skip", complete: 0, skipped: 1 }],
  );
});
