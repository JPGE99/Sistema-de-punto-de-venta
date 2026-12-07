// Gestiona la cola de cocina, los pedidos listos y los colores del personal.

import { all, run } from './database.js';
import { permit } from './auth.js';
import { check, fail } from './validation.js';

// ============================================================
// IDENTIFICACIÓN DEL PERSONAL
// ============================================================

const staffColors = [
  '#236946',
  '#245a8d',
  '#7e3f83',
  '#9a4a23',
  '#8c3f51',
  '#375d69',
  '#53458c',
  '#61651e',
];
const staffColor = (user) =>
  user.color || staffColors[(user.id - 1) % staffColors.length];

// ============================================================
// RUTAS DE COCINA Y ENTREGA
// ============================================================

export function registerKitchenRoutes(app) {
  app.get('/api/kitchen', permit('cocina'), (req, res) => {
    res.json(
      all(`
        SELECT i.*, t.name AS table_name
        FROM items i
        JOIN orders o ON o.id = i.order_id
        JOIN dining_tables t ON t.id = o.table_id
        WHERE i.state IN ('queued', 'preparing', 'ready')
        ORDER BY i.sent_at, i.id
      `).map((item) => ({
        ...item,
        modifiers: JSON.parse(item.modifiers),
      })),
    );
  });
  app.get('/api/ready', permit('mesero', 'cocina'), (req, res) => {
    const items =
      all(`SELECT i.id,i.order_id,i.name,i.quantity,u.id AS sender_id,u.name AS sender,
    u.color,t.name AS table_name FROM items i JOIN orders o ON o.id=i.order_id
    JOIN dining_tables t ON t.id=o.table_id JOIN users u ON u.id=COALESCE(i.sent_by,o.user_id)
    WHERE i.state='ready' AND NOT EXISTS(
      SELECT 1 FROM items pending WHERE pending.order_id=i.order_id AND pending.state IN ('draft','queued','preparing')
    ) ORDER BY i.sent_at,i.id`);
    res.json(
      items.map((item) => ({
        ...item,
        color: staffColor({ id: item.sender_id, color: item.color }),
      })),
    );
  });
  app.get('/api/staff-colors', permit(), (req, res) =>
    res.json(
      all(
        "SELECT id,name,username,color FROM users WHERE role IN ('admin','mesero') ORDER BY name,id",
      ).map((user) => ({ ...user, color: staffColor(user) })),
    ),
  );
  app.patch('/api/staff-colors/:id', permit(), (req, res) => {
    const color = req.body?.color;
    check(
      typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color),
      'Color inválido.',
    );
    if (
      !run(
        "UPDATE users SET color=? WHERE id=? AND role IN ('admin','mesero')",
        color,
        req.params.id,
      ).changes
    )
      fail(404, 'Usuario inexistente.');
    res.json({});
  });
  // Cada rol tiene transiciones permitidas según el estado actual de la partida.
  app.post('/api/items/:id/state', permit('cocina', 'mesero'), (req, res) => {
    const state = req.body?.state;
    const previous = {
      preparing: 'queued',
      ready: 'preparing',
      served: 'ready',
    }[state];
    check(['preparing', 'ready', 'served'].includes(state), 'Estado inválido.');
    if (req.user.role === 'mesero' && state !== 'served')
      fail(403, 'Solo cocina puede actualizar la preparación.');
    if (
      !run(
        'UPDATE items SET state=? WHERE id=? AND state=?',
        state,
        req.params.id,
        previous,
      ).changes
    )
      fail(409, 'La partida ya cambió de estado.');
    res.json({});
  });
}
