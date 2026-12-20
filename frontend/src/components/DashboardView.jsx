import { useMemo, useState } from 'react';
import { formatMoney, statusLabel, statusOf } from '../utils/format.js';

function Metric({ title, value, caption, path }) {
  return (
    <div className="kpi-card">
      <div className="kpi-top-row">
        <span className="kpi-label">{title}</span>
        <svg className="metric-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={path} />
        </svg>
      </div>
      <strong className="kpi-value">{value}</strong>
      <span className="kpi-sub">{caption}</span>
    </div>
  );
}

function Breakdown({ items, categories }) {
  const [mode, setMode] = useState('Units');
  const groups = useMemo(() => {
    const totals = new Map(categories.map(c => [c.id, { name: c.name, Units: 0, Value: 0 }]));
    for (const item of items) {
      const group = totals.get(item.category_id) || { name: item.category_name || 'Uncategorized', Units: 0, Value: 0 };
      group.Units += item.quantity;
      group.Value += item.quantity * item.unit_price;
      totals.set(item.category_id, group);
    }
    return [...totals.values()].sort((a, b) => b[mode] - a[mode]);
  }, [categories, items, mode]);
  const max = groups[0]?.[mode] || 1;

  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Stock by category</h2>
        <div className="period-toggle" role="group" aria-label="Compare categories by">
          {['Units', 'Value'].map(label => (
            <button key={label} className={`period-pill ${mode === label ? 'active' : ''}`}
              aria-pressed={mode === label} onClick={() => setMode(label)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="category-chart" tabIndex={0} role="region" aria-label="Stock by category">
        {groups.map(group => (
          <div key={group.name} className="category-bar">
            <span title={group.name}>{group.name}</span>
            <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
              <rect width="100" height="10" fill="var(--surface-3)" />
              <rect width={100 * group[mode] / max} height="10" fill="var(--chart-primary)" />
            </svg>
            <strong>{mode === 'Value' ? formatMoney(group.Value) : group.Units.toLocaleString()}</strong>
          </div>
        ))}
        {!groups.length && <p className="muted-text">Add items to see your stock by category.</p>}
      </div>
    </section>
  );
}

function StockStatus({ total, low, out }) {
  const segments = [
    ['ok', total - low - out, 0],
    ['low', low, total - low - out],
    ['out', out, total - out]
  ];
  return (
    <section className="card">
      <div className="card-head"><h2 className="card-title">Stock status</h2></div>
      <div className="stock-status">
        <div className="ring">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="42" stroke="var(--surface-3)" />
            {total > 0 && segments.map(([key, count, offset]) => (
              <circle key={key} className={`segment-${key}`} cx="50" cy="50" r="42" pathLength={total}
                strokeDasharray={`${count} ${total}`} strokeDashoffset={-offset} />
            ))}
          </svg>
          <strong>{total}</strong><span>SKUs</span>
        </div>
        <div className="status-key">
          {segments.map(([key, count]) => (
            <div key={key}><i className={`segment-${key}`} />{statusLabel(key)}<strong>{count}</strong></div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function DashboardView({ items, categories, transactions, loading, onAddStock, onSelectItem, onAddItem, onInventory }) {
  const alerts = items.filter(i => i.quantity <= i.threshold).sort((a, b) => a.quantity - b.quantity);
  const out = alerts.filter(i => !i.quantity).length;
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalValue = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);

  if (loading && !items.length) return <div className="skeleton-card" role="status" aria-label="Loading dashboard" />;

  return (
    <section id="view-dash" className="view">
      <div className="overview-heading">
        <h2>Inventory overview</h2>
        <button type="button" className="btn btn-primary" onClick={onAddItem}>
          <svg width="17" height="17" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M1 8h14M8 1v14" /></svg>
          Add item
        </button>
      </div>
      <div className="kpi-grid-3">
        <Metric title="Inventory value" value={formatMoney(totalValue)}
          caption={`${items.length} active SKUs`} path="M12 2v20m5-16H9a4 4 0 0 0 0 8h6a3 3 0 0 1 0 6H6" />
        <Metric title="Total units" value={total.toLocaleString()}
          caption={`${categories.length} categories`} path="M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7 5l10 5" />
        <Metric title="Restock alerts" value={alerts.length}
          caption={`${alerts.length - out} low · ${out} out of stock`} path="M12 3L1 21h22ZM12 10v4m0 2v1" />
      </div>
      <div className="dash-split">
        <Breakdown items={items} categories={categories} />
        <StockStatus total={items.length} low={alerts.length - out} out={out} />
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Needs restocking</h2>
            <button className="item-link" onClick={onInventory}>View inventory →</button>
          </div>
          {alerts.length === 0 && <p className="muted-text">No stock below the reorder point.</p>}
          {alerts.map(item => (
            <div key={item.id} className="restock-row">
              <div>
                <button className="item-link" onClick={() => onSelectItem(item.id)}>{item.name}</button>
                <div className="muted-text">{item.sku || item.category_name}</div>
              </div>
              <span className={`badge badge-${statusOf(item)}`}>{item.quantity} / {item.threshold} {item.unit}</span>
              <button className="btn btn-secondary btn-sm" onClick={() => onAddStock(item)} aria-label={`Restock ${item.name}`}>Restock</button>
            </div>
          ))}
          {alerts.length > 0 && <p className="muted-text">On hand / reorder point</p>}
        </section>
        <section className="card">
          <div className="card-head"><h2 className="card-title">Recent movements</h2></div>
          {transactions.length === 0 && <p className="muted-text">No movements recorded.</p>}
          {transactions.map(tx => (
            <div className="movement" key={tx.id}>
              <span>{tx.item_name}<small>{tx.action_type} · {new Date(tx.created_at).toLocaleDateString()}</small></span>
              <strong className={tx.quantity_change > 0 ? 'text-ok' : ''}>{tx.quantity_change > 0 ? '+' : ''}{tx.quantity_change}</strong>
            </div>
          ))}
        </section>
      </div>
    </section>
  );
}
