let unauthorizedHandler = null;
let pendingRefresh = null;
let sessionVersion = 0;

// All requests in a burst share one refresh and one cookie rotation.
export function refreshSession() {
  if (!pendingRefresh) {
    pendingRefresh = api('/api/auth/refresh', { method: 'POST' }, false)
      .then(({ user }) => {
        sessionVersion++;
        return user;
      })
      .finally(() => { pendingRefresh = null; });
  }
  return pendingRefresh;
}

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function getCookie(name) {
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return '';
}

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function ensureCsrfToken() {
  let csrf = getCookie('csrf_token');
  if (!csrf) {
    const csrfRes = await fetch('/api/auth/csrf', {
      credentials: 'same-origin',
      cache: 'no-store'
    });
    const csrfData = await csrfRes.json().catch(() => ({}));
    csrf = getCookie('csrf_token') || csrfData.csrfToken || '';
  }
  return csrf;
}

/**
 * Fetch helper preserving backend CSRF, Idempotency-Key, no-store GET caching,
 * and automatic 401 refresh contracts.
 * Throws Error with the exact server error message on failure.
 */
export async function api(url, opts = {}, retryAuth = true) {
  const method = (opts.method || 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {})
  };

  if (isMutating) {
    if (!headers['X-CSRF-Token']) {
      headers['X-CSRF-Token'] = await ensureCsrfToken();
    }
    if (!headers['Idempotency-Key']) {
      headers['Idempotency-Key'] = generateIdempotencyKey();
    }
  }

  const fetchOpts = {
    credentials: 'same-origin',
    ...(method === 'GET' ? { cache: 'no-store' } : {}),
    ...opts,
    method,
    headers
  };

  if (isMutating && fetchOpts.body === undefined) {
    fetchOpts.body = JSON.stringify({});
  }

  const version = sessionVersion;
  const res = await fetch(url, fetchOpts);

  if (res.status === 401 && (!url.startsWith('/api/auth/') || /^\/api\/auth\/(me|users|logout-all)$/.test(url))) {
    if (retryAuth) {
      try {
        if (version === sessionVersion) await refreshSession();
      } catch (err) {
        if (err.status === 401) unauthorizedHandler?.();
        throw err;
      }
      return api(url, { ...opts, headers }, false);
    }
    unauthorizedHandler?.();
    throw new Error('Session expired. Please sign in again.');
  }

  const rawText = await res.text().catch(() => '');
  let payload = {};
  try {
    payload = rawText ? JSON.parse(rawText) : {};
  } catch {
    throw new Error(`Unexpected server response (${res.status}). Please try again.`);
  }

  if (!res.ok) {
    const serverMsg =
      payload.error ||
      payload.message ||
      (rawText && rawText.trim()) ||
      `Request failed (${res.status})`;
    throw Object.assign(new Error(serverMsg), { status: res.status });
  }

  return payload;
}

export async function fetchVehicles({ status = '', search = '' } = {}) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  const qs = params.toString();
  return api(`/api/vehicles${qs ? `?${qs}` : ''}`);
}

export async function createVehicle(payload) {
  return api('/api/vehicles', {
    method: 'POST',
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
    body: JSON.stringify(payload)
  });
}

export async function updateVehicle(id, payload) {
  return api(`/api/vehicles/${id}`, {
    method: 'PATCH',
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
    body: JSON.stringify(payload)
  });
}

export async function deleteVehicle(id) {
  return api(`/api/vehicles/${id}`, {
    method: 'DELETE'
  });
}

export async function fetchDeliveries({ status = '', search = '' } = {}) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  const qs = params.toString();
  return api(`/api/deliveries${qs ? `?${qs}` : ''}`);
}

export async function createDelivery(payload) {
  return api('/api/deliveries', {
    method: 'POST',
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
    body: JSON.stringify(payload)
  });
}

export async function updateDeliveryStatus(id, status) {
  return api(`/api/deliveries/${id}/status`, {
    method: 'PATCH',
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
    body: JSON.stringify({ status })
  });
}
