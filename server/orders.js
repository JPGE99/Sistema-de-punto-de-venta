// Gestiona mesas, cuentas y partidas antes de su cobro.

import { all, get, run, tx } from './database.js';
import { permit } from './auth.js';
import { check, fail } from './validation.js';

// ============================================================
// CONSULTAS DE CUENTAS
// ============================================================

export const openOrder = (id) => {
  const order = get("SELECT * FROM orders WHERE id=? AND status='open'", id);
  if (!order) fail(409, 'La cuenta ya no está abierta.');
  return order;
};
export const orderItems = (id) =>
  all('SELECT * FROM items WHERE order_id=? ORDER BY id', id).map((item) => ({
    ...item,
    modifiers: JSON.parse(item.modifiers),
  }));

export function registerTableRoutes(app) {
  // La consulta deriva el estado de cada mesa a partir de su cuenta y sus partidas.
  app.get('/api/tables', permit('mesero', 'cajero'), (req, res) =>
    res.json(
      all(`
        SELECT t.*, o.id AS order_id, o.table_id AS primary_table_id,
               o.status AS order_status, o.guests,
               COALESCE(SUM(i.price * i.quantity), 0) AS total,
               CASE
                 WHEN o.id IS NULL THEN 'free'
                 WHEN o.status = 'paid' AND SUM(i.state = 'served') = COUNT(i.id) THEN 'cleaning'
                 WHEN COUNT(i.id) = 0 THEN 'assigned'
                 WHEN SUM(i.state = 'draft') > 0 THEN 'pending'
                 WHEN SUM(i.state = 'served') = COUNT(i.id) THEN 'delivered'
                 ELSE 'placed'
               END AS state
        FROM dining_tables t
        LEFT JOIN active_table_accounts a ON a.table_id = t.id
        LEFT JOIN orders o ON o.id = a.order_id
        LEFT JOIN items i ON i.order_id = o.id
        GROUP BY t.id
        ORDER BY t.id
      `),
    ),
  );
}

// ============================================================
// APERTURA, PARTIDAS Y ENVÍO A COCINA
// ============================================================

export function registerOrderRoutes(app) {
  // La mesa principal y las adicionales se asignan en una sola transacción.
  app.post('/api/tables/:id/open', permit('mesero'), (req, res) =>
    res.json(
      tx(() => {
        const table = get(
          'SELECT id,seats FROM dining_tables WHERE id=?',
          req.params.id,
        );
        if (!table) fail(404, 'Mesa inexistente.');
        const { guests, extraTableIds = [] } = req.body || {};
        check(
          Number.isInteger(guests) && guests > 0,
          'Indica el número de clientes.',
        );
        check(
          Array.isArray(extraTableIds) &&
            extraTableIds.every(
              (id) => Number.isSafeInteger(id) && id !== table.id,
            ) &&
            new Set(extraTableIds).size === extraTableIds.length,
          'Selección de mesas inválida.',
        );
        let capacity = 0;
        for (const id of [table.id, ...extraTableIds]) {
          const selected = get(
            'SELECT seats FROM dining_tables WHERE id=?',
            id,
          );
          if (
            !selected ||
            get(
              'SELECT order_id FROM active_table_accounts WHERE table_id=?',
              id,
            )
          )
            fail(409, 'Una de las mesas ya no está disponible.');
          capacity += selected.seats;
        }
        check(guests <= capacity, 'La capacidad de las mesas es insuficiente.');
        const id = Number(
          run(
            'INSERT INTO orders(table_id,user_id,guests) VALUES(?,?,?)',
            table.id,
            req.user.id,
            guests,
          ).lastInsertRowid,
        );
        for (const tableId of extraTableIds)
          run('INSERT INTO order_extra_tables VALUES(?,?)', id, tableId);
        return { id };
      }),
    ),
  );
  app.post('/api/orders/:id/clean', permit('mesero'), (req, res) =>
    res.json(
      tx(() => {
        const changed = run(
          `UPDATE orders SET cleaned_at=CURRENT_TIMESTAMP WHERE id=? AND status='paid' AND cleaned_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM items WHERE order_id=orders.id AND state<>'served')`,
          req.params.id,
        );
        if (!changed.changes)
          fail(
            409,
            'La cuenta debe estar cobrada y entregada antes de marcar la limpieza.',
          );
        return {};
      }),
    ),
  );
  app.get('/api/orders/:id', permit('mesero', 'cajero'), (req, res) => {
    const order = get('SELECT * FROM orders WHERE id=?', req.params.id);
    if (!order) fail(404, 'Cuenta inexistente.');
    res.json({ ...order, items: orderItems(order.id) });
  });
  // La partida conserva el precio y la versión vigentes al agregar el producto.
  app.post('/api/orders/:id/items', permit('mesero'), (req, res) =>
    res.json(
      tx(() => {
        const order = openOrder(req.params.id);
        const { productId, quantity, modifiers, note } = req.body || {};
        check(Number.isInteger(productId), 'Producto inválido.');
        const product = get(
          'SELECT * FROM products WHERE active=1 AND id=?',
          productId,
        );
        check(
          product &&
            Number.isInteger(quantity) &&
            quantity >= 1 &&
            quantity <= 99,
          'Producto o cantidad inválidos.',
        );
        const options = JSON.parse(product.modifiers);
        check(
          Array.isArray(modifiers) &&
            modifiers.every((m) => options.includes(m)) &&
            typeof note === 'string' &&
            note.length <= 300,
          'Modificadores o nota inválidos.',
        );
        let version = get(
          'SELECT id,price FROM product_prices WHERE product_id=? AND valid_to IS NULL',
          product.id,
        );
        if (!version || version.price !== product.price) {
          // Compatibilidad con catálogos editados directamente en SQLite.
          const now = priceTime();
          run(
            'UPDATE product_prices SET valid_to=? WHERE product_id=? AND valid_to IS NULL',
            now,
            product.id,
          );
          version = {
            id: Number(
              run(
                'INSERT INTO product_prices(product_id,price,valid_from) VALUES(?,?,?)',
                product.id,
                product.price,
                now,
              ).lastInsertRowid,
            ),
          };
        }
        run(
          'INSERT INTO items(order_id,product_id,name,price,quantity,modifiers,note,price_version_id) VALUES(?,?,?,?,?,?,?,?)',
          order.id,
          product.id,
          product.name,
          product.price,
          quantity,
          JSON.stringify([...new Set(modifiers)]),
          note.trim(),
          version.id,
        );
        return { items: orderItems(order.id) };
      }),
    ),
  );
  app.delete('/api/orders/:id/items/:item', permit('mesero'), (req, res) =>
    res.json(
      tx(() => {
        const order = openOrder(req.params.id);
        if (
          !run(
            "DELETE FROM items WHERE id=? AND order_id=? AND state='draft'",
            req.params.item,
            order.id,
          ).changes
        )
          fail(409, 'Solo puedes quitar líneas pendientes de envío.');
        return { items: orderItems(order.id) };
      }),
    ),
  );
  app.delete('/api/orders/:id', permit('mesero'), (req, res) =>
    res.json(
      tx(() => {
        const order = openOrder(req.params.id);
        if (get('SELECT id FROM items WHERE order_id=?', order.id))
          fail(409, 'La cuenta debe estar vacía.');
        run('DELETE FROM orders WHERE id=?', order.id);
        return {};
      }),
    ),
  );
  // Solo las partidas en borrador pasan a la cola de cocina.
  app.post('/api/orders/:id/send', permit('mesero'), (req, res) =>
    res.json(
      tx(() => {
        const order = openOrder(req.params.id);
        run(
          "UPDATE items SET state='queued',sent_at=CURRENT_TIMESTAMP,sent_by=? WHERE order_id=? AND state='draft'",
          req.user.id,
          order.id,
        );
        return { items: orderItems(order.id) };
      }),
    ),
  );
}
