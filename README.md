# Mesa POS

Punto de venta de restaurante en español. Incluye mapa de mesas por zona, captura de pedidos, pantalla de cocina, cobro dividido y reportes de ventas en MXN.

La [documentación técnica y de pruebas](Documentación/sistema.json) describe los flujos, permisos, migraciones y contratos de la rama experimental.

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

1. Selecciona una mesa disponible, indica cuántos clientes llegaron y pulsa **Asignar mesa**. Si hace falta más capacidad, selecciona las mesas adicionales en el mismo diálogo.
2. Abre la cuenta, agrega platillos con sus modificadores o notas y envíalos a cocina. Cuando todas las partidas estén listas o entregadas, **Pedidos listos** muestra las que falta entregar. Puedes abrir esa pantalla en un monitor externo.
3. Registra la entrega y cobra en Caja. Puedes dividir el consumo entre métodos, registrar propina y ver el cambio en efectivo. Una vez cobrada y entregada la cuenta, marca la mesa como limpia para liberarla.
4. En **Reportes**, elige las fechas y aplica los filtros. Consulta **Gráficas y tablas** o descarga el conjunto filtrado con **Exportar CSV**.
5. Como Admin, abre **Menú** para añadir, editar, retirar o volver a publicar platillos. Puedes pegar una URL HTTPS de la imagen y escribir un modificador por línea.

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

El cobro registra pagos que se efectuaron en la terminal o por fuera del sistema. La aplicación incluye un menú inicial editable desde Admin. Para personalizar la distribución del salón, edita las mesas en la base de datos.

Para servir la compilación localmente, configura `POS_STATIC=1` y ejecuta `npm.cmd start` en PowerShell. Para usarlo desde tablets en otra máquina y con datos reales, usa HTTPS mediante un proxy inverso y `POS_MODE=production`. Define `POS_DB` con una ruta de base nueva y persistente y configura `POS_PASSWORD_ADMIN`, `POS_PASSWORD_MESERO`, `POS_PASSWORD_CAJERO` y `POS_PASSWORD_COCINA` con contraseñas de al menos doce caracteres antes del primer arranque. Estas variables crean cuentas faltantes. Usa `HOST` y `PORT` para ajustar la escucha según la ubicación del proxy.
