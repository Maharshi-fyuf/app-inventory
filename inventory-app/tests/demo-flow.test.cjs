const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

function app() {
  const context = vm.createContext({
    localStorage: storage(),
    sessionStorage: storage(),
    document: { addEventListener() {} },
    window: { location: { href: '' } },
    console: { log() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), context);
  return context;
}

test('starts and closes a demo session without writing credentials', () => {
  const c = app();
  assert.equal(c.authGetUser(), null);
  c.startDemoSession();
  assert.equal(c.authGetUser().name, 'Demo operator');
  assert.equal(c.authGetUser().password, undefined);
  assert.equal(c.localStorage.getItem('users'), null);
  assert.equal(c.sessionStorage.getItem('currentUser'), null);
  c.authLogout();
  assert.equal(c.authGetUser(), null);
  assert.equal(c.window.location.href, 'index.html');
});

test('seeded receipt then delivery changes stock from 80 to 100 to 95', () => {
  const c = app();
  const core = c.productsGet().find(product => product.name === 'CoreBoard 512 Bus');
  const receipt = c.receiptsGet()[0];
  assert.equal(core.onHand, 80);
  assert.equal(c.receiptValidate(receipt.id).ok, true);
  assert.equal(c.productFind(core.id).onHand, 100);
  const delivery = c.deliveryCreate('Demo Customer', [{ productId: core.id, productName: core.name, qty: 5 }]);
  assert.equal(c.productFind(core.id).onHand, 100);
  assert.equal(c.deliveryValidate(delivery.id).ok, true);
  assert.equal(c.productFind(core.id).onHand, 95);
  assert.equal(c.deliveryValidate(delivery.id).ok, false);
  assert.equal(c.productFind(core.id).onHand, 95);
  const moves = c.historyGet().filter(move => move.productId === core.id);
  assert.equal(Array.from(moves, move => move.direction).sort().join(','), 'IN,OUT');
});

test('the entry page button opens a credential-free demo', () => {
  const c = app();
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<input\b[^>]*type=["'](?:email|password)["']/i);
  const inline = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(inline);
  let click;
  c.document.getElementById = id => {
    assert.equal(id, 'open-demo');
    return { addEventListener(type, callback) {
      assert.equal(type, 'click');
      click = callback;
    }};
  };
  vm.runInContext(inline[1], c);
  assert.equal(c.window.location.href, '');
  click();
  assert.equal(c.authGetUser().name, 'Demo operator');
  assert.equal(c.window.location.href, 'dashboard.html');
});

test('duplicate delivery lines cannot collectively exceed stock', () => {
  const c = app();
  const product = c.productsGet()[0];
  const request = c.deliveryCreate('Demo customer', [
    { productId: product.id, productName: product.name, qty: 50 },
    { productId: product.id, productName: product.name, qty: 40 },
  ]);
  assert.equal(c.deliveryValidate(request.id).ok, false);
  assert.equal(c.productFind(product.id).onHand, product.onHand);
  assert.equal(c.deliveryFind(request.id).status, 'Ready');
  assert.equal(c.historyGet().filter(move => move.refId === request.id).length, 0);
});

test('duplicate delivery lines within stock still validate and reconcile', () => {
  const c = app();
  const product = c.productsGet()[0];
  const request = c.deliveryCreate('Demo customer', [
    { productId: product.id, productName: product.name, qty: 30 },
    { productId: product.id, productName: product.name, qty: 40 },
  ]);
  assert.equal(c.deliveryValidate(request.id).ok, true);
  assert.equal(c.productFind(product.id).onHand, product.onHand - 70);
  assert.equal(c.historyGet().filter(move => move.refId === request.id).reduce((sum, m) => sum + m.qty, 0), 70);
});

test('invalid or missing receipt line rejects the complete receipt before writing stock', () => {
  const c = app();
  const product = c.productsGet()[0];
  const invalidLines = [
    { productId: 'missing', productName: 'Unknown', qty: 1 },
    { productId: product.id, productName: product.name, qty: -1 },
    { productId: product.id, productName: product.name, qty: 1.5 },
    { productId: product.id, productName: product.name, qty: '2' },
    { productId: product.id, productName: product.name, qty: 0 },
  ];
  for (const line of invalidLines) {
    const receipt = c.receiptCreate('Demo supplier', [
      { productId: product.id, productName: product.name, qty: 2 },
      line,
    ]);
    assert.equal(c.receiptValidate(receipt.id).ok, false);
    assert.equal(c.productFind(product.id).onHand, product.onHand);
    assert.equal(c.receiptFind(receipt.id).status, 'Ready');
    assert.equal(c.historyGet().filter(move => move.refId === receipt.id).length, 0);
  }
});

test('invalid delivery quantities never increase or modify stock', () => {
  const c = app();
  const product = c.productsGet()[0];
  for (const qty of [-2, 0, 1.5, '2']) {
    const request = c.deliveryCreate('Demo customer', [{ productId: product.id, productName: product.name, qty }]);
    assert.equal(c.deliveryValidate(request.id).ok, false);
    assert.equal(c.productFind(product.id).onHand, product.onHand);
    assert.equal(c.deliveryFind(request.id).status, 'Ready');
    assert.equal(c.historyGet().filter(move => move.refId === request.id).length, 0);
  }
});

test('empty stock movement is rejected', () => {
  const c = app();
  const receipt = c.receiptCreate('Demo supplier', []);
  const delivery = c.deliveryCreate('Demo customer', []);
  assert.equal(c.receiptValidate(receipt.id).ok, false);
  assert.equal(c.deliveryValidate(delivery.id).ok, false);
  assert.equal(c.receiptFind(receipt.id).status, 'Ready');
  assert.equal(c.deliveryFind(delivery.id).status, 'Ready');
});

test('a receipt must not overflow the safe integer inventory range', () => {
  const c = app();
  const product = c.productsGet()[0];
  const receipt = c.receiptCreate('Demo supplier', [
    { productId: product.id, productName: product.name, qty: Number.MAX_SAFE_INTEGER },
  ]);
  assert.equal(c.receiptValidate(receipt.id).ok, false);
  assert.equal(c.productFind(product.id).onHand, product.onHand);
  assert.equal(c.receiptFind(receipt.id).status, 'Ready');
});
