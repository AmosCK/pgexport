import { createClient } from '@supabase/supabase-js';
import './style.css';

const app = document.querySelector('#app');
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && publishableKey
  ? createClient(supabaseUrl, publishableKey)
  : null;

let activeUser = null;
let activeProfile = null;
let activeView = 'overview';
let workspace = { products: [], customers: [], quotes: [], customerProfile: null, baseCurrency: 'USD' };
let productImport = { preview: null, errors: [], notice: '', importing: false };
let priceImport = { preview: null, errors: [], notice: '', importing: false };
let customerNotice = '';
let customerSaving = false;
let quoteLines = [];
let quoteNotice = '';
let quoteCustomerId = '';
let cartOwnerId = '';
let cartNotice = '';
let catalogueCategory = 'All';

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const iconPaths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  products: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  quote: '<path d="M8 4h8l4 4v12H4V4h4Z"/><path d="M8 4v5h8V4M8 14h8M8 17h5"/>',
  customers: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  logout: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  chart: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-5 5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  package: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  location: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  cart: '<path d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 8H6"/><circle cx="10" cy="21" r="1"/><circle cx="18" cy="21" r="1"/>'
};

function icon(name, size = 18) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name] || iconPaths.overview}</svg>`;
}

function showMessage(message, isError = false) {
  app.innerHTML = `<section class="auth-card"><div class="brand">PG Bison <span>EXPORT PORTAL</span></div><p class="${isError ? 'error' : 'muted'}">${escapeHtml(message)}</p></section>`;
}

function showLogin(message = '') {
  app.innerHTML = `
    <section class="auth-card">
      <div class="brand">PG Bison <span>EXPORT PORTAL</span></div>
      <h1>Sign in</h1>
      <p class="muted">Sign in to your export workspace.</p>
      <form id="login-form">
        <label>Email address<input name="email" type="email" autocomplete="username" required /></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" required /></label>
        <p class="error" id="login-error">${escapeHtml(message)}</p>
        <button class="primary" type="submit">Sign in</button>
      </form>
    </section>`;

  document.querySelector('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const error = document.querySelector('#login-error');
    button.disabled = true;
    button.textContent = 'Signing inâ€¦';
    error.textContent = '';
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: form.elements.email.value.trim(),
      password: form.elements.password.value
    });
    if (signInError) {
      error.textContent = signInError.message;
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  });
}

async function loadWorkspace(user) {
  activeUser = user;
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('user_id,full_name,role,status')
    .eq('user_id', user.id)
    .maybeSingle();

  if (profileError) throw profileError;
  if (!profile) throw new Error('Your portal profile is missing. Ask an administrator to check your account setup.');
  if (profile.status !== 'active') throw new Error('Your portal account is not active. Contact the portal administrator.');
  if (!['admin', 'customer'].includes(profile.role)) throw new Error('Your account role is not configured for this portal.');
  activeProfile = profile;

  const [productsResult, quotesResult, customersResult, customerProfileResult, settingsResult] = await Promise.all([
    supabase.from('products')
      .select('item_code,description,hs_code,category,unit,moq,moq_unit,pieces_per_pack,customer_price,weight_kg,length_mm,width_mm,depth_mm,pack_weight_kg,pack_length_mm,pack_width_mm,pack_depth_mm')
      .order('item_code').limit(5000),
    supabase.from('export_quotes')
      .select('id,reference,status,destination,total,currency,updated_at')
      .order('updated_at', { ascending: false }).limit(100),
    profile.role === 'admin'
      ? supabase.from('customer_profiles').select('id,full_name,email,country,currency').order('full_name').limit(1000)
      : Promise.resolve({ data: [], error: null }),
    profile.role === 'customer'
      ? supabase.from('customer_profiles').select('id,full_name,email,city,country,currency').eq('auth_user_id', user.id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from('portal_settings').select('config').eq('id', 'main').maybeSingle()
  ]);

  const resultError = productsResult.error || quotesResult.error || customersResult.error || customerProfileResult.error || settingsResult.error;
  if (resultError) throw resultError;
  workspace = {
    products: productsResult.data || [],
    quotes: quotesResult.data || [],
    customers: customersResult.data || [],
    customerProfile: customerProfileResult.data || null,
    baseCurrency: settingsResult.data?.config?.baseCurrency || 'USD'
  };
  if (profile.role === 'admin' && !quoteCustomerId && workspace.customers.length === 1) quoteCustomerId = workspace.customers[0].id;
  if (cartOwnerId !== user.id) {
    cartOwnerId = user.id;
    try {
      const savedCart = JSON.parse(localStorage.getItem(`pg-export-cart-${user.id}`) || '[]');
      quoteLines = Array.isArray(savedCart) ? savedCart.filter(line => workspace.products.some(product => product.item_code === line.item_code) && Number(line.quantity) > 0) : [];
    } catch { quoteLines = []; }
  }
  renderPortal();
}

function renderPortal() {
  const admin = activeProfile.role === 'admin';
  const views = [
    ['overview', 'Overview'],
    ['products', 'Products'],
    ['cart', 'Cart'],
    ['quotes', admin ? 'All quotations' : 'My quotations'],
    ...(admin ? [['customers', 'Customers']] : [])
  ];
  const title = activeProfile.full_name || activeUser.email;
  const initials = title.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const viewTitle = views.find(([id]) => id === activeView)?.[1] || 'Overview';
  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <a class="brand-lockup" href="#" data-view="overview"><span class="brand-mark">PB</span><span class="brand-copy"><strong>PG Bison</strong><small>EXPORT PORTAL</small></span></a>
        <p class="nav-caption">WORKSPACE</p>
        <nav class="sidebar-nav">${views.map(([id, label]) => `<button data-view="${id}" class="nav-item ${activeView === id ? 'selected' : ''}">${icon(id === 'overview' ? 'overview' : id === 'products' ? 'products' : id === 'cart' ? 'cart' : id === 'quotes' ? 'quote' : 'customers')}<span>${escapeHtml(label)}</span>${id === 'cart' ? `<span class="nav-count" data-cart-badge ${quoteLines.length ? '' : 'hidden'}>${quoteLines.length}</span>` : ''}</button>`).join('')}</nav>
        <div class="sidebar-bottom"><span class="secure-dot"></span><div><strong>Connected workspace</strong><small>Supabase secure session</small></div></div>
      </aside>
      <div class="main-shell">
        <header class="topbar"><div class="topbar-heading"><span>PG BISON / WORKSPACE</span><strong>${escapeHtml(viewTitle)}</strong></div>
          <div class="account"><button class="top-cart-button" data-view="cart" aria-label="Open cart">${icon('cart')}<span>Cart</span><b data-cart-badge ${quoteLines.length ? '' : 'hidden'}>${quoteLines.length}</b></button><span class="avatar">${escapeHtml(initials || 'PB')}</span><span class="account-meta"><strong>${escapeHtml(title)}</strong><small>${admin ? 'Administrator' : 'Customer account'}</small></span><span class="role-pill">${admin ? 'ADMIN' : 'CUSTOMER'}</span><button id="sign-out" class="icon-button" title="Sign out" aria-label="Sign out">${icon('logout')}</button></div>
        </header>
        <main class="content">${renderView(admin)}</main>
        <footer class="app-footer"><span>PG Bison Export Portal</span><span>Prices in ${escapeHtml(workspace.baseCurrency)}</span></footer>
      </div>
    </div>`;

  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', event => {
    if (button.tagName === 'A') event.preventDefault();
    activeView = button.dataset.view;
    renderPortal();
  }));
  document.querySelector('[data-product-search]')?.addEventListener('input', event => {
    applyCatalogueFilters(event.currentTarget.value);
  });
  document.querySelectorAll('[data-category-filter]').forEach(button => button.addEventListener('click', () => {
    catalogueCategory = button.dataset.categoryFilter;
    document.querySelectorAll('[data-category-filter]').forEach(item => item.classList.toggle('selected', item === button));
    applyCatalogueFilters(document.querySelector('[data-product-search]')?.value || '');
  }));
  document.querySelector('#sign-out').addEventListener('click', async () => {
    await supabase.auth.signOut();
  });

  const workbookInput = document.querySelector('#workbook-input');
  document.querySelector('#choose-workbook')?.addEventListener('click', () => workbookInput?.click());
  workbookInput?.addEventListener('change', async () => {
    const file = workbookInput.files?.[0];
    if (!file) return;
    productImport.notice = '';
    try {
      productImport.preview = await parseProductWorkbook(file);
      productImport.errors = productImport.preview.errors;
    } catch (error) {
      productImport.preview = null;
      productImport.errors = [];
      productImport.notice = error.message || 'Could not read this workbook.';
    }
    renderPortal();
  });
  document.querySelector('#confirm-import')?.addEventListener('click', importProductWorkbook);

  const priceInput = document.querySelector('#price-input');
  document.querySelector('#choose-prices')?.addEventListener('click', () => priceInput?.click());
  priceInput?.addEventListener('change', async () => {
    const file = priceInput.files?.[0];
    if (!file) return;
    priceImport.notice = '';
    try {
      priceImport.preview = await parsePriceFile(file);
      priceImport.errors = priceImport.preview.errors;
    } catch (error) {
      priceImport.preview = null;
      priceImport.errors = [];
      priceImport.notice = error.message || 'Could not read this price file.';
    }
    renderPortal();
  });
  document.querySelector('#confirm-prices')?.addEventListener('click', importApprovedPrices);

  document.querySelector('#customer-profile-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    await createCustomerProfile(new FormData(event.currentTarget));
  });
  document.querySelectorAll('[data-quote-remove]').forEach(button => button.addEventListener('click', () => {
    quoteLines.splice(Number(button.dataset.quoteRemove), 1);
    saveCartDraft();
    renderPortal();
  }));
  document.querySelectorAll('[data-cart-adjust]').forEach(button => button.addEventListener('click', () => adjustCartQuantity(Number(button.dataset.cartAdjust), Number(button.dataset.direction))));
  document.querySelector('#quote-customer')?.addEventListener('change', event => {
    quoteCustomerId = event.currentTarget.value;
    renderPortal();
  });
  document.querySelector('#quote-form')?.addEventListener('submit', saveQuotation);

  document.querySelectorAll('[data-quote-status-save]').forEach(button => button.addEventListener('click', () => updateQuoteStatus(button.dataset.quoteStatusSave)));
  document.querySelectorAll('[data-customer-decision]').forEach(button => button.addEventListener('click', () => updateQuoteStatus(button.dataset.quoteId, button.dataset.customerDecision)));
  document.querySelectorAll('[data-product-quote]').forEach(button => button.addEventListener('click', () => {
    const product = workspace.products[Number(button.dataset.productQuote)];
    if (!product) return;
    addProductToCart(product);
  }));
  document.querySelector('[data-start-quote]')?.addEventListener('click', () => {
    activeView = 'cart';
    quoteNotice = '';
    renderPortal();
  });
}

function renderView(admin) {
  if (activeView === 'products') return renderProducts();
  if (activeView === 'cart') return renderCart(admin);
  if (activeView === 'quotes') return renderQuotes(admin);
  if (activeView === 'customers' && admin) return renderCustomers();

  const openQuotes = workspace.quotes.filter(quote => !['Accepted', 'Declined', 'Expired'].includes(quote.status)).length;
  const quoteRows = workspace.quotes.slice(0, 5).map(quote => `<tr><td><strong class="table-primary">${escapeHtml(quote.reference)}</strong><small class="table-secondary">${escapeHtml(quote.destination || 'Destination pending')}</small></td><td>${statusBadge(quote.status)}</td><td class="money-cell">${formatMoney(quote.total, quote.currency)}</td><td>${new Date(quote.updated_at).toLocaleDateString()}</td></tr>`).join('');
  return `
    <div class="page-heading page-heading-spread"><div><p class="eyebrow">${admin ? 'EXPORT OPERATIONS' : 'CUSTOMER WORKSPACE'}</p><h1>${admin ? 'Good to see you' : 'Welcome back'}${activeProfile.full_name ? `, ${escapeHtml(activeProfile.full_name.split(' ')[0])}` : ''}</h1><p>${admin ? 'Here is what is happening across your export portal.' : 'Your products, pricing and export quotations in one place.'}</p></div><div class="heading-actions"><button class="button-secondary" data-view="products">${icon('products')} Browse products</button><button class="button-primary" data-start-quote>${icon('plus')} New quotation</button></div></div>
    <div class="stats">
      ${stat(admin ? 'Catalogue products' : 'Available products', workspace.products.length, 'products', 'Products available to quote')}
      ${stat(admin ? 'Customer accounts' : 'My quotations', admin ? workspace.customers.length : workspace.quotes.length, admin ? 'customers' : 'quote', admin ? 'Linked customer profiles' : 'Saved quotations')}
      ${stat(admin ? 'Open quotations' : 'Open quotations', openQuotes, 'clock', 'Awaiting a decision or action')}
    </div>
    <div class="dashboard-grid">
      <section class="surface dashboard-main"><div class="section-heading"><div><span class="section-icon">${icon('quote')}</span><div><h2>Recent quotations</h2><p>Your latest export activity</p></div></div><button class="text-action" data-view="quotes">View all ${icon('arrow', 15)}</button></div>
        ${quoteRows ? `<div class="table-wrap table-flat"><table><thead><tr><th>Quotation</th><th>Status</th><th>Total</th><th>Updated</th></tr></thead><tbody>${quoteRows}</tbody></table></div>` : `<div class="empty-state"><span class="empty-icon">${icon('quote', 24)}</span><strong>No quotations yet</strong><p>${admin ? 'Quotes created for linked customers will appear here.' : 'Start a quotation from the product catalogue when you are ready.'}</p><button class="button-secondary" data-view="products">Browse products ${icon('arrow', 15)}</button></div>`}
      </section>
      <aside class="surface quick-card"><span class="quick-icon">${icon(admin ? 'chart' : 'package', 22)}</span><p class="eyebrow">${admin ? 'PORTAL STATUS' : 'YOUR CATALOGUE'}</p><h2>${admin ? 'Export workspace' : 'Find your next product'}</h2><p>${admin ? 'Your customer pricing and quotation activity are managed from this workspace.' : 'Browse the available board products and use approved USD prices in your quotation.'}</p><button class="button-primary button-full" data-view="${admin ? 'products' : 'products'}">${admin ? 'Manage products and pricing' : 'Explore products'} ${icon('arrow', 16)}</button>
        ${admin ? `<button class="button-secondary button-full" data-view="customers">${icon('customers')} Manage customers</button>` : ''}
      </aside>
    </div>`;
}

function statusBadge(status) {
  const normalized = String(status || 'Draft').toLowerCase().replace(/[^a-z]+/g, '-');
  return `<span class="status-badge status-${escapeHtml(normalized)}"><i></i>${escapeHtml(status || 'Draft')}</span>`;
}
function renderProducts() {
  const admin = activeProfile.role === 'admin';
  const categories = ['All', ...new Set(workspace.products.map(product => product.category).filter(Boolean))];
  const importPanels = admin ? `
    <div class="import-grid">
      <section class="surface import-card"><div class="import-card-heading"><span class="section-icon">${icon('upload')}</span><div><h2>Product catalogue</h2><p>Update product details from the PG Bison workbook. Approved prices are preserved.</p></div></div>
        <input id="workbook-input" type="file" accept=".xlsx,.xls" hidden /><button id="choose-workbook" class="button-secondary">${icon('upload')} Choose workbook</button>
        ${productImport.notice ? `<p class="error-message">${escapeHtml(productImport.notice)}</p>` : ''}${productImport.preview ? renderImportPreview() : ''}
      </section>
      <section class="surface import-card"><div class="import-card-heading"><span class="section-icon section-icon-gold">${icon('chart')}</span><div><h2>Approved customer prices</h2><p>Upload an approved price list in ${escapeHtml(workspace.baseCurrency)}.</p></div></div>
        <input id="price-input" type="file" accept=".xlsx,.xls,.csv,.json" hidden /><button id="choose-prices" class="button-secondary">${icon('upload')} Choose price list</button>
        ${priceImport.notice ? `<p class="error-message">${escapeHtml(priceImport.notice)}</p>` : ''}${priceImport.preview ? renderPricePreview() : ''}
      </section>
    </div>` : '';
  const cards = workspace.products.map((product, index) => {
    const search = `${product.item_code} ${product.description} ${product.category || ''} ${product.hs_code || ''}`.toLowerCase();
    const inCart = quoteLines.find(line => line.item_code === product.item_code)?.quantity || 0;
    const category = product.category || 'Board products';
    return `<article class="product-card" data-product-row data-category="${escapeHtml(category)}" data-search="${escapeHtml(search)}">
      <div class="product-card-cover"><span class="product-cover-mark">${icon('package', 32)}</span><span class="product-category">${escapeHtml(category)}</span>${inCart ? `<span class="in-cart-pill">${inCart} ${escapeHtml(product.moq_unit || 'units')} in cart</span>` : ''}</div>
      <div class="product-card-body"><span class="product-code">ITEM ${escapeHtml(product.item_code)}</span><h2>${escapeHtml(product.description)}</h2><div class="product-facts"><span><small>Minimum order</small><strong>${escapeHtml(product.moq)} ${escapeHtml(product.moq_unit || 'units')}</strong></span><span><small>Boards / stack</small><strong>${escapeHtml(product.pieces_per_pack || '—')}</strong></span>${product.hs_code ? `<span><small>HS code</small><strong>${escapeHtml(product.hs_code)}</strong></span>` : ''}</div>
      <div class="product-card-footer"><div class="product-price">${product.customer_price == null ? `<strong class="price-pending">Price pending</strong><small>Contact the export team</small>` : `<strong>${formatMoney(product.customer_price, workspace.baseCurrency)}</strong><small>per board · ${escapeHtml(workspace.baseCurrency)}</small>`}</div><button class="button-add-cart" data-product-quote="${index}" ${product.customer_price == null ? 'disabled title="Approved price is not available"' : ''}>${icon('plus', 16)} Add to cart</button></div></div>
    </article>`;
  }).join('');
  const productListing = workspace.products.length
    ? `<section class="catalogue-section"><div class="catalogue-toolbar"><div><h2>Browse products</h2><p><span id="product-count">${workspace.products.length}</span> matching products</p></div><label class="search-box">${icon('search')}<input type="search" data-product-search placeholder="Search product name, item code or HS code" /></label></div><div class="category-filters">${categories.map(category => `<button class="filter-chip ${category === catalogueCategory ? 'selected' : ''}" data-category-filter="${escapeHtml(category)}">${escapeHtml(category)}${category === 'All' ? `<span>${workspace.products.length}</span>` : ''}</button>`).join('')}</div><div class="product-grid">${cards}</div><div id="no-products-match" class="surface empty-state compact-empty" hidden><span class="empty-icon">${icon('search', 22)}</span><strong>No products match</strong><p>Try another product name or category.</p></div></section>`
    : `<section class="surface empty-state catalogue-empty"><span class="empty-icon">${icon('products', 26)}</span><h2>Product catalogue is empty</h2><p>${admin ? 'Import the PG Bison workbook to make products available to the portal.' : 'The export team has not loaded products yet.'}</p></section>`;
  return `<div class="page-heading"><div><p class="eyebrow">CATALOGUE</p><h1>Find your products</h1><p>Compare approved prices and product specifications, then add the items you need to your cart.</p></div><button class="button-primary cart-cta" data-view="cart">${icon('cart')} View cart <span data-cart-badge ${quoteLines.length ? '' : 'hidden'}>${quoteLines.length}</span></button></div>${cartNotice ? `<div id="cart-feedback" class="notice-success">${icon('check')}${escapeHtml(cartNotice)}<button class="text-action" data-view="cart">Go to cart ${icon('arrow', 14)}</button></div>` : '<div id="cart-feedback" aria-live="polite"></div>'}${importPanels}${productListing}`;
}

function applyCatalogueFilters(searchValue = '') {
  const query = searchValue.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll('[data-product-row]').forEach(card => {
    const matchesSearch = card.dataset.search.includes(query);
    const matchesCategory = catalogueCategory === 'All' || card.dataset.category === catalogueCategory;
    card.hidden = !(matchesSearch && matchesCategory);
    if (!card.hidden) visible++;
  });
  const count = document.querySelector('#product-count');
  if (count) count.textContent = String(visible);
  const noResults = document.querySelector('#no-products-match');
  if (noResults) noResults.hidden = visible !== 0;
}
function renderImportPreview() {
  const preview = productImport.preview;
  const sample = preview.rows.slice(0, 5);
  return `<div class="import-preview">
    <div class="import-summary"><strong>${preview.rows.length} product rows found</strong><span>${preview.qualityFlags} data quality flags</span></div>
    ${productImport.errors.length ? `<div class="error import-message"><b>Fix these rows in the workbook before importing:</b><ul>${productImport.errors.slice(0, 8).map(error => `<li>${escapeHtml(error)}</li>`).join('')}</ul>${productImport.errors.length > 8 ? `<p>And ${productImport.errors.length - 8} more rows.</p>` : ''}</div>` : '<p class="success-message">Required fields are present. Review the sample, then import.</p>'}
    ${sample.length ? `<div class="table-wrap"><table><thead><tr><th>Item</th><th>Product</th><th>HS code</th><th>Boards / stack</th><th>MOQ stacks</th></tr></thead><tbody>${sample.map(row => `<tr><td>${escapeHtml(row.item_code)}</td><td>${escapeHtml(row.description)}</td><td>${escapeHtml(row.hs_code)}</td><td>${escapeHtml(row.pieces_per_pack)}</td><td>${escapeHtml(row.moq)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <button id="confirm-import" class="primary" ${productImport.errors.length || productImport.importing ? 'disabled' : ''}>${productImport.importing ? 'Importingâ€¦' : `Import ${preview.rows.length} products`}</button>
  </div>`;
}

async function parseProductWorkbook(file) {
  const XLSXModule = await import('xlsx');
  const XLSX = XLSXModule.default || XLSXModule;
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  let selected = null;
  for (const sheetName of workbook.SheetNames) {
    const values = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null });
    const headerRow = values.findIndex(row => row.some(cell => String(cell ?? '').trim().toLowerCase() === 'item code'));
    if (headerRow >= 0) { selected = { sheetName, values, headerRow }; break; }
  }
  if (!selected) throw new Error('No worksheet with an â€œItem Codeâ€ header was found.');

  const { sheetName, values, headerRow } = selected;
  const headers = values[headerRow].map(value => String(value ?? '').trim().toLowerCase());
  const indexOf = label => headers.indexOf(label.toLowerCase());
  const allOf = label => headers.flatMap((value, index) => value === label.toLowerCase() ? [index] : []);
  const lengthColumns = allOf('Length(mm)'), widthColumns = allOf('Width(mm)'), depthColumns = allOf('Depth(mm)'), weightColumns = allOf('Weight(kg)');
  const indexes = {
    item: indexOf('Item Code'), description: indexOf('Item Description'), hs: indexOf('HS Code'),
    boards: indexOf('Boards Per Stack'), moq: indexOf('MOQ Stacks'),
    length: lengthColumns[0], width: widthColumns[0], depth: depthColumns[0], weight: weightColumns[0],
    packLength: lengthColumns[1], packWidth: widthColumns[1], packDepth: depthColumns[1], packWeight: weightColumns[1]
  };
  for (const required of ['item', 'description', 'boards', 'moq', 'length', 'width', 'depth', 'weight']) {
    if (indexes[required] == null || indexes[required] < 0) throw new Error(`The worksheet is missing a required column: ${required}.`);
  }

  const numberOrNull = value => {
    if (value == null || String(value).trim() === '') return null;
    const number = Number(String(value).replaceAll(',', '').trim());
    return Number.isFinite(number) ? number : null;
  };
  const rows = [];
  const errors = [];
  const seen = new Set();
  let qualityFlags = 0;
  for (let rowIndex = headerRow + 1; rowIndex < values.length; rowIndex++) {
    const source = values[rowIndex];
    const itemCode = String(source[indexes.item] ?? '').trim();
    const description = String(source[indexes.description] ?? '').trim();
    if (!itemCode && !description) continue;
    const moq = numberOrNull(source[indexes.moq]);
    const piecesPerPack = numberOrNull(source[indexes.boards]);
    const rowNumber = rowIndex + 1;
    if (!itemCode || !description || moq == null || moq <= 0 || piecesPerPack == null || piecesPerPack <= 0) {
      errors.push(`Row ${rowNumber}: item code, product name, positive MOQ, and positive boards per stack are required.`);
      continue;
    }
    if (seen.has(itemCode)) {
      errors.push(`Row ${rowNumber}: duplicate item code ${itemCode}.`);
      continue;
    }
    seen.add(itemCode);
    const length = numberOrNull(source[indexes.length]);
    const width = numberOrNull(source[indexes.width]);
    const depth = numberOrNull(source[indexes.depth]);
    const weight = numberOrNull(source[indexes.weight]);
    const quality = {
      missingHsCode: source[indexes.hs] == null || String(source[indexes.hs]).trim() === '',
      missingWeight: weight == null,
      missingDimensions: length == null || width == null || depth == null,
      missingMoq: moq == null,
      missingDescription: !description
    };
    qualityFlags += Object.values(quality).filter(Boolean).length;
    rows.push({
      item_code: itemCode,
      description,
      hs_code: source[indexes.hs] == null ? '' : String(source[indexes.hs]).trim(),
      category: sheetName,
      unit: 'board',
      moq,
      moq_unit: 'stacks',
      pieces_per_pack: piecesPerPack,
      length_mm: length,
      width_mm: width,
      depth_mm: depth,
      weight_kg: weight,
      pack_length_mm: numberOrNull(source[indexes.packLength]),
      pack_width_mm: numberOrNull(source[indexes.packWidth]),
      pack_depth_mm: numberOrNull(source[indexes.packDepth]),
      pack_weight_kg: numberOrNull(source[indexes.packWeight]),
      source_sheets: [sheetName],
      data_quality: quality
    });
  }
  if (!rows.length && !errors.length) throw new Error('No product rows were found below the column headers.');
  return { rows, errors, qualityFlags, fileName: file.name };
}

async function importProductWorkbook() {
  if (!productImport.preview || productImport.errors.length || productImport.importing) return;
  productImport.importing = true;
  productImport.notice = '';
  renderPortal();
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch('/api/admin/import-products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
      body: JSON.stringify({ products: productImport.preview.rows })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Import failed (${response.status}).`);
    productImport = { preview: null, errors: [], notice: `${result.imported} products imported. Existing costs and customer prices were preserved.`, importing: false };
    await loadWorkspace(activeUser);
    activeView = 'products';
    renderPortal();
  } catch (error) {
    productImport.importing = false;
    productImport.notice = error.message || 'Product import failed.';
    renderPortal();
  }
}

async function parsePriceFile(file) {
  const rows = [];
  let fileCurrency = null;
  if (file.name.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(await file.text());
    const prices = Array.isArray(parsed) ? parsed : parsed?.prices;
    if (!Array.isArray(prices)) throw new Error('JSON price files must be an array or contain a prices array.');
    fileCurrency = Array.isArray(parsed) ? null : String(parsed?.currency || '').trim().toUpperCase() || null;
    for (const row of prices) rows.push({ item_code: row.itemCode ?? row.item_code, customer_price: row.customerPrice ?? row.customer_price });
  } else {
    const module = await import('xlsx');
    const XLSX = module.default || module;
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    for (const sheetName of workbook.SheetNames) {
      const noteRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, blankrows: false });
      const currencyRow = noteRows.find(row => normalizeHeader(row[0]) === 'currency' && row[1]);
      if (currencyRow) { fileCurrency = String(currencyRow[1]).trim().toUpperCase(); break; }
    }
    let selected = null;
    for (const sheetName of workbook.SheetNames) {
      const values = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null });
      const headerRow = values.findIndex(row => {
        const keys = row.map(normalizeHeader);
        return keys.some(key => ['itemcode','itemnumber','item'].includes(key)) && keys.some(key => ['customerprice','cutomerprice','sellingprice','approvedprice'].includes(key));
      });
      if (headerRow >= 0) { selected = { values, headerRow }; break; }
    }
    if (!selected) throw new Error('No sheet with item code and customer price columns was found.');
    const headers = selected.values[selected.headerRow].map(normalizeHeader);
    const codeIndex = headers.findIndex(key => ['itemcode','itemnumber','item'].includes(key));
    const priceIndex = headers.findIndex(key => ['customerprice','cutomerprice','sellingprice','approvedprice'].includes(key));
    for (const row of selected.values.slice(selected.headerRow + 1)) {
      const code = row[codeIndex];
      const price = row[priceIndex];
      if ((code == null || String(code).trim() === '') && (price == null || String(price).trim() === '')) continue;
      rows.push({ item_code: code, customer_price: price });
    }
  }

  if (!rows.length) throw new Error('No price rows were found.');
  const errors = [], normalized = [], seen = new Set();
  if (fileCurrency && fileCurrency !== workspace.baseCurrency) {
    errors.push(`This file is priced in ${fileCurrency}, but the portal is configured for ${workspace.baseCurrency}. Change the portal currency or use a ${workspace.baseCurrency} price list before importing.`);
  }
  rows.forEach((row, index) => {
    const itemCode = String(row.item_code ?? '').trim();
    const rawPrice = row.customer_price;
    const customerPrice = rawPrice == null || String(rawPrice).trim() === ''
      ? NaN
      : Number(String(rawPrice).replaceAll(',', '').trim());
    if (!itemCode || !Number.isFinite(customerPrice) || customerPrice < 0) {
      errors.push(`Price row ${index + 1}: item code and a nonnegative customer price are required.`);
      return;
    }
    if (seen.has(itemCode)) {
      errors.push(`Price row ${index + 1}: duplicate item code ${itemCode}.`);
      return;
    }
    seen.add(itemCode);
    normalized.push({ item_code: itemCode, customer_price: customerPrice });
  });
  return { rows: normalized, errors, currency: fileCurrency || workspace.baseCurrency };
}

function normalizeHeader(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function renderPricePreview() {
  const preview = priceImport.preview;
  return `<div class="import-preview"><div class="import-summary"><strong>${preview.rows.length} approved prices found (${escapeHtml(preview.currency)})</strong><span>Prices are stored separately from internal workbook costs.</span></div>
    ${priceImport.errors.length ? `<div class="error import-message"><b>Fix these rows before importing:</b><ul>${priceImport.errors.slice(0, 8).map(error => `<li>${escapeHtml(error)}</li>`).join('')}</ul></div>` : '<p class="success-message">Review the item codes and prices, then import.</p>'}
    ${preview.rows.length ? `<div class="table-wrap"><table><thead><tr><th>Item code</th><th>Approved customer price (${escapeHtml(preview.currency)})</th></tr></thead><tbody>${preview.rows.slice(0, 5).map(row => `<tr><td>${escapeHtml(row.item_code)}</td><td>${formatMoney(row.customer_price, preview.currency)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <button id="confirm-prices" class="primary" ${priceImport.errors.length || priceImport.importing ? 'disabled' : ''}>${priceImport.importing ? 'Importingâ€¦' : `Import ${preview.rows.length} prices`}</button></div>`;
}

async function importApprovedPrices() {
  if (!priceImport.preview || priceImport.errors.length || priceImport.importing) return;
  priceImport.importing = true;
  priceImport.notice = '';
  renderPortal();
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch('/api/admin/import-prices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
      body: JSON.stringify({ prices: priceImport.preview.rows })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Price import failed (${response.status}).`);
    priceImport = { preview: null, errors: [], notice: `${result.imported} approved customer prices imported.`, importing: false };
    await loadWorkspace(activeUser);
    activeView = 'products';
    renderPortal();
  } catch (error) {
    priceImport.importing = false;
    priceImport.notice = error.message || 'Price import failed.';
    renderPortal();
  }
}

async function createCustomerProfile(formData) {
  customerSaving = true;
  customerNotice = '';
  renderPortal();
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch('/api/admin/customer-profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
      body: JSON.stringify(Object.fromEntries(formData.entries()))
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Customer profile creation failed (${response.status}).`);
    customerNotice = `Linked ${result.customer.full_name} to the existing customer login.`;
    await loadWorkspace(activeUser);
    activeView = 'customers';
    renderPortal();
  } catch (error) {
    customerNotice = error.message || 'Could not create the customer profile.';
    renderPortal();
  } finally {
    customerSaving = false;
  }
}

function saveCartDraft() {
  if (!activeUser) return;
  try { localStorage.setItem(`pg-export-cart-${activeUser.id}`, JSON.stringify(quoteLines)); } catch { /* Cart still works for the current session if storage is unavailable. */ }
  updateCartBadges();
}

function updateCartBadges() {
  document.querySelectorAll('[data-cart-badge]').forEach(badge => {
    badge.textContent = String(quoteLines.length);
    badge.hidden = quoteLines.length === 0;
  });
}

function addProductToCart(product) {
  const existing = quoteLines.find(line => line.item_code === product.item_code);
  const increment = Number(product.moq) || 1;
  if (existing) existing.quantity += increment;
  else quoteLines.push({ item_code: product.item_code, quantity: increment });
  cartNotice = `${product.description} added to your cart.`;
  saveCartDraft();
  if (activeView === 'cart') {
    renderPortal();
    return;
  }
  const card = document.querySelector(`[data-product-quote="${CSS.escape(String(workspace.products.indexOf(product)))}"]`)?.closest('.product-card');
  if (card) {
    let pill = card.querySelector('.in-cart-pill');
    if (!pill) { pill = document.createElement('span'); pill.className = 'in-cart-pill'; card.querySelector('.product-card-cover')?.append(pill); }
    const quantity = quoteLines.find(line => line.item_code === product.item_code)?.quantity || increment;
    pill.textContent = `${quantity} ${product.moq_unit || 'units'} in cart`;
  }
  const feedback = document.querySelector('#cart-feedback');
  if (feedback) {
    feedback.innerHTML = `<div class="notice-success">${icon('check')}${escapeHtml(cartNotice)}<button type="button" class="text-action" id="cart-feedback-open">Go to cart ${icon('arrow', 14)}</button></div>`;
    document.querySelector('#cart-feedback-open')?.addEventListener('click', () => { activeView = 'cart'; renderPortal(); });
  }
}

function adjustCartQuantity(index, direction) {
  const line = quoteLines[index];
  if (!line) return;
  const product = workspace.products.find(item => item.item_code === line.item_code);
  const step = Number(product?.moq) || 1;
  if (direction < 0 && Number(line.quantity) <= step) quoteLines.splice(index, 1);
  else line.quantity = Number(line.quantity) + step * direction;
  cartNotice = '';
  saveCartDraft();
  renderPortal();
}
function quoteLineValues(line) {
  const product = workspace.products.find(item => item.item_code === line.item_code);
  if (!product) return { product: null, total: null, weight: 0, volume: 0 };
  const quantity = Number(line.quantity) || 0;
  const stacks = product.moq_unit === 'stacks';
  const unitCount = quantity * (stacks ? Number(product.pieces_per_pack || 1) : 1);
  const total = product.customer_price == null ? null : Number(product.customer_price) * unitCount;
  const weight = stacks && product.pack_weight_kg != null
    ? Number(product.pack_weight_kg) * quantity
    : Number(product.weight_kg || 0) * unitCount;
  const pieceVolume = Number(product.length_mm || 0) * Number(product.width_mm || 0) * Number(product.depth_mm || 0) / 1e9;
  const packVolume = Number(product.pack_length_mm || 0) * Number(product.pack_width_mm || 0) * Number(product.pack_depth_mm || 0) / 1e9;
  const volume = stacks && packVolume > 0 ? packVolume * quantity : pieceVolume * unitCount;
  return { product, total, weight, volume };
}

function renderCart(admin) {
  const customerProfile = admin ? workspace.customers.find(customer => customer.id === quoteCustomerId) : workspace.customerProfile;
  if (!admin && !customerProfile) return `<div class="page-heading"><div><p class="eyebrow">YOUR CART</p><h1>Cart</h1><p>Your cart is saved on this device.</p></div></div><section class="surface empty-state"><span class="empty-icon">${icon('customers', 26)}</span><h2>Customer profile needed</h2><p>An administrator needs to link your login to a customer profile before you can send a quotation request.</p></section>`;
  if (admin && !workspace.customers.length) return `<div class="page-heading"><div><p class="eyebrow">YOUR CART</p><h1>Cart</h1></div></div><section class="surface empty-state"><span class="empty-icon">${icon('customers', 26)}</span><h2>Link a customer first</h2><p>Connect an existing customer account before preparing a quotation for them.</p><button class="button-secondary" data-view="customers">Open customer directory ${icon('arrow', 15)}</button></section>`;
  const totals = quoteLines.reduce((sum, line) => {
    const values = quoteLineValues(line);
    return { total: sum.total + (values.total || 0), weight: sum.weight + values.weight, volume: sum.volume + values.volume, unpriced: sum.unpriced + (values.total == null ? 1 : 0) };
  }, { total: 0, weight: 0, volume: 0, unpriced: 0 });
  const customerOptions = workspace.customers.map(customer => `<option value="${escapeHtml(customer.id)}" ${customer.id === quoteCustomerId ? 'selected' : ''}>${escapeHtml(customer.full_name)} · ${escapeHtml(customer.email)}</option>`).join('');
  const rows = quoteLines.map((line, index) => {
    const values = quoteLineValues(line), product = values.product;
    if (!product) return '';
    const step = Number(product.moq) || 1;
    const unit = product.moq_unit || product.unit || 'units';
    return `<article class="cart-item-row"><span class="cart-product-icon">${icon('package', 23)}</span><div class="cart-item-info"><span class="product-code">${escapeHtml(product.item_code)}</span><h3>${escapeHtml(product.description)}</h3><p>MOQ ${step} ${escapeHtml(unit)}${product.pieces_per_pack ? ` · ${escapeHtml(product.pieces_per_pack)} boards / stack` : ''}</p><button class="remove-cart-item" type="button" data-quote-remove="${index}">${icon('trash', 14)} Remove</button></div><div class="cart-item-end"><strong class="cart-line-price">${values.total == null ? 'Price pending' : formatMoney(values.total, workspace.baseCurrency)}</strong><small>${product.customer_price == null ? '' : `${formatMoney(product.customer_price, workspace.baseCurrency)} / board`}</small><div class="quantity-stepper"><button type="button" aria-label="Decrease quantity" data-cart-adjust="${index}" data-direction="-1">−</button><span>${escapeHtml(line.quantity)} <small>${escapeHtml(unit)}</small></span><button type="button" aria-label="Increase quantity" data-cart-adjust="${index}" data-direction="1">+</button></div></div></article>`;
  }).join('');
  return `<div class="page-heading"><div><p class="eyebrow">QUOTE REQUEST</p><h1>Your cart</h1><p>Review products and quantities, then send your request to the export team.</p></div><button class="button-secondary" data-view="products">${icon('arrow')} Continue shopping</button></div>
    <form id="quote-form" class="cart-layout">
      <section class="surface cart-items-panel"><div class="cart-panel-heading"><div><h2>Cart items <span>${quoteLines.length}</span></h2><p>Quantities follow each product’s minimum order.</p></div><button type="button" class="text-action" data-view="products">Add more products ${icon('plus', 14)}</button></div>
        ${quoteLines.length ? `<div class="cart-item-list">${rows}</div>` : `<div class="empty-state cart-empty"><span class="empty-icon">${icon('cart', 26)}</span><h2>Your cart is empty</h2><p>Browse the catalogue and add the products you need.</p><button type="button" class="button-primary" data-view="products">Browse products ${icon('arrow', 15)}</button></div>`}
      </section>
      <aside class="surface cart-summary"><div class="cart-summary-heading"><span class="section-icon">${icon('quote')}</span><div><h2>Quote summary</h2><p>Prices in ${escapeHtml(workspace.baseCurrency)}</p></div></div>
        ${admin ? `<label class="cart-field">Customer<select id="quote-customer" required><option value="">Select a linked customer</option>${customerOptions}</select></label>` : `<div class="cart-customer"><span class="avatar avatar-green">${escapeHtml(customerProfile.full_name.split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase())}</span><span><small>Quotation for</small><strong>${escapeHtml(customerProfile.full_name)}</strong></span></div>`}
        <label class="cart-field">Delivery destination<input id="quote-destination" placeholder="City, country" required value="${escapeHtml(customerProfile?.country || '')}" /></label>
        <div class="summary-lines"><div><span>Products</span><strong>${quoteLines.length}</strong></div><div><span>Total quantity</span><strong>${quoteLines.reduce((sum,line) => sum + Number(line.quantity || 0),0)} ${quoteLines.length ? escapeHtml(quoteLineValues(quoteLines[0]).product?.moq_unit || 'units') : 'units'}</strong></div><div><span>Estimated weight</span><strong>${totals.weight.toFixed(1)} kg</strong></div><div><span>Estimated volume</span><strong>${totals.volume.toFixed(2)} m³</strong></div></div>
        <div class="summary-total"><span>Estimated total</span><strong>${formatMoney(totals.total, workspace.baseCurrency)}</strong><small>Final shipping and export charges are confirmed by the export team.</small></div>
        ${totals.unpriced ? `<p class="notice-error">${totals.unpriced} product${totals.unpriced === 1 ? '' : 's'} need approved pricing before you can send this request.</p>` : ''}
        ${quoteNotice ? `<p class="notice-error">${escapeHtml(quoteNotice)}</p>` : ''}
        <button class="button-primary submit-quote" type="submit" ${!quoteLines.length || totals.unpriced || !customerProfile ? 'disabled' : ''}>Send quotation request ${icon('arrow', 16)}</button>
        <p class="secure-note">${icon('check', 14)} Your cart is saved on this device.</p>
      </aside>
    </form>`;
}
async function saveQuotation(event) {
  event.preventDefault();
  const admin = activeProfile.role === 'admin';
  const customerProfile = admin ? workspace.customers.find(customer => customer.id === quoteCustomerId) : workspace.customerProfile;
  if (!customerProfile || !quoteLines.length) return;
  const total = quoteLines.reduce((sum, line) => sum + (quoteLineValues(line).total || 0), 0);
  const weight = quoteLines.reduce((sum, line) => sum + quoteLineValues(line).weight, 0);
  const volume = quoteLines.reduce((sum, line) => sum + quoteLineValues(line).volume, 0);
  if (quoteLines.some(line => Number(line.quantity) < Number(workspace.products.find(product => product.item_code === line.item_code)?.moq || 1) || Number(line.quantity) % Number(workspace.products.find(product => product.item_code === line.item_code)?.moq || 1) !== 0)) {
    quoteNotice = 'Each quantity must meet the product MOQ and be a multiple of it.';
    renderPortal();
    return;
  }
  if (quoteLines.some(line => quoteLineValues(line).total == null)) {
    quoteNotice = 'Import approved prices for every item before saving this quotation.';
    renderPortal();
    return;
  }
  const reference = `EXP-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const quote = {
    reference,
    customer_id: customerProfile.id,
    created_by: activeUser.id,
    status: 'Draft',
    destination: document.querySelector('#quote-destination').value.trim(),
    currency: workspace.baseCurrency,
    total,
    weight_kg: weight,
    volume_m3: volume,
    vehicle: '',
    quote_data: {
      lines: quoteLines.map(line => {
        const values = quoteLineValues(line), product = values.product;
        return { item_code: line.item_code, description: product.description, quantity: Number(line.quantity),
          unit: product.moq_unit || product.unit || 'units', pieces_per_pack: Number(product.pieces_per_pack || 1),
          unit_price: Number(product.customer_price), line_total: values.total, weight_kg: values.weight, volume_m3: values.volume };
      }),
      charges: [], documents: [], notes: ''
    }
  };
  quoteNotice = '';
  try {
    const { error } = await supabase.from('export_quotes').insert(quote);
    if (error) throw error;
    quoteNotice = `Quotation ${reference} saved as a draft.`;
    quoteLines = [];
    saveCartDraft();
    cartNotice = '';
    activeView = 'quotes';
    await loadWorkspace(activeUser);
  } catch (error) {
    quoteNotice = error.message || 'Could not save the quotation.';
    renderPortal();
  }
}

async function updateQuoteStatus(quoteId, customerDecision = null) {
  const status = customerDecision || document.querySelector(`#status-${CSS.escape(quoteId)}`)?.value;
  if (!status) return;
  try {
    const { error } = await supabase.from('export_quotes').update({ status, updated_at: new Date().toISOString() }).eq('id', quoteId);
    if (error) throw error;
    quoteNotice = `Quotation status updated to ${status}.`;
    await loadWorkspace(activeUser);
    activeView = 'quotes';
    renderPortal();
  } catch (error) {
    quoteNotice = error.message || 'Could not update quotation status.';
    renderPortal();
  }
}

function formatMoney(value, currency = 'USD') {
  const locale = currency === 'USD' ? 'en-US' : currency === 'ZAR' ? 'en-ZA' : 'en-US';
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'symbol', maximumFractionDigits: 2 }).format(Number(value) || 0); }
  catch { return `${currency} ${Number(value || 0).toFixed(2)}`; }
}

function renderQuotes(admin) {
  const heading = `<div class="page-heading"><div><p class="eyebrow">EXPORT WORK</p><h1>${admin ? 'Quotations' : 'My quotations'}</h1><p>Review quote status, destination and totals in ${escapeHtml(workspace.baseCurrency)}.</p></div><button class="button-primary" data-start-quote>${icon('plus')} New quotation</button></div>`;
  if (!workspace.quotes.length) return `${heading}<section class="surface empty-state"><span class="empty-icon">${icon('quote', 26)}</span><h2>No quotations yet</h2><p>${admin ? 'Quotations created for your customers will appear here.' : 'Create a quotation from the product catalogue to get started.'}</p><button class="button-secondary" data-view="products">Browse products ${icon('arrow', 15)}</button></section>`;
  const hasActions = admin || workspace.quotes.some(quote => quote.status === 'Sent');
  return `${heading}${quoteNotice ? `<div class="notice-success">${icon('check')}${escapeHtml(quoteNotice)}</div>` : ''}
    <section class="surface catalogue-card"><div class="table-toolbar"><div><h2>${admin ? 'All quotations' : 'Your quotations'}</h2><p>${workspace.quotes.length} saved quotation${workspace.quotes.length === 1 ? '' : 's'}</p></div><span class="currency-pill">${icon('globe', 15)} ${escapeHtml(workspace.baseCurrency)}</span></div>
    <div class="table-wrap table-flat"><table><thead><tr><th>Reference</th><th>Destination</th><th>Status</th><th>Total</th><th>Last updated</th>${hasActions ? '<th>Action</th>' : ''}</tr></thead><tbody>${workspace.quotes.map(quote => `<tr><td><strong class="table-primary">${escapeHtml(quote.reference)}</strong></td><td><span class="destination-cell">${icon('location', 15)}${escapeHtml(quote.destination || '—')}</span></td><td>${statusBadge(quote.status)}</td><td class="money-cell">${formatMoney(quote.total, quote.currency)}</td><td>${new Date(quote.updated_at).toLocaleDateString()}</td>${admin ? `<td class="row-actions"><select id="status-${escapeHtml(quote.id)}" aria-label="Quotation status">${['Draft','In review','Sent','Accepted','Expired','Declined'].map(status => `<option ${quote.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select><button class="button-small" data-quote-status-save="${escapeHtml(quote.id)}">Save</button></td>` : hasActions ? quote.status === 'Sent' ? `<td class="row-actions"><button class="button-small button-accept" data-quote-id="${escapeHtml(quote.id)}" data-customer-decision="Accepted">${icon('check', 14)} Accept</button><button class="button-small button-decline" data-quote-id="${escapeHtml(quote.id)}" data-customer-decision="Declined">Decline</button></td>` : '<td></td>' : ''}</tr>`).join('')}</tbody></table></div></section>`;
}

function renderCustomers() {
  return `<div class="page-heading"><div><p class="eyebrow">CUSTOMER DIRECTORY</p><h1>Customers</h1><p>Link a Supabase customer login to the portal and manage their account details.</p></div></div>
    <div class="customer-layout"><section class="surface form-card"><div class="section-heading"><div><span class="section-icon">${icon('customers')}</span><div><h2>Link customer account</h2><p>Use the exact email address from Supabase Authentication.</p></div></div></div>${customerNotice ? `<div class="${customerNotice.startsWith('Linked') ? 'notice-success' : 'notice-error'}">${escapeHtml(customerNotice)}</div>` : ''}<form id="customer-profile-form" class="customer-form"><label>Customer name<input name="fullName" placeholder="Business or contact name" required /></label><label>Supabase account email<input name="email" type="email" placeholder="name@company.com" required /></label><label>Phone number<input name="phone" placeholder="Optional" /></label><label>City<input name="city" placeholder="City" required /></label><label>Country<input name="country" placeholder="Country" required /></label><label>Quote currency<input name="currency" value="${escapeHtml(workspace.baseCurrency)}" maxlength="3" readonly required /></label><button class="button-primary" type="submit" ${customerSaving ? 'disabled' : ''}>${icon('check')}${customerSaving ? 'Linking account…' : 'Create and link profile'}</button></form></section>
    <section class="surface customers-card"><div class="table-toolbar"><div><h2>Linked customers</h2><p>${workspace.customers.length} portal account${workspace.customers.length === 1 ? '' : 's'}</p></div><span class="count-pill">${workspace.customers.length}</span></div>${workspace.customers.length ? `<div class="table-wrap table-flat"><table><thead><tr><th>Customer</th><th>Location</th><th>Currency</th></tr></thead><tbody>${workspace.customers.map(customer => { const initials = customer.full_name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase(); return `<tr><td><div class="customer-cell"><span class="avatar avatar-green">${escapeHtml(initials)}</span><span><strong class="table-primary">${escapeHtml(customer.full_name)}</strong><small class="table-secondary">${icon('mail', 13)} ${escapeHtml(customer.email)}</small></span></div></td><td>${escapeHtml(customer.country || '—')}</td><td><span class="currency-pill">${escapeHtml(customer.currency || workspace.baseCurrency)}</span></td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty-state compact-empty"><span class="empty-icon">${icon('customers', 24)}</span><strong>No linked customers</strong><p>Create a profile to connect a customer login.</p></div>`}</section></div>`;
}

function stat(label, value, iconName, note) {
  return `<article class="stat"><span class="stat-icon">${icon(iconName)}</span><span class="stat-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></article>`;
}
supabase?.auth.onAuthStateChange((_event, session) => {
  if (!session) {
    quoteLines = [];
    quoteCustomerId = '';
    cartOwnerId = '';
    activeView = 'overview';
    activeUser = null;
    activeProfile = null;
    showLogin();
    return;
  }
  loadWorkspace(session.user).catch(error => showMessage(error.message, true));
});

if (!supabase) showMessage('Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local to connect this frontend.', true);
else {
  showLogin();
  supabase.auth.getSession().then(({ data }) => {
    if (data.session) loadWorkspace(data.session.user).catch(error => showMessage(error.message, true));
    else showLogin();
  }).catch(error => showLogin(`Could not initialize Supabase sign-in: ${error.message}`));
}
