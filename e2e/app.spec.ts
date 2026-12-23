/** The built app in a real browser, with Testnet answered from recorded responses. */

import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = (name: string): any => JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url), 'utf8'));
const horizonData = fixture('horizon.json');
const rpcData = fixture('rpc-contract-call.json');
const project = JSON.parse(readFileSync(new URL('../src/lessons/project.json', import.meta.url), 'utf8'));

interface Network {
  responses: Record<string, any>;
  /** Paths containing this text wait until `release` is called. */
  hold(text: string): () => void;
  offline: boolean;
  /** What Stellar RPC answers. */
  rpc: any;
}

interface Heard {
  pulses: string[];
  muted: boolean;
}

const test = base.extend<{ network: Network; problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) problems.push(message.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
  network: [
    async ({ page }, use) => {
      let held: { text: string; wait: Promise<void> } | null = null;
      const network: Network = {
        responses: structuredClone(horizonData),
        offline: false,
        rpc: rpcData,
        hold(text) {
          let release = () => {};
          held = { text, wait: new Promise<void>((resolve) => (release = resolve)) };
          return release;
        },
      };
      await page.route('https://horizon-testnet.stellar.org/**', async (route) => {
        if (network.offline) return route.abort();
        const url = new URL(route.request().url());
        const path = `${url.pathname}${url.search}`;
        if (held && path.includes(held.text)) await held.wait;
        const body = network.responses[path];
        await route.fulfill({
          status: body ? 200 : 404,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(body ?? {}),
        });
      });
      await page.route('https://soroban-testnet.stellar.org/**', (route) =>
        route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(network.rpc) }),
      );
      await page.addInitScript(() => {
        const heard: unknown[] = [];
        (window as any).heard = heard;
        window.addEventListener('touchscore:tones', (event) => heard.push((event as CustomEvent).detail));
      });
      await use(network);
    },
    { auto: true },
  ],
});

const heard = (page: Page): Promise<Heard[]> => page.evaluate(() => (window as any).heard);
const rhythms = async (page: Page) => (await heard(page)).map((item) => item.pulses.join(' '));
const labels = (page: Page) => page.locator('#steps .step-label');
const status = (page: Page) => page.locator('#source-status');

test('lesson 1 is read on Play, sounds in order and links each step to its record', async ({ page }) => {
  await page.goto('/');
  await expect(status(page)).toContainText('Not read yet');
  await expect(labels(page)).toHaveText(['Step 1', 'Step 2', 'Step 3']);

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(status(page)).toContainText('Fresh read from Testnet Horizon');
  await expect(status(page)).toContainText('Every step matched the lesson');
  await expect(page.locator('#steps button').nth(2)).toHaveAttribute('aria-current', 'step');
  await expect(labels(page)).toHaveText(['1. Set account data', '2. Set account data', '3. Advance account counter']);
  await expect.poll(() => rhythms(page), { timeout: 10_000 }).toEqual(['short short', 'short short', 'short short long']);

  const step = project.lessons[0].steps[2];
  const detail = page.locator('#detail');
  await expect(detail).toContainText('Step 3 of 3: Advance account counter');
  await expect(detail.getByRole('link', { name: step.operationId })).toHaveAttribute('href', `https://horizon-testnet.stellar.org/operations/${step.operationId}`);
  await expect(detail.getByRole('link', { name: step.transactionHash })).toHaveAttribute('href', `https://horizon-testnet.stellar.org/transactions/${step.transactionHash}`);
  await expect(page.locator('#announcer')).toContainText('Step 3 of 3: Advance account counter. Rhythm: short, short, long.');
});

test('the whole lesson works from the keyboard, with sound muted', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('checkbox', { name: 'Mute' }).check();
  await page.getByRole('button', { name: 'Play', exact: true }).focus();
  await page.keyboard.press('c');
  const third = page.locator('#steps button').nth(2);
  await expect(third).toBeFocused();
  await expect(third).toHaveAttribute('aria-current', 'step');

  await page.keyboard.press('ArrowUp');
  const second = page.locator('#steps button').nth(1);
  await expect(second).toBeFocused();
  await expect(page.locator('#detail')).toContainText('Step 2 of 3');
  await page.keyboard.press('r');
  await page.keyboard.press('n');
  await expect(page.locator('#detail')).toContainText('Step 3 of 3');
  expect((await heard(page)).every((item) => item.muted)).toBe(true);
});

test('Play after replaying one step reads again and starts from the top', async ({ page }) => {
  await page.goto('/');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await page.locator('#steps button').nth(2).click();
  await expect.poll(() => rhythms(page)).toEqual(['short short long']);
  await expect(play).toBeVisible();
  await play.click();
  await expect.poll(() => rhythms(page), { timeout: 10_000 }).toEqual(['short short long', 'short short', 'short short', 'short short long']);
});

test('keyboard focus stays on the control that was used while records load and play', async ({ page, network }) => {
  const release = network.hold(project.lessons[0].steps[2].transactionHash);
  await page.goto('/');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('Reading from Stellar Testnet');
  await expect(play).toBeFocused();
  release();
  await expect.poll(async () => (await heard(page)).length, { timeout: 10_000 }).toBe(3);
  await expect(play).toBeFocused();

  const pause = page.getByRole('button', { name: 'Pause' });
  await play.click();
  await pause.focus();
  await page.keyboard.press('Enter');
  await expect(pause).toBeFocused();
});

test('single-letter keys do nothing outside the player', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Lesson 1' }).focus();
  await page.keyboard.press('p');
  await expect(status(page)).toContainText('Not read yet');
});

test('a slow old read cannot overwrite the page chosen after it', async ({ page, network }) => {
  const release = network.hold(project.lessons[0].steps[2].transactionHash);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(status(page)).toContainText('Reading from Stellar Testnet');

  await page.getByRole('link', { name: 'Public example' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(labels(page)).toHaveText(['1. Create account', '2. Create account', '3. Set account data']);
  release();

  await expect.poll(() => rhythms(page), { timeout: 10_000 }).toEqual(['long short', 'long short', 'short short']);
  await expect(labels(page)).toHaveText(['1. Create account', '2. Create account', '3. Set account data']);
  await expect(page.locator('#source-origin')).toContainText('not made by this project');
  await expect(page.locator('#detail')).toContainText('27440752212586497');
});

test('an unreachable source is said to be unavailable, and the recording only opens when asked', async ({ page, network }) => {
  network.offline = true;
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(status(page)).toHaveAttribute('data-state', 'unavailable');
  await expect(labels(page)).toHaveText(['Step 1', 'Step 2', 'Step 3']);
  expect(await heard(page)).toEqual([]);

  await page.getByRole('button', { name: 'Open the dated recording' }).click();
  await expect(status(page)).toHaveAttribute('data-state', 'recording');
  await expect(status(page)).toContainText('Nothing was read from the network');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await heard(page)).length, { timeout: 10_000 }).toBe(3);
  await expect(page.locator('#detail')).toContainText('not read just now');
});

test('a record that does not match the lesson stops playback', async ({ page, network }) => {
  const hash = project.lessons[0].steps[1].transactionHash;
  network.responses[`/transactions/${hash}`].source_account = `G${'A'.repeat(55)}`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(status(page)).toHaveAttribute('data-state', 'rejected');
  await expect(status(page)).toContainText('Step 2: the transaction is from another account');
  expect(await heard(page)).toEqual([]);
});

test('a type without its own rhythm keeps its exact label and uses the fallback', async ({ page, network }) => {
  const step = project.lessons[0].steps[0];
  const path = `/transactions/${step.transactionHash}/operations?order=asc&limit=101`;
  network.responses[path]._embedded.records[0].type = 'clawback';
  await page.goto(`/#/look/${step.transactionHash}`);
  await expect(labels(page)).toHaveText(['1. Other action: clawback']);
  await expect(page.locator('#detail')).toContainText('shared sound for types without their own');
});

test('a contract call names its function and event', async ({ page }) => {
  await page.goto('/#/lesson/contract-call');
  await page.getByRole('button', { name: 'Find the change' }).click();
  await expect(page.locator('#detail')).toContainText('Contract call: transfer');
  await expect(page.getByTestId('events')).toHaveText('transfer');
});

const expired = { jsonrpc: '2.0', id: 1, result: { status: 'NOT_FOUND' } };

test('once RPC drops the transaction, the saved event is shown and labelled as a copy', async ({ page, network }) => {
  network.rpc = expired;
  await page.goto('/#/lesson/contract-call');
  await page.getByRole('button', { name: 'Find the change' }).click();
  const events = page.getByTestId('events');
  await expect(events).toContainText('transfer (saved copy from 2026-12-23');
  await expect(events).toContainText('not read just now. Stellar RPC no longer holds this transaction');
  await expect(events).toHaveAttribute('data-source', 'saved');
});

test('the recording carries the saved event', async ({ page, network }) => {
  network.offline = true;
  await page.goto('/#/lesson/contract-call');
  await page.getByRole('button', { name: 'Find the change' }).click();
  await page.getByRole('button', { name: 'Open the dated recording' }).click();
  await page.getByRole('button', { name: 'Find the change' }).click();
  await expect(page.getByTestId('events')).toContainText('It is part of the recording.');
});

test('a call with no saved copy still says its events are gone', async ({ page, network }) => {
  network.rpc = expired;
  const step = project.lessons[0].steps[0];
  const call = network.responses[`/transactions/${project.lessons[1].steps[2].transactionHash}/operations?order=asc&limit=101`]._embedded.records[0];
  const record = network.responses[`/transactions/${step.transactionHash}/operations?order=asc&limit=101`]._embedded.records[0];
  Object.assign(record, { type: call.type, function: call.function, parameters: call.parameters });
  await page.goto(`/#/look/${step.transactionHash}`);
  await expect(page.getByTestId('events')).toHaveText('No longer available: Stellar RPC keeps about a week of transactions.');
});

test('listen and answer hides the names until the answer is checked', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Listen and answer' }).click();
  await expect(page.getByRole('group', { name: /first to sound different/ })).toBeVisible({ timeout: 15_000 });
  await expect(labels(page)).toHaveText(['Step 1', 'Step 2', 'Step 3']);
  await expect(page.locator('#steps .rhythm-words')).toHaveCount(0);
  await expect(page.locator('#detail')).toBeEmpty();

  await page.getByRole('radio', { name: 'Step 3' }).check();
  await page.getByRole('button', { name: 'Check my answer' }).click();
  const result = page.locator('#challenge .result');
  await expect(result).toContainText('Correct. Step 3 is the first to sound different: Advance account counter');
  await expect(result).toBeFocused();
  await expect(labels(page).nth(2)).toHaveText('3. Advance account counter');
});

test('a built lesson can be shared by link and is read again when opened', async ({ page }) => {
  await page.goto(`/#/look/${project.sourceAccount}`);
  await expect(status(page)).toContainText('Fresh read');
  await page.getByRole('button', { name: 'Add all to my lesson' }).click();
  // Moving or removing a step keeps keyboard focus inside the list.
  const focusedInList = () => page.evaluate(() => Boolean(document.activeElement?.closest('.builder-list')));
  await page.getByRole('button', { name: /^Earlier step 2,/ }).press('Enter');
  expect(await focusedInList()).toBe(true);
  await page.getByRole('button', { name: /^Later step 1,/ }).press('Enter');
  expect(await focusedInList()).toBe(true);
  await page.getByRole('button', { name: /^Remove step 1,/ }).press('Enter');
  expect(await focusedInList()).toBe(true);
  await page.getByLabel('Lesson title').fill('My <b>class</b> lesson');
  await page.getByRole('button', { name: 'Create lesson link' }).click();
  const link = await page.getByRole('textbox', { name: 'Lesson link' }).inputValue();

  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.locator('#source-heading')).toHaveText('My <b>class</b> lesson');
  await expect(page.locator('#source-origin')).toContainText('come from whoever made the link');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(status(page)).toContainText('Every step matched the lesson');
});

test('lookup explains input it cannot read', async ({ page }) => {
  await page.goto('/#/look');
  await page.getByLabel(/Transaction hash/).fill('hello');
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Enter a transaction hash');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no automatically detectable accessibility problems (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/#/lesson/contract-call');
    await page.getByRole('button', { name: 'Find the change' }).click();
    await expect(page.getByTestId('events')).toHaveText('transfer');
    await page.getByRole('button', { name: 'Add this step to my lesson' }).click();
    await page.getByRole('heading', { name: 'Practice the rhythms' }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test('fits a narrow phone screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('#detail')).toContainText('Step');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
