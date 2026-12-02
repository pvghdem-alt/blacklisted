export const AUTO_REFRESH_INTERVAL_MINUTES = 14;
export const AUTO_REFRESH_INTERVAL_MS = AUTO_REFRESH_INTERVAL_MINUTES * 60 * 1000;

export interface AutoRefreshGuardState {
  isBatchRunning: boolean;
  hasOpenModal: boolean;
}

export function shouldDeferAutoRefresh(state: AutoRefreshGuardState): boolean {
  return state.isBatchRunning || state.hasOpenModal;
}

export function isRefreshDue(
  startedAtMs: number,
  nowMs: number,
  intervalMs: number = AUTO_REFRESH_INTERVAL_MS
): boolean {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs) || intervalMs <= 0) {
    return false;
  }
  return nowMs - startedAtMs >= intervalMs;
}
