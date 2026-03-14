/**
 * sidebar.js - Injects the shared sidebar into every protected page.
 * Usage: <div id="sidebar"></div> then <script src="sidebar.js"></script>
 */

(function() {
  const el = document.getElementById('sidebar');
  if (!el) return;

  el.innerHTML = `
    <div class="sidebar-logo">
      <div class="logo-icon">C</div>
      <span>Core Inventory</span>
    </div>

    <div class="sidebar-section">
      <div class="sidebar-section-label">Main</div>
      <nav class="sidebar-nav">
        <a href="dashboard.html">
          <span class="nav-icon">◈</span> Dashboard
        </a>
      </nav>
    </div>

    <div class="sidebar-section">
      <div class="sidebar-section-label">Operations</div>
      <nav class="sidebar-nav">
        <a href="receipts.html">
          <span class="nav-icon">↓</span> Receipts
        </a>
        <a href="delivery.html">
          <span class="nav-icon">↑</span> Delivery
        </a>
        <a href="history.html">
          <span class="nav-icon">≡</span> Move History
        </a>
      </nav>
    </div>

    <div class="sidebar-section">
      <div class="sidebar-section-label">Products</div>
      <nav class="sidebar-nav">
        <a href="stock.html">
          <span class="nav-icon">▦</span> Stock
        </a>
      </nav>
    </div>

    <div class="sidebar-section">
      <div class="sidebar-section-label">Settings</div>
      <nav class="sidebar-nav">
        <a href="warehouse.html">
          <span class="nav-icon">⬡</span> Warehouse
        </a>
      </nav>
    </div>

    <div class="sidebar-footer">
      <div class="sidebar-user">
        <div class="avatar" id="sidebar-avatar">?</div>
        <div>
          <div style="color:var(--text-dim); font-size:0.78rem;" id="sidebar-user-name">Loading...</div>
          <div style="color:var(--text-muted); font-size:0.68rem;">Operator</div>
        </div>
      </div>
      <a href="#" onclick="authLogout()" style="color:var(--text-muted); font-size:0.72rem; font-family:var(--font-mono);">
        ← Logout
      </a>
    </div>
  `;
})();
