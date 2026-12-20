import { createHash, randomUUID } from 'node:crypto';

// Only the request that acquired the reservation can publish its result.
const finish = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  if ARGV[2] == '' then return redis.call('DEL', KEYS[1]) end
  return redis.call('SET', KEYS[1], ARGV[2], 'EX', 86400)
`;

export function createIdempotencyMiddleware(redisClient) {
  return async (req, res, next) => {
    if (req.method !== 'POST' && req.method !== 'PATCH') return next();
    const key = req.get('Idempotency-Key');
    if (!key || key.length > 255) {
      return res.status(400).json({ error: 'Idempotency-Key must be 1 to 255 characters' });
    }
    if (!redisClient) return next();

    const redisKey = `idempotency:v2:${req.user.id}:${key}`;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([req.method, req.originalUrl, req.body])).digest('hex');
    const reservation = JSON.stringify({ fingerprint, pending: randomUUID() });

    try {
      const previous = await redisClient.set(redisKey, reservation, 'EX', 120, 'NX', 'GET');
      if (previous) {
        const cached = JSON.parse(previous);
        if (cached.fingerprint !== fingerprint) {
          return res.status(409).json({ error: 'Key already used for a different request' });
        }
        if (cached.pending) return res.status(409).json({ error: 'Request in progress' });
        return res.status(cached.statusCode).json(cached.body);
      }
    } catch {
      // Keep the existing fail-open behavior during a Redis outage.
      return next();
    }

    const json = res.json.bind(res);
    res.json = body => {
      const statusCode = res.statusCode;
      const value = statusCode >= 500 ? '' : JSON.stringify({ fingerprint, statusCode, body });
      redisClient.eval(finish, 1, redisKey, reservation, value).catch(() => {});
      return json(body);
    };
    return next();
  };
}
