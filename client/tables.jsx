// Muestra las mesas y permite asignarlas a una cuenta.

import React, { useState } from 'react';
import {
  Armchair,
  ArrowRight,
  Grid2X2,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';

import { Badge, Empty, Dialog } from './common.jsx';
import { api, useFeed, money } from './shared.js';

function TableAssignment({ table, tables, busy, onClose, onAssign }) {
  const [guests, setGuests] = useState('1');
  const [extras, setExtras] = useState([]);
  const available = tables.filter(
    (t) => t.id !== table.id && t.state === 'free',
  );
  const capacity =
    table.seats +
    available
      .filter((t) => extras.includes(t.id))
      .reduce((sum, t) => sum + t.seats, 0);
  return (
    <Dialog title={'Asignar ' + table.name} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          onAssign({ guests: Number(guests), extraTableIds: extras });
        }}
      >
        <label>
          Número de clientes
          <input
            type="number"
            min="1"
            max={capacity}
            required
            value={guests}
            onChange={(e) => setGuests(e.target.value)}
          />
        </label>
        {(Number(guests) > table.seats || extras.length > 0) && (
          <fieldset>
            <legend>Fusionar con mesas disponibles</legend>
            {available.length === 0 && (
              <p className="muted">No hay otras mesas disponibles.</p>
            )}
            {available.map((t) => (
              <label key={t.id} className="check">
                <input
                  type="checkbox"
                  checked={extras.includes(t.id)}
                  onChange={(e) =>
                    setExtras(
                      e.target.checked
                        ? [...extras, t.id]
                        : extras.filter((id) => id !== t.id),
                    )
                  }
                />
                {t.name} · {t.zone} · {t.seats} lugares
              </label>
            ))}
          </fieldset>
        )}
        <p className="muted">Capacidad seleccionada de {capacity} personas.</p>
        <button
          className="primary"
          disabled={busy || Number(guests) < 1 || Number(guests) > capacity}
        >
          Asignar mesa
        </button>
      </form>
    </Dialog>
  );
}
export function Tables({ cash, user, report, onOpen }) {
  const [tables, refresh] = useFeed('/tables', report);
  const [zone, setZone] = useState('Todas');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState(null);
  const shown = tables.filter(
    (t) =>
      (!cash || (t.order_status === 'open' && t.id === t.primary_table_id)) &&
      (zone === 'Todas' || zone === t.zone) &&
      t.name.toLowerCase().includes(search.toLowerCase()),
  );
  const counts = [
    ['free', 'Disponibles'],
    ['assigned', 'Asignadas'],
    ['pending', 'Órdenes pendientes'],
    ['placed', 'Órdenes realizadas'],
    ['delivered', 'Órdenes entregadas'],
    ['cleaning', 'Pendientes de limpieza'],
  ];
  async function assign(body) {
    setPending(true);
    try {
      await api('/tables/' + selected.id + '/open', body);
      setSelected(null);
      refresh();
    } catch (e) {
      report(e.message);
      refresh();
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">{cash ? 'COBROS' : 'OPERACIÓN'}</p>
          <h1>{cash ? 'Caja' : 'Mapa de mesas'}</h1>
          <p>
            {cash
              ? 'Selecciona una cuenta abierta para registrar el cobro.'
              : 'Consulta el estado del salón y administra los pedidos.'}
          </p>
        </div>
        <button className="secondary" onClick={refresh}>
          <RefreshCw size={16} /> Actualizar
        </button>
      </header>
      {!cash && (
        <div className="stats">
          {counts.map(([key, label]) => (
            <div className="stat" key={key}>
              <span className={'status-icon ' + key}>
                <Armchair size={21} />
              </span>
              <div>
                <span>{label}</span>
                <strong>{tables.filter((t) => t.state === key).length}</strong>
              </div>
            </div>
          ))}
          <div className="stat">
            <span className="status-icon all">
              <Grid2X2 size={20} />
            </span>
            <div>
              <span>Total de mesas</span>
              <strong>{tables.length}</strong>
            </div>
          </div>
        </div>
      )}
      <section className="floor">
        <div className="floor-tools">
          <div className="tabs" aria-label="Zonas">
            {['Todas', ...new Set(tables.map((t) => t.zone))].map((z) => (
              <button
                key={z}
                aria-pressed={zone === z}
                className={zone === z ? 'selected' : ''}
                onClick={() => setZone(z)}
              >
                {z}
              </button>
            ))}
          </div>
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Buscar mesa"
              placeholder="Buscar mesa…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        {shown.length ? (
          [...new Set(shown.map((t) => t.zone))].map((z) => (
            <div className="zone" key={z}>
              <div className="zone-head">
                <h2>{z}</h2>
                <span>{shown.filter((t) => t.zone === z).length} mesas</span>
              </div>
              <div className="table-grid">
                {shown
                  .filter((t) => t.zone === z)
                  .map((t) => (
                    <button
                      className={'table-card ' + t.state}
                      key={t.id}
                      disabled={
                        pending || (!t.order_id && user.role === 'cajero')
                      }
                      onClick={() =>
                        t.order_id
                          ? onOpen({
                              ...t,
                              name: tables
                                .filter((m) => m.order_id === t.order_id)
                                .map((m) => m.name)
                                .join(' + '),
                            })
                          : setSelected(t)
                      }
                    >
                      <div className="row between">
                        <span className="table-icon">
                          <Armchair size={21} />
                        </span>
                        <Badge state={t.state} />
                      </div>
                      <strong>{t.name}</strong>
                      <div className="row between">
                        <span className="row muted">
                          <Users size={15} />
                          {t.seats} lugares
                        </span>
                        {t.order_id ? (
                          <b>{money(t.total)}</b>
                        ) : (
                          <ArrowRight size={16} className="card-arrow" />
                        )}
                      </div>
                      {t.order_id && (
                        <small>
                          {t.guests ? t.guests + ' clientes · ' : ''}Cuenta #
                          {t.order_id}
                        </small>
                      )}
                    </button>
                  ))}
              </div>
            </div>
          ))
        ) : (
          <Empty
            icon={Armchair}
            title={cash ? 'Sin cuentas para mostrar' : 'Sin mesas para mostrar'}
            detail="Cambia la zona o ajusta tu búsqueda."
          />
        )}
      </section>
      {selected && (
        <TableAssignment
          table={selected}
          tables={tables}
          busy={pending}
          onClose={() => {
            if (!pending) setSelected(null);
          }}
          onAssign={assign}
        />
      )}
    </>
  );
}
