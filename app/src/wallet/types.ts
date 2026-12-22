import type { xdr } from '@stellar/stellar-sdk';
import type { InvitationProof } from '../sponsor/api';

/**
 * How a person signs. Three kinds, and the UI always says which one is in use:
 *  - `passkey`: a smart account on chain controlled by a passkey on this device;
 *  - `demo`: a test key kept in this browser's storage, for devices without passkeys;
 *  - `simulated`: no chain at all, used only by the mock client.
 */
export type SignerKind = 'passkey' | 'demo' | 'simulated';

export interface Signer {
  kind: SignerKind;
  /** Address the contracts see: `C...` for a passkey account, `G...` for a demo key. */
  address: string;
  /** Sign one authorisation entry, valid until the given ledger. */
  signAuth(entry: xdr.SorobanAuthorizationEntry, validUntilLedger: number): Promise<xdr.SorobanAuthorizationEntry>;
  /** Prove control of the account to the sponsor (to create an invitation). */
  prove(challenge: Uint8Array): Promise<InvitationProof>;
}
