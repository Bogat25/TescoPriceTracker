import { Component, input } from '@angular/core';

@Component({
  selector: 'app-hex-kpi',
  template: `
    <span>{{ label() }}</span>
    <strong [style.color]="accent()">{{ value() }}</strong>
  `,
  styles: [`
    :host {
      display:flex; flex-direction:column; justify-content:space-between;
      background:var(--surface-card); border:1px solid var(--border-color);
      padding:clamp(12px,1.5cqw,24px); border-radius:10px; overflow-wrap:anywhere;
    }
    span { color:var(--text-secondary); font-size:13px; }
    strong { margin-top:5px; font-size:clamp(17px,1.7cqw,25px); letter-spacing:-.03em; font-weight:650; }
  `],
})
export class HexKpi {
  value = input.required<string | number>();
  label = input.required<string>();
  accent = input('var(--text-primary)');
}
