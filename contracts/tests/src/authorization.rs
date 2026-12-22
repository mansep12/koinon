//! Who has to sign what, and what nobody can do at all.

use soroban_sdk::{
    testutils::{AuthorizedFunction, MockAuth, MockAuthInvoke},
    vec, Address, IntoVal, Symbol, Val, Vec,
};

use crate::common::*;

// ---------------------------------------------------------------- signatures

#[test]
fn proposing_needs_the_proposer_signature_and_only_that() {
    let a = Assembly::new(3);
    let recipient = a.outsider();
    a.governor.propose_payment(&a.members[1], &recipient, &10, &a.text("x"));

    let auths = a.e.auths();
    assert_eq!(auths.len(), 1);
    let (signer, invocation) = &auths[0];
    assert_eq!(signer, &a.members[1]);
    // The signature covers exactly this call, with these arguments.
    let expected_args: Vec<Val> =
        (a.members[1].clone(), recipient, 10i128, a.text("x")).into_val(&a.e);
    assert_eq!(
        invocation.function,
        AuthorizedFunction::Contract((
            a.governor.address.clone(),
            Symbol::new(&a.e, "propose_payment"),
            expected_args
        ))
    );
    assert!(invocation.sub_invocations.is_empty());
}

#[test]
fn voting_needs_the_voter_signature_and_only_that() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 10);
    a.governor.cast_vote(&a.members[2], &id, &FOR);
    let auths = a.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, a.members[2]);
}

#[test]
fn nobody_can_propose_in_the_name_of_a_member() {
    let a = Assembly::new(3);
    let impostor = a.outsider();
    let reason = a.text("x");

    // Unsigned.
    a.e.set_auths(&[]);
    assert!(unauthorized(a.governor.try_propose_payment(&a.members[0], &impostor, &10, &reason)));

    // Signed by somebody else.
    let result = a
        .governor
        .mock_auths(&[MockAuth {
            address: &impostor,
            invoke: &MockAuthInvoke {
                contract: &a.governor.address,
                fn_name: "propose_payment",
                args: (a.members[0].clone(), impostor.clone(), 10i128, reason.clone())
                    .into_val(&a.e),
                sub_invokes: &[],
            },
        }])
        .try_propose_payment(&a.members[0], &impostor, &10, &reason);
    assert!(unauthorized(result));
    assert_eq!(a.governor.proposal_count(), 0);
}

#[test]
fn nobody_can_vote_in_the_name_of_a_member() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 10);

    a.e.set_auths(&[]);
    assert!(unauthorized(a.governor.try_cast_vote(&a.members[0], &id, &FOR)));

    // Another member signs a vote for member 0.
    let result = a
        .governor
        .mock_auths(&[MockAuth {
            address: &a.members[1],
            invoke: &MockAuthInvoke {
                contract: &a.governor.address,
                fn_name: "cast_vote",
                args: (a.members[0].clone(), id.clone(), FOR).into_val(&a.e),
                sub_invokes: &[],
            },
        }])
        .try_cast_vote(&a.members[0], &id, &FOR);
    assert!(unauthorized(result));
    assert_eq!(a.governor.proposal(&id).votes_for, 0);
    assert!(!a.governor.has_voted(&id, &a.members[0]));
}

#[test]
fn a_signature_for_one_vote_cannot_be_used_for_another() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 10);
    // Member 0 signs a vote against; somebody submits it as a vote for.
    let result = a
        .governor
        .mock_auths(&[MockAuth {
            address: &a.members[0],
            invoke: &MockAuthInvoke {
                contract: &a.governor.address,
                fn_name: "cast_vote",
                args: (a.members[0].clone(), id.clone(), AGAINST).into_val(&a.e),
                sub_invokes: &[],
            },
        }])
        .try_cast_vote(&a.members[0], &id, &FOR);
    assert!(unauthorized(result));
    let p = a.governor.proposal(&id);
    assert_eq!((p.votes_for, p.votes_against), (0, 0));
}

// ------------------------------------------- the governance path is the only path

#[test]
fn members_cannot_change_the_register_directly() {
    let a = Assembly::new(3);
    let friend = a.outsider();
    a.e.set_auths(&[]);
    assert!(unauthorized(a.membership.try_add_member(&friend)));
    assert!(unauthorized(a.membership.try_remove_member(&a.members[1])));

    // Even with every member signing the call.
    for member in &a.members {
        let result = a
            .membership
            .mock_auths(&[MockAuth {
                address: member,
                invoke: &MockAuthInvoke {
                    contract: &a.membership.address,
                    fn_name: "add_member",
                    args: (friend.clone(),).into_val(&a.e),
                    sub_invokes: &[],
                },
            }])
            .try_add_member(&friend);
        assert!(unauthorized(result));
    }
    assert!(!a.membership.is_member(&friend));
    assert_eq!(a.membership.member_count(), 3);
}

#[test]
fn a_real_payment_is_authorised_by_the_governor_contract_itself() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 100);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);
    let eta = a.governor.queue(&id);
    a.go_to(eta);

    // No account signs anything: the treasury accepts the call because its
    // direct caller is the governor.
    a.e.set_auths(&[]);
    a.governor.execute(&id);
    assert!(a.e.auths().is_empty());
    assert_eq!(a.token.balance(&recipient), 100);
}

// ------------------------------------------------------- no back doors exist

fn function_exists(a: &Assembly, contract: &Address, function: &str, args: Vec<Val>) -> bool {
    // A call to a function that is not exported fails before any contract
    // code runs. With all signatures mocked, an existing function could only
    // fail on its own checks, so this errs on the side of reporting "exists".
    a.e.try_invoke_contract::<Val, soroban_sdk::Error>(contract, &Symbol::new(&a.e, function), args)
        .is_ok()
}

#[test]
fn the_governor_has_no_generic_proposal_and_no_admin_functions() {
    let a = Assembly::new(3);
    a.fund(1_000);
    let thief = a.outsider();
    let description = a.text("drain");

    // The library's `propose(targets, functions, args, description, proposer)`.
    let targets = vec![&a.e, a.treasury.address.clone()];
    let functions = vec![&a.e, Symbol::new(&a.e, "pay")];
    let call_args: Vec<Val> = vec![&a.e, thief.into_val(&a.e), 1_000i128.into_val(&a.e)];
    let raw_proposal: Vec<Val> = vec![
        &a.e,
        targets.into_val(&a.e),
        functions.into_val(&a.e),
        vec![&a.e, call_args].into_val(&a.e),
        description.into_val(&a.e),
        a.members[0].into_val(&a.e),
    ];
    assert!(!function_exists(&a, &a.governor.address, "propose", raw_proposal));

    for function in [
        "cancel",
        "set_quorum",
        "set_voting_period",
        "set_voting_delay",
        "set_proposal_threshold",
        "set_min_delay",
        "set_token_contract",
        "set_name",
        "update_delay",
        "upgrade",
        "set_admin",
        "transfer_ownership",
        "schedule",
        "schedule_operation",
        "execute_operation",
    ] {
        assert!(
            !function_exists(&a, &a.governor.address, function, vec![&a.e]),
            "`{function}` must not exist on the governor"
        );
        assert!(
            !function_exists(&a, &a.governor.address, function, vec![&a.e, 1u32.into_val(&a.e)]),
            "`{function}` must not exist on the governor"
        );
    }
    assert_eq!(a.governor.proposal_count(), 0);
    assert_eq!(a.treasury.balance(), 1_000);
}

#[test]
fn rules_cannot_change_after_creation() {
    let a = Assembly::new(3);
    let before = a.governor.info();
    // Use the assembly for a while.
    a.fund(10);
    let id = a.propose_payment(&a.outsider(), 10);
    a.pass_and_execute(&id, &[0, 1]);
    let after = a.governor.info();
    assert_eq!(
        (before.voting_period, before.quorum_bps, before.execution_delay),
        (after.voting_period, after.quorum_bps, after.execution_delay)
    );
    assert_eq!(
        (before.membership, before.treasury, before.token),
        (after.membership, after.treasury, after.token)
    );
}
