// Muestra la cola de cocina y el tablero de pedidos listos para entregar.

import React, { useState } from 'react';
import { ChefHat, Clock3, RefreshCw } from 'lucide-react';

import { Empty, Dialog } from './common.jsx';
import { api, useFeed } from './shared.js';

// ============================================================
// PREPARACIÓN
// ============================================================
export function Kitchen({ report }) {
  const [items, refresh] = useFeed('/kitchen', report);
  const [busy, setBusy] = useState(false);
  async function move(id, state) {
    setBusy(true);
    try {
      await api('/items/' + id + '/state', { state });
    } catch (e) {
      report(e.message);
    } finally {
      setBusy(false);
      refresh();
    }
  }
  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">PRODUCCIÓN</p>
          <h1>Pantalla de cocina</h1>
          <p>Sigue las comandas desde la preparación hasta la entrega.</p>
        </div>
        <button className="secondary" onClick={refresh}>
          <RefreshCw size={16} /> Actualizar
        </button>
      </header>
      <div className="kitchen-grid">
        {[
          ['queued', 'Por preparar', 'preparing', 'Iniciar preparación'],
          ['preparing', 'En preparación', 'ready', 'Marcar listo'],
          ['ready', 'Listos para entregar', 'served', 'Marcar entregado'],
        ].map(([key, title, next, label]) => {
          const list = items.filter((i) => i.state === key);
          const groups = new Map();
          for (const item of list) {
            if (!groups.has(item.order_id)) groups.set(item.order_id, []);
            groups.get(item.order_id).push(item);
          }
          return (
            <section className="panel" key={key}>
              <div className="row between">
                <h2>{title}</h2>
                <span className="count">{list.length}</span>
              </div>
              {!list.length && <Empty icon={ChefHat} title="Sin partidas" />}
              {[...groups].map(([id, group]) => (
                <article className="ticket" key={id}>
                  <div className="row between">
                    <strong>{group[0].table_name}</strong>
                    <span className="muted">#{id}</span>
                  </div>
                  {group.map((i) => (
                    <div className="line" key={i.id}>
                      <strong>
                        {i.quantity} × {i.name}
                      </strong>
                      {i.modifiers.length > 0 && (
                        <p>{i.modifiers.join(' · ')}</p>
                      )}
                      {i.note && <p>{i.note}</p>}
                      <small className="row muted">
                        <Clock3 size={14} />
                        {new Date(
                          i.sent_at.replace(' ', 'T') + 'Z',
                        ).toLocaleTimeString('es-MX', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </small>
                      <button
                        disabled={busy}
                        className="secondary full"
                        onClick={() => move(i.id, next)}
                      >
                        {label}
                      </button>
                    </div>
                  ))}
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

// ============================================================
// PEDIDOS LISTOS Y COLORES DEL PERSONAL
// ============================================================
function StaffColorForm({ person, onSave }) {
  const [color, setColor] = useState(person.color);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="row between line"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSave(person.id, color);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="row">
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
        />
        {person.name} · @{person.username}
      </label>
      <button className="secondary" disabled={busy || color === person.color}>
        Guardar
      </button>
    </form>
  );
}
export function ReadyBoard({ report, user, external }) {
  const [items, refresh] = useFeed('/ready', report);
  const [settings, setSettings] = useState(false);
  const [staff, refreshStaff] = useFeed(
    settings ? '/staff-colors' : null,
    report,
  );
  const groups = new Map();
  for (const item of items) {
    const key = item.order_id + ':' + item.sender_id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  async function save(id, color) {
    try {
      await api('/staff-colors/' + id, { color }, 'PATCH');
      refreshStaff();
      refresh();
    } catch (error) {
      report(error.message);
    }
  }
  return (
    <>
      <header className="page-head ready-heading">
        <div>
          <h1>Pedidos listos</h1>
          <p>Comandas listas para llevar a la mesa.</p>
        </div>
        {!external && (
          <div className="row">
            <a
              className="secondary"
              href="?pantalla=listos"
              target="_blank"
              rel="noopener"
            >
              Abrir pantalla externa
            </a>
            {user.role === 'admin' && (
              <button className="secondary" onClick={() => setSettings(true)}>
                Asignar colores
              </button>
            )}
          </div>
        )}
      </header>
      {groups.size === 0 && (
        <section className="panel">
          <Empty icon={ChefHat} title="Sin pedidos listos" />
        </section>
      )}
      <div className="kitchen-grid">
        {[...groups].map(([key, group]) => (
          <article
            className="panel ready-ticket"
            key={key}
            style={{ borderInlineStartColor: group[0].color }}
          >
            <h2>
              {group[0].table_name} · #{group[0].order_id}
            </h2>
            <p className="row muted">
              <span
                className="staff-swatch"
                style={{ background: group[0].color }}
              />
              {group[0].sender}
            </p>
            {group.map((item) => (
              <div className="line" key={item.id}>
                <strong>
                  {item.quantity} × {item.name}
                </strong>
              </div>
            ))}
          </article>
        ))}
      </div>
      {settings && (
        <Dialog title="Colores por usuario" onClose={() => setSettings(false)}>
          {staff.map((person) => (
            <StaffColorForm key={person.id} person={person} onSave={save} />
          ))}
        </Dialog>
      )}
    </>
  );
}
