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
