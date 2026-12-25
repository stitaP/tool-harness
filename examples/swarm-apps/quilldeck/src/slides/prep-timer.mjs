/**
 * Prep timer helpers for the presenter view (US0415).
 *
 * Adapted from `module:dineflow/src/apps/kitchen/bump-alert.ts` (US04211),
 * which models a kitchen prep timer as "started at" + elapsed/remaining
 * derived from the current time. The presenter view reuses that shape:
 * a timer is started once and its elapsed/remaining values are derived
 * from an injected clock so the UI stays testable.
 */

/** Seconds remaining at which the timer turns into the warning state. */
export const TIMER_WARNING_SECONDS = 300;

/** Seconds remaining at which the timer turns into the critical state. */
export const TIMER_CRITICAL_SECONDS = 60;

/**
 * Format a number of seconds as MM:SS (hours are folded into minutes).
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/**
 * Start a timer.
 * @param {number} [nowMs] - current time in milliseconds
 * @returns {{startedAtMs: number}}
 */
export function startPrepTimer(nowMs = Date.now()) {
  return { startedAtMs: nowMs };
}

/**
 * Derive the current timer values.
 *
 * @param {{startedAtMs: number}|null} timer - timer started with startPrepTimer()
 * @param {number} [nowMs] - current time in milliseconds
 * @param {number|null} [targetSeconds] - optional count-down target
 * @returns {{elapsedSeconds: number, remainingSeconds: number|null,
 *   elapsedDisplay: string, remainingDisplay: string|null, status: string}}
 */
export function prepTimerFor(timer, nowMs = Date.now(), targetSeconds = null) {
  const elapsedSeconds = timer
    ? Math.max(0, Math.floor((nowMs - timer.startedAtMs) / 1000))
    : 0;
  const hasTarget = Number.isFinite(targetSeconds) && targetSeconds !== null;
  const remainingSeconds = hasTarget
    ? Math.max(0, Math.floor(targetSeconds) - elapsedSeconds)
    : null;
  let status = 'normal';
  if (remainingSeconds !== null) {
    if (remainingSeconds <= TIMER_CRITICAL_SECONDS) status = 'critical';
    else if (remainingSeconds <= TIMER_WARNING_SECONDS) status = 'warning';
  }
  return {
    elapsedSeconds,
    remainingSeconds,
    elapsedDisplay: formatDuration(elapsedSeconds),
    remainingDisplay: remainingSeconds === null ? null : formatDuration(remainingSeconds),
    status,
  };
}
