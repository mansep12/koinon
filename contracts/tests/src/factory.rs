//! Creating assemblies through the factory, using the compiled contracts.
//!
//! The factory deploys by code hash, so these tests need the real WebAssembly
//! files, which also means everything in this file runs the contracts as
//! WebAssembly rather than as native code.
//!
//! Where the files come from:
//!
//! - If the Stellar CLI is installed, they are built from the current source
//!   with `stellar contract build` on first use. (soroban-sdk 30 refuses a
//!   plain `cargo build` for the wasm target.)
//! - Otherwise the files committed in `deployments/wasm/` are used. Those are
//!   the exact files deployed on testnet.

use std::{
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    sync::Once,
};

use assembly_factory::{AssemblyAddresses, AssemblyParams, FactoryClient};
use assembly_governor::AssemblyGovernorClient;
use assembly_membership::{MembershipClient, MAX_FOUNDERS};
use assembly_treasury::TreasuryClient;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, Env, String, Vec,
};
use stellar_governance::governor::ProposalState;

use crate::common::{
    code, EXECUTION_DELAY, E_NOT_A_MEMBER_PROPOSER, E_NOT_MEMBER_AT_SNAPSHOT, FOR, QUORUM_BPS,
    START_LEDGER, VOTING_PERIOD,
};

// Soroban limits per transaction on testnet, read with
// `stellar network settings --network testnet` on 22 Dec 2026.
const NETWORK_MAX_INSTRUCTIONS: i64 = 400_000_000;
const NETWORK_MAX_WRITE_ENTRIES: u32 = 200;
const NETWORK_MAX_WRITE_BYTES: u32 = 132_096;
const NETWORK_MAX_EVENTS_BYTES: u32 = 16_384;

const E_ASSEMBLY_NOT_FOUND: u32 = 400;

/// A creation that failed inside the constructor of one of the three contracts.
fn rejected_by_a_constructor<T, C>(
    result: Result<Result<T, C>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
) -> bool {
    matches!(result, Err(Ok(error)) if !error.is_type(soroban_sdk::xdr::ScErrorType::Contract))
}

fn workspace() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("tests crate sits in the workspace")
        .into()
}

fn wasm(e: &Env, name: &str) -> Bytes {
    Bytes::from_slice(e, &wasm_file(name))
}

/// Bytes of a compiled contract.
fn wasm_file(name: &str) -> std::vec::Vec<u8> {
    static BUILD: Once = Once::new();
    static BUILT_FROM_SOURCE: AtomicBool = AtomicBool::new(false);
    BUILD.call_once(|| {
        match Command::new("stellar").current_dir(workspace()).args(["contract", "build"]).output()
        {
            Ok(output) if output.status.success() => {
                BUILT_FROM_SOURCE.store(true, Ordering::SeqCst);
            }
            Ok(output) => panic!(
                "`stellar contract build` failed:\n{}",
                std::string::String::from_utf8_lossy(&output.stderr)
            ),
            Err(_) => std::eprintln!(
                "Stellar CLI not found: factory tests use the files in deployments/wasm/"
            ),
        }
    });
    let directory = if BUILT_FROM_SOURCE.load(Ordering::SeqCst) {
        std::env::var("CARGO_TARGET_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| workspace().join("target"))
            .join("wasm32v1-none/release")
    } else {
        workspace().join("../deployments/wasm")
    };
    let path = directory.join(format!("{name}.wasm"));
    std::fs::read(&path).unwrap_or_else(|_| panic!("missing {}", path.display()))
}

struct World<'a> {
    e: Env,
    factory: FactoryClient<'a>,
    token: Address,
}

fn world() -> World<'static> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(START_LEDGER);
    let upload = |name: &str| e.deployer().upload_contract_wasm(wasm(&e, name));
    let hashes =
        (upload("assembly_membership"), upload("assembly_governor"), upload("assembly_treasury"));
    let factory = e.register(wasm_file("assembly_factory").as_slice(), hashes);
    let token = e.register_stellar_asset_contract_v2(Address::generate(&e)).address();
    World { factory: FactoryClient::new(&e, &factory), token, e }
}

fn params() -> AssemblyParams {
    AssemblyParams {
        voting_period: VOTING_PERIOD,
        quorum_bps: QUORUM_BPS,
        execution_delay: EXECUTION_DELAY,
    }
}

fn people(e: &Env, count: u32) -> Vec<Address> {
    let mut list = Vec::new(e);
    for _ in 0..count {
        list.push_back(Address::generate(e));
    }
    list
}

fn create(w: &World, founders: &Vec<Address>, name: &str) -> AssemblyAddresses {
    w.factory.create_assembly(founders, &String::from_str(&w.e, name), &w.token, &params())
}

// ------------------------------------------------------------------ creation

#[test]
fn creates_three_contracts_that_know_each_other() {
    let w = world();
    let founders = people(&w.e, 5);
    let created = create(&w, &founders, "Junta de Vecinos Villa Los Aromos");

    let governor = AssemblyGovernorClient::new(&w.e, &created.governor);
    let membership = MembershipClient::new(&w.e, &created.membership);
    let treasury = TreasuryClient::new(&w.e, &created.treasury);

    let info = governor.info();
    assert_eq!(info.name, String::from_str(&w.e, "Junta de Vecinos Villa Los Aromos"));
    assert_eq!(info.governor, created.governor);
    assert_eq!(info.membership, created.membership);
    assert_eq!(info.treasury, created.treasury);
    assert_eq!(info.token, w.token);
    assert_eq!(
        (info.voting_period, info.quorum_bps, info.execution_delay),
        (VOTING_PERIOD, QUORUM_BPS, EXECUTION_DELAY)
    );
    assert_eq!((info.member_count, info.treasury_balance, info.proposal_count), (5, 0, 0));

    assert_eq!(membership.governor(), created.governor);
    assert_eq!(membership.members(&0, &10), founders);
    assert_eq!(treasury.governor(), created.governor);
    assert_eq!(treasury.token(), w.token);
}

#[test]
fn anyone_can_create_an_assembly_without_signing() {
    let w = world();
    w.e.set_auths(&[]);
    create(&w, &people(&w.e, 2), "Centro de Padres");
    assert!(w.e.auths().is_empty());
    assert_eq!(w.factory.assembly_count(), 1);
}

#[test]
fn a_created_assembly_runs_the_full_flow_as_webassembly() {
    let w = world();
    let founders = people(&w.e, 5);
    let created = create(&w, &founders, "Cooperativa");
    let governor = AssemblyGovernorClient::new(&w.e, &created.governor);
    let token = TokenClient::new(&w.e, &w.token);
    StellarAssetClient::new(&w.e, &w.token).mint(&created.treasury, &1_000);
    let recipient = Address::generate(&w.e);
    let advance =
        |ledgers: u32| w.e.ledger().set_sequence_number(w.e.ledger().sequence() + ledgers);

    advance(1);
    let reason = String::from_str(&w.e, "Bomba de agua");
    let id = governor.propose_payment(&founders.get(0).unwrap(), &recipient, &400, &reason);
    advance(1);
    for voter in 0..3 {
        governor.cast_vote(&founders.get(voter).unwrap(), &id, &FOR);
    }
    advance(VOTING_PERIOD);
    assert_eq!(governor.proposal_state(&id), ProposalState::Succeeded);
    governor.queue(&id);
    advance(EXECUTION_DELAY);
    governor.execute(&id);

    assert_eq!(governor.proposal_state(&id), ProposalState::Executed);
    assert_eq!(token.balance(&recipient), 400);
    assert_eq!(token.balance(&created.treasury), 600);
}

#[test]
fn assemblies_do_not_share_members_or_money() {
    let w = world();
    let first_founders = people(&w.e, 3);
    let second_founders = people(&w.e, 3);
    let first = create(&w, &first_founders, "Primera");
    let second = create(&w, &second_founders, "Segunda");
    assert_ne!(first.governor, second.governor);
    assert_ne!(first.membership, second.membership);
    assert_ne!(first.treasury, second.treasury);

    let second_governor = AssemblyGovernorClient::new(&w.e, &second.governor);
    let intruder = first_founders.get(0).unwrap();
    w.e.ledger().set_sequence_number(START_LEDGER + 1);

    // A member of the first assembly has no say in the second.
    let reason = String::from_str(&w.e, "x");
    assert_eq!(
        code(second_governor.try_propose_payment(&intruder, &intruder, &1, &reason)),
        E_NOT_A_MEMBER_PROPOSER
    );
    let id =
        second_governor.propose_payment(&second_founders.get(0).unwrap(), &intruder, &1, &reason);
    w.e.ledger().set_sequence_number(START_LEDGER + 2);
    assert_eq!(code(second_governor.try_cast_vote(&intruder, &id, &FOR)), E_NOT_MEMBER_AT_SNAPSHOT);

    // Funding one treasury does not fund the other.
    StellarAssetClient::new(&w.e, &w.token).mint(&first.treasury, &500);
    assert_eq!(second_governor.info().treasury_balance, 0);
}

// ------------------------------------------------------------------ registry

#[test]
fn the_factory_remembers_what_it_created() {
    let w = world();
    assert_eq!(w.factory.assembly_count(), 0);
    assert_eq!(w.factory.assemblies(&1, &10).len(), 0);

    let mut created = std::vec::Vec::new();
    for name in ["Uno", "Dos", "Tres"] {
        created.push(create(&w, &people(&w.e, 2), name));
    }

    assert_eq!(w.factory.assembly_count(), 3);
    for (position, addresses) in created.iter().enumerate() {
        assert_eq!(&w.factory.assembly(&(position as u32 + 1)), addresses);
        assert!(w.factory.is_assembly(&addresses.governor));
        // Only governors are recognised, not the other two contracts.
        assert!(!w.factory.is_assembly(&addresses.membership));
        assert!(!w.factory.is_assembly(&addresses.treasury));
    }
    assert!(!w.factory.is_assembly(&Address::generate(&w.e)));
    assert!(!w.factory.is_assembly(&w.factory.address));

    assert_eq!(w.factory.assemblies(&1, &2).len(), 2);
    assert_eq!(w.factory.assemblies(&3, &2).len(), 1);
    assert_eq!(w.factory.assemblies(&3, &2).get(0).unwrap(), created[2]);
    assert_eq!(w.factory.assemblies(&0, &10).len(), 3);
    assert_eq!(w.factory.assemblies(&4, &10).len(), 0);
}

#[test]
fn an_unknown_assembly_number_is_rejected() {
    let w = world();
    create(&w, &people(&w.e, 2), "Uno");
    assert_eq!(code(w.factory.try_assembly(&0)), E_ASSEMBLY_NOT_FOUND);
    assert_eq!(code(w.factory.try_assembly(&2)), E_ASSEMBLY_NOT_FOUND);
}

#[test]
fn the_code_hashes_are_public_and_match_the_uploaded_code() {
    let w = world();
    let hashes = w.factory.wasm_hashes();
    let sha256 = |name: &str| w.e.crypto().sha256(&wasm(&w.e, name)).to_bytes();
    assert_eq!(hashes.membership, sha256("assembly_membership"));
    assert_eq!(hashes.governor, sha256("assembly_governor"));
    assert_eq!(hashes.treasury, sha256("assembly_treasury"));
}

// ---------------------------------------------------------- failed creations

#[test]
fn an_invalid_rule_fails_the_whole_creation() {
    let w = world();
    let name = String::from_str(&w.e, "Mala");
    let bad_quorum = AssemblyParams { quorum_bps: 0, ..params() };
    let result = w.factory.try_create_assembly(&people(&w.e, 2), &name, &w.token, &bad_quorum);
    // The governor's constructor rejects the quorum (code 100, covered in the
    // governor's own tests). A constructor failure reaches the factory's
    // caller as a host error, not as that code.
    assert!(rejected_by_a_constructor(result));
    // Nothing was left behind: the membership and treasury deployed earlier in
    // the same call were rolled back with it.
    assert_eq!(w.factory.assembly_count(), 0);

    // The next creation takes the number the failed one would have had.
    let created = create(&w, &people(&w.e, 2), "Buena");
    assert_eq!(w.factory.assembly(&1), created);
}

#[test]
fn an_empty_or_oversized_founding_list_fails_the_creation() {
    let w = world();
    let name = String::from_str(&w.e, "x");
    let none = w.factory.try_create_assembly(&Vec::new(&w.e), &name, &w.token, &params());
    assert!(rejected_by_a_constructor(none));
    let crowd = people(&w.e, MAX_FOUNDERS + 1);
    let too_many = w.factory.try_create_assembly(&crowd, &name, &w.token, &params());
    assert!(rejected_by_a_constructor(too_many));
    let twice = Vec::from_array(&w.e, [crowd.get(0).unwrap(), crowd.get(0).unwrap()]);
    let duplicate = w.factory.try_create_assembly(&twice, &name, &w.token, &params());
    assert!(rejected_by_a_constructor(duplicate));
    assert_eq!(w.factory.assembly_count(), 0);
}

#[test]
fn a_token_that_is_not_a_contract_fails_the_creation() {
    let w = world();
    let name = String::from_str(&w.e, "x");
    let not_a_token = Address::generate(&w.e);
    let result = w.factory.try_create_assembly(&people(&w.e, 2), &name, &not_a_token, &params());
    assert!(rejected_by_a_constructor(result));
    assert_eq!(w.factory.assembly_count(), 0);
}

// ------------------------------------------------------------- network limits

#[test]
fn the_largest_founding_list_fits_in_one_transaction() {
    let w = world();
    create(&w, &people(&w.e, MAX_FOUNDERS), "Asamblea grande");
    let used = w.e.cost_estimate().resources();
    std::println!("create_assembly with {MAX_FOUNDERS} founders: {used:?}");

    assert!(used.instructions < NETWORK_MAX_INSTRUCTIONS / 2, "{used:?}");
    assert!(used.write_entries < NETWORK_MAX_WRITE_ENTRIES, "{used:?}");
    assert!(used.write_bytes < NETWORK_MAX_WRITE_BYTES / 2, "{used:?}");
    assert!(used.contract_events_size_bytes < NETWORK_MAX_EVENTS_BYTES, "{used:?}");
}

#[test]
fn everyday_operations_are_far_below_the_network_limits() {
    let w = world();
    let founders = people(&w.e, MAX_FOUNDERS);
    let created = create(&w, &founders, "Asamblea grande");
    let governor = AssemblyGovernorClient::new(&w.e, &created.governor);
    StellarAssetClient::new(&w.e, &w.token).mint(&created.treasury, &1_000);
    let advance =
        |ledgers: u32| w.e.ledger().set_sequence_number(w.e.ledger().sequence() + ledgers);
    let check = |step: &str| {
        let used = w.e.cost_estimate().resources();
        std::println!("{step}: {used:?}");
        assert!(used.instructions < NETWORK_MAX_INSTRUCTIONS / 10, "{step}: {used:?}");
        assert!(used.write_entries < 20, "{step}: {used:?}");
    };

    advance(1);
    let reason = String::from_str(&w.e, "Bomba de agua");
    let recipient = Address::generate(&w.e);
    let id = governor.propose_payment(&founders.get(0).unwrap(), &recipient, &400, &reason);
    check("propose_payment");
    advance(1);
    for voter in 0..MAX_FOUNDERS {
        governor.cast_vote(&founders.get(voter).unwrap(), &id, &FOR);
    }
    check("cast_vote");
    advance(VOTING_PERIOD);
    governor.queue(&id);
    check("queue");
    advance(EXECUTION_DELAY);
    governor.execute(&id);
    check("execute");
}
