PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','mesero','cajero','cocina')), password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS dining_tables(id INTEGER PRIMARY KEY, name TEXT NOT NULL, zone TEXT NOT NULL, seats INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, price INTEGER NOT NULL CHECK(price >= 0), modifiers TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, table_id INTEGER NOT NULL REFERENCES dining_tables, user_id INTEGER NOT NULL REFERENCES users, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','paid')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TEXT, paid_by INTEGER REFERENCES users);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_order ON orders(table_id) WHERE status='open';
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders, product_id INTEGER NOT NULL REFERENCES products, name TEXT NOT NULL, price INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0), modifiers TEXT NOT NULL, note TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','queued','preparing','ready','served')), sent_at TEXT);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders, method TEXT NOT NULL CHECK(method IN ('efectivo','tarjeta','transferencia')), amount INTEGER NOT NULL CHECK(amount > 0), tip INTEGER NOT NULL CHECK(tip >= 0));
