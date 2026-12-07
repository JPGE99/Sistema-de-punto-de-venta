// Gestiona el catálogo, su disponibilidad y las versiones de precios.

import { all, get, run, tx } from './database.js';
import { permit } from './auth.js';
import { check, fail } from './validation.js';

// ============================================================
// NORMALIZACIÓN Y VALIDACIÓN
// ============================================================

const decodeProduct = (product) => ({
  ...product,
  modifiers: JSON.parse(product.modifiers),
});

/** Valida los campos editables y prepara el producto para su escritura en SQLite. */
function productInput(body) {
  const { name, category, price, modifiers, imageUrl = '' } = body || {};
  const text = (value, max) =>
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= max;
  check(
    text(name, 100) && text(category, 60),
    'Indica un nombre y una categoría válidos.',
  );
  check(
    Number.isSafeInteger(price) && price > 0 && price <= 100000000,
    'El precio debe ser mayor que cero.',
  );
  check(
    Array.isArray(modifiers) &&
      modifiers.length <= 30 &&
      modifiers.every((value) => text(value, 80)),
    'Modificadores inválidos.',
  );
  let url;
  try {
    url = new URL(imageUrl);
  } catch {
    /* Una URL vacía representa un platillo sin foto. */
  }
  check(
    imageUrl === '' ||
      (typeof imageUrl === 'string' &&
        imageUrl.length <= 2048 &&
        url?.protocol === 'https:' &&
        !url.username &&
        !url.password),
    'Usa una URL HTTPS para la imagen.',
  );
  return [
    name.trim(),
    category.trim(),
    price,
    JSON.stringify([...new Set(modifiers.map((value) => value.trim()))]),
    imageUrl,
  ];
}
const priceTime = () => new Date().toISOString();

// ============================================================
// RUTAS DEL CATÁLOGO
// ============================================================

export function registerMenuRoutes(app) {
  app.get('/api/products', permit('mesero'), (req, res) =>
    res.json(
      all('SELECT * FROM products WHERE active=1 ORDER BY id').map(
        decodeProduct,
      ),
    ),
  );
  app.get('/api/menu', permit(), (req, res) =>
    res.json(
      all('SELECT * FROM products ORDER BY active DESC,category,name,id').map(
        decodeProduct,
      ),
    ),
  );
  app.post('/api/menu', permit(), (req, res) =>
    res.status(201).json(
      tx(() => {
        const values = productInput(req.body);
        const id = Number(
          run(
            'INSERT INTO products(name,category,price,modifiers,image_url) VALUES(?,?,?,?,?)',
            ...values,
          ).lastInsertRowid,
        );
        run(
          'INSERT INTO product_prices(product_id,price,valid_from) VALUES(?,?,?)',
          id,
          values[2],
          priceTime(),
        );
        return { id };
      }),
    ),
  );
  // Cambiar el precio cierra la versión vigente y abre otra en la misma transacción.
  app.put('/api/menu/:id', permit(), (req, res) =>
    res.json(
      tx(() => {
        const current = get(
          'SELECT id,price FROM products WHERE id=?',
          req.params.id,
        );
        if (!current) fail(404, 'Platillo inexistente.');
        const values = productInput(req.body);
        run(
          'UPDATE products SET name=?,category=?,price=?,modifiers=?,image_url=? WHERE id=?',
          ...values,
          current.id,
        );
        if (current.price !== values[2]) {
          const now = priceTime();
          run(
            'UPDATE product_prices SET valid_to=? WHERE product_id=? AND valid_to IS NULL',
            now,
            current.id,
          );
          run(
            'INSERT INTO product_prices(product_id,price,valid_from) VALUES(?,?,?)',
            current.id,
            values[2],
            now,
          );
        }
        return {};
      }),
    ),
  );
  app.patch('/api/menu/:id/availability', permit(), (req, res) => {
    check(typeof req.body?.active === 'boolean', 'Disponibilidad inválida.');
    if (
      !run(
        'UPDATE products SET active=? WHERE id=?',
        Number(req.body.active),
        req.params.id,
      ).changes
    )
      fail(404, 'Platillo inexistente.');
    res.json({});
  });
}
