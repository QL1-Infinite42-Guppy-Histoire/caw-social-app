/**
 * Auto-lock state machine (v0.5.0-fix, audit M4; foreground
 * check audit H1) — the PURE half. AppContext wires it to
 * React Native's AppState: when the app goes to the
 * background the clock starts; if it is STILL backgrounded
 * AUTO_LOCK_MS later, the app locks (the in-memory secret is
 * cleared exactly as the manual lock does). Returning within
 * the grace period cancels the clock and the session
 * continues untouched.
 *
 * The background timer alone is NOT enough: mobile OSes
 * suspend JS timers while the app is backgrounded, so the
 * timer may never fire before the user returns — and the old
 * foreground handler then cleared the clock unconditionally,
 * so a phone left backgrounded for an hour came back still
 * unlocked. The foreground transition therefore re-checks
 * the elapsed time itself (autoLockForeground) and locks on
 * the spot when the grace has run out.
 *
 * Only a real 'background' transition starts the clock —
 * transient 'inactive' states (system prompts, the
 * biometric sheet itself) must never count, or the app
 * would lock itself mid-authentication.
 */
export const AUTO_LOCK_MS = 60_000;

export interface AutoLockState {
  /** When the current background period began (ms epoch),
   *  or null while foregrounded. */
  backgroundSince: number | null;
}

export const autoLockInitial: AutoLockState = { backgroundSince: null };

export function autoLockOnBackground(
  _state: AutoLockState,
  now: number,
): AutoLockState {
  return { backgroundSince: now };
}

/** True when the background period has run past the grace
 *  window and the app must lock NOW. */
export function autoLockDue(state: AutoLockState, now: number): boolean {
  return (
    state.backgroundSince !== null &&
    now - state.backgroundSince >= AUTO_LOCK_MS
  );
}

/**
 * Foreground transition (audit H1): decide from the ELAPSED
 * background time, not from whether the (possibly suspended)
 * background timer got to run. `lock` is true when the grace
 * ran out while away; the returned state is foregrounded
 * either way, so a later background period starts fresh.
 */
export function autoLockForeground(
  state: AutoLockState,
  now: number,
): { state: AutoLockState; lock: boolean } {
  return {
    state: { backgroundSince: null },
    lock: autoLockDue(state, now),
  };
}
