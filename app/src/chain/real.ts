import { Asset, Keypair, rpc, xdr } from '@stellar/stellar-sdk';
import {
  AssemblyReader,
  type Assembly as SdkAssembly,
  ContractError,
  type Deployment,
  type Invocation as SdkInvocation,
  type Proposal as SdkProposal,
  calls,
  decodeAssemblyAddresses,
  decodeProposalId,
  send,
} from 'assembly-sdk';
import { config } from '../config';
import { ContractRejection, invokeSponsored } from '../lib/invoke';
import { fillTransactions, lacksTransactions } from './recorded';
import { type ProposalTransaction, SponsorRefusal, type Sponsored, sponsorApi } from '../sponsor/api';
import type { Signer } from '../wallet/types';
import {
  type Assembly,
  type ChainClient,
  ChainError,
  type ChainErrorCode,
  type Clock,
  type ContractRef,
  type Proposal,
  type TokenInfo,
  type TxRef,
} from './types';

/**
 * The deployed contracts on testnet.
 *  - Reads go through the SDK's `AssemblyReader` (simulated calls over Stellar RPC).
 *  - Writes are built by the SDK's `calls`, signed by the member's passkey or demo key,
 *    and submitted by our sponsor service, which pays the fee.
 * Addresses come from `deployments/testnet.json`; VITE_FACTORY / VITE_SHOWCASE override it.
 */

// The deployment file is written by the contracts' deploy script. The app must also build
// before it exists, so it is looked up rather than imported by name.
const deploymentFiles = import.meta.glob<Deployment>('../../../deployments/testnet.json', {
  eager: true,
  import: 'default',
});
const deployment: Deployment | undefined = Object.values(deploymentFiles)[0];

const RECORD_FRESH_MS = 30_000;
const records = new Map<string, { at: number; rows: Promise<ProposalTransaction[]> }>();

/** What the sponsor recorded for an assembly, asked for at most every half minute. No answer reads as nothing recorded. */
function recordedTransactions(governor: string): Promise<ProposalTransaction[]> {
  const kept = records.get(governor);
  if (kept && Date.now() - kept.at < RECORD_FRESH_MS) return kept.rows;
  const rows = sponsorApi
    .proposalTransactions(governor)
    .then((r) => r.transactions)
    .catch(() => []);
  records.set(governor, { at: Date.now(), rows });
  return rows;
}

async function withRecordedTransactions(governor: string, proposal: SdkProposal): Promise<SdkProposal> {
  if (!lacksTransactions(proposal)) return proposal;
  return fillTransactions(proposal, await recordedTransactions(governor));
}

const NATIVE_TOKEN = Asset.native().contractId(config.networkPassphrase);
const FUND_AMOUNT = 1_000n * 10_000_000n;
const DEFAULT_SECONDS_PER_LEDGER = 5;

/** Contract error numbers the app has its own words for. Anything else shows the number. */
const ERROR_CODES: Record<number, ChainErrorCode> = {
  110: 'INVALID_AMOUNT',
  111: 'REASON_TOO_LONG',
  112: 'NOT_MEMBER_AT_SNAPSHOT',
  200: 'ALREADY_MEMBER',
  201: 'NOT_MEMBER',
  205: 'LAST_MEMBER',
  300: 'INSUFFICIENT_BALANCE',
  4002: 'NOT_READY',
  4200: 'NOT_FOUND',
  4202: 'NOT_MEMBER',
  4205: 'VOTING_CLOSED',
  4206: 'NOT_READY',
  4207: 'NOT_READY',
  4216: 'ALREADY_VOTED',
};

function fromContract(code: number | undefined, message: string): ChainError {
  return new ChainError((code !== undefined && ERROR_CODES[code]) || 'UNKNOWN', message, code);
}

/** Contract rejections become ChainError; sponsor refusals for other reasons pass through. */
function translate(err: unknown): unknown {
  if (err instanceof ContractError) return fromContract(err.code, err.message);
  if (err instanceof ContractRejection && err.contractError !== undefined) return fromContract(err.contractError, err.message);
  if (err instanceof SponsorRefusal && err.refusal.contractError !== undefined) {
    return fromContract(err.refusal.contractError, err.message);
  }
  return err;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createRealClient(): ChainClient {
  const reader = new AssemblyReader({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    allowHttp: config.rpcUrl.startsWith('http://'),
  });
  const factory = config.factoryOverride ?? deployment?.factory.contractId;
  const showcase = config.showcaseOverride ?? (config.factoryOverride ? undefined : deployment?.showcase.governor);

  /** An assembly's three addresses and its token never change, so they are remembered. */
  const known = new Map<string, SdkAssembly>();
  const assemblyOf = async (governor: string): Promise<SdkAssembly> => {
    try {
      const assembly = await reader.getAssembly(governor);
      known.set(governor, assembly);
      return assembly;
    } catch (err) {
      throw translate(err);
    }
  };
  const addressesOf = async (governor: string) => known.get(governor) ?? assemblyOf(governor);

  const read = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      throw translate(err);
    }
  };

  /**
   * Sign and send through the sponsor. A proposal's voting power is read at a ledger that
   * must already be closed, so a call made in the same instant can be a ledger early
   * (errors 4100 and 4202); one retry after the next ledger settles it.
   */
  const write = async (invocation: SdkInvocation, signer: Signer | null): Promise<Sponsored> => {
    const call = { contract: invocation.contract, fn: invocation.method, args: invocation.args };
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await invokeSponsored(call, signer);
      } catch (err) {
        const code =
          err instanceof ContractRejection ? err.contractError : err instanceof SponsorRefusal ? err.refusal.contractError : undefined;
        if (attempt === 0 && (code === 4100 || code === 4202)) {
          await sleep(6000);
          continue;
        }
        throw translate(err);
      }
    }
  };

  const returned = (result: Sponsored): xdr.ScVal => {
    if (!result.returnValue) throw new ChainError('UNKNOWN', 'The transaction returned no value.');
    return xdr.ScVal.fromXDR(result.returnValue, 'base64');
  };
  const tx = (hash: string): TxRef => ({ hash, simulated: false });
  const view = (p: SdkProposal): Proposal => p;

  // Clock: the ledger number comes from the network; the pace is measured as we go.
  let firstSample: { ledger: number; at: number } | null = null;
  let secondsPerLedger = DEFAULT_SECONDS_PER_LEDGER;

  const propose = async (invocation: SdkInvocation, signer: Signer) => {
    const result = await write(invocation, signer);
    return { proposalId: decodeProposalId(returned(result)), tx: tx(result.hash) };
  };

  return {
    mode: 'testnet',

    async showcase() {
      return showcase ?? null;
    },

    async getAssembly(governor): Promise<Assembly> {
      return assemblyOf(governor);
    },

    async tokenInfo(token): Promise<TokenInfo> {
      const info = await read(() => reader.tokenInfo(token));
      // The native asset contract calls itself "native"; people know it as XLM.
      return { symbol: token === NATIVE_TOKEN ? 'XLM' : info.symbol.split(':')[0]!, decimals: info.decimals, test: true };
    },

    async listMembers(governor) {
      const { membership } = await addressesOf(governor);
      return read(() => reader.listMembers(membership));
    },

    async isMember(governor, address) {
      const { membership } = await addressesOf(governor);
      return read(() => reader.isMember(membership, address));
    },

    async listProposals(governor) {
      return (await read(() => reader.listProposals(governor))).map(view);
    },

    async getProposal(governor, id) {
      const [assembly, proposal] = await Promise.all([addressesOf(governor), read(() => reader.getProposal(governor, id))]);
      // Transaction hashes come from the node's recent events. The node keeps about a week
      // of them; for anything older, the sponsor's record is asked.
      return view(await withRecordedTransactions(governor, await reader.withTransactions(assembly, proposal).catch(() => proposal)));
    },

    hasVoted(governor, id, address) {
      return read(() => reader.hasVoted(governor, id, address));
    },

    async clock(): Promise<Clock> {
      const { ledger, observedAt } = await read(() => reader.clock());
      if (!firstSample) firstSample = { ledger, at: observedAt };
      else if (ledger - firstSample.ledger >= 12) {
        const measured = (observedAt - firstSample.at) / 1000 / (ledger - firstSample.ledger);
        secondsPerLedger = Math.min(7, Math.max(4, measured));
      }
      return { ledger, at: observedAt, secondsPerLedger };
    },

    async contracts(governor): Promise<ContractRef[]> {
      const a = await addressesOf(governor);
      const wasm = deployment && !config.factoryOverride ? deployment.wasm : undefined;
      const refs: ContractRef[] = [
        { role: 'governor', id: a.governor, wasmHash: wasm?.governor.hash },
        { role: 'membership', id: a.membership, wasmHash: wasm?.membership.hash },
        { role: 'treasury', id: a.treasury, wasmHash: wasm?.treasury.hash },
        { role: 'token', id: a.token },
      ];
      if (factory) {
        refs.push({
          role: 'factory',
          id: factory,
          wasmHash: wasm?.factory.hash,
          deployTx: config.factoryOverride ? undefined : deployment?.factory.deployTx,
        });
      }
      refs.push({ role: 'account_code', id: config.accountWasmHash });
      return refs;
    },

    async createAssembly(input) {
      if (!factory) throw new ChainError('NOT_AVAILABLE', 'No factory address is configured.');
      const result = await write(
        calls.createAssembly(factory, { ...input, token: config.newAssemblyToken ?? NATIVE_TOKEN }),
        null,
      );
      const addresses = decodeAssemblyAddresses(returned(result));
      return { governor: addresses.governor, tx: tx(result.hash) };
    },

    canFund: (token) => token === NATIVE_TOKEN,

    /**
     * Test funds: a throwaway account gets 10,000 test XLM from friendbot and sends 1,000 of
     * them to the treasury, paying its own fee. Only possible because this is testnet.
     */
    async fundTreasury(governor) {
      const a = await addressesOf(governor);
      if (a.token !== NATIVE_TOKEN) throw new ChainError('NOT_AVAILABLE', 'This treasury holds a token the app cannot mint.');
      const donor = Keypair.random();
      const funded = await fetch(`${config.friendbotUrl}?addr=${donor.publicKey()}`);
      if (!funded.ok) throw new ChainError('UNKNOWN', `Friendbot answered HTTP ${funded.status}.`);
      const chain = {
        server: new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith('http://') }),
        networkPassphrase: config.networkPassphrase,
      };
      const result = await read(() =>
        send(chain, calls.deposit(a.token, { from: donor.publicKey(), treasury: a.treasury, amount: FUND_AMOUNT }), {
          payer: donor,
        }),
      );
      return { amount: FUND_AMOUNT, tx: tx(result.hash) };
    },

    proposePayment(governor, signer, input) {
      return propose(calls.proposePayment(governor, { proposer: signer.address, ...input }), signer);
    },

    proposeAddMember(governor, signer, input) {
      return propose(calls.proposeAddMember(governor, { proposer: signer.address, ...input }), signer);
    },

    proposeRemoveMember(governor, signer, input) {
      return propose(calls.proposeRemoveMember(governor, { proposer: signer.address, ...input }), signer);
    },

    async castVote(governor, signer, proposalId, support) {
      return tx((await write(calls.castVote(governor, { voter: signer.address, proposalId, support }), signer)).hash);
    },

    async queue(governor, proposalId) {
      return tx((await write(calls.queue(governor, proposalId), null)).hash);
    },

    async execute(governor, proposalId) {
      return tx((await write(calls.execute(governor, proposalId), null)).hash);
    },
  };
}
