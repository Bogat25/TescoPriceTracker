import { ThemeService } from '../services/theme.service';
import { TranslationService } from '../services/translation.service';
import { Component, inject, signal } from '@angular/core';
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
      <h2>{{ 'extension.guide' | translate }}</h2>
      <p class="sample">{{ 'extension.sample' | translate }}</p>
      <div class="guide">
        @for (step of steps; track step.id; let i = $index) {
          <article [class]="step.id">
            <h3>
              <b>{{ i + 1 }}</b
              >{{ 'extension.' + step.id | translate }}
            </h3>
            <p>{{ 'extension.' + step.body | translate }}</p>
            <button
              type="button"
              class="example"
              [attr.aria-label]="
                ('extension.zoom' | translate) + ' · ' + ('extension.' + step.id | translate)
              "
              (click)="selected.set(step.id); viewer.showModal()"
            >
              <img
                loading="lazy"
                [src]="source(step.id)"
                [alt]="'extension.' + step.id | translate"
              />
            </button>
          </article>
        }
      </div>
      <a routerLink="/privacy">{{ 'footer.privacy' | translate }} →</a>
      <dialog #viewer [attr.aria-label]="'extension.guide' | translate" (click)="viewer.close()">
        <button type="button" autofocus [attr.aria-label]="'nav.close' | translate">
          <pt-icon name="close" />
        </button>
        @if (selected(); as id) {
          <img [src]="source(id)" [alt]="'extension.' + id | translate" />
        }
      </dialog>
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
      .guide {
        display: grid;
        grid-template-columns: minmax(310px, 1fr) minmax(0, 1.8fr);
        gap: 20px;
        margin: 18px 0;
      }
      article {
        padding: clamp(14px, 1.5cqw, 26px);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        background: var(--surface-card);
      }
      h3 {
        display: flex;
        align-items: center;
        font-size: 18px;
        font-weight: 650;
        gap: 12px;
      }
      b {
        display: grid;
        place-items: center;
        min-width: 30px;
        height: 30px;
        color: var(--brand);
        background: var(--hover-bg);
        border-radius: 50%;
      }
      /* Only the page body: the header keeps its light text on the dark band. */
      section p {
        color: var(--text-secondary);
        font-size: 15px;
        margin: 10px 0 18px;
        line-height: 1.55;
      }
      @container page (min-width:941px) {
        .alert {
          grid-column: 1/-1;
          display: grid;
          grid-template-columns: 1fr 1.8fr;
          column-gap: 24px;
          align-content: center;
        }
        .alert h3 {
          align-self: end;
        }
        .alert button {
          grid-column: 2;
          grid-row: 1/3;
        }
      }
      .example {
        display: block;
        width: 100%;
        margin: auto;
        border-radius: 10px;
        overflow: hidden;
        cursor: zoom-in;
        border: 1px solid var(--border-color);
      }
      /* Wide screens: the screenshots stop growing well before full size. */
      .example {
        max-width: 1000px;
      }
      .popup .example {
        max-width: 348px;
      }
      img {
        width: 100%;
        display: block;
      }
      dialog {
        margin: auto;
        background: var(--surface-card);
        color: var(--text-primary);
        border-radius: 12px;
        max-width: 96vw;
        padding: 10px;
      }
      dialog img {
        max-height: 82dvh;
        width: auto;
        object-fit: contain;
      }
      dialog button {
        margin-left: auto;
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        cursor: pointer;
      }
      dialog::backdrop {
        background: #020a17cf;
      }
      @container page (max-width:940px) {
        .guide {
          display: flex;
          flex-direction: column;
        }
      }
    `,
  ],
})
export class ExtensionPage {
  readonly browsers = browsers;
  private readonly tl = inject(TranslationService);
  private readonly theme = inject(ThemeService);
  readonly selected = signal('');
  readonly steps = [
    { id: 'popup', body: 'step2' },
    { id: 'chart', body: 'step3' },
    { id: 'alert', body: 'alertHelp' },
  ];
  source(id: string) {
    return '/extension-guide/' + id + '-' + this.tl.lang() + '-' + this.theme.theme() + '.png';
  }
}
