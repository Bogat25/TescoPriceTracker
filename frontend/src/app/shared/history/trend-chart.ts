import { ChartThemeService } from '../../services/chart-theme.service';
import { Component, ElementRef, afterRenderEffect, inject, input, viewChild } from '@angular/core';
import {
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { ThemeService } from '../../services/theme.service';
import { TranslationService } from '../../services/translation.service';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Legend,
  Filler,
  Tooltip,
);

export interface TrendLine {
  label: string;
  values: (number | null)[];
  color: number;
  dashed?: boolean;
}

export interface TrendData {
  dates: string[];
  lines: TrendLine[];
}

@Component({
  selector: 'pt-trend-chart',
  template: '<canvas #canvas role="img" [attr.aria-label]="title()"></canvas>',
  styles: [
    ':host {display:block; position:relative; min-width:0; height:clamp(240px,22cqw,345px);}',
  ],
})
export class TrendChart {
  private readonly chartTheme = inject(ChartThemeService);
  readonly data = input.required<TrendData>();
  readonly title = input.required<string>();
  readonly unit = input(' Ft');
  private readonly theme = inject(ThemeService);
  private readonly tl = inject(TranslationService);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    afterRenderEffect((cleanup) => {
      const { dates, lines } = this.data();
      const colors =
        this.theme.theme() === 'dark'
          ? ['#92c4ff', '#5fe3cb', '#ffca78', '#ff99c9', '#c5b2ff', '#ff9d87']
          : ['#1553ab', '#00776c', '#995308', '#b61965', '#6942ad', '#b23421'];
      const fmt = new Intl.NumberFormat(this.tl.lang() === 'hu' ? 'hu-HU' : 'en-GB', {
        maximumFractionDigits: 2,
      });
      const unit = this.unit();
      const chart = new Chart(this.canvas().nativeElement, {
        type: 'line',
        data: {
          labels: dates,
          datasets: lines.map(({ label, values, color, dashed }, i) => {
            const stroke = colors[color % colors.length];
            return {
              label,
              data: values,
              borderColor: stroke,
              pointBackgroundColor: stroke,
              backgroundColor: stroke + '16',
              borderWidth: 2,
              fill: i === 0 ? ('origin' as const) : (false as const),
              pointRadius: dates.length > 100 ? 1.5 : dates.length > 40 ? 2 : 3,
              pointHoverRadius: 6,
              pointHitRadius: 10,
              tension: 0,
              spanGaps: false,
              borderDash: dashed ? [6, 4] : [],
            };
          }),
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: {
              grid: { display: false },
              ticks: { maxTicksLimit: 7, maxRotation: 0, callback: (_, i) => dates[i]?.slice(5) },
            },
            y: { ticks: { maxTicksLimit: 6, callback: (n) => fmt.format(Number(n)) + unit } },
          },
          plugins: {
            legend: {
              position: 'bottom',
              labels: { usePointStyle: true, boxHeight: 7, padding: 16 },
            },
            tooltip: {
              callbacks: { label: (c) => c.dataset.label + '  ' + fmt.format(c.parsed.y!) + unit },
            },
          },
        },
      });
      cleanup(() => chart.destroy());
    });
  }
}
