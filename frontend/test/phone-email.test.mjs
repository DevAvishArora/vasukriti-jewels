// Run with: npm test (node --test; Node 22.18+ strips the TypeScript types of the imported file)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPhone,
  phoneCountries,
  phoneFieldValue,
  phoneValueProblem,
  phoneValueToE164,
  searchCountries,
  splitPhone,
  toE164,
} from '../src/lib/phone.ts';
import { emailProblem, isValidEmail } from '../src/lib/email.ts';
import { deliveryDays, deliveryRange } from '../src/lib/delivery.ts';

describe('phone numbers (the same rules as the backend)', () => {
  it('reads a 10-digit Indian number in every common form as one E.164 number', () => {
    for (const typed of ['9876543210', '098765 43210', '+91 98765 43210', '919876543210', '98765-43210']) {
      assert.equal(toE164('IN', typed), '+919876543210', typed);
    }
  });

  it('accepts a mobile number of the chosen country, and a pasted number with its own code', () => {
    assert.equal(toE164('GB', '07400 123456'), '+447400123456');
    assert.equal(toE164('IN', '+44 7400 123456'), '+447400123456');
    assert.equal(toE164('US', '415 555 2671'), '+14155552671');
  });

  it('refuses landlines, short numbers and letters', () => {
    for (const bad of ['011 2345 6789', '12345', '5876543210', '98765abcde', '']) assert.equal(toE164('IN', bad), null, bad);
  });

  it('builds the form value and derives the E.164 number and the problem from it', () => {
    assert.equal(phoneFieldValue('IN', ''), '');
    assert.equal(phoneFieldValue('IN', '98765 43210'), '+91 98765 43210');
    assert.equal(phoneFieldValue('GB', '07400 123456'), '+44 07400 123456');
    assert.equal(phoneValueToE164('+44 07400 123456'), '+447400123456');
    assert.equal(phoneValueToE164('+91 98765 43210'), '+919876543210');
    assert.equal(phoneValueProblem('', false), null);
    assert.equal(phoneValueProblem('', true), 'Please enter your mobile number');
    assert.equal(phoneValueProblem('+91 123', true), 'Please enter a valid 10-digit mobile number');
    assert.equal(phoneValueProblem('+44 123', true), 'Please enter a valid mobile number for the chosen country');
    assert.equal(phoneValueProblem('+91 98765 43210', true), null);
  });

  it('splits stored numbers for the field, old 10-digit ones as Indian', () => {
    assert.deepEqual(splitPhone('9876543210'), { country: 'IN', national: '98765 43210' });
    assert.deepEqual(splitPhone('+447400123456'), { country: 'GB', national: '7400 123456' });
    assert.deepEqual(splitPhone(''), { country: 'IN', national: '' });
    assert.deepEqual(splitPhone('not a number'), { country: 'IN', national: 'not a number' });
  });

  it('formats numbers for reading and keeps anything unreadable as stored', () => {
    assert.equal(formatPhone('+919876543210'), '+91 98765 43210');
    assert.equal(formatPhone('9876543210'), '+91 98765 43210');
    assert.equal(formatPhone('12-34'), '12-34');
    assert.equal(formatPhone(undefined), '');
  });

  it('lists India first and finds countries by name, code and calling code', () => {
    const list = phoneCountries();
    assert.equal(list[0].code, 'IN');
    assert.equal(list[0].dial, '91');
    assert.ok(list.length > 200);
    assert.equal(searchCountries('united king')[0].code, 'GB');
    assert.ok(searchCountries('+971').some((c) => c.code === 'AE'));
    assert.ok(searchCountries('ae').some((c) => c.code === 'AE'));
  });
});

describe('email addresses (validator isEmail, as the backend)', () => {
  it('accepts plus-addresses and long top-level domains', () => {
    for (const ok of ['meera@example.com', 'meera+gifts@example.store', 'a.b@shop.co.in']) assert.equal(isValidEmail(ok), true, ok);
  });

  it('refuses what the server would refuse, with a message', () => {
    for (const bad of ['meera', 'meera@', 'meera@example', '@example.com', 'me era@example.com', 'meera@exa mple.com']) {
      assert.equal(isValidEmail(bad), false, bad);
      assert.match(emailProblem(bad), /valid email/);
    }
    assert.equal(emailProblem('', false), null);
    assert.equal(emailProblem('', true), 'Please enter your email address');
  });
});

describe('delivery dates from Settings', () => {
  it('reads the window, and nothing from text or a missing one', () => {
    assert.deepEqual(deliveryDays({ min: 3, max: 7 }), { min: 3, max: 7 });
    assert.deepEqual(deliveryDays({ min: 5, max: 2 }), { min: 5, max: 5 });
    assert.equal(deliveryDays({ min: '7-10 business days' }), null);
    assert.equal(deliveryDays(undefined), null);
  });

  it('shows dates in India time', () => {
    // 25 Dec 2026, 20:00 in India
    const from = new Date('2026-12-25T14:30:00Z');
    assert.equal(deliveryRange(from, { min: 3, max: 7 }), 'Mon, 28 Dec – Fri, 1 Jan');
    assert.equal(deliveryRange(from, { min: 2, max: 2 }), 'Sun, 27 Dec');
    assert.equal(deliveryRange(from, null), null);
  });
});
