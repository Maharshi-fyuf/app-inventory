/**
 * app.js - Shared data layer for Core Inventory
 * All data is stored in localStorage (acts like a tiny database).
 * Import this file in every HTML page with: <script src="app.js"></script>
 */

// ============================================================
// DEMO SESSION HELPERS
// ============================================================

const DEMO_SESSION_KEY = 'coreInventoryDemoSession';

/** Start a demo-only session; never ask for or store credentials. */
function startDemoSession() {
  sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify({ id: 'demo', name: 'Demo operator' }));
}

/** Get the current demo operator (or null) */
function authGetUser() {
  const u = sessionStorage.getItem(DEMO_SESSION_KEY);
  return u ? JSON.parse(u) : null;
}

/** Close the demo session and return to its entry page */
function authLogout() {
  sessionStorage.removeItem(DEMO_SESSION_KEY);
  window.location.href = 'index.html';
}

/**
 * Return to the entry page if a demo session has not been started.
 * This is a navigation aid, not authentication.
 */
function requireAuth() {
  const user = authGetUser();
  if (!user) {
    window.location.href = 'index.html';
  }
  return user;
}

// ============================================================
// GENERIC localStorage DB HELPERS
// ============================================================

/** Read a collection (array) from localStorage. Returns [] if not found. */
function dbGet(key) {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : [];
}

/** Save a collection (array) to localStorage. */
function dbSet(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}

/** Generate a simple unique ID like "REC-00042" */
function generateId(prefix) {
  const n = Math.floor(Math.random() * 90000) + 10000;
  return `${prefix}-${n}`;
}

/** Get today's date as YYYY-MM-DD string */
function today() {
  return new Date().toISOString().split('T')[0];
}

/** Format a date string for display */
function fmtDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });
}

// ============================================================
// PRODUCTS CRUD
// ============================================================

function productsGet()       { return dbGet('products'); }
function productsSet(arr)    { dbSet('products', arr); }

function productFind(id) {
  return productsGet().find(p => p.id === id);
}

function productCreate(name, unitCost, onHand) {
  const products = productsGet();
  const p = {
    id:       generateId('PRD'),
    name:     name.trim(),
    unitCost: parseFloat(unitCost) || 0,
    onHand:   parseInt(onHand) || 0,
    createdAt: today()
  };
  products.push(p);
  productsSet(products);
  return p;
}

/** Update a product's on-hand quantity (positive = add, negative = subtract) */
function productUpdateStock(productId, delta) {
  const products = productsGet();
  const idx = products.findIndex(p => p.id === productId);
  if (idx === -1) return false;
  products[idx].onHand = Math.max(0, products[idx].onHand + delta);
  productsSet(products);
  return true;
}

/**
 * Validate every line and aggregate duplicate product IDs before any stock,
 * document or history write. The caller receives one total per product.
 */
function validateMovementLines(lines, direction) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { ok: false, error: 'Add at least one stock movement line.' };
  }
  const products = new Map(productsGet().map(product => [product.id, product]));
  const totals = new Map();
  for (const line of lines) {
    if (!line || !Number.isSafeInteger(line.qty) || line.qty <= 0) {
      return { ok: false, error: 'Line quantities must be positive whole numbers.' };
    }
    const product = products.get(line.productId);
    if (!product || !Number.isSafeInteger(product.onHand) || product.onHand < 0) {
      return { ok: false, error: 'A line references missing or invalid stock.' };
    }
    const total = (totals.get(line.productId) || 0) + line.qty;
    if (!Number.isSafeInteger(total)) {
      return { ok: false, error: 'Combined movement quantity is too large.' };
    }
    totals.set(line.productId, total);
  }
  for (const [productId, total] of totals) {
    const current = products.get(productId).onHand;
    if (direction === 'OUT' && total > current) {
      return { ok: false, error: 'Insufficient stock for combined delivery lines.' };
    }
    if (direction === 'IN' && !Number.isSafeInteger(current + total)) {
      return { ok: false, error: 'Resulting stock quantity is too large.' };
    }
  }
  return { ok: true, totals };
}

// ============================================================
// RECEIPTS CRUD (incoming stock)
// ============================================================

function receiptsGet()       { return dbGet('receipts'); }
function receiptsSet(arr)    { dbSet('receipts', arr); }

function receiptFind(id) {
  return receiptsGet().find(r => r.id === id);
}

/**
 * Create a new receipt (incoming goods).
 * @param {string} source - Where goods came from (supplier name)
 * @param {Array}  lines  - [{productId, productName, qty, unitCost}]
 * @returns the new receipt object
 */
function receiptCreate(source, lines) {
  const receipts = receiptsGet();
  const rec = {
    id:         generateId('REC'),
    source:     source.trim(),
    lines:      lines,    // array of line items
    status:     'Ready',  // Ready | Done | Cancelled
    scheduledDate: today(),
    createdAt:  today()
  };
  receipts.push(rec);
  receiptsSet(receipts);
  return rec;
}

/**
 * Validate a receipt → changes status to Done, adds stock to products.
 */
function receiptValidate(receiptId) {
  const receipts = receiptsGet();
  const idx = receipts.findIndex(r => r.id === receiptId);
  if (idx === -1) return { ok: false, error: 'Receipt not found.' };
  if (receipts[idx].status === 'Done') return { ok: false, error: 'Already validated.' };
  if (receipts[idx].status === 'Cancelled') return { ok: false, error: 'Receipt is cancelled.' };

  const validation = validateMovementLines(receipts[idx].lines, 'IN');
  if (!validation.ok) return validation;

  for (const [productId, total] of validation.totals) {
    productUpdateStock(productId, total);
  }

  receipts[idx].status = 'Done';
  receipts[idx].validatedAt = today();
  receiptsSet(receipts);

  // Log the move
  receipts[idx].lines.forEach(line => {
    historyLog('IN', line.productId, line.productName, line.qty, receipts[idx].id, 'Receipt');
  });

  return { ok: true };
}

/** Cancel a receipt */
function receiptCancel(receiptId) {
  const receipts = receiptsGet();
  const idx = receipts.findIndex(r => r.id === receiptId);
  if (idx === -1) return { ok: false, error: 'Not found.' };
  if (receipts[idx].status === 'Done') return { ok: false, error: 'Cannot cancel a validated receipt.' };
  receipts[idx].status = 'Cancelled';
  receiptsSet(receipts);
  return { ok: true };
}

// ============================================================
// DELIVERIES CRUD (outgoing stock)
// ============================================================

function deliveriesGet()     { return dbGet('deliveries'); }
function deliveriesSet(arr)  { dbSet('deliveries', arr); }

function deliveryFind(id) {
  return deliveriesGet().find(d => d.id === id);
}

/**
 * Create a new delivery (outgoing goods).
 * @param {string} destination - Where goods are going
 * @param {Array}  lines       - [{productId, productName, qty}]
 */
function deliveryCreate(destination, lines) {
  const deliveries = deliveriesGet();
  const del = {
    id:          generateId('DEL'),
    destination: destination.trim(),
    lines:       lines,
    status:      'Ready',
    scheduledDate: today(),
    createdAt:   today()
  };
  deliveries.push(del);
  deliveriesSet(deliveries);
  return del;
}

/**
 * Validate a delivery → deducts stock from products.
 */
function deliveryValidate(deliveryId) {
  const deliveries = deliveriesGet();
  const idx = deliveries.findIndex(d => d.id === deliveryId);
  if (idx === -1) return { ok: false, error: 'Delivery not found.' };
  if (deliveries[idx].status === 'Done') return { ok: false, error: 'Already validated.' };
  if (deliveries[idx].status === 'Cancelled') return { ok: false, error: 'Delivery is cancelled.' };

  const validation = validateMovementLines(deliveries[idx].lines, 'OUT');
  if (!validation.ok) return validation;

  for (const [productId, total] of validation.totals) {
    productUpdateStock(productId, -total);
  }

  deliveries[idx].status = 'Done';
  deliveries[idx].validatedAt = today();
  deliveriesSet(deliveries);

  // Log the move
  deliveries[idx].lines.forEach(line => {
    historyLog('OUT', line.productId, line.productName, line.qty, deliveries[idx].id, 'Delivery');
  });

  return { ok: true };
}

/** Cancel a delivery */
function deliveryCancel(deliveryId) {
  const deliveries = deliveriesGet();
  const idx = deliveries.findIndex(d => d.id === deliveryId);
  if (idx === -1) return { ok: false, error: 'Not found.' };
  if (deliveries[idx].status === 'Done') return { ok: false, error: 'Cannot cancel a validated delivery.' };
  deliveries[idx].status = 'Cancelled';
  deliveriesSet(deliveries);
  return { ok: true };
}

// ============================================================
// MOVE HISTORY LOG
// ============================================================

function historyGet()        { return dbGet('moveHistory'); }
function historySet(arr)     { dbSet('moveHistory', arr); }

/**
 * Add a move to history.
 * @param {string} direction - 'IN' or 'OUT'
 * @param {string} productId
 * @param {string} productName
 * @param {number} qty
 * @param {string} refId    - The receipt or delivery ID
 * @param {string} refType  - 'Receipt' or 'Delivery'
 */
function historyLog(direction, productId, productName, qty, refId, refType) {
  const history = historyGet();
  history.unshift({  // unshift = add to front so newest is first
    id:          generateId('MOV'),
    direction,
    productId,
    productName,
    qty,
    refId,
    refType,
    date:        today(),
    timestamp:   Date.now()
  });
  historySet(history);
}

// ============================================================
// WAREHOUSE & LOCATION (simple settings)
// ============================================================

function warehouseGet() {
  const raw = localStorage.getItem('warehouse');
  return raw ? JSON.parse(raw) : { name: 'Main Warehouse', shortCode: 'WH', address: '' };
}
function warehouseSet(data) { localStorage.setItem('warehouse', JSON.stringify(data)); }

function locationsGet()      { return dbGet('locations'); }
function locationsSet(arr)   { dbSet('locations', arr); }

function locationCreate(name, shortCode, warehouseCode) {
  const locs = locationsGet();
  const loc = { id: generateId('LOC'), name, shortCode, warehouseCode, createdAt: today() };
  locs.push(loc);
  locationsSet(locs);
  return loc;
}

// ============================================================
// UI HELPERS (used across pages)
// ============================================================

/** Render the user info in the sidebar footer */
function renderSidebarUser() {
  const user = authGetUser();
  if (!user) return;
  const el = document.getElementById('sidebar-user-name');
  const av = document.getElementById('sidebar-avatar');
  if (el) el.textContent = user.name;
  if (av) av.textContent = user.name.charAt(0).toUpperCase();
}

/** Show a flash alert message inside a container element */
function showAlert(containerId, message, type = 'info') {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = `<div class="alert alert-${type}">
    <span>${type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ'}</span>
    ${message}
  </div>`;
  // Auto-clear after 4 seconds
  setTimeout(() => { if(el) el.innerHTML = ''; }, 4000);
}

/** Mark sidebar nav link as active based on current page */
function setSidebarActive() {
  const page = window.location.pathname.split('/').pop();
  document.querySelectorAll('.sidebar-nav a').forEach(a => {
    if (a.getAttribute('href') === page) a.classList.add('active');
  });
}

/** Validate an input field, return true if valid */
function validateRequired(inputEl, errorElId) {
  const val = inputEl.value.trim();
  const errEl = document.getElementById(errorElId);
  if (!val) {
    inputEl.classList.add('error');
    if (errEl) errEl.textContent = 'This field is required.';
    return false;
  }
  inputEl.classList.remove('error');
  if (errEl) errEl.textContent = '';
  return true;
}

/** Validate a positive number input */
function validatePositiveNumber(inputEl, errorElId) {
  const val = parseFloat(inputEl.value);
  const errEl = document.getElementById(errorElId);
  if (isNaN(val) || val <= 0) {
    inputEl.classList.add('error');
    if (errEl) errEl.textContent = 'Must be a positive number.';
    return false;
  }
  inputEl.classList.remove('error');
  if (errEl) errEl.textContent = '';
  return true;
}

/** Render a status badge HTML string */
function statusBadge(status) {
  const cls = {
    'Ready':     'badge-ready',
    'Done':      'badge-done',
    'Cancelled': 'badge-cancelled',
    'Pending':   'badge-pending'
  }[status] || 'badge-pending';
  return `<span class="badge ${cls}">${status}</span>`;
}

// ============================================================
// SEED DATA  (runs once to populate demo data)
// ============================================================

function seedDemoData() {
  // Only seed if no products exist yet
  if (productsGet().length > 0) return;

  // Create demo products
  const p1 = productCreate('CoreBoard 512 Bus',   2499, 80);
  const p2 = productCreate('PowerUnit 3A',          899, 40);
  const p3 = productCreate('Cable Bundle XL',        149, 120);

  // Create demo receipt
  const rec = receiptCreate('SupplierCo Ltd', [
    { productId: p1.id, productName: p1.name, qty: 20, unitCost: p1.unitCost },
    { productId: p2.id, productName: p2.name, qty: 10, unitCost: p2.unitCost }
  ]);

  // Create demo delivery
  const del = deliveryCreate('Customer A', [
    { productId: p3.id, productName: p3.name, qty: 5 }
  ]);

  console.log('[Inventory] Demo data seeded.');
}

// ============================================================
// INIT (runs automatically when this script is loaded)
// ============================================================

// Seed demo data on first load
seedDemoData();

// Set sidebar active link
document.addEventListener('DOMContentLoaded', () => {
  setSidebarActive();
  renderSidebarUser();
});
