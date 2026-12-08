const assert=require('node:assert/strict'),fs=require('node:fs'),api=require('../extensao/automation');
const source=fs.readFileSync('extensao/automation.js','utf8');
const part=(x,y)=>source.slice(source.indexOf(x),source.indexOf(y,source.indexOf(x)));
const field=(supplierCode,issueDate='07/12/2026')=>({supplierCode,issueDate,netCents:100,number:'2'});
const row=(supplier,number='000000002',cents=100)=>({supplier,number,raw:number,item:'0001',store:'01',series:'E',date:'07/12/2026',cents});
const plans=api.invoiceFilterPlan([field('A'),field('B'),field('A','01/11/2026')]);
assert.equal(plans.length,2);assert.equal(plans[0][1].value,'01/07/2026');
assert.throws(()=>api.invoiceFilterPlan([field('A','invalid')]));
assert.equal(api.invoicePurchaseRecentMatches([row('A'),row('B')],field('A')).length,1);
assert.equal(api.invoicePurchaseRecentMatches([row('B')],field('A')).length,0);
let calls=[],fail=false;
const group=new Function('invoiceRecentRules','invoiceDateKey','throwIfAborted','runIssCorretoraDynamicFilter','emitDiagnostic',part('  const invoiceFilterGroups=','  function invoiceRecentGridMatches(')+';return {run:runInvoiceGroupFilters,clear:clearInvoiceFilterGroups,get:invoiceGroupRules,accept:invoiceGroupAccepts}')(
 api.invoiceRecentRules,d=>d.split('/').reverse().join(''),s=>s?.throwIfAborted(),async(d,o)=>{calls.push(o);if(fail)throw Error('failed')},()=>{});
const doc={};
async function purchase(pages,fields){
 let index=0;const page=()=>({empty:!pages[index].length,rows:pages[index],fingerprint:JSON.stringify(pages[index])});
 const fn=new Function('invoiceOrderStablePage','invoiceOrderMove','throwIfAborted','invoicePurchaseRecentMatches','emitDiagnostic',part('  async function scanInvoicePurchaseGroup(','  async function scanInvoicePurchaseOrdersOnce(')+';return scanInvoicePurchaseGroup')(
 async()=>page(),async(d,f,o,a)=>{index=a==='top'?0:a==='bottom'?pages.length-1:Math.min(pages.length-1,index+1);return page()},()=>{},api.invoicePurchaseRecentMatches,()=>{});
 return fn({},fields,{},10);
}
async function entry(pages,fields){
 let time=0,index=0;
 const m={Date:{now:()=>time},throwIfAborted(){},abortableSleep:async ms=>time+=ms,emitDiagnostic(){},invoiceEntryPage:()=>({rows:pages[index],fingerprint:JSON.stringify(pages[index]),empty:!pages[index].length,grid:1}),invoiceOrderNavButton:(d,p,k)=>k,isElementStateActive:()=>false,invoiceOrderExposed:()=>true,invoiceOrderGuardedClick:async(k,check)=>{check();index=k==='top'?0:k==='bottom'?pages.length-1:Math.min(pages.length-1,index+1);return true}};
 const text=part('  async function waitForCondition(','  async function waitForStableCondition(')+source.split('\n').find(l=>l.includes('function invoiceEntryNumber(value)'))+'\n'+part('  async function scanInvoiceEntryDocuments(','  function invoiceEntryIncludeButton(');
 return new Function(...Object.keys(m),text+';return scanInvoiceEntryDocuments')(...Object.values(m))({},fields,{});
}
(async()=>{
 await group.run(doc,[field('A'),field('B')],{entryDocuments:true});
 assert.equal(calls.length,2);assert.equal(calls[0].prepareOnly,true);assert.equal(calls[1].prepareOnly,false);assert.equal(calls[1].managerAlreadyOpen,true);assert.equal(calls[1].selectedFilterNames.length,2);
 assert(group.accept(doc,'entry',field('A'),'B','07/12/2026'));assert(!group.accept(doc,'entry',field('A'),'C','07/12/2026'));assert(!group.accept(doc,'entry',field('A'),'B','01/01/2026'));
 assert.deepEqual(group.get(doc,'entry',api.invoiceRecentRules(field('C'))),[]);
 group.clear(doc);assert(!group.accept(doc,'entry',field('A'),'B','07/12/2026'));
 fail=true;await assert.rejects(group.run(doc,[field('A'),field('B')],{entryDocuments:true}));assert(!group.accept(doc,'entry',field('A'),'B','07/12/2026'));
 for(const pages of [[[]],[[row('A'),row('B')]],[[row('A')],[row('B')]],[[row('B')]],[[row('B')],[row('A')],[row('B','000000003')]]]){
  const p=await purchase(pages,field('A')),e=await entry(pages,field('A'));
  assert(p.recent.every(r=>r.supplier==='A'));assert(e.records.every(r=>r.supplier==='A'));assert.equal(e.count,e.records.length);
  const count=pages.flat().filter(r=>r.supplier==='A').length;assert.equal(e.count,count);assert.equal(p.recent.length,count);
  assert(!e.occupiedNumbers.includes('000000003'));
 }
 console.log('Filtros conjuntos: criação em sequência, fornecedores isolados, zero resultados, múltiplas páginas e falha na criação OK');
})().catch(e=>{console.error(e);process.exit(1)});
