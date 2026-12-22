//! Governor of an assembly.
//!
//! Members propose, vote, and after a waiting period anyone can trigger the
//! approved action. The proposal lifecycle, the vote counting and the proposal
//! identifiers come from the OpenZeppelin `governor` module; the waiting period
//! is enforced by the OpenZeppelin `timelock` module; voting power is read
//! from the membership contract through the OpenZeppelin `Votes` interface.
//!
//! What this contract adds on top of the library:
//!
//! - **Typed proposals only.** The library's `propose` accepts any target,
//!   function and arguments. It is not exposed. The three `propose_*` entry
//!   points build the call themselves, so a proposal can only pay from the
//!   treasury, add a member or remove a member.
//! - **One member, one vote.** Voting power is membership at the ledger the
//!   proposal was created. An address with no power at that ledger is rejected
//!   instead of being recorded as a vote of weight zero.
//! - **Quorum as turnout.** Quorum is a share of the members at the snapshot,
//!   and every vote cast counts towards it (for, against and abstain).
//! - **A proposal list kept in storage**, because RPC nodes only keep a few
//!   days of events.
//!
//! Nothing here can be changed after creation: there is no admin, no setter
//! and no upgrade function.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error, token,
    vec, Address, BytesN, Env, IntoVal, String, Symbol, Val, Vec,
};
use stellar_governance::{
    governor::{self as oz_governor, GovernorError, ProposalState},
    timelock::{self as oz_timelock, Operation},
    votes::VotesClient,
};

#[cfg(test)]
mod test;

const DAY_IN_LEDGERS: u32 = 17_280;
/// Storage entries are extended to this many ledgers (about 30 days).
pub const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;
/// Entries are extended once their remaining life drops below this.
pub const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

/// Longest voting period and longest execution delay accepted (about 30 days).
pub const MAX_PERIOD: u32 = 30 * DAY_IN_LEDGERS;
/// Quorum is expressed in basis points of the members at the snapshot.
pub const BPS: u32 = 10_000;
/// Longest assembly name, in bytes.
pub const MAX_NAME_LEN: u32 = 64;
/// Longest proposal reason, in bytes.
pub const MAX_REASON_LEN: u32 = 500;
/// Largest page returned by [`AssemblyGovernor::proposals`].
pub const MAX_PAGE: u32 = 20;

/// Vote values accepted by [`AssemblyGovernor::cast_vote`].
pub use stellar_governance::governor::{VOTE_ABSTAIN, VOTE_AGAINST, VOTE_FOR};

/// Version reported by [`AssemblyGovernor::version`].
const VERSION: &str = "1.0.0";
/// Voting opens on the ledger after the proposal is created.
const VOTING_DELAY: u32 = 0;
/// Any member can propose.
const PROPOSAL_THRESHOLD: u128 = 1;
/// Room for the `#<number> ` prefix of a description: `#`, ten digits, a space.
const PREFIX_MAX: usize = 12;

/// Rejections raised by this contract. The library modules raise their own
/// codes as well: governor 4200-4223, timelock 4000-4006, votes 4100-4104.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AssemblyError {
    /// Quorum must be between 1 and 10000 basis points.
    InvalidQuorum = 100,
    /// The execution delay must be between 1 and [`MAX_PERIOD`] ledgers.
    InvalidExecutionDelay = 101,
    /// The voting period must be between 1 and [`MAX_PERIOD`] ledgers.
    InvalidVotingPeriod = 102,
    /// The name must be between 1 and [`MAX_NAME_LEN`] bytes.
    InvalidName = 103,
    /// The amount must be greater than zero.
    InvalidAmount = 110,
    /// The reason is longer than [`MAX_REASON_LEN`] bytes.
    ReasonTooLong = 111,
    /// The voter was not a member when the proposal was created.
    NotMemberAtSnapshot = 112,
    /// The address proposed for admission is already a member.
    AlreadyMember = 200,
    /// The address proposed for removal is not a member.
    NotMember = 201,
}

/// What a proposal does when it is executed. There are no other kinds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Action {
    /// Pay `amount` of the assembly token from the treasury to `recipient`.
    Payment(Address, i128),
    /// Admit a member.
    AddMember(Address),
    /// Remove a member.
    RemoveMember(Address),
}

/// Assembly settings and live figures, in one read.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssemblyInfo {
    pub name: String,
    pub governor: Address,
    pub membership: Address,
    pub treasury: Address,
    pub token: Address,
    pub voting_period: u32,
    pub quorum_bps: u32,
    pub execution_delay: u32,
    pub member_count: u32,
    pub treasury_balance: i128,
    pub proposal_count: u32,
}

/// Everything known about one proposal.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProposalView {
    pub id: BytesN<32>,
    /// Sequential number inside the assembly, starting at 1.
    pub number: u32,
    pub action: Action,
    pub proposer: Address,
    pub reason: String,
    pub state: ProposalState,
    pub votes_for: u32,
    pub votes_against: u32,
    pub votes_abstain: u32,
    /// First ledger in which votes are accepted.
    pub vote_start: u32,
    /// Last ledger in which votes are accepted.
    pub vote_end: u32,
    /// Members at the snapshot ledger. While that ledger is still open (the
    /// ledger the proposal was created in) this is the current head count.
    pub members_at_snapshot: u32,
    /// Votes needed for quorum, from `members_at_snapshot`.
    pub quorum_votes: u32,
    /// First ledger in which the proposal can be executed. Zero until queued.
    pub eta: u32,
    pub created_ledger: u32,
    /// Zero until executed.
    pub executed_ledger: u32,
}

#[contracttype]
#[derive(Clone)]
struct Config {
    membership: Address,
    treasury: Address,
    token: Address,
    quorum_bps: u32,
}

/// What this contract stores per proposal, next to the library's own entry.
#[contracttype]
#[derive(Clone)]
struct Record {
    number: u32,
    action: Action,
    reason: String,
    /// keccak256 of the numbered description, as the library hashes it.
    description_hash: BytesN<32>,
    created_ledger: u32,
    eta: u32,
    executed_ledger: u32,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    ProposalCount,
    Record(BytesN<32>),
    IdByNumber(u32),
}

/// The part of the membership contract used here besides `Votes`.
#[contractclient(name = "MembershipClient")]
pub trait MembershipInterface {
    fn is_member(e: Env, account: Address) -> bool;
}

#[contract]
pub struct AssemblyGovernor;

#[contractimpl]
impl AssemblyGovernor {
    /// Sets the assembly rules. They cannot be changed afterwards.
    ///
    /// * `voting_period` - ledgers during which votes are accepted.
    /// * `quorum_bps` - share of the members that must vote, in basis points.
    /// * `execution_delay` - ledgers between queueing and execution.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        e: &Env,
        name: String,
        membership: Address,
        treasury: Address,
        token: Address,
        voting_period: u32,
        quorum_bps: u32,
        execution_delay: u32,
    ) {
        if name.is_empty() || name.len() > MAX_NAME_LEN {
            panic_with_error!(e, AssemblyError::InvalidName);
        }
        if voting_period == 0 || voting_period > MAX_PERIOD {
            panic_with_error!(e, AssemblyError::InvalidVotingPeriod);
        }
        if quorum_bps == 0 || quorum_bps > BPS {
            panic_with_error!(e, AssemblyError::InvalidQuorum);
        }
        if execution_delay == 0 || execution_delay > MAX_PERIOD {
            panic_with_error!(e, AssemblyError::InvalidExecutionDelay);
        }

        oz_governor::set_name(e, name);
        oz_governor::set_version(e, String::from_str(e, VERSION));
        oz_governor::set_token_contract(e, &membership);
        oz_governor::set_voting_delay(e, VOTING_DELAY);
        oz_governor::set_voting_period(e, voting_period);
        oz_governor::set_proposal_threshold(e, PROPOSAL_THRESHOLD);
        oz_timelock::set_min_delay(e, execution_delay);

        let config = Config { membership, treasury, token, quorum_bps };
        e.storage().instance().set(&DataKey::Config, &config);
        e.storage().instance().set(&DataKey::ProposalCount, &0u32);
    }

    // ---------------------------------------------------------------- write

    /// Proposes paying `amount` from the treasury to `recipient`.
    ///
    /// The proposer must have been a member on the previous ledger.
    pub fn propose_payment(
        e: &Env,
        proposer: Address,
        recipient: Address,
        amount: i128,
        reason: String,
    ) -> BytesN<32> {
        if amount <= 0 {
            panic_with_error!(e, AssemblyError::InvalidAmount);
        }
        create(e, &proposer, Action::Payment(recipient, amount), reason)
    }

    /// Proposes admitting `member`.
    pub fn propose_add_member(
        e: &Env,
        proposer: Address,
        member: Address,
        reason: String,
    ) -> BytesN<32> {
        if membership(e).is_member(&member) {
            panic_with_error!(e, AssemblyError::AlreadyMember);
        }
        create(e, &proposer, Action::AddMember(member), reason)
    }

    /// Proposes removing `member`.
    pub fn propose_remove_member(
        e: &Env,
        proposer: Address,
        member: Address,
        reason: String,
    ) -> BytesN<32> {
        if !membership(e).is_member(&member) {
            panic_with_error!(e, AssemblyError::NotMember);
        }
        create(e, &proposer, Action::RemoveMember(member), reason)
    }

    /// Casts one vote. `support` is 0 against, 1 for, 2 abstain.
    ///
    /// The voter must have been a member at the proposal's snapshot ledger.
    pub fn cast_vote(e: &Env, voter: Address, proposal_id: BytesN<32>, support: u32) {
        voter.require_auth();
        let config = config(e);
        let quorum = quorum_for_library(e, &config, &proposal_id);
        // Rejects unless the proposal exists and voting is open.
        let snapshot = oz_governor::check_proposal_state(e, &proposal_id, quorum);
        let weight = votes(e, &config).get_votes_at_checkpoint(&voter, &snapshot);
        if weight == 0 {
            panic_with_error!(e, AssemblyError::NotMemberAtSnapshot);
        }
        // Rejects a second vote and an unknown `support` value.
        oz_governor::count_vote(e, &proposal_id, &voter, support, weight);
        // Reading the receipt extends its lifetime.
        oz_governor::has_voted(e, &proposal_id, &voter);
        oz_governor::emit_vote_cast(
            e,
            &voter,
            &proposal_id,
            support,
            weight,
            &String::from_str(e, ""),
        );
        extend_instance(e);
    }

    /// Starts the waiting period of a proposal that passed its vote. Anyone
    /// can call it. Returns the first ledger in which it can be executed.
    pub fn queue(e: &Env, proposal_id: BytesN<32>) -> u32 {
        let config = config(e);
        let mut record = record(e, &proposal_id);
        let (target, function, args) = call_for(e, &config, &record.action);
        let quorum = quorum_for_library(e, &config, &proposal_id);
        let delay = oz_timelock::get_min_delay(e);
        let eta = e.ledger().sequence().saturating_add(delay);

        // Rejects unless the proposal succeeded, then marks it as queued.
        oz_governor::queue(
            e,
            vec![e, target.clone()],
            vec![e, function.clone()],
            vec![e, args.clone()],
            &record.description_hash,
            eta,
            quorum,
        );
        // Records the ledger from which the action may run.
        oz_timelock::schedule_operation(
            e,
            &operation(e, &proposal_id, target, function, args),
            delay,
        );

        record.eta = eta;
        save_record(e, &proposal_id, &record);
        extend_instance(e);
        eta
    }

    /// Runs the action of a queued proposal once its waiting period is over.
    /// Anyone can call it.
    pub fn execute(e: &Env, proposal_id: BytesN<32>) {
        let config = config(e);
        let mut record = record(e, &proposal_id);
        let (target, function, args) = call_for(e, &config, &record.action);
        let quorum = quorum_for_library(e, &config, &proposal_id);

        // Name the reason when the proposal is not waiting for execution.
        match oz_governor::get_proposal_state(e, &proposal_id, quorum) {
            ProposalState::Queued => {}
            ProposalState::Executed => {
                panic_with_error!(e, GovernorError::ProposalAlreadyExecuted)
            }
            _ => panic_with_error!(e, GovernorError::ProposalNotQueued),
        }
        // Rejects until the waiting period is over, then marks the operation done.
        oz_timelock::set_execute_operation(
            e,
            &operation(e, &proposal_id, target.clone(), function.clone(), args.clone()),
        );
        // Calls the target and marks the proposal as executed. If the call
        // fails, the whole transaction is rolled back and the proposal stays
        // queued.
        oz_governor::execute(
            e,
            vec![e, target],
            vec![e, function],
            vec![e, args],
            &record.description_hash,
            true,
            quorum,
        );

        record.executed_ledger = e.ledger().sequence();
        save_record(e, &proposal_id, &record);
        extend_instance(e);
    }

    /// Keeps the governor alive. Anyone can call it.
    pub fn extend_ttl(e: &Env) {
        extend_instance(e);
    }

    // ----------------------------------------------------------------- read

    /// Settings, addresses, head count and treasury balance.
    pub fn info(e: &Env) -> AssemblyInfo {
        let config = config(e);
        AssemblyInfo {
            name: oz_governor::get_name(e),
            governor: e.current_contract_address(),
            member_count: votes(e, &config).get_total_supply() as u32,
            treasury_balance: token::TokenClient::new(e, &config.token).balance(&config.treasury),
            membership: config.membership,
            treasury: config.treasury,
            token: config.token,
            voting_period: oz_governor::get_voting_period(e),
            quorum_bps: config.quorum_bps,
            execution_delay: oz_timelock::get_min_delay(e),
            proposal_count: proposal_count(e),
        }
    }

    /// Number of proposals ever created.
    pub fn proposal_count(e: &Env) -> u32 {
        proposal_count(e)
    }

    /// One proposal by identifier.
    pub fn proposal(e: &Env, proposal_id: BytesN<32>) -> ProposalView {
        view(e, &config(e), &proposal_id)
    }

    /// Proposals by number, ascending, starting at `start` (the first proposal
    /// is number 1). `limit` is at most [`MAX_PAGE`].
    pub fn proposals(e: &Env, start: u32, limit: u32) -> Vec<ProposalView> {
        let config = config(e);
        let first = start.max(1);
        let last = first.saturating_add(limit.min(MAX_PAGE)).min(proposal_count(e) + 1);
        let mut page = Vec::new(e);
        for number in first..last {
            let key = DataKey::IdByNumber(number);
            let id: BytesN<32> = e.storage().persistent().get(&key).expect("numbers are dense");
            e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            page.push_back(view(e, &config, &id));
        }
        page
    }

    /// Current state of a proposal.
    pub fn proposal_state(e: &Env, proposal_id: BytesN<32>) -> ProposalState {
        let quorum = quorum_for_library(e, &config(e), &proposal_id);
        oz_governor::get_proposal_state(e, &proposal_id, quorum)
    }

    /// Whether `account` has voted on a proposal.
    pub fn has_voted(e: &Env, proposal_id: BytesN<32>, account: Address) -> bool {
        oz_governor::has_voted(e, &proposal_id, &account)
    }

    /// Version of this contract.
    pub fn version(e: &Env) -> String {
        oz_governor::get_version(e)
    }
}

// ------------------------------------------------------------------ internals

fn config(e: &Env) -> Config {
    e.storage().instance().get(&DataKey::Config).expect("constructor sets the config")
}

fn proposal_count(e: &Env) -> u32 {
    e.storage().instance().get(&DataKey::ProposalCount).unwrap_or(0)
}

fn membership<'a>(e: &Env) -> MembershipClient<'a> {
    MembershipClient::new(e, &config(e).membership)
}

fn votes<'a>(e: &Env, config: &Config) -> VotesClient<'a> {
    VotesClient::new(e, &config.membership)
}

fn extend_instance(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn record(e: &Env, proposal_id: &BytesN<32>) -> Record {
    let key = DataKey::Record(proposal_id.clone());
    let record: Record = e
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| panic_with_error!(e, GovernorError::ProposalNotFound));
    e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    record
}

fn save_record(e: &Env, proposal_id: &BytesN<32>, record: &Record) {
    let key = DataKey::Record(proposal_id.clone());
    e.storage().persistent().set(&key, record);
    e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// The only place where an on-chain call is built from a proposal.
fn call_for(e: &Env, config: &Config, action: &Action) -> (Address, Symbol, Vec<Val>) {
    match action {
        Action::Payment(recipient, amount) => (
            config.treasury.clone(),
            Symbol::new(e, "pay"),
            vec![e, recipient.into_val(e), amount.into_val(e)],
        ),
        Action::AddMember(member) => {
            (config.membership.clone(), Symbol::new(e, "add_member"), vec![e, member.into_val(e)])
        }
        Action::RemoveMember(member) => (
            config.membership.clone(),
            Symbol::new(e, "remove_member"),
            vec![e, member.into_val(e)],
        ),
    }
}

/// The timelock operation of a proposal. The proposal identifier is the salt,
/// so two proposals with the same action never share an operation.
fn operation(
    e: &Env,
    proposal_id: &BytesN<32>,
    target: Address,
    function: Symbol,
    args: Vec<Val>,
) -> Operation {
    Operation {
        target,
        function,
        args,
        predecessor: BytesN::from_array(e, &[0u8; 32]),
        salt: proposal_id.clone(),
    }
}

fn create(e: &Env, proposer: &Address, action: Action, reason: String) -> BytesN<32> {
    proposer.require_auth();
    if reason.len() > MAX_REASON_LEN {
        panic_with_error!(e, AssemblyError::ReasonTooLong);
    }
    let config = config(e);
    let number = proposal_count(e) + 1;
    let (target, function, args) = call_for(e, &config, &action);
    let description = numbered_description(e, number, &reason);
    let description_hash = e.crypto().keccak256(&description.to_bytes()).to_bytes();

    // Rejects a proposer with no voting power on the previous ledger, then
    // stores the proposal and its voting window.
    let proposal_id = oz_governor::propose(
        e,
        vec![e, target],
        vec![e, function],
        vec![e, args],
        description,
        proposer,
    );

    let record = Record {
        number,
        action,
        reason,
        description_hash,
        created_ledger: e.ledger().sequence(),
        eta: 0,
        executed_ledger: 0,
    };
    save_record(e, &proposal_id, &record);
    let number_key = DataKey::IdByNumber(number);
    e.storage().persistent().set(&number_key, &proposal_id);
    e.storage().persistent().extend_ttl(&number_key, TTL_THRESHOLD, TTL_EXTEND_TO);
    e.storage().instance().set(&DataKey::ProposalCount, &number);
    // Reading the library entry extends its lifetime.
    oz_governor::get_proposal_core(e, &proposal_id);
    extend_instance(e);
    proposal_id
}

/// Builds `#<number> <reason>`. The number makes every description unique, so
/// the same payment can be proposed again later without clashing with the
/// identifier of an earlier proposal.
fn numbered_description(e: &Env, number: u32, reason: &String) -> String {
    let mut buffer = [0u8; PREFIX_MAX + MAX_REASON_LEN as usize];
    let mut digits = [0u8; 10];
    let mut digit_count = 0;
    let mut rest = number;
    loop {
        digits[digit_count] = b'0' + (rest % 10) as u8;
        digit_count += 1;
        rest /= 10;
        if rest == 0 {
            break;
        }
    }
    buffer[0] = b'#';
    let mut position = 1;
    for digit in digits[..digit_count].iter().rev() {
        buffer[position] = *digit;
        position += 1;
    }
    buffer[position] = b' ';
    position += 1;

    let end = position + reason.len() as usize;
    reason.copy_into_slice(&mut buffer[position..end]);
    String::from_bytes(e, &buffer[..end])
}

/// Members at a ledger, or `None` while that ledger has not closed yet.
fn members_at(e: &Env, config: &Config, ledger: u32) -> Option<u128> {
    if ledger >= e.ledger().sequence() {
        return None;
    }
    Some(votes(e, config).get_total_supply_at_checkpoint(&ledger))
}

/// Votes needed for quorum: the share of the members, rounded up, at least 1.
fn quorum_votes(members: u128, quorum_bps: u32) -> u128 {
    (members * quorum_bps as u128).div_ceil(BPS as u128).max(1)
}

/// The quorum value handed to the library.
///
/// The library compares it with `for + abstain`. Here quorum means turnout, so
/// votes against must count too: comparing `for + abstain` with
/// `required - against` is the same as comparing all votes with `required`.
/// While the snapshot ledger is still open the quorum is unknown and
/// unreachable, as the library asks for.
fn quorum_for_library(e: &Env, config: &Config, proposal_id: &BytesN<32>) -> u128 {
    let snapshot = oz_governor::get_proposal_snapshot(e, proposal_id);
    match members_at(e, config, snapshot) {
        None => u128::MAX,
        Some(members) => {
            let against = oz_governor::get_proposal_vote_counts(e, proposal_id).against_votes;
            quorum_votes(members, config.quorum_bps).saturating_sub(against)
        }
    }
}

fn view(e: &Env, config: &Config, proposal_id: &BytesN<32>) -> ProposalView {
    let record = record(e, proposal_id);
    let core = oz_governor::get_proposal_core(e, proposal_id);
    let counts = oz_governor::get_proposal_vote_counts(e, proposal_id);
    // The snapshot is final once its ledger has closed. Until then the view
    // shows the head count so far; the state stays pending regardless.
    let members = members_at(e, config, core.vote_snapshot)
        .unwrap_or_else(|| votes(e, config).get_total_supply());
    let quorum = quorum_for_library(e, config, proposal_id);
    ProposalView {
        id: proposal_id.clone(),
        number: record.number,
        action: record.action,
        proposer: core.proposer,
        reason: record.reason,
        state: oz_governor::get_proposal_state(e, proposal_id, quorum),
        votes_for: counts.for_votes as u32,
        votes_against: counts.against_votes as u32,
        votes_abstain: counts.abstain_votes as u32,
        vote_start: core.vote_snapshot + 1,
        vote_end: core.vote_end,
        members_at_snapshot: members as u32,
        quorum_votes: quorum_votes(members, config.quorum_bps) as u32,
        eta: record.eta,
        created_ledger: record.created_ledger,
        executed_ledger: record.executed_ledger,
    }
}
