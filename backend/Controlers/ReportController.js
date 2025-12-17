const Order = require('../Model/orderModel');
const mongoose = require('mongoose');

// Helper: returns ISO week-year key and month key
function getWeekStart(date) {
  const d = new Date(date);
  // Monday as first day
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  d.setUTCHours(0,0,0,0);
  return d;
}

const weeklyReport = async (req, res) => {
  try {
    const weeks = parseInt(req.query.weeks) || 10; // default 10
    const productId = req.query.productId;

    // Compute start date for N weeks back
    const now = new Date();
    const start = getWeekStart(new Date(now.getTime() - (weeks - 1) * 7 * 24 * 60 * 60 * 1000));

  // Only count orders that are Confirmed (exclude Pending and Delivered if requested)
  // Use either createdAt OR updatedAt (confirmation time). Many orders are created earlier
  // and later marked Confirmed; using updatedAt ensures confirmations show up in the
  // period when they were confirmed.
  const match = {
    status: { $in: ['Confirmed'] },
    $or: [
      { createdAt: { $gte: start } },
      { updatedAt: { $gte: start } }
    ]
  };
    if (productId) {
      match['items.productId'] = new mongoose.Types.ObjectId(productId);
    }

    // Group by ISO week year and ISO week number. Use an "effectiveDate" which is
    // updatedAt when that falls inside the reporting window (confirmation time),
    // otherwise fall back to createdAt. This ensures orders confirmed this week are
    // attributed to the current week even if they were created earlier.
    const pipeline = [
      { $match: match },
      // compute effectiveDate for grouping (prefer updatedAt if it is recent)
      {
        $addFields: {
          effectiveDate: {
            $cond: [ { $gte: [ '$updatedAt', start ] }, '$updatedAt', '$createdAt' ]
          }
        }
      },
      { $unwind: '$items' },
  ...(productId ? [{ $match: { 'items.productId': new mongoose.Types.ObjectId(productId) } }] : []),
      {
        $group: {
          _id: {
            isoYear: { $isoWeekYear: '$effectiveDate' },
            isoWeek: { $isoWeek: '$effectiveDate' }
          },
          totalSales: { $sum: { $multiply: [ { $ifNull: ['$items.price', 0] }, { $ifNull: ['$items.quantity', 1] } ] } },
          unitsSold: { $sum: { $ifNull: ['$items.quantity', 1] } }
        }
      },
      { $sort: { '_id.isoYear': 1, '_id.isoWeek': 1 } }
    ];

    const rows = await Order.aggregate(pipeline).allowDiskUse(true);

    // Fill last N weeks with zeros if missing
    // Map results by isoYear-week for easy lookup
    const resultMap = new Map();
    rows.forEach(r => {
      const y = r._id?.isoYear;
      const w = r._id?.isoWeek;
      if (typeof y !== 'number' || typeof w !== 'number') return;
      const key = `${y}-W${w}`;
      resultMap.set(key, { totalSales: r.totalSales, unitsSold: r.unitsSold });
    });

    // Helper to compute Monday date of an ISO week
    function isoWeekStart(isoYear, isoWeek) {
      const jan4 = new Date(Date.UTC(isoYear, 0, 4));
      const day = jan4.getUTCDay() || 7; // 1..7
      const mondayOfWeek1 = new Date(Date.UTC(isoYear, 0, 4 - (day - 1)));
      const monday = new Date(mondayOfWeek1.getTime() + (isoWeek - 1) * 7 * 24 * 60 * 60 * 1000);
      return monday;
    }

    let output = [];
    for (let i = 0; i < weeks; i++) {
      const wkDate = new Date(start.getTime() + i * 7 * 24 * 60 * 60 * 1000);
      // compute isoYear and isoWeek for this Monday
      // derive from the date's Thursday method
      const d = new Date(wkDate);
      d.setUTCHours(0,0,0,0);
      const thursday = new Date(d);
      thursday.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
      const isoYear = thursday.getUTCFullYear();
      const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
      const weekNo = Math.floor((thursday - firstThursday) / (7 * 24 * 60 * 60 * 1000)) + 1;
      const key = `${isoYear}-W${weekNo}`;
      const v = resultMap.get(key) || { totalSales: 0, unitsSold: 0 };
      const weekStart = isoWeekStart(isoYear, weekNo);
      output.push({ weekStart, totalSales: v.totalSales, unitsSold: v.unitsSold });
    }

    // --- Include paid customer payments that are not already counted by Confirmed orders ---
    try {
      const Payment = require('../Model/paymentModel');
      // collect orderIds already counted to avoid double-counting
      const countedOrderIds = new Set();
      rows.forEach(r => { if (r._id && r._id.isoYear && r._id.isoWeek && r._id._orderIds) { /* no-op */ } });
      // Build a set of confirmed order ids by querying orders in the date window
      const confirmedOrders = await Order.find({ status: 'Confirmed', $or: [ { createdAt: { $gte: start } }, { updatedAt: { $gte: start } } ] }, { _id: 1 }).lean();
      confirmedOrders.forEach(o => countedOrderIds.add(String(o._id)));

      const payments = await Payment.find({ paymentStatus: 'paid', method: 'stripe', $or: [ { createdAt: { $gte: start } }, { updatedAt: { $gte: start } } ] }).sort({ createdAt: -1 }).lean();

      // helper to compute isoYear/week for a date (same logic as above)
      function isoYearWeekForDate(d) {
        const date = new Date(d);
        date.setUTCHours(0,0,0,0);
        const thursday = new Date(date);
        thursday.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
        const isoYear = thursday.getUTCFullYear();
        const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
        const weekNo = Math.floor((thursday - firstThursday) / (7 * 24 * 60 * 60 * 1000)) + 1;
        return { isoYear, weekNo };
      }

  for (const p of payments) {
        try {
          if (p.orderId && countedOrderIds.has(String(p.orderId))) continue; // already in confirmed orders

          // determine items for this payment: prefer linked order items, else pendingOrder in metadata
          let items = [];
          if (p.orderId) {
            try {
              const ord = await Order.findById(p.orderId).lean();
              if (ord && Array.isArray(ord.items)) items = ord.items;
            } catch (e) {
              // fallback
            }
          }

          if (!items.length && p.metadata && p.metadata.pendingOrder) {
            try {
              const pending = typeof p.metadata.pendingOrder === 'string' ? JSON.parse(p.metadata.pendingOrder) : p.metadata.pendingOrder;
              if (pending && Array.isArray(pending.items)) items = pending.items;
            } catch (e) {
              // ignore
            }
          }

          // if still no items, fallback to using payment.amount to attribute a single unit
          let amount = 0;
          let units = 0;
          if (items.length) {
            for (const it of items) {
              const price = Number(it.price || it.unitPrice || 0) || 0;
              const qty = Number(it.quantity || it.qty || 1) || 1;
              amount += price * qty;
              units += qty;
            }
          } else {
            // payment.amount may be in minor units (cents). If value seems large, divide by 100.
            const raw = Number(p.amount || p.total || p.price || 0) || 0;
            amount = raw > 100000 ? raw / 100 : raw; // heuristic
            units = 1;
          }

          // decide effective date for grouping
          const eff = (p.updatedAt && new Date(p.updatedAt) >= start) ? new Date(p.updatedAt) : new Date(p.createdAt || Date.now());
          const { isoYear, weekNo } = isoYearWeekForDate(eff);
          const key = `${isoYear}-W${weekNo}`;
          const existing = resultMap.get(key) || { totalSales: 0, unitsSold: 0 };
          existing.totalSales = (existing.totalSales || 0) + amount;
          existing.unitsSold = (existing.unitsSold || 0) + units;
          resultMap.set(key, existing);
        } catch (err) {
          console.warn('Failed to include payment in report:', err);
        }
      }
    } catch (err) {
      console.warn('Failed to merge payments into weekly report:', err);
    }

    // Rebuild output array from updated resultMap to ensure merged payments are present
    output = [];
    for (let i = 0; i < weeks; i++) {
      const wkDate = new Date(start.getTime() + i * 7 * 24 * 60 * 60 * 1000);
      const d = new Date(wkDate);
      d.setUTCHours(0,0,0,0);
      const thursday = new Date(d);
      thursday.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
      const isoYear = thursday.getUTCFullYear();
      const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
      const weekNo = Math.floor((thursday - firstThursday) / (7 * 24 * 60 * 60 * 1000)) + 1;
      const key = `${isoYear}-W${weekNo}`;
      const v = resultMap.get(key) || { totalSales: 0, unitsSold: 0 };
      const weekStart = isoWeekStart(isoYear, weekNo);
      output.push({ weekStart, totalSales: v.totalSales, unitsSold: v.unitsSold });
    }

    res.json({ success: true, weeks: output });
  } catch (err) {
    console.error('weeklyReport error', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

const monthlyReport = async (req, res) => {
  try {
    const months = parseInt(req.query.months) || 5; // default 5
    const productId = req.query.productId;

    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));

  // Only count orders that are Confirmed (exclude Pending and Delivered if requested)
  // Use updatedAt for confirmation time when appropriate so recently confirmed
  // orders appear in the current month even if created earlier.
  const match = {
    status: { $in: ['Confirmed'] },
    $or: [
      { createdAt: { $gte: start } },
      { updatedAt: { $gte: start } }
    ]
  };
    if (productId) {
      match['items.productId'] = new mongoose.Types.ObjectId(productId);
    }

    const pipeline = [
      { $match: match },
      {
        $addFields: {
          effectiveDate: {
            $cond: [ { $gte: [ '$updatedAt', start ] }, '$updatedAt', '$createdAt' ]
          }
        }
      },
      { $unwind: '$items' },
  ...(productId ? [{ $match: { 'items.productId': new mongoose.Types.ObjectId(productId) } }] : []),
      {
        $group: {
          _id: { year: { $year: '$effectiveDate' }, month: { $month: '$effectiveDate' } },
          totalSales: { $sum: { $multiply: [ { $ifNull: ['$items.price', 0] }, { $ifNull: ['$items.quantity', 1] } ] } },
          unitsSold: { $sum: { $ifNull: ['$items.quantity', 1] } }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ];

    const rows = await Order.aggregate(pipeline).allowDiskUse(true);

    const resultMap = new Map();
    rows.forEach(r => {
      const key = `${r._id.year}-${String(r._id.month).padStart(2,'0')}`;
      resultMap.set(key, { totalSales: r.totalSales, unitsSold: r.unitsSold });
    });

    let output = [];
    for (let i = 0; i < months; i++) {
      const dt = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}`;
      const v = resultMap.get(key) || { totalSales: 0, unitsSold: 0 };
      output.push({ monthStart: dt, totalSales: v.totalSales, unitsSold: v.unitsSold });
    }

    // --- Include paid customer payments not already in confirmed orders (monthly) ---
    try {
      const Payment = require('../Model/paymentModel');
      const countedOrderIds = new Set();
      const confirmedOrders = await Order.find({ status: 'Confirmed', $or: [ { createdAt: { $gte: start } }, { updatedAt: { $gte: start } } ] }, { _id: 1 }).lean();
      confirmedOrders.forEach(o => countedOrderIds.add(String(o._id)));

      const payments = await Payment.find({ paymentStatus: 'paid', method: 'stripe', $or: [ { createdAt: { $gte: start } }, { updatedAt: { $gte: start } } ] }).sort({ createdAt: -1 }).lean();

      function isoYearMonthForDate(d) {
        const date = new Date(d);
        return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
      }

      for (const p of payments) {
        try {
          if (p.orderId && countedOrderIds.has(String(p.orderId))) continue;
          let items = [];
          if (p.orderId) {
            try { const ord = await Order.findById(p.orderId).lean(); if (ord && Array.isArray(ord.items)) items = ord.items; } catch (e) {}
          }
          if (!items.length && p.metadata && p.metadata.pendingOrder) {
            try { const pending = typeof p.metadata.pendingOrder === 'string' ? JSON.parse(p.metadata.pendingOrder) : p.metadata.pendingOrder; if (pending && Array.isArray(pending.items)) items = pending.items; } catch (e) {}
          }

          let amount = 0; let units = 0;
          if (items.length) {
            for (const it of items) { const price = Number(it.price || it.unitPrice || 0) || 0; const qty = Number(it.quantity || it.qty || 1) || 1; amount += price * qty; units += qty; }
          } else { const raw = Number(p.amount || p.total || p.price || 0) || 0; amount = raw > 100000 ? raw / 100 : raw; units = 1; }

          const eff = (p.updatedAt && new Date(p.updatedAt) >= start) ? new Date(p.updatedAt) : new Date(p.createdAt || Date.now());
          const { year, month } = isoYearMonthForDate(eff);
          const key = `${year}-${String(month).padStart(2,'0')}`;
          const existing = resultMap.get(key) || { totalSales: 0, unitsSold: 0 };
          existing.totalSales = (existing.totalSales || 0) + amount;
          existing.unitsSold = (existing.unitsSold || 0) + units;
          resultMap.set(key, existing);
        } catch (err) {
          console.warn('Failed to include payment in monthly report:', err);
        }
      }
    } catch (err) {
      console.warn('Failed to merge payments into monthly report:', err);
    }

    // Rebuild monthly output from updated resultMap so merged payments are included
    output = [];
    for (let i = 0; i < months; i++) {
      const dt = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}`;
      const v = resultMap.get(key) || { totalSales: 0, unitsSold: 0 };
      output.push({ monthStart: dt, totalSales: v.totalSales, unitsSold: v.unitsSold });
    }

    res.json({ success: true, months: output });
  } catch (err) {
    console.error('monthlyReport error', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/reports/realtime
// Returns a quick snapshot of recent customer-paid payments and simple totals
const realtimeReport = async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const Payment = require('../Model/paymentModel');
    const Order = require('../Model/orderModel');

    // Only customer payments: exclude supplier payments (where supplierId is present)
    const payments = await Payment.find({
      paymentStatus: 'paid',
      $and: [
        { $or: [{ createdAt: { $gte: since } }, { updatedAt: { $gte: since } }] },
        { $or: [{ supplierId: { $exists: false } }, { supplierId: null }] }
      ]
    })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();

    // Collect orderIds to fetch items for unitsSold counting
    const orderIds = payments.filter(p => p.orderId).map(p => p.orderId);
    const orders = orderIds.length ? await Order.find({ _id: { $in: orderIds } }).lean() : [];
    const orderMap = new Map(orders.map(o => [String(o._id), o]));

    let totalSales = 0;
    let unitsSold = 0;

    const recent = [];
    for (const p of payments) {
      const entry = {
        id: p._id,
        paymentId: p.paymentId,
        orderId: p.orderId || null,
        amount: p.amount || 0,
        currency: p.currency || 'lkr',
        method: p.method,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };

      totalSales += Number(entry.amount || 0);

      // count units: prefer linked order items, otherwise try pendingOrder metadata
      let qty = 0;
      if (entry.orderId && orderMap.has(String(entry.orderId))) {
        const ord = orderMap.get(String(entry.orderId));
        const items = Array.isArray(ord.items) ? ord.items : [];
        qty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      } else if (p.metadata && p.metadata.pendingOrder) {
        try {
          const pend = typeof p.metadata.pendingOrder === 'string' ? JSON.parse(p.metadata.pendingOrder) : p.metadata.pendingOrder;
          if (pend && Array.isArray(pend.items)) {
            qty = pend.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
          }
        } catch (e) {
          // ignore parse errors
        }
      }

      unitsSold += qty;
      entry.units = qty;
      recent.push(entry);
    }

    return res.json({ success: true, since: since.toISOString(), days, totalSales, unitsSold, recent });
  } catch (err) {
    console.error('realtimeReport error', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  weeklyReport,
  monthlyReport,
  realtimeReport,
};
