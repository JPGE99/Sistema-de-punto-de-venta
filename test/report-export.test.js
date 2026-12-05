import assert from 'node:assert/strict';
import {test} from 'node:test';
import {salesCsv} from '../report-export.js';

test('Exporta el reporte filtrado, escapa CSV y neutraliza fórmulas',()=>{
  const data={
    summary:{orders:1,sales:14500,tips:2000,guests:2,unknownGuests:0},
    methods:[{method:'efectivo',sales:14500,tips:2000}],
    tickets:[{id:1,paid_at:'2026-12-05 16:00:00',name:'Salón, "A"',guests:2,sales:14500,tips:2000,cash_change:500}],
    products:[{name:' =1+1',quantity:1,sales:14500}],prices:[]
  };
  const output=salesCsv(data,{from:'2026-12-05',to:'2026-12-05',seller:'Todos',method:'Efectivo',product:' =1+1'});
  assert.equal(output.charCodeAt(0),0xfeff);
  assert.ok(output.includes('"2026-12-05","2026-12-05","Todos","Efectivo"'));
  assert.ok(output.includes('"Salón, ""A""","2","145.00","20.00","5.00"'));
  assert.ok(output.includes('"\' =1+1","1","145.00"'));
  assert.ok(!output.includes('"Cobró"'));
});
