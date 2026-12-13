import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../shared/translate.pipe';
import { Icon } from '../shared/icon';

export const browsers = [
  {
    name: 'Chrome',
    href: 'https://chromewebstore.google.com/detail/tesco-price-tracker/ogplfheldabgaoplofjndmbgfgpgplba',
  },
  {
    name: 'Edge',
    href: 'https://microsoftedge.microsoft.com/addons/detail/tesco-price-tracker/hmackcokbogndgnjhicbkbmefmpmlbin',
  },
  { name: 'Firefox', href: 'https://addons.mozilla.org/firefox/addon/tesco-price-tracker/' },
];

@Component({
  selector: 'pt-extension',
  imports: [RouterLink, TranslatePipe, Icon],
  template: `
    <header class="page-head">
      <h1>{{ 'home.extension' | translate }}</h1>
      <p>{{ 'home.extText' | translate }}</p>
    </header>
    <section>
      <h2>{{ 'extension.install' | translate }}</h2>
      <div class="downloads">
        @for (browser of browsers; track browser.name) {
          <a [href]="browser.href" target="_blank" rel="noopener noreferrer">
            <pt-icon name="browser" /> {{ browser.name }} <span aria-hidden="true">↗</span>
          </a>
        }
      </div>
    </section>
    <section>
      <h2>{{ 'extension.use' | translate }}</h2>
      <ol>
        <li>{{ 'extension.step1' | translate }}</li>
        <li>{{ 'extension.step2' | translate }}</li>
        <li>{{ 'extension.step3' | translate }}</li>
      </ol>
      <a routerLink="/privacy">{{ 'footer.privacy' | translate }} →</a>
    </section>
  `,
  styles: [
    `
      section {
        margin: 28px 0;
      }
      h2 {
        font-size: clamp(19px, 2cqw, 24px);
        font-weight: 650;
        letter-spacing: -0.03em;
        margin-bottom: 14px;
      }
      .downloads {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
        gap: 14px;
      }
      .downloads a {
        display: flex;
        align-items: center;
        gap: 12px;
        background: var(--surface-card);
        border: 1px solid var(--border-color);
        border-radius: 10px;
        padding: 20px;
        font-size: 17px;
        &:hover {
          border-color: currentColor;
          background: var(--hover-bg);
        }
      }
      a {
        font-weight: 600;
        color: var(--brand);
      }
      span {
        margin-left: auto;
      }
      ol {
        list-style: decimal;
        padding-left: 22px;
        color: var(--text-secondary);
        line-height: 1.6;
        margin-bottom: 18px;
      }
      li {
        margin-bottom: 10px;
        padding-left: 5px;
      }
      li::marker {
        color: var(--accent);
        font-weight: 650;
      }
    `,
  ],
})
export class ExtensionPage {
  readonly browsers = browsers;
}
