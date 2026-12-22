//! Unit tests of the governor on its own: creation rules, quorum arithmetic and
//! proposal numbering. The behaviour that needs the membership and treasury
//! contracts is tested in the `assembly-tests` crate.
#![cfg(test)]
extern crate std;

use soroban_sdk::{testutils::Address as _, Address, Env, String};

use crate::{
    numbered_description, quorum_votes, AssemblyError, AssemblyGovernor, AssemblyGovernorClient,
    MAX_NAME_LEN, MAX_PERIOD, MAX_REASON_LEN,
};

/// Registers a governor with the given rules. Panics when creation is rejected.
fn create(name: &str, voting_period: u32, quorum_bps: u32, delay: u32) -> (Env, Address) {
    let e = Env::default();
    let id = e.register(
        AssemblyGovernor,
        (
            String::from_str(&e, name),
            Address::generate(&e),
            Address::generate(&e),
            Address::generate(&e),
            voting_period,
            quorum_bps,
            delay,
        ),
    );
    (e, id)
}

// ----------------------------------------------------------------- creation

#[test]
fn accepts_demo_and_realistic_rules() {
    // About one minute of voting and thirty seconds of delay.
    create("Demo", 12, 5_000, 6);
    // Three days of voting and forty-eight hours of delay.
    let (e, id) = create("Comité de Agua Potable Rural El Sauce", 51_840, 3_000, 34_560);
    let governor = AssemblyGovernorClient::new(&e, &id);
    assert_eq!(governor.version(), String::from_str(&e, "1.0.0"));
    assert_eq!(governor.proposal_count(), 0);
}

#[test]
fn accepts_the_extremes() {
    create("A", 1, 1, 1);
    create(&"n".repeat(MAX_NAME_LEN as usize), MAX_PERIOD, 10_000, MAX_PERIOD);
}

#[test]
#[should_panic(expected = "Error(Contract, #103)")]
fn rejects_an_empty_name() {
    create("", 12, 5_000, 6);
}

#[test]
#[should_panic(expected = "Error(Contract, #103)")]
fn rejects_a_name_that_is_too_long() {
    create(&"n".repeat(MAX_NAME_LEN as usize + 1), 12, 5_000, 6);
}

#[test]
#[should_panic(expected = "Error(Contract, #102)")]
fn rejects_a_zero_voting_period() {
    create("Demo", 0, 5_000, 6);
}

#[test]
#[should_panic(expected = "Error(Contract, #102)")]
fn rejects_a_voting_period_that_is_too_long() {
    create("Demo", MAX_PERIOD + 1, 5_000, 6);
}

#[test]
#[should_panic(expected = "Error(Contract, #100)")]
fn rejects_a_zero_quorum() {
    create("Demo", 12, 0, 6);
}

#[test]
#[should_panic(expected = "Error(Contract, #100)")]
fn rejects_a_quorum_above_one_hundred_percent() {
    create("Demo", 12, 10_001, 6);
}

#[test]
#[should_panic(expected = "Error(Contract, #101)")]
fn rejects_a_zero_execution_delay() {
    create("Demo", 12, 5_000, 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #101)")]
fn rejects_an_execution_delay_that_is_too_long() {
    create("Demo", 12, 5_000, MAX_PERIOD + 1);
}

#[test]
fn error_codes_are_stable() {
    assert_eq!(AssemblyError::InvalidQuorum as u32, 100);
    assert_eq!(AssemblyError::InvalidExecutionDelay as u32, 101);
    assert_eq!(AssemblyError::InvalidVotingPeriod as u32, 102);
    assert_eq!(AssemblyError::InvalidName as u32, 103);
    assert_eq!(AssemblyError::InvalidAmount as u32, 110);
    assert_eq!(AssemblyError::ReasonTooLong as u32, 111);
    assert_eq!(AssemblyError::NotMemberAtSnapshot as u32, 112);
    assert_eq!(AssemblyError::AlreadyMember as u32, 200);
    assert_eq!(AssemblyError::NotMember as u32, 201);
}

// ------------------------------------------------------------------- quorum

#[test]
fn quorum_is_a_share_of_the_members_rounded_up() {
    // Half of five members is three people, not two and a half.
    assert_eq!(quorum_votes(5, 5_000), 3);
    assert_eq!(quorum_votes(4, 5_000), 2);
    assert_eq!(quorum_votes(6, 5_000), 3);
    assert_eq!(quorum_votes(3, 3_334), 2);
    assert_eq!(quorum_votes(3, 3_333), 1);
    assert_eq!(quorum_votes(10, 10_000), 10);
    assert_eq!(quorum_votes(7, 10_000), 7);
    assert_eq!(quorum_votes(200, 2_500), 50);
    assert_eq!(quorum_votes(201, 2_500), 51);
}

#[test]
fn quorum_is_never_zero() {
    assert_eq!(quorum_votes(1, 1), 1);
    assert_eq!(quorum_votes(50, 1), 1);
    assert_eq!(quorum_votes(1, 10_000), 1);
}

#[test]
fn quorum_never_exceeds_the_head_count() {
    for members in 1..=60u128 {
        for bps in [1u32, 100, 2_500, 3_333, 5_000, 6_667, 9_999, 10_000] {
            let needed = quorum_votes(members, bps);
            assert!(needed >= 1 && needed <= members, "{members} members at {bps} bps");
        }
    }
}

// ---------------------------------------------------------------- numbering

fn describe(number: u32, reason: &str) -> std::string::String {
    let e = Env::default();
    let text = numbered_description(&e, number, &String::from_str(&e, reason));
    let mut bytes = std::vec![0u8; text.len() as usize];
    text.copy_into_slice(&mut bytes);
    std::string::String::from_utf8(bytes).unwrap()
}

#[test]
fn a_description_is_the_number_followed_by_the_reason() {
    assert_eq!(describe(1, "Arreglo del techo de la sede"), "#1 Arreglo del techo de la sede");
    assert_eq!(describe(12, "Luz"), "#12 Luz");
    assert_eq!(describe(305, ""), "#305 ");
    assert_eq!(describe(u32::MAX, "x"), "#4294967295 x");
}

#[test]
fn the_longest_reason_fits() {
    let reason = "ñ".repeat(MAX_REASON_LEN as usize / 2);
    assert_eq!(reason.len(), MAX_REASON_LEN as usize);
    assert_eq!(describe(u32::MAX, &reason), std::format!("#4294967295 {reason}"));
}

#[test]
fn the_same_reason_gets_a_different_description_each_time() {
    assert_ne!(describe(1, "Cuota mensual"), describe(2, "Cuota mensual"));
    // The number is delimited, so 1 + "1 x" cannot collide with 11 + " x".
    assert_ne!(describe(1, "1 x"), describe(11, "x"));
}
