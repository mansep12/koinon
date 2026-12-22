/**
 * `pnpm demo`: runs the whole flow on testnet with no interaction, prints a
 * table of checks and exits non-zero if any of them failed.
 *
 * It uses the contracts listed in `deployments/testnet.json`. If they are not
 * on the network (testnet is reset from time to time) or differ from the
 * WebAssembly files in this repository, it deploys them again first and
 * rewrites that file. `--redeploy` forces that.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { scValToNative } from '@stellar/stellar-sdk';
import { bytesToHex, type Deployment, simulate } from 'assembly-sdk';

import { ASSET_CODE, type FlowResult, RULES, runFlow } from './flow';
import { contractExists, WASM_NAMES, wasmFiles } from './lib/chain';
import { contractLink, elapsedSeconds, log, type Network, network, ROOT } from './lib/env';
import { renderTable, saveRun } from './lib/report';

const DEPLOYMENT_FILE = resolve(ROOT, 'deployments/testnet.json');
/** Git-ignored. Holds the keys of the deployer and of the test token issuer. */
const KEYS_FILE = resolve(ROOT, '.env.deploy');

export const VERSIONS = {
  protocol: '30',
  'stellar-cli': '30.0.1',
  rustc: '1.100.1',
  'soroban-sdk': '30.0.0',
  'stellar-governance':
    '0.8.0 (OpenZeppelin, vendored from ddc327eb92d63709436da3a8455f641c2d5476c5)',
  '@stellar/stellar-sdk': '17.4.0',
};

function loadDeployment(): Deployment | undefined {
  if (!existsSync(DEPLOYMENT_FILE)) return undefined;
  return JSON.parse(readFileSync(DEPLOYMENT_FILE, 'utf8')) as Deployment;
}

/** Whether the deployed factory exists and was built from the files in this repository. */
async function isCurrent(net: Network, deployment: Deployment): Promise<string | undefined> {
  if (!(await contractExists(net, deployment.factory.contractId))) {
    return 'the factory is not on the network (testnet may have been reset)';
  }
  const stored = scValToNative(
    (
      await simulate(net, {
        contract: deployment.factory.contractId,
        method: 'wasm_hashes',
        args: [],
        signers: [],
      })
    ).returnValue,
  ) as Record<string, Uint8Array>;
  const local = wasmFiles();
  for (const name of WASM_NAMES) {
    if (name === 'factory') continue;
    if (bytesToHex(stored[name] ?? new Uint8Array()) !== local[name].hash) {
      return `the deployed ${name} contract differs from ${local[name].file}`;
    }
  }
  if (deployment.wasm.factory.hash !== local.factory.hash) {
    return `the deployed factory contract differs from ${local.factory.file}`;
  }
  return undefined;
}

function writeDeployment(net: Network, flow: FlowResult): void {
  const { deployed, assembly, token } = flow;
  if (!deployed || !assembly) return;
  const deployment: Deployment = {
    network: 'testnet',
    networkPassphrase: net.networkPassphrase,
    rpcUrl: net.rpcUrl,
    explorer: net.explorer,
    deployedAt: new Date().toISOString(),
    deployedLedger: deployed.ledger,
    deployer: deployed.deployer.publicKey(),
    versions: VERSIONS,
    factory: {
      contractId: deployed.factory.contractId,
      wasmHash: deployed.factory.wasm.factory.hash,
      deployTx: deployed.factory.deployTx,
    },
    wasm: deployed.factory.wasm,
    token: {
      contractId: token.contractId,
      assetCode: ASSET_CODE,
      issuer: deployed.issuer.publicKey(),
      decimals: 7,
      deployTx: token.deployTx,
    },
    showcase: { ...assembly, token: token.contractId, ...RULES },
  };
  writeFileSync(DEPLOYMENT_FILE, `${JSON.stringify(deployment, null, 2)}\n`);
  writeFileSync(
    KEYS_FILE,
    [
      '# Testnet keys of the deployment in deployments/testnet.json. Git-ignored. Never commit.',
      `DEPLOYER_SECRET=${deployed.deployer.secret()}`,
      '# Issuer of the test token: can mint test funds for new assemblies.',
      `TEST_TOKEN_ISSUER_SECRET=${deployed.issuer.secret()}`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  log('wrote deployments/testnet.json (keys in .env.deploy, which git ignores)');
}

async function main(): Promise<number> {
  const net = network();
  const health = await net.server.getHealth();
  const info = await net.server.getNetwork();
  log(`testnet RPC ${net.rpcUrl}: ${health.status}, protocol ${info.protocolVersion}`);

  let deployment = loadDeployment();
  let reason = process.argv.includes('--redeploy') ? 'redeploy requested' : undefined;
  if (!reason && !deployment) reason = 'deployments/testnet.json does not exist';
  if (!reason && deployment) reason = await isCurrent(net, deployment);
  if (reason) {
    log(`deploying the contracts first: ${reason}`);
    deployment = undefined;
  } else if (deployment) {
    log(`using the factory at ${deployment.factory.contractId}`);
  }

  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const flow = await runFlow(net, {
    factory: deployment?.factory.contractId,
    assemblyName: deployment ? `Demo ${stamp} UTC` : 'Junta de Vecinos El Canelo (demo)',
  });
  if (flow.deployed && flow.assembly && flow.checks.every((check) => check.pass)) {
    writeDeployment(net, flow);
  }

  const factory = deployment?.factory.contractId ?? flow.deployed?.factory.contractId;
  const failed = flow.checks.filter((check) => !check.pass);
  const rejections = flow.checks.filter((check) => check.group !== 'flow');
  const onChain = rejections.filter((check) => check.evidence === 'failed transaction');
  const saved = saveRun(
    {
      ...flow.run,
      versions: { ...VERSIONS, protocol: String(info.protocolVersion) },
      deployedInThisRun: Boolean(flow.deployed),
    },
    flow.checks,
  );

  console.log(`\n${renderTable(flow.checks)}\n`);
  if (factory) console.log(`Factory   ${contractLink(net, factory)}`);
  if (flow.assembly) {
    console.log(`Governor  ${contractLink(net, flow.assembly.governor)}`);
    console.log(`Members   ${contractLink(net, flow.assembly.membership)}`);
    console.log(`Treasury  ${contractLink(net, flow.assembly.treasury)}`);
  }
  console.log(
    `Token     ${contractLink(net, flow.token.contractId)} (${ASSET_CODE}, issued by this run, no value)`,
  );
  console.log(
    `\n${flow.checks.length - failed.length} of ${flow.checks.length} checks passed in ${elapsedSeconds()} s. ` +
      `${rejections.length} rejections shown, ${onChain.length} of them as failed transactions on chain, ` +
      `the rest by asking the network without sending.`,
  );
  console.log(`Saved to ${saved}`);
  if (failed.length > 0 || flow.checks.length === 0) {
    console.log(`\nRESULT: FAIL (${failed.map((check) => `#${check.n}`).join(', ')})`);
    return 1;
  }
  console.log('\nRESULT: PASS');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    console.log('\nRESULT: FAIL (the run stopped with an error)');
    process.exit(1);
  },
);
