export type BackendTestSummary = {
  tests: number;
  pass: number;
  fail: number;
  skipped: number;
  cancelled: number;
  todo: number;
};

const summaryLabels = ['tests', 'pass', 'fail', 'skipped', 'cancelled', 'todo'] as const;

export function parseBackendTestSummary(output: string): BackendTestSummary {
  const cleanOutput = output.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
  const found = new Map<string, number>();
  const pattern = /^\s*(?:(?:ℹ|#)\s*)?(tests|pass|fail|skipped|cancelled|todo)\s+(\d+)\s*$/u;

  for (const line of cleanOutput.split(/\r?\n/)) {
    const match = pattern.exec(line);
    if (match) found.set(match[1]!, Number(match[2]));
  }

  const missing = summaryLabels.filter(label => !found.has(label));
  if (missing.length) throw new Error(`Node test summary not recognized (missing: ${missing.join(', ')}).`);

  const summary = Object.fromEntries(summaryLabels.map(label => [label, found.get(label)!])) as BackendTestSummary;
  if (summary.tests < 1) throw new Error('Node test summary reports no tests.');
  const accounted = summary.pass + summary.fail + summary.skipped + summary.cancelled + summary.todo;
  if (accounted !== summary.tests) throw new Error('Node test summary counts are inconsistent.');
  return summary;
}

export function backendTestExitCode(childExitCode: number | null, summary: BackendTestSummary | null): number {
  if (childExitCode !== 0) return childExitCode ?? 1;
  if (!summary || summary.fail > 0 || summary.cancelled > 0) return 1;
  return 0;
}

export function formatBackendTestSummary(label: string, summary: BackendTestSummary): string {
  return `${label}: tests ${summary.tests}; pass ${summary.pass}; fail ${summary.fail}; skipped ${summary.skipped}; cancelled ${summary.cancelled}; todo ${summary.todo}.`;
}
