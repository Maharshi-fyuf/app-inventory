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
  console.log('Browser: Chromium ' + browser.version());
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

const flows = [
  { file: 'receipts', label: 'Receipt', collection: 'receipts', party: 'rec-source', sign: 1 },
  { file: 'delivery', label: 'Delivery', collection: 'deliveries', party: 'del-destination', sign: -1 },
];

async function withDemo(flow, run) {
  const context = await browser.newContext();
  try {
    await context.route('**/*', route => route.request().url().startsWith(origin + '/')
      ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(origin + '/index.html');
    await page.getByRole('button', { name: /Open demo/ }).click();
    await page.waitForURL('**/dashboard.html');
    await page.locator('a[href="' + flow.file + '.html"]').click();
    await page.waitForURL('**/' + flow.file + '.html');
    await page.getByRole('button', { name: '+ New ' + flow.label, exact: true }).click();
    await page.locator('#' + flow.party).fill('Synthetic quantity fixture');
    await run(page);
  } finally {
    await context.close();
  }
}

async function snapshot(page, collection) {
  return page.evaluate(key => {
    const read = name => JSON.parse(localStorage.getItem(name) || '[]');
    return { products: read('products'), documents: read(key), history: read('moveHistory') };
  }, collection);
}

for (const flow of flows) {
  test(flow.label + ' rejects fractional input without writing a document or changing stock/history', async () => {
    await withDemo(flow, async page => {
      const before = await snapshot(page, flow.collection);
      await page.locator('.line-qty').fill('1.5');
      await page.getByRole('button', { name: 'Save ' + flow.label, exact: true }).click();
      const after = await snapshot(page, flow.collection);
      assert.deepEqual(after, before, 'Submitting 1.5 changed the demo collections');
      assert.match(await page.locator('#err-lines').textContent(), /positive whole/);
    });
  });

  test(flow.label + ' applies the exact whole quantity entered in scientific notation', async () => {
    await withDemo(flow, async page => {
      const before = await snapshot(page, flow.collection);
      const productId = await page.locator('.line-product').inputValue();
      await page.locator('.line-qty').fill('2e1');
      await page.getByRole('button', { name: 'Save ' + flow.label, exact: true }).click();
      const saved = await snapshot(page, flow.collection);
      const document = saved.documents.find(item => !before.documents.some(old => old.id === item.id));
      assert.ok(document, 'Expected the form to save a document');
      await page.getByRole('row').filter({ hasText: 'Synthetic quantity fixture' }).click();
      await page.getByRole('button', { name: /Validate & (Update|Deduct) Stock/ }).click();
      const validated = await snapshot(page, flow.collection);
      const quantityOf = state => state.products.find(product => product.id === productId).onHand;
      assert.equal(quantityOf(validated) - quantityOf(before), flow.sign * 20, 'Entered quantity 2e1 must move exactly 20 units');
      assert.equal(validated.documents.find(item => item.id === document.id).status, 'Done');
      const moves = validated.history.filter(move => move.refId === document.id);
      assert.equal(moves.length, 1);
      assert.equal(moves[0].productId, productId);
      assert.equal(moves[0].qty, 20);
      assert.equal(moves[0].direction, flow.sign === 1 ? 'IN' : 'OUT');
    });
  });
}
