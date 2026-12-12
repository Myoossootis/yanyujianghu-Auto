const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { sourcePath } = require("../app/shute.cjs");
const { createHost, run } = require("../app/engine.cjs");
const { Session } = require("../app/session.cjs");
const { synthetic } = require("./fixture.cjs");
const local = existsSync(sourcePath) ? test : test.skip;

test("a caught resolution error still prevents all subsequent input", () => {
  const frames = [
    { width: 1280, height: 720 },
    { width: 1600, height: 900 },
  ];
  const inputs = [];
  const host = createHost({ call: (kind, data) => (kind === "frame" ? frames.shift() : inputs.push(data)) });
  host.getFrame();
  assert.throws(() => host.getFrame(true), /分辨率/);
  assert.throws(() => host.click(20, 20), /分辨率/);
  assert.throws(() => host.swipe(20, 20, 50, 50, 150), /分辨率/);
  assert.throws(host.assertHealthy, /分辨率/);
  assert.deepEqual(inputs, []);
});

test("collection previews the sampled frame and ordinary prompts reject a resized frame", async (t) => {
  const original = { width: 1280, height: 720 };
  const resized = { width: 1600, height: 900 };
  const previews = [],
    replies = [];
  const s = new Session({
    profile: { queue: [] },
    device: { frame: () => resized },
    emit() {},
    preview: (frame) => previews.push(frame),
  });
  t.after(() => s.finish("stopped"));
  s.lastFrame = original;
  s.reply = (_, message) => replies.push(message);
  await s.rpc({ method: "ask", params: { useLastFrame: true } }, s.worker);
  assert.equal(previews[0], original);
  s.answer(true);
  await s.rpc({ method: "ask", params: {} }, s.worker);
  assert.match(replies[1].error, /分辨率/);
  assert.equal(previews.length, 1);
  assert.equal(s.question, false);
});

test("pause during device connection survives worker initialization", async (t) => {
  const gate = Promise.withResolvers();
  const events = [];
  const s = new Session({
    profile: { queue: [] },
    device: { check: () => gate.promise },
    emit: (e) => events.push(e),
  });
  t.after(() => s.finish("stopped"));
  const started = s.start();
  s.pause(true);
  gate.resolve();
  await started;
  assert.equal(Atomics.load(s.flags, 0), 1);
  assert.deepEqual(events[0], { type: "pause", on: true });
});

test("resume rejects old and in-flight frames until a new worker capture completes", async (t) => {
  const delayed = Promise.withResolvers();
  const inputs = [],
    replies = [];
  const shot = { width: 1280, height: 720 };
  const s = new Session({
    profile: { queue: [] },
    device: { frame: () => shot, input: (args) => inputs.push(args) },
    emit() {},
    preview() {},
  });
  t.after(() => s.finish("stopped"));
  s.worker = { postMessage: (m) => replies.push(m), terminate() {} };
  s.flags = new Int32Array(new SharedArrayBuffer(8));
  s.active = "世界地图巡检";
  const rpc = (method, params) => s.rpc({ method, params }, s.worker);
  await rpc("frame");
  s.pause(true);
  s.pause(false);
  await rpc("input", [12, 34]);
  assert.match(replies.at(-1).error, /重新识别/);
  s.device.frame = () => delayed.promise;
  const reading = rpc("frame");
  s.pause(true);
  s.pause(false);
  delayed.resolve(shot);
  await reading;
  await rpc("input", [1, 2, 3, 4, 250]);
  assert.match(replies.at(-1).error, /重新识别/);
  assert.deepEqual(inputs, []);
  await rpc("frame");
  await rpc("input", [56, 78]);
  assert.deepEqual(inputs, [[56, 78]]);
});

for (const delayed of [false, true]) {
  test(
    "stop invalidates " + (delayed ? "opening" : "visible") + " confirmation and late answers",
    async (t) => {
      const gate = Promise.withResolvers();
      const events = [],
        replies = [];
      const shot = { width: 1280, height: 720 };
      const s = new Session({
        profile: { queue: [] },
        device: { frame: () => (delayed ? gate.promise : shot) },
        emit: (e) => events.push(e.type),
        preview() {},
      });
      t.after(() => s.finish("stopped"));
      let terminated = 0;
      s.worker = {
        postMessage: (m) => replies.push(m),
        terminate() {
          terminated++;
        },
      };
      s.flags = new Int32Array(new SharedArrayBuffer(8));
      const asking = s.rpc({ method: "ask", params: { title: "确认收取资源" } }, s.worker);
      if (!delayed) await asking;
      assert.equal(s.question, true);
      s.finish("stopped");
      gate.resolve(shot);
      await asking;
      s.answer(true);
      assert.equal(terminated, 1);
      assert.equal(s.question, false);
      assert.equal(Atomics.load(s.flags, 0), 2);
      assert.deepEqual(events, delayed ? ["stopped"] : ["ask", "stopped"]);
      assert.deepEqual(replies, []);
    },
  );
}

local("leaving the map while declining collection never taps a stale return button", async () => {
  const { io, inputs } = collection(false);
  await run(io);
  assert.equal(inputs.length, 1);
});
local("collection rejects red/green changes even when the blue channel is identical", async () => {
  const { io, inputs } = collection(true);
  await assert.rejects(run(io), /按钮发生变化/);
  assert.equal(inputs.length, 1);
});
function collection(accept) {
  const shot = synthetic(1600, 900);
  const map = { ...shot, data: Buffer.alloc(shot.data.length, Buffer.from([0, 148, 229, 255])) };
  const inputs = [];
  let current = shot;
  const io = {
    profile: { queue: [{ name: "收取资源" }] },
    sleep() {},
    emit() {},
    log() {},
    call(kind, data) {
      if (kind === "frame") return current;
      if (kind === "input") {
        inputs.push(data);
        current = inputs.length === 1 ? map : shot;
      }
      if (kind === "ask") {
        if (!accept) current = shot;
        else {
          const box = shot.areas.collect;
          for (let y = box.y; y < box.y + box.height; y++)
            for (let x = box.x; x < box.x + box.width; x++)
              map.data.writeUInt32LE(0xff002200, (y * map.width + x) * 4);
        }
        return accept;
      }
    },
  };
  return { io, inputs };
}

local("skip waits for in-flight device work and is honored after a later interruption", async (t) => {
  const pending = Promise.withResolvers();
  const resume = [];
  const queue = [{ name: "世界地图巡检" }, { name: "定位检查" }];
  const s = new Session({
    profile: { queue },
    emit(e) {
      if (e.type === "checkpoint") resume.push(e.checkpoint);
    },
  });
  t.after(() => s.finish("stopped"));
  let launches = 0;
  s.launch = () => launches++;
  s.worker = { terminate() {} };
  s.pending = pending.promise;
  s.active = queue[0].name;
  const skip = s.skip();
  await new Promise((r) => setImmediate(r));
  assert.equal(launches, 0);
  pending.resolve();
  await skip;
  assert.equal(launches, 1);
  assert.deepEqual(resume, ["skip/世界地图巡检"]);
  const shot = synthetic(1280, 720);
  const results = [];
  await run({
    profile: { queue },
    resume,
    log() {},
    sleep() {},
    emit(e) {
      if (e.type === "result") results.push(e.status);
    },
    call(method) {
      assert.equal(method, "frame");
      return shot;
    },
  });
  assert.deepEqual(results, ["skip", "done"]);
});
