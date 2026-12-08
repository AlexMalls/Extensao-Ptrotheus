const assert=require('node:assert/strict'),fs=require('node:fs');
const a=fs.readFileSync('extensao/automation.js','utf8'),c=fs.readFileSync('extensao/content.js','utf8'),b=fs.readFileSync('extensao/background.js','utf8');
const api=require('../extensao/automation.js');
const part=(s,x,y)=>s.slice(s.indexOf(x),s.indexOf(y,s.indexOf(x)));
let tests=0;
async function scanTest(n,pages=1,lag=0,abort=false){
 let time=0,index=0,change=null,reads=0,clicks=0;
 const ctl=new AbortController();
 const m={Date:{now:()=>time},throwIfAborted:s=>s?.throwIfAborted(),abortableSleep:async ms=>{time+=ms;if(abort)ctl.abort()},emitDiagnostic(){},invoiceEntryPage:()=>{if(change&&time>=change.at){index=change.index;change=null}reads++;return {rows:Array.from({length:n},(_,i)=>({supplier:'A',raw:String(i+index*n),number:String(i+index*n).padStart(9,'0')})),fingerprint:String(index),empty:!n,grid:1}},invoiceOrderNavButton:(d,p,k)=>k,isElementStateActive:()=>false,invoiceOrderExposed:()=>true,invoiceOrderGuardedClick:async(k,check)=>{check();clicks++;const next=k==='top'?0:k==='bottom'?pages-1:Math.min(pages-1,index+1);if(lag)change={index:next,at:time+lag};else index=next;return true}};
 const source=part(a,'  async function waitForCondition(','  async function waitForStableCondition(')+a.split('\n').find(l=>l.includes('function invoiceEntryNumber(value)'))+'\n'+part(a,'  async function scanInvoiceEntryDocuments(','  function invoiceEntryIncludeButton(');
 const scan=new Function(...Object.keys(m),source+';return scanInvoiceEntryDocuments')(...Object.values(m));
 const work=scan({},{number:'2',supplierCode:'A'},{stepDelayMs:200,signal:ctl.signal});
 if(abort){await assert.rejects(work,{name:'AbortError'});tests++;return}
 const res=await work;assert.equal(res.count,n*pages);assert.equal(new Set(res.records.map(r=>r.raw)).size,res.count);
 tests++;return {n,pages,lag,ms:time,reads,clicks};
}
(async()=>{
 for(const n of [0,9,10,11,12,30])console.log(await scanTest(n));
 for(const n of [9,12])for(const lag of [0,600,2500])await scanTest(n,3,lag);
 await scanTest(12,3,0,true);
 const row={number:'000000002',raw:'2',series:'E',supplier:'000005',store:'01',date:'30/11/2026',cents:100};
 const scan={key:'one',records:[row]},page={empty:false,rows:[{...row}]};
 assert(api.invoiceAttachmentScanReusable(scan,page,'one'));
 for(const k of ['number','raw','series','supplier','store','date','cents'])assert(!api.invoiceAttachmentScanReusable(scan,{...page,rows:[{...row,[k]:'changed'}]},'one'));
 for(const p of [{empty:true,rows:[]},{empty:false,rows:[]},{empty:false,rows:[row,row]}])assert(!api.invoiceAttachmentScanReusable(scan,p,'one'));
 assert(!api.invoiceAttachmentScanReusable(scan,page,'two'));assert(!api.invoiceAttachmentScanReusable({...scan,records:[row,row]},page,'one'));tests++;
 const keys=new Function(part(b,'function invoiceSessionKeysForTab(','chrome.tabs.onRemoved')+';return invoiceSessionKeysForTab')();
 const list=['invoiceSelected_corretora_7','invoiceSelected_corretora_7_visual_path','invoiceSelected_administradora_7_visual_path','invoiceSelected_corretora_70_visual_path','invoiceSelected_administradora_8','invoiceCorSelected_7','other'];
 assert.deepEqual(keys(list,7),list.filter((_,i)=>[0,1,2,5].includes(i)));tests++;
 let calls=0;const nested={querySelectorAll:()=>{calls++;return [{tagName:'B',active:true}]}};const frame={querySelectorAll:()=>{calls++;return [{tagName:'C',active:true}]}};
 const root={querySelectorAll:()=>{calls++;return [{tagName:'A',active:true,shadowRoot:nested},{tagName:'IFRAME',active:false,contentDocument:frame},{tagName:'LOCKED',active:true,locked:true}]}};
 const active=new Function('isElementActive','isControlLocked',part(a,'  function listIssActiveNodes(','  function findIssCorretoraAccountsPayableMarker(')+';return listIssActiveNodes')(n=>n.active,n=>n.locked);
 assert.deepEqual(active(root,()=>true).map(n=>n.tagName),['A','B','C']);assert.equal(calls,3);tests++;
 // More suppliers: selected item remains visible, all items reachable, query resets page size.
 const suppliers=Array.from({length:240},(_,i)=>({supplier:{key:String(i),code:String(i),name:'Empresa '+i,store:'01'},search:'EMPRESA '+i}));
 const mk=()=>({children:[],append(n){this.children.push(n)}});const select={value:'',replaceChildren(f){this.children=f.children}};
 const controls=new Function('supplierSearchIndex','supplierSearch','supplierChoice','supplierSelect','document','el','invoiceSupplierFold',"let supplierLimit=100,lastSupplierQuery=null,lastSupplierOptions=null;const moreSuppliers={};"+part(c,'    function supplierOptions(){','    let speciesManual=')+';return {render:supplierOptions,more:moreSuppliers,next(){supplierLimit+=100;lastSupplierOptions=null;supplierOptions()}}')(suppliers,{value:''},{key:'239'},select,{createDocumentFragment:mk},(tag,text)=>({tag,text}),s=>s.toUpperCase());
 controls.render();assert.equal(select.children.length,102);assert(select.children.some(x=>x.value==='239'));controls.next();assert.equal(select.children.length,202);controls.next();assert.equal(select.children.length,241);assert(controls.more.hidden);tests++;
 // Protection: read current state every time; retain target checks outside this function.
 let now=100,callsCdp=[],state={visibility:'visible',hidden:false},reads=0;const session={};
 const protect=new Function('protectionSessions','readRendererState','sendCdp','normalizeError','Date',part(b,'async function reassertProtection(','async function startProtection(')+';return reassertProtection')(new Map([[1,session]]),async()=>{reads++;return state},async(_,cmd)=>callsCdp.push(cmd),String,{now:()=>now});
 assert((await protect(1)).ok);assert.equal(callsCdp.length,2);now+=100;assert((await protect(1)).ok);assert.equal(callsCdp.length,2);assert.equal(reads,3);
 state={visibility:'hidden',hidden:true};now+=10;await protect(1);assert.equal(callsCdp.length,4);now+=1100;await protect(1);assert.equal(callsCdp.length,6);tests++;
 console.log(tests+' cenários aprovados');
})().catch(e=>{console.error(e);process.exit(1)});
