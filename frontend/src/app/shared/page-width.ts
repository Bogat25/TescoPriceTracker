import { DestroyRef, ElementRef, Signal, afterNextRender, inject, signal } from '@angular/core';

/**
 * Whether the component's own content box is at least `min` CSS pixels wide.
 * A page component is the `page` container (styles.css), so this matches an
 * `@container page (min-width: <min>px)` rule in its stylesheet. Use it when
 * the template, not only the layout, changes with the width (how many rows to
 * show, a grid of cards in place of a table). False until the first render
 * and on the server. Call it from a field initializer.
 */
export function pageAtLeast(min: number): Signal<boolean> {
  const wide = signal(false);
  const host = inject(ElementRef).nativeElement as HTMLElement;
  const destroyRef = inject(DestroyRef);
  afterNextRender(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => wide.set(entry.contentRect.width >= min));
    observer.observe(host);
    destroyRef.onDestroy(() => observer.disconnect());
  });
  return wide.asReadonly();
}
