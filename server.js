import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { derive, hashPassword } from './passwords.js';
import { settlement } from './settlement.js';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = express();
mkdirSync('data', { recursive: true });
const db = new DatabaseSync(process.env.POS_DB || 'data/pos.sqlite');
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
db.exec(readFileSync('schema.sql', 'utf8'));
const get = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const value = fn(); db.exec('COMMIT'); return value; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
const hash = token => createHash('sha256').update(token).digest('hex');
const demo = process.env.POS_MODE !== 'production';
tx(() => {
  if (!all('PRAGMA table_info(users)').some(column=>column.name==='color')) db.exec('ALTER TABLE users ADD COLUMN color TEXT');
  if (!all('PRAGMA table_info(items)').some(column=>column.name==='sent_by')) db.exec('ALTER TABLE items ADD COLUMN sent_by INTEGER REFERENCES users');
  if (!all('PRAGMA table_info(items)').some(column=>column.name==='price_version_id')) db.exec('ALTER TABLE items ADD COLUMN price_version_id INTEGER REFERENCES product_prices');
  const productColumns=all('PRAGMA table_info(products)').map(column=>column.name);
  if (!productColumns.includes('active')) db.exec('ALTER TABLE products ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))');
  if (!productColumns.includes('image_url')) db.exec("ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
  const columns=all('PRAGMA table_info(orders)').map(column=>column.name);
  if (!columns.includes('paid_by')) {
    db.exec('ALTER TABLE orders ADD COLUMN paid_by INTEGER REFERENCES users');
  }
  if (!columns.includes('guests')) db.exec('ALTER TABLE orders ADD COLUMN guests INTEGER CHECK(guests>0)');
  if (!columns.includes('cash_change')) db.exec('ALTER TABLE orders ADD COLUMN cash_change INTEGER NOT NULL DEFAULT 0 CHECK(cash_change>=0)');
  if (!columns.includes('cleaned_at')) {
    db.exec('ALTER TABLE orders ADD COLUMN cleaned_at TEXT');
    db.exec("UPDATE orders SET cleaned_at=COALESCE(paid_at,CURRENT_TIMESTAMP) WHERE status='paid'");
  }
  db.exec(`CREATE VIEW IF NOT EXISTS active_table_accounts AS
    SELECT table_id,id AS order_id FROM orders WHERE cleaned_at IS NULL
    UNION ALL
    SELECT x.table_id,x.order_id FROM order_extra_tables x JOIN orders o ON o.id=x.order_id WHERE o.cleaned_at IS NULL`);
});
tx(() => {
  for (const [username, name] of [['admin','Administrador'],['mesero','Mesero'],['cajero','Cajero'],['cocina','Cocina']]) {
    if (get('SELECT id FROM users WHERE username=?', username)) continue;
    const password = process.env['POS_PASSWORD_' + username.toUpperCase()] || (demo ? 'Mesa2026!' : '');
    if (password.length < 12 && !demo) throw new Error('Configura una contraseña de 12 caracteres para ' + username);
    run('INSERT INTO users(username,name,role,password) VALUES(?,?,?,?)', username, name, username, hashPassword(password));
  }
  for (let id=1; id<=12; id++) {
    run('INSERT OR IGNORE INTO dining_tables VALUES(?,?,?,?)', id, 'Mesa '+String(id).padStart(2,'0'), id<=8?'Salón principal':'Terraza', [2,4,4,6][(id-1)%4]);
  }
  const menu = [
    ['Guacamole de la casa','Entradas',12500,['Sin cebolla','Extra totopos']],
    ['Tostadas de atún','Entradas',16500,['Sin picante','Sin ajonjolí']],
    ['Tacos de arrachera','Platos fuertes',19800,['Sin cebolla','Sin cilantro','Salsa aparte']],
    ['Hamburguesa de la casa','Platos fuertes',18900,['Sin queso','Sin cebolla','Salsa aparte']],
    ['Ensalada de temporada','Platos fuertes',15500,['Sin queso','Aderezo aparte']],
    ['Limonada mineral','Bebidas',6500,['Sin hielo','Sin azúcar']],
    ['Agua de jamaica','Bebidas',5500,['Sin hielo','Sin azúcar']],
    ['Flan de vainilla','Postres',8500,['Sin caramelo']]
  ];
  menu.forEach(([name,category,price,mods],index) => run('INSERT OR IGNORE INTO products(id,name,category,price,modifiers) VALUES(?,?,?,?,?)',index+1,name,category,price,JSON.stringify(mods)));
  db.exec(`INSERT INTO product_prices(product_id,price)
    SELECT id,price FROM products p WHERE NOT EXISTS(SELECT 1 FROM product_prices v WHERE v.product_id=p.id AND v.valid_to IS NULL)`);
});

app.use('/api', express.json({limit:'32kb'}));
const cookieName = demo ? 'mesa_session' : '__Host-mesa_session';
const tokenFrom = req => req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.split('=')[1] || '';
const cookieOptions = {httpOnly:true, sameSite:'strict', secure:!demo, path:'/'};
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const check = (condition, message) => { if (!condition) fail(400,message); };
const attempts = new Map();
app.post('/api/login', (req,res) => {
  const {username,password} = req.body || {};
  check(typeof username==='string' && username.length<=60 && typeof password==='string' && password.length<=200,'Credenciales inválidas.');
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
  const entry = attempts.get(req.ip) || {count:0,until:now+60000};
  if (entry.count>=12) fail(429,'Demasiados intentos. Intenta de nuevo en un minuto.');
  entry.count++; attempts.set(req.ip,entry);
  const user = get('SELECT * FROM users WHERE username=?',username.trim().toLowerCase());
  const [salt,expected] = user ? user.password.split(':') : ['invalid', '0'.repeat(128)];
  if (!timingSafeEqual(derive(password,salt),Buffer.from(expected,'hex')) || !user) fail(401,'Usuario o contraseña incorrectos.');
  const token = randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires<=? OR token=?',now,hash(tokenFrom(req)));
  run('INSERT INTO sessions VALUES(?,?,?)',hash(token),user.id,now+12*3600000);
  res.cookie(cookieName,token,{...cookieOptions,maxAge:12*3600000}).json({name:user.name,role:user.role});
});
app.use('/api',(req,res,next) => {
  req.user=get('SELECT u.id,u.name,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?',hash(tokenFrom(req)),Date.now());
  if (!req.user) return res.status(401).json({error:'Inicia sesión para continuar.'});
  next();
});
const permit = (...roles) => (req,res,next) => {
  if (req.user.role!=='admin' && !roles.includes(req.user.role)) fail(403,'Tu rol no tiene permiso para esta acción.');
  next();
};
const openOrder = id => {
  const order=get("SELECT * FROM orders WHERE id=? AND status='open'",id);
  if (!order) fail(409,'La cuenta ya no está abierta.');
  return order;
};
const orderItems = id => all('SELECT * FROM items WHERE order_id=? ORDER BY id',id).map(item=>({...item,modifiers:JSON.parse(item.modifiers)}));
app.get('/api/me',(req,res)=>res.json(req.user));
app.post('/api/logout',(req,res)=>{
  run('DELETE FROM sessions WHERE token=?',hash(tokenFrom(req)));
  res.clearCookie(cookieName,cookieOptions).json({});
});
app.get('/api/tables',permit('mesero','cajero'),(req,res)=>res.json(all(`
SELECT t.*,o.id AS order_id,o.table_id AS primary_table_id,o.status AS order_status,o.guests,
COALESCE(SUM(i.price*i.quantity),0) AS total,
CASE WHEN o.id IS NULL THEN 'free'
WHEN o.status='paid' AND SUM(i.state='served')=COUNT(i.id) THEN 'cleaning'
WHEN COUNT(i.id)=0 THEN 'assigned'
WHEN SUM(i.state='draft')>0 THEN 'pending'
WHEN SUM(i.state='served')=COUNT(i.id) THEN 'delivered'
ELSE 'placed' END AS state
FROM dining_tables t LEFT JOIN active_table_accounts a ON a.table_id=t.id
LEFT JOIN orders o ON o.id=a.order_id
LEFT JOIN items i ON i.order_id=o.id GROUP BY t.id ORDER BY t.id`)));
const decodeProduct=p=>({...p,modifiers:JSON.parse(p.modifiers)});
app.get('/api/products',permit('mesero'),(req,res)=>res.json(all('SELECT * FROM products WHERE active=1 ORDER BY id').map(decodeProduct)));
app.get('/api/menu',permit(),(req,res)=>res.json(all('SELECT * FROM products ORDER BY active DESC,category,name,id').map(decodeProduct)));
function productInput(body) {
  const {name,category,price,modifiers,imageUrl=''}=body || {};
  const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=max;
  check(text(name,100)&&text(category,60),'Indica un nombre y una categoría válidos.');
  check(Number.isSafeInteger(price)&&price>0&&price<=100000000,'El precio debe ser mayor que cero.');
  check(Array.isArray(modifiers)&&modifiers.length<=30&&modifiers.every(value=>text(value,80)),'Modificadores inválidos.');
  let url;
  try { url=new URL(imageUrl); } catch { /* Una URL vacía representa un platillo sin foto. */ }
  check(imageUrl===''||(typeof imageUrl==='string'&&imageUrl.length<=2048&&url?.protocol==='https:'&&!url.username&&!url.password),'Usa una URL HTTPS para la imagen.');
  return [name.trim(),category.trim(),price,JSON.stringify([...new Set(modifiers.map(value=>value.trim()))]),imageUrl];
}
const priceTime=()=>new Date().toISOString();
app.post('/api/menu',permit(),(req,res)=>res.status(201).json(tx(()=>{
  const values=productInput(req.body);
  const id=Number(run('INSERT INTO products(name,category,price,modifiers,image_url) VALUES(?,?,?,?,?)',...values).lastInsertRowid);
  run('INSERT INTO product_prices(product_id,price,valid_from) VALUES(?,?,?)',id,values[2],priceTime());
  return {id};
})));
app.put('/api/menu/:id',permit(),(req,res)=>res.json(tx(()=>{
  const current=get('SELECT id,price FROM products WHERE id=?',req.params.id);
  if (!current) fail(404,'Platillo inexistente.');
  const values=productInput(req.body);
  run('UPDATE products SET name=?,category=?,price=?,modifiers=?,image_url=? WHERE id=?',...values,current.id);
  if (current.price!==values[2]) {
    const now=priceTime();
    run('UPDATE product_prices SET valid_to=? WHERE product_id=? AND valid_to IS NULL',now,current.id);
    run('INSERT INTO product_prices(product_id,price,valid_from) VALUES(?,?,?)',current.id,values[2],now);
  }
  return {};
})));
app.patch('/api/menu/:id/availability',permit(),(req,res)=>{
  check(typeof req.body?.active==='boolean','Disponibilidad inválida.');
  if (!run('UPDATE products SET active=? WHERE id=?',Number(req.body.active),req.params.id).changes) fail(404,'Platillo inexistente.');
  res.json({});
});
app.post('/api/tables/:id/open',permit('mesero'),(req,res)=>res.json(tx(()=>{
  const table=get('SELECT id,seats FROM dining_tables WHERE id=?',req.params.id);
  if (!table) fail(404,'Mesa inexistente.');
  const {guests,extraTableIds=[]}=req.body || {};
  check(Number.isInteger(guests) && guests>0,'Indica el número de clientes.');
  check(Array.isArray(extraTableIds) && extraTableIds.every(id=>Number.isSafeInteger(id)&&id!==table.id)
    && new Set(extraTableIds).size===extraTableIds.length,'Selección de mesas inválida.');
  let capacity=0;
  for (const id of [table.id,...extraTableIds]) {
    const selected=get('SELECT seats FROM dining_tables WHERE id=?',id);
    if (!selected || get('SELECT order_id FROM active_table_accounts WHERE table_id=?',id)) fail(409,'Una de las mesas ya no está disponible.');
    capacity+=selected.seats;
  }
  check(guests<=capacity,'La capacidad de las mesas es insuficiente.');
  const id=Number(run('INSERT INTO orders(table_id,user_id,guests) VALUES(?,?,?)',table.id,req.user.id,guests).lastInsertRowid);
  for (const tableId of extraTableIds) run('INSERT INTO order_extra_tables VALUES(?,?)',id,tableId);
  return {id};
})));
app.post('/api/orders/:id/clean',permit('mesero'),(req,res)=>res.json(tx(()=>{
  const changed=run(`UPDATE orders SET cleaned_at=CURRENT_TIMESTAMP WHERE id=? AND status='paid' AND cleaned_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM items WHERE order_id=orders.id AND state<>'served')`,req.params.id);
  if (!changed.changes) fail(409,'La cuenta debe estar cobrada y entregada antes de marcar la limpieza.');
  return {};
})));
app.get('/api/orders/:id',permit('mesero','cajero'),(req,res)=>{
  const order=get('SELECT * FROM orders WHERE id=?',req.params.id);
  if (!order) fail(404,'Cuenta inexistente.');
  res.json({...order,items:orderItems(order.id)});
});
app.post('/api/orders/:id/items',permit('mesero'),(req,res)=>res.json(tx(()=>{
  const order=openOrder(req.params.id);
  const {productId,quantity,modifiers,note}=req.body || {};
  check(Number.isInteger(productId),'Producto inválido.');
  const product=get('SELECT * FROM products WHERE active=1 AND id=?',productId);
  check(product && Number.isInteger(quantity) && quantity>=1 && quantity<=99,'Producto o cantidad inválidos.');
  const options=JSON.parse(product.modifiers);
  check(Array.isArray(modifiers) && modifiers.every(m=>options.includes(m)) && typeof note==='string' && note.length<=300,'Modificadores o nota inválidos.');
  let version=get('SELECT id,price FROM product_prices WHERE product_id=? AND valid_to IS NULL',product.id);
  if (!version || version.price!==product.price) {
    // Compatibilidad con catálogos editados directamente en SQLite.
    const now=priceTime();
    run('UPDATE product_prices SET valid_to=? WHERE product_id=? AND valid_to IS NULL',now,product.id);
    version={id:Number(run('INSERT INTO product_prices(product_id,price,valid_from) VALUES(?,?,?)',product.id,product.price,now).lastInsertRowid)};
  }
  run('INSERT INTO items(order_id,product_id,name,price,quantity,modifiers,note,price_version_id) VALUES(?,?,?,?,?,?,?,?)',order.id,product.id,product.name,product.price,quantity,JSON.stringify([...new Set(modifiers)]),note.trim(),version.id);
  return {items:orderItems(order.id)};
})));
app.delete('/api/orders/:id/items/:item',permit('mesero'),(req,res)=>res.json(tx(()=>{
  const order=openOrder(req.params.id);
  if (!run("DELETE FROM items WHERE id=? AND order_id=? AND state='draft'",req.params.item,order.id).changes) fail(409,'Solo puedes quitar líneas pendientes de envío.');
  return {items:orderItems(order.id)};
})));
app.delete('/api/orders/:id',permit('mesero'),(req,res)=>res.json(tx(()=>{
  const order=openOrder(req.params.id);
  if (get('SELECT id FROM items WHERE order_id=?',order.id)) fail(409,'La cuenta debe estar vacía.');
  run('DELETE FROM orders WHERE id=?',order.id);
  return {};
})));
app.post('/api/orders/:id/send',permit('mesero'),(req,res)=>res.json(tx(()=>{
  const order=openOrder(req.params.id);
  run("UPDATE items SET state='queued',sent_at=CURRENT_TIMESTAMP,sent_by=? WHERE order_id=? AND state='draft'",req.user.id,order.id);
  return {items:orderItems(order.id)};
})));
app.get('/api/kitchen',permit('cocina'),(req,res)=>{
  res.json(all(`SELECT i.*,t.name AS table_name FROM items i JOIN orders o ON o.id=i.order_id
  JOIN dining_tables t ON t.id=o.table_id WHERE i.state IN ('queued','preparing','ready')
  ORDER BY i.sent_at,i.id`).map(i=>({...i,modifiers:JSON.parse(i.modifiers)})));
});
const staffColors=['#236946','#245a8d','#7e3f83','#9a4a23','#8c3f51','#375d69','#53458c','#61651e'];
const staffColor=user=>user.color || staffColors[(user.id-1)%staffColors.length];
app.get('/api/ready',permit('mesero','cocina'),(req,res)=>{
  const items=all(`SELECT i.id,i.order_id,i.name,i.quantity,u.id AS sender_id,u.name AS sender,
    u.color,t.name AS table_name FROM items i JOIN orders o ON o.id=i.order_id
    JOIN dining_tables t ON t.id=o.table_id JOIN users u ON u.id=COALESCE(i.sent_by,o.user_id)
    WHERE i.state='ready' AND NOT EXISTS(
      SELECT 1 FROM items pending WHERE pending.order_id=i.order_id AND pending.state IN ('draft','queued','preparing')
    ) ORDER BY i.sent_at,i.id`);
  res.json(items.map(item=>({...item,color:staffColor({id:item.sender_id,color:item.color})})));
});
app.get('/api/staff-colors',permit(),(req,res)=>res.json(
  all("SELECT id,name,username,color FROM users WHERE role IN ('admin','mesero') ORDER BY name,id")
    .map(user=>({...user,color:staffColor(user)}))
));
app.patch('/api/staff-colors/:id',permit(),(req,res)=>{
  const color=req.body?.color;
  check(typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color),'Color inválido.');
  if (!run("UPDATE users SET color=? WHERE id=? AND role IN ('admin','mesero')",color,req.params.id).changes) fail(404,'Usuario inexistente.');
  res.json({});
});
app.post('/api/items/:id/state',permit('cocina','mesero'),(req,res)=>{
  const state=req.body?.state;
  const previous={preparing:'queued',ready:'preparing',served:'ready'}[state];
  check(['preparing','ready','served'].includes(state),'Estado inválido.');
  if (req.user.role==='mesero' && state!=='served') fail(403,'Solo cocina puede actualizar la preparación.');
  if (!run('UPDATE items SET state=? WHERE id=? AND state=?',state,req.params.id,previous).changes) fail(409,'La partida ya cambió de estado.');
  res.json({});
});
app.post('/api/orders/:id/pay',permit('cajero'),(req,res)=>res.json(tx(()=>{
  const current=get('SELECT * FROM orders WHERE id=?',req.params.id);
  if (current?.status==='paid') fail(409,'La cuenta ya está cobrada.');
  const order=openOrder(req.params.id);
  const items=orderItems(order.id);
  check(items.length && items.every(i=>i.state!=='draft'),'Envía todos los productos a cocina antes de cobrar.');
  const total=items.reduce((sum,i)=>sum+i.price*i.quantity,0);
  const payments=req.body?.payments;
  const money = value => Number.isSafeInteger(value) && value>=0 && value<=100000000;
  check(Array.isArray(payments) && payments.length>0 && payments.length<=20 && payments.every(p=>p && ['efectivo','tarjeta','transferencia'].includes(p.method) && money(p.amount) && p.amount>0 && money(p.tip)),'Pagos inválidos.');
  const {covered,change,tip}=settlement(payments,total);
  check(covered,'Cubre el total. Solo el efectivo puede generar cambio.');
  const netPayments=payments.filter(p=>p.method!=='efectivo');
  const cash=payments.filter(p=>p.method==='efectivo');
  if (cash.length) netPayments.push({method:'efectivo',amount:cash.reduce((sum,p)=>sum+p.amount,0)-change,tip:cash.reduce((sum,p)=>sum+p.tip,0)});
  for (const p of netPayments) run('INSERT INTO payments(order_id,method,amount,tip) VALUES(?,?,?,?)',order.id,p.method,p.amount,p.tip);
  run("UPDATE orders SET status='paid',paid_at=CURRENT_TIMESTAMP,paid_by=?,cash_change=? WHERE id=?",req.user.id,change,order.id);
  return {id:order.id,total,tip,change};
})));
app.get('/api/reports',permit('cajero'),(req,res)=>{
  const {from,to}=req.query;
  const date = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value));
  check(date(from) && date(to) && from<to,'Rango de fechas inválido.');
  const bounds=[from.slice(0,19).replace('T',' '),to.slice(0,19).replace('T',' ')];
  const {seller,method,product}=req.query;
  const id=value=>typeof value==='string'&&/^[1-9][0-9]*$/.test(value)&&Number.isSafeInteger(Number(value));
  check(seller===undefined||id(seller),'Usuario inválido.');
  check(method===undefined||['efectivo','tarjeta','transferencia'].includes(method),'Método inválido.');
  check(product===undefined||id(product),'Platillo inválido.');
  if (seller!==undefined&&req.user.role!=='admin') fail(403,'Solo Admin puede filtrar por cajero.');
  const conditions=["o.status='paid'","o.paid_at>=?","o.paid_at<?"];
  if (seller!==undefined) { conditions.push('o.paid_by=?');bounds.push(Number(seller)); }
  if (method!==undefined) { conditions.push('EXISTS(SELECT 1 FROM payments f WHERE f.order_id=o.id AND f.method=?)');bounds.push(method); }
  if (product!==undefined) { conditions.push('EXISTS(SELECT 1 FROM items f WHERE f.order_id=o.id AND f.product_id=?)');bounds.push(Number(product)); }
  const range=conditions.join(' AND ');
  const methods=all(`SELECT method,SUM(amount) AS sales,SUM(tip) AS tips FROM orders o JOIN payments p ON p.order_id=o.id WHERE ${range} GROUP BY method`,...bounds);
  const tickets=all(`SELECT o.id,o.paid_at,o.guests,o.cash_change,t.name,SUM(p.amount) AS sales,SUM(p.tip) AS tips
    FROM orders o JOIN payments p ON p.order_id=o.id JOIN dining_tables t ON t.id=o.table_id
    WHERE ${range} GROUP BY o.id ORDER BY o.paid_at DESC,o.id DESC`,...bounds);
  const summary=tickets.reduce((totals,t)=>({
    orders:totals.orders+1,sales:totals.sales+t.sales,tips:totals.tips+t.tips,
    guests:totals.guests+(t.guests??0),unknownGuests:totals.unknownGuests+Number(t.guests===null)
  }),{orders:0,sales:0,tips:0,guests:0,unknownGuests:0});
  const productCondition=product===undefined?'':' AND p.id=?';
  const productArgs=product===undefined?[]:[Number(product)];
  const sold=`SELECT i.product_id,i.price_version_id,i.price,SUM(i.quantity) AS quantity,SUM(i.price*i.quantity) AS sales,
    MIN(o.paid_at) AS first_sale,MAX(o.paid_at) AS last_sale
    FROM items i JOIN orders o ON o.id=i.order_id WHERE ${range} GROUP BY i.product_id,i.price_version_id,i.price`;
  const products=all(`WITH sold AS (${sold})
    SELECT p.id,p.name,COALESCE(SUM(s.quantity),0) AS quantity,COALESCE(SUM(s.sales),0) AS sales
    FROM products p LEFT JOIN sold s ON s.product_id=p.id WHERE 1=1${productCondition}
    GROUP BY p.id ORDER BY sales DESC,p.name,p.id`,...bounds,...productArgs);
  const prices=all(`WITH sold AS (${sold})
    SELECT p.id AS product_id,p.name,v.id AS version_id,v.price AS unit_price,v.valid_from,v.valid_to,
      COALESCE(s.quantity,0) AS quantity,COALESCE(s.sales,0) AS sales,s.first_sale,s.last_sale
    FROM product_prices v JOIN products p ON p.id=v.product_id LEFT JOIN sold s ON s.price_version_id=v.id
      WHERE (s.price_version_id IS NOT NULL OR ((v.valid_from IS NULL OR v.valid_from<?)
      AND (v.valid_to IS NULL OR v.valid_to>?)))${productCondition}
    UNION ALL
    SELECT p.id,p.name,NULL,s.price,NULL,NULL,s.quantity,s.sales,s.first_sale,s.last_sale
    FROM sold s JOIN products p ON p.id=s.product_id WHERE s.price_version_id IS NULL${productCondition}
    ORDER BY name,product_id,valid_from,version_id,unit_price`,...bounds,to,from,...productArgs,...productArgs).map(({unit_price,...row})=>({...row,price:unit_price}));
  const options={products:all('SELECT id,name FROM products ORDER BY name,id')};
  const result={summary,methods,tickets,products,prices,options};
  if (req.user.role==='admin') {
    options.sellers=all("SELECT id,name,username FROM users WHERE role IN ('admin','cajero') ORDER BY name,id");
    const opened=all(`SELECT o.id,o.created_at,o.status,t.name AS table_name,u.username,u.name,u.role
      FROM orders o JOIN dining_tables t ON t.id=o.table_id JOIN users u ON u.id=o.user_id
      WHERE o.created_at>=? AND o.created_at<? ORDER BY o.created_at DESC,o.id DESC`,...bounds.slice(0,2));
    const openedBy=all(`SELECT u.username,u.name,u.role,COUNT(*) AS orders
      FROM orders o JOIN users u ON u.id=o.user_id
      WHERE o.created_at>=? AND o.created_at<? GROUP BY u.id ORDER BY orders DESC,u.username`,...bounds.slice(0,2));
    const paidBy=all(`SELECT u.username,u.name,u.role,COUNT(DISTINCT o.id) AS orders,
      SUM(p.amount) AS sales,SUM(p.tip) AS tips FROM orders o JOIN payments p ON p.order_id=o.id
      LEFT JOIN users u ON u.id=o.paid_by WHERE ${range} GROUP BY u.id ORDER BY sales DESC,u.username`,...bounds);
    const attribution=all(`SELECT o.id,opener.username AS opened_by,cashier.username AS paid_by
      FROM orders o JOIN users opener ON opener.id=o.user_id
      LEFT JOIN users cashier ON cashier.id=o.paid_by WHERE ${range}`,...bounds);
    const actors=new Map(attribution.map(({id,...users})=>[id,users]));
    result.tickets=tickets.map(ticket=>({...ticket,...actors.get(ticket.id)}));
    result.activity={opened,openedBy,paidBy};
  }
  res.json(result);
});
app.use('/api',(req,res)=>res.status(404).json({error:'Ruta inexistente.'}));
app.use((err,req,res,next)=>{
  if (!err.status || err.status>=500) console.error(err);
  res.status(err.status || 500).json({error:err.status && err.status<500 ? (err.type==='entity.parse.failed'?'JSON inválido.':err.message) : 'No se pudo completar la operación.'});
});
if (process.env.POS_STATIC==='1' || !demo) {
  if (!existsSync('dist/index.html')) throw new Error('Ejecuta npm run build primero.');
  app.use(express.static('dist'));
  app.get(/.*/,(req,res)=>res.sendFile(resolve('dist/index.html')));
} else {
  const {createServer}=await import('vite');
  const vite=await createServer({configLoader:'runner',server:{middlewareMode:true},appType:'spa'});
  app.use(vite.middlewares);
}
const port=Number(process.env.PORT || 3000);
app.listen(port,process.env.HOST || '127.0.0.1',()=>console.log('Mesa POS · puerto '+port));
