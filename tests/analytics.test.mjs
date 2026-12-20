import assert from 'node:assert/strict';
import test from 'node:test';
import { getInsights, getItemAnalytics } from '../backend/src/aiEngine.js';

test('overview uses a single query regardless of catalog size', async () => {
  const rows = Array.from({ length: 1000 }, (_, id) => ({
    id, name: 'Product ' + id, quantity: 10, threshold: 3, unit_price: '1.05',
    consumed: '0', samples: 0, deviation: null
  }));
  Object.assign(rows[0], { quantity: 0, consumed: '60', samples: 10, deviation: 2 });
  let queries = 0;
  const insights = await getInsights({ query: async () => { queries++; return { rows }; } });
  assert.equal(queries, 1);
  assert.equal(insights.find(i => i.type === 'threshold_adjustment').suggested_threshold, 18);
  assert.deepEqual(insights.find(i => i.type === 'critical_stock').items.map(i => i.id), [0]);
  const summary = insights.find(i => i.type === 'summary');
  assert.equal(summary.total_items, 1000);
  assert.equal(summary.out_of_stock, 1);
  assert.equal(summary.total_value, 10489.5);
});

test('item forecast only uses recent consumption and shares one history read', async () => {
  const rows = [
    { quantity_change: -120, recent: false },
    { quantity_change: -30, recent: true }
  ];
  let queries = 0;
  const analytics = await getItemAnalytics({ query: async () => { queries++; return { rows }; } },
    { id: 1, name: 'Test', quantity: 10, threshold: 4 });
  assert.equal(queries, 1);
  assert.equal(analytics.consumption_rate, 1);
  assert.equal(analytics.suggested_threshold, 8);
  assert.equal(analytics.prediction.days_until_threshold, 6);
  assert.equal(analytics.forecast.length, 14);
  assert.ok(analytics.forecast.every(day => day.predicted_stock >= 0));
});
