// Presenta los reportes filtrados, las gráficas y la exportación a CSV.

import React, { useState } from 'react';
import {
  BarChart3,
  CreditCard,
  ReceiptText,
  RefreshCw,
  Users,
} from 'lucide-react';
import { salesCsv } from '../report-export.js';

import { Empty } from './common.jsx';
import { useFeed, money, roles, methods } from './shared.js';

// ============================================================
// FECHAS, TABLAS Y GRÁFICAS
// ============================================================
function localDay(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}
function StaffActivity({ activity }) {
  return (
    <section className="panel staff-activity">
      <h2>Actividad por usuario</h2>
      <div className="account split">
        <section>
          <h3>Aperturas por usuario</h3>
          {activity.openedBy.length === 0 && (
            <Empty title="Sin aperturas en el periodo" />
          )}
          {activity.openedBy.map((user) => (
            <div className="line" key={user.username}>
              <div className="row between">
                <strong>
                  {user.name} · @{user.username}
                </strong>
                <b>{user.orders}</b>
              </div>
              <p>{roles[user.role]}</p>
            </div>
          ))}
        </section>
        <section>
          <h3>Cobros por usuario</h3>
          {activity.paidBy.length === 0 && (
            <Empty title="Sin cobros en el periodo" />
          )}
          {activity.paidBy.map((user) => (
            <div className="line" key={user.username ?? ''}>
              <div className="row between">
                <strong>
                  {user.username
                    ? user.name + ' · @' + user.username
                    : 'Sin cajero registrado'}
                </strong>
                <b>{money(user.sales)}</b>
              </div>
              <p>
                {user.orders} {user.orders === 1 ? 'cobro' : 'cobros'} ·
                Propinas {money(user.tips)}
              </p>
            </div>
          ))}
        </section>
      </div>
      <section className="staff-openings">
        <h3>Detalle de aperturas</h3>
        {activity.opened.length === 0 && (
          <Empty title="Sin aperturas en el periodo" />
        )}
        {activity.opened.map((order) => (
          <div className="line" key={order.id}>
            <div className="row between">
              <strong>
                #{order.id} · {order.table_name}
              </strong>
              <b>@{order.username}</b>
            </div>
            <p>
              {new Date(
                order.created_at.replace(' ', 'T') + 'Z',
              ).toLocaleString('es-MX')}{' '}
              · {order.status === 'paid' ? 'Cobrada' : 'Abierta'}
            </p>
          </div>
        ))}
      </section>
    </section>
  );
}
const sqlDate = (value) =>
  new Date(value.replace(' ', 'T') + (value.endsWith('Z') ? '' : 'Z'));
function pricePeriod(row) {
  if (row.version_id === null) {
    return (
      'Vigencia sin registrar · ventas ' +
      sqlDate(row.first_sale).toLocaleDateString('es-MX') +
      ' a ' +
      sqlDate(row.last_sale).toLocaleDateString('es-MX')
    );
  }
  const time = (value) => sqlDate(value).toLocaleString('es-MX');
  return (
    (row.valid_from ? time(row.valid_from) : 'Inicio sin registrar') +
    ' → ' +
    (row.valid_to ? time(row.valid_to) : 'Vigente')
  );
}
function ProductSales({ data }) {
  return (
    <div className="account split report-detail">
      <section className="panel">
        <h2>Ventas por platillo</h2>
        {data.products.map((p) => (
          <div className="line" key={p.id}>
            <div className="row between">
              <strong>{p.name}</strong>
              <b>{money(p.sales)}</b>
            </div>
            <p>{p.quantity} unidades</p>
          </div>
        ))}
        {!data.products.length && <Empty title="Sin platillos" />}
      </section>
      <section className="panel">
        <h2>Ventas por vigencia de precio</h2>
        {data.prices.map((p) => (
          <div
            className="line"
            key={p.product_id + ':' + p.version_id + ':' + p.price}
          >
            <div className="row between">
              <strong>
                {p.name} · {money(p.price)}
              </strong>
              <b>{money(p.sales)}</b>
            </div>
            <p>
              {pricePeriod(p)} · {p.quantity} unidades
            </p>
          </div>
        ))}
        {!data.prices.length && <Empty title="Sin precios para el periodo" />}
      </section>
    </div>
  );
}
function ReportChart({ title, rows }) {
  const max = rows.reduce((largest, row) => Math.max(largest, row.sales), 0);
  return (
    <section className="panel">
      <h2>{title}</h2>
      {max === 0 ? (
        <Empty title="Sin ventas en el periodo" />
      ) : (
        <ul className="chart-list">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="row between">
                <strong>{row.label}</strong>
                <span>{money(row.sales)}</span>
              </div>
              <div className="chart-track" aria-hidden="true">
                <span style={{ width: (100 * row.sales) / max + '%' }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
function ReportCharts({ data }) {
  const days = new Map();
  for (const ticket of data.tickets) {
    const day = localDay(sqlDate(ticket.paid_at));
    const row = days.get(day) ?? {
      label: day,
      sales: 0,
      tips: 0,
      orders: 0,
      guests: 0,
    };
    row.sales += ticket.sales;
    row.tips += ticket.tips;
    row.orders++;
    row.guests += ticket.guests ?? 0;
    days.set(day, row);
  }
  const timeline = [...days.values()].sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  const paymentRows = data.methods.map((row) => ({
    label: methods[row.method],
    sales: row.sales,
  }));
  return (
    <div className="report-detail">
      <div className="account split">
        <ReportChart title="Ventas por día" rows={timeline} />
        <ReportChart title="Ventas por método" rows={paymentRows} />
      </div>
      <section className="panel report-detail">
        <h2>Detalle por día</h2>
        {timeline.length === 0 ? (
          <Empty title="Sin cuentas en el periodo" />
        ) : (
          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  {[
                    'Fecha',
                    'Cuentas',
                    'Clientes registrados',
                    'Ventas',
                    'Propinas',
                  ].map((name) => (
                    <th key={name} scope="col">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {timeline.map((day) => (
                  <tr key={day.label}>
                    <th scope="row">{day.label}</th>
                    <td>{day.orders}</td>
                    <td>{day.guests}</td>
                    <td>{money(day.sales)}</td>
                    <td>{money(day.tips)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ============================================================
// FILTROS Y CONSULTA DE VENTAS
// ============================================================
export function Reports({ report, user }) {
  const [from, setFrom] = useState(() => localDay(new Date()));
  const [to, setTo] = useState(from);
  const [seller, setSeller] = useState('');
  const [method, setMethod] = useState('');
  const [product, setProduct] = useState('');
  const [reportView, setReportView] = useState('detail');
  const start = new Date(from + 'T00:00:00'),
    end = new Date(to + 'T00:00:00');
  const valid =
    Number.isFinite(+start) && Number.isFinite(+end) && start <= end;
  let path = null;
  if (valid) {
    end.setDate(end.getDate() + 1);
    const params = new URLSearchParams({
      from: start.toISOString(),
      to: end.toISOString(),
    });
    if (seller) params.set('seller', seller);
    if (method) params.set('method', method);
    if (product) params.set('product', product);
    path = '/reports?' + params;
  }
  const [data, refresh, current] = useFeed(path, report, null);
  function exportCsv() {
    const selectedSeller = data.options.sellers?.find(
      (person) => String(person.id) === seller,
    );
    const csv = salesCsv(data, {
      from,
      to,
      seller: selectedSeller?.username || 'Todos',
      method: methods[method] || 'Todos',
      product:
        data.options.products.find((dish) => String(dish.id) === product)
          ?.name || 'Todos',
    });
    const url = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    const download = document.createElement('a');
    download.href = url;
    download.download = 'ventas-' + from + '-' + to + '.csv';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">RESULTADOS</p>
          <h1>Reportes de ventas</h1>
          <p>Consulta ventas cobradas, propinas y métodos de pago.</p>
        </div>
        <div className="row report-actions">
          <button
            className="secondary"
            aria-label="Actualizar"
            disabled={!valid}
            onClick={refresh}
          >
            <RefreshCw size={16} /> Actualizar
          </button>
          <button
            className="primary"
            disabled={!valid || !current || !data}
            onClick={exportCsv}
          >
            Exportar CSV
          </button>
        </div>
      </header>
      <div className="filters panel">
        <label>
          Desde
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {user.role === 'admin' && (
          <label>
            Usuario que cobró
            <select value={seller} onChange={(e) => setSeller(e.target.value)}>
              <option value="">Todos</option>
              {data?.options.sellers?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} (@{u.username})
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Método de pago
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(methods).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Platillo
          <select value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">Todos</option>
            {data?.options.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(method || product) && (
        <p className="muted report-detail">
          Los totales incluyen la cuenta completa cuando coincide con los
          filtros. El desglose de platillos se limita al platillo seleccionado.
        </p>
      )}
      {!valid && <p className="error">Selecciona un rango válido.</p>}
      {valid && !current && <p role="status">Cargando reporte…</p>}
      {valid && current && data && (
        <>
          <div className="stats report-stats">
            {[
              ['Ventas', money(data.summary.sales), BarChart3],
              ['Propinas', money(data.summary.tips), CreditCard],
              ['Cuentas cobradas', data.summary.orders, ReceiptText],
              ['Clientes atendidos', data.summary.guests, Users],
            ].map(([label, value, Icon]) => (
              <div className="stat" key={label}>
                <span className="status-icon free">
                  <Icon size={20} />
                </span>
                <div>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              </div>
            ))}
          </div>
          {data.summary.unknownGuests > 0 && (
            <p className="muted report-detail">
              Cuentas sin número de clientes registrado:{' '}
              {data.summary.unknownGuests}.
            </p>
          )}
          <div className="tabs report-detail" aria-label="Vista de reportes">
            {[
              ['detail', 'Detalle'],
              ['charts', 'Gráficas y tablas'],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={id === reportView}
                className={id === reportView ? 'selected' : ''}
                onClick={() => setReportView(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {reportView === 'charts' ? (
            <ReportCharts data={data} />
          ) : (
            <>
              <div className="account split">
                <section className="panel">
                  <h2>Ventas por método</h2>
                  {data.methods.length ? (
                    data.methods.map((m) => (
                      <div key={m.method} className="line">
                        <div className="row between">
                          <strong>{methods[m.method]}</strong>
                          <b>{money(m.sales)}</b>
                        </div>
                        <p>Propinas {money(m.tips)}</p>
                      </div>
                    ))
                  ) : (
                    <Empty title="Sin pagos en el periodo" />
                  )}
                </section>
                <section className="panel">
                  <h2>Cuentas cobradas</h2>
                  {data.tickets.length ? (
                    data.tickets.map((t) => (
                      <div className="line" key={t.id}>
                        <div className="row between">
                          <strong>
                            #{t.id} · {t.name}
                          </strong>
                          <b>{money(t.sales)}</b>
                        </div>
                        <p>
                          {sqlDate(t.paid_at).toLocaleString('es-MX')} · Propina{' '}
                          {money(t.tips)}
                          {t.cash_change
                            ? ' · Cambio ' + money(t.cash_change)
                            : ''}
                          {t.guests ? ' · ' + t.guests + ' clientes' : ''}
                        </p>
                        {data.activity && (
                          <p>
                            Abrió @{t.opened_by} ·{' '}
                            {t.paid_by
                              ? 'Cobró @' + t.paid_by
                              : 'Sin cajero registrado'}
                          </p>
                        )}
                      </div>
                    ))
                  ) : (
                    <Empty title="Sin cuentas en el periodo" />
                  )}
                </section>
              </div>
              <ProductSales data={data} />
              {data.activity && <StaffActivity activity={data.activity} />}
            </>
          )}
        </>
      )}
    </>
  );
}
