// Gestiona las partidas de una cuenta y el formulario de cobro.

import React, { useState } from 'react';
import { ArrowLeft, CreditCard, Plus, Send, X } from 'lucide-react';
import { settlement } from '../settlement.js';
import { ProductDialog, ProductImage } from './menu.jsx';

import { Badge, Empty, Dialog } from './common.jsx';
import { api, useFeed, money, cents, methods } from './shared.js';

// ============================================================
// PAGOS Y CAMBIO
// ============================================================
const payment = (amount = '') => ({
  id: crypto.randomUUID?.() || String(Math.random()),
  method: 'efectivo',
  amount,
  tip: '0',
});
function Checkout({ total, onClose, pay, busy }) {
  const [parts, setParts] = useState(() => [payment((total / 100).toFixed(2))]);
  const actual = parts.map((p) => ({
    method: p.method,
    amount: cents(p.amount),
    tip: cents(p.tip || '0'),
  }));
  const {
    received: sum,
    tip,
    change: cashChange,
    covered,
  } = settlement(actual, total);
  const valid =
    covered &&
    actual.every(
      (p) =>
        p.amount > 0 &&
        p.amount <= 100000000 &&
        p.tip >= 0 &&
        p.tip <= 100000000,
    );
  function change(id, key, value) {
    setParts(parts.map((p) => (p.id === id ? { ...p, [key]: value } : p)));
  }
  return (
    <Dialog title="Registrar cobro" onClose={onClose}>
      <p className="muted">Consumo {money(total)} · MXN</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) pay(actual);
        }}
      >
        {parts.map((p, i) => (
          <div className="payment" key={p.id}>
            <div className="row between">
              <strong>Pago {i + 1}</strong>
              {parts.length > 1 && (
                <button
                  type="button"
                  className="icon"
                  aria-label="Quitar pago"
                  onClick={() => setParts(parts.filter((x) => x.id !== p.id))}
                >
                  <X size={17} />
                </button>
              )}
            </div>
            <div className="payment-fields">
              <label>
                Método
                <select
                  value={p.method}
                  onChange={(e) => change(p.id, 'method', e.target.value)}
                >
                  {Object.entries(methods).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Importe
                <input
                  inputMode="decimal"
                  value={p.amount}
                  required
                  onChange={(e) => change(p.id, 'amount', e.target.value)}
                />
              </label>
              <label>
                Propina
                <input
                  inputMode="decimal"
                  value={p.tip}
                  onChange={(e) => change(p.id, 'tip', e.target.value)}
                />
              </label>
            </div>
          </div>
        ))}
        <button
          type="button"
          className="secondary"
          disabled={parts.length >= 20 || busy}
          onClick={() =>
            setParts([
              ...parts,
              payment(sum < total ? ((total - sum) / 100).toFixed(2) : ''),
            ])
          }
        >
          <Plus size={17} /> Agregar pago
        </button>
        <div className="row between">
          <span>
            {Number.isFinite(sum)
              ? cashChange
                ? 'Cambio a entregar'
                : 'Pendiente'
              : 'Importe inválido'}
          </span>
          <strong>
            {Number.isFinite(sum) && (!cashChange || covered)
              ? money(Math.abs(total - sum))
              : '—'}
          </strong>
        </div>
        {cashChange > 0 && !covered && (
          <p className="error">Solo el efectivo puede generar cambio.</p>
        )}
        <button className="primary" disabled={!valid || busy}>
          <CreditCard size={17} /> Confirmar{' '}
          {valid ? money(total + tip) : 'cobro'}
        </button>
      </form>
    </Dialog>
  );
}

// ============================================================
// CUENTA DE LA MESA
// ============================================================
export function Account({ table, user, report, notify, onBack, cash }) {
  const path = '/orders/' + table.order_id;
  const editing = user.role === 'mesero' || user.role === 'admin';
  const canPay = user.role === 'cajero' || user.role === 'admin';
  const [order, refresh] = useFeed(path, report, null);
  const [products] = useFeed(editing && !cash ? '/products' : null, report);
  const [category, setCategory] = useState('Todos');
  const [product, setProduct] = useState(null);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  async function act(operation, onSuccess = refresh) {
    setBusy(true);
    try {
      const result = await operation();
      onSuccess(result);
    } catch (e) {
      report(e.message);
      refresh();
    } finally {
      setBusy(false);
    }
  }
  if (!order)
    return (
      <>
        <button className="secondary" onClick={onBack}>
          <ArrowLeft size={16} /> Volver
        </button>
        <p>Cargando cuenta…</p>
      </>
    );
  const total = order.items.reduce((s, i) => s + i.price * i.quantity, 0),
    drafts = order.items.some((i) => i.state === 'draft'),
    open = order.status === 'open';
  return (
    <>
      <button className="back-link" onClick={onBack}>
        <ArrowLeft size={17} /> {cash ? 'Volver a caja' : 'Volver a mesas'}
      </button>
      <header className="page-head">
        <div>
          <p className="eyebrow">{table.zone}</p>
          <h1>{table.name}</h1>
          <p>
            Cuenta #{order.id} · {open ? 'Abierta' : 'Cobrada'}
            {order.guests ? ' · ' + order.guests + ' clientes' : ''}
          </p>
        </div>
        {open && editing && !order.items.length && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => act(() => api(path, undefined, 'DELETE'), onBack)}
          >
            Liberar mesa
          </button>
        )}
        {!open &&
          editing &&
          !order.cleaned_at &&
          order.items.every((i) => i.state === 'served') && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => act(() => api(path + '/clean', {}), onBack)}
            >
              Marcar como limpia
            </button>
          )}
      </header>
      <div className={'account ' + (editing && !cash && open ? 'split' : '')}>
        {editing && !cash && open && (
          <section className="panel">
            <h2>Menú</h2>
            <div className="tabs">
              {['Todos', ...new Set(products.map((p) => p.category))].map(
                (c) => (
                  <button
                    key={c}
                    className={category === c ? 'selected' : ''}
                    onClick={() => setCategory(c)}
                  >
                    {c}
                  </button>
                ),
              )}
            </div>
            <div className="menu-grid">
              {products
                .filter((p) => category === 'Todos' || p.category === category)
                .map((p) => (
                  <button
                    key={p.id}
                    className="menu-card order-add"
                    disabled={busy}
                    onClick={() => setProduct(p)}
                  >
                    <ProductImage product={p} />
                    <span>{p.category}</span>
                    <strong>{p.name}</strong>
                    <b>{money(p.price)}</b>
                    <span className="row">
                      <Plus size={16} /> Agregar
                    </span>
                  </button>
                ))}
            </div>
          </section>
        )}
        <section className="panel order-panel">
          <div className="row between">
            <h2>Pedido</h2>
            <span className="count">
              {order.items.reduce((sum, item) => sum + item.quantity, 0)}{' '}
              unidades
            </span>
          </div>
          {!order.items.length && <Empty title="La cuenta está vacía" />}
          {order.items.map((i) => (
            <div
              className={
                'line order-line ' + (i.state === 'draft' ? 'order-draft' : '')
              }
              key={i.id}
            >
              <div className="row between">
                <strong>
                  {i.quantity} × {i.name}
                </strong>
                <b>{money(i.price * i.quantity)}</b>
              </div>
              {i.modifiers.length > 0 && <p>{i.modifiers.join(' · ')}</p>}
              {i.note && <p>{i.note}</p>}
              <div className="row between">
                <Badge state={i.state} />
                {open && editing && i.state === 'draft' && (
                  <button
                    disabled={busy}
                    className="secondary remove-item"
                    aria-label={'Quitar ' + i.name}
                    onClick={() =>
                      act(
                        () => api(path + '/items/' + i.id, undefined, 'DELETE'),
                        () => {
                          refresh();
                          notify(i.name + ' se quitó del pedido.');
                        },
                      )
                    }
                  >
                    <X size={16} /> Quitar
                  </button>
                )}
                {editing && i.state === 'ready' && (
                  <button
                    disabled={busy}
                    className="secondary"
                    onClick={() =>
                      act(() =>
                        api('/items/' + i.id + '/state', { state: 'served' }),
                      )
                    }
                  >
                    Entregado
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="total row between">
            <strong>Total</strong>
            <strong>{money(total)}</strong>
          </div>
          {open && editing && drafts && (
            <button
              disabled={busy}
              className="primary full"
              onClick={() =>
                act(
                  () => api(path + '/send', {}),
                  () => {
                    refresh();
                    notify('Pedido enviado a cocina.');
                  },
                )
              }
            >
              <Send size={16} /> Enviar a cocina
            </button>
          )}
          {open && canPay && (
            <button
              disabled={busy || !order.items.length || drafts}
              className="secondary full"
              onClick={() => setPaying(true)}
            >
              <CreditCard size={17} /> Cobrar cuenta
            </button>
          )}
        </section>
      </div>
      {product && (
        <ProductDialog
          product={product}
          busy={busy}
          onClose={() => {
            if (!busy) setProduct(null);
          }}
          add={(item) =>
            act(
              () => api(path + '/items', item),
              () => {
                notify(
                  item.quantity +
                    ' × ' +
                    product.name +
                    ' se agregó al pedido.',
                );
                setProduct(null);
                refresh();
              },
            )
          }
        />
      )}
      {paying && (
        <Checkout
          total={total}
          busy={busy}
          onClose={() => {
            if (!busy) setPaying(false);
          }}
          pay={(payments) =>
            act(
              () => api(path + '/pay', { payments }),
              (result) => {
                notify(
                  'Cuenta #' +
                    result.id +
                    ' cobrada · ' +
                    money(result.total + result.tip) +
                    (result.change ? ' · Cambio ' + money(result.change) : ''),
                );
                onBack();
              },
            )
          }
        />
      )}
    </>
  );
}
