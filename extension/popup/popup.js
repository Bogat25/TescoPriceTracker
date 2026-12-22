// The toolbar popup: account, settings and a short list of the visitor's alerts.

import ENV from "../env/config.js";

const { el, icon, flag, brand, alertCondition } = TptUi;
const $ = (id) => document.getElementById(id);

const STRINGS = {
  en: {
    loginPrompt: "Log in to use the same price alerts here and on the website.",
    login: "Login", loggingIn: "Logging in...", loginFailed: "The login did not finish. Please try again.",
    logout: "Logout", switchAccount: "Switch",
    enable: "Show prices on Tesco", range: "Price history",
    days: (n) => (n ? `${n}d` : "All"),
    alerts: "My Alerts", loading: "Loading...", noAlerts: "No alerts yet", loadFailed: "Could not load your alerts.",
    more: (n) => `${n} more on the website`, paused: "Paused",
    website: "Open Price Tracker", light: "Light mode", dark: "Dark mode", language: "Váltás magyarra",
  },
  hu: {
    loginPrompt: "Jelentkezz be, hogy itt és a weboldalon ugyanazokat a riasztásokat lásd.",
    login: "Belépés", loggingIn: "Belépés...", loginFailed: "A bejelentkezés nem fejeződött be. Próbáld újra.",
    logout: "Kilépés", switchAccount: "Fiókváltás",
    enable: "Árak mutatása a Tesco oldalán", range: "Ártörténet",
    days: (n) => (n ? `${n} nap` : "Mind"),
    alerts: "Riasztásaim", loading: "Betöltés...", noAlerts: "Még nincs riasztás", loadFailed: "A riasztásaidat nem sikerült betölteni.",
    more: (n) => `Még ${n} a weboldalon`, paused: "Szünetel",
    website: "Price Tracker megnyitása", light: "Világos mód", dark: "Sötét mód", language: "Switch to English",
  },
};

let lang = "hu";
let theme = "light";
let days = 30;
/** Loaded alerts, null while loading, or false when they could not be loaded. */
let alerts = null;
const names = new Map();

const site = (path = "") => `${ENV.WEBSITE_URL}${lang === "hu" ? "/hu" : ""}${path}`;
const send = (message) => browser.runtime.sendMessage(message)
  .then((result) => result ?? { error: "no_answer" }, () => ({ error: "no_answer" }));
const save = (values) => browser.storage.local.set(values).catch(() => {});

function render() {
  const t = STRINGS[lang];
  document.documentElement.lang = lang;
  document.body.dataset.theme = theme;
  for (const node of document.querySelectorAll("[data-text]")) node.textContent = t[node.dataset.text];

  const label = (button, text) => { button.title = text; button.setAttribute("aria-label", text); };
  $("language").replaceChildren(flag(lang === "hu" ? "en" : "hu"));
  label($("language"), t.language);
  $("theme").replaceChildren(icon(theme === "dark" ? "sun" : "moon"));
  label($("theme"), theme === "dark" ? t.light : t.dark);

  $("ranges").replaceChildren(...TptHistory.ranges.map((value) => el("button", {
    type: "button", "aria-pressed": String(value === days), onclick: () => { days = value; save({ historyDays: days }); render(); },
  }, t.days(value))));
  $("website").href = site();
  renderAlerts();
}

// ── Alerts ───────────────────────────────────

const target = (alert) => alert.target || `tesco:${alert.productId}`;

/** The watched product's page on the website, as in alert-products.service.ts. */
function alertPath(ref) {
  if (ref.startsWith("g:")) return `/p/${encodeURIComponent(ref)}`;
  if (ref.startsWith("tesco:")) return `/products/${ref.slice("tesco:".length)}`;
  return `/o/${encodeURIComponent(ref)}`;
}

function renderAlerts() {
  const t = STRINGS[lang];
  const hint = (text) => el("p", { class: "hint" }, text);
  $("count").hidden = !alerts?.length;
  $("count").textContent = alerts?.length ?? "";
  if (alerts === null) return $("alert-list").replaceChildren(hint(t.loading));
  if (alerts === false) return $("alert-list").replaceChildren(hint(t.loadFailed));
  if (!alerts.length) return $("alert-list").replaceChildren(hint(t.noAlerts));

  $("alert-list").replaceChildren(...alerts.slice(0, 5).map((alert) => {
    const name = names.get(target(alert)) ?? "...";
    return el("a", {
      class: alert.enabled ? "alert" : "alert off", href: site(alertPath(target(alert))),
      target: "_blank", rel: "noopener", title: alert.enabled ? name : `${name} (${t.paused})`,
    }, el("span", {}, name), el("b", {}, alert.enabled ? alertCondition(alert, lang) : t.paused));
  }));
  if (alerts.length > 5) {
    $("alert-list").append(el("a", { class: "more", href: site("/alerts"), target: "_blank", rel: "noopener" }, t.more(alerts.length - 5)));
  }
}

async function loadName(ref) {
  const path = ref.startsWith("g:") ? "groups" : "offers";
  try {
    const response = await fetch(`${ENV.WEBSITE_URL}/api/prices/${path}/${encodeURIComponent(ref)}`);
    names.set(ref, (response.ok && (await response.json()).name) || ref);
  } catch {
    names.set(ref, ref);
  }
}

async function loadAlerts() {
  alerts = null;
  renderAlerts();
  const result = await send({ type: "ALERTS_LIST" });
  alerts = result.error ? false : result.alerts ?? [];
  renderAlerts();
  if (!alerts) return;
  await Promise.all([...new Set(alerts.slice(0, 5).map(target))].map(loadName));
  renderAlerts();
}

// ── Account ──────────────────────────────────

async function showAccount() {
  const { loggedIn, user } = await send({ type: "AUTH_STATUS" });
  $("signed-out").hidden = !!loggedIn;
  $("signed-in").hidden = $("alerts").hidden = !loggedIn;
  if (!loggedIn) return;
  const name = user?.name || user?.email || "Price Tracker";
  $("name").textContent = name;
  $("email").textContent = user?.email && user.email !== name ? user.email : "";
  $("avatar").textContent = name.charAt(0).toUpperCase();
  await loadAlerts();
}

async function signIn(type) {
  $("login").disabled = true;
  $("login").textContent = STRINGS[lang].loggingIn;
  $("login-error").hidden = true;
  const result = await send({ type });
  $("login").disabled = false;
  $("login").textContent = STRINGS[lang].login;
  $("login-error").hidden = !!result.success;
  await showAccount();
}

$("login").addEventListener("click", () => signIn("AUTH_LOGIN"));
// The gateway signs the current account out first, so the next one can be chosen.
$("switch").addEventListener("click", () => {
  $("signed-in").hidden = $("alerts").hidden = true;
  $("signed-out").hidden = false;
  signIn("AUTH_SWITCH_ACCOUNT");
});
$("logout").addEventListener("click", async () => {
  await send({ type: "AUTH_LOGOUT" });
  await showAccount();
});

// ── Settings ─────────────────────────────────

$("enabled").addEventListener("change", () => save({ extensionEnabled: $("enabled").checked }));
$("theme").addEventListener("click", () => {
  theme = theme === "dark" ? "light" : "dark";
  save({ theme });
  render();
});
$("language").addEventListener("click", () => {
  lang = lang === "hu" ? "en" : "hu";
  save({ popupLang: lang });
  render();
});
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !(changes.historyDays || changes.theme)) return;
  if (changes.historyDays) days = TptHistory.range(changes.historyDays.newValue);
  if (changes.theme) theme = changes.theme.newValue;
  render();
});

const stored = await browser.storage.local.get(["extensionEnabled", "popupLang", "historyDays", ...TptUi.THEME_KEYS]);
lang = stored.popupLang === "en" ? "en" : "hu";
theme = TptUi.theme(stored);
days = TptHistory.range(stored.historyDays);
$("header").prepend(brand());
$("alerts-icon").append(icon("bell"));
$("website").append(icon("open"));
$("enabled").checked = stored.extensionEnabled ?? true;
$("version").textContent = `Tesco Price Tracker ${browser.runtime.getManifest().version}`;
render();
await showAccount();
