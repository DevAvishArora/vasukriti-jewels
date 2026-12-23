// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { contactFrom, contactSettingsErrors, phoneHref, safeWebUrl } from '../src/lib/contact.ts';

describe('contactFrom shows only what admin Settings hold', () => {
  it('is empty, with no placeholder, when nothing is set', () => {
    for (const settings of [null, undefined, {}, { contactEmail: '  ', contactPhone: '', address: { country: 'India' } }]) {
      const contact = contactFrom(settings);
      assert.equal(contact.email, '');
      assert.equal(contact.phone, '');
      assert.equal(contact.phoneHref, '');
      assert.deepEqual(contact.addressLines, []);
      assert.deepEqual(contact.socialLinks, []);
      assert.equal(contact.hasAny, false);
    }
  });

  it('uses the configured details', () => {
    const contact = contactFrom({
      siteName: 'Vasukriti Jewels',
      contactEmail: ' hello@shop.example ',
      contactPhone: '+91 22 4000 1234',
      address: { street: '1 Test Road', city: 'Testville', state: 'Test State', zipCode: '110001', country: 'India' },
      socialMedia: { instagram: 'https://instagram.com/shop', facebook: '' },
    });
    assert.equal(contact.email, 'hello@shop.example');
    assert.equal(contact.phoneHref, 'tel:+912240001234');
    assert.deepEqual(contact.addressLines, ['1 Test Road', 'Testville, Test State 110001', 'India']);
    assert.deepEqual(contact.socialLinks, [{ network: 'instagram', label: 'Instagram', url: 'https://instagram.com/shop' }]);
    assert.equal(contact.hasAny, true);
  });

  it('never links a social profile that is not an http(s) address', () => {
    const contact = contactFrom({ socialMedia: { facebook: 'javascript:alert(1)', twitter: 'twitter.com/x' } });
    assert.deepEqual(contact.socialLinks, []);
    assert.equal(safeWebUrl('data:text/html,x'), '');
    assert.equal(phoneHref('call us'), '');
  });
});

describe('contactSettingsErrors matches PUT /settings', () => {
  it('accepts empty fields and valid values', () => {
    assert.deepEqual(contactSettingsErrors({ contactEmail: '', contactPhone: '', socialMedia: { youtube: '' } }), {});
    assert.deepEqual(
      contactSettingsErrors({
        siteName: 'Vasukriti Jewels',
        contactEmail: 'hello@shop.example',
        contactPhone: '022-4000 1234',
        socialMedia: { pinterest: 'https://pinterest.com/shop' },
      }),
      {}
    );
  });

  it('names each invalid field', () => {
    assert.deepEqual(
      Object.keys(
        contactSettingsErrors({
          siteName: ' ',
          contactEmail: 'nope',
          contactPhone: '+91 12',
          address: { city: 'x'.repeat(201) },
          socialMedia: { facebook: 'facebook.com/shop' },
        })
      ).sort(),
      ['address.city', 'contactEmail', 'contactPhone', 'siteName', 'socialMedia.facebook']
    );
  });
});
