function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdev(values) {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance = values.reduce((acc, v) => acc + (v - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

// One history read supplies both the 30-day forecast and the 60-day outlier check.
export async function getItemAnalytics(db, item) {
  const { rows } = await db.query(
    `SELECT quantity_change, created_at, created_at >= NOW() - INTERVAL '30 days' AS recent
     FROM transaction_logs
     WHERE item_id = $1 AND action_type = 'consumed'
       AND created_at >= NOW() - INTERVAL '60 days'
     ORDER BY created_at ASC`,
    [item.id]
  );
  const values = rows.filter(row => row.recent).map(row => Math.abs(row.quantity_change));
  const rate = Number((values.reduce((sum, n) => sum + n, 0) / 30).toFixed(2));
  return {
    prediction: predictionFor(item, rate),
    suggested_threshold: thresholdFor(rate, values.length, stdev(values)),
    anomalies: detectAnomalies(rows),
    forecast: forecastDemand(item, rate),
    consumption_rate: rate
  };
}

function predictionFor(item, rate) {
  if (rate <= 0) {
    return {
      item_name: item.name,
      current_stock: item.quantity,
      daily_rate: 0,
      days_until_empty: null,
      days_until_threshold: null,
      status: item.quantity === 0 ? 'critical' : item.quantity <= item.threshold ? 'warning' : 'no_data'
    };
  }

  const daysUntilEmpty = Number((item.quantity / rate).toFixed(1));
  const daysUntilThreshold = Number((Math.max(0, item.quantity - item.threshold) / rate).toFixed(1));
  const status =
    item.quantity === 0 || daysUntilThreshold <= 3
      ? 'critical'
      : daysUntilThreshold <= 7
        ? 'warning'
        : 'healthy';

  return {
    item_name: item.name,
    current_stock: item.quantity,
    daily_rate: rate,
    days_until_empty: daysUntilEmpty,
    days_until_threshold: daysUntilThreshold,
    status
  };
}

function thresholdFor(rate, count, deviation, bufferDays = 7) {
  if (rate <= 0) return null;
  const buffer = count >= 5 ? Math.floor(deviation * 1.5) : 0;
  return Math.max(1, Math.floor(rate * bufferDays) + 1 + buffer);
}

function detectAnomalies(rows) {
  if (rows.length < 8) return [];
  const vals = rows.map((r) => Math.abs(r.quantity_change));
  const avg = mean(vals);
  const sd = stdev(vals);
  if (sd === 0) return [];

  const anomalies = [];
  for (const r of rows) {
    const qty = Math.abs(r.quantity_change);
    const z = (qty - avg) / sd;
    if (Math.abs(z) >= 1.8) {
      anomalies.push({
        date: r.created_at,
        quantity: qty,
        z_score: Number(z.toFixed(2)),
        type: z > 0 ? 'spike' : 'drop'
      });
    }
  }
  return anomalies.slice(-5);
}

function forecastDemand(item, dailyAvg, futureDays = 14) {
  const forecast = [];
  let stock = item.quantity;

  for (let day = 1; day <= futureDays; day++) {
    const seasonalFactor = day % 7 === 0 || day % 7 === 6 ? 0.75 : 1.08;
    const predictedUsage = Number((dailyAvg * seasonalFactor).toFixed(2));
    stock = Number(Math.max(0, stock - predictedUsage).toFixed(1));
    forecast.push({
      day,
      predicted_usage: predictedUsage,
      predicted_stock: stock,
      threshold: item.threshold
    });
  }
  return forecast;
}

export async function getInsights(db) {
  const { rows: items } = await db.query(
    `SELECT i.id, i.name, i.quantity, i.threshold, i.unit_price,
            COALESCE(usage.total, 0) AS consumed, usage.samples, usage.deviation
     FROM items i
     LEFT JOIN (
       SELECT item_id, SUM(ABS(quantity_change)) AS total, COUNT(*)::int AS samples,
              STDDEV_SAMP(ABS(quantity_change))::float8 AS deviation
       FROM transaction_logs
       WHERE action_type = 'consumed' AND created_at >= NOW() - INTERVAL '30 days'
       GROUP BY item_id
     ) AS usage ON usage.item_id = i.id
     WHERE NOT i.is_deleted ORDER BY i.name`
  );
  const insights = [];
  const critical = [];

  for (const item of items) {
    const pred = predictionFor(item, Number((Number(item.consumed) / 30).toFixed(2)));
    if (pred.status === 'critical') {
      critical.push({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        days: pred.days_until_threshold
      });
    }
    if (pred.daily_rate > 0) {
      const suggested = thresholdFor(pred.daily_rate, item.samples, item.deviation);
      if (suggested && Math.abs(suggested - item.threshold) >= 3) {
        insights.push({
          type: 'threshold_adjustment',
          item_id: item.id,
          item_name: item.name,
          current_threshold: item.threshold,
          suggested_threshold: suggested,
          message: `Adjust "${item.name}" threshold from ${item.threshold} to ${suggested} based on 30-day usage (${pred.daily_rate}/day).`
        });
      }
    }
  }

  if (critical.length > 0) {
    insights.unshift({
      type: 'critical_stock',
      items: critical,
      message: `${critical.length} item(s) are out of stock or projected to hit low stock within 3 days.`
    });
  }

  const total = items.length;
  const low = items.filter((i) => i.quantity <= i.threshold && i.quantity > 0).length;
  const out = items.filter((i) => i.quantity === 0).length;
  const totalValue = items.reduce((sum, i) => sum + Number(i.quantity) * Number(i.unit_price || 0), 0);
  const healthScore = Math.round(Math.max(0, (1 - (low + out * 2) / Math.max(total, 1)) * 100));

  insights.push({
    type: 'summary',
    total_items: total,
    low_stock: low,
    out_of_stock: out,
    total_value: Number(totalValue.toFixed(2)),
    health_score: healthScore
  });

  return insights;
}
