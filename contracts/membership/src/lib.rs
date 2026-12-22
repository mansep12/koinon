//! Membership register of an assembly.
//!
//! One member holds exactly one voting unit. There is no transfer function and
//! delegation is disabled, so a vote cannot be sold, lent or sent to somebody
//! else. Voting power is checkpointed per ledger by the OpenZeppelin `votes`
//! module, which lets the governor ask "was this address a member when the
//! proposal was created?".
//!
//! After the founding list, only the governor contract can add or remove a
//! member, and the governor only does it when it executes a proposal.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, Vec,
};
use stellar_governance::votes::{self, Votes, VotesStorageKey};

#[cfg(test)]
mod test;

const DAY_IN_LEDGERS: u32 = 17_280;
/// Storage entries are extended to this many ledgers (about 30 days).
pub const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;
/// Entries are extended once their remaining life drops below this.
pub const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;
/// Largest founding list accepted by the constructor.
pub const MAX_FOUNDERS: u32 = 25;
/// Largest page returned by [`Membership::members`].
pub const MAX_PAGE: u32 = 50;

/// Every member holds exactly this many voting units.
const ONE_VOTE: u128 = 1;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum MembershipError {
    /// The address is already a member.
    AlreadyMember = 200,
    /// The address is not a member.
    NotMember = 201,
    /// Votes cannot be delegated: one member, one vote.
    DelegationDisabled = 202,
    /// An assembly needs at least one founder.
    NoFounders = 203,
    /// The founding list is longer than [`MAX_FOUNDERS`].
    TooManyFounders = 204,
    /// The last member cannot be removed; the treasury would be locked forever.
    LastMember = 205,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    /// The only address allowed to change the register.
    Governor,
    /// Position in the member list -> address.
    Member(u32),
    /// Address -> position in the member list.
    IndexOf(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MemberAdded {
    #[topic]
    pub member: Address,
    pub member_count: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MemberRemoved {
    #[topic]
    pub member: Address,
    pub member_count: u32,
}

#[contract]
pub struct Membership;

#[contractimpl]
impl Membership {
    /// Creates the register with its founding members.
    ///
    /// `governor` is stored once and can never be changed.
    pub fn __constructor(e: &Env, governor: Address, founders: Vec<Address>) {
        if founders.is_empty() {
            panic_with_error!(e, MembershipError::NoFounders);
        }
        if founders.len() > MAX_FOUNDERS {
            panic_with_error!(e, MembershipError::TooManyFounders);
        }
        e.storage().instance().set(&DataKey::Governor, &governor);
        for founder in founders.iter() {
            admit(e, &founder);
        }
    }

    /// Adds a member. Only the governor can call this, while executing a proposal.
    pub fn add_member(e: &Env, member: Address) {
        governor(e).require_auth();
        admit(e, &member);
        extend_instance(e);
    }

    /// Removes a member. Only the governor can call this, while executing a proposal.
    pub fn remove_member(e: &Env, member: Address) {
        governor(e).require_auth();
        expel(e, &member);
        extend_instance(e);
    }

    /// Whether `account` is a member right now.
    pub fn is_member(e: &Env, account: Address) -> bool {
        votes::get_voting_units(e, &account) == ONE_VOTE
    }

    /// Number of members right now.
    pub fn member_count(e: &Env) -> u32 {
        count(e)
    }

    /// Members in list order, `limit` at most [`MAX_PAGE`]. The order changes
    /// when a member is removed (the last entry takes the freed position).
    pub fn members(e: &Env, start: u32, limit: u32) -> Vec<Address> {
        let end = start.saturating_add(limit.min(MAX_PAGE)).min(count(e));
        let mut page = Vec::new(e);
        for index in start..end {
            page.push_back(member_at(e, index));
        }
        page
    }

    /// The governor contract this register obeys.
    pub fn governor(e: &Env) -> Address {
        governor(e)
    }

    /// Keeps the register alive. Anyone can call it; it extends the contract
    /// instance and the entries of the members in the given page.
    pub fn extend_ttl(e: &Env, start: u32, limit: u32) {
        extend_instance(e);
        let end = start.saturating_add(limit.min(MAX_PAGE)).min(count(e));
        for index in start..end {
            extend_member(e, &member_at(e, index), index);
        }
    }
}

/// Voting power interface read by the governor (OpenZeppelin `Votes`).
///
/// All read functions keep their library implementation. `delegate` is the only
/// one replaced: it always fails.
#[contractimpl(contracttrait)]
impl Votes for Membership {
    fn delegate(e: &Env, _account: Address, _delegatee: Address) {
        panic_with_error!(e, MembershipError::DelegationDisabled);
    }
}

fn governor(e: &Env) -> Address {
    e.storage().instance().get(&DataKey::Governor).expect("constructor sets the governor")
}

fn count(e: &Env) -> u32 {
    // One unit per member, so the total supply is the head count.
    votes::get_total_supply(e) as u32
}

fn member_at(e: &Env, index: u32) -> Address {
    e.storage().persistent().get(&DataKey::Member(index)).expect("index below member count")
}

fn admit(e: &Env, member: &Address) {
    if votes::get_voting_units(e, member) != 0 {
        panic_with_error!(e, MembershipError::AlreadyMember);
    }
    let index = count(e);
    e.storage().persistent().set(&DataKey::Member(index), member);
    e.storage().persistent().set(&DataKey::IndexOf(member.clone()), &index);

    // The votes module only counts delegated units, and `votes::delegate`
    // needs the account's signature. A member admitted by a vote has signed
    // nothing, so the self-delegation entry is written here directly. It is
    // the same entry `votes::delegate(member, member)` would write.
    e.storage().persistent().set(&VotesStorageKey::Delegatee(member.clone()), member);
    votes::transfer_voting_units(e, None, Some(member), ONE_VOTE);

    extend_member(e, member, index);
    MemberAdded { member: member.clone(), member_count: index + 1 }.publish(e);
}

fn expel(e: &Env, member: &Address) {
    if votes::get_voting_units(e, member) == 0 {
        panic_with_error!(e, MembershipError::NotMember);
    }
    let last = count(e) - 1;
    if last == 0 {
        panic_with_error!(e, MembershipError::LastMember);
    }

    // Keep the list dense: the last member takes the freed position.
    let index_key = DataKey::IndexOf(member.clone());
    let index: u32 = e.storage().persistent().get(&index_key).expect("members are indexed");
    if index != last {
        let moved = member_at(e, last);
        e.storage().persistent().set(&DataKey::Member(index), &moved);
        e.storage().persistent().set(&DataKey::IndexOf(moved), &index);
    }
    e.storage().persistent().remove(&DataKey::Member(last));
    e.storage().persistent().remove(&index_key);

    // Burns the unit: the member's voting power and the head count both drop
    // by one from this ledger on. Earlier checkpoints are kept.
    votes::transfer_voting_units(e, Some(member), None, ONE_VOTE);
    e.storage().persistent().remove(&VotesStorageKey::Delegatee(member.clone()));

    MemberRemoved { member: member.clone(), member_count: last }.publish(e);
}

fn extend_instance(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Extends every entry that belongs to one member.
fn extend_member(e: &Env, member: &Address, index: u32) {
    let storage = e.storage().persistent();
    storage.extend_ttl(&DataKey::Member(index), TTL_THRESHOLD, TTL_EXTEND_TO);
    storage.extend_ttl(&DataKey::IndexOf(member.clone()), TTL_THRESHOLD, TTL_EXTEND_TO);
    // The votes module extends its own entries whenever they are read.
    votes::get_voting_units(e, member);
    votes::get_delegate(e, member);
    votes::get_votes(e, member);
}
