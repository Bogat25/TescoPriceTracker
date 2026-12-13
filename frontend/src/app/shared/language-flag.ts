import { Component, input } from '@angular/core';
import { Lang } from '../services/translation.service';

@Component({
  selector: 'pt-language-flag',
  template: `
    <svg viewBox="0 0 60 36" width="22" height="14" aria-hidden="true">
      @if (lang() === 'hu') {
        <path fill="#ce2939" d="M0 0h60v12H0z" />
        <path fill="white" d="M0 12h60v12H0z" />
        <path fill="#477050" d="M0 24h60v12H0z" />
      } @else {
        <path fill="#012169" d="M0 0h60v36H0z" />
        <path stroke="white" stroke-width="7" d="M0 0l60 36M0 36L60 0" />
        <path
          stroke="#c8102e"
          stroke-width="2.5"
          d="M-1 1L29 19M31 17L61 35M1 37L31 19M29 17L59 -1"
        />
        <path stroke="white" stroke-width="12" d="M30 0v36M0 18h60" />
        <path stroke="#c8102e" stroke-width="7" d="M30 0v36M0 18h60" />
      }
    </svg>
  `,
  styles: [
    ':host { display:inline-flex; flex:none; border-radius:2px; overflow:hidden; box-shadow:0 0 0 1px var(--border-color); }',
  ],
})
export class LanguageFlag {
  readonly lang = input.required<Lang>();
}
