import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { CategoryFilter } from './category-filter';
import { CategoriesService } from '../../services/categories.service';

const CATEGORIES = [
  {
    id: 'alapveto-elelmiszerek/tejtermekek',
    names: ['Alapvető élelmiszerek', 'Tejtermékek'],
    name: 'Tejtermékek',
    counts: { tesco: 120, auchan: 60 },
    products: 180,
  },
  {
    id: 'italok/uditok',
    names: ['Italok', 'Üdítők'],
    name: 'Üdítők',
    counts: { tesco: 80, auchan: 0 },
    products: 80,
  },
];

function setup(categories = CATEGORIES) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const service = TestBed.inject(CategoriesService);
  service.load('').subscribe();
  TestBed.inject(HttpTestingController).expectOne('/api/prices/categories').flush({ categories });
  const fixture = TestBed.createComponent(CategoryFilter);
  fixture.detectChanges();
  return {
    fixture,
    component: fixture.componentInstance,
    service,
    element: fixture.nativeElement as HTMLElement,
  };
}

describe('CategoryFilter', () => {
  it('offers every category plus an "all" option, with product counts', () => {
    const { element, fixture } = setup();
    element.querySelector('input')!.focus();
    fixture.detectChanges();
    const options = Array.from(element.querySelectorAll('[role=option]'));
    expect(
      options.map((o) => o.querySelector('span')?.textContent ?? o.textContent?.trim()),
    ).toEqual(['All categories', 'Tejtermékek', 'Üdítők']);
    expect(options[2].querySelector('small')?.textContent).toBe('80');
  });

  it('hides itself when the mapping has nothing to offer', () => {
    expect(setup([]).element.querySelector('input')).toBeNull();
  });

  it('matches an unaccented partial path, then applies the highlighted option on Enter', () => {
    const { component, fixture, element, service } = setup();
    const changed = vi.fn();
    component.changed.subscribe(changed);
    const field = element.querySelector('input')!;
    field.focus();
    field.value = 'ITAL udi';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.querySelectorAll('[role=option]')).toHaveLength(1);
    expect(element.querySelector('[role=option]')?.textContent).toContain('Üdítők');
    expect(changed).not.toHaveBeenCalled();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(field.value).toBe('Üdítők');
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(service.categoryParam()).toBe(CATEGORIES[1].id);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('restores a committed category on Escape or blur, including after an empty search', () => {
    const { component, fixture, element } = setup();
    component.choose(CATEGORIES[0].id);
    const field = element.querySelector('input')!;
    field.focus();
    component.type('zzz');
    fixture.detectChanges();
    expect(element.querySelector('[role=status]')).not.toBeNull();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(field.value).toBe(CATEGORIES[0].name);
    component.type('udi');
    field.blur();
    fixture.detectChanges();
    expect(field.value).toBe(CATEGORIES[0].name);
  });

  it('can select with a click and move through options with the keyboard', () => {
    const { fixture, element, service } = setup();
    const field = element.querySelector('input')!;
    field.focus();
    fixture.detectChanges();
    element.querySelectorAll<HTMLElement>('[role=option]')[1].click();
    expect(service.categoryParam()).toBe(CATEGORIES[0].id);
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(service.categoryParam()).toBe(CATEGORIES[1].id);
  });

  it('offers a way back to everything', () => {
    const { component, service, element, fixture } = setup();
    component.choose(CATEGORIES[0].id);
    fixture.detectChanges();

    const clear = element.querySelector<HTMLButtonElement>('.cf-clear')!;
    expect(clear).not.toBeNull();
    clear.click();
    fixture.detectChanges();

    expect(service.categoryParam()).toBe('');
    expect(element.querySelector('.cf-clear')).toBeNull();
  });

  it('says nothing when the same category is chosen again', () => {
    const { component } = setup();
    const changed = vi.fn();
    component.changed.subscribe(changed);

    component.choose(CATEGORIES[0].id);
    component.choose(CATEGORIES[0].id);

    expect(changed).toHaveBeenCalledTimes(1);
  });
});
