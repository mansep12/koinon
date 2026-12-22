//! What an assembly refuses. Every test names the error code a caller sees.
//!
//! The first block follows the list of rejections shown by `pnpm demo`.

use soroban_sdk::BytesN;
use stellar_governance::governor::ProposalState;

use crate::common::*;

fn unknown_id(a: &Assembly) -> BytesN<32> {
    BytesN::from_array(&a.e, &[7u8; 32])
}

// ------------------------------------------------- 1. payment with no proposal

#[test]
fn nothing_is_paid_without_a_proposal() {
    let a = Assembly::new(3);
    a.fund(1_000);
    let id = unknown_id(&a);
    assert_eq!(code(a.governor.try_execute(&id)), E_PROPOSAL_NOT_FOUND);
    assert_eq!(code(a.governor.try_queue(&id)), E_PROPOSAL_NOT_FOUND);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[0], &id, &FOR)), E_PROPOSAL_NOT_FOUND);
    assert_eq!(code(a.governor.try_proposal(&id)), E_PROPOSAL_NOT_FOUND);
    assert_eq!(code(a.governor.try_proposal_state(&id)), E_PROPOSAL_NOT_FOUND);
    assert_eq!(a.treasury.balance(), 1_000);
}

// ----------------------------------------------- 2. direct call to the treasury

#[test]
fn a_member_cannot_call_the_treasury_directly() {
    let a = Assembly::new(3);
    a.fund(1_000);
    let member = a.members[0].clone();
    // The member signs whatever is asked. The treasury asks for the governor.
    a.e.set_auths(&[]);
    assert!(unauthorized(a.treasury.try_pay(&member, &1_000)));
    assert_eq!(a.treasury.balance(), 1_000);
    assert_eq!(a.token.balance(&member), 0);
}

// ------------------------------------------------------ 3. vote by a non-member

#[test]
fn a_non_member_cannot_vote() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 1);
    let stranger = a.outsider();
    assert_eq!(code(a.governor.try_cast_vote(&stranger, &id, &FOR)), E_NOT_MEMBER_AT_SNAPSHOT);
    // Nothing was recorded: no tally change and no receipt.
    assert_eq!(a.governor.proposal(&id).votes_for, 0);
    assert!(!a.governor.has_voted(&id, &stranger));
}

#[test]
fn the_payment_recipient_cannot_vote_for_their_own_payment() {
    let a = Assembly::new(3);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 500);
    assert_eq!(code(a.governor.try_cast_vote(&recipient, &id, &FOR)), E_NOT_MEMBER_AT_SNAPSHOT);
}

// --------------------------------------------------------------- 4. double vote

#[test]
fn a_member_votes_once() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0], FOR);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[0], &id, &FOR)), E_ALREADY_VOTED);
    assert_eq!(a.governor.proposal(&id).votes_for, 1);
}

#[test]
fn a_vote_cannot_be_changed() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0], AGAINST);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[0], &id, &FOR)), E_ALREADY_VOTED);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[0], &id, &ABSTAIN)), E_ALREADY_VOTED);
    let p = a.governor.proposal(&id);
    assert_eq!((p.votes_for, p.votes_against, p.votes_abstain), (0, 1, 0));
}

// -------------------------------------------- 5. execute before voting ends

#[test]
fn nothing_runs_while_voting_is_open() {
    let a = Assembly::new(3);
    a.fund(100);
    let id = a.propose_payment(&a.outsider(), 100);
    // Every member already said yes; it still has to wait for the period to end.
    a.vote(&id, &[0, 1, 2], FOR);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Active);
    assert_eq!(code(a.governor.try_queue(&id)), E_PROPOSAL_NOT_SUCCESSFUL);
    assert_eq!(code(a.governor.try_execute(&id)), E_PROPOSAL_NOT_QUEUED);
    assert_eq!(a.treasury.balance(), 100);
}

#[test]
fn a_passed_proposal_cannot_skip_the_queue() {
    let a = Assembly::new(3);
    a.fund(100);
    let id = a.propose_payment(&a.outsider(), 100);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Succeeded);
    assert_eq!(code(a.governor.try_execute(&id)), E_PROPOSAL_NOT_QUEUED);
    assert_eq!(a.treasury.balance(), 100);
}

// ------------------------------------------------- 6. execute before the delay

#[test]
fn a_queued_proposal_waits_out_the_delay() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 100);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);
    let eta = a.governor.queue(&id);

    // Every ledger before the due one is refused, including the last.
    for ledger in a.ledger()..eta {
        a.go_to(ledger);
        assert_eq!(code(a.governor.try_execute(&id)), E_OPERATION_NOT_READY);
        assert_eq!(a.governor.proposal_state(&id), ProposalState::Queued);
    }
    assert_eq!(a.treasury.balance(), 100);

    a.go_to(eta);
    a.governor.execute(&id);
    assert_eq!(a.token.balance(&recipient), 100);
}

// --------------------------------------------- 7. execute a defeated proposal

#[test]
fn a_defeated_proposal_can_never_run() {
    let a = Assembly::new(3);
    a.fund(100);
    let id = a.propose_payment(&a.outsider(), 100);
    a.vote(&id, &[0], FOR);
    a.vote(&id, &[1, 2], AGAINST);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Defeated);

    assert_eq!(code(a.governor.try_queue(&id)), E_PROPOSAL_NOT_SUCCESSFUL);
    assert_eq!(code(a.governor.try_execute(&id)), E_PROPOSAL_NOT_QUEUED);
    // Waiting does not help.
    a.advance(10_000);
    assert_eq!(code(a.governor.try_queue(&id)), E_PROPOSAL_NOT_SUCCESSFUL);
    assert_eq!(code(a.governor.try_execute(&id)), E_PROPOSAL_NOT_QUEUED);
    assert_eq!(a.treasury.balance(), 100);
}

// ------------------------------------------------------------ 8. execute twice

#[test]
fn a_proposal_pays_once() {
    let a = Assembly::new(3);
    a.fund(1_000);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 100);
    a.pass_and_execute(&id, &[0, 1]);

    assert_eq!(code(a.governor.try_execute(&id)), E_PROPOSAL_ALREADY_EXECUTED);
    assert_eq!(code(a.governor.try_queue(&id)), E_PROPOSAL_NOT_SUCCESSFUL);
    assert_eq!(a.token.balance(&recipient), 100);
    assert_eq!(a.treasury.balance(), 900);
}

#[test]
fn a_proposal_is_queued_once() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);
    let eta = a.governor.queue(&id);
    a.advance(2);
    // Queueing again would restart, or shorten, the waiting period.
    assert_eq!(code(a.governor.try_queue(&id)), E_PROPOSAL_NOT_SUCCESSFUL);
    assert_eq!(a.governor.proposal(&id).eta, eta);
}

// ------------------- 9. member added after the snapshot, voting on the earlier proposal

#[test]
fn a_member_admitted_later_cannot_vote_on_an_earlier_proposal() {
    let a = Assembly::with_rules(3, 100, QUORUM_BPS, EXECUTION_DELAY);
    let open = a.propose_payment(&a.outsider(), 1);

    // While `open` is still being voted, a newcomer is admitted.
    let newcomer = a.outsider();
    a.membership.add_member(&newcomer);
    a.advance(1);
    assert!(a.membership.is_member(&newcomer));
    assert_eq!(a.governor.proposal_state(&open), ProposalState::Active);

    assert_eq!(code(a.governor.try_cast_vote(&newcomer, &open, &FOR)), E_NOT_MEMBER_AT_SNAPSHOT);
    // The head count used for quorum is the one at the snapshot too.
    assert_eq!(a.governor.proposal(&open).members_at_snapshot, 3);

    // On a proposal created after the admission the same member votes normally.
    let later = a.propose_payment(&a.outsider(), 2);
    a.governor.cast_vote(&newcomer, &later, &FOR);
    assert_eq!(a.governor.proposal(&later).votes_for, 1);
}

#[test]
fn the_same_through_the_full_admission_vote() {
    let a = Assembly::with_rules(3, 100, QUORUM_BPS, 2);
    let newcomer = a.outsider();
    // Two proposals open at the same time: a payment and the admission.
    let payment = a.governor.propose_payment(&a.members[0], &a.outsider(), &1, &a.text("x"));
    let admission = a.governor.propose_add_member(&a.members[0], &newcomer, &a.text("y"));
    a.advance(1);
    a.vote(&admission, &[0, 1], FOR);
    a.vote(&payment, &[0], FOR);
    a.end_voting(&admission);
    assert_eq!(a.governor.proposal_state(&admission), ProposalState::Succeeded);
    // Voting on both ended together, so use a third, longer-lived proposal.
    let _ = payment;

    let eta = a.governor.queue(&admission);
    let long_vote = a.propose_payment(&a.outsider(), 3); // created before the admission runs
    a.go_to(eta);
    a.governor.execute(&admission);
    a.advance(1);
    assert!(a.membership.is_member(&newcomer));
    assert_eq!(a.governor.proposal_state(&long_vote), ProposalState::Active);
    assert_eq!(
        code(a.governor.try_cast_vote(&newcomer, &long_vote, &FOR)),
        E_NOT_MEMBER_AT_SNAPSHOT
    );
}

// --------------------------------------- 10. a removed member voting afterwards

#[test]
fn a_removed_member_cannot_vote_or_propose_afterwards() {
    let a = Assembly::new(4);
    let removed = a.members[3].clone();
    let removal = a.propose_remove(&removed);
    a.pass_and_execute(&removal, &[0, 1, 2]);
    a.advance(1);
    assert!(!a.membership.is_member(&removed));

    let later = a.propose_payment(&a.outsider(), 1);
    assert_eq!(code(a.governor.try_cast_vote(&removed, &later, &FOR)), E_NOT_MEMBER_AT_SNAPSHOT);
    assert_eq!(
        code(a.governor.try_propose_payment(&removed, &removed, &1_000, &a.text("x"))),
        E_NOT_A_MEMBER_PROPOSER
    );
    assert_eq!(a.governor.proposal(&later).members_at_snapshot, 3);
}

#[test]
fn a_removed_member_keeps_their_vote_on_proposals_opened_while_a_member() {
    // Snapshot rule, stated as a test: voting power is the one held when the
    // proposal was created, for better and for worse.
    let a = Assembly::with_rules(4, 100, QUORUM_BPS, EXECUTION_DELAY);
    let removed = a.members[3].clone();
    let open = a.propose_payment(&a.outsider(), 1);
    a.membership.remove_member(&removed);
    a.advance(1);

    a.governor.cast_vote(&removed, &open, &AGAINST);
    let p = a.governor.proposal(&open);
    assert_eq!((p.votes_against, p.members_at_snapshot), (1, 4));
}

// ------------------------- 11. payment larger than the treasury balance

#[test]
fn a_payment_larger_than_the_balance_fails_and_stays_queued() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 250);
    a.pass_and_wait(&id, &[0, 1]);

    assert_eq!(code(a.governor.try_execute(&id)), E_INSUFFICIENT_BALANCE);
    // The failed execution left no trace: still queued, nothing paid.
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Queued);
    assert_eq!(a.governor.proposal(&id).executed_ledger, 0);
    assert_eq!(a.treasury.balance(), 100);
    assert_eq!(a.token.balance(&recipient), 0);

    // Once the neighbours top the treasury up, the same proposal pays.
    a.fund(150);
    a.governor.execute(&id);
    assert_eq!(a.token.balance(&recipient), 250);
    assert_eq!(a.treasury.balance(), 0);
}

#[test]
fn two_approved_payments_cannot_spend_the_same_money() {
    let a = Assembly::new(3);
    a.fund(100);
    let first = a.propose_payment(&a.outsider(), 80);
    let second = a.propose_payment(&a.outsider(), 80);
    a.vote(&first, &[0, 1], FOR);
    a.vote(&second, &[0, 1], FOR);
    a.end_voting(&second);
    a.governor.queue(&first);
    let eta = a.governor.queue(&second);
    a.go_to(eta);

    a.governor.execute(&first);
    assert_eq!(code(a.governor.try_execute(&second)), E_INSUFFICIENT_BALANCE);
    assert_eq!(a.treasury.balance(), 20);
}

// ================================================================ more edges

// ---------------------------------------------------------------- proposing

#[test]
fn a_non_member_cannot_propose() {
    let a = Assembly::new(3);
    let stranger = a.outsider();
    let reason = a.text("x");
    assert_eq!(
        code(a.governor.try_propose_payment(&stranger, &stranger, &1, &reason)),
        E_NOT_A_MEMBER_PROPOSER
    );
    assert_eq!(
        code(a.governor.try_propose_add_member(&stranger, &stranger, &reason)),
        E_NOT_A_MEMBER_PROPOSER
    );
    assert_eq!(
        code(a.governor.try_propose_remove_member(&stranger, &a.members[0], &reason)),
        E_NOT_A_MEMBER_PROPOSER
    );
    assert_eq!(a.governor.proposal_count(), 0);
}

#[test]
fn a_member_cannot_propose_in_the_ledger_they_were_admitted() {
    let a = Assembly::new(3);
    let newcomer = a.outsider();
    a.membership.add_member(&newcomer);
    // Proposing looks at the previous ledger, which closes the door to
    // joining and proposing inside one transaction.
    assert_eq!(
        code(a.governor.try_propose_payment(&newcomer, &newcomer, &1, &a.text("x"))),
        E_NOT_A_MEMBER_PROPOSER
    );
    a.advance(1);
    a.governor.propose_payment(&newcomer, &newcomer, &1, &a.text("x"));
}

#[test]
fn a_payment_must_be_positive() {
    let a = Assembly::new(3);
    let (member, recipient, reason) = (&a.members[0], a.outsider(), a.text("x"));
    assert_eq!(
        code(a.governor.try_propose_payment(member, &recipient, &0, &reason)),
        E_INVALID_AMOUNT
    );
    assert_eq!(
        code(a.governor.try_propose_payment(member, &recipient, &-1, &reason)),
        E_INVALID_AMOUNT
    );
    assert_eq!(
        code(a.governor.try_propose_payment(member, &recipient, &i128::MIN, &reason)),
        E_INVALID_AMOUNT
    );
    assert_eq!(a.governor.proposal_count(), 0);
}

#[test]
fn the_largest_amount_can_be_proposed_but_not_paid() {
    let a = Assembly::new(3);
    a.fund(100);
    let id = a.propose_payment(&a.outsider(), i128::MAX);
    a.pass_and_wait(&id, &[0, 1]);
    assert_eq!(code(a.governor.try_execute(&id)), E_INSUFFICIENT_BALANCE);
}

#[test]
fn a_reason_has_a_maximum_length() {
    let a = Assembly::new(3);
    let limit = assembly_governor::MAX_REASON_LEN as usize;
    let recipient = a.outsider();
    let longest = a.text(&"a".repeat(limit));
    let too_long = a.text(&"a".repeat(limit + 1));

    let id = a.governor.propose_payment(&a.members[0], &recipient, &1, &longest);
    assert_eq!(a.governor.proposal(&id).reason, longest);
    assert_eq!(
        code(a.governor.try_propose_payment(&a.members[0], &recipient, &1, &too_long)),
        E_REASON_TOO_LONG
    );
    assert_eq!(
        code(a.governor.try_propose_add_member(&a.members[0], &recipient, &too_long)),
        E_REASON_TOO_LONG
    );
}

#[test]
fn an_existing_member_cannot_be_proposed_for_admission() {
    let a = Assembly::new(3);
    assert_eq!(
        code(a.governor.try_propose_add_member(&a.members[0], &a.members[1], &a.text("x"))),
        E_ALREADY_MEMBER
    );
}

#[test]
fn a_stranger_cannot_be_proposed_for_removal() {
    let a = Assembly::new(3);
    assert_eq!(
        code(a.governor.try_propose_remove_member(&a.members[0], &a.outsider(), &a.text("x"))),
        E_NOT_MEMBER
    );
}

// ------------------------------------------------------------------- voting

#[test]
fn only_three_vote_values_exist() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 1);
    for value in [3u32, 4, 99, u32::MAX] {
        assert_eq!(code(a.governor.try_cast_vote(&a.members[0], &id, &value)), E_INVALID_VOTE_TYPE);
    }
    // The rejected attempts did not use up the member's vote.
    assert!(!a.governor.has_voted(&id, &a.members[0]));
    a.governor.cast_vote(&a.members[0], &id, &ABSTAIN);
}

#[test]
fn no_vote_in_the_ledger_the_proposal_was_created() {
    let a = Assembly::new(3);
    let id = a.governor.propose_payment(&a.members[0], &a.outsider(), &1, &a.text("x"));
    assert_eq!(code(a.governor.try_cast_vote(&a.members[0], &id, &FOR)), E_PROPOSAL_NOT_ACTIVE);
}

#[test]
fn no_vote_after_voting_ends() {
    let a = Assembly::new(3);
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[2], &id, &FOR)), E_PROPOSAL_NOT_ACTIVE);
    let eta = a.governor.queue(&id);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[2], &id, &FOR)), E_PROPOSAL_NOT_ACTIVE);
    a.go_to(eta);
    a.fund(1);
    a.governor.execute(&id);
    assert_eq!(code(a.governor.try_cast_vote(&a.members[2], &id, &FOR)), E_PROPOSAL_NOT_ACTIVE);
}

// ---------------------------------------------- membership changes that clash

#[test]
fn a_second_admission_of_the_same_person_fails_at_execution() {
    let a = Assembly::new(3);
    let newcomer = a.outsider();
    // Both are proposed while the person is not a member yet.
    let first = a.governor.propose_add_member(&a.members[0], &newcomer, &a.text("a"));
    let second = a.governor.propose_add_member(&a.members[1], &newcomer, &a.text("b"));
    a.advance(1);
    a.vote(&first, &[0, 1], FOR);
    a.vote(&second, &[0, 1], FOR);
    a.end_voting(&second);
    a.governor.queue(&first);
    let eta = a.governor.queue(&second);
    a.go_to(eta);

    a.governor.execute(&first);
    assert_eq!(code(a.governor.try_execute(&second)), E_ALREADY_MEMBER);
    assert_eq!(a.governor.proposal_state(&second), ProposalState::Queued);
    assert_eq!(a.membership.member_count(), 4);
}

#[test]
fn the_last_member_cannot_be_voted_out() {
    let a = Assembly::new(1);
    let id = a.propose_remove(&a.members[0]);
    a.pass_and_wait(&id, &[0]);
    assert_eq!(code(a.governor.try_execute(&id)), E_LAST_MEMBER);
    assert_eq!(a.membership.member_count(), 1);
}
