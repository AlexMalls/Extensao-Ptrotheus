const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../extensao/automation.js'),'utf8');
function fn(name,async=false){const a=source.indexOf('  '+(async?'async ':'')+'function '+name+'(');assert(a>=0,name);const tail=source.slice(a+3),next=tail.search(/\n  (?:async )?function /);return source.slice(a,a+3+next);}
const norm=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
const rules=(supplier,date='10/08/2026')=>[{field:'Fornecedor',operator:'Igual a',value:supplier},{field:'Data Emissao',operator:'Maior ou igual a',value:date,valueType:'date',invoiceRecentDate:true}];
function harness({mode='entry',empty=false,dropToken=null,oldSelection=false,stuck=false}={}){
 let create=false,manager=false,applied=false,saves=0,creates=0,applies=0;const tokens=[],saved=new Map(),doc={};
 const key=d=>{const [day,month,year]=String(d||'').split('/');return year+month+day;};
 const control=(kind,value='')=>({kind,value,getAttribute:n=>n==='caption'?value:null});
 const name=control('name'),field=control('field'),operator=control('operator'),expression=control('expression');
 const checkbox=(name,checked)=>({kind:'check',checked,getAttribute:k=>k==='caption'?name:null});
 if(oldSelection)saved.set('Filtro antigo',checkbox('Filtro antigo',true));
 const marked=()=>[...saved.values()].filter(n=>n.checked),banner={},filterButton=control('filter');
 const tokenNodes=()=>tokens.map(c=>({getAttribute:k=>k==='caption'?c:null,closest:()=>panel}));
 const panel={querySelectorAll:()=>tokenNodes()};
 const dialog={querySelectorAll:s=>s.includes('tscrollbox')?[panel]:tokenNodes()};
 const managerScope={tagName:'WA-DIALOG',querySelectorAll:()=>[...saved.values()]};
 const opts=()=>[{text:'Data Emissao'},{text:'DT Emissao'},{text:'Igual a'},{text:'Maior ou igual a'}];
 const c={console,Date,WeakMap,Set,Map,document:doc,normalizeText:norm,normalizeIssNavigationLabel:norm,
  invoiceCombinedFilters:new WeakMap(),invoiceDateKey:key,invoiceOrderNorm:v=>norm(v).replace(/[^a-z0-9]/g,''),invoiceDateFieldAliases:['dtemissao'],invoiceDateOperatorMatches:v=>norm(v)==='maior ou igual a',
  invoiceRecentRulesValid:r=>r.length===2&&r[0].field==='Fornecedor'&&r[0].operator==='Igual a'&&r[1].valueType==='date',
  formatIssFilterConditionCaption:r=>r.field+' '+r.operator+' '+(r.valueType==='date'?r.value:"'"+r.value+"'"),
  findIssFilterCreateDialog:()=>create?dialog:null,
  findIssFilterManagerMarker:()=>manager?managerScope:null,findIssFilterManagerCreateButton:()=>manager?control('create'):null,
  findIssFilterNameControl:()=>create?name:null,findIssFilterFieldControl:()=>create?field:null,findIssFilterOperatorControl:()=>create?operator:null,findIssFilterExpressionControl:()=>create?expression:null,
  findIssFilterAddButton:()=>create?control('add'):null,findIssFilterSaveButton:()=>create?control('save'):null,
  findIssFilterLogicalConnectorButton:(d,t)=>create?control('token',t):null,findIssFilterConditionButton:(d,caption)=>{const n=tokenNodes().filter(n=>norm(n.getAttribute('caption'))===norm(caption));return n.length===1?n[0]:null;},
  findIssSavedFilterCheckbox:(d,n)=>saved.get(n)||null,isIssCheckboxChecked:n=>n.checked,
  findIssFilterApplyButton:()=>manager?control('apply'):null,
  findIssFilterBanner:()=>applied?banner:null,findIssCorretoraFilterButton:()=>filterButton,findSantanderReceivablesFilterButton:()=>filterButton,findSantanderBankFilterButton:()=>filterButton,
  invoiceEntryReady:()=>!manager&&!create,invoicePurchaseOrderReady:()=>!manager&&!create,
  invoiceEntryEmpty:()=>empty,invoicePurchaseOrderEmpty:()=>empty,
  invoiceEntryGrid:()=>({}),invoicePurchaseOrderGrid:()=>({}),invoiceRecentGridMatches:()=>true,
  invoiceEntryFilterApplied:()=>applied,invoicePurchaseOrderFilterApplied:()=>applied,
  waitForIssCorretoraAccountsPayableReady:async()=>({ready:true}),isIssGridFilteredByRules:()=>applied,getIssGridColumnValues:()=>['20505'],invoiceEntrySupplierValues:()=>empty?[]:['002115','000372'],invoicePurchaseOrderSupplierValues:()=>empty?[]:['002115','000372'],
  readIssFilterTextControl:n=>n?.value||'',readIssFilterComboboxText:n=>n?.value||'',
  getIssFilterNativeSelect:()=>({options:opts()}),getIssOptionText:n=>n.text,
  setIssFilterComboboxByText:(n,v)=>{n.value=v;return true;},
  dispatchIssFilterTextControl:async(n,v)=>{n.value=v;return true;},dispatchIssFilterDateControl:async(n,v)=>{n.value=v;return true;},
  isIssControlReady:()=>true,isElementActive:()=>true,normalizeSoomarStepDelayMs:n=>n,
  emitDiagnostic:()=>{},describeActionTarget:n=>n?{kind:n.kind}:null,
  armIssClickValidation:(n,validate)=>({error:()=>null,release:()=>{}}),
  throwIfAborted:s=>{if(s?.aborted)throw Error('cancelado');},abortableSleep:async()=>{},
  waitForCondition:async p=>p(),waitForStableCondition:async p=>p(),
  VERIFIED_ACTION_RETRY_POLICIES:{NEVER_BLIND_RETRY:1,VERIFY_BEFORE_RETRY:2},
  collectRoots:root=>[root],getComposedParentForState:n=>null,
  performVerifiedAction:async(d,action)=>{const target=action.findTarget(d);assert(target,'alvo '+action.label);await action.execute(target);return !!action.isSuccess(d);}
 };
 const click=async n=>{switch(n.kind){
  case 'filter':manager=true;break;
  case 'create':create=true;manager=false;creates++;tokens.splice(0);break;
  case 'token':if(n.value!==dropToken)tokens.push(n.value);break;
  case 'add':tokens.push(c.formatIssFilterConditionCaption({field:field.value,operator:operator.value,value:expression.value,valueType:/^\d\d\//.test(expression.value)?'date':''}));break;
  case 'save':saved.set(name.value,checkbox(name.value,false));saves++;create=false;manager=true;break;
  case 'check':if(!stuck||n!==saved.get('Filtro antigo'))n.checked=!n.checked;break;
  case 'apply':assert.equal(marked().length,1);manager=false;applied=true;applies++;break;
 }return true;};
 c.activateIssSavedFilterCheckbox=async(n,o)=>n.checked||o.onTrustedClick(n);
 vm.createContext(c);
 for(const name of ['issFilterTokensEqual','readIssFilterExpressionTokens','isIssFilterTokenSequenceValid','isIssFilterExpressionComplete','buildInvoiceSupplierFilter'])vm.runInContext(fn(name),c);
 vm.runInContext(fn('runIssCorretoraDynamicFilter',true),c);
 return {c,doc,tokens,saved,run:sets=>c.runIssCorretoraDynamicFilter(doc,{...(mode==='iss'?{}:{[mode==='entry'?'entryDocuments':'purchaseOrders']:true,invoiceFilterSets:sets}),rules:sets[0],filterName:'AUTO NF TESTE',onTrustedClick:click,onTrustedText:async()=>true,onTrustedKey:async()=>true}),get counts(){return {creates,saves,applies};}};
}
let total=0;async function test(name,f){await f();total++;console.log('OK',name);}
(async()=>{
 for(const mode of ['entry','purchase'])for(const n of [1,2,3,20])await test(mode+': '+n+' fornecedor(es) em um único filtro',async()=>{
  const h=harness({mode}),sets=Array.from({length:n},(_,i)=>rules(String(i+1).padStart(6,'0'))),result=await h.run(sets);
  assert.equal(result.filterNames.length,1);assert.deepEqual(h.counts,{creates:1,saves:1,applies:1});
  assert.equal(h.tokens.filter(t=>t==='ou').length,n-1);assert.equal(h.tokens.filter(t=>t==='e').length,1);assert.equal(h.tokens.filter(t=>t==='(').length,n>1?1:0);assert.equal(h.tokens.filter(t=>t===')').length,n>1?1:0);
  if(n>1){assert.equal(h.tokens[0],'(');assert.equal(h.tokens.at(-3),')');assert.equal(h.tokens.at(-2),'e');}
  assert(h.tokens.at(-1).includes('DT Emissao Maior ou igual a 10/08/2026'));
 });
 await test('Cortes diferentes usam o menor início para todos e não alteram o pedido original',async()=>{const h=harness(),sets=[rules('002115','11/08/2026'),rules('000372','10/07/2026')],before=JSON.stringify(sets);await h.run(sets);assert(h.tokens.at(-1).includes('10/07/2026'));assert.equal(JSON.stringify(sets),before);assert(vm.runInContext('invoiceCombinedFilters.get(document)',h.c).sets.every(r=>r[1].value==='10/07/2026'));});
 await test('Seleção antiga é desmarcada antes de aplicar filtro único',async()=>{const h=harness({oldSelection:true});await h.run([rules('002115'),rules('000372')]);assert.equal(h.saved.get('Filtro antigo').checked,false);});
 await test('Zero registros é resultado válido e não cria filtros extras',async()=>{const h=harness({empty:true}),r=await h.run([rules('002115'),rules('000372')]);assert.equal(r.renderedRows,0);assert.equal(h.counts.creates,1);});
 for(const token of ['(',')','ou','e'])await test('Operador '+token+' não confirmado impede Salvar/Aplicar',async()=>{const h=harness({dropToken:token});await assert.rejects(h.run([rules('002115'),rules('000372')]),/não confirmado/);assert.equal(h.counts.saves,0);assert.equal(h.counts.applies,0);});
 await test('Fornecedores repetidos bloqueiam antes de interagir',async()=>{const h=harness();await assert.rejects(h.run([rules('002115'),rules('002115')]),/inválido/);assert.equal(h.counts.creates,0);});
 await test('Sequência com E entre fornecedores ou sem parênteses não é aceita',async()=>{const h=harness(),captions=['Fornecedor A','Fornecedor B','Data'];for(const actual of [['Fornecedor A','e','Fornecedor B','e','Data'],['Fornecedor A','ou','Fornecedor B','e','Data']]){const panel={querySelectorAll:()=>actual.map(c=>({getAttribute:()=>c}))};assert.equal(h.c.isIssFilterTokenSequenceValid(panel,captions,['(','Fornecedor A','ou','Fornecedor B',')','e','Data']),false);}});
 await test('Seleção antiga que não desmarca impede Aplicar',async()=>{const h=harness({oldSelection:true,stuck:true});await assert.rejects(h.run([rules('002115'),rules('000372')]),/permaneceu marcado/);assert.equal(h.counts.applies,0);});
 await test('Cache do filtro aceita todos os fornecedores, preserva corte mais antigo e rejeita outro fornecedor',async()=>{const h=harness();await h.run([rules('002115','10/08/2026'),rules('000372','10/07/2026')]);vm.runInContext(fn('invoiceBrowseRuleSets'),h.c);assert.equal(h.c.invoiceBrowseRuleSets(h.doc,'entry',rules('002115','10/08/2026')).length,2);assert.equal(h.c.invoiceBrowseRuleSets(h.doc,'entry',rules('999999')).length,0);assert.equal(h.c.invoiceBrowseRuleSets(h.doc,'purchase',rules('002115')).length,1);h.c.findIssFilterBanner=()=>({});assert.equal(h.c.invoiceBrowseRuleSets(h.doc,'entry',rules('002115')).length,0);});
 await test('Rotina ISS preserva condições ligadas por E, sem grupo de fornecedores',async()=>{const h=harness({mode:'iss'});await h.run([[{field:'Natureza',operator:'Igual a',value:'20505'},{field:'Vencto Real',operator:'Igual a',value:'10/12/2026',valueType:'date'}]]);assert.equal(h.tokens.length,3);assert.equal(h.tokens[1],'e');assert(!h.tokens.includes('('));assert.equal(h.counts.creates,1);});
 console.log(total+' cenários de filtros aprovados.');
})().catch(e=>{console.error(e);process.exitCode=1});
