// Configura Express, registra las rutas de la API y sirve la interfaz.

import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { demo } from './server/database.js';
import { registerAuthRoutes } from './server/auth.js';
import { registerTableRoutes, registerOrderRoutes } from './server/orders.js';
import { registerMenuRoutes } from './server/menu.js';
import { registerKitchenRoutes } from './server/kitchen.js';
import { registerCashRoutes } from './server/cash.js';

// ============================================================
// CONFIGURACIÓN Y RUTAS DE LA API
// ============================================================

const app = express();
app.use('/api', express.json({ limit: '32kb' }));

registerAuthRoutes(app);
registerTableRoutes(app);
registerMenuRoutes(app);
registerOrderRoutes(app);
registerKitchenRoutes(app);
registerCashRoutes(app);

// ============================================================
// GESTIÓN DE ERRORES
// ============================================================

app.use('/api', (req, res) =>
  res.status(404).json({ error: 'Ruta inexistente.' }),
);
app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({
    error:
      err.status && err.status < 500
        ? err.type === 'entity.parse.failed'
          ? 'JSON inválido.'
          : err.message
        : 'No se pudo completar la operación.',
  });
});

// ============================================================
// INTERFAZ WEB Y ARRANQUE
// ============================================================

if (process.env.POS_STATIC === '1' || !demo) {
  if (!existsSync('dist/index.html'))
    throw new Error('Ejecuta npm run build primero.');
  app.use(express.static('dist'));
  app.get(/.*/, (req, res) => res.sendFile(resolve('dist/index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configLoader: 'runner',
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT || 3000);
app.listen(port, process.env.HOST || '127.0.0.1', () =>
  console.log('Mesa POS · puerto ' + port),
);
