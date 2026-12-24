/**
 * Seeds the in-memory database through the backend's own models, so every hook (slugs, password
 * hashing, defaults) runs exactly as it does in the shop.
 *
 * The data is fake but shaped like the real catalogue: five categories, fifteen active products
 * (stock-1 and sold-out pieces included, bangles sold as named colourways) and one retired product.
 * Tests that change data create their own records; the seeded ones below stay as they are, so
 * any spec may count on them. Product images are the frontend's own public files, so nothing is
 * fetched from the internet.
 */
const path = require('node:path');

const BACKEND = path.resolve(__dirname, '../../backend');
const model = (name) => require(path.join(BACKEND, 'src/models', name));

const DAY = 24 * 60 * 60 * 1000;

const img = (file, alt) => ({ url: `/images/${file}`, publicId: `e2e/${file}`, alt, isPrimary: false });

/**
 * A photo stored as the shop stores uploads: a Cloudinary URL. The home page's occasion tiles and
 * product cards then take the Cloudinary loader path that real data takes (a server/client crash
 * there once reached Vercel because every seeded photo was a local file). The tests answer these
 * URLs with the frontend's own image of the same file name (fixtures.ts), so nothing is fetched
 * from the internet; the build never fetches them (the loader sends the browser to Cloudinary).
 */
const CLOUDINARY_E2E = 'https://res.cloudinary.com/vasukriti-e2e/image/upload';
const cloudImg = (folder, file, alt) => ({
  url: `${CLOUDINARY_E2E}/v1/products/${folder}/${file}`,
  publicId: `products/${folder}/${file.replace(/\.\w+$/, '')}`,
  alt,
  isPrimary: true,
});

/** Settings that differ from the model defaults, so a test can tell they were read. */
const SETTINGS = {
  siteName: 'Vasukriti Jewels',
  contactEmail: 'care@shop.e2e.test',
  contactPhone: '+91 98765 43210',
  address: { street: '12 Artisan Lane', city: 'Jaipur', state: 'Rajasthan', zipCode: '302001', country: 'India' },
  tax: { enabled: true, gstRate: 3, includedInPrice: true },
  shipping: { enabled: true, freeShippingThreshold: 2500, defaultShippingCharge: 79 },
  paymentGateways: { cod: { enabled: true, minOrderAmount: 0, maxOrderAmount: 50000 }, razorpay: { enabled: true } },
  order: { minOrderAmount: 0, allowCancellation: true, cancellationPeriodHours: 24 },
  // Facebook, Twitter, YouTube and Pinterest are left empty: the shop must hide them
  socialMedia: { instagram: 'https://instagram.com/vasukriti.e2e' },
  brandStory: {
    heading: 'Made by hand in Jaipur',
    paragraph1: 'Every bangle is painted by hand, segment by segment.',
    paragraph2: 'We choose each colourway for how it looks in daylight.',
    features: [
      { icon: 'Gem', title: 'Handcrafted', description: 'Made by artisans' },
      { icon: 'Sparkles', title: 'Curated colourways', description: 'Chosen for colour' },
    ],
    ctaText: 'Read our story',
    ctaLink: '/about',
  },
};

const CATEGORIES = [
  ['Bangle Bracelets', 'bangle-bracelets', 'Enamel and metal bangles'],
  ['Bracelets', 'bracelets', 'Chains, charms and beads'],
  ['Earrings', 'earrings', 'Studs, hoops and drops'],
  ['Necklace', 'necklace', 'Chokers and layered chains'],
  ['Rings', 'rings', 'Everyday and statement rings'],
];

// [name, category slug, price, stock, flags, sku]
const PRODUCTS = [
  ['Enamel Segmented Bangle Pastel Garden', 'bangle-bracelets', 1200, 3, { isFeatured: true, isNewArrival: true }, 'BG-PG'],
  ['Enamel Segmented Bangle Ocean Sage', 'bangle-bracelets', 1200, 1, { isTrending: true, isNewArrival: true }, 'BG-OS'],
  ['Enamel Segmented Bangle Black Pearl', 'bangle-bracelets', 1350, 0, { isNewArrival: true }, 'BG-BP'],
  ['Charm Link Bracelet', 'bracelets', 750, 5, { isTrending: true }, 'BR-CL'],
  ['Coral Beaded Bracelet', 'bracelets', 400, 10, {}, 'BR-CB'],
  ['Daisy Flower Earring', 'earrings', 550, 4, { isFeatured: true }, 'ER-DF'],
  ['Silver Hoop Earring', 'earrings', 200, 1, {}, 'ER-SH'],
  ['Cluster Disc Stud Earring', 'earrings', 850, 6, { isTrending: true }, 'ER-CD'],
  ['Geometric Vintage Statement Studs', 'earrings', 1000, 0, {}, 'ER-GV'],
  ['Ivory Pearl Drop Earring', 'earrings', 650, 8, {}, 'ER-PD'],
  ['Kundan Choker Necklace', 'necklace', 1500, 2, { isFeatured: true }, 'NK-KC'],
  ['Layered Chain Necklace', 'necklace', 900, 7, {}, 'NK-LC'],
  ['Adjustable Floral Ring', 'rings', 300, 12, {}, 'RG-AF'],
  ['Stackable Ring Set', 'rings', 450, 1, {}, 'RG-SR'],
  ['Statement Cocktail Ring', 'rings', 700, 3, {}, 'RG-SC'],
];

const PHOTOS = ['hero-1.jpg', 'hero-2.jpg', 'hero-3.jpg'];

const seed = async ({ adminPassword, staffPassword, customerPassword }) => {
  const Category = model('Category');
  const Product = model('Product');
  const Settings = model('Settings');
  const Coupon = model('Coupon');
  const User = model('User');
  const HeroSection = model('HeroSection');
  const FAQ = model('FAQ');
  const PromotionalBar = model('PromotionalBar');
  const WhyChooseUs = model('WhyChooseUs');
  const PageContent = model('PageContent');
  const Review = model('Review');

  await Settings.create(SETTINGS);

  const categories = {};
  for (const [i, [name, slug, description]] of CATEGORIES.entries()) {
    categories[slug] = await Category.create({
      name,
      slug,
      description,
      displayOrder: i,
      isActive: true,
      image: { url: `/images/${PHOTOS[i % 3]}`, publicId: `e2e/category-${slug}` },
    });
  }

  const products = {};
  for (const [i, [name, cat, price, stock, flags, sku]] of PRODUCTS.entries()) {
    const product = await Product.create({
      name,
      description: `${name}: a handcrafted piece made for everyday wear.`,
      shortDescription: `Handcrafted ${cat}`,
      category: categories[cat]._id,
      price,
      sku,
      stock,
      materials: 'Brass, enamel',
      images: [
        // Trending pieces (the first photos the home page uses) have Cloudinary photos
        flags.isTrending ? cloudImg(sku.toLowerCase(), PHOTOS[i % 3], name) : { ...img(PHOTOS[i % 3], name), isPrimary: true },
        img(PHOTOS[(i + 1) % 3], `${name}, side view`),
        img(PHOTOS[(i + 2) % 3], `${name}, worn`),
      ],
      isActive: true,
      ...flags,
    });
    products[sku] = product;
  }
  // A retired product: never shown in the shop
  await Product.create({
    name: 'Retired Filigree Ring',
    description: 'No longer sold',
    category: categories.rings._id,
    price: 999,
    sku: 'RG-RETIRED',
    stock: 4,
    images: [img('hero-1.jpg', 'Retired ring')],
    isActive: false,
  });

  await Coupon.create([
    {
      code: 'WELCOME10',
      description: '10% off your order',
      discountType: 'percentage',
      discountValue: 10,
      minimumOrderValue: 500,
      validUntil: new Date(Date.now() + 30 * DAY),
      isActive: true,
    },
    {
      code: 'BIG300',
      description: '₹300 off orders of ₹3,000 or more',
      discountType: 'fixed',
      discountValue: 300,
      minimumOrderValue: 3000,
      validUntil: new Date(Date.now() + 30 * DAY),
      isActive: true,
    },
    {
      code: 'EXPIRED20',
      description: 'An expired offer',
      discountType: 'percentage',
      discountValue: 20,
      validFrom: new Date(Date.now() - 60 * DAY),
      validUntil: new Date(Date.now() - DAY),
      isActive: true,
    },
    {
      code: 'USEDUP50',
      description: 'A coupon whose uses have run out',
      discountType: 'fixed',
      discountValue: 50,
      usageLimit: 1,
      usedCount: 1,
      validUntil: new Date(Date.now() + 30 * DAY),
      isActive: true,
    },
  ]);

  await HeroSection.create({
    title: 'Colour, made by hand',
    subtitle: 'New colourways',
    description: 'Enamel bangles painted segment by segment.',
    images: [{ url: '/images/hero-1.jpg', publicId: 'e2e/hero-1', alt: 'Enamel bangles' }],
    cta: { text: 'Shop now', link: '/shop', style: 'primary' },
    isActive: true,
    isDraft: false,
    order: 1,
  });

  await PromotionalBar.create({
    messages: [{ text: 'Free shipping on orders over ₹2,500', link: '/shop' }],
    design: { type: 'static' },
    isActive: true,
    isDraft: false,
  });

  await FAQ.create([
    { question: 'How long does delivery take?', answer: 'Most orders arrive in 3 to 7 days.', category: 'shipping', order: 1, isActive: true, isDraft: false },
    { question: 'Do you offer cash on delivery?', answer: 'Yes, cash on delivery is available.', category: 'payment', order: 2, isActive: true, isDraft: false },
    { question: 'A draft question', answer: 'Never shown', category: 'general', order: 3, isActive: true, isDraft: true },
  ]);

  await WhyChooseUs.create([
    { title: 'Handcrafted', description: 'Made by artisans, one piece at a time.', icon: 'hammer', order: 1, isActive: true },
    { title: 'Secure Payment', description: 'Pay online or cash on delivery.', icon: 'shield', order: 2, isActive: true },
    { title: 'Lifetime Warranty', description: 'On the plating of every piece.', icon: 'award', order: 3, isActive: true },
  ]);

  await PageContent.create({
    page: 'about',
    title: 'About Vasukriti',
    subtitle: 'Handcrafted, curated, everyday',
    sections: [{ type: 'paragraph', content: 'We work with artisans to make jewellery for every day.', order: 1 }],
    isActive: true,
  });

  const admin = await User.create({ fullName: 'E2E Admin', email: 'admin@shop.e2e.test', password: adminPassword, role: 'admin', isVerified: true });
  await User.create({ fullName: 'E2E Staff', email: 'staff@shop.e2e.test', password: staffPassword, role: 'staff', isVerified: true });
  const reviewer = await User.create({ fullName: 'Asha Reviewer', email: 'asha@shop.e2e.test', password: customerPassword, role: 'customer', isVerified: true });

  // One approved and one pending review on the Daisy earring
  await Review.create([
    { product: products['ER-DF']._id, user: reviewer._id, rating: 5, title: 'Lovely colours', comment: 'The enamel is bright and it feels light to wear.', status: 'approved' },
    { product: products['ER-DF']._id, user: admin._id, rating: 2, title: 'Pending review text', comment: 'This review is waiting for moderation.', status: 'pending' },
  ]);

  // Products that tests create for themselves go here, so the counts above never move
  const scratch = await Category.create({ name: 'Gift Sets', slug: 'gift-sets', description: 'Made by the tests', displayOrder: 9, isActive: true });

  return {
    scratchCategory: String(scratch._id),
    categories: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, String(v._id)])),
    products: Object.fromEntries(Object.entries(products).map(([k, v]) => [k, { id: String(v._id), slug: v.slug, name: v.name, price: v.price, stock: v.stock }])),
  };
};

module.exports = { seed, SETTINGS, CATEGORIES, PRODUCTS, CLOUDINARY_E2E };
