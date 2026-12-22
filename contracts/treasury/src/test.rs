#![cfg(test)]
extern crate std;

use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{
        storage::Instance as _, Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::ScErrorType,
    Address, Env, Event as _, IntoVal, InvokeError, Symbol, Val, Vec,
};

use crate::{Paid, Treasury, TreasuryClient, TreasuryError, TTL_EXTEND_TO};

struct Fixture<'a> {
    e: Env,
    governor: Address,
    token: TokenClient<'a>,
    treasury: TreasuryClient<'a>,
}

/// A treasury holding `balance` of a Stellar Asset Contract token.
fn setup(balance: i128) -> Fixture<'static> {
    let e = Env::default();
    e.mock_all_auths();
    let governor = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(Address::generate(&e));
    let treasury = e.register(Treasury, (governor.clone(), sac.address()));
    if balance > 0 {
        StellarAssetClient::new(&e, &sac.address()).mint(&treasury, &balance);
    }
    Fixture {
        token: TokenClient::new(&e, &sac.address()),
        treasury: TreasuryClient::new(&e, &treasury),
        governor,
        e,
    }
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

/// A rejection by the host itself (missing authorisation), not by contract code.
fn unauthorized<T, C>(
    result: Result<Result<T, C>, Result<soroban_sdk::Error, InvokeError>>,
) -> bool {
    match result {
        Err(Ok(error)) => !error.is_type(ScErrorType::Contract),
        Err(Err(InvokeError::Abort)) => true,
        _ => false,
    }
}

// ---------------------------------------------------------------- paying

#[test]
fn governor_pays_from_the_treasury() {
    let f = setup(1_000);
    let recipient = Address::generate(&f.e);

    f.treasury.pay(&recipient, &250);

    assert_eq!(f.token.balance(&recipient), 250);
    assert_eq!(f.treasury.balance(), 750);
    assert_eq!(f.token.balance(&f.treasury.address), 750);
}

#[test]
fn paying_requests_the_governor_authorisation_and_no_other() {
    let f = setup(1_000);
    let recipient = Address::generate(&f.e);
    f.treasury.pay(&recipient, &250);
    let auths = f.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, f.governor);
}

#[test]
fn the_whole_balance_can_be_paid() {
    let f = setup(1_000);
    let recipient = Address::generate(&f.e);
    f.treasury.pay(&recipient, &1_000);
    assert_eq!(f.treasury.balance(), 0);
    assert_eq!(f.token.balance(&recipient), 1_000);
}

#[test]
fn a_payment_is_published() {
    let f = setup(1_000);
    let recipient = Address::generate(&f.e);
    f.treasury.pay(&recipient, &40);
    let paid = Paid { recipient: recipient.clone(), amount: 40 };
    assert!(f.e.events().all().events().contains(&paid.to_xdr(&f.e, &f.treasury.address)));
}

// ------------------------------------------------------------- rejections

#[test]
fn nobody_but_the_governor_can_pay() {
    let f = setup(1_000);
    let thief = Address::generate(&f.e);

    // Nobody signs.
    f.e.set_auths(&[]);
    assert!(unauthorized(f.treasury.try_pay(&thief, &1_000)));

    // The caller signs the payment to itself. It is not the governor.
    let result = f
        .treasury
        .mock_auths(&[MockAuth {
            address: &thief,
            invoke: &MockAuthInvoke {
                contract: &f.treasury.address,
                fn_name: "pay",
                args: (thief.clone(), 1_000i128).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .try_pay(&thief, &1_000);
    assert!(unauthorized(result));

    assert_eq!(f.treasury.balance(), 1_000);
    assert_eq!(f.token.balance(&thief), 0);
}

#[test]
fn a_payment_larger_than_the_balance_is_rejected() {
    let f = setup(1_000);
    let recipient = Address::generate(&f.e);
    let result = f.treasury.try_pay(&recipient, &1_001);
    assert_eq!(code(result), TreasuryError::InsufficientBalance as u32);
    assert_eq!(TreasuryError::InsufficientBalance as u32, 300);
    assert_eq!(f.treasury.balance(), 1_000);
    assert_eq!(f.token.balance(&recipient), 0);
}

#[test]
fn an_empty_treasury_pays_nothing() {
    let f = setup(0);
    assert_eq!(code(f.treasury.try_pay(&Address::generate(&f.e), &1)), 300);
}

#[test]
fn zero_and_negative_amounts_are_rejected() {
    let f = setup(1_000);
    let recipient = Address::generate(&f.e);
    assert_eq!(code(f.treasury.try_pay(&recipient, &0)), TreasuryError::InvalidAmount as u32);
    assert_eq!(code(f.treasury.try_pay(&recipient, &-5)), 110);
    assert_eq!(code(f.treasury.try_pay(&recipient, &i128::MIN)), 110);
    assert_eq!(f.treasury.balance(), 1_000);
}

#[test]
fn there_is_no_other_way_to_move_the_money() {
    let f = setup(1_000);
    let thief = Address::generate(&f.e);
    for function in [
        "withdraw",
        "transfer",
        "sweep",
        "emergency_withdraw",
        "set_governor",
        "set_admin",
        "set_token",
        "upgrade",
        "approve",
    ] {
        let args: Vec<Val> = vec![&f.e, thief.into_val(&f.e), 1_000i128.into_val(&f.e)];
        let result = f.e.try_invoke_contract::<Val, soroban_sdk::Error>(
            &f.treasury.address,
            &Symbol::new(&f.e, function),
            args,
        );
        assert!(result.is_err(), "`{function}` must not exist");
    }
    assert_eq!(f.treasury.balance(), 1_000);
}

#[test]
fn the_treasury_cannot_be_drained_through_the_token() {
    let f = setup(1_000);
    let thief = Address::generate(&f.e);
    // The thief signs a transfer out of the treasury. The token asks the
    // treasury for its authorisation, and the treasury never gives one.
    let result = f
        .token
        .mock_auths(&[MockAuth {
            address: &thief,
            invoke: &MockAuthInvoke {
                contract: &f.token.address,
                fn_name: "transfer",
                args: (f.treasury.address.clone(), thief.clone(), 1_000i128).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .try_transfer(&f.treasury.address, &thief, &1_000);
    assert!(result.is_err());
    assert_eq!(f.treasury.balance(), 1_000);
}

// ------------------------------------------------------------------ reads

#[test]
fn settings_are_readable_and_fixed() {
    let f = setup(77);
    assert_eq!(f.treasury.governor(), f.governor);
    assert_eq!(f.treasury.token(), f.token.address);
    assert_eq!(f.treasury.balance(), 77);
}

#[test]
fn deposits_are_plain_transfers() {
    let f = setup(0);
    let neighbour = Address::generate(&f.e);
    StellarAssetClient::new(&f.e, &f.token.address).mint(&neighbour, &500);
    f.token.transfer(&neighbour, &f.treasury.address, &120);
    assert_eq!(f.treasury.balance(), 120);
    assert_eq!(f.token.balance(&neighbour), 380);
}

// ------------------------------------------------------------ any SEP-41

/// A minimal token that is not a Stellar Asset Contract.
#[contract]
struct PlainToken;

#[contracttype]
enum PlainKey {
    Balance(Address),
}

#[contractimpl]
impl PlainToken {
    pub fn mint(e: Env, to: Address, amount: i128) {
        let key = PlainKey::Balance(to);
        let balance: i128 = e.storage().persistent().get(&key).unwrap_or(0);
        e.storage().persistent().set(&key, &(balance + amount));
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&PlainKey::Balance(id)).unwrap_or(0)
    }

    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let from_key = PlainKey::Balance(from);
        let to_key = PlainKey::Balance(to);
        let from_balance: i128 = e.storage().persistent().get(&from_key).unwrap_or(0);
        assert!(amount >= 0 && from_balance >= amount);
        let to_balance: i128 = e.storage().persistent().get(&to_key).unwrap_or(0);
        e.storage().persistent().set(&from_key, &(from_balance - amount));
        e.storage().persistent().set(&to_key, &(to_balance + amount));
    }
}

#[test]
fn works_with_a_token_that_is_not_a_stellar_asset_contract() {
    let e = Env::default();
    e.mock_all_auths();
    let governor = Address::generate(&e);
    let token = e.register(PlainToken, ());
    let treasury = TreasuryClient::new(&e, &e.register(Treasury, (governor, token.clone())));
    let token = PlainTokenClient::new(&e, &token);
    token.mint(&treasury.address, &900);
    let recipient = Address::generate(&e);

    treasury.pay(&recipient, &300);

    assert_eq!(treasury.balance(), 600);
    assert_eq!(token.balance(&recipient), 300);
    assert_eq!(code(treasury.try_pay(&recipient, &601)), 300);
}

#[test]
#[should_panic]
fn creation_fails_when_the_token_is_not_a_contract() {
    let e = Env::default();
    let not_a_token = Address::generate(&e);
    e.register(Treasury, (Address::generate(&e), not_a_token));
}

// -------------------------------------------------------------------- ttl

#[test]
fn anyone_can_keep_an_idle_treasury_alive() {
    let f = setup(10);
    let three_weeks = 21 * 17_280;
    f.e.ledger().set_sequence_number(f.e.ledger().sequence() + three_weeks);
    f.e.set_auths(&[]);

    f.treasury.extend_ttl();

    f.e.as_contract(&f.treasury.address, || {
        assert_eq!(f.e.storage().instance().get_ttl(), TTL_EXTEND_TO);
    });
    assert_eq!(f.treasury.balance(), 10);
}
