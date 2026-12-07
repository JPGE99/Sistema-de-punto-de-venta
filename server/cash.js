// Registra cobros y consulta ventas, precios históricos y actividad del personal.

import { settlement } from '../settlement.js';
import { all, get, run, tx } from './database.js';
import { permit } from './auth.js';
import { check, fail } from './validation.js';
import { openOrder, orderItems } from './orders.js';

// ============================================================
// COBROS Y REPORTES
// ============================================================

export function registerCashRoutes(app) {
  // Se registran los pagos y se cierra la cuenta en una sola transacción.
  app.post('/api/orders/:id/pay', permit('cajero'), (req, res) =>
    res.json(
      tx(() => {
        const current = get('SELECT * FROM orders WHERE id=?', req.params.id);
        if (current?.status === 'paid') fail(409, 'La cuenta ya está cobrada.');
        const order = openOrder(req.params.id);
        const items = orderItems(order.id);
        check(
          items.length && items.every((i) => i.state !== 'draft'),
          'Envía todos los productos a cocina antes de cobrar.',
        );
        const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
        const payments = req.body?.payments;
        const money = (value) =>
          Number.isSafeInteger(value) && value >= 0 && value <= 100000000;
        check(
          Array.isArray(payments) &&
            payments.length > 0 &&
            payments.length <= 20 &&
            payments.every(
              (p) =>
                p &&
                ['efectivo', 'tarjeta', 'transferencia'].includes(p.method) &&
                money(p.amount) &&
                p.amount > 0 &&
                money(p.tip),
            ),
          'Pagos inválidos.',
        );
        const { covered, change, tip } = settlement(payments, total);
        check(
          covered,
          'Cubre el total. Solo el efectivo puede generar cambio.',
        );
        const netPayments = payments.filter((p) => p.method !== 'efectivo');
        const cash = payments.filter((p) => p.method === 'efectivo');
        if (cash.length)
          netPayments.push({
            method: 'efectivo',
            amount: cash.reduce((sum, p) => sum + p.amount, 0) - change,
            tip: cash.reduce((sum, p) => sum + p.tip, 0),
          });
        for (const p of netPayments)
          run(
            'INSERT INTO payments(order_id,method,amount,tip) VALUES(?,?,?,?)',
            order.id,
            p.method,
            p.amount,
            p.tip,
          );
        run(
          "UPDATE orders SET status='paid',paid_at=CURRENT_TIMESTAMP,paid_by=?,cash_change=? WHERE id=?",
          req.user.id,
          change,
          order.id,
        );
        return { id: order.id, total, tip, change };
      }),
    ),
  );
  app.get('/api/reports', permit('cajero'), reportSales);
}

// Los filtros de cobro se aplican a las cuentas de las consultas de ventas.
function reportSales(req, res) {
  const { from, to } = req.query;
  const date = (value) =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
  check(date(from) && date(to) && from < to, 'Rango de fechas inválido.');
  const bounds = [
    from.slice(0, 19).replace('T', ' '),
    to.slice(0, 19).replace('T', ' '),
  ];
  const { seller, method, product } = req.query;
  const id = (value) =>
    typeof value === 'string' &&
    /^[1-9][0-9]*$/.test(value) &&
    Number.isSafeInteger(Number(value));
  check(seller === undefined || id(seller), 'Usuario inválido.');
  check(
    method === undefined ||
      ['efectivo', 'tarjeta', 'transferencia'].includes(method),
    'Método inválido.',
  );
  check(product === undefined || id(product), 'Platillo inválido.');
  if (seller !== undefined && req.user.role !== 'admin')
    fail(403, 'Solo Admin puede filtrar por cajero.');
  const conditions = ["o.status='paid'", 'o.paid_at>=?', 'o.paid_at<?'];
  if (seller !== undefined) {
    conditions.push('o.paid_by=?');
    bounds.push(Number(seller));
  }
  if (method !== undefined) {
    conditions.push(
      'EXISTS(SELECT 1 FROM payments f WHERE f.order_id=o.id AND f.method=?)',
    );
    bounds.push(method);
  }
  if (product !== undefined) {
    conditions.push(
      'EXISTS(SELECT 1 FROM items f WHERE f.order_id=o.id AND f.product_id=?)',
    );
    bounds.push(Number(product));
  }
  const range = conditions.join(' AND ');
  const methods = all(
    `
      SELECT method, SUM(amount) AS sales, SUM(tip) AS tips
      FROM orders o
      JOIN payments p ON p.order_id = o.id
      WHERE ${range}
      GROUP BY method
    `,
    ...bounds,
  );
  const tickets = all(
    `
      SELECT o.id, o.paid_at, o.guests, o.cash_change, t.name,
             SUM(p.amount) AS sales, SUM(p.tip) AS tips
      FROM orders o
      JOIN payments p ON p.order_id = o.id
      JOIN dining_tables t ON t.id = o.table_id
      WHERE ${range}
      GROUP BY o.id
      ORDER BY o.paid_at DESC, o.id DESC
    `,
    ...bounds,
  );
  const summary = tickets.reduce(
    (totals, t) => ({
      orders: totals.orders + 1,
      sales: totals.sales + t.sales,
      tips: totals.tips + t.tips,
      guests: totals.guests + (t.guests ?? 0),
      unknownGuests: totals.unknownGuests + Number(t.guests === null),
    }),
    { orders: 0, sales: 0, tips: 0, guests: 0, unknownGuests: 0 },
  );
  const productCondition = product === undefined ? '' : ' AND p.id=?';
  const productArgs = product === undefined ? [] : [Number(product)];
  // Conserva los importes anteriores al historial agrupando por versión y precio.
  const sold = `
    SELECT i.product_id, i.price_version_id, i.price,
           SUM(i.quantity) AS quantity, SUM(i.price * i.quantity) AS sales,
           MIN(o.paid_at) AS first_sale, MAX(o.paid_at) AS last_sale
    FROM items i
    JOIN orders o ON o.id = i.order_id
    WHERE ${range}
    GROUP BY i.product_id, i.price_version_id, i.price
  `;
  const products = all(
    `WITH sold AS (${sold})
  SELECT p.id,p.name,COALESCE(SUM(s.quantity),0) AS quantity,COALESCE(SUM(s.sales),0) AS sales
  FROM products p LEFT JOIN sold s ON s.product_id=p.id WHERE 1=1${productCondition}
  GROUP BY p.id ORDER BY sales DESC,p.name,p.id`,
    ...bounds,
    ...productArgs,
  );
  const prices = all(
    `WITH sold AS (${sold})
  SELECT p.id AS product_id,p.name,v.id AS version_id,v.price AS unit_price,v.valid_from,v.valid_to,
    COALESCE(s.quantity,0) AS quantity,COALESCE(s.sales,0) AS sales,s.first_sale,s.last_sale
  FROM product_prices v JOIN products p ON p.id=v.product_id LEFT JOIN sold s ON s.price_version_id=v.id
    WHERE (s.price_version_id IS NOT NULL OR ((v.valid_from IS NULL OR v.valid_from<?)
    AND (v.valid_to IS NULL OR v.valid_to>?)))${productCondition}
  UNION ALL
  SELECT p.id,p.name,NULL,s.price,NULL,NULL,s.quantity,s.sales,s.first_sale,s.last_sale
  FROM sold s JOIN products p ON p.id=s.product_id WHERE s.price_version_id IS NULL${productCondition}
  ORDER BY name,product_id,valid_from,version_id,unit_price`,
    ...bounds,
    to,
    from,
    ...productArgs,
    ...productArgs,
  ).map(({ unit_price, ...row }) => ({ ...row, price: unit_price }));
  const options = {
    products: all('SELECT id,name FROM products ORDER BY name,id'),
  };
  const result = { summary, methods, tickets, products, prices, options };
  if (req.user.role === 'admin') {
    options.sellers = all(
      "SELECT id,name,username FROM users WHERE role IN ('admin','cajero') ORDER BY name,id",
    );
    const opened = all(
      `SELECT o.id,o.created_at,o.status,t.name AS table_name,u.username,u.name,u.role
    FROM orders o JOIN dining_tables t ON t.id=o.table_id JOIN users u ON u.id=o.user_id
    WHERE o.created_at>=? AND o.created_at<? ORDER BY o.created_at DESC,o.id DESC`,
      ...bounds.slice(0, 2),
    );
    const openedBy = all(
      `SELECT u.username,u.name,u.role,COUNT(*) AS orders
    FROM orders o JOIN users u ON u.id=o.user_id
    WHERE o.created_at>=? AND o.created_at<? GROUP BY u.id ORDER BY orders DESC,u.username`,
      ...bounds.slice(0, 2),
    );
    const paidBy = all(
      `SELECT u.username,u.name,u.role,COUNT(DISTINCT o.id) AS orders,
    SUM(p.amount) AS sales,SUM(p.tip) AS tips FROM orders o JOIN payments p ON p.order_id=o.id
    LEFT JOIN users u ON u.id=o.paid_by WHERE ${range} GROUP BY u.id ORDER BY sales DESC,u.username`,
      ...bounds,
    );
    const attribution = all(
      `SELECT o.id,opener.username AS opened_by,cashier.username AS paid_by
    FROM orders o JOIN users opener ON opener.id=o.user_id
    LEFT JOIN users cashier ON cashier.id=o.paid_by WHERE ${range}`,
      ...bounds,
    );
    const actors = new Map(attribution.map(({ id, ...users }) => [id, users]));
    result.tickets = tickets.map((ticket) => ({
      ...ticket,
      ...actors.get(ticket.id),
    }));
    result.activity = { opened, openedBy, paidBy };
  }
  res.json(result);
}
