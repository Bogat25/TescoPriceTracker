import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StoreImage, localImageUrl, fullImageUrl } from './store-image';

const TESCO = 'https://digitalcontent.api.tesco.com/v2/media/ghs/a/b_1.jpeg?h=225&w=225';
const AUCHAN = 'https://ahuazurewebblob0-d2geauehc9ekc7ey.z01.azurefd.net/auchan/cache/product_medium/product/1/x.png';

describe('localImageUrl', () => {
  it('maps the store image hosts to the local proxy', () => {
    expect(localImageUrl(TESCO)).toBe('/img/tesco/v2/media/ghs/a/b_1.jpeg?h=225&w=225');
    expect(localImageUrl(AUCHAN)).toBe('/img/auchan/auchan/cache/product_medium/product/1/x.png');
  });

  it('leaves other addresses alone', () => {
    expect(localImageUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(localImageUrl('http://digitalcontent.api.tesco.com/a.png')).toBe('http://digitalcontent.api.tesco.com/a.png');
    expect(localImageUrl('not a url')).toBe('not a url');
    expect(localImageUrl(null)).toBe('');
  });
});

@Component({
  imports: [StoreImage],
  template: `<img [storeImage]="url()" alt="">`,
})
class Host {
  readonly url = signal<string | null>(TESCO);
}

describe('StoreImage', () => {
  it('hides an image the store does not have, and starts over for a new image', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const img: HTMLImageElement = fixture.nativeElement.querySelector('img');
    expect(img.getAttribute('src')).toBe(localImageUrl(TESCO));
    expect(img.style.visibility).toBe('');

    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(img.getAttribute('src')).toBe(localImageUrl(TESCO));
    expect(img.style.visibility).toBe('hidden');

    fixture.componentInstance.url.set(AUCHAN);
    fixture.detectChanges();
    expect(img.getAttribute('src')).toBe(localImageUrl(AUCHAN));
    expect(img.style.visibility).toBe('');
  });
});

describe('full image requests',()=>{
  it('uses the cache for larger photos and keeps thumbnails unchanged',()=>{
    expect(fullImageUrl(TESCO)).toContain('?h=1000&w=1000');
    expect(fullImageUrl(AUCHAN)).toBe('/img/auchan/auchan/cache/product_large/product/1/x.png');
    expect(localImageUrl(TESCO)).toContain('?h=225&w=225');
    expect(fullImageUrl('https://example.com/p.png')).toBe('https://example.com/p.png');
  });
});
