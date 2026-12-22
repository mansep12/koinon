/**
 * The whole story on testnet, start to finish, with no interaction: an
 * assembly is created, its treasury is funded, proposals are voted, a payment
 * is made, and every rule is shown refusing what it must refuse.
 *
 * Every key used here is generated in memory when the run starts. The run
 * needs nothing from the person who starts it.
 */
import { Asset, Keypair, Operation, type Transaction } from '@stellar/stellar-sdk';
import {
  AssemblyReader,
  AuthorizationError,
  calls,
  ContractError,
  decodeAssemblyAddresses,
  decodeProposalId,
  errorInfo,
  type Invocation,
  keypairSigner,
  prepare,
  type Proposal,
  scv,
  send,
  submit,
  type Support,
} from 'assembly-sdk';

import {
  deployAssetContract,
  deployFactory,
  type FactoryDeployment,
  friendbot,
  sendClassic,
  type TestToken,
} from './lib/chain';
import { contractLink, log, type Network, txLink, waitForLedger } from './lib/env';
import { type Check, type Evidence, Report } from './lib/report';

/** Rules of the demo assembly. Ledgers close about every five seconds. */
export const RULES = { votingPeriodLedgers: 12, quorumBps: 5000, executionDelayLedgers: 6 };
export const ASSET_CODE = 'TESTCLP';
const DECIMALS = 7;
/** Whole units of the test token, as the contracts count them. */
const units = (whole: number) => BigInt(whole) * 10n ** BigInt(DECIMALS);
const whole = (amount: bigint) => (amount / 10n ** BigInt(DECIMALS)).toLocaleString('en-US');

const DEPOSIT = 1_000_000;
const ROOF_PAYMENT = 400_000;
const PAVING_PAYMENT = 800_000;

/** What a rejection is expected to be: a contract error code, or a refusal by the network. */
type Rejection = number | 'unauthorized';

const rejectionName = (rejection: Rejection) =>
  rejection === 'unauthorized'
    ? 'Unauthorized (refused by the network)'
    : `${rejection} ${errorInfo(rejection).name}`;

function seenRejection(error: unknown): { text: string; value?: Rejection } {
  if (error instanceof ContractError) return { text: rejectionName(error.code), value: error.code };
  if (error instanceof AuthorizationError) {
    return { text: rejectionName('unauthorized'), value: 'unauthorized' };
  }
  if (error instanceof Error) return { text: error.message };
  return { text: typeof error === 'object' ? JSON.stringify(error) : String(error) };
}

class FlowAborted extends Error {}

export interface FlowResult {
  checks: Check[];
  run: Record<string, unknown>;
  /** Present when this run deployed the contracts. */
  deployed?: {
    factory: FactoryDeployment;
    deployer: Keypair;
    issuer: Keypair;
    ledger: number;
  };
  token: TestToken;
  assembly?: {
    name: string;
    governor: string;
    membership: string;
    treasury: string;
    createTx: string;
    members: string[];
  };
}

export async function runFlow(
  net: Network,
  options: { factory?: string; assemblyName: string },
): Promise<FlowResult> {
  const report = new Report();
  const reader = new AssemblyReader(net);
  const transactions: { step: string; hash: string; ledger: number; link: string }[] = [];
  const startedAt = new Date();

  // ------------------------------------------------------------ accounts
  const funder = Keypair.random();
  const issuer = Keypair.random();
  const relayer = Keypair.random();
  const members = Array.from({ length: 5 }, () => Keypair.random());
  const candidate = Keypair.random();
  const recipient = Keypair.random();
  const outsider = Keypair.random();
  const spares = Array.from({ length: 3 }, () => Keypair.random());
  const [m1, m2, m3, m4, m5] = members as [Keypair, Keypair, Keypair, Keypair, Keypair];
  const [spare1, spare2, spare3] = spares as [Keypair, Keypair, Keypair];
  const asset = new Asset(ASSET_CODE, issuer.publicKey());

  const result: FlowResult = {
    checks: [],
    run: {},
    token: { asset, contractId: asset.contractId(net.networkPassphrase), deployTx: '', ledger: 0 },
  };
  let governor = '';
  let membership = '';
  let treasury = '';
  let proposals: Proposal[] = [];

  // ------------------------------------------------------------- helpers
  const record = (step: string, sent: { hash: string; ledger: number }) => {
    transactions.push({ step, hash: sent.hash, ledger: sent.ledger, link: txLink(net, sent.hash) });
    return sent;
  };

  /** Sends an invocation and fails the run if the network refuses it. */
  const tx = async (
    step: string,
    invocation: Invocation,
    payer: Keypair,
    signers: Keypair[] = [],
  ) => {
    const sent = await send(net, invocation, { payer, signers });
    record(step, sent);
    return sent;
  };

  /** A step of the flow: it must work, and the run stops if it does not. */
  const flow = async (
    order: number,
    check: string,
    expected: string,
    run: () => Promise<{ observed: string; pass: boolean; tx?: string; evidence?: Evidence }>,
  ) => {
    try {
      const outcome = await run();
      report.add({
        order,
        group: 'flow',
        check,
        expected,
        observed: outcome.observed,
        pass: outcome.pass,
        evidence: outcome.evidence ?? (outcome.tx ? 'transaction' : 'read'),
        tx: outcome.tx,
        link: outcome.tx ? txLink(net, outcome.tx) : contractLink(net, governor),
      });
    } catch (error) {
      report.add({
        order,
        group: 'flow',
        check,
        expected,
        observed: `error: ${seenRejection(error).text}`,
        pass: false,
        evidence: 'transaction',
        link: governor ? contractLink(net, governor) : net.explorer,
      });
      throw new FlowAborted(check);
    }
  };

  /** Asks the network whether a call would be accepted. It must not be. */
  const refusedInSimulation = async (
    order: number,
    group: 'rejection' | 'extra',
    check: string,
    invocation: Invocation,
    expected: Rejection,
  ) => {
    let observed = 'accepted';
    let pass = false;
    try {
      await reader.check(invocation);
    } catch (error) {
      const seen = seenRejection(error);
      observed = `rejected: ${seen.text}`;
      pass = seen.value === expected;
    }
    report.add({
      order,
      group,
      check,
      expected: `rejected: ${rejectionName(expected)}`,
      observed,
      pass,
      evidence: 'simulation',
      link: contractLink(net, invocation.contract),
    });
  };

  /**
   * Sends a transaction that was built while the call was still acceptable and
   * no longer is. It must fail on chain, which leaves a public record.
   */
  const refusedOnChain = async (
    order: number,
    check: string,
    prepared: Transaction,
    payer: Keypair,
    expected: Rejection,
  ) => {
    let observed = 'accepted';
    let pass = false;
    let hash: string | undefined;
    try {
      prepared.sign(payer);
      const sent = await submit(net, prepared);
      hash = sent.hash;
      if (sent.status === 'FAILED') {
        const seen = sent.error ? seenRejection(sent.error) : { text: 'no diagnostics returned' };
        observed = `failed on chain: ${seen.text}`;
        pass = seen.value === expected;
      }
    } catch (error) {
      observed = `not accepted by the network: ${seenRejection(error).text}`;
    }
    report.add({
      order,
      group: 'rejection',
      check,
      expected: `rejected: ${rejectionName(expected)}`,
      observed,
      pass,
      evidence: hash ? 'failed transaction' : 'simulation',
      tx: hash,
      link: hash ? txLink(net, hash) : contractLink(net, governor),
    });
  };

  const fresh = (id: string) => reader.getProposal(governor, id);
  const signedBy = (keypair: Keypair) => ({
    [keypair.publicKey()]: keypairSigner(keypair, net.networkPassphrase),
  });

  // ------------------------------------------------------------- the run
  try {
    // --- Accounts and the test token ---------------------------------
    log('creating and funding testnet accounts');
    await friendbot(net, funder.publicKey());
    const others = [issuer, relayer, ...members, candidate, recipient, outsider, ...spares];
    const trustlines = [m1, recipient, outsider];
    record(
      'create accounts, trustlines, issue test token',
      await sendClassic(
        net,
        funder,
        [
          ...others.map((keypair) =>
            Operation.createAccount({ destination: keypair.publicKey(), startingBalance: '100' }),
          ),
          ...trustlines.map((keypair) =>
            Operation.changeTrust({ asset, source: keypair.publicKey() }),
          ),
          Operation.payment({
            asset,
            amount: String(DEPOSIT * 2),
            destination: m1.publicKey(),
            source: issuer.publicKey(),
          }),
        ],
        [issuer, ...trustlines],
      ),
    );
    result.token = await deployAssetContract(net, funder, asset);
    record('create test token contract', {
      hash: result.token.deployTx,
      ledger: result.token.ledger,
    });
    const token = result.token.contractId;
    log(`test token ${ASSET_CODE} issued: ${token}`);

    // --- Contracts ---------------------------------------------------
    let factory = options.factory;
    if (!factory) {
      log('deploying the contracts');
      const deployment = await deployFactory(net, funder, log);
      factory = deployment.contractId;
      const ledger = (await net.server.getLatestLedger()).sequence;
      result.deployed = { factory: deployment, deployer: funder, issuer, ledger };
    }

    // --- 1. Create the assembly --------------------------------------
    let createdLedger = 0;
    await flow(1, 'Create an assembly with five members', '5 members, no admin', async () => {
      const sent = await tx(
        'create assembly',
        calls.createAssembly(factory, {
          name: options.assemblyName,
          founders: members.map((member) => member.publicKey()),
          token,
          ...RULES,
        }),
        funder,
      );
      ({ governor, membership, treasury } = decodeAssemblyAddresses(sent.returnValue));
      createdLedger = sent.ledger;
      const info = await reader.getAssembly(governor);
      const listed = await reader.listMembers(membership);
      result.assembly = {
        name: info.name,
        governor,
        membership,
        treasury,
        createTx: sent.hash,
        members: listed,
      };
      const registered = await reader.isAssembly(factory, governor);
      return {
        observed: `${info.memberCount} members, quorum ${info.quorumBps / 100}%, voting ${info.votingPeriodLedgers} ledgers, delay ${info.executionDelayLedgers} ledgers`,
        pass:
          info.memberCount === 5 &&
          registered &&
          members.every((member) => listed.includes(member.publicKey())),
        tx: sent.hash,
      };
    });
    log(`governor ${governor}`);
    log(`membership ${membership}`);
    log(`treasury ${treasury}`);

    // --- 2. Fund the treasury ----------------------------------------
    await flow(2, 'Fund the treasury', `${whole(units(DEPOSIT))} ${ASSET_CODE}`, async () => {
      const sent = await tx(
        'deposit into treasury',
        calls.deposit(token, { from: m1.publicKey(), treasury, amount: units(DEPOSIT) }),
        m1,
      );
      const balance = await reader.treasuryBalance(treasury);
      return {
        observed: `${whole(balance)} ${ASSET_CODE}`,
        pass: balance === units(DEPOSIT),
        tx: sent.hash,
      };
    });

    // Members can propose from the ledger after the one they joined in.
    await waitForLedger(net, createdLedger + 1, 'members can propose');

    // --- 3. Proposals -------------------------------------------------
    // Five proposals are opened one after another so that their voting and
    // waiting periods overlap. One per ledger: each proposal takes the next
    // number of the assembly, so two created in the same ledger would collide
    // and the second would have to be sent again.
    const ids = { roof: '', chairs: '', join: '', leave: '', paving: '', paint: '', garden: '' };
    await flow(
      3,
      'Propose a payment (fee paid by another account)',
      'proposal 1 open for voting',
      async () => {
        // The proposer signs the authorisation; a different account pays the
        // fee. This is how the app works with a sponsor.
        const roof = await tx(
          'propose payment: roof',
          calls.proposePayment(governor, {
            proposer: m1.publicKey(),
            recipient: recipient.publicKey(),
            amount: units(ROOF_PAYMENT),
            reason: 'Reparación del techo de la sede vecinal',
          }),
          relayer,
          [m1],
        );
        ids.roof = decodeProposalId(roof.returnValue);
        await waitForLedger(net, roof.ledger + 1, 'voting opens');
        const proposal = await fresh(ids.roof);
        return {
          observed: `proposal ${proposal.number} ${proposal.state}, ${proposal.membersAtSnapshot} voters, quorum ${proposal.quorumVotes} votes`,
          pass: proposal.state === 'Active' && proposal.quorumVotes === 3,
          tx: roof.hash,
        };
      },
    );

    // --- 4. Votes -----------------------------------------------------
    type Ballot = [voter: Keypair, proposal: string, support: Support];
    const nameOf = (voter: Keypair) => `member ${members.indexOf(voter) + 1}`;
    const titleOf = (proposalId: string) =>
      Object.entries(ids).find(([, id]) => id === proposalId)?.[0] ?? proposalId;
    /** Sends ballots in rounds: each member sends at most one transaction per round. */
    const castAll = async (ballots: Ballot[]) => {
      const pending = [...ballots];
      const hashes: string[] = [];
      while (pending.length > 0) {
        const round: Ballot[] = [];
        for (const ballot of [...pending]) {
          if (round.some(([voter]) => voter === ballot[0])) continue;
          round.push(ballot);
          pending.splice(pending.indexOf(ballot), 1);
        }
        const sent = await Promise.all(
          round.map(([voter, proposalId, support]) =>
            tx(
              `vote ${support} on "${titleOf(proposalId)}" by ${nameOf(voter)}`,
              calls.castVote(governor, { voter: voter.publicKey(), proposalId, support }),
              voter,
            ),
          ),
        );
        hashes.push(...sent.map((vote) => vote.hash));
      }
      return hashes;
    };

    // Built now, while member 5 has not voted; sent after their vote is in.
    const secondVote = await prepare(
      net,
      calls.castVote(governor, { voter: m5.publicKey(), proposalId: ids.roof, support: 'for' }),
      { payer: spare1.publicKey(), signers: signedBy(m5) },
    );

    await flow(4, 'Five members vote on the payment', '3 for, 1 against, 1 abstain', async () => {
      const hashes = await castAll([
        [m1, ids.roof, 'for'],
        [m2, ids.roof, 'for'],
        [m3, ids.roof, 'for'],
        [m4, ids.roof, 'against'],
        [m5, ids.roof, 'abstain'],
      ]);
      const { votes } = await fresh(ids.roof);
      return {
        observed: `${votes.for} for, ${votes.against} against, ${votes.abstain} abstain`,
        pass: votes.for === 3 && votes.against === 1 && votes.abstain === 1,
        tx: hashes[0],
      };
    });

    await refusedOnChain(104, 'Vote twice on the same proposal', secondVote, spare1, 4216);

    // --- Rejections while the vote on the payment is open ------------
    await refusedInSimulation(
      103,
      'rejection',
      'Vote without being a member',
      calls.castVote(governor, {
        voter: outsider.publicKey(),
        proposalId: ids.roof,
        support: 'for',
      }),
      112,
    );
    await refusedInSimulation(
      105,
      'rejection',
      'Execute before voting ends',
      calls.execute(governor, ids.roof),
      4207,
    );
    await refusedInSimulation(
      201,
      'extra',
      'Queue before voting ends',
      calls.queue(governor, ids.roof),
      4206,
    );

    log('opening four more proposals');
    const chairs = await tx(
      'propose payment: chairs',
      calls.proposePayment(governor, {
        proposer: m2.publicKey(),
        recipient: recipient.publicKey(),
        amount: units(250_000),
        reason: 'Compra de sillas nuevas para la sede',
      }),
      m2,
    );
    ids.chairs = decodeProposalId(chairs.returnValue);
    const join = await tx(
      'propose add member',
      calls.proposeAddMember(governor, {
        proposer: m3.publicKey(),
        member: candidate.publicKey(),
        reason: 'Incorporar a una vecina nueva del pasaje',
      }),
      m3,
    );
    ids.join = decodeProposalId(join.returnValue);
    const leave = await tx(
      'propose remove member',
      calls.proposeRemoveMember(governor, {
        proposer: m4.publicKey(),
        member: m5.publicKey(),
        reason: 'Dar de baja a un socio que se mudó de la villa',
      }),
      m4,
    );
    ids.leave = decodeProposalId(leave.returnValue);
    const paving = await tx(
      'propose payment: paving',
      calls.proposePayment(governor, {
        proposer: m5.publicKey(),
        recipient: recipient.publicKey(),
        amount: units(PAVING_PAYMENT),
        reason: 'Pavimentación del pasaje',
      }),
      m5,
    );
    ids.paving = decodeProposalId(paving.returnValue);
    await waitForLedger(net, paving.ledger + 1, 'voting opens');

    log('voting on the other four proposals');
    await castAll([
      [m1, ids.chairs, 'for'],
      [m2, ids.chairs, 'against'],
      [m3, ids.chairs, 'against'],
      [m4, ids.chairs, 'against'],
      [m1, ids.join, 'for'],
      [m2, ids.join, 'for'],
      [m3, ids.join, 'for'],
      [m4, ids.join, 'for'],
      [m1, ids.leave, 'for'],
      [m2, ids.leave, 'for'],
      [m3, ids.leave, 'for'],
      [m5, ids.leave, 'against'],
      [m1, ids.paving, 'for'],
      [m2, ids.paving, 'for'],
      [m3, ids.paving, 'for'],
    ]);

    // --- More rejections ---------------------------------------------
    await refusedInSimulation(
      101,
      'rejection',
      'Pay with no proposal behind it',
      calls.execute(governor, 'ab'.repeat(32)),
      4200,
    );
    // The outsider asks the treasury directly to pay them. The network lets
    // the request be built and then refuses it, on chain.
    await refusedOnChain(
      102,
      'Call the treasury directly',
      await prepare(
        net,
        calls.payDirectly(treasury, { recipient: outsider.publicKey(), amount: units(1000) }),
        { payer: outsider.publicKey() },
      ),
      outsider,
      'unauthorized',
    );
    await refusedInSimulation(
      202,
      'extra',
      'Propose without being a member',
      calls.proposePayment(governor, {
        proposer: outsider.publicKey(),
        recipient: outsider.publicKey(),
        amount: units(1),
        reason: 'Pago a mí mismo',
      }),
      4202,
    );
    await refusedInSimulation(
      203,
      'extra',
      'Delegate a vote to someone else',
      {
        contract: membership,
        method: 'delegate',
        args: [scv.address(m1.publicKey()), scv.address(m2.publicKey())],
        signers: [m1.publicKey()],
      },
      202,
    );
    await refusedInSimulation(
      204,
      'extra',
      'Propose a payment of zero',
      calls.proposePayment(governor, {
        proposer: m1.publicKey(),
        recipient: recipient.publicKey(),
        amount: 0n,
        reason: 'Nada',
      }),
      110,
    );

    // --- 5. Queue ----------------------------------------------------
    proposals = await reader.listProposals(governor, { newestFirst: false });
    const votingEnds = Math.max(...proposals.map((proposal) => proposal.voteEndLedger));
    await waitForLedger(net, votingEnds + 1, 'voting period ends');

    await flow(
      7,
      'A proposal with more votes against is defeated',
      'Defeated (1 for, 3 against)',
      async () => {
        const { state, votes } = await fresh(ids.chairs);
        return {
          observed: `${state} (${votes.for} for, ${votes.against} against)`,
          pass: state === 'Defeated' && votes.for === 1 && votes.against === 3,
        };
      },
    );
    await refusedInSimulation(
      107,
      'rejection',
      'Execute a defeated proposal',
      calls.execute(governor, ids.chairs),
      4207,
    );
    await refusedInSimulation(
      205,
      'extra',
      'Queue a defeated proposal',
      calls.queue(governor, ids.chairs),
      4206,
    );

    let eta = 0;
    await flow(
      5,
      'Queue the payment once it has passed',
      'Queued, waiting period starts',
      async () => {
        const [queued] = await Promise.all([
          tx('queue payment: roof', calls.queue(governor, ids.roof), funder),
          tx('queue add member', calls.queue(governor, ids.join), relayer),
          tx('queue remove member', calls.queue(governor, ids.leave), m1),
          tx('queue payment: paving', calls.queue(governor, ids.paving), m2),
        ]);
        const queuedProposals = await Promise.all(
          [ids.roof, ids.join, ids.leave, ids.paving].map(fresh),
        );
        eta = Math.max(...queuedProposals.map((proposal) => proposal.etaLedger ?? 0));
        const [roof] = queuedProposals;
        return {
          observed: `${roof?.state}, executable from ledger ${roof?.etaLedger}`,
          pass: queuedProposals.every((proposal) => proposal.state === 'Queued'),
          tx: queued.hash,
        };
      },
    );

    await refusedInSimulation(
      106,
      'rejection',
      'Execute before the waiting period is over',
      calls.execute(governor, ids.roof),
      4002,
    );

    // --- 6. Execute --------------------------------------------------
    await waitForLedger(net, eta, 'waiting period ends');

    // Opened now so that it is still open when the new member joins.
    const paint = await tx(
      'propose payment: paint',
      calls.proposePayment(governor, {
        proposer: m3.publicKey(),
        recipient: recipient.publicKey(),
        amount: units(50_000),
        reason: 'Pintura para la multicancha',
      }),
      m3,
    );
    ids.paint = decodeProposalId(paint.returnValue);

    // Built now, while they would still succeed; sent after the payment.
    const secondExecute = await prepare(net, calls.execute(governor, ids.roof), {
      payer: spare2.publicKey(),
    });
    const overdraw = await prepare(net, calls.execute(governor, ids.paving), {
      payer: spare3.publicKey(),
    });

    let paidTx = '';
    await flow(
      6,
      'Execute the payment after the waiting period',
      `recipient receives ${whole(units(ROOF_PAYMENT))} ${ASSET_CODE}`,
      async () => {
        const sent = await tx('execute payment: roof', calls.execute(governor, ids.roof), funder);
        paidTx = sent.hash;
        const [paid, left, state] = await Promise.all([
          reader.tokenBalance(token, recipient.publicKey()),
          reader.treasuryBalance(treasury),
          reader.proposalState(governor, ids.roof),
        ]);
        return {
          observed: `${state}: recipient has ${whole(paid)}, treasury has ${whole(left)} ${ASSET_CODE}`,
          pass:
            state === 'Executed' &&
            paid === units(ROOF_PAYMENT) &&
            left === units(DEPOSIT - ROOF_PAYMENT),
          tx: sent.hash,
        };
      },
    );

    await refusedOnChain(108, 'Execute the same proposal twice', secondExecute, spare2, 4208);
    await refusedOnChain(
      111,
      `Pay ${whole(units(PAVING_PAYMENT))} when the treasury holds ${whole(units(DEPOSIT - ROOF_PAYMENT))}`,
      overdraw,
      spare3,
      300,
    );
    await flow(
      10,
      'A payment that cannot be covered moves nothing',
      `treasury still has ${whole(units(DEPOSIT - ROOF_PAYMENT))} ${ASSET_CODE}`,
      async () => {
        const [left, state] = await Promise.all([
          reader.treasuryBalance(treasury),
          reader.proposalState(governor, ids.paving),
        ]);
        return {
          observed: `treasury has ${whole(left)} ${ASSET_CODE}; the proposal stays ${state}`,
          pass: left === units(DEPOSIT - ROOF_PAYMENT) && state === 'Queued',
        };
      },
    );

    // Membership changes go one per ledger: each one moves the member list,
    // and a transaction prepared before the other landed would no longer fit.
    let joinedLedger = 0;
    await flow(8, 'Add a member by vote', 'the candidate is a member', async () => {
      const sent = await tx('execute add member', calls.execute(governor, ids.join), relayer);
      joinedLedger = sent.ledger;
      const isMember = await reader.isMember(membership, candidate.publicKey());
      const state = await reader.proposalState(governor, ids.join);
      return {
        observed: `${state}: candidate ${isMember ? 'is' : 'is not'} a member`,
        pass: isMember && state === 'Executed',
        tx: sent.hash,
      };
    });
    await refusedInSimulation(
      109,
      'rejection',
      'New member votes on a proposal opened before they joined',
      calls.castVote(governor, {
        voter: candidate.publicKey(),
        proposalId: ids.paint,
        support: 'for',
      }),
      112,
    );
    await flow(9, 'Remove a member by vote', 'member 5 is no longer a member', async () => {
      const sent = await tx('execute remove member', calls.execute(governor, ids.leave), m1);
      const isMember = await reader.isMember(membership, m5.publicKey());
      const { memberCount } = await reader.getAssembly(governor);
      return {
        observed: `member 5 ${isMember ? 'is still' : 'is no longer'} a member; ${memberCount} members`,
        pass: !isMember && memberCount === 5,
        tx: sent.hash,
      };
    });

    // --- A later proposal ---------------------------------------------
    await waitForLedger(net, joinedLedger + 1, 'the new member can propose');
    await flow(
      11,
      'The new member proposes and votes on a later proposal',
      'proposal created, 1 vote for',
      async () => {
        const proposed = await tx(
          'propose payment: garden',
          calls.proposePayment(governor, {
            proposer: candidate.publicKey(),
            recipient: recipient.publicKey(),
            amount: units(30_000),
            reason: 'Plantas para la plaza',
          }),
          candidate,
        );
        ids.garden = decodeProposalId(proposed.returnValue);
        await waitForLedger(net, proposed.ledger + 1, 'voting opens');
        const vote = await tx(
          'vote for on "garden" by the new member',
          calls.castVote(governor, {
            voter: candidate.publicKey(),
            proposalId: ids.garden,
            support: 'for',
          }),
          candidate,
        );
        const proposal = await fresh(ids.garden);
        return {
          observed: `proposal ${proposal.number} ${proposal.state}, ${proposal.votes.for} vote for`,
          pass: proposal.votes.for === 1 && proposal.membersAtSnapshot === 5,
          tx: vote.hash,
        };
      },
    );
    await refusedInSimulation(
      110,
      'rejection',
      'Removed member votes on a later proposal',
      calls.castVote(governor, { voter: m5.publicKey(), proposalId: ids.garden, support: 'for' }),
      112,
    );
    await refusedInSimulation(
      206,
      'extra',
      'Removed member opens a proposal',
      calls.proposePayment(governor, {
        proposer: m5.publicKey(),
        recipient: m5.publicKey(),
        amount: units(1),
        reason: 'Devolución',
      }),
      4202,
    );

    // --- 12. Read everything back ------------------------------------
    await flow(
      12,
      'Read the proposal list back from the contract',
      '7 proposals: 3 Executed, 1 Defeated, 1 Queued, 2 not voted yet',
      async () => {
        proposals = await reader.listProposals(governor, { newestFirst: false });
        const state = (id: string) => proposals.find((proposal) => proposal.id === id)?.state;
        const count = (wanted: Proposal['state']) =>
          proposals.filter((proposal) => proposal.state === wanted).length;
        const assembly = await reader.getAssembly(governor);
        const roof = await reader.withTransactions(assembly, await fresh(ids.roof));
        proposals = proposals.map((proposal) => (proposal.id === roof.id ? roof : proposal));
        // The two proposals nobody finished voting on are Active while their
        // voting period runs and Defeated once it ends without quorum.
        const open = [state(ids.paint), state(ids.garden)];
        return {
          observed: `${proposals.length} proposals: ${count('Executed')} Executed, ${count('Defeated') - open.filter((s) => s === 'Defeated').length} Defeated, ${count('Queued')} Queued, ${open.length} not voted yet`,
          pass:
            proposals.length === 7 &&
            [ids.roof, ids.join, ids.leave].every((id) => state(id) === 'Executed') &&
            state(ids.chairs) === 'Defeated' &&
            state(ids.paving) === 'Queued' &&
            open.every((s) => s === 'Active' || s === 'Defeated') &&
            roof.executedTx === paidTx &&
            roof.createdTx !== undefined &&
            roof.queuedTx !== undefined,
          evidence: 'read',
        };
      },
    );
  } catch (error) {
    if (!(error instanceof FlowAborted)) {
      report.add({
        order: 999,
        group: 'flow',
        check: 'Run to the end',
        expected: 'no unexpected error',
        observed: `error: ${seenRejection(error).text}`,
        pass: false,
        evidence: 'transaction',
        link: governor ? contractLink(net, governor) : net.explorer,
      });
    }
  }

  result.checks = report.sorted();
  result.run = {
    result:
      result.checks.every((check) => check.pass) && result.checks.length > 0 ? 'PASS' : 'FAIL',
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    durationSeconds: Math.round((Date.now() - startedAt.getTime()) / 1000),
    network: {
      name: 'testnet',
      rpcUrl: net.rpcUrl,
      networkPassphrase: net.networkPassphrase,
      explorer: net.explorer,
    },
    contracts: {
      factory: options.factory ?? result.deployed?.factory.contractId,
      governor,
      membership,
      treasury,
      token: result.token.contractId,
    },
    token: {
      code: ASSET_CODE,
      issuer: issuer.publicKey(),
      decimals: DECIMALS,
      note: 'Test token issued by this run. It has no value.',
    },
    rules: {
      ...RULES,
      votingPeriodSeconds: RULES.votingPeriodLedgers * 5,
      executionDelaySeconds: RULES.executionDelayLedgers * 5,
    },
    accounts: {
      members: members.map((member) => member.publicKey()),
      candidate: candidate.publicKey(),
      recipient: recipient.publicKey(),
      outsider: outsider.publicKey(),
      feePayers: [funder, relayer, ...spares].map((keypair) => keypair.publicKey()),
    },
    checks: result.checks,
    proposals,
    transactions,
  };
  return result;
}
