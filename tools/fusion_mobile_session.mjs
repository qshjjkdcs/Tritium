// Platform-neutral session state machine for Fusion Mobile background work.
// The Swift layer maps effects to official BGProcessingTask / BGContinuedProcessingTask
// calls, checkpoints and UI; this module only defines the allowed lifecycle.
export const MOBILE_SESSION_PHASES = ['idle', 'scheduled', 'running', 'paused', 'completed', 'failed', 'cancelled'];

export function initialMobileSession() { return { phase: 'idle', pausedReason: null }; }

const ALLOWED = {
  idle: ['arm'],
  scheduled: ['begin', 'pause', 'cancel'],
  running: ['expire', 'pause', 'finish', 'fail', 'cancel'],
  paused: ['arm', 'begin', 'cancel'],
  completed: ['reset'],
  failed: ['reset'],
  cancelled: ['reset'],
};

export function reduceMobileSession(state, event) {
  const phase = state?.phase ?? 'idle';
  if (!MOBILE_SESSION_PHASES.includes(phase)) throw new Error('invalid session state: ' + phase);
  if (!ALLOWED[phase].includes(event)) throw new Error('invalid transition: ' + phase + ' -> ' + event);
  switch (event) {
    case 'arm':
      return { state: { phase: 'scheduled', pausedReason: null }, effects: ['schedule-background-task'] };
    case 'begin':
      return { state: { phase: 'running', pausedReason: null }, effects: ['start-or-resume-work'] };
    case 'pause':
      return { state: { phase: 'paused', pausedReason: 'user-paused' }, effects: ['stop-work', 'save-checkpoint'] };
    case 'expire':
      return { state: { phase: 'paused', pausedReason: 'os-expired' }, effects: ['stop-work', 'save-checkpoint'] };
    case 'finish':
      return { state: { phase: 'completed', pausedReason: null }, effects: ['save-result', 'record-verified-stats'] };
    case 'fail':
      return { state: { phase: 'failed', pausedReason: null }, effects: ['record-failure'] };
    case 'cancel':
      return { state: { phase: 'cancelled', pausedReason: null }, effects: ['stop-work', 'cancel-background-request', 'clear-pending-task'] };
    case 'reset':
      return { state: { phase: 'idle', pausedReason: null }, effects: [] };
    default:
      throw new Error('unhandled session event: ' + event);
  }
}
