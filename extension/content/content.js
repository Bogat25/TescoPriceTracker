// ============================================
// CONTENT SCRIPT — Tesco Price Tracker
// ============================================
// Injects a price-history chart + statistics
// below the product hero section on Tesco HU
// product pages. Detects page language from the
// URL and localizes all labels accordingly.
// ============================================

// Standardize browser namespace (Chrome vs Firefox)
// Firefox uses 'browser', while Chrome uses 'chrome'.
if (typeof browser === "undefined") {
  globalThis.browser = chrome;
}

const CONTAINER_ID = "tpt-price-tracker-container";

// ── Localization ─────────────────────────────

const TRANSLATIONS = {
  en: {
    title: "Price history",
    period: "History range", days: n => n + "d", all: "All",
    includeCard: "Include Clubcard", download: "Download CSV",
    pagePrice: "On Tesco now", latest: "Latest tracked", openProduct: "View on Price Tracker ↗",
    observations: (count, total) => "Daily best price · " + count + " of " + total + " days",
    light: "Switch to light mode", dark: "Switch to dark mode",
    currentPrice: "Current Price",
    lowestPrice: "Lowest Price",
    highestPrice: "Highest Price",
    averagePrice: "Average Price",
    trend: "Trend",
    priceRange: "Price Range",
    chartLabel: "Regular price",
    discountPrice: "Discount Price",
    clubcardPrice: "Clubcard Price",
    noData: "No price history available",
    loading: "Loading price history...",
  },
  hu: {
    title: "Árelőzmények",
    period: "Időszak", days: n => n + " nap", all: "Összes",
    includeCard: "Clubcard árakkal", download: "CSV letöltése",
    pagePrice: "Jelenleg a Tescóban", latest: "Legutóbbi ár", openProduct: "Megnyitás a Price Trackeren ↗",
    observations: (count, total) => "Napi legjobb ár · " + total + " napból " + count + " napon",
    light: "Váltás világos módra", dark: "Váltás sötét módra",
    currentPrice: "Jelenlegi ár",
    lowestPrice: "Legalacsonyabb ár",
    highestPrice: "Legmagasabb ár",
    averagePrice: "Átlagos ár",
    trend: "Trend",
    priceRange: "Ártartomány",
    chartLabel: "Normál ár",
    discountPrice: "Akciós ár",
    clubcardPrice: "Clubcard ár",
    noData: "Nincs elérhető árelőzmény",
    loading: "Áradatok betöltése...",
  },
};

/**
 * Detect language from the URL path.
 * URL examples: /shop/hu-HU/... and /groceries/en-HU/...
 */
function detectLanguage() {
  const match = window.location.pathname.match(/\/(?:shop|groceries)\/(\w{2})-\w{2}\//);
  if (match) {
    const lang = match[1].toLowerCase();
    if (TRANSLATIONS[lang]) return lang;
  }
  // Also check <html lang="...">
  const htmlLang = document.documentElement.lang?.toLowerCase().split("-")[0];
  if (htmlLang && TRANSLATIONS[htmlLang]) return htmlLang;
  return "hu"; // default to Hungarian for Tesco HU
}

function getStrings() {
  return TRANSLATIONS[detectLanguage()];
}

// ── Locale Helper ────────────────────────────

function getLocale() {
  return detectLanguage() === "hu" ? "hu-HU" : "en-GB";
}

// ── Read Actual Page Price ───────────────────

/**
 * Try to scrape the current product price from the page DOM.
 * Reads the NORMAL (non-discounted) price. Falls back to JSON-LD offers.price.
 * Returns the price as a number (Ft) or null if not found.
 */
function readPagePrice() {
  // Strategy 1: JSON-LD structured data (most reliable)
  const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of jsonLdScripts) {
    try {
      const data = JSON.parse(script.textContent);
      if (data.offers && data.offers.price) {
        const price = parseInt(data.offers.price, 10);
        if (!isNaN(price) && price > 0) return price;
      }
      // Handle array of offers
      if (data.offers && Array.isArray(data.offers)) {
        for (const offer of data.offers) {
          if (offer.price) {
            const price = parseInt(offer.price, 10);
            if (!isNaN(price) && price > 0) return price;
          }
        }
      }
    } catch (e) { /* ignore parse errors */ }
  }

  // Strategy 2: Look for the normal price element (not discount/clubcard)
  const buyBox = document.querySelector('[data-auto="pdp-buy-box"]');
  const scope = buyBox || document;

  const selectors = [
    '[data-auto="price-value"]',
    '.ddsweb-price__text',
    '.price-per-sellable-unit .value',
    '.price-control-wrapper .value',
  ];

  for (const sel of selectors) {
    const el = scope.querySelector(sel);
    if (el) {
      const num = parseInt(el.textContent.replace(/[^\d]/g, ""), 10);
      if (!isNaN(num) && num > 0) return num;
    }
  }

  // Strategy 3: scan text within the buy box for a pattern like "3799 Ft"
  if (buyBox) {
    const match = buyBox.innerText.match(/(\d[\d\s]*)\s*Ft/i);
    if (match) {
      const num = parseInt(match[1].replace(/\s/g, ""), 10);
      if (!isNaN(num) && num > 0) return num;
    }
  }

  return null;
}

/**
 * Get product image URL from the page.
 * Looks for the main product image (digitalcontent.api.tesco.com).
 */
function getProductImageUrl() {
  // Strategy 1: og:image meta tag
  const ogImage = document.querySelector('meta[property="og:image"]');
  if (ogImage && ogImage.content) return ogImage.content;

  // Strategy 2: JSON-LD image
  const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of jsonLdScripts) {
    try {
      const data = JSON.parse(script.textContent);
      if (data.image) {
        const img = Array.isArray(data.image) ? data.image[0] : data.image;
        if (typeof img === 'string') return img;
        if (img && img.url) return img.url;
      }
    } catch (e) { /* ignore */ }
  }

  // Strategy 3: Look for product image in DOM
  const imgSelectors = [
    'img[src*="digitalcontent.api.tesco.com"]',
    'img[src*="digitalcontent"][alt]',
    '[data-auto="product-image"] img',
    '.product-image img',
  ];

  for (const sel of imgSelectors) {
    const img = document.querySelector(sel);
    if (img && img.src) return img.src;
  }

  return null;
}

/**
 * Read the product name from the page (JSON-LD, og:title, h1, document.title).
 * Returns null if not found.
 */
function getProductName() {
  // Strategy 1: JSON-LD name field
  const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of jsonLdScripts) {
    try {
      const data = JSON.parse(script.textContent);
      if (typeof data.name === "string" && data.name.trim()) return data.name.trim();
    } catch (e) { /* ignore */ }
  }
  // Strategy 2: og:title
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle?.content?.trim()) return ogTitle.content.trim();
  // Strategy 3: First h1
  const h1 = document.querySelector("h1");
  if (h1?.textContent?.trim()) return h1.textContent.trim();
  // Strategy 4: document.title (strip " | Tesco" suffix common on product pages)
  if (document.title) {
    return document.title.replace(/\s*[\|–\-]\s*(Tesco|tesco).*$/i, "").trim() || null;
  }
  return null;
}

/**
 * Cache product name into browser.storage.local under key `productNames`.
 * Stored as { [tpnc]: name }. Keeps the map small — max 200 entries.
 */
async function cacheProductName(tpnc, name) {
  if (!tpnc || !name) return;
  try {
    const stored = await browser.storage.local.get("productNames");
    const map = stored.productNames || {};
    map[tpnc] = name;
    // Evict oldest entries if over limit
    const keys = Object.keys(map);
    if (keys.length > 200) {
      // Remove first 50 entries (oldest insertion order in V8)
      for (const k of keys.slice(0, 50)) delete map[k];
    }
    await browser.storage.local.set({ productNames: map });
  } catch (e) { /* storage failure is non-fatal */ }
}

// ── Data Fetching ────────────────────────────

// Check if history has any data — supports both array format and legacy object format
function hasHistoryData(history) {
  if (!history) return false;
  if (Array.isArray(history)) return history.length > 0;
  if (typeof history !== "object") return false;
  return (
    (history.normal && history.normal.length > 0) ||
    (history.discount && history.discount.length > 0) ||
    (history.clubcard && history.clubcard.length > 0)
  );
}

/**
 * Extract the numeric Tesco product identifier from either supported URL format.
 */
function getTpncFromUrl() {
  const match = window.location.pathname.match(/\/products\/(\d+)/);
  return match ? match[1] : null;
}

async function getRealData() {
  const tpnc = getTpncFromUrl();
  if (!tpnc) return null;

  try {
    const response = await browser.runtime.sendMessage({
      type: "FETCH_HISTORY",
      tpnc: tpnc
    });

    if (response && hasHistoryData(response.history)) {
      return response.history;
    }
  } catch (e) {
    console.error("Failed to fetch history:", e);
  }
  return null;
}

// ── Find Injection Point ─────────────────────

/**
 * Find where to insert the chart on the page.
 * Tries multiple strategies to accommodate the SPA layout.
 * Returns { element, mode } where mode is "before" or "after", or null.
 */
function findInsertionPoint() {
  // Strategy 0 (New Priority): Under the Product Image section
  // As explicitly requested, we look for the product image container/section.
  const imageSection = document.querySelector('section[aria-label="product images"]') || 
                       document.querySelector('section[aria-label="termékképek"]') ||
                       document.querySelector('[data-auto="product-image"]') ||
                       document.querySelector('.product-image__container');
  
  if (imageSection) {
    // On the new Tesco Layout, the image and product info are often siblings.
    // We want to find the top-most common parent of the 'hero' area to insert after it.
    let hero = imageSection;
    // Walk up to find the container that likely holds both image and details
    for (let i = 0; i < 3; i++) {
        if (hero.parentElement && 
            (hero.parentElement.classList.contains('mfe-pdp-wrapper') || 
             hero.parentElement.tagName === 'MAIN' ||
             hero.parentElement.classList.contains('product-details-page'))) {
            break;
        }
        if (hero.parentElement) hero = hero.parentElement;
    }
    return { element: hero, mode: "after" };
  }

  // Strategy 1: Check for the specific accordion container seen in the site's markup.
  // This is typically the "About this product" section.
  const accordionSelector = [
    '[data-auto="pdp-overview-accordion"]',
    '[data-testid="accordion"]',
    '.UKSL9q_container', // From screenshot
    '[class*="pop-overview-accordion"]',
    '[class*="pdp-overview-accordion"]'
  ].join(',');
  
  const accordion = document.querySelector(accordionSelector);
  if (accordion) {
    // Walk up to the top-most level of this section if it's inside a wrapper
    let target = accordion;
    if (accordion.parentElement && accordion.parentElement.classList.contains('azuiwe2GnJXyab4')) {
      target = accordion.parentElement;
    }
    return { element: target, mode: "before" };
  }

  // Strategy 0: Exact match based on the description header ID.
  const descriptionHeader = document.getElementById("accordion-header-product-description");
  if (descriptionHeader) {
    const container = descriptionHeader.closest('[data-auto*="accordion"]') || 
                      descriptionHeader.closest('section') || 
                      descriptionHeader.closest('.UKSL9q_item')?.parentElement;
    if (container) {
      return { element: container, mode: "before" };
    }
  }

  // Strategy 1: Prefer explicit product block identified by class used on Tesco pages.
  // mnwM3actwF_P5wK / mnwM3actwF_PSwK etc.
  const specialBlock = document.querySelector('[class*="mnwM3actwF_P"]') || 
                       document.querySelector('[class*="mnwM3actwF_S"]');
  if (specialBlock) {
    return { element: specialBlock, mode: "before" };
  }

  // Strategy 2 (primary): Find "About this product" / "A termékről" text
  // anywhere in the DOM and insert right BEFORE its container.
  const allElements = document.querySelectorAll(
    "h2, h3, h4, button, span, div, [class*='heading'], [class*='title'], [class*='accordion'], [class*='Accordion']"
  );
  for (const el of allElements) {
    // Only check direct text, not deeply nested children
    const ownText = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.ELEMENT_NODE)
      .map((n) => n.textContent.trim())
      .join("")
      .toLowerCase();

    if (ownText === "about this product" || ownText === "a termékről" || 
        ownText.includes("product description") || ownText.includes("termékleírás")) {
      // Walk up to a meaningful block container
      let section = el;
      while (section.parentElement && section.parentElement !== document.body) {
        const parent = section.parentElement;
        const style = window.getComputedStyle(parent);
        // Stop when we reach a block that looks like a top-level section
        if (
          parent.offsetWidth > document.body.offsetWidth * 0.5 &&
          (style.display === "block" || style.display === "flex") &&
          parent.children.length <= 10
        ) {
          section = parent;
          break;
        }
        section = parent;
      }
      return { element: section, mode: "before" };
    }
  }

  // Strategy 3: TreeWalker text-node search (catches hidden/unusual markup)
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        const t = node.textContent.trim().toLowerCase();
        if (t === "about this product" || t === "a termékről") {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_REJECT;
      },
    }
  );
  const textNode = walker.nextNode();
  if (textNode) {
    // Walk up enough levels to get a meaningful section boundary
    let container = textNode.parentElement;
    for (let i = 0; i < 5 && container.parentElement && container.parentElement !== document.body; i++) {
      const parent = container.parentElement;
      if (parent.offsetWidth > document.body.offsetWidth * 0.5 && parent.children.length <= 10) {
        container = parent;
        break;
      }
      container = parent;
    }
    return { element: container, mode: "before" };
  }

  // Strategy 4: Find product price area and insert after the product hero wrapper
  const priceEl =
    document.querySelector('[data-auto="price-value"]') ||
    document.querySelector('[class*="price"]');

  if (priceEl) {
    // Walk up to a full-width wrapper
    let el = priceEl;
    for (let i = 0; i < 15 && el.parentElement && el.parentElement !== document.body; i++) {
      const parent = el.parentElement;
      if (parent.offsetWidth > document.body.offsetWidth * 0.65) {
        return { element: parent, mode: "after" };
      }
      el = parent;
    }
    return { element: el, mode: "after" };
  }

  // Strategy 5: Fallback — product image
  const productImg =
    document.querySelector('img[src*="digitalcontent"][alt]') ||
    document.querySelector('[data-auto="product-image"] img') ||
    document.querySelector(".product-image__container img");

  if (productImg) {
    let el = productImg.closest("div");
    for (let i = 0; i < 10 && el && el.parentElement && el.parentElement !== document.body; i++) {
      const parent = el.parentElement;
      if (parent.offsetWidth > document.body.offsetWidth * 0.65) {
        return { element: parent, mode: "after" };
      }
      el = parent;
    }
    if (el) return { element: el, mode: "after" };
  }

  return null;
}

// ── Theme State ──────────────────────────────

let g_currentTheme = getSystemTheme();

function getSystemTheme() {
  return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
}

function toggleTheme() {
  const newTheme = g_currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(newTheme);
  browser.storage.local.set({chartTheme: newTheme}).catch(() => {});
}

function setButtonIcon(btn, isDark) {
  btn.innerHTML = ''; // Clear existing
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.style.width = "20px";
  svg.style.height = "20px";

  if (isDark) {
    // Sun Icon
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "5");
    svg.appendChild(circle);
    
    const lines = [
      [12, 1, 12, 3], [12, 21, 12, 23], [4.22, 4.22, 5.64, 5.64],
      [18.36, 18.36, 19.78, 19.78], [1, 12, 3, 12], [21, 12, 23, 12],
      [4.22, 19.78, 5.64, 18.36], [18.36, 5.64, 19.78, 4.22]
    ];
    lines.forEach(([x1, y1, x2, y2]) => {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", x1);
      line.setAttribute("y1", y1);
      line.setAttribute("x2", x2);
      line.setAttribute("y2", y2);
      svg.appendChild(line);
    });
  } else {
    // Moon Icon
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z");
    svg.appendChild(path);
  }
  btn.appendChild(svg);
}

function applyTheme(theme) {
  g_currentTheme = theme;
  const container = document.getElementById(CONTAINER_ID);
  if (!container) return;

  const toggleBtn = container.querySelector('.tpt-theme-toggle');
  
  if (theme === 'dark') {
    container.classList.add('tpt-theme-dark');
    if (toggleBtn) {
      setButtonIcon(toggleBtn, true);
      toggleBtn.title = getStrings().light;
    }
  } else {
    container.classList.remove('tpt-theme-dark');
    if (toggleBtn) {
      setButtonIcon(toggleBtn, false);
      toggleBtn.title = getStrings().dark;
    }
  }

  if (toggleBtn) toggleBtn.setAttribute('aria-label', toggleBtn.title);

  // Update chart colors if chart exists
  if (g_chartInstance) {
    updateChartTheme(g_chartInstance, theme);
  }
}

function chartPalette(dark) {
  return dark
    ? { lines: ["#99c6ff", "#52d5bf", "#ffca78"], ink: "#d0dfef", grid: "#3a526a", high: "#ff9399", bg: "#18283b" }
    : { lines: ["#1553ab", "#00776c", "#995308"], ink: "#536372", grid: "#d7dfe7", high: "#b32636", bg: "#ffffff" };
}

function updateChartTheme(chart, theme) {
  const colors = chartPalette(theme === "dark");
  for (const axis of Object.values(chart.options.scales)) {
    axis.ticks.color = colors.ink;
    axis.grid.color = colors.grid;
  }
  chart.options.plugins.legend.labels.color = colors.ink;
  chart.data.datasets.forEach((line, i) => {
    line.borderColor = line.pointBackgroundColor = colors.lines[i];
    line.pointBorderColor = colors.bg;
    line.backgroundColor = colors.lines[i] + "19";
  });
  chart.update("none");
}

function createStatCard(label, value, className = "") {
  const card = document.createElement("div");
  card.className = "tpt-stat-card";
  
  const labelDiv = document.createElement("div");
  labelDiv.className = "tpt-stat-label";
  labelDiv.textContent = label;
  
  const valueDiv = document.createElement("div");
  valueDiv.className = "tpt-stat-value" + (className ? " " + className : "");
  valueDiv.textContent = value;
  
  card.appendChild(labelDiv);
  card.appendChild(valueDiv);
  return card;
}

// ── Chart & UI Injection ─────────────────────

async function injectPriceTracker() {
  if (!g_isEnabled || g_isInjecting) return;
  
  const tpnc = getTpncFromUrl();
  if (!tpnc) return;

  g_isInjecting = true;
  try {
    // Cache the product name so the popup can show it in the alerts list
    const productName = getProductName();
    if (productName) cacheProductName(tpnc, productName); // fire-and-forget

    const existingContainer = document.getElementById(CONTAINER_ID);
    if (existingContainer) {
      // If the container is for the SAME product and already has a chart, do nothing.
      if (existingContainer.dataset.tpnc === tpnc) {
        const existingCanvas = existingContainer.querySelector('canvas');
        if (existingCanvas && (existingCanvas._tptChart || g_chartInstance)) {
           // Check if it's still in a reasonable place? No, let observer handle that.
           return;
        }
      }
      // If it's a different product or broken, remove it.
      removePriceTracker();
    }

    const t = getStrings();
    const insertion = findInsertionPoint();
    let finalInsertion = insertion;

    if (!finalInsertion) {
      console.warn("[TescoPriceTracker] Could not find insertion point — using fallback insertion.");
      const fallback = document.querySelector(
        'main, [role="main"], #content, .page-content, #root, #app, [data-auto="page-content"]'
      );
      if (fallback) {
        finalInsertion = { element: fallback, mode: "prepend" };
      } else {
        finalInsertion = { element: document.body, mode: "prepend" };
      }
    }

    // ── Build Container (Placeholder) ──
    const container = document.createElement("div");
    container.id = CONTAINER_ID;
    container.dataset.tpnc = tpnc; // Store current product ID

    // Title
    const title = document.createElement("div");
    title.className = "tpt-title";
    
    const titleLeft = document.createElement("div");
    titleLeft.style.cssText = "display:flex; align-items:center; gap:8px;";
    
    const titleIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    titleIcon.classList.add("tpt-icon");
    titleIcon.setAttribute("viewBox", "0 0 24 24");
    titleIcon.setAttribute("fill", "none");
    titleIcon.setAttribute("stroke", "currentColor");
    titleIcon.setAttribute("stroke-width", "2");
    
    const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    polyline.setAttribute("points", "22 12 18 12 15 21 9 3 6 12 2 12");
    titleIcon.appendChild(polyline);
    
    titleLeft.appendChild(titleIcon);
    titleLeft.appendChild(document.createTextNode(t.title));
    title.appendChild(titleLeft);

    const toggleBtn = document.createElement("button");
    toggleBtn.className = "tpt-theme-toggle";
    toggleBtn.type = "button";
    setButtonIcon(toggleBtn, g_currentTheme === 'dark');
    toggleBtn.onclick = (e) => {
      e.stopPropagation();
      toggleTheme();
    };
    title.appendChild(toggleBtn);
    container.appendChild(title);

    // ── Top Row: Product Image (left) + Stats (right) ──
    const topRow = document.createElement("div");
    topRow.className = "tpt-top-row";

    // Product Image
    const imageUrl = getProductImageUrl();
    if (imageUrl) {
      const imageWrapper = document.createElement("div");
      imageWrapper.className = "tpt-product-image";
      const img = document.createElement("img");
      img.src = imageUrl;
      img.alt = "Product";
      img.loading = "lazy";
      imageWrapper.appendChild(img);
      topRow.appendChild(imageWrapper);
    }

    // Stats Grid (Initial State)
    const statsGrid = document.createElement("div");
    statsGrid.className = "tpt-stats-grid";
    
    const locale = getLocale();
    const pagePrice = readPagePrice();
    const displayCurrent = pagePrice ? `${pagePrice.toLocaleString(locale)} Ft` : "—";

    statsGrid.appendChild(createStatCard(t.currentPrice, displayCurrent));
    statsGrid.appendChild(createStatCard(t.lowestPrice, "..."));
    statsGrid.appendChild(createStatCard(t.highestPrice, "..."));
    statsGrid.appendChild(createStatCard(t.averagePrice, "..."));
    statsGrid.appendChild(createStatCard(t.trend, "..."));
    statsGrid.appendChild(createStatCard(t.priceRange, "..."));
    
    topRow.appendChild(statsGrid);
    container.appendChild(topRow);

    // ── Chart Canvas (full width below) ──
    const chartWrapper = document.createElement("div");
    chartWrapper.className = "tpt-chart-wrapper tpt-loading";
    
    const loadingEl = document.createElement("div");
    loadingEl.className = "tpt-loading-spinner";
    
    const spinner = document.createElement("div");
    spinner.className = "spinner";
    loadingEl.appendChild(spinner);
    
    const loadingText = document.createElement("span");
    loadingText.textContent = t.loading;
    loadingEl.appendChild(loadingText);
    
    chartWrapper.appendChild(loadingEl);

    const canvas = document.createElement("canvas");
    canvas.id = "tpt-price-chart";
    canvas.setAttribute("role", "img");
    canvas.height = 280;
    chartWrapper.appendChild(canvas);
    container.appendChild(chartWrapper);

    // Footer
    const footer = document.createElement("div");
    footer.className = "tpt-footer";
    const openProduct = document.createElement("a");
    openProduct.href = "https://price-tracker.gavaller.com" + (detectLanguage() === "hu" ? "/hu" : "") + "/products/" + tpnc;
    openProduct.textContent = t.openProduct;
    openProduct.target = "_blank";
    openProduct.rel = "noopener noreferrer";
    footer.append(openProduct);
    container.appendChild(footer);

    // Insert into DOM immediately
    if (finalInsertion.mode === "before") {
      finalInsertion.element.parentNode.insertBefore(container, finalInsertion.element);
    } else if (finalInsertion.mode === "after") {
      finalInsertion.element.parentNode.insertBefore(container, finalInsertion.element.nextSibling);
    } else if (finalInsertion.mode === "prepend") {
      finalInsertion.element.insertBefore(container, finalInsertion.element.firstChild);
    } else {
      finalInsertion.element.appendChild(container);
    }

    applyTheme(g_currentTheme);

    // ── Fetch Real Data ──
    const realHistory = await getRealData();
    if (!g_isEnabled || getTpncFromUrl() !== tpnc || !container.isConnected) {
      container.remove();
      return;
    }
    chartWrapper.classList.remove("tpt-loading");
    const history = TptHistory.normalize(realHistory);
    showHistory({history, tpnc, t, locale, topRow, statsGrid, canvas, pagePrice});
    // An alert is based on the product, independent of the chart filters.
    const alertPrice = pagePrice ?? TptHistory.select(history, 1, true).stats?.latest;
    container.dataset.alertPrice = alertPrice ?? "";

    // ── Alerts Panel (after chart + stats) ──
    try {
      const alertsPanel = await buildAlertsPanel(tpnc, alertPrice);
      container.insertBefore(alertsPanel, footer);
    } catch (alertErr) {
      console.warn("[TescoPriceTracker] Alerts panel error:", alertErr);
    }

  } finally {
    g_isInjecting = false;
    // A previous request may have outlasted the SPA navigation debounce.
    const next = getTpncFromUrl();
    if (g_isEnabled && next && next !== tpnc) injectPriceTracker();
  }
}

function showHistory({ history, tpnc, t, locale, topRow, statsGrid, canvas, pagePrice }) {
  const toolbar = document.createElement("div");
  toolbar.className = "tpt-toolbar";
  const ranges = document.createElement("div");
  ranges.className = "tpt-ranges";
  ranges.setAttribute("role", "group");
  ranges.setAttribute("aria-label", t.period);
  const card = document.createElement("input");
  card.type = "checkbox";
  const label = document.createElement("label");
  label.className = "tpt-include-card";
  label.append(card, t.includeCard);
  const download = document.createElement("button");
  download.type = "button";
  download.className = "tpt-csv";
  download.textContent = t.download;
  toolbar.append(ranges, label, download);
  topRow.before(toolbar);
  const dates = document.createElement("div");
  dates.className = "tpt-dates";
  dates.setAttribute("aria-live", "polite");
  topRow.after(dates);

  function save(key, value) {
    applyPreferences({[key]: value});
    browser.storage.local.set({[key]: value}).catch(() => {});
  }
  for (const days of TptHistory.ranges) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.days = days;
    button.textContent = days ? t.days(days) : t.all;
    button.onclick = () => save("historyDays", days);
    ranges.append(button);
  }
  card.onchange = () => save("includeClubcard", card.checked);

  const price = value => value == null ? "—" : value.toLocaleString(locale) + " Ft";
  const date = new Intl.DateTimeFormat(locale, {year: "numeric", month: "short", day: "numeric", timeZone: "UTC"});
  const livePrice = document.createElement("span");
  livePrice.className = "tpt-page-price";
  livePrice.textContent = t.pagePrice + " · " + price(pagePrice);
  const title = document.querySelector("#tpt-price-tracker-container .tpt-title");
  title.insertBefore(livePrice, title.lastElementChild);
  let selected;
  download.onclick = () => {
    const csv = TptHistory.csv(selected.rows, card.checked);
    const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = `tesco-${tpnc}-${selected.rows[0].date}-${selected.rows.at(-1).date}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  g_updateHistory = () => {
    selected = TptHistory.select(history, g_historyDays, g_includeCard);
    const {rows, stats} = selected;
    for (const button of ranges.children) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.days) === g_historyDays));
    }
    card.checked = g_includeCard;
    download.disabled = !stats;
    toolbar.hidden = dates.hidden = history.length === 0;
    // The shelf price may have changed since the latest catalogue snapshot.
    livePrice.hidden = !history.length || !pagePrice || pagePrice === stats?.latest;
    const span = rows.length ? date.formatRange(new Date(rows[0].date), new Date(rows.at(-1).date)) : "";
    dates.textContent = span ? span + " · " + t.observations(stats?.count ?? 0, rows.length) : t.noData;

    const change = stats?.change;
    const pct = stats?.percent?.toLocaleString(locale, {maximumFractionDigits: 1, signDisplay: "exceptZero"});
    const trend = change == null ? "—" : change === 0 ? "0%" :
      `${change < 0 ? "↓" : "↑"} ${price(Math.abs(change))} (${pct}%)`;
    statsGrid.replaceChildren(
      createStatCard(history.length ? t.latest : t.currentPrice, price(history.length ? stats?.latest : pagePrice)),
      createStatCard(t.lowestPrice, price(stats?.min), "tpt-stat-low"),
      createStatCard(t.highestPrice, price(stats?.max), "tpt-stat-high"),
      createStatCard(t.averagePrice, price(stats?.average)),
      createStatCard(t.trend, trend, change < 0 ? "tpt-stat-low" : change > 0 ? "tpt-stat-high" : ""),
      createStatCard(t.priceRange, price(stats ? stats.max - stats.min : null)),
    );
    canvas.setAttribute("aria-label", [t.title, dates.textContent, ...Array.from(statsGrid.children,
      el => Array.from(el.children, child => child.textContent).join(" "))].join(", "));
    renderChart(canvas, rows, stats, t, locale);
  };
  g_updateHistory();
}

function renderChart(canvas, rows, stats, t, locale) {
  const colors = chartPalette(g_currentTheme === "dark");
  const acrossYears = rows[0]?.date.slice(0, 4) !== rows.at(-1)?.date.slice(0, 4);
  const date = new Intl.DateTimeFormat(locale, {
    month: "short", day: "numeric", year: acrossYears ? "2-digit" : undefined, timeZone: "UTC",
  });
  const labels = rows.map(row => date.format(new Date(row.date)));
  const series = [
    [t.chartLabel, "normal", []],
    [t.discountPrice, "discount", [8, 4]],
    [t.clubcardPrice, "clubcard", [4, 4]],
  ];
  const datasets = series.map(([label, key, borderDash], i) => {
    const data = rows.map(row => row[key] ?? null);
    return {
      label, data, borderDash, borderColor: colors.lines[i], borderWidth: 2,
      backgroundColor: colors.lines[i] + "19", fill: i === 0,
      pointBackgroundColor: colors.lines[i], pointBorderColor: colors.bg,
      pointBorderWidth: 1.5, pointHoverRadius: 5, pointHitRadius: 8,
      // Preserve isolated promotions even in a dense multi-month view.
      pointRadius: data.map((_, n) => rows.length <= 45 || data[n-1] == null || data[n+1] == null ? 3 : 0),
      tension: 0, spanGaps: false, hidden: !data.some(value => value != null),
    };
  });

  // Keep the existing canvas, chart and alerts while changing the window.
  if (g_chartInstance?.canvas === canvas) {
    g_chartInstance.data = { labels, datasets };
    for (const axis of Object.values(g_chartInstance.options.scales)) axis.display = !!stats;
    g_chartInstance.update("none");
    return;
  }
  g_chartInstance?.destroy();
  g_chartInstance = new Chart(canvas, {
    type: "line",
    data: {labels, datasets},
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: {intersect: false, mode: "index"},
      plugins: {
        legend: {
          position: "top", align: "end", onClick: null,
          labels: {
            boxWidth: 10, usePointStyle: true, color: colors.ink,
            filter: item => !item.hidden,
          },
        },
        tooltip: {
          backgroundColor: "#142638", padding: 12, cornerRadius: 8,
          callbacks: {
            label: context => context.dataset.label + ": " + context.parsed.y.toLocaleString(locale) + " Ft",
          },
        },
      },
      scales: {
        x: {
          display: !!stats, grid: {display: false},
          ticks: {color: colors.ink, font: {size: 11}, maxRotation: 0, maxTicksLimit: 9},
        },
        y: {
          display: !!stats, grid: {color: colors.grid}, grace: "6%",
          ticks: {color: colors.ink, font: {size: 11}, precision: 0,
            callback: value => value.toLocaleString(locale) + " Ft"},
        },
      },
    },
    plugins: [{
      id: "noDataText",
      afterDraw(chart) {
        if (chart.isDatasetVisible(0) || chart.isDatasetVisible(1) || chart.isDatasetVisible(2)) return;
        const {ctx, width, height} = chart;
        ctx.save();
        ctx.textAlign = "center";
        ctx.font = "14px sans-serif";
        ctx.fillStyle = chartPalette(g_currentTheme === "dark").ink;
        ctx.fillText(t.noData, width / 2, height / 2);
        ctx.restore();
      },
    }],
  });
  canvas._tptChart = g_chartInstance;
}

// ── Remove Tracker ───────────────────────────

function removePriceTracker() {
  g_updateHistory = null;
  // Destroy chart instance if present to avoid orphaned canvases
  try {
    if (g_chartInstance && typeof g_chartInstance.destroy === 'function') {
      g_chartInstance.destroy();
      g_chartInstance = null;
    }
  } catch (err) {
    console.warn('Failed to destroy chart instance during removal:', err);
  }

  const container = document.getElementById(CONTAINER_ID);
  if (container) container.remove();
}

// ── Message Listener ─────────────────────────

let g_isEnabled = false;
let g_observer = null;
let g_isInjecting = false;
// Keep reference to the Chart.js instance so we can destroy/recreate it reliably
let g_chartInstance = null;

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "SET_ENABLED") {
    g_isEnabled = message.enabled;
    if (g_isEnabled) {
      injectPriceTracker();
      startObserver();
    } else {
      removePriceTracker();
      stopObserver();
    }
  }

  if (message.type === "AUTH_STATE_CHANGED") {
    // Refresh the alerts panel in-place when auth state changes (e.g. logout from popup)
    const tpnc = getTpncFromUrl();
    if (!tpnc) return;
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    const existingPanel = container.querySelector("#tpt-alerts-panel");
    if (!existingPanel) return;
    buildAlertsPanel(tpnc, Number(container.dataset.alertPrice) || null).then((newPanel) => {
      existingPanel.replaceWith(newPanel);
    }).catch(console.error);
  }
});

// ── DOM Observer for SPA / Dynamic Loading ───

let g_debounceTimer = null;

function startObserver() {
  if (g_observer) return;

  g_observer = new MutationObserver(() => {
    if (!g_isEnabled) return;

    const container = document.getElementById(CONTAINER_ID);

    // If container is missing → try to inject
    if (!container) {
      if (g_isInjecting) return; // Already working on it
      if (g_debounceTimer) clearTimeout(g_debounceTimer);
      g_debounceTimer = setTimeout(() => {
        injectPriceTracker();
      }, 200);
      return;
    }

    // If we are currently injecting (loading data), don't treat the partial container as stale
    if (g_isInjecting) return;

    // If container exists but the chart instance is missing, try to re-render or re-inject
    const canvas = container.querySelector('canvas');
    const chartWrapper = container.querySelector('.tpt-chart-wrapper');
    const isLoading = chartWrapper && chartWrapper.classList.contains('tpt-loading');

    if (isLoading) return; // Still waiting for data, not an error

    const canvasMissingChart = !canvas || !(canvas._tptChart || g_chartInstance);
    // Removed canvasCollapsed check as it causes false-positives during SPA layout shifts
    
    // Check if the TPNC matches the URL (robustness)
    const tpnc = getTpncFromUrl();
    const tpncChanged = tpnc && container.dataset.tpnc !== tpnc;

    if (canvasMissingChart || tpncChanged) {
      if (g_debounceTimer) clearTimeout(g_debounceTimer);
      g_debounceTimer = setTimeout(() => {
        if (g_isInjecting) return;
        
        removePriceTracker();
        injectPriceTracker();
      }, 200);
    }
  });

  g_observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

function stopObserver() {
  if (g_observer) {
    g_observer.disconnect();
    g_observer = null;
  }
}

// ── Init — check stored state on page load ───

let g_historyDays = 30;
let g_includeCard = true;
let g_updateHistory = null;

function applyPreferences(values) {
  const days = "historyDays" in values ? TptHistory.range(values.historyDays) : g_historyDays;
  const include = "includeClubcard" in values ? values.includeClubcard !== false : g_includeCard;
  if (values.chartTheme === "light" || values.chartTheme === "dark") {
    if (values.chartTheme !== g_currentTheme) applyTheme(values.chartTheme);
  }
  if (days === g_historyDays && include === g_includeCard) return;
  g_historyDays = days;
  g_includeCard = include;
  g_updateHistory?.();
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  applyPreferences(Object.fromEntries(Object.entries(changes).map(([key, change]) => [key, change.newValue])));
});

browser.storage.local.get(["extensionEnabled", "historyDays", "includeClubcard", "chartTheme"]).then((result) => {
  applyPreferences(result);
  g_isEnabled = result.extensionEnabled ?? true;

  if (g_isEnabled) {
    injectPriceTracker();
    startObserver();
  }
});

// ── URL Change Detection (SPA) ───

let lastTpnc = getTpncFromUrl();

// Use 'setInterval' as a lightweight polling fall-back for URL changes
setInterval(() => {
  const currentTpnc = getTpncFromUrl();
  if (currentTpnc !== lastTpnc) {
    lastTpnc = currentTpnc;
    
    if (document.getElementById(CONTAINER_ID)?.dataset.tpnc !== currentTpnc) removePriceTracker();

    if (g_isEnabled && currentTpnc) {
      // Give React/Angular a moment to render the new page content
      setTimeout(() => injectPriceTracker().catch(console.error), 500); 
    }
  }
}, 500);
