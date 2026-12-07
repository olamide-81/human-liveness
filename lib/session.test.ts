import assert from "node:assert/strict";
import test from "node:test";
import {
  createSession,
  faceMark,
  reduceSession,
  sameFace,
  type Observation,
  type SessionState,
} from "./session.ts";

function obs(partial: Partial<Observation> & { at: number }): Observation {
  return {
    faceCount: 1,
    centerX: 0.5,
    centerY: 0.5,
    faceWidth: 0.42,
    roll: 0,
    pitch: 0,
    blinkLeft: false,
    blinkRight: false,
    imageFacing: "center",
    brightness: 140,
    ...partial,
  };
}

function run(start: number, frames: Observation[]): SessionState {
  return frames.reduce(reduceSession, createSession(start));
}

test("asks the person to step into the circle when no face is visible", () => {
  const state = reduceSession(createSession(0), obs({ at: 100, faceCount: 0 }));
  assert.equal(state.phase.kind, "running");
  if (state.phase.kind !== "running") return;
  assert.equal(state.phase.step, "center");
  assert.equal(state.phase.hint, "Move your face into the circle");
});

test("asks for more light when the frame is dark", () => {
  const state = reduceSession(createSession(0), obs({ at: 100, brightness: 10 }));
  assert.equal(state.phase.kind, "running");
  if (state.phase.kind !== "running") return;
  assert.equal(state.phase.hint, "Find a brighter spot");
});

test("stops the step when a second person is in view", () => {
  const state = reduceSession(createSession(0), obs({ at: 100, faceCount: 2 }));
  assert.equal(state.phase.kind, "running");
  if (state.phase.kind !== "running") return;
  assert.equal(state.phase.hint, "Only one person should be in view");
});

test("a steady centered face moves on to the blink", () => {
  const state = run(0, [obs({ at: 0 }), obs({ at: 800 })]);
  assert.equal(state.step, "blink");
  assert.equal(state.phase.kind, "running");
  if (state.phase.kind !== "running") return;
  assert.match(state.phase.hint, /Blink/);
});

test("looking away resets the center timer", () => {
  const started = reduceSession(createSession(0), obs({ at: 0 }));
  const away = reduceSession(
    started,
    obs({ at: 400, imageFacing: "left" }),
  );
  const back = reduceSession(away, obs({ at: 500 }));
  assert.equal(back.step, "center");
  assert.equal(back.holdSince, 500);
});

test("a blink counts only after the eyes open again", () => {
  let state = run(0, [obs({ at: 0 }), obs({ at: 800 })]);
  state = reduceSession(state, obs({ at: 900, blinkLeft: true, blinkRight: true }));
  assert.equal(state.step, "blink");
  state = reduceSession(state, obs({ at: 1_100, blinkLeft: true }));
  assert.equal(state.step, "blink");
  state = reduceSession(state, obs({ at: 1_300 }));
  assert.equal(state.step, "left");
});

test("the on-screen left turn is the opposite of the raw camera image", () => {
  let state = run(0, [obs({ at: 0 }), obs({ at: 800 })]);
  state = reduceSession(state, obs({ at: 900, blinkLeft: true }));
  state = reduceSession(state, obs({ at: 1_100 }));
  assert.equal(state.step, "left");

  const wrongWay = runFrom(state, [
    obs({ at: 1_100, imageFacing: "left" }),
    obs({ at: 2_000, imageFacing: "left" }),
  ]);
  assert.equal(wrongWay.step, "left");

  const rightWay = runFrom(state, [
    obs({ at: 1_100, imageFacing: "right" }),
    obs({ at: 1_700, imageFacing: "right" }),
  ]);
  assert.equal(rightWay.step, "right");
});

test("a full check with strong scores passes", () => {
  const state = happyPath(0.86, 0.74);
  assert.equal(state.phase.kind, "passed");
  if (state.phase.kind !== "passed") return;
  assert.equal(state.phase.scores.looksReal, 0.86);
  assert.equal(state.phase.scores.looksLive, 0.74);
});

test("a photo-like score fails even if every movement happened", () => {
  const state = happyPath(0.12, 0.9);
  assert.equal(state.phase.kind, "failed");
  if (state.phase.kind !== "failed") return;
  assert.equal(state.phase.code, "spoof");
});

test("a weak liveness score fails after the movements", () => {
  const state = happyPath(0.8, 0.2);
  assert.equal(state.phase.kind, "failed");
  if (state.phase.kind !== "failed") return;
  assert.equal(state.phase.code, "not-live");
});

test("the check ends when time runs out", () => {
  const state = reduceSession(createSession(0), obs({ at: 50_001 }));
  assert.equal(state.phase.kind, "failed");
  if (state.phase.kind !== "failed") return;
  assert.equal(state.phase.code, "timeout");
});

test("a different face on the last step fails", () => {
  const mark = { eyeSpan: 0.45, cheekSpan: 0.8, noseY: 0.2 };
  const swapped = { eyeSpan: 0.2, cheekSpan: 0.8, noseY: 0.2 };
  let state = run(0, [obs({ at: 0, mark }), obs({ at: 800, mark })]);
  assert.equal(state.step, "blink");
  assert.equal(state.faceMark, mark);
  state = reduceSession(state, obs({ at: 900, blinkRight: true, mark }));
  state = reduceSession(state, obs({ at: 1_100, mark }));
  state = reduceSession(state, obs({ at: 1_100, imageFacing: "right", mark }));
  state = reduceSession(state, obs({ at: 1_700, imageFacing: "right", mark }));
  state = reduceSession(state, obs({ at: 1_700, imageFacing: "left", mark }));
  state = reduceSession(state, obs({ at: 2_300, imageFacing: "left", mark }));
  state = reduceSession(state, obs({ at: 2_300, real: 0.9, live: 0.9, mark: swapped }));
  assert.equal(state.phase.kind, "failed");
  if (state.phase.kind !== "failed") return;
  assert.equal(state.phase.code, "swapped");
});

test("a photo swapped in at the end fails even when earlier scores were strong", () => {
  let state = run(0, [obs({ at: 0 }), obs({ at: 800 })]);
  state = reduceSession(state, obs({ at: 900, blinkRight: true }));
  state = reduceSession(state, obs({ at: 1_100 }));
  state = reduceSession(state, obs({ at: 1_100, imageFacing: "right" }));
  state = reduceSession(state, obs({ at: 1_700, imageFacing: "right" }));
  state = reduceSession(state, obs({ at: 1_700, imageFacing: "left" }));
  state = reduceSession(state, obs({ at: 2_300, imageFacing: "left" }));
  state = reduceSession(state, obs({ at: 2_300, real: 0.9, live: 0.9 }));
  state = reduceSession(state, obs({ at: 3_800, real: 0.1, live: 0.9 }));
  assert.equal(state.phase.kind, "failed");
  if (state.phase.kind !== "failed") return;
  assert.equal(state.phase.code, "spoof");
});

test("the same face shape is accepted and a changed one is not", () => {
  const mesh = faceMesh();
  const mark = faceMark(mesh);
  assert.ok(mark);
  assert.equal(sameFace(mark, mark), true);
  mesh[33] = [0.42, 0.4, 0];
  mesh[263] = [0.58, 0.4, 0];
  const swapped = faceMark(mesh);
  assert.ok(swapped);
  assert.equal(sameFace(mark, swapped), false);
});

test("a finished check ignores later frames", () => {
  const passed = happyPath(0.9, 0.9);
  const again = reduceSession(passed, obs({ at: 20_000, faceCount: 0 }));
  assert.equal(again.phase.kind, "passed");
});

function runFrom(start: SessionState, frames: Observation[]): SessionState {
  return frames.reduce(reduceSession, start);
}

function happyPath(real: number, live: number): SessionState {
  let state = run(0, [obs({ at: 0 }), obs({ at: 800 })]);
  state = reduceSession(state, obs({ at: 900, blinkRight: true }));
  state = reduceSession(state, obs({ at: 1_100 }));
  state = reduceSession(
    state,
    obs({ at: 1_100, imageFacing: "right" }),
  );
  state = reduceSession(
    state,
    obs({ at: 1_700, imageFacing: "right" }),
  );
  state = reduceSession(state, obs({ at: 1_700, imageFacing: "left" }));
  state = reduceSession(state, obs({ at: 2_300, imageFacing: "left" }));
  state = reduceSession(state, obs({ at: 2_300, real, live }));
  state = reduceSession(state, obs({ at: 3_800, real, live }));
  return state;
}

function faceMesh(): number[][] {
  const pts = Array.from({ length: 468 }, () => [0, 0, 0]);
  pts[10] = [0.5, 0.2, 0];
  pts[152] = [0.5, 0.7, 0];
  pts[33] = [0.35, 0.4, 0];
  pts[263] = [0.65, 0.4, 0];
  pts[234] = [0.25, 0.5, 0];
  pts[454] = [0.75, 0.5, 0];
  pts[1] = [0.5, 0.5, 0];
  return pts;
}
