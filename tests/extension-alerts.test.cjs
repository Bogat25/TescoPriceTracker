// Run with node --test tests/*.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", "extension", file), "utf8");
const { TptUi, TptAlerts } = vm.runInNewContext(
  `${read("shared/ui.js")}\n${read("content/alerts-panel.js")}\n({ TptUi, TptAlerts })`,
  { browser: {}, matchMedia: () => ({ matches: true }) },
);
const request = (...args) => {
  const result = TptAlerts.request("105344258", ...args);
  return typeof result === "string" ? result : { ...result };
};

test("an alert is refused for the same reasons as on the website", () => {
  assert.equal(request(1799, "TARGET_PRICE", NaN), "errTarget");
  assert.equal(request(1799, "TARGET_PRICE", 1799), "errBelow");
  assert.equal(request(1799, "PERCENTAGE_DROP", 101), "errPct");
  assert.equal(request(null, "PERCENTAGE_DROP", 10), "errBase");
});

test("a valid alert has the fields the alert service expects", () => {
  assert.deepEqual(request(1799, "TARGET_PRICE", 1500), { productId: "105344258", alertType: "TARGET_PRICE", targetPrice: 1500 });
  assert.deepEqual(request(1799, "PERCENTAGE_DROP", 20),
    { productId: "105344258", alertType: "PERCENTAGE_DROP", dropPercentage: 20, basePriceAtCreation: 1799 });
});

test("prices are grouped in both languages, also with four digits", () => {
  assert.equal(TptUi.price(2039, "hu").replace(/\s/g, " "), "2 039 Ft");
  assert.equal(TptUi.price(2039, "en"), "2,039 Ft");
  assert.equal(TptUi.price(null, "hu"), "-");
  assert.equal(TptUi.alertCondition({ alertType: "PERCENTAGE_DROP", dropPercentage: 20 }, "hu"), "-20%");
});

test("a theme chosen in an earlier version is kept, otherwise the system decides", () => {
  assert.equal(TptUi.theme({ chartTheme: "light" }), "light");
  assert.equal(TptUi.theme({ theme: "dark", chartTheme: "light", popupTheme: "light" }), "dark");
  assert.equal(TptUi.theme({}), "dark");
});
