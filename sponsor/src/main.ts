import { existsSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { Archive, RpcEvents } from './archive.ts';
import { TESTNET_PASSPHRASE, loadConfig, loadOrCreateKeypair } from './config.ts';
import { RpcCatalog } from './catalog.ts';
import { RpcNetwork } from './network.ts';
import { buildServer } from './server.ts';
import { Sponsor } from './sponsor.ts';
import { Store } from './store.ts';

const STROOPS = 10_000_000;
const SIX_HOURS = 6 * 60 * 60 * 1000;

/** The state file of earlier versions is read once into the database and set aside. */
function openStore(dataDir: string): Store {
  const store = new Store(resolve(dataDir, 'sponsor.sqlite'));
  const legacy = resolve(dataDir, 'state.json');
  if (existsSync(legacy) && store.isEmpty()) {
    store.importLegacy(legacy, new Date());
    renameSync(legacy, `${legacy}.imported`);
    console.log(`Imported ${legacy} into the database; the file is kept as state.json.imported.`);
  }
  return store;
}

async function main() {
  const config = loadConfig();
  const { keypair, generated } = loadOrCreateKeypair(config);
  const network = new RpcNetwork(config.rpcUrl, config.networkPassphrase, keypair, config.channels);
  const store = openStore(config.dataDir);
  store.prune(new Date());
  setInterval(() => store.prune(new Date()), SIX_HOURS).unref();
  const catalog = new RpcCatalog(network.server, config);

  const balance = async (): Promise<string | null> => {
    try {
      const account = await network.server.getAccountEntry(keypair.publicKey());
      return account.balance.toString();
    } catch {
      return null;
    }
  };

  // Testnet convenience: a sponsor account that does not exist yet is created by friendbot.
  if ((await balance()) === null && config.networkPassphrase === TESTNET_PASSPHRASE) {
    console.log(`Funding sponsor account ${keypair.publicKey()} with friendbot…`);
    try {
      await network.server.requestAirdrop(keypair.publicKey());
    } catch (err) {
      console.error('Friendbot did not fund the account:', err instanceof Error ? err.message : err);
    }
  }

  // Channel accounts are created on the first start. If that fails now (no funds yet, RPC
  // down), the first sponsored transaction tries again.
  let channelsReady = true;
  try {
    await network.ensureChannels();
  } catch (err) {
    channelsReady = false;
    console.error('Channel accounts are not ready:', err instanceof Error ? err.message : err);
  }

  const archive = new Archive({ source: new RpcEvents(network.server), catalog, store, log: (m) => console.log(m) });
  archive.start();

  const sponsor = new Sponsor({
    networkPassphrase: config.networkPassphrase,
    config: config.policy,
    catalog,
    store,
    network,
  });
  const server = buildServer({
    config,
    sponsor,
    store,
    catalog,
    accountKeys: catalog,
    sponsorAddress: keypair.publicKey(),
    balance,
  });

  server.listen(config.port, () => {
    const b = balance();
    void b.then((stroops) => {
      console.log(`Sponsor service on http://localhost:${config.port}`);
      console.log(`  network      ${config.networkPassphrase}`);
      console.log(`  account      ${keypair.publicKey()}${generated ? ' (generated now, kept in data/sponsor-key.json)' : ''}`);
      console.log(`  balance      ${stroops === null ? 'account not found' : `${Number(stroops) / STROOPS} XLM`}`);
      console.log(`  channels     ${config.channels}${channelsReady ? '' : ' (not created yet)'}`);
      console.log(`  factory      ${config.policy.factory ?? 'none yet (deployments file not found)'}`);
      if (config.policy.labAllow.length > 0) {
        console.log(`  DEVELOPMENT  also paying for: ${config.policy.labAllow.map((l) => `${l.contract}:${l.fn}`).join(', ')}`);
      }
    });
  });

  const stop = () => {
    archive.stop();
    server.close(() => {
      store.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
