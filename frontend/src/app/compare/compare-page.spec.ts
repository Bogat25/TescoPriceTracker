import { GroupHistory, HistoryRow } from '../services/catalog.service';
import { priceLines, dailyLows } from '../shared/history/product-history';

function chart(rows:GroupHistory['series'],range:number) {
  return priceLines(rows, range, id=>id, key=>key);
}

function bestOfDay(row:HistoryRow) {
  return dailyLows(chart([series('tesco:1','tesco',[row])],0))[0] ?? null;
}

function day(date: string, regular: number | null, promo: number | null = null, loyalty: number | null = null): HistoryRow {
  return { date, regular, promo, loyalty, unit_price: null, unit: null, availability: null };
}

function series(ref: string, store: string, history: HistoryRow[]): GroupHistory['series'][number] {
  return { store, ref, history };
}

describe('compare page history chart', () => {
  it('plots the price a shopper would actually pay', () => {
    expect(bestOfDay(day('2026-09-17', 499, 449, 399))).toBe(399);
    expect(bestOfDay(day('2026-09-17', 499, null, null))).toBe(499);
    expect(bestOfDay(day('2026-09-17', null))).toBeNull();
  });

  it('puts both stores on one timeline, with gaps where a store has no price', () => {
    const { dates, lines } = chart([
      series('tesco:1', 'tesco', [day('2026-09-15', 400), day('2026-09-17', 420)]),
      series('auchan:2', 'auchan', [day('2026-09-16', 380), day('2026-09-17', 390)]),
    ], 0);

    expect(dates).toEqual(['2026-09-15', '2026-09-16', '2026-09-17']);
    expect(lines[0].values).toEqual([400, null, 420]);
    expect(lines[1].values).toEqual([null, 380, 390]);
  });

  it('keeps only the chosen range', () => {
    const history = [day('2026-06-01', 300), day('2026-09-10', 320), day('2026-09-17', 340)];

    const quarter = chart([series('tesco:1', 'tesco', history)], 90);
    expect(quarter.dates).toEqual(['2026-09-10', '2026-09-17']);

    const month = chart([series('tesco:1', 'tesco', history)], 30);
    expect(month.dates).toEqual(['2026-09-10', '2026-09-17']);

    const everything = chart([series('tesco:1', 'tesco', history)], 0);
    expect(everything.dates).toHaveLength(3);
  });

  it('sorts dates that arrive out of order', () => {
    const { dates, lines } = chart([
      series('tesco:1', 'tesco', [day('2026-09-17', 420), day('2026-09-15', 400)]),
    ], 0);
    expect(dates).toEqual(['2026-09-15', '2026-09-17']);
    expect(lines[0].values).toEqual([400, 420]);
  });

  it('has nothing to draw for a product with no history', () => {
    expect(chart([], 90)).toEqual({ dates: [], lines: [] });
    expect(chart([series('tesco:1', 'tesco', [])], 90)).toEqual({ dates: [], lines: [] });
  });
});
