// The price history panel below the product on Tesco HU product pages.
// It looks and reads like a product page on price-tracker.gavaller.com.

const CONTAINER_ID = "tpt-price-tracker-container";
const WEBSITE = "https://price-tracker.gavaller.com";
const { el, icon, brand, locale, price } = TptUi;

// ── Localization ─────────────────────────────
// Same wording as frontend/src/assets/i18n.

const TRANSLATIONS = {
  en: {
    title: "Price History", current: "Current", low: "Lowest", high: "Highest", average: "Average",
    trend: "Overall trend", points: "Data points",
    regular: "Regular", promo: "Promo", card: "Card price",
    range: "History range", days: (n) => `${n}d`, all: "All",
    includeCard: "Include Clubcard prices", download: "Download CSV",
    basis: "Based on the lowest available price each day, including card prices",
    basisNoCard: "Based on the lowest available price each day, without card prices",
    onPage: "On Tesco now", open: "Open on Price Tracker",
    light: "Light mode", dark: "Dark mode",
    loading: "Loading price history...", empty: "No price history yet", failed: "Could not load the price history. Please reload the page.",
  },
  hu: {
    title: "Ártörténet", current: "Aktuális", low: "Legalacsonyabb", high: "Legmagasabb", average: "Átlagos",
    trend: "Trend", points: "Adatpontok",
    regular: "Normál ár", promo: "Akció", card: "Kártyás ár",
    range: "Időszak", days: (n) => `${n} nap`, all: "Mind",
    includeCard: "Clubcard árakkal", download: "CSV letöltése",
    basis: "A napi legalacsonyabb elérhető ár alapján, a kártyás árakkal együtt",
    basisNoCard: "A napi legalacsonyabb elérhető ár alapján, a kártyás árak nélkül",
    onPage: "Most a Tescóban", open: "Megnyitás a Price Trackeren",
    light: "Világos mód", dark: "Sötét mód",
    loading: "Ártörténet betöltése...", empty: "Még nincs ártörténet", failed: "Az ártörténetet nem sikerült betölteni. Töltsd újra az oldalt.",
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

// ── Data Fetching ────────────────────────────

/**
 * Extract the numeric Tesco product identifier from either supported URL format.
 */
function getTpncFromUrl() {
  const match = window.location.pathname.match(/\/products\/(\d+)/);
  return match ? match[1] : null;
}

/** Daily prices, an empty list for an unknown product, or null when they could not be loaded. */
async function fetchHistory(tpnc) {
  try {
    const response = await browser.runtime.sendMessage({ type: "FETCH_HISTORY", tpnc });
    if (response?.history) return TptHistory.normalize(response.history);
  } catch (error) {
    console.error("[TescoPriceTracker] Could not load the history:", error);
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

// ── State ────────────────────────────────────

let g_isEnabled = false;
let g_isInjecting = false;
let g_historyDays = 30;
let g_includeCard = true;
let g_theme = TptUi.theme({});
/** The panel on the page: { root, tpnc, chart, showHistory, showTheme, refreshAlerts } */
let g_panel = null;

function save(values) {
  applyPreferences(values);
  browser.storage.local.set(values).catch(() => {});
}

function applyPreferences(values) {
  if (values.theme && values.theme !== g_theme) {
    g_theme = values.theme;
    g_panel?.showTheme();
  }
  const days = "historyDays" in values ? TptHistory.range(values.historyDays) : g_historyDays;
  const include = "includeClubcard" in values ? values.includeClubcard !== false : g_includeCard;
  if (days === g_historyDays && include === g_includeCard) return;
  g_historyDays = days;
  g_includeCard = include;
  g_panel?.showHistory?.();
}

// ── Panel ────────────────────────────────────

/** The website's font. The page keeps working with a system font if it cannot load. */
let g_font;
function loadFont() {
  g_font ??= new FontFace("Price Tracker Inter", `url(${browser.runtime.getURL("fonts/inter.woff2")})`, { weight: "100 900" })
    .load().then((font) => document.fonts.add(font)).catch(() => {});
  return g_font;
}

async function injectPriceTracker() {
  if (!g_isEnabled || g_isInjecting) return;
  const tpnc = getTpncFromUrl();
  if (!tpnc) return;
  if (g_panel?.root.isConnected && g_panel.tpnc === tpnc) return;

  g_isInjecting = true;
  try {
    removePriceTracker();
    const lang = detectLanguage();
    const panel = buildPanel(tpnc, lang);
    g_panel = panel;
    insertPanel(panel.root);

    const [history] = await Promise.all([fetchHistory(tpnc), loadFont()]);
    if (!g_isEnabled || getTpncFromUrl() !== tpnc || !panel.root.isConnected) {
      if (g_panel === panel) removePriceTracker();
      return;
    }
    fillPanel(panel, history, lang);
  } finally {
    g_isInjecting = false;
    // Tesco may have opened another product or redrawn the page in the meantime.
    const next = getTpncFromUrl();
    if (g_isEnabled && next && g_panel?.tpnc !== next) setTimeout(injectPriceTracker, 300);
  }
}

function insertPanel(root) {
  const point = findInsertionPoint();
  if (point) {
    point.element[point.mode](root);
    return;
  }
  const main = document.querySelector(
    'main, [role="main"], #content, .page-content, #root, #app, [data-auto="page-content"]'
  );
  (main ?? document.body).prepend(root);
}

/** Header, empty tiles and the chart card. The rest follows once the history is here. */
function buildPanel(tpnc, lang) {
  const t = TRANSLATIONS[lang];
  const themeButton = el("button", {
    type: "button", class: "tpt-theme-toggle", onclick: () => save({ theme: g_theme === "dark" ? "light" : "dark" }),
  });
  const pagePrice = el("span", { class: "tpt-page-price", hidden: true });
  const tiles = el("div", { class: "tpt-tiles" });
  const chartCard = el("div", { class: "tpt-card" },
    el("div", { class: "tpt-card-head" }, el("h2", {}, t.title)),
    el("div", { class: "tpt-chart" }, el("div", { class: "tpt-loading" }, t.loading)));
  const cards = el("div", { class: "tpt-cards" }, chartCard);

  const root = el("div", { id: CONTAINER_ID, class: "tpt-theme", lang },
    el("div", { class: "tpt-head" }, brand(), pagePrice,
      el("a", {
        href: `${WEBSITE}${lang === "hu" ? "/hu" : ""}/products/${tpnc}`, target: "_blank", rel: "noopener noreferrer",
      }, t.open, icon("open")),
      themeButton),
    tiles, cards);

  const panel = { root, tpnc, tiles, cards, chartCard, pagePrice, chart: null };
  panel.showTheme = () => {
    const label = g_theme === "dark" ? t.light : t.dark;
    root.dataset.theme = g_theme;
    themeButton.replaceChildren(icon(g_theme === "dark" ? "sun" : "moon"));
    themeButton.title = label;
    themeButton.setAttribute("aria-label", label);
    if (panel.chart) paintChart(panel.chart);
  };
  panel.showTheme();
  showTiles(tiles, t, lang, null);
  return panel;
}

function showTiles(tiles, t, lang, stats) {
  const percent = stats?.percent;
  const trend = percent == null ? "-" :
    `${percent.toLocaleString(locale(lang), { maximumFractionDigits: 1, signDisplay: "exceptZero" })}%`;
  const tile = (label, value, tone) => el("div", { class: "tpt-tile" }, el("span", {}, label), el("b", { class: tone }, value));
  tiles.replaceChildren(
    tile(t.current, price(stats?.latest, lang), "tpt-now"),
    tile(t.low, price(stats?.min, lang), "tpt-low"),
    tile(t.high, price(stats?.max, lang), "tpt-high"),
    tile(t.average, price(stats?.average, lang)),
    tile(t.trend, trend, percent < 0 ? "tpt-low" : percent > 0 ? "tpt-high" : null),
    tile(t.points, stats?.count ?? "-", "tpt-points"),
  );
}

function fillPanel(panel, history, lang) {
  const t = TRANSLATIONS[lang];
  const shelfPrice = readPagePrice();
  const latest = TptHistory.select(history ?? [], 1, true).stats?.latest;
  const known = [shelfPrice, latest].filter((value) => value != null);

  const alerts = TptAlerts.card(panel.tpnc, known.length ? Math.min(...known) : null, lang);
  panel.refreshAlerts = alerts.refresh;
  panel.cards.append(alerts.root);

  const chartBox = panel.chartCard.querySelector(".tpt-chart");
  if (!history?.length) {
    chartBox.firstChild.textContent = history ? t.empty : t.failed;
    return;
  }

  const ranges = el("div", { class: "tpt-ranges", role: "group", "aria-label": t.range },
    ...TptHistory.ranges.map((days) => el("button", {
      type: "button", "data-days": days, onclick: () => save({ historyDays: days }),
    }, days ? t.days(days) : t.all)));
  panel.chartCard.querySelector(".tpt-card-head").append(ranges);

  let selected;
  const card = el("input", { type: "checkbox", onchange: () => save({ includeClubcard: card.checked }) });
  const download = el("button", { type: "button", class: "tpt-csv", onclick: () => downloadCsv(panel.tpnc, selected.rows, card.checked) }, t.download);
  const canvas = el("canvas", { role: "img" });
  const empty = el("div", { class: "tpt-loading" }, t.empty);
  const note = el("p", { class: "tpt-note", "aria-live": "polite" });
  chartBox.before(el("div", { class: "tpt-tools" }, el("label", {}, card, t.includeCard), download));
  chartBox.replaceChildren(canvas, empty);
  chartBox.after(note);

  const day = new Intl.DateTimeFormat(locale(lang), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  panel.showHistory = () => {
    selected = TptHistory.select(history, g_historyDays, g_includeCard);
    const { rows, stats } = selected;
    for (const button of ranges.children) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.days) === g_historyDays));
    }
    card.checked = g_includeCard;
    download.disabled = !stats;
    empty.hidden = !!stats;
    canvas.hidden = !stats;
    showTiles(panel.tiles, t, lang, stats);
    // The shelf price may have changed since the latest catalogue snapshot.
    panel.pagePrice.hidden = !shelfPrice || shelfPrice === stats?.latest;
    panel.pagePrice.replaceChildren(`${t.onPage}: `, el("b", {}, price(shelfPrice, lang)));
    const span = day.formatRange(new Date(rows[0].date), new Date(rows.at(-1).date));
    note.textContent = `${span} · ${g_includeCard ? t.basis : t.basisNoCard}`;
    canvas.setAttribute("aria-label", [t.title, span,
      ...Array.from(panel.tiles.children, (tile) => Array.from(tile.children, (part) => part.textContent).join(" "))].join(", "));
    drawChart(panel, canvas, rows, t, lang);
  };
  panel.showHistory();
}

function downloadCsv(tpnc, rows, includeCard) {
  const url = URL.createObjectURL(new Blob([TptHistory.csv(rows, includeCard)], { type: "text/csv;charset=utf-8" }));
  el("a", { href: url, download: `tesco-${tpnc}-${rows[0].date}-${rows.at(-1).date}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ── Chart ────────────────────────────────────
// Same colours and options as frontend/src/app/shared/history/trend-chart.ts.

const LINES = { light: ["#1553ab", "#00776c", "#995308"], dark: ["#92c4ff", "#5fe3cb", "#ffca78"] };
const GRID = { light: "#e1e7ed", dark: "#294055" };

function drawChart(panel, canvas, rows, t, lang) {
  const dates = rows.map((row) => row.date);
  const datasets = [[t.regular, "normal", []], [t.promo, "discount", [6, 4]], [t.card, "clubcard", [6, 4]]]
    .map(([label, key, borderDash], i) => {
      const data = rows.map((row) => row[key] ?? null);
      return {
        label, data, borderDash, borderWidth: 2, fill: i === 0 ? "origin" : false,
        pointRadius: dates.length > 100 ? 1.5 : dates.length > 40 ? 2 : 3, pointHoverRadius: 6, pointHitRadius: 10,
        tension: 0, spanGaps: false, tone: i,
      };
    })
    .filter((line) => line.data.some((value) => value != null));

  paintLines(datasets);
  if (panel.chart) {
    panel.chart.data = { labels: dates, datasets };
    panel.chart.update("none");
    return;
  }
  Chart.defaults.font.family = getComputedStyle(panel.root).fontFamily;
  const short = new Intl.NumberFormat(locale(lang), { useGrouping: "always", maximumFractionDigits: 0 });
  panel.chart = new Chart(canvas, {
    type: "line",
    data: { labels: dates, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxTicksLimit: 7, maxRotation: 0, callback(value) { return this.getLabelForValue(value).slice(5); } },
        },
        y: { ticks: { maxTicksLimit: 6, callback: (value) => `${short.format(value)} Ft` } },
      },
      plugins: {
        legend: { position: "bottom", onClick: null, labels: { usePointStyle: true, boxHeight: 7, padding: 16 } },
        tooltip: { callbacks: { label: (item) => `${item.dataset.label}  ${price(item.parsed.y, lang)}` } },
      },
    },
  });
  paintChart(panel.chart);
}

function paintLines(datasets) {
  for (const line of datasets) {
    const color = LINES[g_theme][line.tone];
    line.borderColor = line.pointBackgroundColor = line.pointBorderColor = color;
    line.backgroundColor = `${color}16`;
  }
}

function paintChart(chart) {
  const ink = getComputedStyle(chart.canvas).getPropertyValue("--text-secondary").trim();
  paintLines(chart.data.datasets);
  chart.options.color = ink;
  for (const axis of [chart.options.scales.x, chart.options.scales.y]) {
    axis.ticks.color = ink;
    axis.grid.color = axis.border.color = GRID[g_theme];
  }
  chart.update("none");
}

// ── Remove Tracker ───────────────────────────

function removePriceTracker() {
  g_panel?.chart?.destroy();
  g_panel?.root.remove();
  g_panel = null;
  // Left behind by an earlier version of the extension that was updated while the page was open.
  document.getElementById(CONTAINER_ID)?.remove();
}

// ── Keep the panel on the page ───────────────

let g_observer = null;
let g_debounceTimer = null;

// Tesco replaces parts of the page while it loads and when the product changes.
function startObserver() {
  if (g_observer) return;
  g_observer = new MutationObserver(() => {
    if (!g_isEnabled || g_isInjecting) return;
    if (g_panel?.root.isConnected && g_panel.tpnc === (getTpncFromUrl() ?? g_panel.tpnc)) return;
    clearTimeout(g_debounceTimer);
    g_debounceTimer = setTimeout(injectPriceTracker, 200);
  });
  g_observer.observe(document.body, { childList: true, subtree: true });
}

function setEnabled(enabled) {
  g_isEnabled = enabled;
  if (enabled) {
    injectPriceTracker();
    startObserver();
  } else {
    g_observer?.disconnect();
    g_observer = null;
    removePriceTracker();
  }
}

// ── Settings ─────────────────────────────────

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  applyPreferences(Object.fromEntries(Object.entries(changes).map(([key, change]) => [key, change.newValue])));
  if (changes.extensionEnabled) setEnabled(changes.extensionEnabled.newValue ?? true);
  // Signed in or out, here, in the popup or in another tab. A refreshed token changes nothing.
  const session = changes.tpt_auth_session;
  if (session && !session.oldValue !== !session.newValue) g_panel?.refreshAlerts?.();
});

browser.storage.local.get(["extensionEnabled", "historyDays", "includeClubcard", ...TptUi.THEME_KEYS]).then((stored) => {
  applyPreferences({ ...stored, theme: TptUi.theme(stored) });
  setEnabled(stored.extensionEnabled ?? true);
});

// ── URL Change Detection (SPA) ───────────────

let g_lastTpnc = getTpncFromUrl();
setInterval(() => {
  const tpnc = getTpncFromUrl();
  if (tpnc === g_lastTpnc) return;
  g_lastTpnc = tpnc;
  if (g_panel?.tpnc !== tpnc) removePriceTracker();
  // Give Tesco a moment to render the new page content.
  if (tpnc) setTimeout(() => injectPriceTracker().catch(console.error), 500);
}, 500);
