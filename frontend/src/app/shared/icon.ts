import { Component, input } from '@angular/core';

const paths = {
  home: 'M3 10 12 3 21 10V21H15V14H9V21H3Z',
  search: 'M17 17 22 22M18 10A8 8 0 1 1 2 10A8 8 0 1 1 18 10',
  list: 'M3 5H6M10 5H21M3 12H6M10 12H21M3 19H6M10 19H21',
  stats: 'M4 20V10M12 20V4M20 20V14',
  bell: 'M4 17H20L18 14V9A6 6 0 0 0 6 9V14ZM10 21H14',
  user: 'M8 7A4 4 0 1 0 16 7A4 4 0 1 0 8 7 M4 21C4 12 20 12 20 21',
  next: 'M4 12H20M14 6L20 12L14 18',
  moon: 'M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15Z',
  sun: 'M12 2V4M2 12H4M12 20V22M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12',
  panel: 'M4 3H20Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 4 3M9 3V21M16 9L13 12L16 15',
  bag: 'M3 8H21V21H3ZM7 8V5A5 5 0 0 1 17 5V8',
  trend: 'M3 6L10 13L15 9L21 16M14 16H21V9',
  calendar: 'M3 5H21V21H3ZM7 2V7M17 2V7M3 10H21M9 15L11 17L15 13',
  percent: 'M19 5L5 19M9 7A2 2 0 1 1 5 7A2 2 0 1 1 9 7M19 17A2 2 0 1 1 15 17A2 2 0 1 1 19 17',
  close: 'M6 6L18 18M6 18L18 6',
  grid: 'M4 4H10V10H4ZM14 4H20V10H14ZM4 14H10V20H4ZM14 14H20V20H14Z',
  browser: 'M3 4H21V19H3ZM3 9H21M6 6.5H6.2M9 6.5H9.2',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12H21M12 3C6 9 6 15 12 21C18 15 18 9 12 3',
};

export type IconName = keyof typeof paths;

@Component({
  selector: 'pt-icon',
  template: `
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path [attr.d]="paths[name()]" />
    </svg>
  `,
  styles: [
    ':host { display:inline-flex; flex:none; width:var(--icon-size,19px); aspect-ratio:1 } svg { width:100% }',
  ],
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly paths = paths;
}

@Component({
  selector: 'pt-brand',
  template: `
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="36"
      height="36"
      aria-hidden="true"
      viewBox="0 0 128 128"
    >
      <path
        d="M14 39V91L64 119L114 91V39L99 30 M14 39L29 30"
        stroke="var(--brand)"
        stroke-width="12"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
      <path
        d="M46 35V26C46 2 82 2 82 26V35"
        stroke="var(--accent)"
        stroke-width="11"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
      <path
        d="M40 49V85"
        stroke="var(--brand)"
        stroke-width="7"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
      <rect x="33.0" y="57" width="14" height="20" rx="4" fill="var(--brand)" />
      <path
        d="M64 44V96"
        stroke="var(--accent)"
        stroke-width="7"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
      <rect x="56.5" y="52" width="15" height="36" rx="4" fill="var(--accent)" />
      <path
        d="M88 57V86"
        stroke="var(--brand)"
        stroke-width="7"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
      <rect x="81.0" y="65" width="14" height="13" rx="4" fill="var(--brand)" />
    </svg>
    <span>Price Tracker</span>
  `,
  styles: [
    `
      :host {
        display: flex;
        align-items: center;
        gap: 9px;
        font-size: 20px;
        font-weight: 690;
        letter-spacing: -0.05em;
        white-space: nowrap;
        color: var(--text-primary);
      }
      span {
        display: var(--brand-label, inline);
      }
    `,
  ],
})
export class Brand {}
