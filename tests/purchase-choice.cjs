const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../extensao/content.js'),'utf8');
const start=source.indexOf('  function invoiceBatchPurchaseChoice('),end=source.indexOf('  function waitInvoiceBatchApproval(',start);
function setup(notes){let modalCount=0,card;
 const el=tag=>({tag,children:[],style:{},disabled:false,textContent:'',append(...nodes){this.children.push(...nodes);},remove(){this.removed=true;}});
 const c={document:{createElement:el},invoiceModal:()=>{modalCount++;card=el('card');return {card,backdrop:el('backdrop'),subtitle:el('subtitle')};},invoiceButton:(s)=>Object.assign(el('button'),{textContent:s}),invoiceButtonEnabled:(b,on)=>b.disabled=!on,invoiceBatchLabel:n=>'NF '+n.index,api:{makeAbortError:()=>Error('cancelado')},runningAbortOrigin:''};vm.createContext(c);vm.runInContext(source.slice(start,end),c);
 const controller=new AbortController(),promise=c.invoiceBatchPurchaseChoice(controller,notes),all=()=>{const out=[];function walk(n){if(typeof n!=='object')return;out.push(n);n.children.forEach(walk);}walk(card);return out;};
 return {c,controller,promise,all,button:prefix=>all().find(n=>n.tag==='button'&&n.textContent.startsWith(prefix)),get modalCount(){return modalCount;}};
}
const missing=i=>({index:i,purchaseState:'missing',fields:{commission:false},known:[]});
const existing=i=>({index:i,purchaseState:'existing',fields:{commission:false},known:[{number:'003559',item:'0001'}]});
const commission=i=>({index:i,purchaseState:'skip',fields:{commission:true},known:[]});
let total=0;async function test(name,fn){await fn();total++;console.log('OK',name);}
(async()=>{
 await test('Três pedidos pendentes: uma tela e um clique autorizam todos',async()=>{const notes=[missing(1),missing(2),missing(3)],h=setup(notes);assert.equal(h.all().filter(n=>n.tag==='input').length,3);h.button('Criar novos pedidos').onclick();assert.equal((await h.promise).size,3);assert.equal(h.modalCount,1);});
 await test('Misto: cria somente pendentes; comissão nunca é selecionável',async()=>{const notes=[missing(1),existing(2),commission(3)],h=setup(notes);assert.equal(h.all().filter(n=>n.tag==='input').length,2);h.button('Criar novos pedidos').onclick();const selected=[...await h.promise];assert.deepEqual(selected.map(n=>n.index),[1]);});
 await test('Pedido existente exige seleção e botão explícito de possível duplicidade',async()=>{const notes=[existing(1)],h=setup(notes);assert(h.button('Criar novos pedidos').disabled);const input=h.all().find(n=>n.tag==='input');input.checked=true;input.onchange();const b=h.button('Autorizar possível duplicidade');assert(b);b.onclick();assert.equal((await h.promise).size,1);assert.equal(h.modalCount,1);});
 await test('Usar existentes avança sem autorizar qualquer criação',async()=>{const h=setup([missing(1),existing(2)]);const button=h.button('Usar existentes');assert(button.textContent.includes('pular 1'));button.onclick();assert.equal((await h.promise).size,0);});
 await test('Somente comissão: avança sem criar pedidos',async()=>{const h=setup([commission(1)]);assert.equal(h.all().filter(n=>n.tag==='input').length,0);assert(!h.button('Criar novos pedidos'));h.button('Avançar para').onclick();assert.equal((await h.promise).size,0);});
 await test('Cancelar fecha a escolha e rejeita sem lançar',async()=>{const h=setup([missing(1)]);const rejected=assert.rejects(h.promise,/cancelado/);h.button('Cancelar').onclick();await rejected;assert(h.controller.signal.aborted);});
 await test('Desmarcar todas as pendentes impede autorização vazia',async()=>{const h=setup([missing(1)]);const input=h.all().find(n=>n.tag==='input');input.checked=false;input.onchange();assert(h.button('Criar novos pedidos').disabled);const rejected=assert.rejects(h.promise,/cancelado/);h.controller.abort();await rejected;});
 console.log(total+' cenários da confirmação única aprovados.');
})().catch(e=>{console.error(e);process.exitCode=1});
