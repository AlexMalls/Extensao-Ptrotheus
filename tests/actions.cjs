const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../extensao/automation.js'),'utf8');
function fn(name,async=false){const a=source.indexOf('  '+(async?'async ':'')+'function '+name+'(');const tail=source.slice(a+3);const next=tail.search(/\n  (?:async )?function /);assert(a>=0);return source.slice(a,a+3+next);}
function context(extra={}){const c={console,Date,throwIfAborted:s=>{if(s?.aborted)throw Error('cancelado');},emitDiagnostic:()=>{},describeActionTarget:n=>n?{id:n.id}:null,...extra};vm.createContext(c);return c;}
let total=0;async function test(name,f){await f();total++;console.log('OK',name);}
(async()=>{
 await test('Guarda rejeitada informa clique não entregue e remove listeners',async()=>{
  const handlers=new Map(),doc={addEventListener:(k,f)=>handlers.set(k,f),removeEventListener:k=>handlers.delete(k)},target={ownerDocument:doc};let valid=true,notified=0;
  const c=context({getNativeActionTarget:n=>n});vm.runInContext(fn('invoiceOrderGuardedClick'),c);
  const result=await c.invoiceOrderGuardedClick(target,()=>{if(!valid)throw Error('Alvo mudou');},{onPreDispatchBlocked:()=>notified++,onTrustedClick:async()=>{valid=false;let blocked=false;handlers.get('pointerdown')({composedPath:()=>[target],preventDefault:()=>blocked=true,stopImmediatePropagation:()=>{}});assert(blocked);return true;}});
  assert.equal(result,false);assert.equal(notified,1);assert.equal(handlers.size,0);
 });
 await test('Clique válido não é classificado como bloqueado',async()=>{
  const handlers=new Map(),doc={addEventListener:(k,f)=>handlers.set(k,f),removeEventListener:k=>handlers.delete(k)},target={ownerDocument:doc};let notified=0;
  const c=context({getNativeActionTarget:n=>n});vm.runInContext(fn('invoiceOrderGuardedClick'),c);
  assert(await c.invoiceOrderGuardedClick(target,()=>{},{onPreDispatchBlocked:()=>notified++,onTrustedClick:async()=>{handlers.get('pointerdown')({composedPath:()=>[target]});return true;}}));assert.equal(notified,0);assert.equal(handlers.size,0);
 });
 await test('Cancelar antes do clique não envia eventos',async()=>{
  let sent=0;const c=context({getNativeActionTarget:n=>n});vm.runInContext(fn('invoiceOrderGuardedClick'),c);
  assert.throws(()=>c.invoiceOrderGuardedClick({},()=>{},{signal:{aborted:true},onTrustedClick:()=>sent++}),/cancelado/);assert.equal(sent,0);
 });
 await test('Erro do transporte também limpa listeners',async()=>{
  const handlers=new Set(),target={ownerDocument:{addEventListener:k=>handlers.add(k),removeEventListener:k=>handlers.delete(k)}};
  const c=context({getNativeActionTarget:n=>n});vm.runInContext(fn('invoiceOrderGuardedClick'),c);
  await assert.rejects(c.invoiceOrderGuardedClick(target,()=>{},{onTrustedClick:async()=>{throw Error('CDP desconectou');}}),/CDP desconectou/);assert.equal(handlers.size,0);
 });
 function nav(){let ready=false,clicks=0;const waits=[],target={id:'menu'};const c=context({hasSantanderBankBlockingAlert:()=>false,logInvoiceScreenSnapshot:()=>{},invoiceOrderExposed:()=>true,abortableSleep:async()=>{},waitForStableCondition:async(p,ms)=>{waits.push(ms);return p();},invoiceOrderGuardedClick:async(t,v,o)=>{clicks++;v();if(clicks===1){o.onPreDispatchBlocked();return false;}ready=true;return true;}});vm.runInContext(fn('invoicePurchaseClickWithEffect',true),c);return {c,target,waits,get clicks(){return clicks;},success:()=>ready};}
 await test('Clique cancelado readquire alvo sem aguardar timeout de 35 s',async()=>{
  const n=nav();await n.c.invoicePurchaseClickWithEffect({}, {onTrustedClick:async()=>true},{label:'Documento de Entrada',find:()=>n.target,allowed:()=>true,success:n.success,timeout:35000});assert.equal(n.clicks,2);assert.equal(n.waits[0],800);assert.equal(n.waits.length,2);
 });
 await test('Inclusão de entrada já enviada não repete em resultado incerto',async()=>{
  const n=nav();let sent=0;n.c.invoiceOrderGuardedClick=async()=>{sent++;return true;};await assert.rejects(n.c.invoicePurchaseClickWithEffect({}, {},{label:'Incluir Documento de Entrada',find:()=>n.target,allowed:()=>true,success:()=>false}),/não confirmado/);assert.equal(sent,1);
 });
 await test('Inclusão de pedido já enviada também não repete em resultado incerto',async()=>{
  const n=nav();let sent=0;n.c.invoiceOrderGuardedClick=async()=>{sent++;return true;};await assert.rejects(n.c.invoicePurchaseClickWithEffect({}, {},{label:'Incluir pedido',find:()=>n.target,allowed:()=>true,success:()=>false}),/não confirmado/);assert.equal(sent,1);
 });
 function save(){let clicks=0,valid=true;const target={},c=context({invoiceEntrySavePreflight:()=>({ok:valid,dateOk:valid,date:valid?'10/12/2026':'',expectedDate:'10/12/2026',errors:[]}),waitForStableCondition:async p=>p(),invoiceEntryDraftAction:()=>target,invoiceOrderGuardedClick:async(t,validate)=>{validate();clicks++;return true;},waitInvoiceEntryReset:async()=>{throw Error('resultado incerto');},diagnoseSantanderBaseDate:()=>[]});vm.runInContext(fn('saveInvoiceEntryDocument',true),c);return {c,get clicks(){return clicks;},invalidate:()=>valid=false};}
 await test('Salvar com resultado incerto nunca é reenviado',async()=>{const n=save();await assert.rejects(n.c.saveInvoiceEntryDocument({}, {}, {},{onTrustedClick:async()=>true}),/resultado incerto/);assert.equal(n.clicks,1);});
 await test('Alteração da data no instante do despacho impede Salvar',async()=>{const n=save();await assert.rejects(n.c.saveInvoiceEntryDocument({}, {}, {},{onSaveAttempt:n.invalidate,onTrustedClick:async()=>true}),/Salvar bloqueado/);assert.equal(n.clicks,0);});
 console.log(total+' cenários de ações aprovados.');
})().catch(e=>{console.error(e);process.exitCode=1});
