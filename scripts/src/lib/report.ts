/** The list of checks a run produces, and how it is printed and saved. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { ROOT } from './env';

export type Evidence =
  /** A transaction that succeeded on chain. */
  | 'transaction'
  /** A transaction that was sent and failed on chain: the rejection is recorded. */
  | 'failed transaction'
  /** The network was asked what would happen; nothing was sent. */
  | 'simulation'
  /** A read of contract state. */
  | 'read';

export interface Check {
  /** Position in the final table. */
  n: number;
  /** Sort key: the order of the specification, not the order things happened in. */
  order: number;
  group: 'flow' | 'rejection' | 'extra';
  check: string;
  expected: string;
  observed: string;
  pass: boolean;
  evidence: Evidence;
  /** Transaction hash, when the evidence is a transaction. */
  tx?: string;
  /** Explorer link to the transaction or, for simulations and reads, to the contract. */
  link: string;
}

export class Report {
  readonly checks: Check[] = [];

  add(check: Omit<Check, 'n'>): void {
    this.checks.push({ n: 0, ...check });
    console.log(`       ${check.pass ? 'PASS' : 'FAIL'}  ${check.check}: ${check.observed}`);
  }

  /** The checks in table order, numbered. */
  sorted(): Check[] {
    return [...this.checks]
      .sort((a, b) => a.order - b.order)
      .map((check, index) => ({ ...check, n: index + 1 }));
  }

  get failed(): Check[] {
    return this.checks.filter((check) => !check.pass);
  }
}

const GROUP_TITLES: Record<Check['group'], string> = {
  flow: 'Flow',
  rejection: 'Rejections',
  extra: 'More rejections',
};

function pad(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - text.length));
}

/** The table of the run as plain text: check, expected, observed, result, link. */
export function renderTable(checks: Check[]): string {
  const header = ['#', 'Check', 'Expected', 'Observed', 'Result', 'Evidence', 'Explorer link'];
  const rows = checks.map((check) => [
    String(check.n),
    check.check,
    check.expected,
    check.observed,
    check.pass ? 'PASS' : 'FAIL',
    check.evidence,
    check.link,
  ]);
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, column) => (column === cells.length - 1 ? cell : pad(cell, widths[column] ?? 0)))
      .join('  ');
  const rule = widths.map((width) => '-'.repeat(width)).join('  ');

  const out: string[] = [line(header), rule];
  let group: Check['group'] | undefined;
  for (const [index, check] of checks.entries()) {
    if (check.group !== group) {
      group = check.group;
      out.push(`-- ${GROUP_TITLES[group]}`);
    }
    out.push(line(rows[index] ?? []));
  }
  return out.join('\n');
}

/** The same table in Markdown, for pasting into a document. */
export function renderMarkdown(checks: Check[]): string {
  const escape = (text: string) => text.replaceAll('|', '\\|');
  const rows = checks.map(
    (check) =>
      `| ${check.n} | ${escape(check.check)} | ${escape(check.expected)} | ${escape(check.observed)} | ${
        check.pass ? 'PASS' : 'FAIL'
      } | ${check.evidence} | [link](${check.link}) |`,
  );
  return [
    '| # | Check | Expected | Observed | Result | Evidence | Explorer |',
    '|---|---|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}

/** Writes `demo-output/latest.json` and `demo-output/latest.md`. */
export function saveRun(run: Record<string, unknown>, checks: Check[]): string {
  const directory = resolve(ROOT, 'demo-output');
  mkdirSync(directory, { recursive: true });
  const json = JSON.stringify(
    run,
    (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
    2,
  );
  writeFileSync(resolve(directory, 'latest.json'), `${json}\n`);
  writeFileSync(resolve(directory, 'latest.md'), `${renderMarkdown(checks)}\n`);
  return 'demo-output/latest.json';
}
