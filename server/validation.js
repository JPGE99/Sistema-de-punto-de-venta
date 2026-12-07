// Convierte las validaciones de la API en errores HTTP gestionados por Express.

export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
export const check = (condition, message) => {
  if (!condition) fail(400, message);
};
