const API = "/api";

// ---------------- State ----------------
let allProducts = [];
let currentCategory = "";
let currentSearch = "";
let lowStockOnly = false;
let adjustDirection = "in";

// ---------------- Utilities ----------------

function money(n) {
  return "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.classList.add("is-visible");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

// ---------------- Navigation ----------------

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("is-active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("is-active"));
    btn.classList.add("is-active");
    document.getElementById("view-" + btn.dataset.view).classList.add("is-active");
    if (btn.dataset.view === "dashboard") loadDashboard();
    if (btn.dataset.view === "products") loadProducts();
    if (btn.dataset.view === "log") loadLog();
  });
});

// ---------------- Dashboard ----------------

async function loadDashboard() {
  try {
    const stats = await api("/stats");
    document.getElementById("statSkus").textContent = stats.total_skus;
    document.getElementById("statUnits").textContent = stats.total_items.toLocaleString();
    document.getElementById("statValue").textContent = money(stats.total_value);
    document.getElementById("statLow").textContent = stats.low_stock_count;
    setConnStatus(true);

    const list = document.getElementById("lowStockList");
    if (stats.low_stock_items.length === 0) {
      list.innerHTML = `<p class="empty-note">Nothing needs reordering right now.</p>`;
    } else {
      list.innerHTML = stats.low_stock_items
        .map(
          (p) => `
        <div class="reorder-row">
          <div><span class="reorder-sku">${p.sku}</span>${p.name}</div>
          <div><span class="reorder-tag">${p.quantity} / ${p.reorder_level} left</span></div>
        </div>`
        )
        .join("");
    }
  } catch (e) {
    setConnStatus(false);
    showToast("Could not reach the backend API", true);
  }
}

function setConnStatus(live) {
  const dot = document.getElementById("connStatus");
  const label = document.getElementById("connLabel");
  dot.classList.toggle("is-live", live);
  dot.classList.toggle("is-down", !live);
  label.textContent = live ? "api connected" : "api unreachable";
}

// ---------------- Products ----------------

async function loadCategories() {
  try {
    const cats = await api("/categories");
    const filter = document.getElementById("categoryFilter");
    const datalist = document.getElementById("categoryOptions");
    filter.querySelectorAll("option:not(:first-child)").forEach((o) => o.remove());
    datalist.innerHTML = "";
    cats.forEach((c) => {
      filter.insertAdjacentHTML("beforeend", `<option value="${c}">${c}</option>`);
      datalist.insertAdjacentHTML("beforeend", `<option value="${c}"></option>`);
    });
  } catch (e) {
    /* non-critical */
  }
}

async function loadProducts() {
  const tbody = document.getElementById("productsTbody");
  try {
    const params = new URLSearchParams();
    if (currentSearch) params.set("search", currentSearch);
    if (currentCategory) params.set("category", currentCategory);
    if (lowStockOnly) params.set("low_stock", "true");

    allProducts = await api("/products?" + params.toString());
    setConnStatus(true);

    if (allProducts.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-note">No products match these filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = allProducts.map(rowHtml).join("");

    tbody.querySelectorAll("tr[data-id]").forEach((tr) => {
      tr.addEventListener("click", (e) => {
        if (e.target.closest(".row-actions")) return;
        openProductModal(Number(tr.dataset.id));
      });
    });
    tbody.querySelectorAll("[data-adjust]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openAdjustModal(Number(btn.dataset.adjust));
      });
    });
  } catch (e) {
    setConnStatus(false);
    tbody.innerHTML = `<tr><td colspan="7" class="empty-note">Could not load products — is the backend running?</td></tr>`;
  }
}

function rowHtml(p) {
  const maxGauge = Math.max(p.reorder_level * 2, p.quantity, 1);
  const pct = Math.min(100, Math.round((p.quantity / maxGauge) * 100));
  const gaugeClass = p.low_stock ? "low" : "ok";
  return `
    <tr data-id="${p.id}">
      <td class="cell-sku">${p.sku}</td>
      <td class="cell-name">${p.name}</td>
      <td><span class="cell-category">${p.category}</span></td>
      <td class="stock-cell">
        <div class="stock-gauge">
          <span class="stock-qty">${p.quantity}</span>
          <div class="stock-gauge-track"><div class="stock-gauge-fill ${gaugeClass}" style="width:${pct}%"></div></div>
        </div>
      </td>
      <td class="cell-mono">${money(p.unit_price)}</td>
      <td class="cell-mono">${money(p.stock_value)}</td>
      <td>
        <div class="row-actions">
          <button class="icon-btn" data-adjust="${p.id}">Adjust</button>
        </div>
      </td>
    </tr>`;
}

document.getElementById("searchInput").addEventListener("input", debounce((e) => {
  currentSearch = e.target.value.trim();
  loadProducts();
}, 250));

document.getElementById("categoryFilter").addEventListener("change", (e) => {
  currentCategory = e.target.value;
  loadProducts();
});

document.getElementById("lowStockOnly").addEventListener("change", (e) => {
  lowStockOnly = e.target.checked;
  loadProducts();
});

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------------- Product Modal ----------------

const productModal = document.getElementById("productModalBackdrop");
const productForm = document.getElementById("productForm");

document.getElementById("btnAddProduct").addEventListener("click", () => openProductModal(null));
document.getElementById("productModalClose").addEventListener("click", closeProductModal);
document.getElementById("productModalCancel").addEventListener("click", closeProductModal);
productModal.addEventListener("click", (e) => { if (e.target === productModal) closeProductModal(); });

function openProductModal(id) {
  const product = id ? allProducts.find((p) => p.id === id) : null;
  document.getElementById("productModalTitle").textContent = product ? "Edit Product" : "New Product";
  document.getElementById("productId").value = product ? product.id : "";
  document.getElementById("fSku").value = product ? product.sku : "";
  document.getElementById("fName").value = product ? product.name : "";
  document.getElementById("fCategory").value = product ? product.category : "";
  document.getElementById("fQuantity").value = product ? product.quantity : 0;
  document.getElementById("fQuantity").disabled = !!product;
  document.getElementById("fReorder").value = product ? product.reorder_level : 5;
  document.getElementById("fPrice").value = product ? product.unit_price : 0;
  document.getElementById("fSupplier").value = product ? product.supplier : "";
  document.getElementById("btnDeleteProduct").style.display = product ? "inline-block" : "none";
  productModal.classList.add("is-open");
}

function closeProductModal() {
  productModal.classList.remove("is-open");
  productForm.reset();
}

productForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("productId").value;
  const payload = {
    sku: document.getElementById("fSku").value.trim(),
    name: document.getElementById("fName").value.trim(),
    category: document.getElementById("fCategory").value.trim(),
    reorder_level: document.getElementById("fReorder").value,
    unit_price: document.getElementById("fPrice").value,
    supplier: document.getElementById("fSupplier").value.trim(),
  };
  if (!id) payload.quantity = document.getElementById("fQuantity").value;

  try {
    if (id) {
      await api(`/products/${id}`, { method: "PUT", body: JSON.stringify(payload) });
      showToast("Product updated");
    } else {
      await api("/products", { method: "POST", body: JSON.stringify(payload) });
      showToast("Product created");
    }
    closeProductModal();
    await loadCategories();
    await loadProducts();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById("btnDeleteProduct").addEventListener("click", async () => {
  const id = document.getElementById("productId").value;
  if (!id) return;
  if (!confirm("Delete this product? This cannot be undone.")) return;
  try {
    await api(`/products/${id}`, { method: "DELETE" });
    showToast("Product deleted");
    closeProductModal();
    await loadProducts();
  } catch (err) {
    showToast(err.message, true);
  }
});

// ---------------- Adjust Stock Modal ----------------

const adjustModal = document.getElementById("adjustModalBackdrop");
const adjustForm = document.getElementById("adjustForm");

document.getElementById("adjustModalClose").addEventListener("click", closeAdjustModal);
document.getElementById("adjustModalCancel").addEventListener("click", closeAdjustModal);
adjustModal.addEventListener("click", (e) => { if (e.target === adjustModal) closeAdjustModal(); });

document.querySelectorAll(".toggle-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".toggle-btn").forEach((b) => b.classList.remove("is-active"));
    btn.classList.add("is-active");
    adjustDirection = btn.dataset.dir;
  });
});

function openAdjustModal(id) {
  const product = allProducts.find((p) => p.id === id);
  if (!product) return;
  document.getElementById("adjustProductId").value = id;
  document.getElementById("adjustProductName").textContent = `${product.name} (${product.sku})`;
  document.getElementById("fAdjustAmount").value = 1;
  document.getElementById("fAdjustReason").value = "";
  adjustDirection = "in";
  document.querySelectorAll(".toggle-btn").forEach((b) => b.classList.remove("is-active"));
  document.querySelector('.toggle-btn[data-dir="in"]').classList.add("is-active");
  adjustModal.classList.add("is-open");
}

function closeAdjustModal() {
  adjustModal.classList.remove("is-open");
  adjustForm.reset();
}

adjustForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("adjustProductId").value;
  const amount = Number(document.getElementById("fAdjustAmount").value);
  const change = adjustDirection === "in" ? amount : -amount;
  const reason = document.getElementById("fAdjustReason").value.trim();

  try {
    await api(`/products/${id}/adjust`, {
      method: "POST",
      body: JSON.stringify({ change, reason }),
    });
    showToast("Stock updated");
    closeAdjustModal();
    await loadProducts();
  } catch (err) {
    showToast(err.message, true);
  }
});

// ---------------- Stock Log ----------------

async function loadLog() {
  const tbody = document.getElementById("logTbody");
  try {
    const logs = await api("/logs");
    setConnStatus(true);
    if (logs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-note">No stock movements yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs
      .map(
        (l) => `
      <tr>
        <td class="cell-mono">${fmtDate(l.created_at)}</td>
        <td>${l.product_name}</td>
        <td class="${l.change >= 0 ? "change-pos" : "change-neg"}">${l.change >= 0 ? "+" : ""}${l.change}</td>
        <td class="cell-mono">${l.balance_after}</td>
        <td>${l.reason || "—"}</td>
      </tr>`
      )
      .join("");
  } catch (e) {
    setConnStatus(false);
    tbody.innerHTML = `<tr><td colspan="5" class="empty-note">Could not load the stock log.</td></tr>`;
  }
}

// ---------------- Init ----------------

(async function init() {
  await loadDashboard();
  await loadCategories();
  await loadProducts();
})();
