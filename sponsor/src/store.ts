import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

/**
 * Sponsor state: what was spent, by whom, which invitations exist and which transaction
 * belongs to which proposal. One SQLite file (WAL mode), written row by row inside
 * transactions, so a crash never leaves half a change and the file does not have to be
 * rewritten on every request.
 *
 * Amounts in flight (reserved, not yet charged) live in memory only: after a restart
 * nothing is in flight.
 *
 * Good for one process. Several instances would need a shared database; see
 * sponsor/README.md ("Hosting").
 */

export interface InvitationRecord {
  assembly: string;
  inviter: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  /** Addresses that used this invitation. */
  usedBy: string[];
}

export interface JoinRequest {
  assembly: string;
  address: string;
  /** Name the person typed. Self-declared, not verified. */
  alias: string;
  invitedBy: string;
  at: string;
}

export interface LogEntry {
  at: string;
  assembly: string;
  member: string | null;
  action: string;
  hash: string | null;
  feeStroops: string;
  outcome: 'paid' | 'failed_on_chain';
}

/** The steps of a proposal that leave a transaction worth linking to. */
export type ProposalStep = 'created' | 'queued' | 'executed';

export interface ProposalTransaction {
  proposal: string;
  step: ProposalStep;
  hash: string;
  ledger: number;
}

/** Shape of the JSON file this store replaced; read once by `importLegacy`. */
interface LegacyState {
  version: 1;
  assemblies?: Record<string, Record<string, { spentStroops: string; txCount: number }>>;
  members?: Record<string, Record<string, number>>;
  onboarding?: Record<string, number>;
  invitations?: Record<string, InvitationRecord>;
  usedProofs?: Record<string, string>;
  joinRequests?: JoinRequest[];
  log?: LogEntry[];
}

/** Each entry upgrades the schema by one version; `PRAGMA user_version` records how far a file got. */
const MIGRATIONS = [
  `
  CREATE TABLE spend (
    assembly TEXT NOT NULL,
    month TEXT NOT NULL,
    spent_stroops INTEGER NOT NULL DEFAULT 0,
    tx_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (assembly, month)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE member_ops (
    assembly TEXT NOT NULL,
    member TEXT NOT NULL,
    day TEXT NOT NULL,
    ops INTEGER NOT NULL,
    PRIMARY KEY (assembly, member, day)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX member_ops_by_day ON member_ops (day);

  CREATE TABLE onboarding (
    day TEXT PRIMARY KEY,
    ops INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE invitations (
    token_hash TEXT PRIMARY KEY,
    assembly TEXT NOT NULL,
    inviter TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    max_uses INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX invitations_by_inviter ON invitations (assembly, inviter, created_at);

  CREATE TABLE invitation_uses (
    token_hash TEXT NOT NULL REFERENCES invitations (token_hash) ON DELETE CASCADE,
    address TEXT NOT NULL,
    PRIMARY KEY (token_hash, address)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE used_proofs (
    proof_id TEXT PRIMARY KEY,
    used_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE join_requests (
    id INTEGER PRIMARY KEY,
    assembly TEXT NOT NULL,
    address TEXT NOT NULL,
    alias TEXT NOT NULL,
    invited_by TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE (assembly, address)
  ) STRICT;

  CREATE TABLE log (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    assembly TEXT NOT NULL,
    member TEXT,
    action TEXT NOT NULL,
    hash TEXT,
    fee_stroops INTEGER NOT NULL,
    outcome TEXT NOT NULL
  ) STRICT;
  CREATE INDEX log_by_assembly ON log (assembly, id);

  CREATE TABLE proposal_transactions (
    assembly TEXT NOT NULL,
    proposal TEXT NOT NULL,
    step TEXT NOT NULL,
    hash TEXT NOT NULL,
    ledger INTEGER NOT NULL,
    PRIMARY KEY (assembly, proposal, step)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE cursors (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  `,
];

/** Counters are only ever read for "today"; a short tail is kept for someone reading the file. */
const COUNTER_DAYS_KEPT = 7;
/** An expired invitation still answers "expired" instead of "does not exist" for this long. */
const EXPIRED_INVITATION_DAYS_KEPT = 30;

export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const daysBefore = (d: Date, days: number) => new Date(d.getTime() - days * 86_400_000);

type Row = Record<string, unknown>;

export class Store {
  private readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  /** `${assembly}|${month}` -> stroops reserved by transactions in flight. */
  private readonly reserved = new Map<string, bigint>();
  private depth = 0;

  /** `path` null keeps everything in memory (tests). */
  constructor(path: string | null) {
    if (path) mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path ?? ':memory:');
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private migrate() {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version > MIGRATIONS.length) {
      throw new Error('The sponsor database was written by a newer version of this service.');
    }
    for (let v = version; v < MIGRATIONS.length; v++) {
      this.transaction(() => {
        this.db.exec(MIGRATIONS[v]!);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  close() {
    this.statements.clear();
    this.db.close();
  }

  /** Prepared once per SQL text. Integers come back as bigint, so stroops never lose precision. */
  private sql(text: string): StatementSync {
    let statement = this.statements.get(text);
    if (!statement) {
      statement = this.db.prepare(text);
      statement.setReadBigInts(true);
      this.statements.set(text, statement);
    }
    return statement;
  }

  private run(text: string, ...params: SQLInputValue[]): number {
    return Number(this.sql(text).run(...params).changes);
  }

  private one(text: string, ...params: SQLInputValue[]): Row | undefined {
    return this.sql(text).get(...params) as Row | undefined;
  }

  private all(text: string, ...params: SQLInputValue[]): Row[] {
    return this.sql(text).all(...params) as Row[];
  }

  /**
   * Run `work` as one change: all of it is kept or none of it. The calls are synchronous,
   * so no other request can run in between. Nested calls join the outer transaction.
   */
  transaction<T>(work: () => T): T {
    if (this.depth > 0) return work();
    this.db.exec('BEGIN IMMEDIATE');
    this.depth += 1;
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    } finally {
      this.depth -= 1;
    }
  }

  // ---- assembly monthly budget -------------------------------------------------

  /** Spent plus reserved (in flight) for the current month. */
  committed(assembly: string, now: Date): bigint {
    return this.spent(assembly, now) + (this.reserved.get(`${assembly}|${monthKey(now)}`) ?? 0n);
  }

  spent(assembly: string, now: Date): bigint {
    const row = this.one('SELECT spent_stroops FROM spend WHERE assembly = ? AND month = ?', assembly, monthKey(now));
    return (row?.spent_stroops as bigint | undefined) ?? 0n;
  }

  reserve(assembly: string, stroops: bigint, now: Date) {
    const key = `${assembly}|${monthKey(now)}`;
    this.reserved.set(key, (this.reserved.get(key) ?? 0n) + stroops);
  }

  /** Turn a reservation into actual spend (or release it when nothing was charged). */
  settle(assembly: string, reserved: bigint, charged: bigint, now: Date) {
    const key = `${assembly}|${monthKey(now)}`;
    const left = (this.reserved.get(key) ?? 0n) - reserved;
    if (left > 0n) this.reserved.set(key, left);
    else this.reserved.delete(key);
    if (charged > 0n) {
      this.run(
        `INSERT INTO spend (assembly, month, spent_stroops, tx_count) VALUES (?, ?, ?, 1)
         ON CONFLICT (assembly, month) DO UPDATE SET
           spent_stroops = spent_stroops + excluded.spent_stroops, tx_count = tx_count + 1`,
        assembly,
        monthKey(now),
        charged,
      );
    }
  }

  // ---- member daily cap --------------------------------------------------------

  memberOpsToday(assembly: string, member: string, now: Date): number {
    const row = this.one('SELECT ops FROM member_ops WHERE assembly = ? AND member = ? AND day = ?', assembly, member, dayKey(now));
    return Number(row?.ops ?? 0);
  }

  countMemberOp(assembly: string, member: string, now: Date) {
    this.run(
      `INSERT INTO member_ops (assembly, member, day, ops) VALUES (?, ?, ?, 1)
       ON CONFLICT (assembly, member, day) DO UPDATE SET ops = ops + 1`,
      assembly,
      member,
      dayKey(now),
    );
  }

  uncountMemberOp(assembly: string, member: string, now: Date) {
    this.run('UPDATE member_ops SET ops = max(ops - 1, 0) WHERE assembly = ? AND member = ? AND day = ?', assembly, member, dayKey(now));
  }

  // ---- onboarding --------------------------------------------------------------

  onboardingToday(now: Date): number {
    return Number(this.one('SELECT ops FROM onboarding WHERE day = ?', dayKey(now))?.ops ?? 0);
  }

  countOnboarding(now: Date, delta = 1) {
    this.run(
      `INSERT INTO onboarding (day, ops) VALUES (?, max(?, 0))
       ON CONFLICT (day) DO UPDATE SET ops = max(ops + ?, 0)`,
      dayKey(now),
      delta,
      delta,
    );
  }

  // ---- invitations -------------------------------------------------------------

  putInvitation(tokenHash: string, record: InvitationRecord) {
    this.transaction(() => {
      this.run(
        `INSERT OR REPLACE INTO invitations (token_hash, assembly, inviter, created_at, expires_at, max_uses)
         VALUES (?, ?, ?, ?, ?, ?)`,
        tokenHash,
        record.assembly,
        record.inviter,
        record.createdAt,
        record.expiresAt,
        record.maxUses,
      );
      for (const address of record.usedBy) this.markInvitationUsed(tokenHash, address);
    });
  }

  getInvitation(tokenHash: string): InvitationRecord | undefined {
    const row = this.one('SELECT * FROM invitations WHERE token_hash = ?', tokenHash);
    if (!row) return undefined;
    const uses = this.all('SELECT address FROM invitation_uses WHERE token_hash = ?', tokenHash);
    return {
      assembly: row.assembly as string,
      inviter: row.inviter as string,
      createdAt: row.created_at as string,
      expiresAt: row.expires_at as string,
      maxUses: Number(row.max_uses),
      usedBy: uses.map((u) => u.address as string),
    };
  }

  invitationsCreatedToday(assembly: string, inviter: string, now: Date): number {
    const row = this.one(
      'SELECT count(*) AS n FROM invitations WHERE assembly = ? AND inviter = ? AND created_at >= ? AND created_at < ?',
      assembly,
      inviter,
      dayKey(now),
      dayKey(daysBefore(now, -1)),
    );
    return Number(row?.n ?? 0);
  }

  /**
   * Mark a signed invitation proof as used. False when it was used before, so two requests
   * carrying the same proof cannot both pass. The row is dropped once the proof has expired.
   */
  claimProof(proofId: string, expiresAt: string, now: Date): boolean {
    return (
      this.run('INSERT OR IGNORE INTO used_proofs (proof_id, used_at, expires_at) VALUES (?, ?, ?)', proofId, now.toISOString(), expiresAt) === 1
    );
  }

  proofUsed(proofId: string): boolean {
    return this.one('SELECT 1 AS used FROM used_proofs WHERE proof_id = ?', proofId) !== undefined;
  }

  /** True when this call is what marked it; false when the address already counted or the invitation is gone. */
  markInvitationUsed(tokenHash: string, address: string): boolean {
    return (
      this.run(
        `INSERT OR IGNORE INTO invitation_uses (token_hash, address)
         SELECT token_hash, ? FROM invitations WHERE token_hash = ?`,
        address,
        tokenHash,
      ) === 1
    );
  }

  unmarkInvitationUsed(tokenHash: string, address: string) {
    this.run('DELETE FROM invitation_uses WHERE token_hash = ? AND address = ?', tokenHash, address);
  }

  // ---- join requests -----------------------------------------------------------

  /** One request per person and assembly; asking again replaces the earlier one. */
  addJoinRequest(req: JoinRequest) {
    this.run(
      'INSERT OR REPLACE INTO join_requests (assembly, address, alias, invited_by, at) VALUES (?, ?, ?, ?, ?)',
      req.assembly,
      req.address,
      req.alias,
      req.invitedBy,
      req.at,
    );
  }

  joinRequests(assembly: string): JoinRequest[] {
    return this.all('SELECT * FROM join_requests WHERE assembly = ? ORDER BY id', assembly).map((r) => ({
      assembly: r.assembly as string,
      address: r.address as string,
      alias: r.alias as string,
      invitedBy: r.invited_by as string,
      at: r.at as string,
    }));
  }

  // ---- audit log ---------------------------------------------------------------

  appendLog(entry: LogEntry) {
    this.run(
      'INSERT INTO log (at, assembly, member, action, hash, fee_stroops, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)',
      entry.at,
      entry.assembly,
      entry.member,
      entry.action,
      entry.hash,
      BigInt(entry.feeStroops),
      entry.outcome,
    );
  }

  /** Newest first. */
  log(assembly?: string, limit = 50): LogEntry[] {
    const rows = assembly
      ? this.all('SELECT * FROM log WHERE assembly = ? ORDER BY id DESC LIMIT ?', assembly, limit)
      : this.all('SELECT * FROM log ORDER BY id DESC LIMIT ?', limit);
    return rows.map((r) => ({
      at: r.at as string,
      assembly: r.assembly as string,
      member: r.member as string | null,
      action: r.action as string,
      hash: r.hash as string | null,
      feeStroops: (r.fee_stroops as bigint).toString(),
      outcome: r.outcome as LogEntry['outcome'],
    }));
  }

  /** Public view of one assembly for the current month. */
  spendView(assembly: string, now: Date) {
    const month = this.one('SELECT spent_stroops, tx_count FROM spend WHERE assembly = ? AND month = ?', assembly, monthKey(now));
    const membersToday: Record<string, number> = {};
    for (const r of this.all('SELECT member, ops FROM member_ops WHERE assembly = ? AND day = ? AND ops > 0', assembly, dayKey(now))) {
      membersToday[r.member as string] = Number(r.ops);
    }
    return {
      month: monthKey(now),
      spentStroops: ((month?.spent_stroops as bigint | undefined) ?? 0n).toString(),
      sponsoredTransactions: Number(month?.tx_count ?? 0),
      membersToday,
    };
  }

  assembliesWithSpend(): string[] {
    return this.all('SELECT DISTINCT assembly FROM spend ORDER BY assembly').map((r) => r.assembly as string);
  }

  // ---- proposal transactions ---------------------------------------------------

  /**
   * Remember which transaction created, queued or executed a proposal. The network node
   * forgets its events after about a week; this keeps the links alive. The first hash
   * recorded for a step stays.
   */
  recordProposalTransaction(assembly: string, tx: ProposalTransaction) {
    this.run(
      'INSERT OR IGNORE INTO proposal_transactions (assembly, proposal, step, hash, ledger) VALUES (?, ?, ?, ?, ?)',
      assembly,
      tx.proposal,
      tx.step,
      tx.hash,
      tx.ledger,
    );
  }

  proposalTransactions(assembly: string): ProposalTransaction[] {
    return this.all('SELECT proposal, step, hash, ledger FROM proposal_transactions WHERE assembly = ? ORDER BY ledger, step', assembly).map(
      (r) => ({
        proposal: r.proposal as string,
        step: r.step as ProposalStep,
        hash: r.hash as string,
        ledger: Number(r.ledger),
      }),
    );
  }

  cursor(name: string): string | undefined {
    return this.one('SELECT value FROM cursors WHERE name = ?', name)?.value as string | undefined;
  }

  setCursor(name: string, value: string) {
    this.run('INSERT OR REPLACE INTO cursors (name, value) VALUES (?, ?)', name, value);
  }

  // ---- housekeeping ------------------------------------------------------------

  /** Drop what can no longer change an answer: old daily counters, expired proofs, long-expired invitations. */
  prune(now: Date) {
    this.transaction(() => {
      const oldestDay = dayKey(daysBefore(now, COUNTER_DAYS_KEPT));
      this.run('DELETE FROM member_ops WHERE day < ?', oldestDay);
      this.run('DELETE FROM onboarding WHERE day < ?', oldestDay);
      this.run('DELETE FROM used_proofs WHERE expires_at < ?', now.toISOString());
      this.run('DELETE FROM invitations WHERE expires_at < ?', daysBefore(now, EXPIRED_INVITATION_DAYS_KEPT).toISOString());
    });
  }

  /** True when nothing was ever written: the moment to bring in a state file from before. */
  isEmpty(): boolean {
    return ['spend', 'member_ops', 'onboarding', 'invitations', 'used_proofs', 'join_requests', 'log'].every(
      (table) => this.one(`SELECT 1 AS found FROM ${table} LIMIT 1`) === undefined,
    );
  }

  /**
   * Bring in the JSON state file earlier versions of this service kept. Returns false when
   * there is no such file. The caller decides what happens to the file afterwards.
   */
  importLegacy(file: string, now: Date): boolean {
    if (!existsSync(file)) return false;
    const state = JSON.parse(readFileSync(file, 'utf8')) as LegacyState;
    if (state.version !== 1) throw new Error(`${file} is not a state file this service knows how to read.`);
    this.transaction(() => {
      for (const [assembly, months] of Object.entries(state.assemblies ?? {})) {
        for (const [month, m] of Object.entries(months)) {
          if (BigInt(m.spentStroops) === 0n && m.txCount === 0) continue;
          this.run(
            'INSERT OR REPLACE INTO spend (assembly, month, spent_stroops, tx_count) VALUES (?, ?, ?, ?)',
            assembly,
            month,
            BigInt(m.spentStroops),
            m.txCount,
          );
        }
      }
      for (const [key, days] of Object.entries(state.members ?? {})) {
        const [assembly, member] = key.split('|');
        if (!assembly || !member) continue;
        for (const [day, ops] of Object.entries(days)) {
          if (ops > 0) this.run('INSERT OR REPLACE INTO member_ops (assembly, member, day, ops) VALUES (?, ?, ?, ?)', assembly, member, day, ops);
        }
      }
      for (const [day, ops] of Object.entries(state.onboarding ?? {})) {
        if (ops > 0) this.run('INSERT OR REPLACE INTO onboarding (day, ops) VALUES (?, ?)', day, ops);
      }
      for (const [tokenHash, record] of Object.entries(state.invitations ?? {})) this.putInvitation(tokenHash, record);
      // The old file did not keep when a proof expires; an invitation lasts at most 30 days.
      const proofsExpire = daysBefore(now, -31).toISOString();
      for (const [proofId, usedAt] of Object.entries(state.usedProofs ?? {})) {
        this.run('INSERT OR IGNORE INTO used_proofs (proof_id, used_at, expires_at) VALUES (?, ?, ?)', proofId, usedAt, proofsExpire);
      }
      for (const request of state.joinRequests ?? []) this.addJoinRequest(request);
      for (const entry of state.log ?? []) this.appendLog(entry);
    });
    return true;
  }
}
