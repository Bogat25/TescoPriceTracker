/** One store's price for a product, as shown on the page. */
export interface StructuredOffer {
  store: string;
  price: number | null | undefined;
  url?: string | null;
  available?: boolean;
}

export interface StructuredProduct {
  /** Absolute URL of the page the data describes. */
  url: string;
  name: string;
  image?: string | null;
  brand?: string | null;
  gtin?: string | null;
  sku?: string | null;
  category?: string | null;
  offers: StructuredOffer[];
}

const GTIN = /^(?:\d{8}|\d{12,14})$/;

/**
 * schema.org Product data for a product page, so search results can show the
 * price. Returns null without a price: Google rejects a Product that has no
 * offer, review or rating, and reviews from a store are not ours to claim.
 */
export function productStructuredData(product: StructuredProduct): Record<string, unknown> | null {
  const name = product.name?.trim();
  const priced = product.offers.filter((offer) => typeof offer.price === 'number' && offer.price > 0);
  if (!priced.length || !name) return null;

  const offers = priced.map((offer) => ({
    '@type': 'Offer',
    price: offer.price!.toFixed(2),
    priceCurrency: 'HUF',
    url: offer.url || product.url,
    seller: { '@type': 'Organization', name: offer.store },
    ...(offer.available === undefined
      ? {}
      : { availability: `https://schema.org/${offer.available ? 'InStock' : 'OutOfStock'}` }),
  }));
  const prices = priced.map((offer) => offer.price!);

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${product.url}#product`,
    url: product.url,
    name,
    ...(product.image ? { image: product.image } : {}),
    ...(product.brand ? { brand: { '@type': 'Brand', name: product.brand } } : {}),
    ...(product.gtin && GTIN.test(product.gtin) ? { gtin: product.gtin } : {}),
    ...(product.sku ? { sku: product.sku } : {}),
    ...(product.category ? { category: product.category } : {}),
    offers:
      offers.length === 1
        ? offers[0]
        : {
            '@type': 'AggregateOffer',
            priceCurrency: 'HUF',
            lowPrice: Math.min(...prices).toFixed(2),
            highPrice: Math.max(...prices).toFixed(2),
            offerCount: offers.length,
            offers,
          },
  };
}
