/**
 * app.js - Shared data layer for Core Inventory
 * All data is stored in localStorage (acts like a tiny database).
 * Import this file in every HTML page with: <script src="app.js"></script>
 */

// ============================================================
// AUTH HELPERS
// ============================================================

/** Save the logged-in user to session */
function authLogin(user) {
  sessionStorage.setItem('currentUser', JSON.stringify(user));
}

/** Get the currently logged-in user (or null) */
function authGetUser() {
  const u = sessionStorage.getItem('currentUser');
  return u ? JSON.parse(u) : null;
}

/** Log out and redirect to login page */
function authLogout() {
  sessionStorage.removeItem('currentUser');
  window.location.href = 'index.html';
}

/**
 * Call this at the top of every protected page.
 * If no user is logged in, redirect to login.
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
// USER CRUD
// ============================================================

function usersGet()          { return dbGet('users'); }
function usersSet(arr)       { dbSet('users', arr); }

function userFind(email) {
  return usersGet().find(u => u.email.toLowerCase() === email.toLowerCase());
}

function userCreate(name, email, password) {
  const users = usersGet();
  if (users.find(u => u.email.toLowerCase() === email.toLowerCase())) {
    return { ok: false, error: 'Email already registered.' };
  }
  const newUser = { id: generateId('USR'), name, email, password, createdAt: today() };
  users.push(newUser);
  usersSet(users);
  return { ok: true, user: newUser };
}

function userLogin(email, password) {
  const user = userFind(email);
  if (!user)                   return { ok: false, error: 'Email not found.' };
  if (user.password !== password) return { ok: false, error: 'Wrong password.' };
  return { ok: true, user };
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

  // Add stock for each line item
  receipts[idx].lines.forEach(line => {
    productUpdateStock(line.productId, line.qty);
  });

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

  // Check stock availability for each line
  for (const line of deliveries[idx].lines) {
    const prod = productFind(line.productId);
    if (!prod || prod.onHand < line.qty) {
      return { ok: false, error: `Insufficient stock for "${line.productName}". Available: ${prod ? prod.onHand : 0}` };
    }
  }

  // Deduct stock
  deliveries[idx].lines.forEach(line => {
    productUpdateStock(line.productId, -line.qty);
  });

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
