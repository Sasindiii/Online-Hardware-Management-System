import React, { useEffect, useMemo, useState } from "react";
import { io as ioClient } from "socket.io-client";
import { useAuth } from "../context/AuthContext";

const API = (process.env.REACT_APP_API_URL || "http://localhost:5000").replace(/\/$/, "") + "/api";

const formatCurrency = (v) => {
  const n = Number(v) || 0;
  try {
    return new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" }).format(n);
  } catch {
    return `LKR ${n.toFixed(2)}`;
  }
};

// Helpers to compute keys
// Week key groups by year-month-weekOfMonth: e.g. 2025-06-W2
const getWeekKey = (date) => {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = d.getMonth(); // 0-11
  // first day of month weekday (0-6)
  const firstDayWeekday = new Date(year, month, 1).getDay();
  // week of month: ceil((date + firstDayWeekday) / 7)
  const weekOfMonth = Math.ceil((d.getDate() + firstDayWeekday) / 7);
  return `${year}-${String(month + 1).padStart(2, "0")}-W${weekOfMonth}`;
};

const getMonthKey = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const formatWeekLabel = (weekKey) => {
  // weekKey is YYYY-MM-Wn
  try {
    const parts = String(weekKey).split("-W");
    const ym = parts[0];
    const w = parts[1];
    const [year, month] = ym.split("-");
    const monthName = new Date(Number(year), Number(month) - 1, 1).toLocaleString("en-US", { month: "short" });
    return `W${w} ${monthName}`; // e.g. "W2 Jun"
  } catch {
    return weekKey;
  }
};

// Generate last `n` week keys in the same format used by getWeekKey
const generateLastWeekKeys = (n) => {
  const out = [];
  // Start from today
  let cur = new Date();
  // Normalize to start of current day
  cur.setHours(0, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    // compute key for cur
    const key = getWeekKey(cur);
    out.push(key);
    // move back 7 days
    cur = new Date(cur.getTime() - 7 * 24 * 60 * 60 * 1000);
  }
  // we generated newest->oldest; reverse for oldest->newest
  return out.reverse();
};

// Generate last `n` month keys in YYYY-MM (oldest -> newest)
const generateLastMonthKeys = (n) => {
  const out = [];
  let cur = new Date();
  cur.setDate(1); // go to first day of current month
  cur.setHours(0, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`;
    out.push(key);
    // move back one month
    cur = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
  }
  return out.reverse();
};

// Simple SVG bar chart (no external deps)
function SimpleBarChart({ labels = [], values = [], height = 160 }) {
  const max = Math.max(...values, 1);
  const width = Math.max(320, labels.length * 40);
  const barWidth = Math.max(10, Math.floor(width / Math.max(1, labels.length)) - 8);
  // calculate precise required width based on bar positions
  const gap = 12;
  const leftPadding = 24;
  const rightPadding = 48; // extra space to avoid clipping labels
  const requiredWidth = leftPadding + labels.length * (barWidth + gap) + rightPadding;

  return (
    <div style={{ overflowX: "auto", paddingBottom: 8 }}>
      <svg
        width="100%"
        height={height}
        style={{ display: "block", minWidth: requiredWidth }}
        preserveAspectRatio="xMinYMin meet"
      >
        {/* background grid lines (optional) */}
        {values.map((v, i) => {
          const x = leftPadding + i * (barWidth + gap);
          const barHeight = Math.round(((height - 40) * v) / max);
          const y = height - 24 - barHeight;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barWidth} height={barHeight} fill="#4f46e5" rx={4} />
              <text x={x + barWidth / 2} y={y - 6} fontSize={11} fill="#0f172a" textAnchor="middle">
                {v ? v.toFixed(2) : ""}
              </text>
              <text x={x + barWidth / 2} y={height - 6} fontSize={11} fill="#64748b" textAnchor="middle">
                {labels[i] ?? ""}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function SalesAnalytics({ weeks = 8, months = 12 }) {
  const { token, user } = useAuth();
  const [serverDataRaw, setServerDataRaw] = useState(null); // raw weeks/months from server
  const [usingServerData, setUsingServerData] = useState(false);
  const [range, setRange] = useState("weekly");
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [productRange, setProductRange] = useState("weekly");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setErr("");
      try {
        const res = await fetch(`${API}/orders`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error(`Failed to fetch orders: ${res.status}`);
        const data = await res.json();
        const items = Array.isArray(data?.orders) ? data.orders : data?.orders ?? [];
        setOrders(items);
        // fetch products (non-API path uses ORIGIN/products in other components)
        try {
          const origin = (process.env.REACT_APP_API_URL || "http://localhost:5000").replace(/\/$/, "");
          const pRes = await fetch(`${origin}/products`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          if (pRes.ok) {
            const pData = await pRes.json().catch(() => null);
            const list = Array.isArray(pData?.products) ? pData.products : Array.isArray(pData) ? pData : [];
            setProducts(list);
            if (!selectedProduct && list.length) {
              setSelectedProduct(list[0]._id || list[0].productId || list[0].id || "");
            }
          }
        } catch {
          // ignore product fetch errors
        }
      } catch (e) {
        setErr(e.message || String(e));
        setOrders([]);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token]);

  // Socket.IO: listen for real-time sales confirmations and append to orders list
  useEffect(() => {
    const origin = (process.env.REACT_APP_API_URL || "http://localhost:5000").replace(/\/$/, "");
    const socketUrl = origin.replace(/^http/, 'ws');
    let socket;
    try {
      socket = ioClient(origin, { transports: ['websocket'] });
      socket.on('connect', () => console.log('[sales-analytics] socket connected', socket.id));
      socket.on('sales:confirmed', (payload) => {
        try {
          // Convert payload to a minimal order-like object for local aggregation
          const faux = {
            _id: payload.orderId || `order_${Date.now()}`,
            status: 'Confirmed',
            createdAt: payload.timestamp || new Date().toISOString(),
            totalAmount: payload.amount || 0,
            items: payload.items || [],
          };
          setOrders((prev) => {
            // avoid duplicates
            if (prev.some((o) => String(o._id) === String(faux._id))) return prev;
            return [faux, ...prev];
          });
        } catch (e) {
          console.warn('Error handling sales:confirmed payload', e);
        }
      });
    } catch (e) {
      console.warn('Failed to connect socket for SalesAnalytics', e);
    }

      // If current user is an admin/finance role, also listen to admin-specific channel
      try {
        const role = String(user?.role || '').toLowerCase();
        if (role === 'admin' || role === 'finance manager' || role === 'finance_manager') {
          socket.on('sales:admin:confirmed', (payload) => {
            try {
              const faux = {
                _id: payload.orderId || `admin_order_${Date.now()}`,
                status: 'Confirmed',
                createdAt: payload.timestamp || new Date().toISOString(),
                totalAmount: payload.amount || 0,
                items: payload.items || [],
              };
              setOrders((prev) => {
                if (prev.some((o) => String(o._id) === String(faux._id))) return prev;
                return [faux, ...prev];
              });
            } catch (err) {
              console.warn('Error handling sales:admin:confirmed payload', err);
            }
          });
        }
      } catch (e) {}

    return () => {
      try {
        if (socket) socket.disconnect();
      } catch (e) {}
    };
  }, [token]);

  const aggregated = useMemo(() => {
    // if server data is present and user opted to use it, derive labels/values from server payload
    if (usingServerData && serverDataRaw) {
      if (range === 'weekly' && Array.isArray(serverDataRaw.weeks)) {
        const labels = serverDataRaw.weeks.map(w => formatWeekLabel(getWeekKey(w.weekStart)));
        const values = serverDataRaw.weeks.map(w => Number(w.totalSales || 0));
        return { labels, values };
      }
      if (range === 'monthly' && Array.isArray(serverDataRaw.months)) {
        const labels = serverDataRaw.months.map(m => getMonthKey(m.monthStart));
        const values = serverDataRaw.months.map(m => Number(m.totalSales || 0));
        return { labels, values };
      }
    }
    const map = new Map();
    for (const o of orders) {
      // Only include Confirmed orders (match server report behavior)
      if (o.status !== 'Confirmed') continue;
      const date = o.createdAt || o.updatedAt || o.createdAt;
      const amount = Number(o.totalAmount ?? o.total ?? o.paymentInfo?.amount ?? o.total) || 0;
      if (!date) continue;
      const key = range === "weekly" ? getWeekKey(date) : getMonthKey(date);
      map.set(key, (map.get(key) || 0) + amount);
    }

    if (range === "weekly") {
      const desired = weeks;
      const keys = generateLastWeekKeys(desired); // oldest->newest
      const labels = keys.map((k) => formatWeekLabel(k));
      const values = keys.map((k) => map.get(k) || 0);
      return { labels, values };
    }

    // monthly: generate fixed last-N months so missing months show as 0
    const desired = months;
    const keys = generateLastMonthKeys(desired); // oldest->newest
    const labels = keys;
    const values = keys.map((k) => map.get(k) || 0);
    return { labels, values };
  }, [orders, range, weeks, months]);

  // Auto-refresh server report when range or selected product changes while using server data
  useEffect(() => {
    if (usingServerData && token) {
      fetchServerReport({ range, productId: selectedProduct }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, selectedProduct]);

  // Fetch server aggregated report and store raw response
  const fetchServerReport = async ({ range: r = range, productId = selectedProduct } = {}) => {
    if (!token) {
      setErr('Missing auth token for server reports');
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const origin = (process.env.REACT_APP_API_URL || 'http://localhost:5000').replace(/\/$/, '');
      const base = `${origin}/api/reports`;
      if (r === 'weekly') {
        const q = `?weeks=${weeks}${productId ? `&productId=${productId}` : ''}`;
        const res = await fetch(`${base}/weekly${q}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(`Server report failed: ${res.status}`);
        const json = await res.json();
        if (!json.success) throw new Error(json.message || 'report failed');
        setServerDataRaw({ weeks: json.weeks || [] });
        setUsingServerData(true);
      } else {
        const q = `?months=${months}${productId ? `&productId=${productId}` : ''}`;
        const res = await fetch(`${base}/monthly${q}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(`Server report failed: ${res.status}`);
        const json = await res.json();
        if (!json.success) throw new Error(json.message || 'report failed');
        setServerDataRaw({ months: json.months || [] });
        setUsingServerData(true);
      }
    } catch (e) {
      setErr(e.message || String(e));
      setServerDataRaw(null);
      setUsingServerData(false);
    } finally {
      setLoading(false);
    }
  };

  const downloadCSV = (raw) => {
    if (!raw) return;
    let rows = [];
    if (raw.weeks) {
      rows.push(['weekStart','totalSales','unitsSold']);
      for (const w of raw.weeks) rows.push([w.weekStart, String(w.totalSales || 0), String(w.unitsSold || 0)]);
    } else if (raw.months) {
      rows.push(['monthStart','totalSales','unitsSold']);
      for (const m of raw.months) rows.push([m.monthStart, String(m.totalSales || 0), String(m.unitsSold || 0)]);
    } else return;

    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
    a.download = `sales-report-${range}-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const labels = aggregated.labels.length ? aggregated.labels : [];
  const values = aggregated.values.length ? aggregated.values : [];
  return (
    <div className="card">
      <div className="card-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3 className="heading-sm">Sales analytics</h3>
        <div style={{ display: "flex", gap: 8, alignItems: 'center' }}>
          <button className={`btn ${range === "weekly" ? "btn-primary" : ""}`} onClick={() => setRange("weekly")}>Weekly</button>
          <button className={`btn ${range === "monthly" ? "btn-primary" : ""}`} onClick={() => setRange("monthly")}>Monthly</button>

          {/* Server report controls */}
          <button
            className="btn btn-outline"
            onClick={() => fetchServerReport({ range })}
            disabled={!token || loading}
            title={token ? 'Fetch aggregated report from server' : 'Login to fetch server reports'}
          >
            Fetch server report
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => downloadCSV(serverDataRaw)}
            disabled={!serverDataRaw}
            title={serverDataRaw ? 'Download last fetched server report as CSV' : 'No server report to download'}
          >
            Download CSV
          </button>

          {usingServerData ? (
            <button className="btn btn-ghost" onClick={() => { setServerDataRaw(null); setUsingServerData(false); }} title="Revert to client-side aggregation">
              Use client data
            </button>
          ) : null}
        </div>
      </div>

      <div style={{ minHeight: 180, paddingTop: 8 }}>
        {loading ? (
          <div className="text-slate-500">Loading analytics…</div>
        ) : err ? (
          <div className="text-red-500">{err}</div>
        ) : values.length === 0 ? (
          <div className="text-slate-500">No sales data yet</div>
        ) : (
          <>
            <SimpleBarChart labels={labels} values={values} height={180} />
            <div style={{ marginTop: 8, display: "flex", gap: 12, flexWrap: "wrap" }}>
              {labels.map((lab, i) => (
                <div key={lab || i} style={{ minWidth: 120 }}>
                  <div className="text-xs text-slate-500">{lab}</div>
                  <div className="font-semibold">{formatCurrency(values[i] || 0)}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* PRODUCT-WISE ANALYTICS */}
      <div style={{ marginTop: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label className="label mb-0">Product</label>
            <select className="input" value={selectedProduct} onChange={(e) => setSelectedProduct(e.target.value)}>
              {products.length === 0 ? <option value="">(no products)</option> : products.map((p) => (
                <option key={p._id || p.productId || p.id} value={p._id || p.productId || p.id}>{p.name || p.productName || p.title || String(p._id || p.productId || p.id)}</option>
              ))}
            </select>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button className={`btn ${productRange === "weekly" ? "btn-primary" : ""}`} onClick={() => setProductRange("weekly")}>Weekly</button>
            <button className={`btn ${productRange === "monthly" ? "btn-primary" : ""}`} onClick={() => setProductRange("monthly")}>Monthly</button>
          </div>
        </div>

        <div style={{ marginTop: 8 }}>
          {(!selectedProduct || products.length === 0) ? (
            <div className="text-slate-500">Select a product to view sales</div>
          ) : (
            (() => {
              // compute product-level aggregation here
              const map = new Map();
              for (const o of orders) {
                const items = Array.isArray(o.items) ? o.items : [];
                const amount = items.reduce((sum, it) => {
                  const pid = it.productId || it._id || it.product?._id;
                  if (!pid) return sum;
                  if (String(pid) === String(selectedProduct)) {
                    const itemAmount = Number(it.price || it.total || 0) * Number(it.quantity || 1);
                    return sum + (Number(itemAmount) || 0);
                  }
                  return sum;
                }, 0);
                if (amount <= 0) continue;
                const date = o.createdAt || o.updatedAt || o.createdAt;
                const key = productRange === "weekly" ? getWeekKey(date) : getMonthKey(date);
                map.set(key, (map.get(key) || 0) + amount);
              }

              let keys = [];
              if (productRange === "weekly") keys = generateLastWeekKeys(weeks);
              else keys = generateLastMonthKeys(months);

              const pLabels = keys.map((k) => (productRange === "weekly" ? formatWeekLabel(k) : k));
              const pValues = keys.map((k) => map.get(k) || 0);

              if (pValues.every((v) => v === 0)) {
                return <div className="text-slate-500">No product sales data yet</div>;
              }

              return (
                <>
                  <SimpleBarChart labels={pLabels} values={pValues} height={160} />
                  <div style={{ marginTop: 8, display: "flex", gap: 12, flexWrap: "wrap" }}>
                    {pLabels.map((lab, i) => (
                      <div key={lab || i} style={{ minWidth: 120 }}>
                        <div className="text-xs text-slate-500">{lab}</div>
                        <div className="font-semibold">{formatCurrency(pValues[i] || 0)}</div>
                      </div>
                    ))}
                  </div>
                </>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}
