import { resolve } from 'node:path';
import { TESTNET_PASSPHRASE, loadConfig, loadOrCreateKeypair } from './config.ts';
import { RpcCatalog } from './catalog.ts';
import { RpcNetwork } from './network.ts';
import { buildServer } from './server.ts';
import { Sponsor } from './sponsor.ts';
import { Store } from './store.ts';

const STROOPS = 10_000_000;

async function main() {
  const config = loadConfig();
  const { keypair, generated } = loadOrCreateKeypair(config);
  const network = new RpcNetwork(config.rpcUrl, config.networkPassphrase, keypair);
  const store = new Store(resolve(config.dataDir, 'state.json'));
  store.clearReservations();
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
      console.log(`  factory      ${config.policy.factory ?? 'none yet (deployments file not found)'}`);
      if (config.policy.labAllow.length > 0) {
        console.log(`  DEVELOPMENT  also paying for: ${config.policy.labAllow.map((l) => `${l.contract}:${l.fn}`).join(', ')}`);
      }
    });
  });

  const stop = () => server.close(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
