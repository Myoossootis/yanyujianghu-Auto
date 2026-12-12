const { parentPort, workerData, receiveMessageOnPort } = require("node:worker_threads");
const { run } = require("./engine.cjs");
const { profile, resume, cooldowns, shared, scan, deferred } = workerData;
const flags = new Int32Array(shared);
const emit = (event) => parentPort.postMessage(event);
function checkpoint() {
  while (Atomics.load(flags, 0) === 1) Atomics.wait(flags, 0, 1, 300);
  if (Atomics.load(flags, 0) === 2) throw Error("已停止");
}
function sleep(ms) {
  let left = ms;
  do {
    checkpoint();
    const start = Date.now();
    Atomics.wait(flags, 0, 0, Math.min(left, 150));
    left -= Date.now() - start;
  } while (left > 0);
}
function call(method, params) {
  checkpoint();
  Atomics.store(flags, 1, 0);
  emit({ type: "rpc", method, params });
  while (!Atomics.load(flags, 1)) {
    Atomics.wait(flags, 1, 0, 250);
    checkpoint();
  }
  const { message } = receiveMessageOnPort(parentPort);
  if (message.error) throw Error(message.error);
  return message.result;
}
run({
  profile,
  resume,
  cooldowns,
  deferred,
  call,
  sleep,
  emit,
  scan,
  log: (text) => emit({ type: "log", text }),
}).then(
  () => emit({ type: "end" }),
  (err) => emit({ type: "failure", text: err.message || String(err) }),
);
