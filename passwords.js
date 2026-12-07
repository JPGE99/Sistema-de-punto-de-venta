// Deriva y almacena verificadores de contraseña con una sal aleatoria.

import { randomBytes, scryptSync } from 'node:crypto';

export const derive = (password, salt) => scryptSync(password, salt, 64);

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + derive(password, salt).toString('hex');
}
