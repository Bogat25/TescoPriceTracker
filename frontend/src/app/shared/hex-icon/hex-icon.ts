import { Component, input } from '@angular/core';

@Component({
  selector: 'app-hex-icon',
  template: `
    <span aria-hidden="true" [style.width.px]="size()" [style.height.px]="size()"
          [style.color]="accent()" [style.font-size.px]="size() * .46">{{ letter() }}</span>
  `,
  styles: [`
    span {
      display:grid; place-items:center; font-weight:650; border-radius:8px;
      background:color-mix(in srgb, currentColor 9%, transparent);
    }
  `],
})
export class HexIcon {
  letter = input.required<string>();
  accent = input('var(--brand)');
  size = input(32);
}
