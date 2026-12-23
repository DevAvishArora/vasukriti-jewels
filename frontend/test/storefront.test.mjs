// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
//
// The server-rendered pages and the components' browser fallbacks read the API through these
// functions. The e2e suite cannot empty the CMS for the server (its fetches never pass through
// the browser), so the "nothing to show" cases are pinned here.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  brandStoryFrom,
  categoriesFrom,
  heroesFrom,
  productFrom,
  productPageFrom,
  promoBarFrom,
  whyChooseUsFrom,
} from '../src/lib/storefront-payloads.ts';
import { PRICE_CEILING, productQuery, stateFromUrl } from '../src/lib/shop-query.ts';

const MALFORMED = [undefined, null, '', 'oops', 42, {}, { success: false }, { data: null }];

describe('every section has a "nothing to show" value for an empty or malformed body', () => {
  it('heroes: none, so the hero is not shown', () => {
    for (const body of MALFORMED) assert.deepEqual(heroesFrom(body), []);
    assert.deepEqual(heroesFrom({ success: true, data: [] }), []);
  });

  it('promotional bar: null, so no bar', () => {
    for (const body of MALFORMED) assert.equal(promoBarFrom(body), null);
    assert.equal(promoBarFrom({ success: true, data: null }), null);
  });

  it('categories: none, so no Shop by Category section', () => {
    for (const body of MALFORMED) assert.deepEqual(categoriesFrom(body), []);
    assert.deepEqual(categoriesFrom({ success: true, data: { categories: [] } }), []);
  });

  it('Why Choose Us: null, so the built-in feature is shown', () => {
    for (const body of MALFORMED) assert.equal(whyChooseUsFrom(body), null);
    assert.equal(whyChooseUsFrom({ success: true, data: [] }), null);
  });

  it('brand story: null, so the built-in story is shown', () => {
    for (const body of MALFORMED) assert.equal(brandStoryFrom(body), null);
  });

  it('a product page: no products, one page, a count of 0', () => {
    for (const body of MALFORMED) assert.deepEqual(productPageFrom(body), { products: [], totalPages: 1, totalProducts: 0 });
  });

  it('a product: null', () => {
    for (const body of [undefined, null, '', 'oops', 42, { data: null }]) assert.equal(productFrom(body), null);
  });
});

describe('the API data is read as the components always read it', () => {
  it('orders hero slides by their admin order, without changing the response', () => {
    const data = [{ order: 2, title: 'b' }, { order: 1, title: 'a' }];
    assert.deepEqual(heroesFrom({ success: true, data }).map((h) => h.title), ['a', 'b']);
    assert.deepEqual(data.map((h) => h.title), ['b', 'a']);
  });

  it('reads categories nested or flat', () => {
    const cats = [{ slug: 'rings' }];
    assert.deepEqual(categoriesFrom({ success: true, data: { categories: cats } }), cats);
    assert.deepEqual(categoriesFrom({ success: true, data: cats }), cats);
  });

  it('reads the shop totals from the pagination', () => {
    const products = [{ _id: '1' }, { _id: '2' }];
    assert.deepEqual(productPageFrom({ success: true, data: { products, pagination: { totalPages: 3, totalProducts: 30 } } }), {
      products,
      totalPages: 3,
      totalProducts: 30,
    });
    assert.equal(productPageFrom({ success: true, data: { products, pagination: { total: 7 } } }).totalProducts, 7);
    assert.equal(productPageFrom({ success: true, data: products }).totalProducts, 2);
  });

  it('reads a product with or without the `product` key', () => {
    assert.deepEqual(productFrom({ success: true, data: { product: { _id: 'p' } } }), { _id: 'p' });
    assert.deepEqual(productFrom({ success: true, data: { _id: 'p' } }), { _id: 'p' });
  });

  it('keeps an active promotional bar and CMS features', () => {
    const bar = { messages: [{ text: 'Free shipping' }] };
    assert.equal(promoBarFrom({ success: true, data: bar }), bar);
    const features = [{ title: 'Handcrafted' }];
    assert.equal(whyChooseUsFrom({ success: true, data: features }), features);
  });
});

describe('the shop asks the server and the browser for the same page', () => {
  const all = { categories: [], minPrice: 0, maxPrice: PRICE_CEILING };

  it('reads the URL as before', () => {
    assert.deepEqual(stateFromUrl(new URLSearchParams('category=rings&minPrice=200&maxPrice=900&sort=price')), {
      categorySlug: 'rings',
      minPrice: 200,
      maxPrice: 900,
      sort: 'price',
    });
    assert.equal(stateFromUrl(new URLSearchParams('sortBy=createdAt&order=desc')).sort, '-createdAt');
    assert.equal(stateFromUrl(new URLSearchParams('sort=__proto__')).sort, '-createdAt');
    assert.equal(stateFromUrl(new URLSearchParams('maxPrice=-5')).maxPrice, PRICE_CEILING);
  });

  it('sends the first page, newest first, 12 at a time', () => {
    assert.equal(productQuery(all, null, '-createdAt', 1), 'page=1&limit=12&sort=-createdAt');
  });

  it('sends ticked categories by id, and an unresolved URL category by slug', () => {
    assert.equal(productQuery({ ...all, categories: ['a', 'b'] }, 'rings', 'price', 2), 'page=2&limit=12&sort=price&category=a%2Cb');
    assert.equal(productQuery(all, 'rings', 'price', 1), 'page=1&limit=12&sort=price&category=rings');
  });

  it('sends only the price bounds that narrow the list', () => {
    assert.equal(productQuery({ ...all, minPrice: 100, maxPrice: 900 }, null, 'price', 1), 'page=1&limit=12&sort=price&minPrice=100&maxPrice=900');
  });

  it('sends nothing when the maximum price is 0 (nothing can match)', () => {
    assert.equal(productQuery({ ...all, maxPrice: 0 }, null, '-createdAt', 1), null);
  });
});

describe('Cloudinary images are resized by Cloudinary', async () => {
  const { cloudinaryUrl, loaderFor } = await import('../src/lib/image-loader.ts');
  const upload = 'https://res.cloudinary.com/shop/image/upload/v1712/products/ring.png';

  it('asks Cloudinary for the width, in the best format and quality, never enlarged', () => {
    assert.equal(cloudinaryUrl(upload, 640), 'https://res.cloudinary.com/shop/image/upload/f_auto,q_auto,c_limit,w_640/v1712/products/ring.png');
  });

  it('chains before a transformation the URL already has', () => {
    assert.equal(
      cloudinaryUrl('https://res.cloudinary.com/shop/image/upload/c_fill,h_400/v1/a.jpg', 828),
      'https://res.cloudinary.com/shop/image/upload/f_auto,q_auto,c_limit,w_828/c_fill,h_400/v1/a.jpg'
    );
  });

  it('leaves other images to the default optimiser', () => {
    for (const src of ['/images/hero-1.jpg', 'https://images.unsplash.com/photo-1', 'http://res.cloudinary.com/shop/image/upload/a.jpg', '', null, undefined]) {
      assert.equal(loaderFor(src), undefined);
      if (src) assert.equal(cloudinaryUrl(src, 640), null);
    }
    assert.equal(typeof loaderFor(upload), 'function');
  });
});
