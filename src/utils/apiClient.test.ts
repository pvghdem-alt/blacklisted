import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyNonJsonResponse, validateBinaryMagicBytes } from './apiClient.ts';

test('classifyNonJsonResponse detects server warmup HTML', () => {
  const res = classifyNonJsonResponse('<!doctype html><title>Starting Server...</title>', 503);
  assert.equal(res.code, 'SERVER_WARMING');
  assert.equal(res.retryable, true);
});

test('classifyNonJsonResponse detects auth cookie check redirect HTML', () => {
  const res = classifyNonJsonResponse('<!doctype html><title>Cookie check</title>', 200);
  assert.equal(res.code, 'AUTH_EXPIRED');
  assert.equal(res.retryable, false);
});

test('classifyNonJsonResponse handles generic HTML fallback cleanly', () => {
  const res = classifyNonJsonResponse('<!doctype html><html><body>Not Found</body></html>', 404);
  assert.equal(res.code, 'API_ERROR');
  assert.equal(res.retryable, false);
});

test('validateBinaryMagicBytes verifies PDF and ZIP headers and rejects HTML', () => {
  const validPdf = new TextEncoder().encode('%PDF-1.4\n...');
  const validZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]);
  const htmlBytes = new TextEncoder().encode('<!doctype html><html>302</html>');

  assert.equal(validateBinaryMagicBytes(validPdf, 'pdf'), true);
  assert.equal(validateBinaryMagicBytes(htmlBytes, 'pdf'), false);
  assert.equal(validateBinaryMagicBytes(validZip, 'zip'), true);
  assert.equal(validateBinaryMagicBytes(htmlBytes, 'zip'), false);
});

