//! Shared test fixture: one assembly with its three contracts and a token.

use assembly_governor::{AssemblyGovernor, AssemblyGovernorClient};
use assembly_membership::{Membership, MembershipClient};
use assembly_treasury::{Treasury, TreasuryClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    xdr::ScErrorType,
    Address, BytesN, Env, InvokeError, String, Vec,
};

pub const VOTING_PERIOD: u32 = 12;
pub const EXECUTION_DELAY: u32 = 6;
pub const QUORUM_BPS: u32 = 5_000;
pub const START_LEDGER: u32 = 1_000;

pub const AGAINST: u32 = 0;
pub const FOR: u32 = 1;
pub const ABSTAIN: u32 = 2;

// Error codes, as documented in the README.
pub const E_OPERATION_NOT_READY: u32 = 4002;
pub const E_PROPOSAL_NOT_FOUND: u32 = 4200;
pub const E_NOT_A_MEMBER_PROPOSER: u32 = 4202;
pub const E_PROPOSAL_NOT_ACTIVE: u32 = 4205;
pub const E_PROPOSAL_NOT_SUCCESSFUL: u32 = 4206;
pub const E_PROPOSAL_NOT_QUEUED: u32 = 4207;
pub const E_PROPOSAL_ALREADY_EXECUTED: u32 = 4208;
pub const E_ALREADY_VOTED: u32 = 4216;
pub const E_INVALID_VOTE_TYPE: u32 = 4217;
pub const E_INVALID_AMOUNT: u32 = 110;
pub const E_REASON_TOO_LONG: u32 = 111;
pub const E_NOT_MEMBER_AT_SNAPSHOT: u32 = 112;
pub const E_ALREADY_MEMBER: u32 = 200;
pub const E_NOT_MEMBER: u32 = 201;
pub const E_LAST_MEMBER: u32 = 205;
pub const E_INSUFFICIENT_BALANCE: u32 = 300;

/// Error code of a call rejected by contract code.
pub fn code<T, C, E: Into<soroban_sdk::Error>>(
    result: Result<Result<T, C>, Result<E, InvokeError>>,
) -> u32 {
    match result {
        Err(Ok(error)) => {
            let error: soroban_sdk::Error = error.into();
            assert!(error.is_type(ScErrorType::Contract), "not a contract error: {error:?}");
            error.get_code()
        }
        Err(Err(InvokeError::Contract(code))) => code,
        Err(Err(InvokeError::Abort)) => panic!("rejected without a contract error code"),
        Ok(_) => panic!("the call was accepted"),
    }
}

/// Whether a call was rejected by the host for lack of authorisation, as
/// opposed to being rejected by contract code.
pub fn unauthorized<T, C, E: Into<soroban_sdk::Error>>(
    result: Result<Result<T, C>, Result<E, InvokeError>>,
) -> bool {
    match result {
        Err(Ok(error)) => !Into::<soroban_sdk::Error>::into(error).is_type(ScErrorType::Contract),
        Err(Err(InvokeError::Abort)) => true,
        _ => false,
    }
}

pub struct Assembly<'a> {
    pub e: Env,
    pub governor: AssemblyGovernorClient<'a>,
    pub membership: MembershipClient<'a>,
    pub treasury: TreasuryClient<'a>,
    pub token: TokenClient<'a>,
    pub token_admin: StellarAssetClient<'a>,
    pub members: std::vec::Vec<Address>,
}

impl Assembly<'_> {
    /// An assembly of `member_count` founders with the default rules.
    pub fn new(member_count: u32) -> Self {
        Self::with_rules(member_count, VOTING_PERIOD, QUORUM_BPS, EXECUTION_DELAY)
    }

    pub fn with_rules(member_count: u32, voting_period: u32, quorum_bps: u32, delay: u32) -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_sequence_number(START_LEDGER);

        let issuer = Address::generate(&e);
        let sac = e.register_stellar_asset_contract_v2(issuer);
        let token_address = sac.address();

        let members: std::vec::Vec<Address> =
            (0..member_count).map(|_| Address::generate(&e)).collect();
        let mut founders = Vec::new(&e);
        for member in &members {
            founders.push_back(member.clone());
        }

        let governor_address = Address::generate(&e);
        let membership_address = Address::generate(&e);
        let treasury_address = Address::generate(&e);
        e.register_at(&membership_address, Membership, (governor_address.clone(), founders));
        e.register_at(
            &treasury_address,
            Treasury,
            (governor_address.clone(), token_address.clone()),
        );
        e.register_at(
            &governor_address,
            AssemblyGovernor,
            (
                String::from_str(&e, "Junta de Vecinos Villa Los Aromos"),
                membership_address.clone(),
                treasury_address.clone(),
                token_address.clone(),
                voting_period,
                quorum_bps,
                delay,
            ),
        );

        let assembly = Assembly {
            governor: AssemblyGovernorClient::new(&e, &governor_address),
            membership: MembershipClient::new(&e, &membership_address),
            treasury: TreasuryClient::new(&e, &treasury_address),
            token: TokenClient::new(&e, &token_address),
            token_admin: StellarAssetClient::new(&e, &token_address),
            members,
            e,
        };
        // Proposing needs membership on the previous ledger.
        assembly.advance(1);
        assembly
    }

    pub fn ledger(&self) -> u32 {
        self.e.ledger().sequence()
    }

    pub fn advance(&self, ledgers: u32) {
        self.go_to(self.ledger() + ledgers);
    }

    pub fn go_to(&self, ledger: u32) {
        self.e.ledger().set_sequence_number(ledger);
    }

    pub fn fund(&self, amount: i128) {
        self.token_admin.mint(&self.treasury.address, &amount);
    }

    pub fn text(&self, value: &str) -> String {
        String::from_str(&self.e, value)
    }

    pub fn outsider(&self) -> Address {
        Address::generate(&self.e)
    }

    /// Member 0 proposes a payment; voting is open when this returns.
    pub fn propose_payment(&self, recipient: &Address, amount: i128) -> BytesN<32> {
        let reason = self.text("Reparar el techo de la sede");
        let id = self.governor.propose_payment(&self.members[0], recipient, &amount, &reason);
        // Voting opens on the ledger after creation.
        self.advance(1);
        id
    }

    /// Member 0 proposes admitting `member`; voting is open when this returns.
    pub fn propose_add(&self, member: &Address) -> BytesN<32> {
        let reason = self.text("Nueva vecina del pasaje 3");
        let id = self.governor.propose_add_member(&self.members[0], member, &reason);
        self.advance(1);
        id
    }

    /// Member 0 proposes removing `member`; voting is open when this returns.
    pub fn propose_remove(&self, member: &Address) -> BytesN<32> {
        let reason = self.text("Se cambió de comuna");
        let id = self.governor.propose_remove_member(&self.members[0], member, &reason);
        self.advance(1);
        id
    }

    /// Passes a proposal with the given voters and executes it.
    pub fn pass_and_execute(&self, id: &BytesN<32>, voters: &[usize]) {
        self.pass_and_wait(id, voters);
        self.governor.execute(id);
    }

    /// Casts `support` from the members at the given positions.
    pub fn vote(&self, id: &BytesN<32>, voters: &[usize], support: u32) {
        for voter in voters {
            self.governor.cast_vote(&self.members[*voter], id, &support);
        }
    }

    /// Moves past the end of the voting period.
    pub fn end_voting(&self, id: &BytesN<32>) {
        let end = self.governor.proposal(id).vote_end;
        self.go_to(end + 1);
    }

    /// Votes for with the given members, ends voting, queues and waits out the delay.
    pub fn pass_and_wait(&self, id: &BytesN<32>, voters: &[usize]) {
        self.vote(id, voters, FOR);
        self.end_voting(id);
        let eta = self.governor.queue(id);
        self.go_to(eta);
    }
}
