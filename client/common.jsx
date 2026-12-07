// Contiene elementos reutilizables de la interfaz y el formulario de acceso.

import React, { useEffect, useState } from 'react';
import { Armchair, ArrowRight, ReceiptText, X } from 'lucide-react';

import { api } from './shared.js';

const status = {
  free: 'Disponible',
  assigned: 'Mesa asignada',
  pending: 'Orden pendiente',
  placed: 'Orden realizada',
  delivered: 'Orden entregada',
  cleaning: 'Pendiente de limpieza',
  ready: 'Lista',
  draft: 'Sin enviar',
  queued: 'En cola',
  preparing: 'En preparación',
  served: 'Entregado',
};

// ============================================================
// COMPONENTES COMPARTIDOS
// ============================================================
export function Logo() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <Armchair size={21} />
      </div>
      <div>
        Mesa<span>PUNTO DE VENTA</span>
      </div>
    </div>
  );
}
export function Badge({ state }) {
  return (
    <span className={'badge ' + state}>
      <i />
      {status[state]}
    </span>
  );
}
export function Empty({ icon: Icon = ReceiptText, title, detail }) {
  return (
    <div className="empty">
      <Icon size={27} />
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
    </div>
  );
}
export function Dialog({ title, onClose, children }) {
  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);
  return (
    <div className="backdrop" onClick={onClose}>
      <section
        className="dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="row between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Cerrar" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onLogin(await api('/login', { username, password }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <div className="login-cover">
        <Logo />
        <div>
          <span className="eyebrow">OPERACIÓN DE RESTAURANTE</span>
          <h1>
            Todo el servicio,
            <br />
            en una sola mesa.
          </h1>
        </div>
      </div>
      <div className="login-main">
        <form className="stack" onSubmit={submit}>
          <h1>Iniciar sesión</h1>
          <p className="muted">Accede a tu estación de trabajo.</p>
          <label>
            Usuario
            <input
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            Contraseña
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            Entrar <ArrowRight size={17} />
          </button>
        </form>
      </div>
    </main>
  );
}
