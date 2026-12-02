# Mesa POS

Punto de venta de restaurante en español. Incluye mapa de mesas por zona, captura de pedidos, pantalla de cocina, cobro dividido y reportes de ventas en MXN.

## 1. Arquitectura

React renderiza una interfaz adaptable a escritorio, tablet y móvil. Tailwind participa en la compilación de estilos y Vite sirve el frontend en desarrollo. Express sirve la API y el frontend desde el mismo origen. SQLite guarda los datos en `data/pos.sqlite` mediante el módulo integrado de Node.js. Las vistas de operación consultan el estado cada cuatro segundos y se pueden actualizar manualmente.

```text
React / Tailwind → API Express → SQLite
   Mesas → Pedido → Cocina → Caja → Reportes
```

## 2. Modelo de datos

| Entidad | Responsabilidad |
| --- | --- |
| `users` y `sessions` | Identidad, rol y sesión con caducidad. Las contraseñas usan scrypt con sal individual. |
| `dining_tables` | Nombre, zona y capacidad de cada mesa. |
| `products` | Menú, categorías, precio y opciones de modificación. |
| `orders` | Cuenta vinculada a una mesa y a quien la abrió. SQLite permite una cuenta abierta por mesa. |
| `items` | Cantidad, precio capturado, modificadores, nota y estado de cocina. |
| `payments` | Uno o varios métodos por cuenta, cada uno con importe y propina. |

Los importes se guardan en centavos. Express valida que los pagos cubran el consumo exacto. El registro de los pagos y el cierre de la cuenta ocurren en una sola transacción. El reporte usa los límites del día según la zona horaria del navegador y consulta los cobros almacenados en UTC.

## 3. Código y ejecución

Requiere Node.js 22.13 o superior. En PowerShell de Windows, usa `npm.cmd` para ejecutar npm con la política de scripts actual. En macOS o Linux, usa `npm`.

```powershell
npm.cmd ci
npm.cmd run dev
```

Abre [Mesa POS](http://127.0.0.1:3000). La base de demostración incluye doce mesas, dos zonas y ocho productos.

| Usuario | Funciones |
| --- | --- |
| `admin` | Acceso a mesas, pedidos, cocina, caja y reportes. |
| `mesero` | Abre cuentas, agrega partidas, envía comandas y marca entregas. |
| `cajero` | Consulta cuentas, registra cobros y ve reportes. |
| `cocina` | Consulta comandas, inicia preparación y actualiza el estado. |

Los cuatro usuarios de demostración usan la contraseña `Mesa2026!`. Para simular estaciones simultáneas, usa perfiles de navegador separados o usa Admin para recorrer todas las vistas.

1. Abre una mesa, selecciona un producto y añade modificadores o notas.
2. Envía las partidas a cocina. En Cocina, inicia la preparación y marca la partida como lista.
3. Registra la entrega y abre la cuenta en Caja. Para dividir el consumo, ajusta el importe inicial y agrega otro pago. Puedes registrar efectivo, tarjeta o transferencia con propina por cada pago.
4. Abre Reportes y elige el periodo para consultar ventas, propinas, cuentas y totales por método.

En Reportes, Admin también ve las aperturas por usuario y mesa, y los cobros por usuario con ventas y propinas. Las aperturas se filtran por su fecha de creación y los cobros por su fecha de pago. Una cuenta vacía que se libera se elimina del registro operativo y queda fuera de la métrica. Si un cobro anterior a esta función carece de cajero asociado, aparece como «Sin cajero registrado».

`schema.sql` define las tablas. `server.js` contiene la API y la siembra inicial. `src.jsx` contiene las vistas y `style.css` define el diseño responsive.

## 4. Gestión de usuarios

Desde la carpeta del proyecto, puedes crear cuentas y cambiar contraseñas en la base existente.

```powershell
node usuarios.js crear ana mesero "Ana García"
node usuarios.js clave admin
```

Los roles disponibles son `admin`, `mesero`, `cajero` y `cocina`. El comando solicita una contraseña de 12 a 200 caracteres y la confirma con entrada oculta. Cambiar una contraseña cierra las sesiones activas de esa cuenta. Si el servidor usa `POS_DB`, define el mismo valor en la terminal antes de ejecutar el comando.

## 5. Compilación y pruebas

```powershell
npm.cmd run build
npm.cmd test
```

El cobro registra pagos que se efectuaron en la terminal o por fuera del sistema. La aplicación incluye un menú inicial y requiere edición de los datos para personalizar ese catálogo y la distribución del salón.

Para servir la compilación localmente, configura `POS_STATIC=1` y ejecuta `npm.cmd start` en PowerShell. Para usarlo desde tablets en otra máquina y con datos reales, usa HTTPS mediante un proxy inverso y `POS_MODE=production`. Define `POS_DB` con una ruta de base nueva y persistente y configura `POS_PASSWORD_ADMIN`, `POS_PASSWORD_MESERO`, `POS_PASSWORD_CAJERO` y `POS_PASSWORD_COCINA` con contraseñas de al menos doce caracteres antes del primer arranque. Estas variables crean cuentas faltantes. Usa `HOST` y `PORT` para ajustar la escucha según la ubicación del proxy.
