// Only run against a fresh, disposable local stack. This creates an admin and a shipment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';

function client(base) {
  const cookies = new Map();
  return async (route, { method = 'GET', body, key = randomUUID(), expected = 200 } = {}) => {
    const headers = {
      Cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      'X-CSRF-Token': cookies.get('csrf_token') || ''
    };
    const response = await fetch(base + '/api' + route, {
      method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    for (const header of response.headers.getSetCookie()) {
      const [name, value] = header.split(';')[0].split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    const data = await response.json();
    if (expected) assert.equal(response.status, expected, method + ' ' + route + ' returned ' + response.status);
    return { data, status: response.status, headers: response.headers };
  };
}

test('inventory workflow on a fresh local database', { skip: !process.env.DISPOSABLE_INVENTORY_URL }, async t => {
  const base = new URL(process.env.DISPOSABLE_INVENTORY_URL);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
  const clients = [client(base.origin), client(base.origin)];
  const users = clients.map((_, i) => ({
    name: 'Workflow tester', email: `workflow${i}@example.test`, password: 'Aa9!' + randomBytes(18).toString('hex')
  }));
  for (const request of clients) {
    const status = await request('/auth/status');
    assert.equal(status.data.needsBootstrap, true, 'Requires an empty user table');
    assert.match(status.headers.get('cache-control'), /no-store/);
  }
  const registrations = await Promise.all(clients.map((request, i) =>
    request('/auth/register', { method: 'POST', body: users[i], expected: null })
  ));
  assert.deepEqual(registrations.map(r => r.status).sort(), [201, 403]);
  const winner = registrations.findIndex(r => r.status === 201);
  const request = clients[winner];
  assert.equal(registrations[winner].data.user.role, 'admin');
  const post = (path, body, expected = 201, key) => request(path, { method: 'POST', body, expected, key });

  await t.test('rotate the session and retain the current user', async () => {
    const before = await request('/auth/me');
    await post('/auth/refresh', {}, 200);
    assert.deepEqual((await request('/auth/me')).data, before.data);
    assert.equal((await request('/auth/users')).data.length, 1);
  });

  const category = (await post('/categories', { name: 'Test Zone' })).data;
  const item = (await post('/items', { name: 'Test product', category_id: category.id, quantity: 5 })).data;
  const search = '/items?q=Test%20Zone&category=' + category.id;
  await t.test('zone search, cached reads and duplicate stock updates', async () => {
    assert.equal((await request(search)).data[0].quantity, 5);
    assert.equal((await request(search)).headers.get('x-cache'), 'HIT');
    const key = randomUUID();
    const route = `/items/${item.id}/increment`;
    const change = await post(route, { amount: 2 }, 200, key);
    const replay = await post(route, { amount: 2 }, 200, key);
    assert.deepEqual(replay.data, change.data);
    assert.equal((await request(search)).data[0].quantity, 7);
    await post(route, { amount: 3 }, 409, key);
    const details = (await request(`/items/${item.id}`)).data;
    assert.equal(details.quantity, 7);
    assert.equal(details.forecast.length, 14);
    assert.ok(details.forecast.every(day => day.predicted_stock === 7));
    const analytics = (await request(`/analytics/${item.id}`)).data;
    assert.deepEqual(details.forecast, analytics.forecast);
  });

  await t.test('dispatch, delivery, inventory balance and ledger', async () => {
    const vehicle = (await post('/vehicles', {
      plate_number: 'TEST-01', model: 'Test van', cargo_type: 'Dry', capacity_cubic_m: 10
    })).data;
    const delivery = (await post('/deliveries', {
      vehicle_id: vehicle.id, item_id: item.id, quantity: 2, origin: 'Warehouse', destination: 'Store'
    })).data;
    await request(`/deliveries/${delivery.id}/status`, { method: 'PATCH', body: { status: 'delivered' } });
    assert.equal((await request('/vehicles')).data.summary.available, 1);
    assert.equal((await request(search)).data[0].quantity, 5);
    assert.equal((await request('/audit/verify')).data.valid, true);
    const summary = (await request('/analytics')).data.find(entry => entry.type === 'summary');
    assert.equal(summary.total_items, (await request('/items')).data.length);
  });

  await t.test('sign out all active sessions', async () => {
    const other = clients[1 - winner];
    const { email, password } = users[winner];
    await other('/auth/login', { method: 'POST', body: { email, password } });
    await post('/auth/logout-all', {}, 200);
    assert.equal((await other('/auth/status')).data.user, null);
  });
});
