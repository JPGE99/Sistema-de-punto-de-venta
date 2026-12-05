import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Armchair,ArrowLeft,ArrowRight,BarChart3,ChefHat,CircleHelp,Clock3,CreditCard,Grid2X2,LogOut,Plus,ReceiptText,RefreshCw,Search,Send,Users,X} from 'lucide-react';
import './style.css';
import {settlement} from './settlement.js';
import {salesCsv} from './report-export.js';

const money = cents => new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(cents/100);
const status = {free:'Disponible',assigned:'Mesa asignada',pending:'Orden pendiente',placed:'Orden realizada',delivered:'Orden entregada',cleaning:'Pendiente de limpieza',ready:'Lista',draft:'Sin enviar',queued:'En cola',preparing:'En preparación',served:'Entregado'};
const roles = {admin:'Administrador',mesero:'Mesero',cajero:'Cajero',cocina:'Cocina'};
const methods = {efectivo:'Efectivo',tarjeta:'Tarjeta',transferencia:'Transferencia'};
const nav = [
  ['tables','Mesas',Grid2X2,['admin','mesero','cajero']],
  ['kitchen','Cocina',ChefHat,['admin','cocina']],
  ['ready','Pedidos listos',ReceiptText,['admin','mesero','cocina']],
  ['cash','Caja',CreditCard,['admin','cajero']],
  ['reports','Reportes',BarChart3,['admin','cajero']],
  ['menu','Menú',ReceiptText,['admin']]
];
async function api(path,body,method=body===undefined?'GET':'POST') {
  const result=await fetch('/api'+path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await result.json();
  if (!result.ok) {
    if (result.status===401 && path!=='/login' && path!=='/me') window.dispatchEvent(new Event('session-expired'));
    throw new Error(data.error);
  }
  return data;
}
function Logo(){return <div className="brand"><div className="brand-mark"><Armchair size={21}/></div><div>Mesa<span>PUNTO DE VENTA</span></div></div>}
function Badge({state}){return <span className={'badge '+state}><i/>{status[state]}</span>}
function Empty({icon:Icon=ReceiptText,title,detail}){return <div className="empty"><Icon size={27}/><strong>{title}</strong>{detail&&<span>{detail}</span>}</div>}
function Dialog({title,onClose,children}){
  useEffect(()=>{
    const handler=e=>{if(e.key==='Escape') onClose()};
    document.addEventListener('keydown',handler);
    return ()=>document.removeEventListener('keydown',handler);
  },[onClose]);
  return <div className="backdrop" onClick={onClose}><section className="dialog" onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}><div className="row between"><h2>{title}</h2><button className="icon" aria-label="Cerrar" onClick={onClose}><X size={20}/></button></div>{children}</section></div>;
}
function Login({onLogin}){
  const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e){
    e.preventDefault(); setBusy(true);setError('');
    try{onLogin(await api('/login',{username,password}));}catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <main className="login"><div className="login-cover"><Logo/><div><span className="eyebrow">OPERACIÓN DE RESTAURANTE</span><h1>Todo el servicio,<br/>en una sola mesa.</h1></div></div><div className="login-main"><form className="stack" onSubmit={submit}><h1>Iniciar sesión</h1><p className="muted">Accede a tu estación de trabajo.</p><label>Usuario<input autoComplete="username" required value={username} onChange={e=>setUsername(e.target.value)}/></label><label>Contraseña<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy}>Entrar <ArrowRight size={17}/></button></form></div></main>;
}
function useFeed(path,report,empty=[]){
  const [data,setData]=useState(empty),[loadedPath,setLoadedPath]=useState(null),[version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true, request=0;
    if(!path)return;
    async function load(){
      const id=++request;
      try{const result=await api(path);if(active&&id===request){setData(result);setLoadedPath(path)}}catch(e){if(active&&id===request)report(e.message)}
    }
    load();const timer=setInterval(load,4000);
    return ()=>{active=false;clearInterval(timer)};
  },[path,version,report]);
  return [data,()=>setVersion(v=>v+1),loadedPath===path];
}
function TableAssignment({table,tables,busy,onClose,onAssign}){
  const [guests,setGuests]=useState('1'),[extras,setExtras]=useState([]);
  const available=tables.filter(t=>t.id!==table.id && t.state==='free');
  const capacity=table.seats+available.filter(t=>extras.includes(t.id)).reduce((sum,t)=>sum+t.seats,0);
  return <Dialog title={'Asignar '+table.name} onClose={onClose}>
    <form className="stack" onSubmit={e=>{e.preventDefault();onAssign({guests:Number(guests),extraTableIds:extras})}}>
      <label>Número de clientes<input type="number" min="1" max={capacity} required value={guests} onChange={e=>setGuests(e.target.value)}/></label>
      {(Number(guests)>table.seats||extras.length>0)&&<fieldset><legend>Fusionar con mesas disponibles</legend>
        {available.length===0&&<p className="muted">No hay otras mesas disponibles.</p>}
        {available.map(t=><label key={t.id} className="check"><input type="checkbox" checked={extras.includes(t.id)} onChange={e=>setExtras(e.target.checked?[...extras,t.id]:extras.filter(id=>id!==t.id))}/>{t.name} · {t.zone} · {t.seats} lugares</label>)}
      </fieldset>}
      <p className="muted">Capacidad seleccionada de {capacity} personas.</p>
      <button className="primary" disabled={busy||Number(guests)<1||Number(guests)>capacity}>Asignar mesa</button>
    </form>
  </Dialog>;
}
function Tables({cash,user,report,onOpen}){
  const [tables,refresh]=useFeed('/tables',report);
  const [zone,setZone]=useState('Todas'),[search,setSearch]=useState(''),[pending,setPending]=useState(false);
  const [selected,setSelected]=useState(null);
  const shown=tables.filter(t=>(!cash||(t.order_status==='open'&&t.id===t.primary_table_id))&&(zone==='Todas'||zone===t.zone)&&t.name.toLowerCase().includes(search.toLowerCase()));
  const counts=[['free','Disponibles'],['assigned','Asignadas'],['pending','Órdenes pendientes'],['placed','Órdenes realizadas'],['delivered','Órdenes entregadas'],['cleaning','Pendientes de limpieza']];
  async function assign(body){
    setPending(true);
    try{
      await api('/tables/'+selected.id+'/open',body);
      setSelected(null);
      refresh();
    }catch(e){report(e.message);refresh()}finally{setPending(false)}
  }
  return <>
    <header className="page-head"><div><p className="eyebrow">{cash?'COBROS':'OPERACIÓN'}</p><h1>{cash?'Caja':'Mapa de mesas'}</h1><p>{cash?'Selecciona una cuenta abierta para registrar el cobro.':'Consulta el estado del salón y administra los pedidos.'}</p></div><button className="secondary" onClick={refresh}><RefreshCw size={16}/> Actualizar</button></header>
    {!cash&&<div className="stats">
      {counts.map(([key,label])=><div className="stat" key={key}><span className={'status-icon '+key}><Armchair size={21}/></span><div><span>{label}</span><strong>{tables.filter(t=>t.state===key).length}</strong></div></div>)}
      <div className="stat"><span className="status-icon all"><Grid2X2 size={20}/></span><div><span>Total de mesas</span><strong>{tables.length}</strong></div></div>
    </div>}
    <section className="floor"><div className="floor-tools"><div className="tabs" aria-label="Zonas">{['Todas',...new Set(tables.map(t=>t.zone))].map(z=><button key={z} aria-pressed={zone===z} className={zone===z?'selected':''} onClick={()=>setZone(z)}>{z}</button>)}</div><label className="search"><Search size={17}/><input aria-label="Buscar mesa" placeholder="Buscar mesa…" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
    {shown.length ? [...new Set(shown.map(t=>t.zone))].map(z=><div className="zone" key={z}><div className="zone-head"><h2>{z}</h2><span>{shown.filter(t=>t.zone===z).length} mesas</span></div><div className="table-grid">{shown.filter(t=>t.zone===z).map(t=><button className={'table-card '+t.state} key={t.id} disabled={pending||(!t.order_id&&user.role==='cajero')} onClick={()=>t.order_id?onOpen({...t,name:tables.filter(m=>m.order_id===t.order_id).map(m=>m.name).join(' + ')}):setSelected(t)}><div className="row between"><span className="table-icon"><Armchair size={21}/></span><Badge state={t.state}/></div><strong>{t.name}</strong><div className="row between"><span className="row muted"><Users size={15}/>{t.seats} lugares</span>{t.order_id?<b>{money(t.total)}</b>:<ArrowRight size={16} className="card-arrow"/>}</div>{t.order_id&&<small>{t.guests ? t.guests+' clientes · ' : ''}Cuenta #{t.order_id}</small>}</button>)}</div></div>):<Empty icon={Armchair} title={cash?'Sin cuentas para mostrar':'Sin mesas para mostrar'} detail="Cambia la zona o ajusta tu búsqueda."/>}</section>
    {selected&&<TableAssignment table={selected} tables={tables} busy={pending} onClose={()=>{if(!pending)setSelected(null)}} onAssign={assign}/>}
  </>;
}
function ProductImage({product}){
  const [failed,setFailed]=useState(null);
  return product.image_url&&failed!==product.image_url
    ? <img className="product-image" src={product.image_url} alt={product.name} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(product.image_url)}/>
    : <span className="product-image placeholder" aria-hidden="true"><ChefHat size={24}/></span>;
}
function ProductDialog({product,onClose,add,busy}){
  const [quantity,setQuantity]=useState(1),[modifiers,setModifiers]=useState([]),[note,setNote]=useState('');
  return <Dialog title={product.name} onClose={onClose}><ProductImage product={product}/><p className="muted">{money(product.price)} por unidad</p><form className="stack" onSubmit={e=>{e.preventDefault();add({productId:product.id,quantity:Number(quantity),modifiers,note})}}>
    <label>Cantidad<input type="number" min="1" max="99" required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
    {product.modifiers.length>0&&<fieldset><legend>Modificadores</legend>{product.modifiers.map(m=><label className="check" key={m}><input type="checkbox" checked={modifiers.includes(m)} onChange={e=>setModifiers(e.target.checked?[...modifiers,m]:modifiers.filter(x=>x!==m))}/>{m}</label>)}</fieldset>}
    <label>Notas para cocina<textarea maxLength={300} value={note} onChange={e=>setNote(e.target.value)} placeholder="Indicaciones especiales…"/></label>
    <button disabled={busy} className="primary"><Plus size={17}/> Agregar al pedido</button>
  </form></Dialog>;
}
function cents(value){
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(value))return NaN;
  const [whole,fraction='']=value.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
function MenuEditor({product,onClose,onSave,busy}){
  const [name,setName]=useState(product.name??''),[category,setCategory]=useState(product.category??'');
  const [price,setPrice]=useState(product.price==null?'':(product.price/100).toFixed(2));
  const [modifiers,setModifiers]=useState(product.modifiers?.join('\n')??''),[imageUrl,setImageUrl]=useState(product.image_url??'');
  const amount=cents(price);
  return <Dialog title={product.id?'Editar platillo':'Añadir platillo'} onClose={onClose}>
    <form className="stack" onSubmit={e=>{e.preventDefault();onSave({name,category,price:amount,modifiers:modifiers.split('\n').map(value=>value.trim()).filter(Boolean),imageUrl:imageUrl.trim()})}}>
      <label>Nombre<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Categoría<input required maxLength={60} value={category} onChange={e=>setCategory(e.target.value)}/></label>
      <label>Precio en MXN<input required inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <label>Modificadores, uno por línea<textarea value={modifiers} onChange={e=>setModifiers(e.target.value)}/></label>
      <label>URL HTTPS de la imagen<input type="url" maxLength={2048} value={imageUrl} onChange={e=>setImageUrl(e.target.value)} placeholder="https://…"/></label>
      <button className="primary" disabled={busy||!(amount>0&&amount<=100000000)}>Guardar platillo</button>
    </form>
  </Dialog>;
}
function MenuAdmin({report,notify}){
  const [products,refresh]=useFeed('/menu',report);
  const [selected,setSelected]=useState(null),[busy,setBusy]=useState(false);
  async function update(path,body,method,success){
    setBusy(true);
    try{await api(path,body,method);setSelected(null);refresh();notify(success)}
    catch(error){report(error.message)}
    finally{setBusy(false)}
  }
  return <><header className="page-head"><div><h1>Menú</h1><p>Administra precios, categorías, modificadores e imágenes.</p></div>
    <button className="primary" onClick={()=>setSelected({})}><Plus size={17}/> Añadir platillo</button></header>
    <div className="menu-grid">{products.map(p=><article key={p.id} className="panel stack">
      <ProductImage product={p}/><div><h2>{p.name}</h2><p className="muted">{p.category} · {money(p.price)} · {p.active?'Disponible':'Retirado'}</p></div>
      <div className="row menu-actions"><button className="secondary" disabled={busy} onClick={()=>setSelected(p)}>Editar</button>
      <button className="secondary" disabled={busy} onClick={()=>update('/menu/'+p.id+'/availability',{active:!p.active},'PATCH',p.active?'Platillo retirado.':'Platillo publicado.')}>{p.active?'Retirar':'Publicar'}</button></div>
    </article>)}</div>
    {selected&&<MenuEditor product={selected} onClose={()=>{if(!busy)setSelected(null)}} busy={busy}
      onSave={body=>update(selected.id?'/menu/'+selected.id:'/menu',body,selected.id?'PUT':'POST','Platillo guardado.')}/>}
  </>;
}
const payment = (amount='')=>({id:crypto.randomUUID?.() || String(Math.random()),method:'efectivo',amount,tip:'0'});
function Checkout({total,onClose,pay,busy}){
  const [parts,setParts]=useState(()=>[payment((total/100).toFixed(2))]);
  const actual=parts.map(p=>({method:p.method,amount:cents(p.amount),tip:cents(p.tip||'0')}));
  const {received:sum,tip,change:cashChange,covered}=settlement(actual,total);
  const valid=covered&&actual.every(p=>p.amount>0&&p.amount<=100000000&&p.tip>=0&&p.tip<=100000000);
  function change(id,key,value){setParts(parts.map(p=>p.id===id?{...p,[key]:value}:p))}
  return <Dialog title="Registrar cobro" onClose={onClose}><p className="muted">Consumo {money(total)} · MXN</p><form className="stack" onSubmit={e=>{e.preventDefault();if(valid)pay(actual)}}>
    {parts.map((p,i)=><div className="payment" key={p.id}><div className="row between"><strong>Pago {i+1}</strong>{parts.length>1&&<button type="button" className="icon" aria-label="Quitar pago" onClick={()=>setParts(parts.filter(x=>x.id!==p.id))}><X size={17}/></button>}</div><div className="payment-fields"><label>Método<select value={p.method} onChange={e=>change(p.id,'method',e.target.value)}>{Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Importe<input inputMode="decimal" value={p.amount} required onChange={e=>change(p.id,'amount',e.target.value)}/></label><label>Propina<input inputMode="decimal" value={p.tip} onChange={e=>change(p.id,'tip',e.target.value)}/></label></div></div>)}
    <button type="button" className="secondary" disabled={parts.length>=20||busy} onClick={()=>setParts([...parts,payment(sum<total?((total-sum)/100).toFixed(2):'')])}><Plus size={17}/> Agregar pago</button>
    <div className="row between"><span>{Number.isFinite(sum)?(cashChange?'Cambio a entregar':'Pendiente'):'Importe inválido'}</span><strong>{Number.isFinite(sum)&&(!cashChange||covered)?money(Math.abs(total-sum)):'—'}</strong></div>
    {cashChange>0&&!covered&&<p className="error">Solo el efectivo puede generar cambio.</p>}
    <button className="primary" disabled={!valid||busy}><CreditCard size={17}/> Confirmar {valid?money(total+tip):'cobro'}</button>
  </form></Dialog>;
}
function Account({table,user,report,notify,onBack,cash}){
  const path='/orders/'+table.order_id;
  const editing=user.role==='mesero'||user.role==='admin';
  const canPay=user.role==='cajero'||user.role==='admin';
  const [order,refresh]=useFeed(path,report,null);
  const [products]=useFeed(editing&&!cash?'/products':null,report);
  const [category,setCategory]=useState('Todos'),[product,setProduct]=useState(null),[paying,setPaying]=useState(false),[busy,setBusy]=useState(false);
  async function act(operation,onSuccess=refresh){
    setBusy(true);
    try{const result=await operation();onSuccess(result)}catch(e){report(e.message);refresh()}finally{setBusy(false)}
  }
  if(!order)return <><button className="secondary" onClick={onBack}><ArrowLeft size={16}/> Volver</button><p>Cargando cuenta…</p></>;
  const total=order.items.reduce((s,i)=>s+i.price*i.quantity,0),drafts=order.items.some(i=>i.state==='draft'),open=order.status==='open';
  return <>
    <button className="back-link" onClick={onBack}><ArrowLeft size={17}/> {cash?'Volver a caja':'Volver a mesas'}</button>
    <header className="page-head"><div><p className="eyebrow">{table.zone}</p><h1>{table.name}</h1><p>Cuenta #{order.id} · {open?'Abierta':'Cobrada'}{order.guests?' · '+order.guests+' clientes':''}</p></div>{open&&editing&&!order.items.length&&<button className="secondary" disabled={busy} onClick={()=>act(()=>api(path,undefined,'DELETE'),onBack)}>Liberar mesa</button>}{!open&&editing&&!order.cleaned_at&&order.items.every(i=>i.state==='served')&&<button className="primary" disabled={busy} onClick={()=>act(()=>api(path+'/clean',{}),onBack)}>Marcar como limpia</button>}</header>
    <div className={'account '+(editing&&!cash&&open?'split':'')}>
      {editing&&!cash&&open&&<section className="panel"><h2>Menú</h2><div className="tabs">{['Todos',...new Set(products.map(p=>p.category))].map(c=><button key={c} className={category===c?'selected':''} onClick={()=>setCategory(c)}>{c}</button>)}</div><div className="menu-grid">{products.filter(p=>category==='Todos'||p.category===category).map(p=><button key={p.id} className="menu-card order-add" disabled={busy} onClick={()=>setProduct(p)}><ProductImage product={p}/><span>{p.category}</span><strong>{p.name}</strong><b>{money(p.price)}</b><span className="row"><Plus size={16}/> Agregar</span></button>)}</div></section>}
      <section className="panel order-panel"><div className="row between"><h2>Pedido</h2><span className="count">{order.items.reduce((sum,item)=>sum+item.quantity,0)} unidades</span></div>
        {!order.items.length&&<Empty title="La cuenta está vacía"/>}
        {order.items.map(i=><div className={'line order-line '+(i.state==='draft'?'order-draft':'')} key={i.id}><div className="row between"><strong>{i.quantity} × {i.name}</strong><b>{money(i.price*i.quantity)}</b></div>{i.modifiers.length>0&&<p>{i.modifiers.join(' · ')}</p>}{i.note&&<p>{i.note}</p>}<div className="row between"><Badge state={i.state}/>{open&&editing&&i.state==='draft'&&<button disabled={busy} className="secondary remove-item" aria-label={'Quitar '+i.name} onClick={()=>act(()=>api(path+'/items/'+i.id,undefined,'DELETE'),()=>{refresh();notify(i.name+' se quitó del pedido.')})}><X size={16}/> Quitar</button>}{editing&&i.state==='ready'&&<button disabled={busy} className="secondary" onClick={()=>act(()=>api('/items/'+i.id+'/state',{state:'served'}))}>Entregado</button>}</div></div>)}
        <div className="total row between"><strong>Total</strong><strong>{money(total)}</strong></div>
        {open&&editing&&drafts&&<button disabled={busy} className="primary full" onClick={()=>act(()=>api(path+'/send',{}),()=>{refresh();notify('Pedido enviado a cocina.')})}><Send size={16}/> Enviar a cocina</button>}
        {open&&canPay&&<button disabled={busy||!order.items.length||drafts} className="secondary full" onClick={()=>setPaying(true)}><CreditCard size={17}/> Cobrar cuenta</button>}
      </section>
    </div>
    {product&&<ProductDialog product={product} busy={busy} onClose={()=>{if(!busy)setProduct(null)}} add={item=>act(()=>api(path+'/items',item),()=>{notify(item.quantity+' × '+product.name+' se agregó al pedido.');setProduct(null);refresh()})}/>}
    {paying&&<Checkout total={total} busy={busy} onClose={()=>{if(!busy)setPaying(false)}} pay={payments=>act(()=>api(path+'/pay',{payments}),result=>{notify('Cuenta #'+result.id+' cobrada · '+money(result.total+result.tip)+(result.change?' · Cambio '+money(result.change):''));onBack()})}/>}
  </>;
}
function Kitchen({report}){
  const [items,refresh]=useFeed('/kitchen',report);
  const [busy,setBusy]=useState(false);
  async function move(id,state){
    setBusy(true);try{await api('/items/'+id+'/state',{state})}catch(e){report(e.message)}finally{setBusy(false);refresh()}
  }
  return <><header className="page-head"><div><p className="eyebrow">PRODUCCIÓN</p><h1>Pantalla de cocina</h1><p>Sigue las comandas desde la preparación hasta la entrega.</p></div><button className="secondary" onClick={refresh}><RefreshCw size={16}/> Actualizar</button></header>
    <div className="kitchen-grid">{[['queued','Por preparar','preparing','Iniciar preparación'],['preparing','En preparación','ready','Marcar listo'],['ready','Listos para entregar','served','Marcar entregado']].map(([key,title,next,label])=>{
      const list=items.filter(i=>i.state===key);
      const groups=new Map();
      for(const item of list){
        if(!groups.has(item.order_id))groups.set(item.order_id,[]);
        groups.get(item.order_id).push(item);
      }
      return <section className="panel" key={key}><div className="row between"><h2>{title}</h2><span className="count">{list.length}</span></div>{!list.length&&<Empty icon={ChefHat} title="Sin partidas"/>}
      {[...groups].map(([id,group])=><article className="ticket" key={id}><div className="row between"><strong>{group[0].table_name}</strong><span className="muted">#{id}</span></div>{group.map(i=><div className="line" key={i.id}><strong>{i.quantity} × {i.name}</strong>{i.modifiers.length>0&&<p>{i.modifiers.join(' · ')}</p>}{i.note&&<p>{i.note}</p>}<small className="row muted"><Clock3 size={14}/>{new Date(i.sent_at.replace(' ','T')+'Z').toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})}</small><button disabled={busy} className="secondary full" onClick={()=>move(i.id,next)}>{label}</button></div>)}</article>)}</section>;
    })}</div></>;
}
function StaffColorForm({person,onSave}){
  const [color,setColor]=useState(person.color),[busy,setBusy]=useState(false);
  return <form className="row between line" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await onSave(person.id,color)}finally{setBusy(false)}}}>
    <label className="row"><input type="color" value={color} onChange={e=>setColor(e.target.value)}/>{person.name} · @{person.username}</label>
    <button className="secondary" disabled={busy||color===person.color}>Guardar</button>
  </form>;
}
function ReadyBoard({report,user,external}){
  const [items,refresh]=useFeed('/ready',report);
  const [settings,setSettings]=useState(false);
  const [staff,refreshStaff]=useFeed(settings?'/staff-colors':null,report);
  const groups=new Map();
  for(const item of items){
    const key=item.order_id+':'+item.sender_id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  async function save(id,color){
    try{await api('/staff-colors/'+id,{color},'PATCH');refreshStaff();refresh()}catch(error){report(error.message)}
  }
  return <><header className="page-head ready-heading"><div><h1>Pedidos listos</h1><p>Comandas listas para llevar a la mesa.</p></div>
    {!external&&<div className="row"><a className="secondary" href="?pantalla=listos" target="_blank" rel="noopener">Abrir pantalla externa</a>
    {user.role==='admin'&&<button className="secondary" onClick={()=>setSettings(true)}>Asignar colores</button>}</div>}
  </header>
    {groups.size===0&&<section className="panel"><Empty icon={ChefHat} title="Sin pedidos listos"/></section>}
    <div className="kitchen-grid">{[...groups].map(([key,group])=><article className="panel ready-ticket" key={key} style={{borderInlineStartColor:group[0].color}}>
      <h2>{group[0].table_name} · #{group[0].order_id}</h2>
      <p className="row muted"><span className="staff-swatch" style={{background:group[0].color}}/>{group[0].sender}</p>
      {group.map(item=><div className="line" key={item.id}><strong>{item.quantity} × {item.name}</strong></div>)}
    </article>)}</div>
    {settings&&<Dialog title="Colores por usuario" onClose={()=>setSettings(false)}>{staff.map(person=><StaffColorForm key={person.id} person={person} onSave={save}/>)}</Dialog>}
  </>;
}
function localDay(date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')}
function StaffActivity({activity}){
  return <section className="panel staff-activity">
    <h2>Actividad por usuario</h2>
    <div className="account split">
      <section>
        <h3>Aperturas por usuario</h3>
        {activity.openedBy.length===0&&<Empty title="Sin aperturas en el periodo"/>}
        {activity.openedBy.map(user=><div className="line" key={user.username}>
          <div className="row between"><strong>{user.name} · @{user.username}</strong><b>{user.orders}</b></div>
          <p>{roles[user.role]}</p>
        </div>)}
      </section>
      <section>
        <h3>Cobros por usuario</h3>
        {activity.paidBy.length===0&&<Empty title="Sin cobros en el periodo"/>}
        {activity.paidBy.map(user=><div className="line" key={user.username ?? ''}>
          <div className="row between"><strong>{user.username ? user.name+' · @'+user.username : 'Sin cajero registrado'}</strong><b>{money(user.sales)}</b></div>
          <p>{user.orders} {user.orders===1?'cobro':'cobros'} · Propinas {money(user.tips)}</p>
        </div>)}
      </section>
    </div>
    <section className="staff-openings">
      <h3>Detalle de aperturas</h3>
      {activity.opened.length===0&&<Empty title="Sin aperturas en el periodo"/>}
      {activity.opened.map(order=><div className="line" key={order.id}>
        <div className="row between"><strong>#{order.id} · {order.table_name}</strong><b>@{order.username}</b></div>
        <p>{new Date(order.created_at.replace(' ','T')+'Z').toLocaleString('es-MX')} · {order.status==='paid'?'Cobrada':'Abierta'}</p>
      </div>)}
    </section>
  </section>;
}
const sqlDate=value=>new Date(value.replace(' ','T')+(value.endsWith('Z')?'':'Z'));
function pricePeriod(row){
  if (row.version_id===null) {
    return 'Vigencia sin registrar · ventas '+sqlDate(row.first_sale).toLocaleDateString('es-MX')+' a '+sqlDate(row.last_sale).toLocaleDateString('es-MX');
  }
  const time=value=>sqlDate(value).toLocaleString('es-MX');
  return (row.valid_from?time(row.valid_from):'Inicio sin registrar')+' → '+(row.valid_to?time(row.valid_to):'Vigente');
}
function ProductSales({data}){
  return <div className="account split report-detail">
    <section className="panel"><h2>Ventas por platillo</h2>
      {data.products.map(p=><div className="line" key={p.id}><div className="row between"><strong>{p.name}</strong><b>{money(p.sales)}</b></div><p>{p.quantity} unidades</p></div>)}
      {!data.products.length&&<Empty title="Sin platillos"/>}
    </section>
    <section className="panel"><h2>Ventas por vigencia de precio</h2>
      {data.prices.map(p=><div className="line" key={p.product_id+':'+p.version_id+':'+p.price}><div className="row between"><strong>{p.name} · {money(p.price)}</strong><b>{money(p.sales)}</b></div><p>{pricePeriod(p)} · {p.quantity} unidades</p></div>)}
      {!data.prices.length&&<Empty title="Sin precios para el periodo"/>}
    </section>
  </div>;
}
function ReportChart({title,rows}){
  const max=rows.reduce((largest,row)=>Math.max(largest,row.sales),0);
  return <section className="panel"><h2>{title}</h2>
    {max===0?<Empty title="Sin ventas en el periodo"/>:<ul className="chart-list">{rows.map(row=><li key={row.label}>
      <div className="row between"><strong>{row.label}</strong><span>{money(row.sales)}</span></div>
      <div className="chart-track" aria-hidden="true"><span style={{width:100*row.sales/max+'%'}}/></div>
    </li>)}</ul>}
  </section>;
}
function ReportCharts({data}){
  const days=new Map();
  for (const ticket of data.tickets) {
    const day=localDay(sqlDate(ticket.paid_at));
    const row=days.get(day)??{label:day,sales:0,tips:0,orders:0,guests:0};
    row.sales+=ticket.sales;
    row.tips+=ticket.tips;
    row.orders++;
    row.guests+=ticket.guests??0;
    days.set(day,row);
  }
  const timeline=[...days.values()].sort((a,b)=>a.label.localeCompare(b.label));
  const paymentRows=data.methods.map(row=>({label:methods[row.method],sales:row.sales}));
  return <div className="report-detail">
    <div className="account split">
      <ReportChart title="Ventas por día" rows={timeline}/>
      <ReportChart title="Ventas por método" rows={paymentRows}/>
    </div>
    <section className="panel report-detail"><h2>Detalle por día</h2>
      {timeline.length===0?<Empty title="Sin cuentas en el periodo"/>:<div className="report-table-wrap"><table className="report-table">
        <thead><tr>{['Fecha','Cuentas','Clientes registrados','Ventas','Propinas'].map(name=><th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{timeline.map(day=><tr key={day.label}><th scope="row">{day.label}</th><td>{day.orders}</td><td>{day.guests}</td><td>{money(day.sales)}</td><td>{money(day.tips)}</td></tr>)}</tbody>
      </table></div>}
    </section>
  </div>;
}
function Reports({report,user}){
  const [from,setFrom]=useState(()=>localDay(new Date())),[to,setTo]=useState(from);
  const [seller,setSeller]=useState(''),[method,setMethod]=useState(''),[product,setProduct]=useState('');
  const [reportView,setReportView]=useState('detail');
  const start=new Date(from+'T00:00:00'),end=new Date(to+'T00:00:00');
  const valid=Number.isFinite(+start)&&Number.isFinite(+end)&&start<=end;
  let path=null;
  if(valid){
    end.setDate(end.getDate()+1);
    const params=new URLSearchParams({from:start.toISOString(),to:end.toISOString()});
    if(seller)params.set('seller',seller);
    if(method)params.set('method',method);
    if(product)params.set('product',product);
    path='/reports?'+params;
  }
  const [data,refresh,current]=useFeed(path,report,null);
  function exportCsv(){
    const selectedSeller=data.options.sellers?.find(person=>String(person.id)===seller);
    const csv=salesCsv(data,{from,to,seller:selectedSeller?.username||'Todos',method:methods[method]||'Todos',
      product:data.options.products.find(dish=>String(dish.id)===product)?.name||'Todos'});
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const download=document.createElement('a');
    download.href=url;
    download.download='ventas-'+from+'-'+to+'.csv';
    download.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <><header className="page-head"><div><p className="eyebrow">RESULTADOS</p><h1>Reportes de ventas</h1><p>Consulta ventas cobradas, propinas y métodos de pago.</p></div><div className="row report-actions">
    <button className="secondary" aria-label="Actualizar" disabled={!valid} onClick={refresh}><RefreshCw size={16}/> Actualizar</button>
    <button className="primary" disabled={!valid||!current||!data} onClick={exportCsv}>Exportar CSV</button></div></header>
  <div className="filters panel"><label>Desde<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Hasta<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label>
    {user.role==='admin'&&<label>Usuario que cobró<select value={seller} onChange={e=>setSeller(e.target.value)}><option value="">Todos</option>{data?.options.sellers?.map(u=><option key={u.id} value={u.id}>{u.name} (@{u.username})</option>)}</select></label>}
    <label>Método de pago<select value={method} onChange={e=>setMethod(e.target.value)}><option value="">Todos</option>{Object.entries(methods).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label>Platillo<select value={product} onChange={e=>setProduct(e.target.value)}><option value="">Todos</option>{data?.options.products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  </div>
  {(method||product)&&<p className="muted report-detail">Los totales incluyen la cuenta completa cuando coincide con los filtros. El desglose de platillos se limita al platillo seleccionado.</p>}
  {!valid&&<p className="error">Selecciona un rango válido.</p>}
  {valid&&!current&&<p role="status">Cargando reporte…</p>}
  {valid&&current&&data&&<><div className="stats report-stats">{[['Ventas',money(data.summary.sales),BarChart3],['Propinas',money(data.summary.tips),CreditCard],['Cuentas cobradas',data.summary.orders,ReceiptText],['Clientes atendidos',data.summary.guests,Users]].map(([label,value,Icon])=><div className="stat" key={label}><span className="status-icon free"><Icon size={20}/></span><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
    {data.summary.unknownGuests>0&&<p className="muted report-detail">Cuentas sin número de clientes registrado: {data.summary.unknownGuests}.</p>}
    <div className="tabs report-detail" aria-label="Vista de reportes">{[['detail','Detalle'],['charts','Gráficas y tablas']].map(([id,label])=><button key={id} aria-pressed={id===reportView} className={id===reportView?'selected':''} onClick={()=>setReportView(id)}>{label}</button>)}</div>
    {reportView==='charts'?<ReportCharts data={data}/>:<>
    <div className="account split"><section className="panel"><h2>Ventas por método</h2>{data.methods.length?data.methods.map(m=><div key={m.method} className="line"><div className="row between"><strong>{methods[m.method]}</strong><b>{money(m.sales)}</b></div><p>Propinas {money(m.tips)}</p></div>):<Empty title="Sin pagos en el periodo"/>}</section>
    <section className="panel"><h2>Cuentas cobradas</h2>{data.tickets.length?data.tickets.map(t=><div className="line" key={t.id}><div className="row between"><strong>#{t.id} · {t.name}</strong><b>{money(t.sales)}</b></div><p>{sqlDate(t.paid_at).toLocaleString('es-MX')} · Propina {money(t.tips)}{t.cash_change?' · Cambio '+money(t.cash_change):''}{t.guests?' · '+t.guests+' clientes':''}</p>{data.activity&&<p>Abrió @{t.opened_by} · {t.paid_by?'Cobró @'+t.paid_by:'Sin cajero registrado'}</p>}</div>):<Empty title="Sin cuentas en el periodo"/>}</section></div>
    <ProductSales data={data}/>
    {data.activity&&<StaffActivity activity={data.activity}/>}</>}
  </>}
  </>;
}
function App(){
  const [user,setUser]=useState(undefined),[view,setView]=useState('tables'),[table,setTable]=useState(null),[toast,setToast]=useState(null),[help,setHelp]=useState(false);
  const [now,setNow]=useState(()=>new Date());
  function signIn(value){setUser(value);setView(value.role==='cocina'?'kitchen':'tables');setTable(null);setToast(null)}
  useEffect(()=>{
    api('/me').then(signIn).catch(()=>setUser(null));
    const expired=()=>{setUser(null);setHelp(false);setTable(null)};
    window.addEventListener('session-expired',expired);
    const clock=setInterval(()=>setNow(new Date()),30000);
    return ()=>{clearInterval(clock);window.removeEventListener('session-expired',expired)};
  },[]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(null),5000);return()=>clearTimeout(timer)},[toast]);
  const report=React.useCallback(message=>setToast({message,error:true}),[]);
  const notify=message=>setToast({message,error:false});
  if(user===undefined)return <main className="loading">Cargando Mesa POS…</main>;
  if(!user)return <Login onLogin={signIn}/>;
  if (new URLSearchParams(window.location.search).get('pantalla')==='listos' && ['admin','mesero','cocina'].includes(user.role)) {
    return <main className="content"><ReadyBoard report={report} user={user} external/>{toast&&<p role="alert" className="error">{toast.message}</p>}</main>;
  }
  async function logout(){try{await api('/logout',{});setUser(null);setHelp(false)}catch(e){report(e.message)}}
  return <div className="shell"><aside className="sidebar"><Logo/><div className="side-section">GENERAL</div><nav aria-label="Principal">{nav.filter(([, , ,allowed])=>allowed.includes(user.role)).map(([key,label,Icon])=><button key={key} aria-label={label} className={key===view?'active':''} aria-current={key===view?'page':undefined} onClick={()=>{setView(key);setTable(null)}}><Icon size={19}/><span>{label}</span></button>)}</nav><div className="side-footer"><button aria-label="Ayuda" onClick={()=>setHelp(true)}><CircleHelp size={18}/><span>Ayuda</span></button><button aria-label="Cerrar sesión" onClick={logout}><LogOut size={18}/><span>Cerrar sesión</span></button></div></aside>
    <div className="workspace"><div className="topbar"><div className="row top-date"><Clock3 size={16}/><span>{now.toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long'})}</span></div><div className="row profile"><div className="avatar">{user.name.slice(0,1)}</div><div><strong>{user.name}</strong><small>{roles[user.role]}</small></div></div></div>
    <main className="content">
      {(view==='tables'||view==='cash')&&(table?<Account key={table.order_id} table={table} user={user} cash={view==='cash'} report={report} notify={notify} onBack={()=>setTable(null)}/>:<Tables key={view} cash={view==='cash'} user={user} report={report} onOpen={setTable}/>)}
      {view==='kitchen'&&<Kitchen report={report}/>}
      {view==='ready'&&<ReadyBoard report={report} user={user}/>}
      {view==='reports'&&<Reports report={report} user={user}/>}
      {view==='menu'&&<MenuAdmin report={report} notify={notify}/>}
    </main></div>
    {toast&&<div role={toast.error?'alert':'status'} className={'toast '+(toast.error?'error':'')}>{toast.message}<button className="icon" aria-label="Cerrar aviso" onClick={()=>setToast(null)}><X size={16}/></button></div>}
    {help&&<Dialog title="Ayuda de Mesa POS" onClose={()=>setHelp(false)}><p className="muted">Las opciones dependen de tu rol.</p><ul className="help-list">{(user.role==='admin'||user.role==='mesero')&&<li>Abre una mesa, agrega productos y envía el pedido a cocina.</li>}{(user.role==='admin'||user.role==='cocina')&&<li>Actualiza el estado de las partidas conforme avanza la preparación.</li>}{(user.role==='admin'||user.role==='cajero')&&<li>Selecciona una cuenta en Caja, registra uno o varios pagos y consulta las ventas en Reportes.</li>}</ul></Dialog>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
