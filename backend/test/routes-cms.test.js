/**
 * CMS and content routes: promotional bar, hero, static content, FAQs, brand story,
 * why-choose-us, page content and the contact inbox.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startTestApp, stopTestApp, resetDb, api, createUser } = require('./helpers/setup');

const PromotionalBar = require('../src/models/PromotionalBar');
const HeroSection = require('../src/models/HeroSection');
const FAQ = require('../src/models/FAQ');
const WhyChooseUs = require('../src/models/WhyChooseUs');
const Contact = require('../src/models/Contact');
const PageContent = require('../src/models/PageContent');

let app;
let admin;
let staff;
let customer;

before(async () => {
  app = await startTestApp();
  await resetDb();
  admin = await createUser({ role: 'admin' });
  staff = await createUser({ role: 'staff' });
  customer = await createUser();
});
after(stopTestApp);
beforeEach(() => resetDb({ keep: ['users'] }));

const missingId = () => new mongoose.Types.ObjectId().toString();

describe('promotional bar', () => {
  it('creates, lists, reads, updates, publishes and deletes; the shop sees only the published bar', async () => {
    const created = await api(app, staff.token)
      .post('/api/cms/promotional-bar')
      .send({ messages: [{ text: 'Free shipping this week' }], isActive: false, isDraft: true });
    assert.equal(created.status, 201);
    const id = created.body.data._id;

    assert.equal((await api(app).get('/api/cms/promotional-bar/active')).body.data, null);

    const list = await api(app, staff.token).get('/api/cms/promotional-bar');
    assert.equal(list.body.data.total, 1);
    assert.equal((await api(app, staff.token).get(`/api/cms/promotional-bar/${id}`)).status, 200);

    const updated = await api(app, staff.token)
      .put(`/api/cms/promotional-bar/${id}`)
      .send({ messages: [{ text: 'Festive sale' }], version: 1 });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.version, 2);

    assert.equal((await api(app, staff.token).post(`/api/cms/promotional-bar/${id}/publish`)).status, 200);
    const active = await api(app).get('/api/cms/promotional-bar/active');
    assert.equal(active.body.data.messages[0].text, 'Festive sale');

    assert.equal((await api(app, staff.token).delete(`/api/cms/promotional-bar/${id}`)).status, 200);
    assert.equal(await PromotionalBar.countDocuments(), 0);
  });

  it('refuses a message without text and an unknown design type with 400', async () => {
    const res = await api(app, admin.token).post('/api/cms/promotional-bar').send({ messages: [{ link: '/x' }] });
    assert.equal(res.status, 400);
    const res2 = await api(app, admin.token)
      .post('/api/cms/promotional-bar')
      .send({ messages: [{ text: 'Hi' }], design: { type: 'blink' } });
    assert.equal(res2.status, 400);
  });

  it('answers 400 for a malformed id and 404 for a missing one', async () => {
    assert.equal((await api(app, admin.token).get('/api/cms/promotional-bar/nope')).status, 400);
    assert.equal((await api(app, admin.token).get(`/api/cms/promotional-bar/${missingId()}`)).status, 404);
    assert.equal((await api(app, admin.token).post(`/api/cms/promotional-bar/${missingId()}/publish`)).status, 404);
  });
});

describe('drafts stay private', () => {
  const seedDrafts = async () => {
    await PromotionalBar.create({ messages: [{ text: 'Secret upcoming sale' }], isActive: false, isDraft: true });
    await HeroSection.create({ title: 'Unreleased collection', isActive: false, isDraft: true });
    await FAQ.create({ question: 'Draft question?', answer: 'Draft answer', isActive: false, isDraft: true });
    const StaticContent = require('../src/models/StaticContent');
    await StaticContent.create({ sectionKey: 'about-hero', title: 'Draft about', isActive: false, isDraft: true });
  };

  it('a shopper asking for ?preview=true gets only published content', async () => {
    await seedDrafts();
    const bar = await api(app).get('/api/cms/promotional-bar/active?preview=true');
    const hero = await api(app).get('/api/cms/hero/active?preview=true');
    const faq = await api(app).get('/api/cms/faq/active?preview=true');
    const about = await api(app).get('/api/cms/static/about-hero?preview=true');
    assert.equal(bar.body.data, null);
    assert.deepEqual(hero.body.data, []);
    assert.deepEqual(faq.body.data, []);
    assert.equal(about.body.data, null);
  });

  it('a customer token does not unlock drafts either', async () => {
    await seedDrafts();
    const hero = await api(app, customer.token).get('/api/cms/hero/active?preview=true');
    assert.deepEqual(hero.body.data, []);
  });

  it('an admin-panel user previews drafts', async () => {
    await seedDrafts();
    const bar = await api(app, staff.token).get('/api/cms/promotional-bar/active?preview=true');
    const hero = await api(app, staff.token).get('/api/cms/hero/active?preview=true');
    const faq = await api(app, admin.token).get('/api/cms/faq/active?preview=true');
    const about = await api(app, admin.token).get('/api/cms/static/about-hero?preview=true');
    assert.equal(bar.body.data.messages[0].text, 'Secret upcoming sale');
    assert.equal(hero.body.data[0].title, 'Unreleased collection');
    assert.equal(faq.body.data[0].question, 'Draft question?');
    assert.equal(about.body.data.title, 'Draft about');
  });
});

describe('hero sections', () => {
  it('creates, lists, reads, updates, publishes and deletes', async () => {
    const created = await api(app, staff.token).post('/api/cms/hero').send({ title: 'New collection' });
    assert.equal(created.status, 201);
    const id = created.body.data._id;
    assert.equal((await api(app, staff.token).get('/api/cms/hero')).body.data.length, 1);
    assert.equal((await api(app, staff.token).get(`/api/cms/hero/${id}`)).body.data.title, 'New collection');
    const updated = await api(app, staff.token).put(`/api/cms/hero/${id}`).send({ title: 'Wedding edit' });
    assert.equal(updated.body.data.title, 'Wedding edit');
    assert.equal((await api(app, staff.token).post(`/api/cms/hero/${id}/publish`)).status, 200);
    assert.equal((await api(app).get('/api/cms/hero/active')).body.data[0].title, 'Wedding edit');
    assert.equal((await api(app, staff.token).delete(`/api/cms/hero/${id}`)).status, 200);
    assert.equal(await HeroSection.countDocuments(), 0);
  });

  it('refuses a hero without a title, or with a non-text title, with 400 instead of 500', async () => {
    assert.equal((await api(app, admin.token).post('/api/cms/hero').send({})).status, 400);
    const id = (await HeroSection.create({ title: 'Keep me' }))._id;
    const res = await api(app, admin.token).put(`/api/cms/hero/${id}`).send({ title: [] });
    assert.equal(res.status, 400);
    assert.equal((await HeroSection.findById(id)).title, 'Keep me');
  });

  it('answers 400 for a malformed id and 404 for a missing one', async () => {
    assert.equal((await api(app, admin.token).put('/api/cms/hero/nope').send({ title: 'x' })).status, 400);
    assert.equal((await api(app, admin.token).delete(`/api/cms/hero/${missingId()}`)).status, 404);
  });
});

describe('static content', () => {
  it('upserts, lists, publishes and serves a section by key', async () => {
    const saved = await api(app, staff.token).put('/api/cms/static/about-story').send({ title: 'Our story', isDraft: true, isActive: false });
    assert.equal(saved.status, 200);
    assert.equal((await api(app, staff.token).get('/api/cms/static')).body.data.length, 1);
    assert.equal((await api(app).get('/api/cms/static/about-story')).body.data, null);
    assert.equal((await api(app, staff.token).post('/api/cms/static/about-story/publish')).status, 200);
    assert.equal((await api(app).get('/api/cms/static/about-story')).body.data.title, 'Our story');
  });

  it('refuses an unknown section key with 400, and 404s publishing a section never saved', async () => {
    assert.equal((await api(app, admin.token).put('/api/cms/static/made-up').send({ title: 'x' })).status, 400);
    assert.equal((await api(app, admin.token).post('/api/cms/static/footer-about/publish')).status, 404);
  });
});

describe('FAQs', () => {
  it('creates, lists, reads, updates, reorders, publishes and deletes', async () => {
    const a = (await api(app, staff.token).post('/api/cms/faq').send({ question: 'Do you ship?', answer: 'Yes, across India.', category: 'shipping' })).body.data;
    const b = (await api(app, staff.token).post('/api/cms/faq').send({ question: 'Is COD available?', answer: 'Yes.', category: 'payment' })).body.data;
    assert.equal((await api(app, staff.token).get('/api/cms/faq')).body.data.total, 2);
    assert.equal((await api(app, staff.token).get(`/api/cms/faq/${a._id}`)).body.data.question, 'Do you ship?');
    assert.equal((await api(app, staff.token).put(`/api/cms/faq/${a._id}`).send({ answer: 'Yes, everywhere in India.' })).status, 200);

    const order = await api(app, staff.token).post('/api/cms/faq/order').send({ faqs: [{ id: a._id, order: 2 }, { id: b._id, order: 1 }] });
    assert.equal(order.status, 200);
    const active = await api(app).get('/api/cms/faq/active');
    assert.deepEqual(active.body.data.map((f) => f.question), ['Is COD available?', 'Do you ship?']);
    assert.equal((await api(app).get('/api/cms/faq/active?category=payment')).body.data.length, 1);

    assert.equal((await api(app, staff.token).post(`/api/cms/faq/${a._id}/publish`)).status, 200);
    assert.equal((await api(app, staff.token).delete(`/api/cms/faq/${a._id}`)).status, 200);
    assert.equal(await FAQ.countDocuments(), 1);
  });

  it('refuses an FAQ without question or answer, or with an unknown category, with 400', async () => {
    assert.equal((await api(app, admin.token).post('/api/cms/faq').send({ question: 'Q?' })).status, 400);
    assert.equal((await api(app, admin.token).post('/api/cms/faq').send({ question: 'Q?', answer: 'A', category: 'x' })).status, 400);
  });

  it('refuses a reorder body that is not a list of { id, order } with 400 and changes nothing', async () => {
    const faq = await FAQ.create({ question: 'Q?', answer: 'A', order: 3 });
    for (const body of [{}, { faqs: 'all' }, { faqs: [{ id: 'nope', order: 1 }] }, { faqs: [{ id: faq._id, order: -1 }] }]) {
      const res = await api(app, admin.token).post('/api/cms/faq/order').send(body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal((await FAQ.findById(faq._id)).order, 3);
  });
});

describe('brand story', () => {
  it('serves defaults, then what staff saved', async () => {
    const before = await api(app).get('/api/cms/brand-story');
    assert.equal(before.status, 200);
    assert.ok(before.body.data.heading);
    const saved = await api(app, staff.token).post('/api/cms/brand-story').send({ heading: 'Made by hand', paragraph1: 'One' });
    assert.equal(saved.status, 200);
    assert.equal((await api(app).get('/api/cms/brand-story')).body.data.heading, 'Made by hand');
  });
});

describe('why choose us', () => {
  it('creates, lists (public sees active only), updates and deletes a feature', async () => {
    const created = await api(app, staff.token).post('/api/why-choose-us').send({ title: 'Handmade', description: 'Every piece by hand', icon: 'hammer' });
    assert.equal(created.status, 201);
    const id = created.body.data._id;
    await WhyChooseUs.create({ title: 'Hidden', description: 'Inactive', isActive: false });
    assert.equal((await api(app).get('/api/why-choose-us')).body.data.length, 1);
    assert.equal((await api(app, staff.token).get('/api/why-choose-us/admin')).body.data.length, 2);
    const updated = await api(app, staff.token).put(`/api/why-choose-us/${id}`).send({ title: 'Handcrafted', description: 'By hand' });
    assert.equal(updated.body.data.title, 'Handcrafted');
    assert.equal((await api(app, staff.token).delete(`/api/why-choose-us/${id}`)).status, 200);
    assert.equal((await api(app, staff.token).delete(`/api/why-choose-us/${id}`)).status, 404);
  });

  it('refuses a missing title, an unknown icon and a malformed id with 400', async () => {
    assert.equal((await api(app, admin.token).post('/api/why-choose-us').send({ description: 'x' })).status, 400);
    assert.equal((await api(app, admin.token).post('/api/why-choose-us').send({ title: 'T', description: 'D', icon: 'rocket' })).status, 400);
    assert.equal((await api(app, admin.token).put('/api/why-choose-us/nope').send({ title: 'T' })).status, 400);
  });

  it('applies a known template, replacing the features', async () => {
    await WhyChooseUs.create({ title: 'Old', description: 'Old one' });
    const res = await api(app, admin.token).post('/api/why-choose-us/apply-template').send({ template: 'value' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 3);
    assert.equal(await WhyChooseUs.countDocuments({ title: 'Old' }), 0);
  });

  it('refuses an unknown template with 400 and keeps the existing features', async () => {
    await WhyChooseUs.create({ title: 'Keep me', description: 'Do not delete' });
    const res = await api(app, admin.token).post('/api/why-choose-us/apply-template').send({ template: 'nope' });
    assert.equal(res.status, 400);
    assert.equal(await WhyChooseUs.countDocuments({ title: 'Keep me' }), 1);
  });
});

describe('page content', () => {
  it('creates, updates, toggles and deletes a page; the public sees it only while active', async () => {
    const created = await api(app, staff.token).post('/api/page-content').send({ page: 'about', title: 'About us' });
    assert.equal(created.status, 201);
    assert.equal((await api(app).get('/api/page-content/about')).status, 200);

    const dup = await api(app, staff.token).post('/api/page-content').send({ page: 'about', title: 'Again' });
    assert.equal(dup.status, 400);

    const updated = await api(app, staff.token).put('/api/page-content/about').send({ title: 'Our story' });
    assert.equal(updated.body.data.title, 'Our story');
    assert.equal(updated.body.data.lastUpdatedBy.email, staff.user.email);

    const toggled = await api(app, staff.token).patch('/api/page-content/about/toggle');
    assert.equal(toggled.body.data.isActive, false);
    assert.equal((await api(app).get('/api/page-content/about')).status, 404);

    assert.equal((await api(app, staff.token).get('/api/page-content?isActive=false')).body.count, 1);
    assert.equal((await api(app, staff.token).delete('/api/page-content/about')).status, 200);
    assert.equal(await PageContent.countDocuments(), 0);
  });

  it('refuses an unknown page or a missing title with 400, and 404s a page never created', async () => {
    assert.equal((await api(app, admin.token).post('/api/page-content').send({ page: 'made-up', title: 'x' })).status, 400);
    assert.equal((await api(app, admin.token).post('/api/page-content').send({ page: 'hero' })).status, 400);
    assert.equal((await api(app, admin.token).put('/api/page-content/hero').send({ title: 'x' })).status, 404);
    assert.equal((await api(app, admin.token).patch('/api/page-content/hero/toggle')).status, 404);
    assert.equal((await api(app, admin.token).delete('/api/page-content/hero')).status, 404);
  });
});

describe('contact inbox', () => {
  const form = { name: 'Asha', email: 'asha@example.com', subject: 'Ring size', message: 'Do you resize rings?' };

  it('takes a message from anyone and lets staff list, read, resolve and delete it', async () => {
    const sent = await api(app).post('/api/contact').send(form);
    assert.equal(sent.status, 201);
    const id = sent.body.data.id;

    const list = await api(app, staff.token).get('/api/contact?search=ring');
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 1);
    assert.equal((await api(app, staff.token).get('/api/contact/stats')).status, 200);
    assert.equal((await api(app, staff.token).get(`/api/contact/${id}`)).body.data.email, 'asha@example.com');

    const resolved = await api(app, staff.token).patch(`/api/contact/${id}/status`).send({ status: 'resolved', notes: 'Replied' });
    assert.equal(resolved.status, 200);
    const read = await api(app, staff.token).get(`/api/contact/${id}`);
    assert.equal(read.body.data.respondedBy.fullName, staff.user.fullName);

    assert.equal((await api(app, staff.token).delete(`/api/contact/${id}`)).status, 200);
    assert.equal(await Contact.countDocuments(), 0);
  });

  it('refuses an incomplete message, a bad email and an unknown status with 400', async () => {
    assert.equal((await api(app).post('/api/contact').send({ ...form, message: 'short' })).status, 400);
    assert.equal((await api(app).post('/api/contact').send({ ...form, email: 'nope' })).status, 400);
    const id = (await Contact.create(form))._id;
    assert.equal((await api(app, admin.token).patch(`/api/contact/${id}/status`).send({ status: 'spam' })).status, 400);
  });

  it('answers 400 for a malformed id and 404 for a missing one', async () => {
    assert.equal((await api(app, admin.token).get('/api/contact/nope')).status, 400);
    assert.equal((await api(app, admin.token).delete('/api/contact/nope')).status, 400);
    assert.equal((await api(app, admin.token).get(`/api/contact/${missingId()}`)).status, 404);
  });
});
