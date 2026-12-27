const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
let server, browser, origin;

before(async () => {
  server = http.createServer((req, res) => {
    if (!/^\/[\w-]+\.(?:html|js|css)$/.test(req.url)) return res.writeHead(404).end();
    try {
      const bytes = readFileSync(path.join(root, req.url.slice(1)));
      res.writeHead(200, { 'Content-Type': types[path.extname(req.url)] }).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.CORE_TEST_BROWSER;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
  console.log('Chromium ' + browser.version());
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function withDemoTabs(run) {
  const context = await browser.newContext();
  try {
    await context.route('**/*', route => route.request().url().startsWith(origin + '/')
      ? route.continue() : route.abort());
    const first = await context.newPage();
    const second = await context.newPage();
    for (const page of [first, second]) {
      page.setDefaultTimeout(5000);
      await page.goto(origin + '/index.html');
      await page.locator('#open-demo').click();
      await page.waitForURL('**/dashboard.html');
    }
    await run(first, second);
  } finally {
    await context.close();
  }
}

async function store(page) {
  return page.evaluate(() => Object.fromEntries(['products', 'receipts', 'deliveries', 'moveHistory']
    .map(key => [key, JSON.parse(localStorage.getItem(key) || '[]')])));
}

async function openSeedReceipt(page) {
  await page.locator('a[href="receipts.html"]').click();
  await page.getByRole('row').filter({ hasText: 'SupplierCo Ltd' }).click();
}

const validateReceipt = page => page.getByRole('button', { name: /Validate & Update Stock/ }).click();
const quantity = (state, id) => state.products.find(product => product.id === id).onHand;
const outcome = (state, id) => state.receipts.find(item => item.id === id).status;
const messages = page => page.locator('#detail-alert').textContent();

test('an open delivery rejects validation after another tab changes its stock', async () => {
  await withDemoTabs(async (first, second) => {
    const initial = await store(first);
    const productId = initial.receipts[0].lines[0].productId;
    await second.locator('a[href="delivery.html"]').click();
    await second.getByRole('button', { name: '+ New Delivery', exact: true }).click();
    await second.locator('#del-destination').fill('Synthetic stale delivery');
    await second.locator('.line-product').selectOption(productId);
    await second.locator('.line-qty').fill('5');
    await second.getByRole('button', { name: 'Save Delivery', exact: true }).click();
    await second.getByRole('row').filter({ hasText: 'Synthetic stale delivery' }).click();
    await openSeedReceipt(first);
    await validateReceipt(first);
    const beforeStaleClick = await store(second);
    assert.equal(quantity(beforeStaleClick, productId), quantity(initial, productId) + 20);
    await second.getByRole('button', { name: /Validate & Deduct Stock/ }).click();
    const afterStaleClick = await store(first);
    assert.equal(quantity(afterStaleClick, productId), quantity(beforeStaleClick, productId),
      'The stale delivery must not change stock');
    assert.deepEqual(afterStaleClick, beforeStaleClick);
    assert.match(await messages(second), /changed.*reopen/i);
    await second.locator('#detail-modal .modal-close').click();
    await second.getByRole('row').filter({ hasText: 'Synthetic stale delivery' }).click();
    await second.getByRole('button', { name: /Validate & Deduct Stock/ }).click();
    assert.equal(quantity(await store(first), productId), quantity(beforeStaleClick, productId) - 5);
  });
});

for (const failKey of ['receipts', 'moveHistory']) {
  test('a ' + failKey + ' quota failure rolls back the receipt and permits one safe retry in the other tab', async () => {
    await withDemoTabs(async (first, second) => {
      await openSeedReceipt(first);
      await openSeedReceipt(second);
      const initial = await store(second);
      const receipt = initial.receipts[0];
      const productId = receipt.lines[0].productId;
      const pageErrors = [];
      first.on('pageerror', error => pageErrors.push(error.message));
      await first.evaluate(keyToFail => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === localStorage && key === keyToFail) {
            Storage.prototype.setItem = setItem;
            throw new DOMException('Synthetic storage limit', 'QuotaExceededError');
          }
          return setItem.call(this, key, value);
        };
      }, failKey);
      await validateReceipt(first);
      const afterFailure = await store(second);
      const alert = await messages(first);
      if (outcome(afterFailure, receipt.id) === 'Ready') await validateReceipt(second);
      const afterRetry = await store(first);
      console.log(failKey + ' failure: stock ' + quantity(initial, productId) + ' → ' +
        quantity(afterFailure, productId) + ' → ' + quantity(afterRetry, productId) +
        ', after failure status ' + outcome(afterFailure, receipt.id));
      assert.equal(quantity(afterFailure, productId), quantity(initial, productId), 'A failed save must not change stock');
      assert.deepEqual(afterFailure, initial, 'A failed save must preserve quantities, ready status and history');
      assert.match(alert, /could not save.*rolled back/i);
      assert.deepEqual(pageErrors, []);
      assert.equal(outcome(afterRetry, receipt.id), 'Done');
      for (const line of receipt.lines) {
        assert.equal(quantity(afterRetry, line.productId), quantity(initial, line.productId) + line.qty);
      }
      const moves = afterRetry.moveHistory.filter(move => move.refId === receipt.id);
      assert.equal(moves.length, receipt.lines.length);
      for (const line of receipt.lines) assert.ok(moves.some(move => move.productId === line.productId && move.qty === line.qty));
    });
  });
}

test('an unsuccessful rollback warns the operator and blocks retry in the current dialog', async () => {
  await withDemoTabs(async (first, second) => {
    await openSeedReceipt(first);
    await openSeedReceipt(second);
    const initial = await store(second);
    const receipt = initial.receipts[0];
    const productId = receipt.lines[0].productId;
    await first.evaluate(() => {
      const setItem = Storage.prototype.setItem;
      let receiptWriteFailed = false;
      Storage.prototype.setItem = function (key, value) {
        if (this === localStorage && (key === 'receipts' || (key === 'products' && receiptWriteFailed))) {
          receiptWriteFailed = true;
          throw new DOMException('Synthetic persistent storage failure', 'QuotaExceededError');
        }
        return setItem.call(this, key, value);
      };
    });
    await validateReceipt(first);
    assert.match(await messages(first), /could not save or fully roll back/i);
    assert.equal(await first.getByRole('button', { name: /Validate & Update Stock/ }).isDisabled(), true);
    const unresolved = await store(second);
    assert.equal(quantity(unresolved, productId), quantity(initial, productId) + 20);
    await validateReceipt(second);
    assert.match(await messages(second), /changed.*reopen/i);
    assert.deepEqual(await store(first), unresolved);
  });
});
