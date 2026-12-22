import test from 'node:test';
import assert from 'node:assert/strict';
import { initialMobileSession, reduceMobileSession, MOBILE_SESSION_PHASES } from '../tools/fusion_mobile_session.mjs';

test('session lifecycle arm -> begin -> finish -> reset', () => {
  let s = initialMobileSession();
  let r = reduceMobileSession(s, 'arm'); assert.equal(r.state.phase, 'scheduled'); assert.deepEqual(r.effects, ['schedule-background-task']); s = r.state;
  r = reduceMobileSession(s, 'begin'); assert.equal(r.state.phase, 'running'); assert.deepEqual(r.effects, ['start-or-resume-work']); s = r.state;
  r = reduceMobileSession(s, 'finish'); assert.equal(r.state.phase, 'completed'); assert.ok(r.effects.includes('save-result')); s = r.state;
  r = reduceMobileSession(s, 'reset'); assert.equal(r.state.phase, 'idle'); assert.deepEqual(r.effects, []);
});

test('OS expiration checkpoints and allows resume; pause requires checkpoint', () => {
  let s = initialMobileSession();
  s = reduceMobileSession(s, 'arm').state;
  s = reduceMobileSession(s, 'begin').state;
  const expired = reduceMobileSession(s, 'expire');
  assert.equal(expired.state.phase, 'paused');
  assert.equal(expired.state.pausedReason, 'os-expired');
  assert.deepEqual(expired.effects, ['stop-work', 'save-checkpoint']);
  const armed = reduceMobileSession(expired.state, 'arm');
  assert.equal(armed.state.phase, 'scheduled');
  assert.equal(armed.state.pausedReason, null);
  const resumed = reduceMobileSession(armed.state, 'begin');
  assert.equal(resumed.state.phase, 'running');
  const paused = reduceMobileSession(resumed.state, 'pause');
  assert.equal(paused.state.pausedReason, 'user-paused');
  assert.ok(paused.effects.includes('save-checkpoint'));
});

test('cancel and fail are terminal until reset; invalid transitions throw', () => {
  let s = initialMobileSession();
  assert.throws(() => reduceMobileSession(s, 'begin'), /invalid transition/);
  for (const e of ['expire', 'pause', 'finish', 'fail', 'cancel', 'reset']) {
    assert.throws(() => reduceMobileSession(s, e), /invalid transition/);
  }
  const running = reduceMobileSession(reduceMobileSession(s, 'arm').state, 'begin').state;
  const cancelled = reduceMobileSession(running, 'cancel');
  assert.equal(cancelled.state.phase, 'cancelled');
  assert.ok(cancelled.effects.includes('cancel-background-request'));
  assert.throws(() => reduceMobileSession(cancelled.state, 'begin'), /invalid transition/);
  const failed = reduceMobileSession(running, 'fail');
  assert.equal(failed.state.phase, 'failed');
  assert.deepEqual(failed.effects, ['record-failure']);
  assert.equal(reduceMobileSession(failed.state, 'reset').state.phase, 'idle');
  assert.equal(MOBILE_SESSION_PHASES.length, 7);
});
