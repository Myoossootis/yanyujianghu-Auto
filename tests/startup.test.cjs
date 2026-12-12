const test = require("node:test");
const assert = require("node:assert/strict");
const { initial, beginRun, finishRun, due } = require("../app/state.cjs");

test("a failed or cancelled connection allows a fresh retry without repeating the daily schedule", () => {
  const now = new Date(2026, 11, 12, 8, 0, 10);
  for (const mode of ["start", "scheduled"]) {
    for (const outcome of ["failure", "stopped"]) {
      const state = initial();
      const p = state.profiles[0];
      p.scheduled = state.accepted = true;
      beginRun(state, mode, p, now);
      finishRun(state, mode, p, outcome, false);
      assert.equal(state.checkpoints[p.id], undefined);
      assert.equal(due(state, now), false);
      assert.deepEqual(beginRun(state, "start", p, now), []);
    }
  }
});

test("interruption after progress preserves even the first unfinished point", () => {
  for (const outcome of ["failure", "stopped"]) {
    const state = initial();
    const p = state.profiles[0];
    beginRun(state, "start", p);
    finishRun(state, "start", p, outcome, true);
    assert.throws(() => beginRun(state, "start", p), /断点/);
    assert.deepEqual(beginRun(state, "resume", p), []);
    finishRun(state, "resume", p, outcome, false);
    assert.throws(() => beginRun(state, "start", p), /断点/);
    beginRun(state, "resume", p);
    finishRun(state, "resume", p, "end", true);
    assert.equal(state.checkpoints[p.id], undefined);
  }
});

test("inspection and connection failures leave completed and skipped points intact", () => {
  const state = initial();
  const p = state.profiles[0];
  beginRun(state, "start", p);
  state.checkpoints[p.id].points.push("采集/南阳", "skip/运镖");
  const before = structuredClone(state.checkpoints);
  finishRun(state, "start", p, "failure", false);
  for (const [mode, outcome] of [
    ["inspect", "failure"],
    ["inspect", "end"],
    ["resume", "failure"],
  ]) {
    beginRun(state, mode, p);
    finishRun(state, mode, p, outcome, false);
    assert.deepEqual(state.checkpoints, before);
  }
});
