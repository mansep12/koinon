import { expect, test } from '@playwright/test';
import { addVirtualAuthenticator } from './virtual-authenticator';

/**
 * Plumbing proof on testnet: a passkey smart account authorises a contract call and the
 * sponsor pays for it. Needs the sponsor started with
 * SPONSOR_LAB_ALLOW=<native asset contract id>:approve.
 */
const step = (page: import('@playwright/test').Page, name: string) =>
  page.locator(`[data-testid=log] li[data-step="${name}"]`).last();

test('passkey account: sponsored deploy, then a sponsored call it authorised', async ({ page }) => {
  await addVirtualAuthenticator(page);
  page.on('console', (m) => m.type() === 'error' && console.log('[browser]', m.text()));
  await page.goto('/lab');

  await page.getByTestId('create-passkey').click();
  await expect(step(page, 'create-passkey')).toHaveAttribute('data-ok', /true|false/, { timeout: 120_000 });
  console.log('create-passkey ->', await step(page, 'create-passkey').innerText());
  await expect(step(page, 'create-passkey')).toHaveAttribute('data-ok', 'true');
  await expect(page.getByTestId('signer')).toContainText('passkey C');

  await page.getByTestId('approve').click();
  await expect(step(page, 'approve')).toHaveAttribute('data-ok', /true|false/, { timeout: 120_000 });
  console.log('approve ->', await step(page, 'approve').innerText());
  await expect(step(page, 'approve')).toHaveAttribute('data-ok', 'true');

  // A reload keeps the account: the passkey stays in the authenticator, the session in IndexedDB.
  await page.reload();
  await page.getByTestId('restore-passkey').click();
  await expect(step(page, 'restore-passkey')).toHaveAttribute('data-ok', 'true', { timeout: 60_000 });
  console.log('restore-passkey ->', await step(page, 'restore-passkey').innerText());
  await expect(page.getByTestId('signer')).toContainText('passkey C');
});

test('demo key: sponsored call signed by a key kept in the browser', async ({ page }) => {
  await page.goto('/lab');
  await page.getByTestId('create-demo').click();
  await expect(step(page, 'create-demo')).toHaveAttribute('data-ok', 'true', { timeout: 60_000 });
  await page.getByTestId('approve').click();
  await expect(step(page, 'approve')).toHaveAttribute('data-ok', /true|false/, { timeout: 120_000 });
  console.log('approve (demo key) ->', await step(page, 'approve').innerText());
  await expect(step(page, 'approve')).toHaveAttribute('data-ok', 'true');
});
