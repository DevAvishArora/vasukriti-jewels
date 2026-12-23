import { API_URL } from './api-config';

/**
 * Server-side reads of the public API, for pages rendered on the server.
 *
 * Each GET goes through Next's data cache: a 200 is kept for REVALIDATE_SECONDS and refreshed in
 * the background after that, so shoppers are served from the cache rather than the API. Only a
 * 200 is ever cached (Next's rule). Every response is tagged STOREFRONT_TAG, so one
 * `revalidateTag` can refresh the lot.
 *
 * `{ fresh: true }` skips that cache, for data a shopper must see as it is now (the shop's product
 * list, whose totals and stock change with every order and edit). The backend's own response
 * cache, which every write clears, still answers most of those reads.
 *
 * A request that fails (network error, a 5xx, or no answer in time, as when a sleeping free-tier
 * backend is starting) resolves to undefined. Callers then pass nothing to the client component,
 * which loads the data itself as it always did: a slow API never holds the page for long.
 */
export const REVALIDATE_SECONDS = 300;
export const STOREFRONT_TAG = 'storefront';
/** A cached read can wait longer: its result serves every shopper for the next 5 minutes. */
const CACHED_TIMEOUT_MS = 8000;
const FRESH_TIMEOUT_MS = 3000;

export interface ServerApiOptions {
  /** Read past Next's data cache (see above). */
  fresh?: boolean;
}

export interface ServerApiResponse {
  status: number;
  body: unknown;
}

/** GET `${API_URL}${path}`; the status and parsed body, or undefined when it failed. */
export async function serverApiGet(path: string, { fresh = false }: ServerApiOptions = {}): Promise<ServerApiResponse | undefined> {
  try {
    const response = await fetch(`${API_URL}${path}`, {
      headers: { Accept: 'application/json' },
      ...(fresh
        ? { cache: 'no-store' as const, signal: AbortSignal.timeout(FRESH_TIMEOUT_MS) }
        : { signal: AbortSignal.timeout(CACHED_TIMEOUT_MS), next: { revalidate: REVALIDATE_SECONDS, tags: [STOREFRONT_TAG] } }),
    });
    if (response.status >= 500) {
      console.error(`[server-api] GET ${path} answered ${response.status}; the page loads it in the browser`);
      return undefined;
    }
    const body: unknown = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    console.error(`[server-api] GET ${path} failed; the page loads it in the browser:`, error instanceof Error ? error.message : error);
    return undefined;
  }
}

/** The body of a successful (2xx) GET, or undefined for a failure or any other status. */
export async function serverApiData(path: string, options?: ServerApiOptions): Promise<unknown> {
  const response = await serverApiGet(path, options);
  return response && response.status >= 200 && response.status < 300 ? response.body : undefined;
}
