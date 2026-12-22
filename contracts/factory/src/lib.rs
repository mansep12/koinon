//! Factory: creates a whole assembly in one transaction.
//!
//! An assembly is three contracts that refer to each other: the membership
//! register, the governor and the treasury. Their addresses are derived from
//! this factory's address and a counter, so each one can be told about the
//! others before any of them exists.
//!
//! The factory keeps a list of the assemblies it created, which lets a fee
//! sponsor check that a governor is a genuine one. It has no admin: the three
//! code hashes are fixed when the factory is deployed, and the factory has no
//! power over an assembly once it is created.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    BytesN, ContractExecutable, Env, String, Vec,
};

const DAY_IN_LEDGERS: u32 = 17_280;
/// Storage entries are extended to this many ledgers (about 30 days).
pub const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;
/// Entries are extended once their remaining life drops below this.
pub const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;
/// Largest page returned by [`Factory::assemblies`].
pub const MAX_PAGE: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    /// No assembly has this number.
    AssemblyNotFound = 400,
}

/// Rules of an assembly, fixed at creation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssemblyParams {
    /// Ledgers during which votes are accepted.
    pub voting_period: u32,
    /// Share of the members that must vote, in basis points.
    pub quorum_bps: u32,
    /// Ledgers between queueing a passed proposal and executing it.
    pub execution_delay: u32,
}

/// The three contracts of one assembly.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssemblyAddresses {
    pub governor: Address,
    pub membership: Address,
    pub treasury: Address,
}

/// Code hashes this factory deploys.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WasmHashes {
    pub membership: BytesN<32>,
    pub governor: BytesN<32>,
    pub treasury: BytesN<32>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Wasm,
    Count,
    /// Assembly number -> addresses.
    Assembly(u32),
    /// Governor address -> assembly number.
    NumberOf(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssemblyCreated {
    #[topic]
    pub governor: Address,
    pub number: u32,
    pub membership: Address,
    pub treasury: Address,
    pub token: Address,
    pub name: String,
}

#[contract]
pub struct Factory;

#[contractimpl]
impl Factory {
    /// Fixes the code every assembly created by this factory will run.
    pub fn __constructor(
        e: &Env,
        membership_wasm: BytesN<32>,
        governor_wasm: BytesN<32>,
        treasury_wasm: BytesN<32>,
    ) {
        let wasm = WasmHashes {
            membership: membership_wasm,
            governor: governor_wasm,
            treasury: treasury_wasm,
        };
        e.storage().instance().set(&DataKey::Wasm, &wasm);
        e.storage().instance().set(&DataKey::Count, &0u32);
    }

    /// Creates an assembly: membership register with the founders, treasury
    /// for `token`, and the governor that rules both. Anyone can call it.
    ///
    /// The three constructors validate their own arguments, so an invalid
    /// name, founder list, token or parameter fails the whole creation.
    pub fn create_assembly(
        e: &Env,
        founders: Vec<Address>,
        name: String,
        token: Address,
        params: AssemblyParams,
    ) -> AssemblyAddresses {
        let wasm = wasm(e);
        let number = count(e) + 1;
        let deployer = |part: u8| e.deployer().with_current_contract(salt(e, number, part));

        let governor = deployer(PART_GOVERNOR).deployed_address();
        let membership = deployer(PART_MEMBERSHIP).deployed_address();
        let treasury = deployer(PART_TREASURY).deployed_address();

        deployer(PART_MEMBERSHIP).deploy_contract(
            ContractExecutable::Wasm(wasm.membership),
            (governor.clone(), founders),
        );
        deployer(PART_TREASURY).deploy_contract(
            ContractExecutable::Wasm(wasm.treasury),
            (governor.clone(), token.clone()),
        );
        deployer(PART_GOVERNOR).deploy_contract(
            ContractExecutable::Wasm(wasm.governor),
            (
                name.clone(),
                membership.clone(),
                treasury.clone(),
                token.clone(),
                params.voting_period,
                params.quorum_bps,
                params.execution_delay,
            ),
        );

        let addresses = AssemblyAddresses {
            governor: governor.clone(),
            membership: membership.clone(),
            treasury: treasury.clone(),
        };
        let storage = e.storage().persistent();
        let assembly_key = DataKey::Assembly(number);
        let number_key = DataKey::NumberOf(governor.clone());
        storage.set(&assembly_key, &addresses);
        storage.set(&number_key, &number);
        storage.extend_ttl(&assembly_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        storage.extend_ttl(&number_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        e.storage().instance().set(&DataKey::Count, &number);
        extend_instance(e);

        AssemblyCreated { governor, number, membership, treasury, token, name }.publish(e);
        addresses
    }

    /// Number of assemblies created by this factory.
    pub fn assembly_count(e: &Env) -> u32 {
        count(e)
    }

    /// Addresses of assembly `number` (the first one is number 1).
    pub fn assembly(e: &Env, number: u32) -> AssemblyAddresses {
        let key = DataKey::Assembly(number);
        let addresses: AssemblyAddresses = e
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(e, FactoryError::AssemblyNotFound));
        e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        addresses
    }

    /// Assemblies by number, ascending, starting at `start`. `limit` is at
    /// most [`MAX_PAGE`].
    pub fn assemblies(e: &Env, start: u32, limit: u32) -> Vec<AssemblyAddresses> {
        let first = start.max(1);
        let last = first.saturating_add(limit.min(MAX_PAGE)).min(count(e) + 1);
        let mut page = Vec::new(e);
        for number in first..last {
            page.push_back(Self::assembly(e, number));
        }
        page
    }

    /// Whether `governor` belongs to an assembly created by this factory.
    pub fn is_assembly(e: &Env, governor: Address) -> bool {
        let key = DataKey::NumberOf(governor);
        let known = e.storage().persistent().has(&key);
        if known {
            e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        known
    }

    /// Code hashes this factory deploys.
    pub fn wasm_hashes(e: &Env) -> WasmHashes {
        wasm(e)
    }

    /// Keeps the factory alive. Anyone can call it.
    pub fn extend_ttl(e: &Env) {
        extend_instance(e);
    }
}

const PART_GOVERNOR: u8 = 1;
const PART_MEMBERSHIP: u8 = 2;
const PART_TREASURY: u8 = 3;

/// Deployment salt: the assembly number followed by the part.
fn salt(e: &Env, number: u32, part: u8) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    bytes[..4].copy_from_slice(&number.to_be_bytes());
    bytes[31] = part;
    BytesN::from_array(e, &bytes)
}

fn wasm(e: &Env) -> WasmHashes {
    e.storage().instance().get(&DataKey::Wasm).expect("constructor sets the code hashes")
}

fn count(e: &Env) -> u32 {
    e.storage().instance().get(&DataKey::Count).unwrap_or(0)
}

fn extend_instance(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
