import { writeFileSync } from 'node:fs';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { addVirtualAuthenticator } from './virtual-authenticator';

/**
 * The whole product flow, as a member would do it on a phone.
 *
 * Simulated chain (default): one browser profile creates an assembly, funds it, proposes
 * a payment, votes, waits and pays.
 *
 * Testnet (E2E_CHAIN=testnet): two browser profiles. The founder signs with E2E_FOUNDER
 * (`passkey`, the default, or `demo`); the second person joins through the invitation link
 * from another profile with E2E_SECOND (`demo`, the default, or `passkey`), is voted in,
 * and then votes on a payment that the treasury pays to them.
 *
 * Voting lasts one minute and the waiting period thirty seconds ("to try it now" preset),
 * so a run takes a few minutes. E2E_REPORT=<file> writes addresses and transaction hashes.
 */
const TESTNET = process.env.E2E_CHAIN === 'testnet';
const FOUNDER = (process.env.E2E_FOUNDER ?? 'passkey') as 'passkey' | 'demo';
const SECOND = (process.env.E2E_SECOND ?? 'demo') as 'passkey' | 'demo';
const SPONSOR = process.env.SPONSOR_URL ?? 'http://localhost:8787';

const NETWORK = { timeout: 120_000 };
const report: Record<string, unknown> = { chain: TESTNET ? 'testnet' : 'mock', founderSigner: FOUNDER, secondSigner: SECOND };

async function newProfile(browser: Browser, signer: 'passkey' | 'demo') {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log('[browser]', m.text()));
  if (TESTNET && signer === 'passkey') await addVirtualAuthenticator(page);
  profiles.push(page);
  return { context, page };
}

async function signIn(page: Page, name: string, signer: 'passkey' | 'demo') {
  await page.getByLabel('Tu nombre').fill(name);
  await page.getByTestId(TESTNET ? `enter-${signer}` : 'enter-simulated').click();
}

/** Vote, then see the proposal through its waiting period to the end. */
async function voteAndFinish(page: Page, others: (() => Promise<void>)[] = []) {
  await page.getByTestId('vote-for').click();
  await expect(page.getByText('Ya votaste en esta propuesta.')).toBeVisible(NETWORK);
  // Read once, with no waiting: the tally must already count the vote the page confirms.
  expect(await page.locator('.tally-for .tally-n').innerText()).toBe('1');
  for (const other of others) await other();
  // Voting closes after a minute; then anyone starts the waiting period.
  await page.getByTestId('queue').click({ timeout: 150_000 });
  await expect(page.getByTestId('stage')).toContainText('En plazo de espera', NETWORK);
  await expect(page.getByTestId('countdown')).toBeVisible();
  // And after the waiting period, anyone carries it out.
  await page.getByTestId('execute').click({ timeout: 150_000 });
  await expect(page.getByTestId('done')).toBeVisible(NETWORK);
}

const profiles: Page[] = [];
test.afterEach(async ({}, testInfo) => {
  // Profiles are opened by hand, so the failure screenshots are taken by hand too.
  if (testInfo.status === testInfo.expectedStatus) return;
  for (const [i, p] of profiles.entries()) {
    await p.screenshot({ path: testInfo.outputPath(`failed-profile-${i + 1}.png`), fullPage: true }).catch(() => undefined);
  }
});

test('create, fund, invite, vote, wait, pay', async ({ browser }) => {
  test.setTimeout(TESTNET ? 900_000 : 400_000);
  const founder = await newProfile(browser, FOUNDER);
  const page = founder.page;

  // The landing shows a real proposal and asks for nothing.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (!TESTNET) await expect(page.getByTestId('showcase')).toBeVisible();
  await expect(page.getByLabel('Tu nombre')).toHaveCount(0);

  // Create the assembly.
  await page.getByTestId('cta-create').click();
  await signIn(page, 'Rosa', FOUNDER);
  await page.getByLabel('Nombre de la asamblea').fill('Comité de Agua El Manzano', NETWORK);
  await page.getByTestId('create-submit').click();
  await expect(page.getByTestId('assembly-name')).toHaveText('Comité de Agua El Manzano', NETWORK);
  const home = page.url();
  const governor = home.split('/a/')[1]!;
  report.governor = governor;

  // Test funds.
  await page.getByTestId('fund').click();
  await expect(page.getByText('Se agregaron 1.000')).toBeVisible(NETWORK);
  await expect(page.locator('.treasury .sign-value')).toHaveText('1.000', NETWORK);

  let recipient: string;
  let second: Awaited<ReturnType<typeof newProfile>> | null = null;

  if (TESTNET) {
    // Invitation link, opened in another browser profile.
    await page.getByTestId('invite').click();
    await page.getByTestId('create-invitation').click();
    const link = await page.getByTestId('invitation-link').innerText(NETWORK);
    await expect(page.locator('.qr img')).toBeVisible();

    second = await newProfile(browser, SECOND);
    await second.page.goto(link);
    await expect(second.page.getByTestId('join-title')).toContainText('Comité de Agua El Manzano', NETWORK);
    await signIn(second.page, 'Pedro', SECOND);
    await expect(second.page.getByTestId('join-sent')).toBeVisible(NETWORK);
    recipient = (await second.page.getByTestId('my-address').innerText()).trim();
    report.second = recipient;

    // The founder sees the request and proposes admitting them; the assembly votes.
    await page.goto(home);
    await page.getByTestId('join-request').getByRole('link').click(NETWORK);
    await expect(page.getByLabel('Dirección de la persona')).toHaveValue(recipient);
    await page.getByTestId('submit-proposal').click();
    await expect(page.getByTestId('stage')).toContainText('En votación', NETWORK);
    report.addMemberProposal = page.url().split('/p/')[1];
    await voteAndFinish(page);
    await page.goto(home);
    await expect(page.locator('#members-title .count')).toHaveText('2', NETWORK);
  } else {
    await page.goto('/cuenta');
    recipient = (await page.getByTestId('my-address').innerText()).trim();
    await page.goto(home);
  }

  // A payment proposal.
  await page.getByTestId('new-proposal').click();
  await page.getByLabel('¿Cuánto?').fill('250');
  await page.getByLabel('¿A quién se le paga?').fill(recipient);
  await page.getByLabel('¿Para qué?').fill('Cambiar el clorador del estanque');
  await page.getByTestId('submit-proposal').click();
  await expect(page.getByTestId('stage')).toContainText('En votación', NETWORK);
  await expect(page.getByTestId('countdown')).toContainText('La votación cierra en');
  const proposalUrl = page.url();
  report.paymentProposal = proposalUrl.split('/p/')[1];

  // The founder votes; on testnet the second member votes too, from their own profile.
  await voteAndFinish(page, [
    async () => {
      if (!second) return;
      await second.page.goto(proposalUrl);
      await second.page.getByTestId('vote-for').click(NETWORK);
      await expect(second.page.getByText('Ya votaste en esta propuesta.')).toBeVisible(NETWORK);
      expect(await second.page.locator('.tally-for .tally-n').innerText()).toBe('2');
    },
  ]);
  await expect(page.getByTestId('stage')).toContainText('Pagada');

  // The money left the treasury.
  await page.goto(home);
  await expect(page.locator('.treasury .sign-value')).toHaveText('750', NETWORK);

  // The verify page lists the contracts.
  await page.getByTestId('verify-link').click();
  await expect(page.getByTestId('contracts')).toContainText(governor);

  if (TESTNET) {
    report.founder = await page.evaluate(() => {
      const demo = localStorage.getItem('demo-key/v1');
      return demo ? 'demo key (address on the account page)' : 'passkey account';
    });
    await page.goto('/cuenta');
    report.founder = (await page.getByTestId('my-address').innerText()).trim();
    const spend = await fetch(`${SPONSOR}/v1/spend/${governor}`).then((r) => r.json());
    report.sponsorSpend = { spentStroops: spend.spentStroops, transactions: spend.sponsoredTransactions, recent: spend.recent };
    const onboarding = await fetch(`${SPONSOR}/v1/spend/onboarding`).then((r) => r.json());
    report.onboardingRecent = onboarding.recent?.slice(0, 4);
  }
  if (process.env.E2E_REPORT) writeFileSync(process.env.E2E_REPORT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await founder.context.close();
  await second?.context.close();
});
