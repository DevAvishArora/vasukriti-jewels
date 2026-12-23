const test = require('node:test');
const assert = require('node:assert/strict');
const { nameProblem } = require('../src/utils/nameRules');

test('accepts real names in any script, with initials, apostrophes and hyphens', () => {
  for (const ok of ['Avni Sharma', 'A. Kumar', 'A.K. Sharma', "D'Souza", 'Anne-Marie Rao', 'वसुधा शर्मा', 'José Núñez', 'QA Tester', 'R. K.']) {
    assert.equal(nameProblem(ok), null, ok);
  }
});

test('refuses links, markup, digits and contact details', () => {
  for (const bad of ['evil.com', 'Visit evil.com now', 'shop.example', 'Mr.Smith.in', 'http://x.y', 'www.x', 'a@b', 'Name 123', '<b>Hi</b>', 'Click/here', 'a:b', 'x', '  ', 'A'.repeat(61), 'free.offer', 'Pay. Now.Here', 'x.com', 'Visit t.co', 'shop-x.com', 'secure-login-a.in', 'J.Smith']) {
    assert.notEqual(nameProblem(bad), null, bad);
  }
  assert.equal(nameProblem(42), 'Full name must be text');
});
