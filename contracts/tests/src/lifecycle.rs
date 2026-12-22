//! What an assembly can do: pay, defeat a proposal, admit and remove members.

use assembly_governor::{Action, AssemblyInfo};
use assembly_treasury::Paid;
use soroban_sdk::{testutils::Events as _, Event as _};
use stellar_governance::governor::{ProposalExecuted, ProposalQueued, ProposalState, VoteCast};

use crate::common::*;

// ------------------------------------------------------------------ payment

#[test]
fn payment_goes_from_proposal_to_payout() {
    let a = Assembly::new(5);
    a.fund(1_000);
    let recipient = a.outsider();

    let id = a.propose_payment(&recipient, 400);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Active);

    a.vote(&id, &[0, 1, 2], FOR);
    a.vote(&id, &[3], AGAINST);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Succeeded);

    let eta = a.governor.queue(&id);
    assert_eq!(eta, a.ledger() + EXECUTION_DELAY);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Queued);
    // Queued is not paid: the money has not moved yet.
    assert_eq!(a.treasury.balance(), 1_000);

    a.advance(EXECUTION_DELAY);
    a.governor.execute(&id);

    assert_eq!(a.governor.proposal_state(&id), ProposalState::Executed);
    assert_eq!(a.token.balance(&recipient), 400);
    assert_eq!(a.treasury.balance(), 600);
}

#[test]
fn the_proposal_record_tells_the_whole_story() {
    let a = Assembly::new(5);
    a.fund(1_000);
    let recipient = a.outsider();
    let created = a.ledger();

    let id = a.propose_payment(&recipient, 400);
    let p = a.governor.proposal(&id);
    assert_eq!(p.id, id);
    assert_eq!(p.number, 1);
    assert_eq!(p.action, Action::Payment(recipient.clone(), 400));
    assert_eq!(p.proposer, a.members[0]);
    assert_eq!(p.reason, a.text("Reparar el techo de la sede"));
    assert_eq!(p.state, ProposalState::Active);
    assert_eq!((p.votes_for, p.votes_against, p.votes_abstain), (0, 0, 0));
    assert_eq!(p.vote_start, created + 1);
    assert_eq!(p.vote_end, created + VOTING_PERIOD);
    assert_eq!(p.members_at_snapshot, 5);
    assert_eq!(p.quorum_votes, 3);
    assert_eq!((p.eta, p.created_ledger, p.executed_ledger), (0, created, 0));

    a.vote(&id, &[0, 1], FOR);
    a.vote(&id, &[2], AGAINST);
    a.vote(&id, &[3], ABSTAIN);
    let p = a.governor.proposal(&id);
    assert_eq!((p.votes_for, p.votes_against, p.votes_abstain), (2, 1, 1));

    a.end_voting(&id);
    assert_eq!(a.governor.proposal(&id).state, ProposalState::Succeeded);
    let eta = a.governor.queue(&id);
    let p = a.governor.proposal(&id);
    assert_eq!((p.state, p.eta), (ProposalState::Queued, eta));

    a.advance(EXECUTION_DELAY + 3);
    a.governor.execute(&id);
    let p = a.governor.proposal(&id);
    assert_eq!((p.state, p.executed_ledger), (ProposalState::Executed, a.ledger()));
}

#[test]
fn voting_is_open_for_exactly_the_voting_period() {
    let a = Assembly::new(5);
    let created = a.ledger();
    let id = a.governor.propose_payment(&a.members[0], &a.outsider(), &10, &a.text("Pintura"));

    // In the ledger it was created a proposal is pending.
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Pending);
    // The snapshot ledger is still open, so the view shows the head count so far.
    let pending = a.governor.proposal(&id);
    assert_eq!((pending.members_at_snapshot, pending.quorum_votes), (5, 3));

    // First and last ledger of the vote.
    a.advance(1);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Active);
    a.governor.cast_vote(&a.members[0], &id, &FOR);
    a.go_to(created + VOTING_PERIOD);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Active);
    a.governor.cast_vote(&a.members[1], &id, &FOR);
    a.governor.cast_vote(&a.members[2], &id, &FOR);

    // One ledger later it is decided.
    a.advance(1);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Succeeded);
}

#[test]
fn anyone_can_queue_and_execute_not_only_members() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 100);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);

    // No signature at all from here on.
    a.e.set_auths(&[]);
    let eta = a.governor.queue(&id);
    a.go_to(eta);
    a.governor.execute(&id);

    assert_eq!(a.token.balance(&recipient), 100);
}

#[test]
fn execution_can_happen_long_after_the_delay() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 100);
    a.pass_and_wait(&id, &[0, 1]);
    a.advance(20 * 17_280); // twenty days later
    a.governor.execute(&id);
    assert_eq!(a.token.balance(&recipient), 100);
}

// ----------------------------------------------------------------- counting

#[test]
fn a_majority_against_defeats_the_proposal() {
    let a = Assembly::new(5);
    a.fund(1_000);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 400);
    a.vote(&id, &[0, 1], FOR);
    a.vote(&id, &[2, 3, 4], AGAINST);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Defeated);
    assert_eq!(a.treasury.balance(), 1_000);
}

#[test]
fn a_tie_defeats_the_proposal() {
    let a = Assembly::new(4);
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0, 1], FOR);
    a.vote(&id, &[2, 3], AGAINST);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Defeated);
}

#[test]
fn too_few_voters_defeat_the_proposal_even_if_all_said_yes() {
    let a = Assembly::new(5); // quorum: 3 of 5
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0, 1], FOR);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Defeated);
}

#[test]
fn a_proposal_nobody_voted_on_is_defeated() {
    let a = Assembly::new(5);
    let id = a.propose_payment(&a.outsider(), 1);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Defeated);
}

#[test]
fn quorum_is_turnout_so_votes_against_count_towards_it() {
    let a = Assembly::new(5); // quorum: 3 of 5
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0, 1], FOR);
    a.vote(&id, &[2], AGAINST);
    a.end_voting(&id);
    // Three members voted and more said yes than no.
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Succeeded);
}

#[test]
fn abstentions_count_towards_quorum_but_not_towards_the_result() {
    let a = Assembly::new(5); // quorum: 3 of 5
    let passing = a.propose_payment(&a.outsider(), 1);
    a.vote(&passing, &[0], FOR);
    a.vote(&passing, &[1, 2], ABSTAIN);
    a.end_voting(&passing);
    assert_eq!(a.governor.proposal_state(&passing), ProposalState::Succeeded);

    let failing = a.propose_payment(&a.outsider(), 1);
    a.vote(&failing, &[0, 1, 2], ABSTAIN);
    a.end_voting(&failing);
    // Quorum reached, but zero votes for is not more than zero votes against.
    assert_eq!(a.governor.proposal_state(&failing), ProposalState::Defeated);
}

#[test]
fn full_quorum_needs_everybody() {
    let a = Assembly::with_rules(4, VOTING_PERIOD, 10_000, EXECUTION_DELAY);
    let short = a.propose_payment(&a.outsider(), 1);
    a.vote(&short, &[0, 1, 2], FOR);
    a.end_voting(&short);
    assert_eq!(a.governor.proposal_state(&short), ProposalState::Defeated);

    let full = a.propose_payment(&a.outsider(), 1);
    a.vote(&full, &[0, 1, 2], FOR);
    a.vote(&full, &[3], AGAINST);
    a.end_voting(&full);
    assert_eq!(a.governor.proposal_state(&full), ProposalState::Succeeded);
}

#[test]
fn a_single_member_assembly_decides_alone() {
    let a = Assembly::new(1);
    a.fund(50);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 50);
    a.pass_and_execute(&id, &[0]);
    assert_eq!(a.token.balance(&recipient), 50);
}

#[test]
fn the_outcome_does_not_change_after_voting_ends() {
    let a = Assembly::new(5);
    let id = a.propose_payment(&a.outsider(), 1);
    a.vote(&id, &[0, 1, 2], FOR);
    a.end_voting(&id);
    // A late vote against is rejected, so the result stands.
    assert_eq!(code(a.governor.try_cast_vote(&a.members[3], &id, &AGAINST)), E_PROPOSAL_NOT_ACTIVE);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Succeeded);
}

// ------------------------------------------------------------------ members

#[test]
fn a_member_is_admitted_by_vote() {
    let a = Assembly::new(5);
    let newcomer = a.outsider();
    assert!(!a.membership.is_member(&newcomer));

    let id = a.propose_add(&newcomer);
    assert_eq!(a.governor.proposal(&id).action, Action::AddMember(newcomer.clone()));
    a.pass_and_execute(&id, &[0, 1, 2]);

    assert!(a.membership.is_member(&newcomer));
    assert_eq!(a.membership.member_count(), 6);
    assert_eq!(a.governor.info().member_count, 6);
}

#[test]
fn a_new_member_votes_and_proposes_from_then_on() {
    let a = Assembly::new(3);
    let newcomer = a.outsider();
    let admission = a.propose_add(&newcomer);
    a.pass_and_execute(&admission, &[0, 1]);
    a.advance(1);

    // Proposes...
    let id = a.governor.propose_payment(&newcomer, &a.outsider(), &5, &a.text("Sillas"));
    a.advance(1);
    // ...and votes on it.
    a.governor.cast_vote(&newcomer, &id, &FOR);
    let p = a.governor.proposal(&id);
    assert_eq!((p.proposer, p.votes_for, p.members_at_snapshot), (newcomer, 1, 4));
}

#[test]
fn a_member_is_removed_by_vote() {
    let a = Assembly::new(5);
    let leaving = a.members[4].clone();

    let id = a.propose_remove(&leaving);
    assert_eq!(a.governor.proposal(&id).action, Action::RemoveMember(leaving.clone()));
    a.pass_and_execute(&id, &[0, 1, 2]);

    assert!(!a.membership.is_member(&leaving));
    assert_eq!(a.membership.member_count(), 4);
}

#[test]
fn a_member_can_vote_on_their_own_removal() {
    let a = Assembly::new(3);
    let id = a.propose_remove(&a.members[2]);
    a.vote(&id, &[0, 1], FOR);
    a.vote(&id, &[2], AGAINST);
    a.end_voting(&id);
    assert_eq!(a.governor.proposal_state(&id), ProposalState::Succeeded);
}

#[test]
fn quorum_follows_the_head_count_at_each_snapshot() {
    let a = Assembly::new(4); // quorum: 2 of 4
    let before = a.propose_payment(&a.outsider(), 1);

    // Two more members join while `before` is still open.
    for _ in 0..2 {
        a.membership.add_member(&a.outsider());
    }
    a.advance(1);
    let after = a.propose_payment(&a.outsider(), 1);

    assert_eq!(a.governor.proposal(&before).members_at_snapshot, 4);
    assert_eq!(a.governor.proposal(&before).quorum_votes, 2);
    assert_eq!(a.governor.proposal(&after).members_at_snapshot, 6);
    assert_eq!(a.governor.proposal(&after).quorum_votes, 3);

    // Two votes are enough for the old proposal and not for the new one.
    a.vote(&before, &[0, 1], FOR);
    a.vote(&after, &[0, 1], FOR);
    a.end_voting(&after);
    assert_eq!(a.governor.proposal_state(&before), ProposalState::Succeeded);
    assert_eq!(a.governor.proposal_state(&after), ProposalState::Defeated);
}

// ----------------------------------------------------------- several at once

#[test]
fn the_same_payment_can_be_proposed_again() {
    let a = Assembly::new(3);
    a.fund(300);
    let landlord = a.outsider();
    let reason = a.text("Arriendo mensual de la sede");

    let january = a.governor.propose_payment(&a.members[0], &landlord, &100, &reason);
    let february = a.governor.propose_payment(&a.members[0], &landlord, &100, &reason);
    a.advance(1);
    assert_ne!(january, february);
    assert_eq!(a.governor.proposal(&january).number, 1);
    assert_eq!(a.governor.proposal(&february).number, 2);

    // Each one is voted, queued and paid on its own.
    a.vote(&january, &[0, 1], FOR);
    a.vote(&february, &[0, 1], FOR);
    a.end_voting(&february);
    a.governor.queue(&january);
    let eta = a.governor.queue(&february);
    a.go_to(eta);
    a.governor.execute(&january);
    assert_eq!(a.token.balance(&landlord), 100);
    assert_eq!(a.governor.proposal_state(&february), ProposalState::Queued);
    a.governor.execute(&february);
    assert_eq!(a.token.balance(&landlord), 200);
}

#[test]
fn proposals_are_listed_in_order_and_in_pages() {
    let a = Assembly::new(3);
    assert_eq!(a.governor.proposal_count(), 0);
    assert_eq!(a.governor.proposals(&1, &10).len(), 0);

    let mut ids = std::vec::Vec::new();
    for amount in 1..=7 {
        ids.push(a.governor.propose_payment(&a.members[0], &a.outsider(), &amount, &a.text("x")));
    }
    assert_eq!(a.governor.proposal_count(), 7);

    let first = a.governor.proposals(&1, &3);
    assert_eq!(first.len(), 3);
    for (position, view) in first.iter().enumerate() {
        assert_eq!(view.number, position as u32 + 1);
        assert_eq!(view.id, ids[position]);
    }
    let rest = a.governor.proposals(&4, &10);
    assert_eq!(rest.len(), 4);
    assert_eq!(rest.get(3).unwrap().id, ids[6]);
    // Start 0 is treated as the first proposal; past the end is empty.
    assert_eq!(a.governor.proposals(&0, &2).len(), 2);
    assert_eq!(a.governor.proposals(&8, &5).len(), 0);
    assert_eq!(a.governor.proposals(&1, &0).len(), 0);
}

#[test]
fn a_page_of_proposals_never_exceeds_the_cap() {
    let a = Assembly::new(3);
    for amount in 1..=(assembly_governor::MAX_PAGE as i128 + 4) {
        a.governor.propose_payment(&a.members[0], &a.outsider(), &amount, &a.text("x"));
    }
    assert_eq!(a.governor.proposals(&1, &1_000).len(), assembly_governor::MAX_PAGE);
    assert_eq!(a.governor.proposals(&(assembly_governor::MAX_PAGE + 1), &1_000).len(), 4);
}

#[test]
fn every_member_can_propose_not_only_the_first() {
    let a = Assembly::new(4);
    for (position, member) in a.members.iter().enumerate() {
        let id = a.governor.propose_payment(member, &a.outsider(), &1, &a.text("x"));
        assert_eq!(a.governor.proposal(&id).proposer, *member);
        assert_eq!(a.governor.proposal(&id).number, position as u32 + 1);
    }
}

// --------------------------------------------------------------------- info

#[test]
fn info_shows_rules_addresses_and_live_figures() {
    let a = Assembly::new(5);
    a.fund(1_234);
    a.propose_payment(&a.outsider(), 1);
    assert_eq!(
        a.governor.info(),
        AssemblyInfo {
            name: a.text("Junta de Vecinos Villa Los Aromos"),
            governor: a.governor.address.clone(),
            membership: a.membership.address.clone(),
            treasury: a.treasury.address.clone(),
            token: a.token.address.clone(),
            voting_period: VOTING_PERIOD,
            quorum_bps: QUORUM_BPS,
            execution_delay: EXECUTION_DELAY,
            member_count: 5,
            treasury_balance: 1_234,
            proposal_count: 1,
        }
    );
    assert_eq!(a.membership.governor(), a.governor.address);
    assert_eq!(a.treasury.governor(), a.governor.address);
}

#[test]
fn has_voted_is_per_proposal_and_per_member() {
    let a = Assembly::new(3);
    let first = a.propose_payment(&a.outsider(), 1);
    let second = a.propose_payment(&a.outsider(), 2);
    a.vote(&first, &[0], FOR);
    assert!(a.governor.has_voted(&first, &a.members[0]));
    assert!(!a.governor.has_voted(&first, &a.members[1]));
    assert!(!a.governor.has_voted(&second, &a.members[0]));
}

// ------------------------------------------------------------------- events

#[test]
fn every_step_publishes_an_event() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let governor = &a.governor.address;
    let published = |event: soroban_sdk::xdr::ContractEvent| {
        assert!(a.e.events().all().events().contains(&event), "missing {event:?}");
    };

    let id = a.governor.propose_payment(&a.members[0], &recipient, &100, &a.text("Luz"));
    // The library event carries the call the contract built, for anyone to audit.
    let created = a.e.events().all().filter_by_contract(governor);
    assert_eq!(created.events().len(), 1);
    a.advance(1);

    a.governor.cast_vote(&a.members[0], &id, &FOR);
    published(
        VoteCast {
            voter: a.members[0].clone(),
            proposal_id: id.clone(),
            vote_type: FOR,
            weight: 1,
            reason: a.text(""),
        }
        .to_xdr(&a.e, governor),
    );
    a.governor.cast_vote(&a.members[1], &id, &FOR);
    a.end_voting(&id);

    let eta = a.governor.queue(&id);
    published(ProposalQueued { proposal_id: id.clone(), eta }.to_xdr(&a.e, governor));

    a.go_to(eta);
    a.governor.execute(&id);
    published(ProposalExecuted { proposal_id: id.clone() }.to_xdr(&a.e, governor));
    published(Paid { recipient: recipient.clone(), amount: 100 }.to_xdr(&a.e, &a.treasury.address));
}

// ---------------------------------------------------------------------- ttl

#[test]
fn an_assembly_idle_for_three_weeks_still_works() {
    let a = Assembly::new(3);
    a.fund(100);
    let recipient = a.outsider();
    let id = a.propose_payment(&recipient, 60);
    a.pass_and_execute(&id, &[0, 1]);

    // Three weeks with no activity at all. Entries live for thirty days.
    a.advance(21 * 17_280);

    assert_eq!(a.governor.proposal(&id).state, ProposalState::Executed);
    assert_eq!(a.membership.member_count(), 3);
    let again = a.propose_payment(&recipient, 40);
    a.pass_and_execute(&again, &[1, 2]);
    assert_eq!(a.token.balance(&recipient), 100);
}

#[test]
fn anyone_can_extend_the_life_of_every_contract() {
    let a = Assembly::new(3);
    a.advance(21 * 17_280);
    a.e.set_auths(&[]);
    a.governor.extend_ttl();
    a.treasury.extend_ttl();
    a.membership.extend_ttl(&0, &50);
    // Another three weeks: without the extension this would be past thirty days.
    a.advance(21 * 17_280);
    assert_eq!(a.governor.info().member_count, 3);
}
