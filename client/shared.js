// Centraliza las llamadas a la API, la actualización de datos y el formato compartido.

import { useEffect, useState } from 'react';

// ============================================================
// FORMATO Y ETIQUETAS
// ============================================================

export const money = (cents) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(
    cents / 100,
  );

export const roles = {
  admin: 'Administrador',
  mesero: 'Mesero',
  cajero: 'Cajero',
  cocina: 'Cocina',
};
export const methods = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
};

/** Convierte pesos ingresados en el formulario a centavos enteros. Devuelve NaN si el formato es inválido. */
export function cents(value) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return NaN;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

// ============================================================
// API Y ACTUALIZACIÓN DE DATOS
// ============================================================

export async function api(
  path,
  body,
  method = body === undefined ? 'GET' : 'POST',
) {
  const result = await fetch('/api' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await result.json();
  if (!result.ok) {
    if (result.status === 401 && path !== '/login' && path !== '/me')
      window.dispatchEvent(new Event('session-expired'));
    throw new Error(data.error);
  }
  return data;
}

// Comparte la recarga periódica entre las vistas que consultan la API.
export function useFeed(path, report, empty = []) {
  const [data, setData] = useState(empty);
  const [loadedPath, setLoadedPath] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    let latestRequest = 0;
    if (!path) return;
    // Descarta respuestas anteriores y las que llegan después de desmontar la vista.
    async function load() {
      const requestId = ++latestRequest;
      try {
        const result = await api(path);
        if (active && requestId === latestRequest) {
          setData(result);
          setLoadedPath(path);
        }
      } catch (e) {
        if (active && requestId === latestRequest) report(e.message);
      }
    }
    load();
    const timer = setInterval(load, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [path, version, report]);
  return [data, () => setVersion((v) => v + 1), loadedPath === path];
}
