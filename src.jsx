// Monta la aplicación y coordina la sesión, la navegación y los avisos.

import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  ChefHat,
  CircleHelp,
  Clock3,
  CreditCard,
  Grid2X2,
  LogOut,
  ReceiptText,
  X,
} from 'lucide-react';
import { createRoot } from 'react-dom/client';

import { Logo, Dialog, Login } from './client/common.jsx';
import { api, roles } from './client/shared.js';
import { Tables } from './client/tables.jsx';
import { Account } from './client/account.jsx';
import { Kitchen, ReadyBoard } from './client/kitchen.jsx';
import { MenuAdmin } from './client/menu.jsx';
import { Reports } from './client/reports.jsx';
import './style.css';

// ============================================================
// NAVEGACIÓN POR ROL
// ============================================================
const navigation = [
  ['tables', 'Mesas', Grid2X2, ['admin', 'mesero', 'cajero']],
  ['kitchen', 'Cocina', ChefHat, ['admin', 'cocina']],
  ['ready', 'Pedidos listos', ReceiptText, ['admin', 'mesero', 'cocina']],
  ['cash', 'Caja', CreditCard, ['admin', 'cajero']],
  ['reports', 'Reportes', BarChart3, ['admin', 'cajero']],
  ['menu', 'Menú', ReceiptText, ['admin']],
];

// ============================================================
// SESIÓN Y VISTAS PRINCIPALES
// ============================================================
function App() {
  const [user, setUser] = useState(undefined);
  const [view, setView] = useState('tables');
  const [table, setTable] = useState(null);
  const [toast, setToast] = useState(null);
  const [help, setHelp] = useState(false);
  const [now, setNow] = useState(() => new Date());
  function signIn(value) {
    setUser(value);
    setView(value.role === 'cocina' ? 'kitchen' : 'tables');
    setTable(null);
    setToast(null);
  }
  useEffect(() => {
    api('/me')
      .then(signIn)
      .catch(() => setUser(null));
    const expired = () => {
      setUser(null);
      setHelp(false);
      setTable(null);
    };
    window.addEventListener('session-expired', expired);
    const clock = setInterval(() => setNow(new Date()), 30000);
    return () => {
      clearInterval(clock);
      window.removeEventListener('session-expired', expired);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  const report = React.useCallback(
    (message) => setToast({ message, error: true }),
    [],
  );
  const notify = (message) => setToast({ message, error: false });
  if (user === undefined)
    return <main className="loading">Cargando Mesa POS…</main>;
  if (!user) return <Login onLogin={signIn} />;
  if (
    new URLSearchParams(window.location.search).get('pantalla') === 'listos' &&
    ['admin', 'mesero', 'cocina'].includes(user.role)
  ) {
    return (
      <main className="content">
        <ReadyBoard report={report} user={user} external />
        {toast && (
          <p role="alert" className="error">
            {toast.message}
          </p>
        )}
      </main>
    );
  }
  async function logout() {
    try {
      await api('/logout', {});
      setUser(null);
      setHelp(false);
    } catch (e) {
      report(e.message);
    }
  }
  return (
    <div className="shell">
      <aside className="sidebar">
        <Logo />
        <div className="side-section">GENERAL</div>
        <nav aria-label="Principal">
          {navigation
            .filter(([, , , allowed]) => allowed.includes(user.role))
            .map(([key, label, Icon]) => (
              <button
                key={key}
                aria-label={label}
                className={key === view ? 'active' : ''}
                aria-current={key === view ? 'page' : undefined}
                onClick={() => {
                  setView(key);
                  setTable(null);
                }}
              >
                <Icon size={19} />
                <span>{label}</span>
              </button>
            ))}
        </nav>
        <div className="side-footer">
          <button aria-label="Ayuda" onClick={() => setHelp(true)}>
            <CircleHelp size={18} />
            <span>Ayuda</span>
          </button>
          <button aria-label="Cerrar sesión" onClick={logout}>
            <LogOut size={18} />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <div className="topbar">
          <div className="row top-date">
            <Clock3 size={16} />
            <span>
              {now.toLocaleDateString('es-MX', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </span>
          </div>
          <div className="row profile">
            <div className="avatar">{user.name.slice(0, 1)}</div>
            <div>
              <strong>{user.name}</strong>
              <small>{roles[user.role]}</small>
            </div>
          </div>
        </div>
        <main className="content">
          {(view === 'tables' || view === 'cash') &&
            (table ? (
              <Account
                key={table.order_id}
                table={table}
                user={user}
                cash={view === 'cash'}
                report={report}
                notify={notify}
                onBack={() => setTable(null)}
              />
            ) : (
              <Tables
                key={view}
                cash={view === 'cash'}
                user={user}
                report={report}
                onOpen={setTable}
              />
            ))}
          {view === 'kitchen' && <Kitchen report={report} />}
          {view === 'ready' && <ReadyBoard report={report} user={user} />}
          {view === 'reports' && <Reports report={report} user={user} />}
          {view === 'menu' && <MenuAdmin report={report} notify={notify} />}
        </main>
      </div>
      {toast && (
        <div
          role={toast.error ? 'alert' : 'status'}
          className={'toast ' + (toast.error ? 'error' : '')}
        >
          {toast.message}
          <button
            className="icon"
            aria-label="Cerrar aviso"
            onClick={() => setToast(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {help && (
        <Dialog title="Ayuda de Mesa POS" onClose={() => setHelp(false)}>
          <p className="muted">Las opciones dependen de tu rol.</p>
          <ul className="help-list">
            {(user.role === 'admin' || user.role === 'mesero') && (
              <li>
                Abre una mesa, agrega productos y envía el pedido a cocina.
              </li>
            )}
            {(user.role === 'admin' || user.role === 'cocina') && (
              <li>
                Actualiza el estado de las partidas conforme avanza la
                preparación.
              </li>
            )}
            {(user.role === 'admin' || user.role === 'cajero') && (
              <li>
                Selecciona una cuenta en Caja, registra uno o varios pagos y
                consulta las ventas en Reportes.
              </li>
            )}
          </ul>
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
