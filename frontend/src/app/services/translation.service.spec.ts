import { localizedUrl, pageLang } from './translation.service';

const at = (pathname: string, search = '', hash = '') => ({ pathname, search, hash });

describe('localizedUrl', () => {
  it('adds and removes the /hu prefix and keeps the query', () => {
    expect(localizedUrl('hu', at('/products/123', '?x=1', '#chart'))).toBe('/hu/products/123?x=1#chart');
    expect(localizedUrl('en', at('/hu/products/123', '?x=1'))).toBe('/products/123?x=1');
  });

  it('maps the home pages to each other', () => {
    expect(localizedUrl('hu', at('/'))).toBe('/hu');
    expect(localizedUrl('en', at('/hu'))).toBe('/');
    expect(localizedUrl('en', at('/hu/'))).toBe('/');
  });

  it('leaves paths that only start with hu alone', () => {
    expect(localizedUrl('hu', at('/hungary'))).toBe('/hu/hungary');
    expect(localizedUrl('en', at('/hungary'))).toBe('/hungary');
  });
});

describe('pageLang', () => {
  function documentWithBase(href: string): Document {
    const doc = document.implementation.createHTMLDocument('');
    const base = doc.createElement('base');
    base.setAttribute('href', href);
    doc.head.appendChild(base);
    return doc;
  }

  it('reads the language from the base href', () => {
    expect(pageLang(documentWithBase('/hu/'))).toBe('hu');
    expect(pageLang(documentWithBase('/'))).toBe('en');
  });
});
