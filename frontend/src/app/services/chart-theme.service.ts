import { Injectable, effect, inject } from '@angular/core';
import { Chart } from 'chart.js';
import { ThemeService } from './theme.service';

// Keep Chart.js out of the initial bundle. Start syncing colours on the first chart.
@Injectable({ providedIn: 'root' })
export class ChartThemeService {
  constructor() {
    const theme = inject(ThemeService);
    effect(() => {
      const styles = getComputedStyle(document.documentElement);
      Chart.defaults.font.family = styles.getPropertyValue('--font-ui').trim();
      Chart.defaults.color = styles.getPropertyValue('--text-secondary').trim();
      Chart.defaults.borderColor = theme.theme() === 'dark' ? '#294055' : '#e1e7ed';
      for (const chart of Object.values(Chart.instances)) chart.update('none');
    });
  }
}
