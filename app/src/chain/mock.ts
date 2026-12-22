import type { Signer } from '../wallet/types';
import {
  type Assembly,
  type ChainClient,
  ChainError,
  type Clock,
  type ContractRef,
  type NewAssembly,
  type Proposal,
  type ProposalState,
  type Support,
  type TokenInfo,
  type TxRef,
} from './types';

/**
 * A simulated chain kept in localStorage. It enforces the same rules as the contracts
 * (one member one vote, snapshot at creation, quorum, waiting period, treasury pays only
 * executed proposals) so the app can be built and tried before the contracts exist.
 * Nothing here touches a network. Hashes start with `sim` and have no explorer page.
 */

const STORAGE_KEY = 'mock-chain/v2';
const SECONDS_PER_LEDGER = 5;
const LEDGER_EPOCH_MS = Date.UTC(2026, 11, 1);
const TOKEN = 'CSIMULATEDTOKEN';
const UNIT = 10_000_000n;

interface StoredProposal {
  id: string;
  number: number;
  kind: Proposal['kind'];
  proposer: string;
  reason: string;
  recipient?: string;
  amount?: string;
  member?: string;
  voteStartLedger: number;
  voteEndLedger: number;
  snapshot: string[];
  votes: Record<string, Support>;
  queuedEta?: number;
  executed?: boolean;
  createdTx: string;
  executedTx?: string;
}

interface StoredAssembly {
  name: string;
  governor: string;
  membership: string;
  treasury: string;
  votingPeriodLedgers: number;
  quorumBps: number;
  executionDelayLedgers: number;
  members: string[];
  balance: string;
  proposals: StoredProposal[];
}

interface State {
  showcase: string;
  assemblies: Record<string, StoredAssembly>;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function fakeAddress(prefix: 'G' | 'C', seed: string): string {
  // Deterministic, address-shaped, and obviously not a real key.
  let h = 2166136261;
  let out = `${prefix}SIM`;
  for (let i = 0; out.length < 56; i++) {
    h ^= seed.charCodeAt(i % seed.length) + i;
    h = Math.imul(h, 16777619);
    out += ALPHABET[(h >>> 0) % 32];
  }
  return out;
}

function randomHex(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const simTx = () => `sim${randomHex(30)}`;
const nowLedger = () => Math.floor((Date.now() - LEDGER_EPOCH_MS) / (SECONDS_PER_LEDGER * 1000));

function seed(): State {
  const members = ['uno', 'dos', 'tres', 'cuatro', 'cinco'].map((s) => fakeAddress('G', `member-${s}`));
  const [m1, m2, m3, m4, m5] = members as [string, string, string, string, string];
  const governor = fakeAddress('C', 'showcase-governor');
  const ledger = nowLedger();
  const day = Math.round(86_400 / SECONDS_PER_LEDGER);
  const supplier = fakeAddress('G', 'supplier-pump');
  const showcase: StoredAssembly = {
    name: 'Asamblea de muestra',
    governor,
    membership: fakeAddress('C', 'showcase-membership'),
    treasury: fakeAddress('C', 'showcase-treasury'),
    votingPeriodLedgers: 3 * day,
    quorumBps: 5000,
    executionDelayLedgers: 2 * day,
    members,
    balance: (880n * UNIT).toString(),
    proposals: [
      {
        id: randomHex(32),
        number: 1,
        kind: 'payment',
        proposer: m1,
        reason: 'Reparar la bomba de agua del sector norte',
        recipient: supplier,
        amount: (120n * UNIT).toString(),
        voteStartLedger: ledger - 9 * day,
        voteEndLedger: ledger - 6 * day,
        snapshot: members,
        votes: { [m1]: 'for', [m2]: 'for', [m3]: 'for', [m4]: 'for', [m5]: 'against' },
        queuedEta: ledger - 4 * day,
        executed: true,
        createdTx: simTx(),
        executedTx: simTx(),
      },
      {
        id: randomHex(32),
        number: 2,
        kind: 'payment',
        proposer: m4,
        reason: 'Comprar parlantes nuevos para la sede',
        recipient: fakeAddress('G', 'supplier-audio'),
        amount: (400n * UNIT).toString(),
        voteStartLedger: ledger - 7 * day,
        voteEndLedger: ledger - 4 * day,
        snapshot: members,
        votes: { [m4]: 'for', [m1]: 'against', [m2]: 'against', [m3]: 'against' },
        createdTx: simTx(),
      },
      {
        id: randomHex(32),
        number: 3,
        kind: 'payment',
        proposer: m2,
        reason: 'Pintura para la sede vecinal',
        recipient: fakeAddress('G', 'supplier-paint'),
        amount: (85n * UNIT).toString(),
        voteStartLedger: ledger - day,
        voteEndLedger: ledger + 2 * day,
        snapshot: members,
        votes: { [m2]: 'for', [m3]: 'for' },
        createdTx: simTx(),
      },
    ],
  };
  return { showcase: governor, assemblies: { [governor]: showcase } };
}

function load(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {
    // fall through to a fresh state
  }
  const fresh = seed();
  save(fresh);
  return fresh;
}

function save(state: State) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable: the simulation simply does not persist
  }
}

function tally(p: StoredProposal) {
  const votes = { for: 0, against: 0, abstain: 0 };
  for (const v of Object.values(p.votes)) votes[v] += 1;
  return votes;
}

function quorumVotes(a: StoredAssembly, p: StoredProposal): number {
  return Math.ceil((p.snapshot.length * a.quorumBps) / 10_000);
}

function stateOf(a: StoredAssembly, p: StoredProposal, ledger: number): ProposalState {
  if (p.executed) return 'Executed';
  if (p.queuedEta !== undefined) return 'Queued';
  if (ledger < p.voteStartLedger) return 'Pending';
  if (ledger <= p.voteEndLedger) return 'Active';
  const v = tally(p);
  const turnout = v.for + v.against + v.abstain;
  return turnout >= quorumVotes(a, p) && v.for > v.against ? 'Succeeded' : 'Defeated';
}

function view(a: StoredAssembly, p: StoredProposal, ledger: number): Proposal {
  return {
    id: p.id,
    number: p.number,
    kind: p.kind,
    proposer: p.proposer,
    reason: p.reason,
    recipient: p.recipient,
    amount: p.amount !== undefined ? BigInt(p.amount) : undefined,
    member: p.member,
    state: stateOf(a, p, ledger),
    votes: tally(p),
    voteStartLedger: p.voteStartLedger,
    voteEndLedger: p.voteEndLedger,
    etaLedger: p.queuedEta,
    quorumVotes: quorumVotes(a, p),
    membersAtSnapshot: p.snapshot.length,
    createdTx: p.createdTx,
    executedTx: p.executedTx,
  };
}

/**
 * `latencyMs`: a short pause before each write, so the interface shows its waiting states
 * as it will with a real network. Tests set it to zero.
 */
export function createMockClient({ latencyMs = 350 }: { latencyMs?: number } = {}): ChainClient {
  const pause = (factor = 1) => (latencyMs > 0 ? new Promise((r) => setTimeout(r, latencyMs * factor)) : Promise.resolve());

  const get = (state: State, governor: string): StoredAssembly => {
    const a = state.assemblies[governor];
    if (!a) throw new ChainError('NOT_FOUND', 'No such assembly in the simulation.');
    return a;
  };
  const find = (a: StoredAssembly, id: string): StoredProposal => {
    const p = a.proposals.find((x) => x.id === id);
    if (!p) throw new ChainError('NOT_FOUND', 'No such proposal.');
    return p;
  };
  const tx = (hash: string): TxRef => ({ hash, simulated: true });

  const propose = async (
    governor: string,
    signer: Signer,
    fields: Pick<StoredProposal, 'kind' | 'reason' | 'recipient' | 'amount' | 'member'>,
  ) => {
    await pause();
    const state = load();
    const a = get(state, governor);
    if (!a.members.includes(signer.address)) throw new ChainError('NOT_MEMBER', 'Only members can propose.');
    if (fields.reason.length > 240) throw new ChainError('REASON_TOO_LONG', 'The reason is too long.');
    if (fields.kind === 'add_member' && a.members.includes(fields.member!)) {
      throw new ChainError('ALREADY_MEMBER', 'That address is already a member.');
    }
    if (fields.kind === 'remove_member' && !a.members.includes(fields.member!)) {
      throw new ChainError('NOT_MEMBER', 'That address is not a member.');
    }
    const ledger = nowLedger();
    const p: StoredProposal = {
      ...fields,
      id: randomHex(32),
      number: a.proposals.length + 1,
      proposer: signer.address,
      voteStartLedger: ledger,
      voteEndLedger: ledger + a.votingPeriodLedgers,
      snapshot: [...a.members],
      votes: {},
      createdTx: simTx(),
    };
    a.proposals.push(p);
    save(state);
    return { proposalId: p.id, tx: tx(p.createdTx) };
  };

  return {
    mode: 'mock',

    async showcase() {
      return load().showcase;
    },

    async getAssembly(governor): Promise<Assembly> {
      const a = get(load(), governor);
      return {
        name: a.name,
        governor: a.governor,
        membership: a.membership,
        treasury: a.treasury,
        token: TOKEN,
        votingPeriodLedgers: a.votingPeriodLedgers,
        quorumBps: a.quorumBps,
        executionDelayLedgers: a.executionDelayLedgers,
        memberCount: a.members.length,
        treasuryBalance: BigInt(a.balance),
      };
    },

    async tokenInfo(): Promise<TokenInfo> {
      return { symbol: 'SIM', decimals: 7, test: true };
    },

    async listMembers(governor) {
      return [...get(load(), governor).members];
    },

    async isMember(governor, address) {
      return get(load(), governor).members.includes(address);
    },

    async listProposals(governor) {
      const a = get(load(), governor);
      const ledger = nowLedger();
      return a.proposals.map((p) => view(a, p, ledger)).reverse();
    },

    async getProposal(governor, id) {
      const a = get(load(), governor);
      return view(a, find(a, id), nowLedger());
    },

    async hasVoted(governor, id, address) {
      const a = get(load(), governor);
      return address in find(a, id).votes;
    },

    async clock(): Promise<Clock> {
      return { ledger: nowLedger(), at: Date.now(), secondsPerLedger: SECONDS_PER_LEDGER };
    },

    async contracts(governor): Promise<ContractRef[]> {
      const a = get(load(), governor);
      return [
        { role: 'governor', id: a.governor },
        { role: 'membership', id: a.membership },
        { role: 'treasury', id: a.treasury },
        { role: 'token', id: TOKEN },
      ];
    },

    async createAssembly(input: NewAssembly, signer) {
      await pause(2);
      const state = load();
      const id = randomHex(8);
      const governor = fakeAddress('C', `governor-${id}`);
      state.assemblies[governor] = {
        name: input.name,
        governor,
        membership: fakeAddress('C', `membership-${id}`),
        treasury: fakeAddress('C', `treasury-${id}`),
        votingPeriodLedgers: input.votingPeriodLedgers,
        quorumBps: input.quorumBps,
        executionDelayLedgers: input.executionDelayLedgers,
        members: input.founders.includes(signer.address) ? input.founders : [signer.address, ...input.founders],
        balance: '0',
        proposals: [],
      };
      save(state);
      return { governor, tx: tx(simTx()) };
    },

    canFund: () => true,

    async fundTreasury(governor) {
      await pause();
      const state = load();
      const a = get(state, governor);
      const amount = 1000n * UNIT;
      a.balance = (BigInt(a.balance) + amount).toString();
      save(state);
      return { amount, tx: tx(simTx()) };
    },

    proposePayment(governor, signer, input) {
      if (input.amount <= 0n) return Promise.reject(new ChainError('INVALID_AMOUNT', 'The amount must be positive.'));
      return propose(governor, signer, {
        kind: 'payment',
        reason: input.reason,
        recipient: input.recipient,
        amount: input.amount.toString(),
      });
    },

    proposeAddMember(governor, signer, input) {
      return propose(governor, signer, { kind: 'add_member', reason: input.reason, member: input.member });
    },

    proposeRemoveMember(governor, signer, input) {
      return propose(governor, signer, { kind: 'remove_member', reason: input.reason, member: input.member });
    },

    async castVote(governor, signer, proposalId, support) {
      await pause();
      const state = load();
      const a = get(state, governor);
      const p = find(a, proposalId);
      if (stateOf(a, p, nowLedger()) !== 'Active') throw new ChainError('VOTING_CLOSED', 'Voting is not open.');
      if (!p.snapshot.includes(signer.address)) {
        throw new ChainError('NOT_MEMBER_AT_SNAPSHOT', 'Only people who were members when it was proposed can vote.');
      }
      if (signer.address in p.votes) throw new ChainError('ALREADY_VOTED', 'This member already voted.');
      p.votes[signer.address] = support;
      save(state);
      return tx(simTx());
    },

    async queue(governor, proposalId) {
      await pause();
      const state = load();
      const a = get(state, governor);
      const p = find(a, proposalId);
      if (stateOf(a, p, nowLedger()) !== 'Succeeded') throw new ChainError('NOT_READY', 'The proposal is not approved.');
      p.queuedEta = nowLedger() + a.executionDelayLedgers;
      save(state);
      return tx(simTx());
    },

    async execute(governor, proposalId) {
      await pause();
      const state = load();
      const a = get(state, governor);
      const p = find(a, proposalId);
      if (p.executed || p.queuedEta === undefined || nowLedger() < p.queuedEta) {
        throw new ChainError('NOT_READY', 'The waiting period is not over.');
      }
      if (p.kind === 'payment') {
        const amount = BigInt(p.amount!);
        if (amount > BigInt(a.balance)) throw new ChainError('INSUFFICIENT_BALANCE', 'The treasury does not hold that much.');
        a.balance = (BigInt(a.balance) - amount).toString();
      } else if (p.kind === 'add_member') {
        if (!a.members.includes(p.member!)) a.members.push(p.member!);
      } else {
        if (a.members.length === 1) throw new ChainError('LAST_MEMBER', 'The last member cannot be removed.');
        a.members = a.members.filter((m) => m !== p.member);
      }
      p.executed = true;
      p.executedTx = simTx();
      save(state);
      return tx(p.executedTx);
    },
  };
}

/** Identity for the simulation: an address-shaped label that exists nowhere. */
export function simulatedSigner(): Signer {
  const KEY = 'mock-identity/v1';
  let seedValue = localStorage.getItem(KEY);
  if (!seedValue) {
    seedValue = randomHex(16);
    localStorage.setItem(KEY, seedValue);
  }
  return {
    kind: 'simulated',
    address: fakeAddress('G', `you-${seedValue}`),
    signAuth: async (entry) => entry,
    prove: async () => ({ type: 'ed25519', signature: '' }),
  };
}
