// Run with node --test tests/extension-history.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..", "extension");
const source = fs.readFileSync(path.join(root, "content/history.js"), "utf8");
const { normalize, range, select, csv } = vm.runInNewContext(source + "\nTptHistory");

test("presets count calendar days and end on the last tracked day", () => {
  const history = normalize({
    normal: [{ start_date: "2025-12-01", end_date: "2026-10-28", price: 3799 }],
  });
  assert.equal(range("anything"), 30);
  for (const days of [7, 30, 90, 180, 0]) {
    const { rows } = select(history, range(days), true);
    assert.equal(rows.length, days || history.length);
    assert.equal(rows.at(-1).date, "2026-10-28");
  }
  assert.equal(select(history, 7, true).rows[0].date, "2026-10-22");
});

test("use one daily low for min, max, average and trend even with overlapping discounts", () => {
  const history = normalize({
    normal: [{ start_date: "2026-12-14", end_date: "2026-12-16", price: 3799 }],
    discount: [{ start_date: "2026-12-15", end_date: "2026-12-15", price: 2999 }],
    clubcard: [{ start_date: "2026-12-15", end_date: "2026-12-16", price: 3199 }],
  });
  const { stats } = select(history, 30, true);
  assert.equal(stats.min, 2999);
  assert.equal(stats.max, 3799);
  assert.equal(stats.latest, 3199);
  assert.equal(stats.change, -600);
  assert.equal(stats.average, Math.round((3799 + 2999 + 3199) / 3));
  assert.equal(select(history, 1, true).stats.min, 3199);
  const noCard = select(history, 30, false);
  assert.equal(noCard.stats.latest, 3799);
  assert.equal(noCard.stats.change, 0);
  assert.equal(noCard.stats.min, 2999);
  assert.equal(select(history, 30, true).stats.latest, 3199);
});

test("missing days stay blank, invalid prices are ignored and card-only periods can be hidden", () => {
  const history = normalize([
    {date: "2026-03-30", clubcard: {price: 500}},
    {date: "2026-03-28", normal: {price: 810}},
    {date: "2026-03-28", normal: {price: 800}},
    {date: "2026-03-29", normal: {price: 0}},
    {date: "2026-02-31", normal: {price: 10}},
  ]);
  assert.equal(history.length, 3);
  assert.equal(select(history, 7, true).stats.average, 650);
  assert.equal(select(history, 7, false).stats.latest, null);
  assert.equal(select(history, 7, false).stats.change, null);
  assert.equal(select(history, 1, false).stats, null);
  assert.equal(select(history, 1, true).stats.latest, 500);
  assert.equal(select(normalize(null), 30, true).stats, null);
});

test("export contains only the requested dates and eligible channels", () => {
  const history = normalize([
    {date:"2026-12-01", normal:{price:3999}},
    {date:"2026-12-16", normal:{price:3799}, clubcard:{price:3199}},
  ]);
  assert.equal(csv(select(history, 2, false).rows, false),
    "date,normal_huf,discount_huf,best_huf\r\n2026-12-15,,,\r\n2026-12-16,3799,,3799\r\n");
  assert.equal(csv(select(history, 1, true).rows, true),
    "date,normal_huf,discount_huf,clubcard_huf,best_huf\r\n2026-12-16,3799,,3199,3199\r\n");
});
