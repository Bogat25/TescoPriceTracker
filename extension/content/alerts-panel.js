// The price alert card next to the chart. Same form as on the website
// (frontend/src/app/shared/store-alert-form), plus this product's own alerts.

const TptAlerts = (() => {
  const { el, icon, price, alertCondition } = TptUi;

  const STRINGS = {
    en: {
      title: "Price alert", current: "Current lowest price",
      target: "Target price (Ft)", pct: "% drop", pctExample: "e.g. 10 (%)",
      save: "Set alert", login: "Log in to save price alerts", saved: "Alert saved.",
      active: "Active", paused: "Paused", remove: "Delete alert", wait: "Please wait...",
      errTarget: "Enter a target price above 0.", errBelow: "The target must be below the current price.",
      errPct: "Enter a percentage between 1 and 100.", errBase: "This product has no current price.",
      errLogin: "Your session has expired. Log in again to save the alert.", errSave: "Could not save the alert.",
      errLoad: "Could not load your alerts.", errChange: "Could not change the alert.",
      errSignIn: "The login did not finish. Please try again.",
    },
    hu: {
      title: "Árértesítő", current: "Jelenlegi legalacsonyabb ár",
      target: "Célár (Ft)", pct: "% csökkenés", pctExample: "pl. 10 (%)",
      save: "Értesítő beállítása", login: "Jelentkezz be az árértesítők mentéséhez", saved: "Értesítő elmentve.",
      active: "Aktív", paused: "Szünetel", remove: "Értesítő törlése", wait: "Egy pillanat...",
      errTarget: "Adj meg 0-nál nagyobb célárat.", errBelow: "A célárnak a jelenlegi ár alatt kell lennie.",
      errPct: "Adj meg 1 és 100 közötti százalékot.", errBase: "Ennek a terméknek nincs aktuális ára.",
      errLogin: "A munkameneted lejárt. Jelentkezz be újra az értesítő mentéséhez.", errSave: "Az értesítőt nem sikerült menteni.",
      errLoad: "Az értesítőidet nem sikerült betölteni.", errChange: "Az értesítőt nem sikerült módosítani.",
      errSignIn: "A bejelentkezés nem fejeződött be. Próbáld újra.",
    },
  };

  const send = (message) => browser.runtime.sendMessage(message)
    .then((result) => result ?? { error: "no_answer" }, () => ({ error: "no_answer" }));
  const signedOut = (result) => result.error === "not_authenticated" || result.error === "unauthorized";

  /** The alert to create, or the name of the message that says why it cannot be saved. */
  function request(productId, current, type, value) {
    if (type === "TARGET_PRICE") {
      if (!(value > 0)) return "errTarget";
      if (current != null && value >= current) return "errBelow";
      return { productId, alertType: type, targetPrice: value };
    }
    if (!(value > 0 && value <= 100)) return "errPct";
    if (!current) return "errBase";
    return { productId, alertType: type, dropPercentage: value, basePriceAtCreation: current };
  }

  /** The card for one product. `refresh` reloads it after signing in or out. */
  function card(productId, current, lang) {
    const t = STRINGS[lang];
    let type = "TARGET_PRICE";
    let loggedIn = false;

    const list = el("div", { class: "tpt-alerts", hidden: true });
    const message = el("p", { class: "tpt-message", role: "status", hidden: true });
    const input = el("input", { class: "tpt-value", type: "number", min: 1, step: 1, oninput: () => { say(""); mark(); } });
    const submit = el("button", { type: "button", class: "tpt-save", onclick: () => (loggedIn ? save() : login()) });
    const choice = (attributes, label) => el("button", { type: "button", ...attributes }, label);
    const types = el("div", { class: "tpt-choices", role: "group" },
      choice({ "data-type": "TARGET_PRICE", onclick: () => pick("TARGET_PRICE") }, t.target),
      choice({ "data-type": "PERCENTAGE_DROP", onclick: () => pick("PERCENTAGE_DROP") }, t.pct));
    const presets = el("div", { class: "tpt-choices", role: "group" }, ...[5, 10, 20].map((percent) =>
      choice({ "data-percent": percent, onclick: () => { input.value = preset(percent); say(""); mark(); } }, `-${percent}%`)));

    const root = el("div", { class: "tpt-card" }, el("h2", {}, t.title),
      current ? el("p", { class: "tpt-hint" }, `${t.current}: `, el("b", {}, price(current, lang))) : null,
      list, types, current ? presets : null, input, submit, message);

    const preset = (percent) => (type === "PERCENTAGE_DROP" ? percent : Math.floor(current * (100 - percent) / 100));

    function say(text, ok = false) {
      message.textContent = text;
      message.hidden = !text;
      message.classList.toggle("tpt-ok", ok);
    }

    function mark() {
      for (const button of types.children) button.setAttribute("aria-pressed", String(button.dataset.type === type));
      for (const button of presets.children) {
        button.setAttribute("aria-pressed", String(Number(input.value) === preset(Number(button.dataset.percent))));
      }
    }

    function pick(next) {
      type = next;
      input.value = "";
      input.placeholder = type === "TARGET_PRICE" ? t.target : t.pctExample;
      input.setAttribute("aria-label", type === "TARGET_PRICE" ? t.target : t.pct);
      say("");
      mark();
    }

    function showLogin(value) {
      loggedIn = value;
      submit.textContent = loggedIn ? t.save : t.login;
    }

    /** Runs a request with the button locked, so a double click cannot send it twice. */
    async function busy(button, message) {
      button.disabled = true;
      const result = await send(message);
      button.disabled = false;
      if (signedOut(result)) {
        showLogin(false);
        list.hidden = true;
        say(t.errLogin);
      }
      return result;
    }

    async function login() {
      say(t.wait, true);
      const result = await busy(submit, { type: "AUTH_LOGIN" });
      say(result.success ? "" : t.errSignIn);
      if (result.success) await refresh();
    }

    async function save() {
      const alert = request(productId, current, type, input.valueAsNumber);
      if (typeof alert === "string") {
        say(t[alert]);
        input.focus();
        return;
      }
      const result = await busy(submit, { type: "ALERTS_CREATE", alert });
      if (signedOut(result)) return;
      if (result.error) {
        say(t.errSave);
        return;
      }
      pick(type);
      say(t.saved, true);
      await refresh();
    }

    function row(alert) {
      const state = el("button", { type: "button", class: "tpt-state", onclick: async () => {
        const result = await busy(state, { type: "ALERTS_TOGGLE", alertId: alert.id, enabled: !alert.enabled });
        if (!result.error) alert.enabled = !alert.enabled;
        else if (!signedOut(result)) say(t.errChange);
        show();
      } });
      const remove = el("button", { type: "button", class: "tpt-delete", title: t.remove, "aria-label": t.remove, onclick: async () => {
        const result = await busy(remove, { type: "ALERTS_DELETE", alertId: alert.id });
        if (!result.error) {
          node.remove();
          list.hidden = !list.children.length;
        } else if (!signedOut(result)) say(t.errChange);
      } }, icon("close"));
      const node = el("div", { class: "tpt-alert" }, el("b", {}, alertCondition(alert, lang)), state, remove);
      const show = () => {
        node.classList.toggle("tpt-off", !alert.enabled);
        state.textContent = alert.enabled ? t.active : t.paused;
        state.setAttribute("aria-pressed", String(!!alert.enabled));
      };
      show();
      return node;
    }

    async function refresh() {
      showLogin(!!(await send({ type: "AUTH_STATUS" })).loggedIn);
      if (!loggedIn) {
        list.hidden = true;
        return;
      }
      const result = await send({ type: "ALERTS_LIST_FOR_PRODUCT", productId });
      if (signedOut(result)) showLogin(false);
      else if (result.error) say(t.errLoad);
      const alerts = result.alerts ?? [];
      list.replaceChildren(...alerts.map(row));
      list.hidden = !alerts.length;
    }

    pick(type);
    showLogin(false);
    refresh();
    return { root, refresh };
  }

  return { card, request };
})();
