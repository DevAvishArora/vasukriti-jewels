'use client';

import { useStoreSettings } from '@/hooks/use-store-settings';
import { formatRupees } from '@/lib/pricing';

/**
 * The shipping rule as the checkout charges it, from GET /settings/public. Pages that describe
 * shipping use this instead of a hard-coded amount, so they cannot disagree with the checkout.
 */
export function ShippingChargesText() {
  const { rules, loading } = useStoreSettings();
  if (loading) return <>Loading the current shipping charges…</>;
  if (!rules.shippingEnabled) return <>Shipping is free on every order.</>;
  return (
    <>
      Shipping is free on orders of {formatRupees(rules.freeShippingThreshold)} or more. Orders below that pay a
      flat shipping charge of {formatRupees(rules.shippingCharge)}, shown at checkout before you pay.
    </>
  );
}
