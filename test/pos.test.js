import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let server, base, fixtureDir;
before(async () => {
  fixtureDir=mkdtempSync(join(tmpdir(),'mesa-pos-test-'));
  const database=join(fixtureDir,'legacy.sqlite');
  const fixture=new DatabaseSync(database);
  const legacySchema=readFileSync('schema.sql','utf8').split(/\r?\n/)
    .filter(line=>!/(order_extra_tables|product_prices|current_product_price)/.test(line)).join('\n');
  try {
    fixture.exec(legacySchema);
    fixture.exec(`
      INSERT INTO users VALUES(99,'anterior','Usuario anterior','mesero','sin-sesion');
      INSERT INTO dining_tables VALUES(10,'Mesa histórica','Patio',4);
      INSERT INTO products VALUES(3,'Tacos históricos','Platos fuertes',11000,'[]');
      INSERT INTO orders(id,table_id,user_id,status,created_at,paid_at)
        VALUES(100,10,99,'paid','2020-01-01 12:00:00','2020-01-01 12:30:00');
      INSERT INTO items(id,order_id,product_id,name,price,quantity,modifiers,note,state)
        VALUES(100,100,3,'Tacos históricos',9500,2,'[]','','served');
      INSERT INTO payments VALUES(100,100,'efectivo',19000,1000);
    `);
  } finally { fixture.close(); }
  const socket = createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const {port} = socket.address();
  await new Promise(resolve=>socket.close(resolve));
  base='http://127.0.0.1:'+port+'/api';
  server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',POS_DB:database,POS_MODE:'demo',POS_STATIC:'1'},stdio:['ignore','pipe','inherit']});
  await Promise.race([
    once(server.stdout,'data'),
    once(server,'exit').then(([code])=>{throw new Error('El servidor terminó con código '+code)})
  ]);
});
after(async () => {
  if(server && server.exitCode===null) { const closed=once(server,'exit');server.kill();await closed; }
  if(fixtureDir) {
    for(const file of readdirSync(fixtureDir)) unlinkSync(join(fixtureDir,file));
    rmdirSync(fixtureDir);
  }
});
async function request(path,{cookie,body,method=body===undefined?'GET':'POST'}={}) {
  const res=await fetch(base+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function login(username) {
  const result=await request('/login',{body:{username,password:'Mesa2026!'}});
  assert.equal(result.status,200);
  return result.cookie;
}

test('Una base anterior conserva cobros, mesas y precios históricos tras migrar',async()=>{
  const admin=await login('admin');
  const dates=new URLSearchParams({from:'2020-01-01T00:00:00.000Z',to:'2020-01-02T00:00:00.000Z',product:'3'});
  const report=await request('/reports?'+dates,{cookie:admin});
  assert.equal(report.status,200);
  assert.deepEqual(report.data.summary,{orders:1,sales:19000,tips:1000,guests:0,unknownGuests:1});
  assert.equal(report.data.tickets[0].paid_by,null);
  assert.equal(report.data.tickets[0].cash_change,0);
  assert.ok(report.data.prices.some(row=>row.version_id===null&&row.price===9500&&row.sales===19000));
  const tables=await request('/tables',{cookie:admin});
  assert.equal(tables.data.find(t=>t.id===10).state,'free');
  assert.equal(tables.data.find(t=>t.id===10).zone,'Patio');
});

test('Mesa, comanda, cocina, cobro mixto y reporte con permisos por rol',async()=>{
  assert.equal((await request('/tables')).status,401);
  const mesero=await login('mesero'), cocina=await login('cocina'), cajero=await login('cajero'), admin=await login('admin');
  assert.equal((await request('/tables',{cookie:cocina})).status,403);
  assert.equal((await request('/kitchen',{cookie:admin})).status,200);
  assert.equal((await request('/ready',{cookie:cajero})).status,403);
  const dish={name:'Sopa del día',category:'Entradas',price:10500,modifiers:['Sin crema'],imageUrl:'https://example.com/sopa.jpg'};
  assert.equal((await request('/menu',{cookie:mesero,body:dish})).status,403);
  assert.equal((await request('/menu',{cookie:admin,body:{...dish,imageUrl:'javascript:alert(1)'}})).status,400);
  const created=await request('/menu',{cookie:admin,body:dish});
  assert.equal(created.status,201);
  const menuPath='/menu/'+created.data.id;
  assert.equal((await request(menuPath,{cookie:admin,method:'PUT',body:{...dish,price:11500}})).status,200);
  const menu=async()=> (await request('/products',{cookie:mesero})).data.find(p=>p.id===created.data.id);
  assert.equal((await menu()).price,11500);
  assert.equal((await menu()).image_url,dish.imageUrl);
  assert.equal((await request(menuPath+'/availability',{cookie:admin,method:'PATCH',body:{active:false}})).status,200);
  assert.equal(await menu(),undefined);
  assert.equal((await request('/tables/1/open',{cookie:mesero,body:{guests:6}})).status,400);
  const opened=await Promise.all([1,2].map(()=>request('/tables/1/open',{cookie:mesero,body:{guests:6,extraTableIds:[2]}})));
  assert.deepEqual(opened.map(r=>r.status).sort(),[200,409]);
  const orderId=opened.find(r=>r.status===200).data.id;
  const order='/orders/'+orderId;
  const tableMap=async()=> (await request('/tables',{cookie:mesero})).data.slice(0,2);
  assert.deepEqual((await tableMap()).map(t=>[t.order_id,t.guests,t.state]),[[orderId,6,'assigned'],[orderId,6,'assigned']]);
  const added=await request(order+'/items',{cookie:mesero,body:{productId:1,quantity:2,modifiers:['Sin cebolla'],note:'Servir aparte'}});
  assert.equal(added.status,200);
  assert.equal((await tableMap())[0].state,'pending');
  assert.equal((await request(order+'/pay',{cookie:mesero,body:{}})).status,403);
  assert.equal((await request(order+'/pay',{cookie:cajero,body:{}})).status,400);
  assert.equal((await request(order+'/send',{cookie:mesero,body:{}})).status,200);
  const queue=await request('/kitchen',{cookie:cocina});
  assert.deepEqual((await request('/ready',{cookie:mesero})).data,[]);
  assert.equal(queue.data[0].state,'queued');
  assert.equal(queue.data[0].note,'Servir aparte');
  assert.deepEqual(queue.data[0].modifiers,['Sin cebolla']);
  const item='/items/'+queue.data[0].id+'/state';
  assert.equal((await request(item,{cookie:cocina,body:{state:'ready'}})).status,409);
  const unfinished=await request(order+'/items',{cookie:mesero,body:{productId:2,quantity:1,modifiers:[],note:''}});
  assert.equal(unfinished.status,200);
  for (const state of ['preparing','ready']) assert.equal((await request(item,{cookie:cocina,body:{state}})).status,200);
  assert.deepEqual((await request('/ready',{cookie:cocina})).data,[]);
  const draft=unfinished.data.items.find(i=>i.state==='draft');
  assert.equal((await request(order+'/items/'+draft.id,{cookie:mesero,method:'DELETE'})).status,200);
  const ready=(await request('/ready',{cookie:cocina})).data;
  assert.equal(ready[0].sender,'Mesero');
  assert.equal((await request('/staff-colors/'+ready[0].sender_id,{cookie:mesero,body:{color:'#202020'},method:'PATCH'})).status,403);
  assert.equal((await request('/staff-colors/'+ready[0].sender_id,{cookie:admin,body:{color:'#202020'},method:'PATCH'})).status,200);
  assert.equal((await request('/ready',{cookie:cocina})).data[0].color,'#202020');
  assert.equal((await tableMap())[0].state,'placed');
  assert.equal((await request(item,{cookie:mesero,body:{state:'served'}})).status,200);
  assert.deepEqual((await request('/ready',{cookie:cocina})).data,[]);
  assert.equal((await tableMap())[0].state,'delivered');
  const payments=[{method:'efectivo',amount:11000,tip:0},{method:'tarjeta',amount:15000,tip:2800}];
  assert.equal((await request(order+'/pay',{cookie:cajero,body:{payments:payments.slice(0,1)}})).status,400);
  assert.equal((await request(order+'/pay',{cookie:cajero,body:{payments:[{method:'tarjeta',amount:26000,tip:0}]}})).status,400);
  const receipts=await Promise.all([1,2].map(()=>request(order+'/pay',{cookie:cajero,body:{payments}})));
  assert.deepEqual(receipts.map(r=>r.status).sort(),[200,409]);
  assert.equal(receipts.find(r=>r.status===200).data.tip,2800);
  assert.equal(receipts.find(r=>r.status===200).data.change,1000);
  assert.deepEqual((await tableMap()).map(t=>t.state),['cleaning','cleaning']);
  assert.equal((await request(order+'/clean',{cookie:mesero,body:{}})).status,200);
  assert.deepEqual((await tableMap()).map(t=>t.state),['free','free']);
  const dates=new URLSearchParams({from:new Date(Date.now()-86400000).toISOString(),to:new Date(Date.now()+86400000).toISOString()});
  const report=await request('/reports?'+dates,{cookie:cajero});
  assert.deepEqual(report.data.summary,{orders:1,sales:25000,tips:2800,guests:6,unknownGuests:0});
  assert.equal(report.data.methods.length,2);
  assert.equal(report.data.tickets.length,1);
  assert.equal(report.data.activity,undefined);
  assert.equal(report.data.tickets[0].paid_by,undefined);
  const adminReport=await request('/reports?'+dates,{cookie:admin});
  assert.equal(adminReport.data.tickets[0].opened_by,'mesero');
  assert.equal(adminReport.data.tickets[0].paid_by,'cajero');
  assert.equal(adminReport.data.activity.opened[0].table_name,'Mesa 01');
  assert.equal(adminReport.data.activity.openedBy[0].orders,1);
  assert.deepEqual(adminReport.data.activity.paidBy,[{username:'cajero',name:'Cajero',role:'cajero',orders:1,sales:25000,tips:2800}]);
  const sellerId=adminReport.data.options.sellers.find(user=>user.username==='cajero').id;
  const filtered=await request('/reports?'+dates+'&method=efectivo&product=1&seller='+sellerId,{cookie:admin});
  assert.equal(filtered.status,200);
  assert.deepEqual(filtered.data.summary,report.data.summary);
  assert.deepEqual(filtered.data.products.map(({id,quantity,sales})=>({id,quantity,sales})),[{id:1,quantity:2,sales:25000}]);
  assert.equal(filtered.data.prices[0].price,12500);
  assert.equal(filtered.data.prices[0].quantity,2);
  assert.equal((await request('/reports?'+dates+'&method=transferencia',{cookie:cajero})).data.summary.guests,0);
  assert.equal((await request('/reports?'+dates+'&seller='+sellerId,{cookie:cajero})).status,403);
  const guacamole=(await request('/products',{cookie:mesero})).data.find(p=>p.id===1);
  assert.equal((await request('/menu/1',{cookie:admin,method:'PUT',body:{...guacamole,price:14500}})).status,200);
  const next=await request('/tables/1/open',{cookie:mesero,body:{guests:2}});
  const nextOrder='/orders/'+next.data.id;
  assert.equal((await request(nextOrder+'/items',{cookie:mesero,body:{productId:1,quantity:1,modifiers:[],note:''}})).status,200);
  assert.equal((await request(nextOrder+'/send',{cookie:mesero,body:{}})).status,200);
  assert.equal((await request(nextOrder+'/pay',{cookie:cajero,body:{payments:[{method:'efectivo',amount:14500,tip:0}]}})).status,200);
  assert.equal((await request(nextOrder+'/clean',{cookie:mesero,body:{}})).status,409);
  const history=(await request('/reports?'+dates+'&product=1',{cookie:admin})).data.prices;
  assert.deepEqual(history.map(p=>[p.price,p.quantity,p.sales]),[[12500,2,25000],[14500,1,14500]]);
  assert.equal(history[0].valid_to,history[1].valid_from);
  await request('/logout',{cookie:mesero,body:{}});
  assert.equal((await request('/me',{cookie:mesero})).status,401);
});
