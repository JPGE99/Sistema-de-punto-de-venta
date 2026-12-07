// Contiene la administración del menú y la selección de productos para la comanda.

import React, { useState } from 'react';
import { ChefHat, Plus } from 'lucide-react';

import { Dialog } from './common.jsx';
import { api, useFeed, money, cents } from './shared.js';

// ============================================================
// SELECCIÓN DE PRODUCTOS
// ============================================================
export function ProductImage({ product }) {
  const [failed, setFailed] = useState(null);
  return product.image_url && failed !== product.image_url ? (
    <img
      className="product-image"
      src={product.image_url}
      alt={product.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(product.image_url)}
    />
  ) : (
    <span className="product-image placeholder" aria-hidden="true">
      <ChefHat size={24} />
    </span>
  );
}
export function ProductDialog({ product, onClose, add, busy }) {
  const [quantity, setQuantity] = useState(1);
  const [modifiers, setModifiers] = useState([]);
  const [note, setNote] = useState('');
  return (
    <Dialog title={product.name} onClose={onClose}>
      <ProductImage product={product} />
      <p className="muted">{money(product.price)} por unidad</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          add({
            productId: product.id,
            quantity: Number(quantity),
            modifiers,
            note,
          });
        }}
      >
        <label>
          Cantidad
          <input
            type="number"
            min="1"
            max="99"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </label>
        {product.modifiers.length > 0 && (
          <fieldset>
            <legend>Modificadores</legend>
            {product.modifiers.map((m) => (
              <label className="check" key={m}>
                <input
                  type="checkbox"
                  checked={modifiers.includes(m)}
                  onChange={(e) =>
                    setModifiers(
                      e.target.checked
                        ? [...modifiers, m]
                        : modifiers.filter((x) => x !== m),
                    )
                  }
                />
                {m}
              </label>
            ))}
          </fieldset>
        )}
        <label>
          Notas para cocina
          <textarea
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Indicaciones especiales…"
          />
        </label>
        <button disabled={busy} className="primary">
          <Plus size={17} /> Agregar al pedido
        </button>
      </form>
    </Dialog>
  );
}

// ============================================================
// ADMINISTRACIÓN DEL MENÚ
// ============================================================
function MenuEditor({ product, onClose, onSave, busy }) {
  const [name, setName] = useState(product.name ?? '');
  const [category, setCategory] = useState(product.category ?? '');
  const [price, setPrice] = useState(
    product.price == null ? '' : (product.price / 100).toFixed(2),
  );
  const [modifiers, setModifiers] = useState(
    product.modifiers?.join('\n') ?? '',
  );
  const [imageUrl, setImageUrl] = useState(product.image_url ?? '');
  const amount = cents(price);
  return (
    <Dialog
      title={product.id ? 'Editar platillo' : 'Añadir platillo'}
      onClose={onClose}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({
            name,
            category,
            price: amount,
            modifiers: modifiers
              .split('\n')
              .map((value) => value.trim())
              .filter(Boolean),
            imageUrl: imageUrl.trim(),
          });
        }}
      >
        <label>
          Nombre
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Categoría
          <input
            required
            maxLength={60}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </label>
        <label>
          Precio en MXN
          <input
            required
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
        <label>
          Modificadores, uno por línea
          <textarea
            value={modifiers}
            onChange={(e) => setModifiers(e.target.value)}
          />
        </label>
        <label>
          URL HTTPS de la imagen
          <input
            type="url"
            maxLength={2048}
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://…"
          />
        </label>
        <button
          className="primary"
          disabled={busy || !(amount > 0 && amount <= 100000000)}
        >
          Guardar platillo
        </button>
      </form>
    </Dialog>
  );
}
export function MenuAdmin({ report, notify }) {
  const [products, refresh] = useFeed('/menu', report);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  async function update(path, body, method, success) {
    setBusy(true);
    try {
      await api(path, body, method);
      setSelected(null);
      refresh();
      notify(success);
    } catch (error) {
      report(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Menú</h1>
          <p>Administra precios, categorías, modificadores e imágenes.</p>
        </div>
        <button className="primary" onClick={() => setSelected({})}>
          <Plus size={17} /> Añadir platillo
        </button>
      </header>
      <div className="menu-grid">
        {products.map((p) => (
          <article key={p.id} className="panel stack">
            <ProductImage product={p} />
            <div>
              <h2>{p.name}</h2>
              <p className="muted">
                {p.category} · {money(p.price)} ·{' '}
                {p.active ? 'Disponible' : 'Retirado'}
              </p>
            </div>
            <div className="row menu-actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setSelected(p)}
              >
                Editar
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  update(
                    '/menu/' + p.id + '/availability',
                    { active: !p.active },
                    'PATCH',
                    p.active ? 'Platillo retirado.' : 'Platillo publicado.',
                  )
                }
              >
                {p.active ? 'Retirar' : 'Publicar'}
              </button>
            </div>
          </article>
        ))}
      </div>
      {selected && (
        <MenuEditor
          product={selected}
          onClose={() => {
            if (!busy) setSelected(null);
          }}
          busy={busy}
          onSave={(body) =>
            update(
              selected.id ? '/menu/' + selected.id : '/menu',
              body,
              selected.id ? 'PUT' : 'POST',
              'Platillo guardado.',
            )
          }
        />
      )}
    </>
  );
}
