import { z } from 'zod';

/**
 * Zod's faster parser builds functions with `new Function`. The Content-Security-Policy
 * (next.config.ts) does not allow eval, so zod's probe for it would be reported as a policy
 * violation on every page with a form. jitless skips the probe and uses the normal parser.
 * Imported once by the root AuthProvider, so it is set before any form validates.
 */
z.config({ jitless: true });
