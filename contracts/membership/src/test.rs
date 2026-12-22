#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    vec, Address, Env, Event as _, IntoVal, InvokeError, Symbol, Val, Vec,
};
use stellar_governance::votes::VotesStorageKey;

use crate::{
    DataKey, MemberAdded, MemberRemoved, Membership, MembershipClient, MembershipError,
    MAX_FOUNDERS, MAX_PAGE, TTL_EXTEND_TO,
};

const START: u32 = 500;

struct Fixture<'a> {
    e: Env,
    governor: Address,
    founders: std::vec::Vec<Address>,
    client: MembershipClient<'a>,
}

fn addresses(e: &Env, count: u32) -> std::vec::Vec<Address> {
    (0..count).map(|_| Address::generate(e)).collect()
}

fn to_vec(e: &Env, list: &[Address]) -> Vec<Address> {
    let mut out = Vec::new(e);
    for address in list {
        out.push_back(address.clone());
    }
    out
}

fn setup(founder_count: u32) -> Fixture<'static> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(START);
    let governor = Address::generate(&e);
    let founders = addresses(&e, founder_count);
    let id = e.register(Membership, (governor.clone(), to_vec(&e, &founders)));
    Fixture { client: MembershipClient::new(&e, &id), e, governor, founders }
}

fn advance(e: &Env, ledgers: u32) {
    e.ledger().set_sequence_number(e.ledger().sequence() + ledgers);
}

/// Error code of a rejected call.
fn code<T, C, E: Into<soroban_sdk::Error>>(
    result: Result<Result<T, C>, Result<E, InvokeError>>,
) -> u32 {
    match result {
        Err(Ok(error)) => error.into().get_code(),
        Err(Err(InvokeError::Contract(code))) => code,
        Err(Err(InvokeError::Abort)) => panic!("rejected without a contract error code"),
        Ok(_) => panic!("the call was accepted"),
    }
}

// ------------------------------------------------------------- founding list

#[test]
fn founders_become_members_with_one_vote_each() {
    let f = setup(5);
    assert_eq!(f.client.member_count(), 5);
    assert_eq!(f.client.get_total_supply(), 5);
    for founder in &f.founders {
        assert!(f.client.is_member(founder));
        assert_eq!(f.client.get_votes(founder), 1);
        assert_eq!(f.client.get_delegate(founder), Some(founder.clone()));
    }
    assert_eq!(f.client.members(&0, &10), to_vec(&f.e, &f.founders));
    assert_eq!(f.client.governor(), f.governor);
}

#[test]
#[should_panic(expected = "Error(Contract, #203)")]
fn an_assembly_needs_a_founder() {
    let e = Env::default();
    e.register(Membership, (Address::generate(&e), Vec::<Address>::new(&e)));
}

#[test]
#[should_panic(expected = "Error(Contract, #204)")]
fn founding_list_is_capped() {
    let e = Env::default();
    let founders = addresses(&e, MAX_FOUNDERS + 1);
    e.register(Membership, (Address::generate(&e), to_vec(&e, &founders)));
}

#[test]
fn the_largest_founding_list_is_accepted() {
    let f = setup(MAX_FOUNDERS);
    assert_eq!(f.client.member_count(), MAX_FOUNDERS);
}

#[test]
#[should_panic(expected = "Error(Contract, #200)")]
fn a_founder_cannot_be_listed_twice() {
    let e = Env::default();
    let founder = Address::generate(&e);
    e.register(Membership, (Address::generate(&e), vec![&e, founder.clone(), founder]));
}

// ------------------------------------------------------------------- adding

#[test]
fn governor_adds_a_member() {
    let f = setup(3);
    let newcomer = Address::generate(&f.e);
    assert!(!f.client.is_member(&newcomer));

    f.client.add_member(&newcomer);

    assert!(f.client.is_member(&newcomer));
    assert_eq!(f.client.member_count(), 4);
    assert_eq!(f.client.get_votes(&newcomer), 1);
    assert_eq!(f.client.members(&3, &1), vec![&f.e, newcomer]);
}

#[test]
fn adding_requires_the_governor_and_nobody_else() {
    let f = setup(3);
    let newcomer = Address::generate(&f.e);
    f.client.add_member(&newcomer);
    // The only authorisation requested is the governor's.
    let auths = f.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, f.governor);
}

#[test]
fn adding_without_the_governor_is_rejected() {
    let f = setup(3);
    let newcomer = Address::generate(&f.e);

    // Nobody signs.
    f.e.set_auths(&[]);
    assert!(f.client.try_add_member(&newcomer).is_err());

    // A member signs the very same call. It is not the governor, so it fails.
    let member = &f.founders[0];
    let result = f
        .client
        .mock_auths(&[MockAuth {
            address: member,
            invoke: &MockAuthInvoke {
                contract: &f.client.address,
                fn_name: "add_member",
                args: (newcomer.clone(),).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .try_add_member(&newcomer);
    assert!(result.is_err());
    assert!(!f.client.is_member(&newcomer));
    assert_eq!(f.client.member_count(), 3);
}

#[test]
fn adding_an_existing_member_is_rejected() {
    let f = setup(3);
    let result = f.client.try_add_member(&f.founders[1]);
    assert_eq!(code(result), MembershipError::AlreadyMember as u32);
    assert_eq!(MembershipError::AlreadyMember as u32, 200);
    assert_eq!(f.client.member_count(), 3);
}

// ----------------------------------------------------------------- removing

#[test]
fn governor_removes_a_member() {
    let f = setup(4);
    let leaving = f.founders[1].clone();

    f.client.remove_member(&leaving);

    assert!(!f.client.is_member(&leaving));
    assert_eq!(f.client.member_count(), 3);
    assert_eq!(f.client.get_votes(&leaving), 0);
    assert_eq!(f.client.get_delegate(&leaving), None);
    // The last member took the freed position; nobody else moved.
    assert_eq!(
        f.client.members(&0, &10),
        vec![&f.e, f.founders[0].clone(), f.founders[3].clone(), f.founders[2].clone()]
    );
}

#[test]
fn removing_the_member_at_the_end_of_the_list_moves_nobody() {
    let f = setup(3);
    f.client.remove_member(&f.founders[2]);
    assert_eq!(f.client.members(&0, &10), to_vec(&f.e, &f.founders[..2]));
}

#[test]
fn list_stays_consistent_through_many_changes() {
    let f = setup(6);
    let mut expected: std::vec::Vec<Address> = f.founders.clone();
    for round in 0..6usize {
        advance(&f.e, 1);
        let leaving = expected[round % expected.len()].clone();
        f.client.remove_member(&leaving);
        expected.retain(|a| a != &leaving);
        let joining = Address::generate(&f.e);
        f.client.add_member(&joining);
        expected.push(joining);

        let listed = f.client.members(&0, &MAX_PAGE);
        assert_eq!(listed.len() as usize, expected.len());
        for member in &expected {
            assert!(listed.contains(member));
            assert!(f.client.is_member(member));
        }
        assert!(!f.client.is_member(&leaving));
        assert_eq!(f.client.member_count() as usize, expected.len());
    }
}

#[test]
fn removing_without_the_governor_is_rejected() {
    let f = setup(3);
    f.e.set_auths(&[]);
    assert!(f.client.try_remove_member(&f.founders[0]).is_err());
    assert!(f.client.is_member(&f.founders[0]));
}

#[test]
fn removing_a_stranger_is_rejected() {
    let f = setup(3);
    let result = f.client.try_remove_member(&Address::generate(&f.e));
    assert_eq!(code(result), MembershipError::NotMember as u32);
    assert_eq!(MembershipError::NotMember as u32, 201);
}

#[test]
fn the_last_member_cannot_be_removed() {
    let f = setup(2);
    f.client.remove_member(&f.founders[0]);
    let result = f.client.try_remove_member(&f.founders[1]);
    assert_eq!(code(result), MembershipError::LastMember as u32);
    assert_eq!(MembershipError::LastMember as u32, 205);
    assert_eq!(f.client.member_count(), 1);
}

#[test]
fn a_removed_member_can_be_admitted_again() {
    let f = setup(3);
    let member = f.founders[0].clone();
    advance(&f.e, 1);
    f.client.remove_member(&member);
    advance(&f.e, 1);
    f.client.add_member(&member);

    assert!(f.client.is_member(&member));
    assert_eq!(f.client.get_votes(&member), 1);
    assert_eq!(f.client.member_count(), 3);
    // History is kept: in, out, in.
    advance(&f.e, 1);
    assert_eq!(f.client.get_votes_at_checkpoint(&member, &START), 1);
    assert_eq!(f.client.get_votes_at_checkpoint(&member, &(START + 1)), 0);
    assert_eq!(f.client.get_votes_at_checkpoint(&member, &(START + 2)), 1);
}

// ------------------------------------------------ one member, one vote, fixed

#[test]
fn a_vote_cannot_be_delegated() {
    let f = setup(3);
    let result = f.client.try_delegate(&f.founders[0], &f.founders[1]);
    assert_eq!(code(result), MembershipError::DelegationDisabled as u32);
    assert_eq!(f.client.get_votes(&f.founders[0]), 1);
    assert_eq!(f.client.get_votes(&f.founders[1]), 1);
}

#[test]
fn a_vote_cannot_be_delegated_to_oneself_either() {
    let f = setup(3);
    let result = f.client.try_delegate(&f.founders[0], &f.founders[0]);
    assert_eq!(code(result), 202);
}

#[test]
fn there_is_no_way_to_transfer_membership() {
    let f = setup(3);
    let from = f.founders[0].clone();
    let to = Address::generate(&f.e);
    // Token-like entry points simply do not exist on this contract.
    for function in
        ["transfer", "transfer_from", "approve", "mint", "burn", "set_governor", "upgrade"]
    {
        let args: Vec<Val> =
            vec![&f.e, from.into_val(&f.e), to.into_val(&f.e), 1i128.into_val(&f.e)];
        let result = f.e.try_invoke_contract::<Val, soroban_sdk::Error>(
            &f.client.address,
            &Symbol::new(&f.e, function),
            args,
        );
        assert!(result.is_err(), "`{function}` must not exist");
    }
    assert!(f.client.is_member(&from));
    assert!(!f.client.is_member(&to));
}

// ---------------------------------------------------------------- snapshots

#[test]
fn voting_power_is_checkpointed_per_ledger() {
    let f = setup(3);
    let newcomer = Address::generate(&f.e);
    let leaving = f.founders[0].clone();

    advance(&f.e, 10); // START + 10
    f.client.add_member(&newcomer);
    advance(&f.e, 10); // START + 20
    f.client.remove_member(&leaving);
    advance(&f.e, 10); // START + 30

    // Before the admission.
    assert_eq!(f.client.get_votes_at_checkpoint(&newcomer, &(START + 9)), 0);
    assert_eq!(f.client.get_total_supply_at_checkpoint(&(START + 9)), 3);
    // From the admission ledger on.
    assert_eq!(f.client.get_votes_at_checkpoint(&newcomer, &(START + 10)), 1);
    assert_eq!(f.client.get_total_supply_at_checkpoint(&(START + 10)), 4);
    // Until the removal the old member still counts.
    assert_eq!(f.client.get_votes_at_checkpoint(&leaving, &(START + 19)), 1);
    assert_eq!(f.client.get_votes_at_checkpoint(&leaving, &(START + 20)), 0);
    assert_eq!(f.client.get_total_supply_at_checkpoint(&(START + 20)), 3);
    // Before the assembly existed nobody had a vote.
    assert_eq!(f.client.get_votes_at_checkpoint(&f.founders[1], &(START - 1)), 0);
    assert_eq!(f.client.get_total_supply_at_checkpoint(&(START - 1)), 0);
}

#[test]
fn the_current_ledger_cannot_be_used_as_a_snapshot() {
    let f = setup(3);
    // 4100 = FutureLookup in the OpenZeppelin votes module.
    assert_eq!(code(f.client.try_get_votes_at_checkpoint(&f.founders[0], &START)), 4100);
    assert_eq!(code(f.client.try_get_total_supply_at_checkpoint(&(START + 5))), 4100);
}

// --------------------------------------------------------------------- reads

#[test]
fn member_list_is_paged() {
    let f = setup(7);
    assert_eq!(f.client.members(&0, &3), to_vec(&f.e, &f.founders[0..3]));
    assert_eq!(f.client.members(&3, &3), to_vec(&f.e, &f.founders[3..6]));
    assert_eq!(f.client.members(&6, &3), to_vec(&f.e, &f.founders[6..7]));
    assert_eq!(f.client.members(&7, &3).len(), 0);
    assert_eq!(f.client.members(&100, &3).len(), 0);
    assert_eq!(f.client.members(&0, &0).len(), 0);
    assert_eq!(f.client.members(&2, &u32::MAX).len(), 5);
}

#[test]
fn a_page_never_exceeds_the_cap() {
    let f = setup(MAX_FOUNDERS);
    for _ in 0..(MAX_PAGE + 5 - MAX_FOUNDERS) {
        f.client.add_member(&Address::generate(&f.e));
    }
    assert_eq!(f.client.member_count(), MAX_PAGE + 5);
    assert_eq!(f.client.members(&0, &1000).len(), MAX_PAGE);
    assert_eq!(f.client.members(&MAX_PAGE, &1000).len(), 5);
}

// -------------------------------------------------------------------- events

#[test]
fn membership_changes_are_published() {
    let f = setup(2);
    let newcomer = Address::generate(&f.e);

    f.client.add_member(&newcomer);
    let added = MemberAdded { member: newcomer.clone(), member_count: 3 };
    assert!(f.e.events().all().events().contains(&added.to_xdr(&f.e, &f.client.address)));

    f.client.remove_member(&newcomer);
    let removed = MemberRemoved { member: newcomer.clone(), member_count: 2 };
    assert!(f.e.events().all().events().contains(&removed.to_xdr(&f.e, &f.client.address)));
}

// ----------------------------------------------------------------------- ttl

#[test]
fn member_entries_live_thirty_days_from_admission() {
    let f = setup(2);
    let member = f.founders[1].clone();
    f.e.as_contract(&f.client.address, || {
        let storage = f.e.storage().persistent();
        assert_eq!(storage.get_ttl(&DataKey::Member(1)), TTL_EXTEND_TO);
        assert_eq!(storage.get_ttl(&DataKey::IndexOf(member.clone())), TTL_EXTEND_TO);
        assert_eq!(storage.get_ttl(&VotesStorageKey::VotingUnits(member.clone())), TTL_EXTEND_TO);
        assert_eq!(storage.get_ttl(&VotesStorageKey::Delegatee(member.clone())), TTL_EXTEND_TO);
        assert_eq!(
            storage.get_ttl(&VotesStorageKey::NumCheckpoints(member.clone())),
            TTL_EXTEND_TO
        );
        assert_eq!(
            storage.get_ttl(&VotesStorageKey::DelegateCheckpoint(member.clone(), 0)),
            TTL_EXTEND_TO
        );
    });
}

#[test]
fn anyone_can_keep_an_idle_register_alive() {
    let f = setup(3);
    let member = f.founders[2].clone();
    let three_weeks = 21 * 17_280;
    advance(&f.e, three_weeks);
    f.e.as_contract(&f.client.address, || {
        let ttl = f.e.storage().persistent().get_ttl(&VotesStorageKey::VotingUnits(member.clone()));
        assert_eq!(ttl, TTL_EXTEND_TO - three_weeks);
    });

    // No signature at all.
    f.e.set_auths(&[]);
    f.client.extend_ttl(&0, &MAX_PAGE);

    f.e.as_contract(&f.client.address, || {
        let storage = f.e.storage().persistent();
        assert_eq!(storage.get_ttl(&DataKey::Member(2)), TTL_EXTEND_TO);
        assert_eq!(storage.get_ttl(&VotesStorageKey::VotingUnits(member.clone())), TTL_EXTEND_TO);
        assert_eq!(
            storage.get_ttl(&VotesStorageKey::DelegateCheckpoint(member.clone(), 0)),
            TTL_EXTEND_TO
        );
        assert_eq!(f.e.storage().instance().get_ttl(), TTL_EXTEND_TO);
    });
    assert!(f.client.is_member(&member));
}
