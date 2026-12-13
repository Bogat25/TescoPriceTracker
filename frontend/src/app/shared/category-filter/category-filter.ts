import { StoreImage } from '../store-image/store-image';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { CategoriesService } from '../../services/categories.service';
import { TranslatePipe } from '../translate.pipe';
import { Icon } from '../icon';

@Component({
  selector: 'app-category-filter',
  imports: [StoreImage, TranslatePipe, Icon],
  templateUrl: './category-filter.html',
  styleUrl: './category-filter.scss',
})
export class CategoryFilter {
  readonly categories = inject(CategoriesService);
  readonly selectId = input('category-filter');
  readonly changed = output<void>();
  readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly options = viewChildren<ElementRef<HTMLElement>>('option');
  readonly open = signal(false);
  readonly term = signal('');
  readonly active = signal(-1);
  readonly current = computed(() => this.categories.name(this.categories.selected()));
  readonly matches = computed(() => this.categories.matching(this.term()));
  readonly listId = computed(() => this.selectId() + '-options');

  start(): void {
    if (this.open()) return;
    this.open.set(true);
    this.term.set('');
    const index = this.matches().findIndex((c) => c.id === this.categories.selected());
    this.highlight(index + 1);
  }

  type(text: string): void {
    this.open.set(true);
    this.term.set(text);
    this.highlight(text.trim() ? (this.matches().length ? 1 : -1) : 0);
  }

  close(): void {
    this.open.set(false);
    this.term.set('');
    this.active.set(-1);
  }

  toggle(): void {
    if (this.open()) this.close();
    else {
      this.field()?.nativeElement.focus();
      this.start();
    }
  }

  private highlight(index: number): void {
    this.active.set(index);
    // The matching list is rendered on the next change detection pass.
    requestAnimationFrame(() => {
      if (!this.open() || this.active() !== index) return;
      this.options()
        .find((item) => item.nativeElement.id === this.listId() + '-' + index)
        ?.nativeElement.scrollIntoView?.({ block: 'nearest' });
    });
  }

  key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    // Typing after Escape should replace the restored selection.
    if (!this.open() && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      this.field()?.nativeElement.select();
    }
    if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.open()) return this.start();
      const last = this.matches().length;
      const first = this.term().trim() ? 1 : 0;
      if (first > last) return;
      const next = this.active() + (event.key === 'ArrowDown' ? 1 : -1);
      this.highlight(next < first ? last : next > last ? first : next);
    } else if (event.key === 'Enter' && this.open()) {
      event.preventDefault();
      const id = this.active() === 0 ? '' : this.matches()[this.active() - 1]?.id;
      if (id !== undefined) this.choose(id);
    }
  }

  choose(id: string): void {
    this.close();
    this.field()?.nativeElement.blur();
    if (id === this.categories.selected()) return;
    this.categories.select(id);
    this.changed.emit();
  }
}
