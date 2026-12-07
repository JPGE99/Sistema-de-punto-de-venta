// Genera el CSV de ventas con sus filtros, importes y actividad disponible.

export function salesCsv(data, filters) {
  const mxn = (cents) => (cents / 100).toFixed(2);
  const unknown = 'Sin registro';
  const { summary, methods, tickets, products, prices, activity } = data;
  const actors = activity ? ['Abrió', 'Cobró'] : [];
  const rows = [
    ['Reporte de ventas Mesa POS'],
    ['Desde', 'Hasta', 'Usuario que cobró', 'Método de pago', 'Platillo'],
    [filters.from, filters.to, filters.seller, filters.method, filters.product],
    [],
    [
      'Cuentas',
      'Ventas MXN',
      'Propinas MXN',
      'Clientes registrados',
      'Cuentas sin cantidad de clientes',
    ],
    [
      summary.orders,
      mxn(summary.sales),
      mxn(summary.tips),
      summary.guests,
      summary.unknownGuests,
    ],
    [],
    ['Método', 'Ventas MXN', 'Propinas MXN'],
    ...methods.map((row) => [row.method, mxn(row.sales), mxn(row.tips)]),
    [],
    [
      'Cuenta',
      'Fecha UTC',
      'Mesa',
      'Clientes',
      'Ventas MXN',
      'Propinas MXN',
      'Cambio MXN',
      ...actors,
    ],
    ...tickets.map((row) => [
      row.id,
      row.paid_at,
      row.name,
      row.guests ?? unknown,
      mxn(row.sales),
      mxn(row.tips),
      mxn(row.cash_change),
      ...(activity ? [row.opened_by, row.paid_by ?? unknown] : []),
    ]),
    [],
    ['Platillo', 'Unidades', 'Ventas MXN'],
    ...products.map((row) => [row.name, row.quantity, mxn(row.sales)]),
    [],
    [
      'Platillo',
      'Precio MXN',
      'Desde UTC',
      'Hasta UTC',
      'Primera venta UTC',
      'Última venta UTC',
      'Unidades',
      'Ventas MXN',
    ],
    ...prices.map((row) => [
      row.name,
      mxn(row.price),
      row.valid_from ?? unknown,
      row.valid_to ?? (row.version_id === null ? unknown : 'Vigente'),
      row.first_sale ?? '',
      row.last_sale ?? '',
      row.quantity,
      mxn(row.sales),
    ]),
  ];
  if (activity)
    rows.push(
      [],
      ['Usuario que cobró', 'Cuentas', 'Ventas MXN', 'Propinas MXN'],
      ...activity.paidBy.map((row) => [
        row.username ?? unknown,
        row.orders,
        mxn(row.sales),
        mxn(row.tips),
      ]),
      [],
      ['Cuenta abierta', 'Mesa', 'Usuario', 'Fecha de apertura UTC', 'Estado'],
      ...activity.opened.map((row) => [
        row.id,
        row.table_name,
        row.username,
        row.created_at,
        row.status,
      ]),
    );
  // Protege los campos de texto que una hoja de cálculo podría interpretar como fórmulas.
  const cell = (value) => {
    const text = String(value ?? '');
    const safe =
      typeof value === 'string' && /^(?:\s*[=+@-]|[\t\r\n])/.test(text)
        ? "'" + text
        : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return (
    '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
  );
}
