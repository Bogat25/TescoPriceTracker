// Calendar days in UTC keep a seven-day selection seven days long across DST.
const TptHistory = (() => {
  const ranges = [7, 30, 90, 180, 0];
  const channels = ["normal", "discount", "clubcard"];
  const dayMs = 86400000;

  function day(date) {
    if (typeof date !== "string" || !/^20\d\d-\d\d-\d\d$/.test(date)) return null;
    const ms = Date.parse(date);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date ? ms : null;
  }

  // The product endpoint returns periods. Older responses used daily rows.
  function normalize(history) {
    const byDate = new Map();
    function add(channel, price, start, end) {
      if (start == null || end == null || !Number.isFinite(price) || price <= 0) return;
      for (let ms = start; ms <= end; ms += dayMs) {
        if (!byDate.has(ms)) byDate.set(ms, {});
        const row = byDate.get(ms);
        row[channel] = Math.min(row[channel] ?? Infinity, price);
      }
    }
    if (Array.isArray(history)) {
      for (const entry of history) {
        const date = day(entry.date);
        for (const key of channels) add(key, entry[key]?.price, date, date);
      }
    } else {
      const today = new Date().toISOString().slice(0, 10);
      for (const key of channels) {
        for (const entry of history?.[key] ?? []) {
          add(key, entry.price, day(entry.start_date), day(entry.end_date ?? today));
        }
      }
    }
    if (!byDate.size) return [];
    const days = [...byDate.keys()];
    const end = Math.max(...days);
    const rows = [];
    for (let ms = Math.min(...days); ms <= end; ms += dayMs) {
      rows.push({date: new Date(ms).toISOString().slice(0, 10), ...byDate.get(ms)});
    }
    return rows;
  }

  function select(history, days, includeCard) {
    const window = days ? history.slice(-days) : history;
    const rows = window.map(({date, normal, discount, clubcard}) => {
      const card = includeCard ? clubcard : null;
      const best = Math.min(normal ?? Infinity, discount ?? Infinity, card ?? Infinity);
      return {date, normal, discount, clubcard: card, best: Number.isFinite(best) ? best : null};
    });
    const prices = rows.map(row => row.best).filter(price => price !== null);
    if (!prices.length) return {rows, stats: null};
    const latest = rows.at(-1).best;
    const change = prices.length > 1 && latest != null ? latest - prices[0] : null;
    return {rows, stats: {
      latest, count: prices.length,
      min: Math.min(...prices), max: Math.max(...prices),
      average: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
      change, percent: change == null ? null : 100 * change / prices[0],
    }};
  }

  function csv(rows, includeCard) {
    const keys = ["normal", "discount", ...(includeCard ? ["clubcard"] : []), "best"];
    return [
      ["date", ...keys.map(key => key + "_huf")].join(","),
      ...rows.map(row => [row.date, ...keys.map(key => row[key])].join(",")),
    ].join("\r\n") + "\r\n";
  }

  return { ranges, range: value => ranges.includes(value) ? value : 30, normalize, select, csv };
})();
