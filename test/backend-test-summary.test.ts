import assert from 'node:assert/strict';
import test from 'node:test';
import { backendTestExitCode, formatBackendTestSummary, parseBackendTestSummary } from '../scripts/backend-test-summary.js';

test('parses the Unicode summary emitted by the installed Node test runner', () => {
  const summary = parseBackendTestSummary([
    'ℹ tests 7', 'ℹ suites 0', 'ℹ pass 5', 'ℹ fail 1', 'ℹ cancelled 0', 'ℹ skipped 1', 'ℹ todo 0',
  ].join('\n'));
  assert.deepEqual(summary, { tests: 7, pass: 5, fail: 1, skipped: 1, cancelled: 0, todo: 0 });
  assert.match(formatBackendTestSummary('Backend suite', summary), /tests 7; pass 5; fail 1; skipped 1; cancelled 0; todo 0/);
  assert.match(formatBackendTestSummary('Admin bootstrap', summary), /^Admin bootstrap:/);
});

test('parses TAP hash summaries, including TODO cases', () => {
  const summary = parseBackendTestSummary([
    '# tests 4', '# pass 2', '# fail 0', '# cancelled 0', '# skipped 1', '# todo 1',
  ].join('\r\n'));
  assert.deepEqual(summary, { tests: 4, pass: 2, fail: 0, skipped: 1, cancelled: 0, todo: 1 });
});

test('uses the final summary block when child output contains an earlier summary', () => {
  const summary = parseBackendTestSummary([
    'ℹ tests 1', 'ℹ pass 1', 'ℹ fail 0', 'ℹ cancelled 0', 'ℹ skipped 0', 'ℹ todo 0',
    'parent output',
    'ℹ tests 2', 'ℹ pass 1', 'ℹ fail 1', 'ℹ cancelled 0', 'ℹ skipped 0', 'ℹ todo 0',
  ].join('\n'));
  assert.equal(summary.tests, 2);
  assert.equal(summary.fail, 1);
});

test('rejects an unrecognized or incomplete summary instead of returning zero tests', () => {
  assert.throws(() => parseBackendTestSummary('some output without TAP counters'), /not recognized/);
  assert.throws(() => parseBackendTestSummary('ℹ tests 2\nℹ pass 2'), /not recognized/);
  assert.throws(() => parseBackendTestSummary('ℹ tests 0\nℹ pass 0\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0'), /no tests/);
});

test('rejects inconsistent counters and preserves real child failure exit codes', () => {
  assert.throws(() => parseBackendTestSummary('ℹ tests 3\nℹ pass 2\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0'), /inconsistent/);
  const failed = { tests: 2, pass: 1, fail: 1, skipped: 0, cancelled: 0, todo: 0 };
  const passed = { tests: 2, pass: 2, fail: 0, skipped: 0, cancelled: 0, todo: 0 };
  assert.equal(backendTestExitCode(0, failed), 1);
  assert.equal(backendTestExitCode(1, passed), 1);
  assert.equal(backendTestExitCode(null, passed), 1);
  assert.equal(backendTestExitCode(0, passed), 0);
  assert.equal(backendTestExitCode(0, null), 1);
});
