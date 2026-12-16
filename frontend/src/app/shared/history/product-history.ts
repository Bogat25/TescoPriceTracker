import { Component, computed, inject, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslationService } from '../../services/translation.service';
import { StoresService } from '../../services/stores.service';
import { TranslatePipe } from '../translate.pipe';
import { TrendChart, TrendData, TrendLine } from './trend-chart';

export type PriceDay = {
  date: string;
  regular: number | null;
  promo: number | null;
  loyalty: number | null;
};
export type PriceSeries = { store: string; history: PriceDay[] }[];

export function priceLines(
  series: PriceSeries,
  days: number,
  name: (store: string) => string,
  label: (key: string) => string,
): TrendData {
  const allDates = [...new Set(series.flatMap((s) => s.history.map((r) => r.date)))].sort();
  const end = Date.parse(allDates.at(-1) ?? '');
  const dates = allDates.filter((date) => !days || Date.parse(date) >= end - (days - 1) * 86400000);
  const lines: TrendLine[] = [];
  series.forEach(({ store, history }, index) => {
    const byDate = new Map(history.map((row) => [row.date, row]));
    (['regular', 'promo', 'loyalty'] as const).forEach((channel, i) => {
      const values = dates.map((d) => byDate.get(d)?.[channel] ?? null);
      if (values.some((n) => n != null))
        lines.push({
          label: name(store) + ' · ' + label('price.' + channel),
          values,
          color: index * 3 + i,
          dashed: index > 0,
        });
    });
  });
  return { dates, lines };
}

export function dailyLows({ dates, lines }: TrendData) {
  return dates
    .map((_, i) => Math.min(...lines.map((l) => l.values[i] ?? Infinity)))
    .filter(Number.isFinite);
}

@Component({
  selector: 'pt-product-history',
  imports: [TrendChart, TranslatePipe, DecimalPipe],
  template: `
    <div class="head">
      <h2>{{ 'analysis.history' | translate }}</h2>
      <div class="ranges">
        @for (n of [7, 30, 90, 0]; track n) {
          <button type="button" [attr.aria-pressed]="period() === n" (click)="select(n)">
            {{ n ? n + ('home.day' | translate) : ('compare.range.all' | translate) }}
          </button>
        }
      </div>
    </div>
    @if (summary(); as s) {
      <div class="numbers">
        @for (item of s; track item.key) {
          <div>
            {{ item.key | translate }}<b>{{ item.value | number: '1.0-0' }} Ft</b>
          </div>
        }
      </div>
      <pt-trend-chart [data]="chart()" [title]="'analysis.history' | translate" />
      <p>{{ 'history.basis' | translate }} <span>{{ chart().dates[0] }} – {{ chart().dates.at(-1) }}</span></p>
    } @else {
      <p>{{ 'compare.noHistory' | translate }}</p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        background: var(--surface-card);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        padding: clamp(12px, 1.5cqw, 24px);
      }
      .head,
      .ranges,
      .numbers {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .head {
        justify-content: space-between;
        margin-bottom: 16px;
      }
      h2 {
        font-size: 19px;
        font-weight: 680;
      }
      button {
        padding: 6px 10px;
        cursor: pointer;
        border-radius: 6px;
        color: var(--text-secondary);
        font-size: 13px;
        font-weight: 600;
      }
      button[aria-pressed='true'],
      button:hover {
        color: var(--brand);
        background: var(--hover-bg);
      }
      .numbers {
        gap: 10px 24px;
        margin-bottom: 14px;
      }
      .numbers div,
      p {
        font-size: 12px;
        color: var(--text-secondary);
      }
      b {
        display: block;
        font-size: clamp(15px, 1.4cqw, 22px);
        color: var(--text-primary);
      }
      .numbers div:first-child b {
        color: var(--text-down);
      }
      p {
        margin-top: 8px;
      }
      p span { display: inline-block; font-variant-numeric: tabular-nums; }
    `,
  ],
})
export class ProductHistoryPanel {
  readonly series = input.required<PriceSeries>();
  readonly stores = inject(StoresService);
  readonly tl = inject(TranslationService);
  private readonly remembered = Number(document.cookie.match(/(?:^|; )tpt_chart_range=(\d+)/)?.[1]);
  readonly period = signal([0, 7, 30, 90].includes(this.remembered) ? this.remembered : 30);
  select(n: number) {
    this.period.set(n);
    document.cookie = 'tpt_chart_range=' + n + '; path=/; max-age=31536000; SameSite=Lax';
  }
  readonly chart = computed(() =>
    priceLines(
      this.series(),
      this.period(),
      (id) => this.stores.name(id),
      (key) => this.tl.t(key),
    ),
  );
  readonly summary = computed(() => {
    const prices = dailyLows(this.chart());
    if (!prices.length) return null;
    return [
      { key: 'history.low', value: Math.min(...prices) },
      { key: 'history.avg', value: prices.reduce((a, b) => a + b, 0) / prices.length },
      { key: 'history.high', value: Math.max(...prices) },
    ];
  });
}
