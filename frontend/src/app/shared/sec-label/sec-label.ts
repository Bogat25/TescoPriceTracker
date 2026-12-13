import { Component, input } from '@angular/core';

@Component({
  selector: 'app-sec-label',
  template: '<h2>{{ text() }}</h2>',
  styles: [`
    h2 { font-size:clamp(16px,1.5cqw,21px); font-weight:650; letter-spacing:-.025em; margin-bottom:12px; }
  `],
})
export class SecLabel {
  text = input.required<string>();
}
