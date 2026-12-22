// Small building blocks used by the popup and by the panel on Tesco pages.
// Icons, logo and flags are the website's own (frontend/src/app/shared).

// Firefox says "browser" where Chrome and Edge say "chrome".
if (typeof browser === "undefined") globalThis.browser = chrome;

const TptUi = (() => {
  const SVG = "http://www.w3.org/2000/svg";

  const icons = {
    bell: "M4 17H20L18 14V9A6 6 0 0 0 6 9V14ZM10 21H14",
    moon: "M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15Z",
    sun: "M12 2V4M2 12H4M12 20V22M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12",
    close: "M6 6L18 18M6 18L18 6",
    open: "M14 4H20V10M20 4L11 13M18 14V20H4V6H10",
  };

  /** el("button", {class: "x", onclick: fn}, "text", child) */
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value == null || value === false) continue;
      if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? "" : value);
    }
    node.append(...children.filter((child) => child != null));
    return node;
  }

  function svg(tag, attributes, ...children) {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  const icon = (name) => svg("svg", {
    class: "tpt-icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75",
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
  }, svg("path", { d: icons[name] }));

  function brand() {
    const line = (d, color, width) => svg("path", {
      d, stroke: `var(--${color})`, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", fill: "none",
    });
    const candle = (x, y, width, height, color) => svg("rect", { x, y, width, height, rx: 4, fill: `var(--${color})` });
    return el("span", { class: "tpt-brand" },
      svg("svg", { viewBox: "0 0 128 128", "aria-hidden": "true" },
        line("M14 39V91L64 119L114 91V39L99 30 M14 39L29 30", "brand", 12),
        line("M46 35V26C46 2 82 2 82 26V35", "accent", 11),
        line("M40 49V85", "brand", 7), candle(33, 57, 14, 20, "brand"),
        line("M64 44V96", "accent", 7), candle(56.5, 52, 15, 36, "accent"),
        line("M88 57V86", "brand", 7), candle(81, 65, 14, 13, "brand")),
      el("span", {}, "Price Tracker"));
  }

  function flag(lang) {
    const path = (d, attributes) => svg("path", { d, ...attributes });
    const lines = lang === "hu"
      ? [path("M0 0h60v12H0z", { fill: "#ce2939" }), path("M0 12h60v12H0z", { fill: "white" }), path("M0 24h60v12H0z", { fill: "#477050" })]
      : [path("M0 0h60v36H0z", { fill: "#012169" }),
        path("M0 0l60 36M0 36L60 0", { stroke: "white", "stroke-width": 7 }),
        path("M-1 1L29 19M31 17L61 35M1 37L31 19M29 17L59 -1", { stroke: "#c8102e", "stroke-width": 2.5 }),
        path("M30 0v36M0 18h60", { stroke: "white", "stroke-width": 12 }),
        path("M30 0v36M0 18h60", { stroke: "#c8102e", "stroke-width": 7 })];
    return svg("svg", { class: "tpt-flag", viewBox: "0 0 60 36", "aria-hidden": "true" }, ...lines);
  }

  const locale = (lang) => (lang === "hu" ? "hu-HU" : "en-GB");

  /** 2 039 Ft, grouped like the website and Tesco do. */
  const price = (value, lang) => (value == null ? "-" :
    `${value.toLocaleString(locale(lang), { useGrouping: "always", maximumFractionDigits: 2 })} Ft`);

  /** "≤ 1 699 Ft" or "-20%", the condition of an alert. */
  const alertCondition = (alert, lang) => (alert.alertType === "TARGET_PRICE"
    ? `≤ ${price(alert.targetPrice, lang)}`
    : `-${alert.dropPercentage}%`);

  /** One theme for the popup and the panel. It follows the system until the visitor picks one. */
  function theme(stored) {
    const chosen = stored.theme ?? stored.chartTheme ?? stored.popupTheme;
    if (chosen === "light" || chosen === "dark") return chosen;
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  const THEME_KEYS = ["theme", "chartTheme", "popupTheme"];

  return { el, icon, brand, flag, locale, price, alertCondition, theme, THEME_KEYS };
})();
