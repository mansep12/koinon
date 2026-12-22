import { Address, StrKey, hash, xdr } from '@stellar/stellar-sdk';
import { refuse, type SponsorRequest } from './types.ts';

/** What the request asks the sponsor to pay for, after decoding the XDR. */
export type Decoded =
  | {
      kind: 'call';
      func: xdr.HostFunction;
      auth: xdr.SorobanAuthorizationEntry[];
      contract: string;
      fn: string;
      args: xdr.ScVal[];
    }
  | {
      kind: 'create';
      func: xdr.HostFunction;
      auth: xdr.SorobanAuthorizationEntry[];
      wasmHash: string;
      deployer: string;
      /** Address the new contract will have. */
      newAddress: string;
    };

const MAX_AUTH_ENTRIES = 8;
const MAX_XDR_CHARS = 64_000;

const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

export function decodeRequest(body: unknown, networkPassphrase: string): Decoded {
  if (!body || typeof body !== 'object') refuse('BAD_REQUEST', 'Body must be a JSON object.');
  const { func, auth } = body as Partial<SponsorRequest>;
  if (typeof func !== 'string' || func.length === 0 || func.length > MAX_XDR_CHARS) {
    refuse('BAD_REQUEST', '`func` must be the base64 XDR of a HostFunction.');
  }
  if (!Array.isArray(auth) || auth.length > MAX_AUTH_ENTRIES || auth.some((a) => typeof a !== 'string')) {
    refuse('BAD_REQUEST', `\`auth\` must be an array of at most ${MAX_AUTH_ENTRIES} base64 XDR entries.`);
  }

  let hostFn: xdr.HostFunction;
  let entries: xdr.SorobanAuthorizationEntry[];
  try {
    hostFn = xdr.HostFunction.fromXDR(func, 'base64');
    entries = auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, 'base64'));
  } catch {
    refuse('BAD_REQUEST', 'Could not decode `func` or `auth` as XDR.');
  }

  if (hostFn.type === 'hostFunctionTypeInvokeContract') {
    const call = hostFn.invokeContract;
    return {
      kind: 'call',
      func: hostFn,
      auth: entries,
      contract: Address.fromScAddress(call.contractAddress).toString(),
      fn: call.functionName.toString(),
      args: call.args,
    };
  }

  if (hostFn.type === 'hostFunctionTypeCreateContractV2') {
    const create = hostFn.createContractV2;
    if (create.executable.type !== 'contractExecutableWasm') {
      refuse('UNSUPPORTED_OPERATION', 'Only contracts created from an uploaded WASM are sponsored.');
    }
    if (create.contractIdPreimage.type !== 'contractIdPreimageFromAddress') {
      refuse('UNSUPPORTED_OPERATION', 'Only address-derived contract ids are sponsored.');
    }
    const preimage = new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(networkPassphrase)),
      contractIdPreimage: create.contractIdPreimage,
    });
    const contractId = hash(xdr.HashIdPreimage.envelopeTypeContractId(preimage).toXDR());
    return {
      kind: 'create',
      func: hostFn,
      auth: entries,
      wasmHash: toHex(create.executable.value.toBytes()),
      deployer: Address.fromScAddress(create.contractIdPreimage.fromAddress.address).toString(),
      newAddress: StrKey.encodeContract(Buffer.from(contractId)),
    };
  }

  refuse('UNSUPPORTED_OPERATION', 'Only contract calls and account creation are sponsored.');
}

/** Address that signed an authorisation entry, or null when it rides on the transaction source. */
export function signerOf(entry: xdr.SorobanAuthorizationEntry): string | null {
  const c = entry.credentials;
  switch (c.type) {
    case 'sorobanCredentialsSourceAccount':
      return null;
    case 'sorobanCredentialsAddress':
      return Address.fromScAddress(c.address.address).toString();
    case 'sorobanCredentialsAddressV2':
      return Address.fromScAddress(c.addressV2.address).toString();
    case 'sorobanCredentialsAddressWithDelegates':
      return Address.fromScAddress(c.addressWithDelegates.addressCredentials.address).toString();
  }
}

/** True when the entry authorises exactly the host function being sponsored (sub-calls allowed). */
export function rootMatches(entry: xdr.SorobanAuthorizationEntry, func: xdr.HostFunction): boolean {
  const root = entry.rootInvocation.function;
  if (func.type === 'hostFunctionTypeInvokeContract' && root.type === 'sorobanAuthorizedFunctionTypeContractFn') {
    return root.contractFn.toXDR('base64') === func.invokeContract.toXDR('base64');
  }
  if (
    func.type === 'hostFunctionTypeCreateContractV2' &&
    root.type === 'sorobanAuthorizedFunctionTypeCreateContractV2HostFn'
  ) {
    return root.createContractV2HostFn.toXDR('base64') === func.createContractV2.toXDR('base64');
  }
  return false;
}

/** First argument as an address string, or null when it is not an address. */
export function firstAddressArg(args: xdr.ScVal[]): string | null {
  const first = args[0];
  if (!first || first.type !== 'scvAddress') return null;
  try {
    return Address.fromScVal(first).toString();
  } catch {
    return null;
  }
}
