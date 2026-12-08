const fs=require('node:fs'),assert=require('node:assert/strict');
const s=fs.readFileSync('extensao/automation.js','utf8');const start=s.indexOf('    // Conferir todos os selecionados'),end=s.indexOf("    onStatus('ISS CORRETORA — aplicando filtro",start);
async function trial(preset,names,fail=false){
 let checks=preset.map(([caption,checked])=>({caption,checked,getAttribute:()=>caption}));let clicks=[];
 const scope={tagName:'WA-DIALOG'},marker={tagName:'WA-TEXT-VIEW',parentElement:scope};
 const deps={opts:{selectedFilterNames:names},filterName:names[0],source:{},entryMode:true,purchaseMode:false,signal:null,onLog(){},findIssFilterManagerMarker:()=>marker,listIssActiveNodes:root=>root===scope?checks:[],findIssSavedFilterCheckbox:(d,name)=>checks.find(x=>x.caption===name),isIssCheckboxChecked:n=>n.checked,trustedClick:async n=>{clicks.push(n.caption);checks=checks.map(x=>x===n?{...x,checked:fail?x.checked:!x.checked}:x);return true},waitForCondition:async fn=>fn(),waitForStableCondition:async fn=>fn()};
 deps.activateIssSavedFilterCheckbox=async n=>deps.trustedClick(n);
 const fn=new Function(...Object.keys(deps),'return (async()=>{'+s.slice(start,end)+'return selectionComplete();})()');
 const result=await fn(...Object.values(deps));return {result,checks,clicks};
}
(async()=>{
 let r=await trial([['old',true],['A',true],['B',false]],['A','B']);assert(r.result);assert.deepEqual(r.clicks,['old','B']);assert.deepEqual(r.checks.map(x=>x.checked),[false,true,true]);
 r=await trial([['old',false],['A',true]],['A']);assert(r.result);assert.deepEqual(r.clicks,[]);
 await assert.rejects(trial([['A',true]],['A','missing']),/desapareceu/);
 await assert.rejects(trial([['old',true],['A',true]],['A'],true),/desmarcado/);
 await assert.rejects(trial([['A',false]],['A'],true),/seleção/);
 console.log('Seleção no gerenciador: vários filtros, filtro anterior, componente recriado e falhas OK');
})().catch(e=>{console.error(e);process.exit(1)});
