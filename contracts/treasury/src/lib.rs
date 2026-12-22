//! Treasury of an assembly.
//!
//! It holds one SEP-41 token (a Stellar Asset Contract or any other token
//! contract) and has a single function that moves money: [`Treasury::pay`].
//! That function requires the authorisation of the governor contract, which
//! the governor can only give while it executes a proposal that passed its
//! vote and its waiting period.
//!
//! There is no owner, no admin and no withdrawal function. Deposits are plain
//! token transfers to this contract's address.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env,
};

#[cfg(test)]
mod test;

const DAY_IN_LEDGERS: u32 = 17_280;
/// The contract instance is extended to this many ledgers (about 30 days).
pub const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;
/// The instance is extended once its remaining life drops below this.
pub const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TreasuryError {
    /// The amount must be greater than zero.
    InvalidAmount = 110,
    /// The treasury does not hold enough to make this payment.
    InsufficientBalance = 300,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Governor,
    Token,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

#[contract]
pub struct Treasury;

#[contractimpl]
impl Treasury {
    /// Binds the treasury to its governor and its token. Neither can change.
    pub fn __constructor(e: &Env, governor: Address, token: Address) {
        e.storage().instance().set(&DataKey::Governor, &governor);
        e.storage().instance().set(&DataKey::Token, &token);
        // Fails the creation if `token` is not a token contract.
        token::TokenClient::new(e, &token).balance(&e.current_contract_address());
    }

    /// Pays `amount` to `recipient`. Only the governor can call this, while
    /// executing a proposal.
    pub fn pay(e: &Env, recipient: Address, amount: i128) {
        governor(e).require_auth();
        if amount <= 0 {
            panic_with_error!(e, TreasuryError::InvalidAmount);
        }
        let token = token::TokenClient::new(e, &token_address(e));
        let treasury = e.current_contract_address();
        if token.balance(&treasury) < amount {
            panic_with_error!(e, TreasuryError::InsufficientBalance);
        }
        token.transfer(&treasury, &recipient, &amount);
        extend_instance(e);
        Paid { recipient, amount }.publish(e);
    }

    /// Token balance held by the treasury.
    pub fn balance(e: &Env) -> i128 {
        token::TokenClient::new(e, &token_address(e)).balance(&e.current_contract_address())
    }

    /// The token this treasury holds and pays.
    pub fn token(e: &Env) -> Address {
        token_address(e)
    }

    /// The governor contract this treasury obeys.
    pub fn governor(e: &Env) -> Address {
        governor(e)
    }

    /// Keeps the treasury alive. Anyone can call it.
    pub fn extend_ttl(e: &Env) {
        extend_instance(e);
    }
}

fn governor(e: &Env) -> Address {
    e.storage().instance().get(&DataKey::Governor).expect("constructor sets the governor")
}

fn token_address(e: &Env) -> Address {
    e.storage().instance().get(&DataKey::Token).expect("constructor sets the token")
}

fn extend_instance(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
