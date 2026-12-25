'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';

/**
 * "Refresh tracking" for every parcel still on its way (up to 20 at a time, POST /shipping/sync):
 * catches up on tracking updates Shiprocket could not deliver while the server slept. Shown only
 * when Shiprocket is set up.
 */
export function SyncShipmentsButton({ onDone }: Readonly<{ onDone?: () => void }>) {
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    axiosInstance
      .get('/shipping/status')
      .then((res) => alive && setConfigured(Boolean(res.data.data?.configured)))
      .catch(() => {
        // Not shown when the status cannot be read
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!configured) return null;

  const sync = async () => {
    setBusy(true);
    try {
      const res = await axiosInstance.post('/shipping/sync', {});
      const { checked, updated, failed } = res.data.data as { checked: number; updated: number; failed: number };
      if (checked === 0) toast.info('No parcels are on their way right now');
      else toast.success(`Checked ${checked} parcel${checked === 1 ? '' : 's'}: ${updated} updated${failed ? `, ${failed} could not be checked` : ''}`);
      onDone?.();
    } catch (error) {
      toast.error(errorMessage(error, 'Tracking could not be refreshed'), { duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="outline" onClick={sync} disabled={busy} data-testid="shipments-sync">
      {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
      Refresh tracking
    </Button>
  );
}
