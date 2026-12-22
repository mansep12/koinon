/**
 * Read operations. Every read is a simulated contract call over Stellar RPC:
 * no account, no key and no fee are needed.
 */
import { rpc, scValToNative, xdr } from '@stellar/stellar-sdk';

import { scv } from './calls';
import {
  decodeAssembly,
  decodeAssemblyAddresses,
  decodeProposal,
  decodeProposals,
  decodeProposalState,
} from './decode';
import { type Chain, simulate, withRetry } from './tx';
import type {
  Assembly,
  AssemblyAddresses,
  Clock,
  Invocation,
  Proposal,
  ProposalState,
} from './types';

/** Page sizes the contracts allow. */
const PROPOSAL_PAGE = 20;
const MEMBER_PAGE = 50;
const ASSEMBLY_PAGE = 50;

export interface ReaderOptions {
  rpcUrl: string;
  networkPassphrase: string;
  /** Needed only for a local `http://` node. */
  allowHttp?: boolean;
}

function call(contract: string, method: string, args: xdr.ScVal[] = []): Invocation {
  return { contract, method, args, signers: [] };
}

export class AssemblyReader {
  readonly chain: Chain;

  constructor(options: ReaderOptions | Chain) {
    this.chain =
      'server' in options
        ? options
        : {
            server: new rpc.Server(options.rpcUrl, { allowHttp: options.allowHttp ?? false }),
            networkPassphrase: options.networkPassphrase,
          };
  }

  private async read(contract: string, method: string, args: xdr.ScVal[] = []): Promise<xdr.ScVal> {
    return (await simulate(this.chain, call(contract, method, args))).returnValue;
  }

  /**
   * Whether an invocation would be accepted right now. Resolves when it would,
   * throws the typed error when it would be rejected. Nothing is sent.
   */
  async check(invocation: Invocation): Promise<void> {
    await simulate(this.chain, invocation);
  }

  // ------------------------------------------------------------- assembly

  /** Name, addresses, rules, head count and treasury balance, in one call. */
  async getAssembly(governor: string): Promise<Assembly> {
    return decodeAssembly(await this.read(governor, 'info'));
  }

  /** All members, in list order. Pass `assembly.membership`. */
  async listMembers(membership: string): Promise<string[]> {
    const members: string[] = [];
    for (let start = 0; ; start += MEMBER_PAGE) {
      const page = scValToNative(
        await this.read(membership, 'members', [scv.u32(start), scv.u32(MEMBER_PAGE)]),
      ) as string[];
      members.push(...page);
      if (page.length < MEMBER_PAGE) return members;
    }
  }

  /** Whether `address` is a member right now. Pass `assembly.membership`. */
  async isMember(membership: string, address: string): Promise<boolean> {
    return Boolean(scValToNative(await this.read(membership, 'is_member', [scv.address(address)])));
  }

  /** Token balance of the treasury. Pass `assembly.treasury`. */
  async treasuryBalance(treasury: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(treasury, 'balance')));
  }

  /** Balance of any address in a SEP-41 token. */
  async tokenBalance(token: string, holder: string): Promise<bigint> {
    return BigInt(scValToNative(await this.read(token, 'balance', [scv.address(holder)])));
  }

  /** Symbol, name and decimals of a SEP-41 token. */
  async tokenInfo(token: string): Promise<{ symbol: string; name: string; decimals: number }> {
    const [symbol, name, decimals] = await Promise.all([
      this.read(token, 'symbol'),
      this.read(token, 'name'),
      this.read(token, 'decimals'),
    ]);
    return {
      symbol: String(scValToNative(symbol)),
      name: String(scValToNative(name)),
      decimals: Number(scValToNative(decimals)),
    };
  }

  // ------------------------------------------------------------ proposals

  /** One proposal with its state and tallies. `id` is hex. */
  async getProposal(governor: string, id: string): Promise<Proposal> {
    return decodeProposal(await this.read(governor, 'proposal', [scv.proposalId(id)]));
  }

  /**
   * Every proposal of the assembly, newest first by default. The list comes
   * from contract storage, so it is complete however old the assembly is.
   */
  async listProposals(
    governor: string,
    options: { newestFirst?: boolean } = {},
  ): Promise<Proposal[]> {
    const proposals: Proposal[] = [];
    for (let start = 1; ; start += PROPOSAL_PAGE) {
      const page = decodeProposals(
        await this.read(governor, 'proposals', [scv.u32(start), scv.u32(PROPOSAL_PAGE)]),
      );
      proposals.push(...page);
      if (page.length < PROPOSAL_PAGE) break;
    }
    return options.newestFirst === false ? proposals : proposals.reverse();
  }

  async proposalState(governor: string, id: string): Promise<ProposalState> {
    return decodeProposalState(await this.read(governor, 'proposal_state', [scv.proposalId(id)]));
  }

  /** Whether `address` has voted on a proposal. */
  async hasVoted(governor: string, id: string, address: string): Promise<boolean> {
    const value = await this.read(governor, 'has_voted', [
      scv.proposalId(id),
      scv.address(address),
    ]);
    return Boolean(scValToNative(value));
  }

  /**
   * Adds the transaction hashes of a proposal's creation, queueing and
   * execution. They are found through the events of the exact ledgers the
   * contract recorded, so this works only while the RPC node still keeps
   * those ledgers (about seven days). Older hashes are left undefined.
   */
  async withTransactions(assembly: Assembly, proposal: Proposal): Promise<Proposal> {
    const id = scv.proposalId(proposal.id).toXdr('base64');
    const find = async (event: string, ledger: number | undefined, wildcards: number) => {
      if (!ledger) return undefined;
      const topic = xdr.ScVal.scvSymbol(event).toXdr('base64');
      try {
        const found = await this.chain.server.getEvents({
          startLedger: ledger,
          endLedger: ledger + 1,
          filters: [
            {
              type: 'contract',
              contractIds: [assembly.governor],
              topics: [[topic, id, ...Array<string>(wildcards).fill('*')]],
            },
          ],
          limit: 1,
        });
        return found.events[0]?.txHash;
      } catch {
        // The ledger is older than what the node keeps.
        return undefined;
      }
    };
    const queuedLedger = proposal.etaLedger
      ? proposal.etaLedger - assembly.executionDelayLedgers
      : undefined;
    const [createdTx, queuedTx, executedTx] = await Promise.all([
      find('proposal_created', proposal.createdLedger, 1),
      find('proposal_queued', queuedLedger, 0),
      find('proposal_executed', proposal.executedLedger, 0),
    ]);
    return { ...proposal, createdTx, queuedTx, executedTx };
  }

  // -------------------------------------------------------------- factory

  /** Number of assemblies a factory has created. */
  async assemblyCount(factory: string): Promise<number> {
    return Number(scValToNative(await this.read(factory, 'assembly_count')));
  }

  /** Every assembly a factory has created, oldest first. */
  async listAssemblies(factory: string): Promise<AssemblyAddresses[]> {
    const assemblies: AssemblyAddresses[] = [];
    for (let start = 1; ; start += ASSEMBLY_PAGE) {
      const value = await this.read(factory, 'assemblies', [
        scv.u32(start),
        scv.u32(ASSEMBLY_PAGE),
      ]);
      const page = value.type === 'scvVec' ? (value.vec ?? []).map(decodeAssemblyAddresses) : [];
      assemblies.push(...page);
      if (page.length < ASSEMBLY_PAGE) return assemblies;
    }
  }

  /** Whether `governor` is the governor of an assembly created by this factory. */
  async isAssembly(factory: string, governor: string): Promise<boolean> {
    const value = await this.read(factory, 'is_assembly', [scv.address(governor)]);
    return Boolean(scValToNative(value));
  }

  // ---------------------------------------------------------------- clock

  /** The latest ledger, to compare with `voteEndLedger` and `etaLedger`. */
  async clock(): Promise<Clock> {
    const latest = await withRetry('Reading the latest ledger', () =>
      this.chain.server.getLatestLedger(),
    );
    return { ledger: latest.sequence, observedAt: Date.now() };
  }
}
