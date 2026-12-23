'use client';

import { useEffect, useState } from 'react';
import axiosInstance from '@/lib/axios-instance';
import { pricingRulesFrom, type PricingRules, type PublicSettings } from '@/lib/pricing';
import { contactFrom, type ContactDetails } from '@/lib/contact';

// One request per page load, shared by every component that needs the settings
let settingsPromise: Promise<PublicSettings | null> | null = null;

function loadPublicSettings(): Promise<PublicSettings | null> {
  if (!settingsPromise) {
    settingsPromise = axiosInstance
      .get('/settings/public')
      .then((response) => (response.data?.data as PublicSettings) ?? null)
      .catch(() => {
        // Let the next caller try again; meanwhile the server's fallback rules are shown
        settingsPromise = null;
        return null;
      });
  }
  return settingsPromise;
}

/**
 * Drops the cached settings, so the next page that asks reads them again. The admin Settings
 * page calls it after a save, so the storefront shows the new details without a reload.
 */
export function forgetPublicSettings(): void {
  settingsPromise = null;
}

export interface StoreSettingsState {
  settings: PublicSettings | null;
  rules: PricingRules;
  loading: boolean;
  /** Whether cash on delivery may be offered: true unless the settings turn it off. */
  codOffered: boolean;
  /** The shop's contact details; empty fields stay empty (nothing is shown for them). */
  contact: ContactDetails;
}

/** The store's public settings and the pricing rules derived from them. */
export function useStoreSettings(): StoreSettingsState {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    loadPublicSettings().then((loaded) => {
      if (!active) return;
      setSettings(loaded);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const rules = pricingRulesFrom(settings);
  return { settings, rules, loading, codOffered: rules.codEnabled, contact: contactFrom(settings) };
}
