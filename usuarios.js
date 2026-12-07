// Administra usuarios y contraseñas de SQLite desde la terminal.

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { hashPassword } from './passwords.js';

const roles = ['admin', 'mesero', 'cajero', 'cocina'];

async function askPassword() {
  if (!process.stdin.isTTY)
    throw new Error('Ejecuta el comando en una terminal interactiva.');
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const input = createInterface({
    input: process.stdin,
    output: muted,
    terminal: true,
    historySize: 0,
  });
  const cancel = new AbortController();
  input.on('SIGINT', () => cancel.abort());
  async function ask(prompt) {
    process.stdout.write(prompt);
    try {
      return await input.question('', { signal: cancel.signal });
    } finally {
      process.stdout.write('\n');
    }
  }
  try {
    const password = await ask('Contraseña nueva: ');
    if (password.length < 12 || password.length > 200 || !password.trim()) {
      throw new Error('Usa una contraseña de 12 a 200 caracteres.');
    }
    if (password !== (await ask('Repite la contraseña: ')))
      throw new Error('Las contraseñas no coinciden.');
    return hashPassword(password);
  } finally {
    input.close();
    process.stdin.pause();
  }
}

async function main() {
  const [action, rawUser, role, rawName, ...extra] = process.argv.slice(2);
  const username = rawUser?.trim().toLowerCase();
  const name = rawName?.trim();
  const creating =
    action === 'crear' && roles.includes(role) && name && name.length <= 100;
  const changing = action === 'clave' && role === undefined;
  if (
    !/^[a-z0-9_.-]{1,60}$/.test(username ?? '') ||
    extra.length ||
    (!creating && !changing)
  ) {
    throw new Error(
      'Uso: node usuarios.js crear <usuario> <admin|mesero|cajero|cocina> "<nombre>"\n     node usuarios.js clave <usuario>',
    );
  }
  const path = process.env.POS_DB || 'data/pos.sqlite';
  if (!existsSync(path))
    throw new Error(
      'Base de datos inexistente. Inicia Mesa POS primero o revisa POS_DB.',
    );

  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=5000');
    const find = db.prepare('SELECT id FROM users WHERE username=?');
    const existing = find.get(username);
    if (creating && existing) throw new Error('Ese usuario ya existe.');
    if (changing && !existing) throw new Error('Ese usuario no existe.');
    const password = await askPassword();
    db.exec('BEGIN IMMEDIATE');
    try {
      if (creating) {
        if (find.get(username)) throw new Error('Ese usuario ya existe.');
        db.prepare(
          'INSERT INTO users(username,name,role,password) VALUES(?,?,?,?)',
        ).run(username, name, role, password);
      } else {
        const changed = db
          .prepare('UPDATE users SET password=? WHERE id=? AND username=?')
          .run(password, existing.id, username);
        if (!changed.changes) throw new Error('Ese usuario ya no existe.');
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(existing.id);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    console.log(
      creating
        ? 'Usuario creado.'
        : 'Contraseña actualizada. Se cerraron las sesiones de ese usuario.',
    );
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(
    error.name === 'AbortError' ? 'Operación cancelada.' : error.message,
  );
  process.exitCode = 1;
});
