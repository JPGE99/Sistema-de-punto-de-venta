// Calcula cobertura del cobro, propina y cambio a partir de importes en centavos.

/** Calcula el cambio. Un excedente solo se cubre si queda efectivo aplicado al cobro. */
export function settlement(payments, total) {
  const received = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const cash = payments
    .filter((payment) => payment.method === 'efectivo')
    .reduce((sum, payment) => sum + payment.amount, 0);
  const tip = payments.reduce((sum, payment) => sum + payment.tip, 0);
  const change = Math.max(0, received - total);
  return {
    received,
    tip,
    change,
    covered: received >= total && (change === 0 || cash > change),
  };
}
