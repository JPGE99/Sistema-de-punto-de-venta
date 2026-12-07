// Abre SQLite, aplica el esquema existente y prepara los registros iniciales.

import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { hashPassword } from '../passwords.js';

// ============================================================
// CONEXIÓN Y TRANSACCIONES
// ============================================================

mkdirSync('data', { recursive: true });
const db = new DatabaseSync(process.env.POS_DB || 'data/pos.sqlite');
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
db.exec(readFileSync('schema.sql', 'utf8'));
const get = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);

/** Ejecuta una operación síncrona y revierte sus escrituras si se produce un error. */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const demo = process.env.POS_MODE !== 'production';

// ============================================================
// MIGRACIÓN DE BASES EXISTENTES
// ============================================================

// Las cuentas históricas cobradas se consideran ya limpiadas durante la migración.
tx(() => {
  if (
    !all('PRAGMA table_info(users)').some((column) => column.name === 'color')
  )
    db.exec('ALTER TABLE users ADD COLUMN color TEXT');
  if (
    !all('PRAGMA table_info(items)').some((column) => column.name === 'sent_by')
  )
    db.exec('ALTER TABLE items ADD COLUMN sent_by INTEGER REFERENCES users');
  if (
    !all('PRAGMA table_info(items)').some(
      (column) => column.name === 'price_version_id',
    )
  )
    db.exec(
      'ALTER TABLE items ADD COLUMN price_version_id INTEGER REFERENCES product_prices',
    );
  const productColumns = all('PRAGMA table_info(products)').map(
    (column) => column.name,
  );
  if (!productColumns.includes('active'))
    db.exec(
      'ALTER TABLE products ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))',
    );
  if (!productColumns.includes('image_url'))
    db.exec(
      "ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT ''",
    );
  const orderColumns = all('PRAGMA table_info(orders)').map(
    (column) => column.name,
  );
  if (!orderColumns.includes('paid_by')) {
    db.exec('ALTER TABLE orders ADD COLUMN paid_by INTEGER REFERENCES users');
  }
  if (!orderColumns.includes('guests'))
    db.exec('ALTER TABLE orders ADD COLUMN guests INTEGER CHECK(guests>0)');
  if (!orderColumns.includes('cash_change'))
    db.exec(
      'ALTER TABLE orders ADD COLUMN cash_change INTEGER NOT NULL DEFAULT 0 CHECK(cash_change>=0)',
    );
  if (!orderColumns.includes('cleaned_at')) {
    db.exec('ALTER TABLE orders ADD COLUMN cleaned_at TEXT');
    db.exec(
      "UPDATE orders SET cleaned_at=COALESCE(paid_at,CURRENT_TIMESTAMP) WHERE status='paid'",
    );
  }
  db.exec(`CREATE VIEW IF NOT EXISTS active_table_accounts AS
    SELECT table_id,id AS order_id FROM orders WHERE cleaned_at IS NULL
    UNION ALL
    SELECT x.table_id,x.order_id FROM order_extra_tables x JOIN orders o ON o.id=x.order_id WHERE o.cleaned_at IS NULL`);
});

// ============================================================
// DATOS INICIALES
// ============================================================

// Las inserciones conservan los registros que ya existen.
tx(() => {
  for (const [username, name] of [
    ['admin', 'Administrador'],
    ['mesero', 'Mesero'],
    ['cajero', 'Cajero'],
    ['cocina', 'Cocina'],
  ]) {
    if (get('SELECT id FROM users WHERE username=?', username)) continue;
    const password =
      process.env['POS_PASSWORD_' + username.toUpperCase()] ||
      (demo ? 'Mesa2026!' : '');
    if (password.length < 12 && !demo)
      throw new Error(
        'Configura una contraseña de 12 caracteres para ' + username,
      );
    run(
      'INSERT INTO users(username,name,role,password) VALUES(?,?,?,?)',
      username,
      name,
      username,
      hashPassword(password),
    );
  }
  for (let id = 1; id <= 12; id++) {
    run(
      'INSERT OR IGNORE INTO dining_tables VALUES(?,?,?,?)',
      id,
      'Mesa ' + String(id).padStart(2, '0'),
      id <= 8 ? 'Salón principal' : 'Terraza',
      [2, 4, 4, 6][(id - 1) % 4],
    );
  }
  const menu = [
    [
      'Guacamole de la casa',
      'Entradas',
      12500,
      ['Sin cebolla', 'Extra totopos'],
    ],
    ['Tostadas de atún', 'Entradas', 16500, ['Sin picante', 'Sin ajonjolí']],
    [
      'Tacos de arrachera',
      'Platos fuertes',
      19800,
      ['Sin cebolla', 'Sin cilantro', 'Salsa aparte'],
    ],
    [
      'Hamburguesa de la casa',
      'Platos fuertes',
      18900,
      ['Sin queso', 'Sin cebolla', 'Salsa aparte'],
    ],
    [
      'Ensalada de temporada',
      'Platos fuertes',
      15500,
      ['Sin queso', 'Aderezo aparte'],
    ],
    ['Limonada mineral', 'Bebidas', 6500, ['Sin hielo', 'Sin azúcar']],
    ['Agua de jamaica', 'Bebidas', 5500, ['Sin hielo', 'Sin azúcar']],
    ['Flan de vainilla', 'Postres', 8500, ['Sin caramelo']],
  ];
  menu.forEach(([name, category, price, mods], index) =>
    run(
      'INSERT OR IGNORE INTO products(id,name,category,price,modifiers) VALUES(?,?,?,?,?)',
      index + 1,
      name,
      category,
      price,
      JSON.stringify(mods),
    ),
  );
  db.exec(`INSERT INTO product_prices(product_id,price)
    SELECT id,price FROM products p WHERE NOT EXISTS(SELECT 1 FROM product_prices v WHERE v.product_id=p.id AND v.valid_to IS NULL)`);
});

export { all, demo, get, run, tx };
