import { productStructuredData } from './product-structured-data';

const base = { url: 'https://price-tracker.gavaller.com/p/g:1', name: ' Natúr joghurt 4 x 130 g ' };

describe('productStructuredData', () => {
  it('describes one store with a single offer in forints', () => {
    const data = productStructuredData({ ...base, gtin: '5997536112961', offers: [{ store: 'Tesco', price: 459 }] });
    expect(data?.['name']).toBe('Natúr joghurt 4 x 130 g');
    expect(data?.['gtin']).toBe('5997536112961');
    expect(data?.['offers']).toEqual(expect.objectContaining({ '@type': 'Offer', price: '459.00', priceCurrency: 'HUF' }));
  });

  it('summarises several stores as an aggregate offer', () => {
    const data = productStructuredData({
      ...base,
      offers: [{ store: 'Tesco', price: 459 }, { store: 'Auchan', price: 399 }, { store: 'Spar', price: null }],
    });
    expect(data?.['offers']).toEqual(expect.objectContaining({
      '@type': 'AggregateOffer', lowPrice: '399.00', highPrice: '459.00', offerCount: 2,
    }));
  });

  it('leaves out invalid barcodes and products without a price', () => {
    expect(productStructuredData({ ...base, gtin: '12', offers: [{ store: 'Tesco', price: 1 }] })?.['gtin']).toBeUndefined();
    expect(productStructuredData({ ...base, offers: [{ store: 'Tesco', price: null }] })).toBeNull();
  });
});
