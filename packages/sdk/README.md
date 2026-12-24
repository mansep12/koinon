# assembly-sdk

TypeScript client for the community treasury contracts in [`contracts/`](../../contracts).

- **Reads** go over Stellar RPC as simulated calls. No account, key or fee is needed.
- **Writes** are returned as an unsigned `Invocation` (contract, method, arguments, who must
  sign). The SDK never assumes who signs or who pays: a script signs with keypairs, the app
  signs with passkey smart accounts and a sponsor pays.
- **Errors** are typed and carry the contract's stable error code.

It is a workspace package consumed as TypeScript source (`"assembly-sdk": "workspace:*"`).
Its only dependency is `@stellar/stellar-sdk` 17.4.0. It runs in Node 22.13+ and in the
browser.

## Setup

```ts
import { Keypair } from '@stellar/stellar-sdk';
import {
  AssemblyReader,
  calls,
  ContractError,
  decodeProposalId,
  prepare,
  send,
  submit,
  toOperation,
} from 'assembly-sdk';
import deployment from '../../deployments/testnet.json';

const reader = new AssemblyReader({
  rpcUrl: deployment.rpcUrl,
  networkPassphrase: deployment.networkPassphrase,
});
const chain = reader.chain; // { server, networkPassphrase }, used by the write helpers
const { governor } = deployment.showcase;
```

Amounts are `bigint` in the token's smallest unit. Proposal ids are 64 hex characters.
Time is counted in ledgers; a ledger closes about every five seconds.

## Reads

```ts
// The assembly: name, addresses, rules, head count, treasury balance, proposal count.
const assembly = await reader.getAssembly(governor);

// Members.
const members = await reader.listMembers(assembly.membership);
const isMember = await reader.isMember(assembly.membership, 'G...');

// Money.
const balance = await reader.treasuryBalance(assembly.treasury);
const mine = await reader.tokenBalance(assembly.token, 'G...');
const { symbol, decimals } = await reader.tokenInfo(assembly.token);

// Proposals. The list comes from contract storage, so it is complete.
const proposals = await reader.listProposals(governor); // newest first
const proposal = await reader.getProposal(governor, proposals[0].id);
const state = await reader.proposalState(governor, proposal.id); // 'Active', 'Queued', ...
const voted = await reader.hasVoted(governor, proposal.id, 'G...');

// Transaction hashes of a proposal's creation, queueing and execution. They come from
// events, which an RPC node keeps for about seven days; older ones stay undefined.
const linked = await reader.withTransactions(assembly, proposal);

// Assemblies created by the factory.
const count = await reader.assemblyCount(deployment.factory.contractId);
const all = await reader.listAssemblies(deployment.factory.contractId);
const known = await reader.isAssembly(deployment.factory.contractId, governor);

// The current ledger, to compare with proposal.voteEndLedger and proposal.etaLedger.
const { ledger } = await reader.clock();
```

## Writes

Every function in `calls` returns an `Invocation`. Nothing is sent until you send it.

```ts
// Create an assembly. Anyone can; nobody has to sign. No account keeps any power over it.
calls.createAssembly(deployment.factory.contractId, {
  name: 'Junta de Vecinos El Canelo',
  founders: ['G...', 'G...', 'C...'], // at most 25
  token: deployment.token.contractId,
  votingPeriodLedgers: 17280, // one day
  quorumBps: 5000, // half of the members must vote
  executionDelayLedgers: 17280,
});

// Put money in the treasury: a plain token transfer, signed by the sender.
calls.deposit(assembly.token, { from: 'G...', treasury: assembly.treasury, amount: 500_0000000n });

// Proposals. Signed by the proposer, who must have been a member on the previous ledger.
calls.proposePayment(governor, { proposer, recipient, amount: 150_0000000n, reason: 'Techo de la sede' });
calls.proposeAddMember(governor, { proposer, member: 'G...', reason: 'Vecina nueva' });
calls.proposeRemoveMember(governor, { proposer, member: 'G...', reason: 'Se mudó' });

// Vote. Signed by the voter, who must have been a member when the proposal was created.
calls.castVote(governor, { voter, proposalId, support: 'for' }); // 'for' | 'against' | 'abstain'

// After the vote passes, start the waiting period; after it, execute. Anyone can call both.
calls.queue(governor, proposalId);
calls.execute(governor, proposalId);

// Keep a contract's storage alive. Anyone can call it.
calls.extendTtl(governor, 'governor');
calls.extendTtl(assembly.membership, 'membership', { start: 0, limit: 50 });
```

### Would it be rejected?

Ask before requesting a signature. `check` resolves if the call would be accepted now and
throws the typed error if not. Nothing is sent.

```ts
try {
  await reader.check(calls.castVote(governor, { voter, proposalId, support: 'for' }));
} catch (error) {
  if (error instanceof ContractError && error.code === 4216) {
    // already voted
  }
}
```

### Sending with keypairs

```ts
const proposer = Keypair.fromSecret(process.env.MEMBER_SECRET!);
const sent = await send(chain, calls.proposePayment(governor, { /* ... */ }), {
  payer: proposer, // pays the fee
});
const proposalId = decodeProposalId(sent.returnValue);
console.log(sent.hash, sent.ledger);

// The signer and the fee payer can be different accounts.
await send(chain, calls.castVote(governor, { voter: member.publicKey(), proposalId, support: 'for' }), {
  payer: sponsor,
  signers: [member],
});
```

### Sending with any other signer (passkey smart account, sponsor)

`prepare` simulates, has each authorisation entry signed by the function you give for that
address, and returns the transaction for the fee payer to sign. `submit` sends it and waits.

```ts
const invocation = calls.castVote(governor, { voter: smartAccount, proposalId, support: 'for' });

const tx = await prepare(chain, invocation, {
  payer: sponsorAddress,
  signers: {
    // (entry, validUntilLedger) => signed copy of the entry
    [smartAccount]: (entry, validUntilLedger) => signWithPasskey(entry, validUntilLedger),
  },
});
// ...the sponsor signs `tx`, or wraps it in a fee bump...
const result = await submit(chain, tx); // { hash, status, ledger, returnValue?, error? }
```

If your signing stack builds the transaction itself, take only the operation:
`toOperation(invocation)` returns the `InvokeHostFunction` operation, and
`invocation.signers` lists the addresses that must authorise it.

## Errors

| Class | Meaning |
|---|---|
| `ContractError` | A contract rule refused the call. `code` is stable; `errorName` and `message` explain it. |
| `AuthorizationError` | The network refused the call because an authorisation is missing. This is what a direct call to the treasury gets. |
| `ChainError` | Anything else: connection trouble, a transaction that was not included, resource limits. |

```ts
import { ContractError, errorInfo, CONTRACT_ERRORS } from 'assembly-sdk';

try {
  await send(chain, calls.execute(governor, proposalId), { payer });
} catch (error) {
  if (error instanceof ContractError) {
    console.log(error.code, error.errorName, error.message);
    // 4002 DelayNotElapsed: The waiting period is not over yet.
  }
}

errorInfo(300); // { code: 300, name: 'InsufficientBalance', source: 'treasury', message: ... }
```

Codes mean the same thing whichever contract raises them.

| Code | Name | When |
|---|---|---|
| 100 | InvalidQuorum | Creating an assembly: quorum outside 1 to 10000 basis points |
| 101 | InvalidExecutionDelay | Creating an assembly: delay outside 1 to 518400 ledgers |
| 102 | InvalidVotingPeriod | Creating an assembly: voting period outside 1 to 518400 ledgers |
| 103 | InvalidName | Creating an assembly: name empty or longer than 64 bytes |
| 110 | InvalidAmount | Payment amount is zero or negative |
| 111 | ReasonTooLong | Reason longer than 500 bytes |
| 112 | NotMemberAtSnapshot | Voting without having been a member when the proposal was created |
| 200 | AlreadyMember | Adding someone who is a member |
| 201 | NotMember | Removing someone who is not a member |
| 202 | DelegationDisabled | Trying to delegate a vote |
| 203 | NoFounders | Creating an assembly with no founders |
| 204 | TooManyFounders | Creating an assembly with more than 25 founders |
| 205 | LastMember | Removing the last member |
| 300 | InsufficientBalance | Executing a payment larger than the treasury balance |
| 400 | AssemblyNotFound | Asking the factory for an assembly number that does not exist |
| 4002 | DelayNotElapsed | Executing before the waiting period is over |
| 4200 | ProposalNotFound | Unknown proposal id |
| 4202 | ProposerNotMember | Proposing without having been a member on the previous ledger |
| 4205 | VotingNotOpen | Voting before the vote opens or after it closes |
| 4206 | ProposalNotSuccessful | Queueing a proposal that has not passed |
| 4207 | ProposalNotQueued | Executing a proposal that is not queued |
| 4208 | ProposalAlreadyExecuted | Executing twice |
| 4216 | AlreadyVoted | Voting twice |
| 4217 | InvalidVoteType | Vote value other than 0, 1, 2 |

`CONTRACT_ERRORS` has the full list, including the remaining OpenZeppelin library codes
(4000 to 4006, 4100 to 4104, 4200 to 4223) and the Stellar Asset Contract codes (1 to 13)
that a payment can fail with, for example 13 when the recipient has no trustline.

## Things to know

Measured on testnet on 22 Dec 2026.

- **A proposal opens for voting on the ledger after it is created.** In its creation
  ledger its state is `Pending` and a vote gets 4205.
- **One proposal per assembly per ledger.** Each proposal takes the assembly's next number.
  Two proposals prepared at the same moment both take the same number, and the second one
  fails on chain without a contract error. `send` prepares and sends it again by itself;
  with your own signing flow, do the same.
- **A membership change invalidates transactions prepared just before it.** Votes, queues
  and executions read the member count at the proposal's snapshot through a checkpoint
  list; when a member is added or removed that list grows, and a transaction prepared
  before the change no longer declares everything it reads. It fails without a contract
  error and can be sent again.
- **The resource fee is padded.** `prepare` offers three times the simulated resource fee
  (`RESOURCE_FEE_MARGIN`), because the storage rent of a call depends on what landed just
  before it: a vote in the same ledger as another vote on the same proposal needed about
  1.6 times the simulated rent. The unused part is refunded by the network.
- **Recipients that are classic accounts (`G...`) need a trustline** to the treasury's
  token, or the payment fails at execution with token error 13 and the proposal stays
  queued. Smart accounts (`C...`) need nothing.
- **A payment that cannot be covered stays queued.** If the treasury is short at
  execution, the call fails with 300, nothing moves, and it can be executed later.
