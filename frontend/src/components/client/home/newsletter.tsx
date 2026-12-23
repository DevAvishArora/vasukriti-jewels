'use client';

import { motion } from 'framer-motion';
import { Mail } from 'lucide-react';

/**
 * There is no newsletter backend yet, so this section says so instead of pretending to
 * subscribe anyone (it used to show "Subscribed!" and promise a discount code with no request).
 * Wire a real form here once an endpoint exists.
 */
export function Newsletter() {
  return (
    <section className="py-20 border-t border-gray-100 bg-gray-50" aria-labelledby="newsletter-heading">
      <div className="container mx-auto px-4">
        <div className="max-w-2xl mx-auto text-center">
          <motion.div
            className="flex justify-center mb-6"
            initial={{ opacity: 0, scale: 0.8 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4 }}
          >
            <div className="w-12 h-12 flex items-center justify-center border border-gray-900">
              <Mail className="h-5 w-5 text-gray-900" strokeWidth={1} />
            </div>
          </motion.div>

          <h2 id="newsletter-heading" className="text-2xl md:text-3xl font-light tracking-wide text-gray-900 mb-3">
            Newsletter coming soon
          </h2>
          <p className="text-sm font-light text-gray-500">
            We are not sending a newsletter yet. Follow new arrivals in the shop in the meantime.
          </p>
        </div>
      </div>
    </section>
  );
}
