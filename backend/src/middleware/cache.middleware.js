/**
 * In-Memory Cache Middleware
 * Caches API responses to reduce database load
 */

class CacheService {
  constructor() {
    this.cache = new Map();
    // Bumped by every clear. A response computed while a clear happened may hold the data from
    // before the write, so it is not stored (see cache() below).
    this.generation = 0;
    this.stats = {
      hits: 0,
      misses: 0,
    };
  }

  get(key) {
    const cached = this.cache.get(key);
    
    if (cached && Date.now() < cached.expiry) {
      this.stats.hits++;
      return cached.data;
    }
    
    if (cached) {
      this.cache.delete(key);
    }
    
    this.stats.misses++;
    return null;
  }

  set(key, data, duration = 300) {
    this.cache.set(key, {
      data,
      expiry: Date.now() + duration * 1000,
    });
  }

  delete(key) {
    this.generation++;
    this.cache.delete(key);
  }

  clear() {
    this.generation++;
    this.cache.clear();
  }

  getStats() {
    const total = this.stats.hits + this.stats.misses;
    const hitRate = total > 0 ? ((this.stats.hits / total) * 100).toFixed(2) : 0;
    return {
      ...this.stats,
      total,
      hitRate: `${hitRate}%`,
      size: this.cache.size,
    };
  }
}

const cacheService = new CacheService();

/**
 * Cache middleware factory
 * @param {number} duration - Cache duration in seconds
 * @param {function} keyGenerator - Optional custom key generator
 */
const cache = (duration = 300, keyGenerator = null) => {
  return (req, res, next) => {
    // Only anonymous GETs share the cache. A request with an Authorization header
    // (an admin editing, a customer's own view) always reads fresh data and is never stored.
    if (req.method !== 'GET' || req.headers.authorization) {
      return next();
    }

    // Generate cache key
    const key = keyGenerator 
      ? keyGenerator(req) 
      : `${req.originalUrl || req.url}`;

    // Check cache. A hit is sent with the Cache-Control the original response had (the
    // controller sets it), so browsers and CDNs may cache a hit exactly as they cache a miss
    const cached = cacheService.get(key);
    if (cached) {
      if (cached.cacheControl && typeof res.setHeader === 'function') {
        res.setHeader('Cache-Control', cached.cacheControl);
      }
      return res.json(cached.body);
    }

    // A write that clears the cache while this request is still running may have changed the
    // data after this request read it: such a response is sent but never stored
    const generation = cacheService.generation;

    // Store original res.json
    const originalJson = res.json.bind(res);

    // Override res.json to cache response
    res.json = function(data) {
      // Only cache successful responses
      if (res.statusCode >= 200 && res.statusCode < 300 && cacheService.generation === generation) {
        const cacheControl = typeof res.getHeader === 'function' ? res.getHeader('Cache-Control') : undefined;
        cacheService.set(key, { body: data, cacheControl }, duration);
      }
      return originalJson(data);
    };

    next();
  };
};

/**
 * Clear cache for specific pattern
 */
const clearCache = (pattern) => {
  if (!pattern) {
    cacheService.clear();
    return;
  }

  // Counts as a clear even when nothing matched: a response being computed right now for this
  // prefix must not be stored with the old data
  cacheService.generation++;
  const keys = Array.from(cacheService.cache.keys());
  keys.forEach(key => {
    if (key.includes(pattern)) {
      cacheService.delete(key);
    }
  });
};

/**
 * Which cached URL prefixes a successful write under a given prefix makes stale.
 * Orders and inventory change stock, reviews change product ratings, settings hold the brand story.
 */
const INVALIDATION_RULES = [
  {
    writes: ['/api/products', '/api/categories', '/api/inventory', '/api/orders', '/api/reviews'],
    // A guest order takes stock too (only placing one: its quote, view and find routes write nothing)
    exact: ['/api/guest/orders'],
    clears: ['/api/products', '/api/categories'],
  },
  {
    writes: ['/api/cms', '/api/settings', '/api/page-content', '/api/why-choose-us'],
    clears: ['/api/cms', '/api/settings', '/api/page-content', '/api/why-choose-us'],
  },
];

/**
 * Clears the affected cache entries after any successful (status < 400) non-GET request,
 * so admins and shoppers see an edit at once instead of after the cache TTL.
 * The cache is per process: with several instances, each clears only its own copy.
 */
const invalidateCacheOnWrite = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const url = req.originalUrl || req.url;
  const prefixes = new Set();
  for (const rule of INVALIDATION_RULES) {
    const path = url.split('?')[0];
    if (rule.writes.some((prefix) => url.startsWith(prefix)) || (rule.exact ?? []).includes(path)) {
      rule.clears.forEach((prefix) => prefixes.add(prefix));
    }
  }
  if (prefixes.size === 0) return next();

  res.on('finish', () => {
    if (res.statusCode < 400) prefixes.forEach((prefix) => clearCache(prefix));
  });
  return next();
};

/**
 * Sets a public CDN/browser Cache-Control header for anonymous requests only.
 * An authenticated response is marked private and uncacheable, so an admin never sees a stale copy.
 */
const setPublicCacheHeaders = (req, res, maxAge = 300) => {
  if (req.headers.authorization) {
    res.set('Cache-Control', 'private, no-store');
    return;
  }
  res.set('Cache-Control', `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 2}`);
};

/**
 * Cache stats endpoint
 */
const cacheStats = (req, res) => {
  res.json({
    success: true,
    data: cacheService.getStats(),
  });
};

module.exports = {
  cache,
  clearCache,
  invalidateCacheOnWrite,
  setPublicCacheHeaders,
  cacheStats,
  cacheService,
};
