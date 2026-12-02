import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_REFRESH_INTERVAL_MINUTES,
  AUTO_REFRESH_INTERVAL_MS,
  isRefreshDue,
  shouldDeferAutoRefresh,
} from './autoRefresh.ts';

test('auto refresh interval is configured to exactly 14 minutes', () => {
  assert.equal(AUTO_REFRESH_INTERVAL_MINUTES, 14);
  assert.equal(AUTO_REFRESH_INTERVAL_MS, 14 * 60 * 1000);
});

test('shouldDeferAutoRefresh defers only when batch is running or a modal is open', () => {
  assert.equal(shouldDeferAutoRefresh({ isBatchRunning: false, hasOpenModal: false }), false);
  assert.equal(shouldDeferAutoRefresh({ isBatchRunning: true, hasOpenModal: false }), true);
  assert.equal(shouldDeferAutoRefresh({ isBatchRunning: false, hasOpenModal: true }), true);
  assert.equal(shouldDeferAutoRefresh({ isBatchRunning: true, hasOpenModal: true }), true);
});

test('isRefreshDue evaluates elapsed 14-minute window accurately', () => {
  const start = 1_700_000_000_000;
  assert.equal(isRefreshDue(start, start + AUTO_REFRESH_INTERVAL_MS - 1), false);
  assert.equal(isRefreshDue(start, start + AUTO_REFRESH_INTERVAL_MS), true);
  assert.equal(isRefreshDue(start, start + AUTO_REFRESH_INTERVAL_MS + 5000), true);
  assert.equal(isRefreshDue(start, start, 0), false);
});
