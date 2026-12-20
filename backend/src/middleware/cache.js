/**
 * Cache-aside middleware for GET routes.
 * Stores JSON responses in Redis with a configurable TTL.
 * Honors process.env.DISABLE_CACHE (defaults to false) to bypass Redis caching.
 * Fail-open: if Redis is unavailable the request proceeds without caching.
 */
export function createCacheMiddleware(redisClient, { ttlSeconds = 60, prefix = 'cache:' } = {}) {
  return async (req, res, next) => {
    const disableCache = ['true', '1'].includes(String(process.env.DISABLE_CACHE || 'false').toLowerCase());
    if (disableCache) {
      res.set('X-Cache', 'BYPASS');
      return next();
    }
    if (!redisClient) return next();

    // In-flight reads can only fill their own generation, even after a write.
    try {
      const generation = await redisClient.get(`${prefix}generation`) || '0';
      const cacheKey = `${prefix}${generation}:${req.originalUrl}`;
      const cached = await redisClient.get(cacheKey);

      if (cached) {
        res.set('X-Cache', 'HIT');
        return res.json(JSON.parse(cached));
      }

      // Cache miss — monkey-patch res.json() to store 2xx results
      const originalJson = res.json.bind(res);
      res.json = (body) => {
        res.set('X-Cache', 'MISS');
        if (res.statusCode >= 200 && res.statusCode < 300) {
          redisClient
            .set(cacheKey, JSON.stringify(body), 'EX', ttlSeconds)
            .catch(() => {});
        }
        return originalJson(body);
      };

      return next();
    } catch {
      // Redis unavailable — skip caching
      return next();
    }
  };
}

// Rotate the namespace in constant time. Old entries expire with their normal TTL.
export async function invalidateInventoryCache(redisClient, { prefix = 'cache:' } = {}) {
  if (!redisClient) return;
  try {
    await redisClient.incr(`${prefix}generation`);
  } catch (err) {
    console.warn('[Cache] Invalidation warning:', err.message);
  }
}
