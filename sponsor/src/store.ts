import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Sponsor state: what was spent, by whom, and which invitations exist.
 * One JSON file, rewritten atomically (write to a temp file, then rename), so a
 * restart or a crash mid-write never loses the ledger. Good for one process;
 * see sponsor/README.md ("Hosting") for what to change when running more than one instance.
 */

export interface MonthSpend {
  spentStroops: string;
  reservedStroops: string;
  txCount: number;
}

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

interface State {
  version: 1;
  /** assembly -> month (YYYY-MM) -> spend */
  assemblies: Record<string, Record<string, MonthSpend>>;
  /** `${assembly}|${member}` -> day (YYYY-MM-DD) -> sponsored operations */
  members: Record<string, Record<string, number>>;
  /** day -> onboarding operations (new accounts without invitation, new assemblies) */
  onboarding: Record<string, number>;
  /** sha256(token) hex -> invitation */
  invitations: Record<string, InvitationRecord>;
  /** id of each signed invitation proof already used -> when; makes proofs single-use */
  usedProofs: Record<string, string>;
  joinRequests: JoinRequest[];
  log: LogEntry[];
}

const EMPTY: State = {
  version: 1,
  assemblies: {},
  members: {},
  onboarding: {},
  invitations: {},
  usedProofs: {},
  joinRequests: [],
  log: [],
};

const LOG_LIMIT = 2000;

export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export class Store {
  private state: State;

  /** `path` null keeps everything in memory (tests). */
  constructor(private readonly path: string | null) {
    this.state = structuredClone(EMPTY);
    if (path) {
      try {
        const parsed = JSON.parse(readFileSync(path, 'utf8')) as State;
        if (parsed.version === 1) this.state = { ...structuredClone(EMPTY), ...parsed };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
  }

  private persist() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 1));
    renameSync(tmp, this.path);
  }

  // ---- assembly monthly budget -------------------------------------------------

  private month(assembly: string, now: Date): MonthSpend {
    const months = (this.state.assemblies[assembly] ??= {});
    return (months[monthKey(now)] ??= { spentStroops: '0', reservedStroops: '0', txCount: 0 });
  }

  /** Spent plus reserved (in flight) for the current month. */
  committed(assembly: string, now: Date): bigint {
    const m = this.month(assembly, now);
    return BigInt(m.spentStroops) + BigInt(m.reservedStroops);
  }

  spent(assembly: string, now: Date): bigint {
    return BigInt(this.month(assembly, now).spentStroops);
  }

  reserve(assembly: string, stroops: bigint, now: Date) {
    const m = this.month(assembly, now);
    m.reservedStroops = (BigInt(m.reservedStroops) + stroops).toString();
    this.persist();
  }

  /** Turn a reservation into actual spend (or release it when nothing was charged). */
  settle(assembly: string, reserved: bigint, charged: bigint, now: Date) {
    const m = this.month(assembly, now);
    const left = BigInt(m.reservedStroops) - reserved;
    m.reservedStroops = (left < 0n ? 0n : left).toString();
    if (charged > 0n) {
      m.spentStroops = (BigInt(m.spentStroops) + charged).toString();
      m.txCount += 1;
    }
    this.persist();
  }

  /** Reservations do not survive a restart: nothing is in flight after one. */
  clearReservations() {
    for (const months of Object.values(this.state.assemblies)) {
      for (const m of Object.values(months)) m.reservedStroops = '0';
    }
    this.persist();
  }

  // ---- member daily cap --------------------------------------------------------

  memberOpsToday(assembly: string, member: string, now: Date): number {
    return this.state.members[`${assembly}|${member}`]?.[dayKey(now)] ?? 0;
  }

  countMemberOp(assembly: string, member: string, now: Date) {
    const days = (this.state.members[`${assembly}|${member}`] ??= {});
    days[dayKey(now)] = (days[dayKey(now)] ?? 0) + 1;
    this.persist();
  }

  uncountMemberOp(assembly: string, member: string, now: Date) {
    const days = this.state.members[`${assembly}|${member}`];
    if (!days) return;
    const n = (days[dayKey(now)] ?? 0) - 1;
    days[dayKey(now)] = n < 0 ? 0 : n;
    this.persist();
  }

  // ---- onboarding --------------------------------------------------------------

  onboardingToday(now: Date): number {
    return this.state.onboarding[dayKey(now)] ?? 0;
  }

  countOnboarding(now: Date, delta = 1) {
    const n = (this.state.onboarding[dayKey(now)] ?? 0) + delta;
    this.state.onboarding[dayKey(now)] = n < 0 ? 0 : n;
    this.persist();
  }

  // ---- invitations -------------------------------------------------------------

  putInvitation(tokenHash: string, record: InvitationRecord) {
    this.state.invitations[tokenHash] = record;
    this.persist();
  }

  getInvitation(tokenHash: string): InvitationRecord | undefined {
    return this.state.invitations[tokenHash];
  }

  invitationsCreatedToday(assembly: string, inviter: string, now: Date): number {
    const day = dayKey(now);
    return Object.values(this.state.invitations).filter(
      (i) => i.assembly === assembly && i.inviter === inviter && i.createdAt.startsWith(day),
    ).length;
  }

  proofUsed(proofId: string): boolean {
    return proofId in this.state.usedProofs;
  }

  markProofUsed(proofId: string, now: Date) {
    this.state.usedProofs[proofId] = now.toISOString();
    this.persist();
  }

  markInvitationUsed(tokenHash: string, address: string) {
    const inv = this.state.invitations[tokenHash];
    if (!inv) return;
    if (!inv.usedBy.includes(address)) inv.usedBy.push(address);
    this.persist();
  }

  unmarkInvitationUsed(tokenHash: string, address: string) {
    const inv = this.state.invitations[tokenHash];
    if (!inv) return;
    inv.usedBy = inv.usedBy.filter((a) => a !== address);
    this.persist();
  }

  // ---- join requests -----------------------------------------------------------

  addJoinRequest(req: JoinRequest) {
    this.state.joinRequests = this.state.joinRequests.filter(
      (r) => !(r.assembly === req.assembly && r.address === req.address),
    );
    this.state.joinRequests.push(req);
    this.persist();
  }

  joinRequests(assembly: string): JoinRequest[] {
    return this.state.joinRequests.filter((r) => r.assembly === assembly);
  }

  // ---- audit log ---------------------------------------------------------------

  appendLog(entry: LogEntry) {
    this.state.log.push(entry);
    if (this.state.log.length > LOG_LIMIT) this.state.log.splice(0, this.state.log.length - LOG_LIMIT);
    this.persist();
  }

  log(assembly?: string, limit = 50): LogEntry[] {
    const rows = assembly ? this.state.log.filter((l) => l.assembly === assembly) : this.state.log;
    return rows.slice(-limit).reverse();
  }

  /** Public view of one assembly for the current month. */
  spendView(assembly: string, now: Date) {
    const m = this.month(assembly, now);
    const day = dayKey(now);
    const membersToday: Record<string, number> = {};
    for (const [key, days] of Object.entries(this.state.members)) {
      const [a, member] = key.split('|');
      if (a === assembly && member && days[day]) membersToday[member] = days[day];
    }
    return {
      month: monthKey(now),
      spentStroops: m.spentStroops,
      sponsoredTransactions: m.txCount,
      membersToday,
    };
  }

  assembliesWithSpend(): string[] {
    return Object.keys(this.state.assemblies);
  }
}
