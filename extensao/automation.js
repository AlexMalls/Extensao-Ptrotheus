(function (rootFactory) {
  const api = rootFactory();
  if (typeof window !== 'undefined') {
    window.PosProtheusAutomation = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(function () {
  const POLL_INTERVAL_MS = 1000;
  const TARGET_PANEL = 'Painel Comissões a Pagar';
  const TARGET_LOTE_MANUAL = 'Lote Manual';
  const TARGET_AVANCAR = 'Avançar';
  const TARGET_GRP_COMISSAO = 'Grp Comissao';
  const TARGET_FINALIZAR = 'Finalizar';
  const TARGET_CALCULAR_AGORA = 'Calcular as comissões a pagar agora';
  const PROCESSING_WINDOW_TEXT = 'Gerando composição de comissão';
  const LOG_WINDOW_TEXT = 'Log Calculo Comissões a Pagar';
  const UPDATING_WINDOW_TEXT = 'Atualizando Listagem';
  const INTENSIVE_POLL_INTERVAL_MS = 250;
  const STATE_WATCH_FALLBACK_MS = 500;
  const MARKER_MISSING_RESCAN_MS = 1000;
  const MARKER_INACTIVE_RESCAN_MS = 5000;
  const POST_UPDATE_DELAY_MS = 1000;
  const POST_PROCESSING_SAFETY_TIMEOUT_MS = 10000;
  const ACTION_EFFECT_TIMEOUT_MS = 5000;
  const ACTION_EFFECT_POLL_MS = 250;
  const ACTION_RETRY_DELAY_MS = 2000;
  const ACTION_MAX_ATTEMPTS = 3;
  const VERIFIED_ACTION_RETRY_POLICIES = Object.freeze({
    SAFE: 'safe',
    VERIFY_BEFORE_RETRY: 'verify-before-retry',
    NEVER_BLIND_RETRY: 'never-blind-retry'
  });
  const POST_GENERATION_VERIFY_TIMEOUT_MS = 10000;
  const APPROVAL_UPDATE_TIMEOUT_MS = 30000;
  const VENDOR_PAYMENT_UPDATE_TIMEOUT_MS = 90000;
  const PAYMENT_EMAIL_SEND_TIMEOUT_MS = 120000;
  const PAYMENT_EMAIL_UPDATE_TIMEOUT_MS = 60000;
  const PAYMENT_EMAIL_POST_REFRESH_DELAY_MS = 1000;
  const STATE_WATCHDOG_STALL_MS = 2000;
  const STATE_WATCHDOG_RECHECK_MS = 1000;
  const STATE_WATCHDOG_MAX_RECOVERIES = 1;
  const ACTION_SUCCESS_STABILITY_MS = 180;
  const SOOMAR_STEP_DELAY_DEFAULT_MS = 200;
  const SOOMAR_STEP_DELAY_MIN_MS = 100;
  const SOOMAR_STEP_DELAY_MAX_MS = 1000;
  const TARGET_VENDOR_PAYMENT_GROUPS = Object.freeze([
    'COMISSAO (EXTERNOS) - ADMINISTRADORA',
    'AGENCIADOR - ADMINISTRADORA',
    'ENTIDADE DE CLASSE - ADMINISTRADORA',
    'COMISSAO (SUBPLATAFORMA) - ADMINISTRADORA',
    'GERENTE - ADMINISTRADORA'
  ]);
  const TARGET_EXTERNAL_VENDOR_COMMISSION = TARGET_VENDOR_PAYMENT_GROUPS[0];
  const INTERNAL_COMMISSION_EXPORT_GROUPS = Object.freeze({
    primary: Object.freeze(['COMISSAO (INTERNOS) - ADMINISTRADORA']),
    sdr: Object.freeze(['SDR - ADMINISTRADORA']),
    additional: Object.freeze(['CONSULTOR - CORRETORA', 'CONSULTOR - ADMINISTRADORA', 'INDICADOR - CORRETORA']),
    additional2: Object.freeze(['SUPERVISOR - ADMINISTRADORA'])
  });
  const INTERNAL_COMMISSION_EXCEL_REPLICATIONS = Object.freeze([
    Object.freeze({
      sourceName: 'ROBERTO MIGUEL SANCHES PEREIRA',
      targetName: 'TIAGO CARNEIRO DE CARVALHO',
      field: 'additional2Cents'
    })
  ]);
  const SOOMAR_EXPENSE_TYPE_MAP = Object.freeze([
    Object.freeze({ history: 'ALUGUEL MENSAL DO MES CORRENTE (RENEGOCIADO COM DESCONTO)', typeCode: '014', description: 'ALUGUEL DE VEICULO' }),
    Object.freeze({ history: 'CONDOMINIO E COTA DE IPTU', typeCode: '031', description: 'FA - CONDOMINIO' }),
    Object.freeze({ history: 'EMISSAO CONCESSIONARIA LIGHT', typeCode: '039', description: 'FA - DIVERSOS' }),
    Object.freeze({ history: 'INTERNET (PRINCIPAL - RDIO E REDUNDANCIA - FIBRA)', typeCode: '032', description: 'INTERNET' }),
    Object.freeze({ history: 'SUPORTE VENDA INTERNA E EQUIPAMENTOS', typeCode: '039', description: 'FA - DIVERSOS' }),
    Object.freeze({ history: 'USO DOS RECURSOS DEDICADOS', typeCode: '039', description: 'FA - DIVERSOS' })
  ]);
  const CONTINUATION_MESSAGE = 'Lotes, aprovações, pagamentos, Excel e envio dos extratos por e-mail concluídos.';
  const COMMISSION_GROUP_VALUES = Object.freeze(['02', '03', '06', '07', '10', '11', '14', '01', '15', '50', '52', '55', '56', '57']);
  const GRP_COMISSAO_NAME = 'M->PKA_GRPCMS';
  const GRP_COMISSAO_TITLE = 'Grupo de Comissao';
  const GRP_COMISSAO_MAXLENGTH = '2';
  const COMMISSION_DATE_FIELDS = Object.freeze({
    baixaDe: 'M->PKA_DTBXIN',
    baixaAte: 'M->PKA_DTBXFI',
    dataPagto: 'M->PKA_VENPAG'
  });
  const FORBIDDEN_DATE_FIELDS = Object.freeze([
    'M->PKA_DATINI',
    'M->PKA_DATFIM'
  ]);

  function emitDiagnostic(onLog, category, message, data) {
    if (typeof onLog !== 'function') return;
    try { onLog(category, message, data || null); } catch (_) {}
  }

  function describeActionTarget(el) {
    if (!el) return null;
    const data = {};
    try { data.tag = String(el.tagName || '').toLowerCase(); } catch (_) {}
    try { if (el.id) data.id = String(el.id); } catch (_) {}
    try { if (el.getAttribute) {
      const advpl = el.getAttribute('data-advpl');
      const caption = el.getAttribute('caption');
      const title = el.getAttribute('title');
      const name = el.getAttribute('name');
      if (advpl) data.advpl = String(advpl);
      if (caption) data.caption = String(caption).trim();
      if (title) data.title = String(title).trim();
      if (name) data.name = String(name);
    } } catch (_) {}
    const native = getNativeActionTarget(el);
    if (native && native !== el) {
      try { data.nativeTag = String(native.tagName || '').toLowerCase(); } catch (_) {}
    }
    try{const d=typeof window!=='undefined'?window.PosProtheusDiagnostic:null;if(d?.describeElement){data.html=d.describeElement(el);if(native&&native!==el)data.nativeHtml=d.describeElement(native);}}catch(_){}
    return data;
  }

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function normalizeSoomarStepDelayMs(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return SOOMAR_STEP_DELAY_DEFAULT_MS;
    return Math.min(SOOMAR_STEP_DELAY_MAX_MS, Math.max(SOOMAR_STEP_DELAY_MIN_MS, Math.round(numeric)));
  }

  async function applySoomarStepDelay(value, signal) {
    const delayMs = normalizeSoomarStepDelayMs(value);
    await abortableSleep(delayMs, signal);
    return delayMs;
  }

  function matchesAnyText(attrs, needles) {
    const haystacks = [
      attrs && attrs.title,
      attrs && attrs.caption,
      attrs && attrs.text,
      attrs && attrs.value,
      attrs && attrs.ariaLabel
    ].map(normalizeText).filter(Boolean);

    return (needles || []).some((needle) => {
      const wanted = normalizeText(needle);
      return wanted && haystacks.some((haystack) => haystack.includes(wanted));
    });
  }

  function getMenuDefinition() {
    return {
      launcherId: 'positiva-protheus-menu-launcher',
      panelId: 'positiva-protheus-menu-panel',
      position: 'fixed',
      corner: 'bottom-left'
    };
  }

  function resolveProtheusEnvironment(hostname, visibleText) {
    const host = String(hostname == null ? '' : hostname).trim().toLowerCase();
    let hostEnvironment = 'unknown';
    if (host === 'erp.positiva.com.br') hostEnvironment = 'administradora';
    if (host === 'erp-corretora.positiva.com.br') hostEnvironment = 'corretora';
    if (hostEnvironment === 'unknown') return 'unknown';

    const pageText = normalizeText(visibleText).replace(/\s*\/\s*/g, ' / ');
    const saysAdministradora = pageText.includes('positiva / administradora');
    const saysCorretora = pageText.includes('positiva / corretora');

    if (saysAdministradora && saysCorretora) return 'unknown';
    if (saysAdministradora && hostEnvironment !== 'administradora') return 'unknown';
    if (saysCorretora && hostEnvironment !== 'corretora') return 'unknown';
    return hostEnvironment;
  }

  function getRoutineDefinitions(environment) {
    const all = [
      { id: 'emissao-comissoes', label: 'Emissão de comissões', environment: 'administradora' },
      { id: 'reembolso-manual', label: 'Reembolso', environment: 'corretora' },
      { id: 'reembolso-manual', label: 'Reembolso', environment: 'administradora' },
      { id: 'nota-fiscal-cor', label: 'Lançamento de Notas', environment: 'corretora' },
      { id: 'nota-fiscal-adm', label: 'Lançamento de Notas', environment: 'administradora' },
      { id: 'iss-corretora', label: 'ISS', environment: 'corretora' },
      { id: 'santander-cor', label: 'Conciliação Santander', environment: 'corretora' },
      { id: 'santander-adm', label: 'Conciliação Santander', environment: 'administradora' },
      { id: 'extrato-bancario-mensal', label: 'Extratos Bancários Fechamento', environment: 'corretora' },
      { id: 'extrato-bancario-mensal', label: 'Extratos Bancários Fechamento', environment: 'administradora' }
    ];
    if (environment == null || environment === '') return all;
    return all.filter((routine) => routine.environment === environment);
  }

  // Leitura local e conservadora: somente campos com evidência; nunca usa o nome do PDF.
  function invoiceAbrigoReceipt(page){
    const original=String(page?.text||'').normalize('NFC').replace(/\s+/g,' ').trim();
    const folded=original.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    if(!/recibo de contribuicao para beneficios e afinidades do amn\b/.test(folded))return null;
    const header=/\babrigo do marinheiro\s+associacao civil sem fins lucrativos\s*[-–—]\s*cnpj\s*n[º°o.]?\s*72\s*\.\s*063\s*\.\s*654\s*\/\s*0001\s*-\s*75\b/i;
    if(!header.test(folded))return null;
    const ids=[...original.matchAll(/\bRecibo\s*n[º°o.]?\s*(\d{1,5}\s*-\s*\d{2}\s*\/\s*\d{4})(?!\d)/gi)];
    const parties=[...original.matchAll(/\bReceberemos\s+da\s+empresa\s+([^,]{3,150}),\s*CNPJ\s*:\s*(\d{2}\s*\.\s*\d{3}\s*\.\s*\d{3}\s*\/\s*\d{4}\s*-\s*\d{2})(?!\d)/gi)];
    const dates=[...folded.matchAll(/\brio de janeiro\s*\/\s*rj\s*,\s*(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})\b/g)];
    const amounts=[...original.matchAll(/R\s*\$\s*((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)/gi)];
    const described=[...original.matchAll(/a\s+import[aâ]ncia\s+de\s+R\s*\$\s*((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)/gi)];
    if(ids.length!==1||parties.length!==1||dates.length!==1||amounts.length<2||described.length!==1)return null;
    const cents=s=>Number(s.replace(/\D/g,'')),values=new Set(amounts.map(m=>cents(m[1])));
    const netCents=cents(described[0][1]);if(values.size!==1||!values.has(netCents)||!Number.isSafeInteger(netCents)||netCents<=0)return null;
    const months='janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' '),d=+dates[0][1],m=months.indexOf(dates[0][2])+1,y=+dates[0][3],dt=new Date(Date.UTC(y,m-1,d));
    if(y<1900||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return null;
    const recipient=parties[0][1].trim(),recipientCnpj=parties[0][2].replace(/\D/g,'');
    return {number:ids[0][1].replace(/\s/g,''),issueDate:String(d).padStart(2,'0')+'/'+String(m).padStart(2,'0')+'/'+y,netCents,issuer:'ABRIGO DO MARINHEIRO',issuerCnpj:'72063654000175',recipient,recipientCnpj};
  }
  // A emissão impressa e a competência são campos distintos, inclusive na leitura OCR.
  function applyInvoiceCompetence(fields, dates, invalid) {
    const unique=[...new Set(dates.filter(Boolean))];
    if(!unique.length&&!invalid)return fields;
    fields.competenceConflict=invalid||unique.length!==1;
    fields.competenceDate=fields.competenceConflict?null:unique[0];
    fields.issueDate=fields.competenceDate;
    fields.issueDateCandidate=null;
    delete fields.suggestions.issueDate;
    delete fields.reviewFields.issueDate;
    if(fields.competenceConflict){
      fields.warnings.push('Competência inválida ou divergente. Confira a data de emissão no ERP manualmente.');
    }else if(fields.printedIssueDate&&fields.competenceDate!==fields.printedIssueDate){
      fields.reviewFields.issueDate='Competência da nota'+(fields.printedIssueDate?' · Emissão no PDF: '+fields.printedIssueDate:'');
    }
    return fields;
  }
  // Um rotulo de identificacao nunca e uma razao social, inclusive OCR com barras verticais.
  function invoicePartyHeadingOnly(value) {
    const n=String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    return !!n && /^(?:(?:nome|razao social|empresarial|completo|fantasia|prestador(?: de servicos)?|fornecedor|emitente|tomador(?: de servicos)?|adquirente|destinatario|remetente|cliente|beneficiario|recebedor|contratante|contratad[oa]|do|da|de)(?: |$))+$/.test(n);
  }
  function extractInvoiceFields(source, model) {
    const companies = {
      '25006061000197': {environment:'ADM',name:'Positiva Administradora de Benefícios Ltda'},
      '28929873000100': {environment:'COR',name:'Positiva Corretora de Seguros Ltda'}
    };
    const fold = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\S\r\n]+/g,' ').trim();
    const digits = s => String(s||'').replace(/\D/g,'');
    const cnpjRe = /(?<!\d)(?:\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2})(?!\d)/g;
    const names = s => fold(s).replace(/[^a-z0-9]+/g,' ').trim();
    const companyName = s => names(s).replace(/ (?:ltda|limitada)$/,'');
    const buckets = {number:new Set(),date:new Set(),net:new Set(),issuer:new Set(),issuerCnpj:new Set(),recipient:new Set(),recipientCnpj:new Set()};
    const warnings = new Set();
    const payableCandidates=new Set(), dateCandidates=new Set(), spGross=new Set(), spCharged=new Set();
    const evidence = new Set(); const reviewFields = {}; let spZeroRetentions=false, spRetentionRisk=false;
    const add = (k,v)=>{if((k==='issuer'||k==='recipient')&&invoicePartyHeadingOnly(v))return;if(v!==null&&v!==undefined&&v!=='')buckets[k].add(v);};
    const money = s => {
      const t=String(s).replace(/^R\s*\$\s*/i,'').trim();
      if(!/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$|^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(t))return null;
      const i=Math.max(t.lastIndexOf(','),t.lastIndexOf('.'));
      const cents=Number(t.slice(0,i).replace(/[.,]/g,'')+t.slice(i+1));
      return Number.isSafeInteger(cents)&&cents>=0?cents:null;
    };
    const date = s=>{const m=/^(\d{2})[\/-](\d{2})[\/-](\d{4})$/.exec(s);if(!m)return null;const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return +m[3]>=1900&&d.getUTCFullYear()===+m[3]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[1]?`${m[1]}/${m[2]}/${m[3]}`:null;};
    const number = s=>/^[0-9]{1,20}$/.test(s)?s.replace(/^0+(?=\d)/,''):null;
    const validName = s=>{const n=String(s||'').trim().replace(/\s+/g,' ');return !invoicePartyHeadingOnly(n)&&!/^(?:nome(?:\s*\/\s*nome)?(?:\s+empresarial|\s+completo)?|nome\s*\/\s*razao social|razao social|empresarial)\s*[:.-]?$/i.test(fold(n))&&n.length>=3&&n.length<=180&&/[\p{L}]{2}/u.test(n)&&!/[\d]{4,}|@|R\$|:/.test(n)&&!/^\s*\//.test(n)&&! /^(?:cnpj|cpf|endereco|municipio|inscricao|telefone|email|e-mail|nome\s*\/|valor|data|nao identificado|[-–])/i.test(fold(n))?n:null;};
    const numLabel = /^(?:numero|n[º°o.]|nro\.?|num\.?)\s*(?:d[aoe]\s+)?(?:nfs\s*-?\s*e|nf\s*-?\s*e|nota(?: fiscal)?|recibo)\s*[:#-]?\s*(\d{1,20})?\s*$/;
    const numReverse = /^(?:nfs\s*-?\s*e|nf\s*-?\s*e|nota(?: fiscal)?|recibo)\s*(?:numero|n[º°o.]|nro\.?|num\.?)?\s*[:#-]?\s*(\d{1,20})\s*$/;
    const competenceLabel=/^(?:data (?:de |da )?)?competencia(?: d[aoe] (?:nfs\s*-?\s*e|nf\s*-?\s*e|nota(?: fiscal)?|servicos?))?\s*[:\-]?\s*(\d{2}[/-]\d{2}[/-]\d{4})?$/;
    const competenceDates=new Set();let invalidCompetence=false;
    function captureCompetence(raw){
      if(!/^\d{2}[/-]\d{2}[/-]\d{4}$/.test(raw))return;
      const value=date(raw);if(value)competenceDates.add(value);else invalidCompetence=true;
    }
    const issueLabel = /^(?:data(?: e hora)? (?:d[ae] )?emissao(?: d[ae] (?:nfs\s*-?\s*e|nf\s*-?\s*e|nota(?: fiscal)?|recibo))?|emitid[ao] em)\s*[:\-]?\s*(.*)$/;
    const netLabel = /^(?:valor liquido(?: (?:d[aoe] )?(?:nfs\s*-?\s*e|nf\s*-?\s*e|nota(?: fiscal)?|recibo|servicos?|total))?|total liquido|valor liquido a pagar)\s*[:\-]?\s*((?:r\s*\$\s*)?[\d.,]+)?\s*$/;
    const amountPattern = /R\s*\$\s*\d[\d.,]*/gi;
    const recipientLabel = /^(?:tomador(?:\s*\/\s*adquirente| (?:d[eo] )?servicos?)?|destinatario(?:\s*\/\s*remetente)?|adquirente|cliente|pagador|contratante)(?:\s*[:\-]|\s*$|\s+cnpj\b|\s+cpf\b)/;
    const issuerLabel = /^(?:prestador(?:\s*\/\s*fornecedor| (?:d[eo] )?servicos?)?|fornecedor|emitente(?:\s+da\s+nfs\s*-?\s*e)?|beneficiario|recebedor|contratad[oa])(?:\s*[:\-]|\s*$|\s+cnpj\b|\s+cpf\b)/;
    const labelName = /^(?:nome\s*[/|]\s*(?:nome(?:\s+empresarial)?|razao\s+social|fornecedor|prestador(?: de servicos)?|emitente|tomador|adquirente|destinatario|cliente)|nome(?:\s+empresarial|\s+completo)?|razao\s+social)(?=\s|[:\-]|$)\s*[:\-]?\s*(.*)$/;
    const nameLabelOnly=invoicePartyHeadingOnly;
    const nameAfterLabel=(line,match,next)=>{const inline=match[1]?String(line).slice(String(line).length-match[1].length).trim():'';return (!inline||nameLabelOnly(inline))?validName(next):validName(inline);};
    function roleBlock(lines, start, end, role) {
      const block=lines.slice(start,end), cnpjs=new Set(), partyNames=new Set();
      for(let j=0;j<block.length;j++){
        const line=block[j], n=fold(line);
        for(const m of line.matchAll(cnpjRe))cnpjs.add(digits(m[0]));
        const name=labelName.exec(n);
        if(name){
          // Preserve the original case and accents of the supplied document.
          const candidate=name[1]?line.slice(line.length-name[1].length).trim():block[j+1];
          const next=block.slice(j+1,j+4).find(v=>!nameLabelOnly(v));const value=nameAfterLabel(line,name,next);if(value&&!nameLabelOnly(value))partyNames.add(value);
        } else if(j===0){
          const suffix=line.match(/^[^:]+:\s*(.+)$/);if(suffix){const value=validName(suffix[1]);if(value)partyNames.add(value);}
        }
      }
      if(cnpjs.size===1)add(role+'Cnpj',[...cnpjs][0]);else if(cnpjs.size>1)warnings.add('Mais de um CNPJ no bloco de '+(role==='issuer'?'emitente':'tomador')+'.');
      if(partyNames.size===1)add(role,[...partyNames][0]);else if(partyNames.size>1)warnings.add('Mais de um nome no bloco de '+(role==='issuer'?'emitente':'tomador')+'.');
    }
    // Associacao geometrica: rotulos e valores na mesma linha ou imediatamente abaixo,
    // respeitando a coluna e os limites da secao, sem depender da ordem interna do PDF.
    function positionFields(page,namesOnly=false){
      const runs=(Array.isArray(page.layout)?page.layout:[]).filter(r=>Array.isArray(r)&&r.length>=4&&r.slice(0,3).every(Number.isFinite)&&typeof r[3]==='string'&&r[2]>=r[0]).map(r=>({x:r[0],y:r[1],right:r[2],text:r[3].trim(),n:fold(r[3])})).filter(r=>r.text).sort((a,b)=>b.y-a.y||a.x-b.x);
      if(!runs.length)return;
      const dateValue=t=>{const m=/^(\d{2}[\/-]\d{2}[\/-]\d{4})(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/.exec(t.trim());return m?date(m[1]):null;};
      const cn=t=>{const m=[...t.matchAll(cnpjRe)];return m.length===1?digits(m[0][0]):null;};
      function adjacent(r,scope,parse,below=true,partyName=false){
        const same=scope.filter(v=>v!==r&&Math.abs(v.y-r.y)<=2.5&&v.x>=r.right-1&&v.x-r.right<=35).sort((a,b)=>a.x-b.x);
        if(same.length){const v=parse(same[0].text);if(v!=null)return v;}
        if(!below)return null;
        // O valor centralizado pode ultrapassar o limite direito do rotulo.
        const near=scope.filter(v=>r.y-v.y>2.5&&r.y-v.y<=24&&v.x>=r.x-12&&v.x<=r.right+10&&v.right>=r.x-4).sort((a,b)=>b.y-a.y||a.x-b.x);
        if(!near.length)return null;
        const first=near[0],row=near.filter(v=>Math.abs(v.y-first.y)<=2.5);
        if(!partyName&&row.length!==1)return null;
        const parsed=row.map(v=>parse(v.text)).filter(v=>v!=null);
        return parsed.length===1?parsed[0]:null;
      }
      const put=(k,v)=>{if(v!=null&&v!==''){add(k,v);evidence.add('posição:'+k);}};
      // Restrict header identifiers to the area before party blocks. On supplemental pages
      // a number is usable only when it sits directly beside/below the explicit label.
      for(const r of runs){
        const label=competenceLabel.exec(r.n);
        if(label)captureCompetence(label[1]||adjacent(r,runs,t=>/^\d{2}[/-]\d{2}[/-]\d{4}$/.test(t)?t:null));
      }
      if(!namesOnly)for(const r of runs){
        const a=numLabel.exec(r.n);if(a)put('number',a[1]?number(a[1]):adjacent(r,runs,number));
        const b=issueLabel.exec(r.n);if(b)put('date',b[1]?dateValue(b[1]):adjacent(r,runs,dateValue));
        const c=netLabel.exec(r.n);if(c)put('net',c[1]?money(c[1]):adjacent(r,runs,money));
      }
      const heading=r=>recipientLabel.test(r.n)?'recipient':issuerLabel.test(r.n)?'issuer':null;
      const boundary=r=>heading(r)||/^(?:intermediario|discriminacao|servico prestado|descricao (?:do|dos) servicos?|tributacao|valor total|dados (?:do|dos) servicos?|pagamento)(?:\s|$)/.test(r.n);
      for(let i=0;i<runs.length;i++){
        const r=runs[i],role=heading(r);if(!role)continue;
        const stop=runs.slice(i+1).find(v=>r.y-v.y>2.5&&boundary(v));
        const scope=runs.filter(v=>v.y<r.y-2.5&&v.y>=(stop?stop.y+2.5:r.y-180));
        // Do not collect unrelated CNPJs from addresses, descriptions or payment instructions.
        for(const v of scope){
          if(!namesOnly&&/^(?:cpf\s*[/|]\s*cnpj|cnpj\s*[/|]\s*cpf(?:\s*[/|]\s*nif)?|cnpj|cpf)\s*(?::|$|\d)/.test(v.n)){
            const id=cn(v.text);put(role+'Cnpj',id||adjacent(v,scope,cn));
          }
          const n=labelName.exec(v.n);
          if(n){const parseName=t=>nameLabelOnly(t)?null:validName(t);const val=n[1]&&!nameLabelOnly(n[1])?parseName(v.text.slice(v.text.length-n[1].length)):adjacent(v,scope,parseName,true,true);put(role,val);}
        }
      }
    }
    for(const page of source.pages){
      const receipt=source.pages.length===1?invoiceAbrigoReceipt(page):null;
      if(receipt){
        for(const [key,value] of Object.entries(receipt))add(key==='issueDate'?'date':key==='netCents'?'net':key,value);
        evidence.add('Abrigo: identidade, recibo, data por extenso e valor corroborado');
        reviewFields.netCents='Valor do recibo; confira';
        continue;
      }
      const lines=page.text.split(/\r\n|\r|\n/).map(s=>s.trim().replace(/[^\S\r\n]+/g,' ')).filter(Boolean);
      if(page.text.length>=7990)warnings.add('Texto da página pode estar incompleto.');
      const norm=lines.map(fold), flat=norm.join(' ');
      for(let i=0;i<lines.length;i++){
        const n=norm[i],next=norm[i+1]||'';
        const competence=competenceLabel.exec(n);
        if(competence)captureCompetence(competence[1]||next);
        const a=numLabel.exec(n)||numReverse.exec(n);
        if(a)add('number',number(a[1]||next));
        const b=issueLabel.exec(n);if(b){const value=b[1]||next;const m=/^(\d{2}[\/-]\d{2}[\/-]\d{4})(?:\s+(?:\d{2}:\d{2}(?::\d{2})?))?$/.exec(value);if(m)add('date',date(m[1]));}
        const c=netLabel.exec(n);if(c)add('net',money(c[1]||next));
        // A coluna IBS/CBS adicional nunca substitui o valor líquido da NFS-e.
        if(/^(?:numero da nfs\s*-?\s*e)\s+competencia da nfs\s*-?\s*e\s+data e hora da emissao da nfs\s*-?\s*e$/.test(n)){
          const m=/^(\d{1,20})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/.exec(next);if(m){add('number',number(m[1]));captureCompetence(m[2]);add('date',date(m[3]));}
        }
        if(/^total das retencoes \(issqn \/ federais\) valor liquido da nfs\s*-?\s*e total do ibs\/cbs valor liquido da nfs\s*-?\s*e \+ ibs\/cbs$/.test(n)){
          const m=/^(?:-|r\s*\$\s*[\d.,]+)\s+(r\s*\$\s*[\d.,]+)\s+r\s*\$\s*[\d.,]+\s+r\s*\$\s*[\d.,]+$/.exec(next);if(m)add('net',money(m[1]));
        }
      }
      // Sao Paulo: PDFium pode entregar todos os rotulos antes dos valores (inclusive
      // o RPS). Validar o grupo de cabecalho, sem adivinhar pelo nome do arquivo.
      if(model==='NFS-e — Prefeitura de São Paulo'){
        const head=norm.findIndex(n=>/^numero da nota$/.test(n));
        if(head>=0&&/^data e hora de emissao$/.test(norm[head+1]||'')&&/^codigo de verificacao$/.test(norm[head+2]||'')){
          const end=norm.findIndex((n,i)=>i>head&&/^prestador de servicos$/.test(n));
          const h=norm.slice(head+3,end>head?end:head+13);
          const pairs=[];for(let j=0;j<h.length-1;j++)if(/^\d{1,12}$/.test(h[j])&&/^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2}$/.test(h[j+1]))pairs.push([number(h[j]),date(h[j+1].slice(0,10))]);
          if(pairs.length===1){add('number',pairs[0][0]);add('date',pairs[0][1]);evidence.add('SP:cabeçalho agrupado');}
        }
        // Emissao e tomador na primeira pagina; o anexo IBS/CBS confirma o total cobrado.
        const annex=norm.some(n=>/^imposto e contribuicao sobre bens e servicos/.test(n));
        for(let j=0;j<norm.length;j++){
          const n=norm[j];let m;
          if((m=/^valor total do servico\s*=\s*(r\s*\$\s*[\d.,]+)$/.exec(n)))spGross.add(money(m[1]));
          if(annex&&(m=/^valor total cobrado\s*=\s*(r\s*\$\s*[\d.,]+)$/.exec(n)))spCharged.add(money(m[1]));
          if(/^contribuicao previdenciaria - retida \(r\$\) irrf \(r\$\) cofins \(r\$\) pis\/pasep \(r\$\) ipi \(r\$\)$/.test(n)&&/^0[,.]00(?:\s+0[,.]00){4}$/.test(norm[j+1]||'')&&/^contribuicoes sociais - retidas \(r\$\) descricao contribuicoes sociais - retidas$/.test(norm[j+2]||'')&&/^0[,.]00\s+0\s*-\s*pis\/cofins\/csll nao retidos/.test(norm[j+3]||''))spZeroRetentions=true;
          if(/iss(?:qn)?\s+(?:retido|retencao)|retencao\s+(?:do\s+)?iss/.test(n))spRetentionRisk=true;
        }
      }
      // Use geometria em modelos incompletos/desconhecidos. Os mapeamentos ja validados
      // do DANFSe, Goiania e documento comercial continuam independentes.
      if(/Padrão Nacional \(DANFSe v2\.0\)/.test(model))positionFields(page,true);else if(!/Prefeitura de Goiânia|Nota de serviço \/ cobrança/.test(model))positionFields(page);
      // Seções de pessoas: delimitadas por outro papel ou pelo início dos serviços/tributos.
      for(let i=0;i<norm.length;i++){
        const role=recipientLabel.test(norm[i])?'recipient':issuerLabel.test(norm[i])?'issuer':null;
        if(!role)continue;
        let end=i+1;while(end<norm.length&&end<i+18&&!recipientLabel.test(norm[end])&&!issuerLabel.test(norm[end])&&!/^(?:servico prestado|discriminacao|descricao (?:do|dos) servicos?|tributacao|dados (?:do|dos) servicos?|destinatario da operacao|intermediario(?: da operacao| de servicos?)|valor total)/.test(norm[end]))end++;
        roleBlock(lines,i,end,role);
      }
      if(model==='NFS-e — Prefeitura de São Paulo'&&!page.layout?.length){
        for(const [role,heading] of [['issuer','prestador de servicos'],['recipient','tomador de servicos']]){
          const start=norm.indexOf(heading);if(start<0)continue;
          const end=norm.findIndex((n,i)=>i>start&&/^(?:tomador de servicos|intermediario de servicos|discriminacao de servicos)$/.test(n));
          const block=lines.slice(start+1,end>start?end:start+14), ids=new Set();
          for(const line of block)for(const m of line.matchAll(cnpjRe))ids.add(digits(m[0]));
          const legal=block.map(validName).filter(v=>v&&/\b(?:ltda\.?|eireli|s\.?\s*a\.?)$/i.test(v));
          if(ids.size===1&&legal.length===1){add(role+'Cnpj',[...ids][0]);add(role,legal[0]);evidence.add('SP:bloco agrupado '+role);}
        }
      }
      // Goiânia: neste leiaute os rótulos são imagem e o PDFium lê somente os valores.
      // Usa a assinatura do cabeçalho + estrutura fiscal de 3 linhas/5 colunas, não o maior valor.
      if(/^prefeitura municipal de goiania\b/.test(flat)&&/nota fiscal de servicos eletronica\s*-\s*nfse/.test(flat)){
        const pos=norm.findIndex(s=>/^valor total do servico\s+r\$/.test(s));
        if(pos>=0){
          const body=lines.slice(0,pos);
          const cRows=body.map((s,i)=>({i,ids:[...s.matchAll(cnpjRe)].map(m=>digits(m[0]))})).filter(r=>r.ids.length);
          if(cRows.length===2&&cRows.every(r=>r.ids.length===1)&&cRows[0].i<cRows[1].i){
            const first=cRows[0],second=cRows[1];
            const issuer=validName(body[first.i+1]);
            const recipient=validName(body[second.i+1]?.replace(/\s+Inscri[cç][aã]o Estadual\s*:\s*$/i,''));
            if(issuer&&recipient){add('issuerCnpj',first.ids[0]);add('issuer',issuer);add('recipientCnpj',second.ids[0]);add('recipient',recipient);}
          }
          const f=lines.slice(pos+1,pos+9);
          const first=f.findIndex(s=>{const m=s.match(amountPattern)||[];return m.length===4&&/\d[\d.,]*\s*%/.test(s);});
          if(first>=0&&first+2<f.length){
            const row2=f[first+1],row3=f[first+2],amounts2=row2.match(amountPattern)||[],amounts3=row3.match(amountPattern)||[];
            const onlyMoney=s=>!s.replace(amountPattern,'').trim();
            if(amounts2.length===5&&amounts3.length===5&&onlyMoney(row2)&&onlyMoney(row3)&&[...amounts2,...amounts3].every(x=>money(x)!==null))add('net',money(amounts3[4]));
          }
        }
      }
      // Documento comercial de serviço: título, cliente, serviços e pagamento são exigidos.
      // Não confundir o total cobrado com líquido fiscal, nem a data de vencimento com emissão.
      const heading=norm.findIndex(n=>/^(?:nota de servico|recibo(?: de servicos?)?)\s*(?:n[º°o.]\s*)?[:#]?\s*\d{1,12}(?:[-/]\d{2,4})?$/.test(n));
      const client=norm.findIndex((n,i)=>i>heading&&/^(?:cliente|tomador|contratante)\s*:/.test(n));
      const services=norm.findIndex((n,i)=>i>client&&/^(?:servicos|descricao dos servicos)$/.test(n));
      const pay=norm.findIndex((n,i)=>i>services&&/^(?:pagamento|meios de pagamento|condicoes de pagamento)$/.test(n));
      if(heading>=0&&client>heading&&services>client&&pay>services){
        const id=norm[heading].match(/(\d{1,12}(?:[-/]\d{2,4})?)$/);if(id)add('number',/[-/]/.test(id[1])?id[1]:number(id[1]));
        const header=lines.slice(0,heading), headerIds=new Set(), legal=new Set();
        for(let j=0;j<header.length;j++){
          const line=header[j];const match=[...line.matchAll(cnpjRe)];
          if(!/^cnpj\s*:/i.test(line)||match.length!==1)continue;
          const c=digits(match[0][0]);if(companies[c])continue;
          headerIds.add(c);
          const clean=x=>String(x||'').split(/[\uE000-\uF8FF]/)[0].trim();
          // OCR e leiautes de duas colunas podem intercalar linhas de contato.
          const preceding=header.slice(Math.max(0,j-6),j).map(clean).filter(x=>x&&/^[\p{L}][\p{L}\s.,&-]+$/u.test(x));
          const last=preceding[preceding.length-1]||'';
          if(!/\b(?:ltda\.?|eireli|s\.?\s*a\.?|mei|me|epp)\s*$/i.test(last))continue;
          const prev=preceding[preceding.length-2]||'';
          let candidate=last;
          if(prev&&/\b(?:e|de|da|do|das|dos)\s*$/i.test(prev))candidate=prev+' '+last;
          else if(/^(?:empresarial|empresariais|gestao|gestão|servicos|serviços)\b/i.test(last)&&prev&&/^[\p{Lu}\s.,&-]+$/u.test(prev))candidate=prev+' '+last;
          const v=validName(candidate);if(v)legal.add(v);
        }
        if(headerIds.size===1){add('issuerCnpj',[...headerIds][0]);if(legal.size===1)add('issuer',[...legal][0]);}
        const headerDates=new Set();for(const line of header)for(const m of line.matchAll(/(?<!\d)\d{2}\/\d{2}\/\d{4}(?!\d)/g)){const v=date(m[0]);if(v)headerDates.add(v);}
        if(headerDates.size===1)dateCandidates.add([...headerDates][0]);
        for(let j=services+1;j<pay;j++){
          const m=/^total\s*:?\s*((?:r\s*\$\s*)?\d[\d.,]*)?\s*$/.exec(norm[j]);
          if(m){const v=money(m[1]||norm[j+1]||'');if(v!==null)payableCandidates.add(v);}
        }
      }
      // Known recipient names corroborate the CNPJ ONLY inside a recipient block, or the mapped Goiânia template above.
    }
    if(model==='NFS-e — Prefeitura de São Paulo'&&spGross.size===1&&spCharged.size===1){
      const gross=[...spGross][0],charged=[...spCharged][0];
      if(charged!=null){payableCandidates.add(charged);if(gross===charged&&spZeroRetentions&&!spRetentionRisk){add('net',charged);evidence.add('SP:total cobrado corroborado');reviewFields.netCents='Total cobrado usado como líquido; confira';warnings.add('Valor líquido interpretado pelo total cobrado do anexo, igual ao serviço e sem retenções federais indicadas. Confira.');}}
    }
    const choose=k=>{const values=['issuer','recipient'].includes(k)?[...new Map([...buckets[k]].map(v=>[names(v),v])).values()]:[...buckets[k]];if(values.length>1)warnings.add('Valores conflitantes em '+({number:'número',date:'data de emissão',net:'valor líquido',issuer:'emitente',issuerCnpj:'CNPJ do emitente',recipient:'tomador',recipientCnpj:'CNPJ do tomador'}[k])+'.');return values.length===1?values[0]:null;};
    const out={number:choose('number'),issueDate:choose('date'),netCents:choose('net'),issuer:choose('issuer'),issuerCnpj:choose('issuerCnpj'),recipient:choose('recipient'),recipientCnpj:choose('recipientCnpj'),environment:null};
    // Never classify ADM/COR from a name in a filename, description or unrelated party.
    const company=companies[out.recipientCnpj];
    if(company){
      if(out.recipient&&companyName(out.recipient)!==companyName(company.name))warnings.add('Nome do tomador diverge do CNPJ cadastrado.');
      else if(new Set([...buckets.recipient].map(names)).size<=1){out.environment=company.environment;if(!out.recipient){out.recipient=company.name;reviewFields.recipient='Nome obtido pelo CNPJ cadastrado; confira';}}
    } else if(out.recipient){
      const byName=Object.values(companies).find(c=>companyName(c.name)===companyName(out.recipient));
      if(byName)warnings.add('Nome da Positiva encontrado, mas CNPJ do tomador não confirmado.');
    }
    if(!out.environment)warnings.add('Empresa destinatária não confirmada pelo CNPJ do tomador.');
    const missing=[['number','número'],['issueDate','emissão'],['netCents','valor líquido'],['issuer','emitente'],['recipient','tomador'],['recipientCnpj','CNPJ do tomador']].filter(([k])=>out[k]==null).map(x=>x[1]);
    if(missing.length)warnings.add('Conferência manual: '+missing.join(', ')+'.');
    if(source.pages.some(p=>p.method==='ocr'))warnings.add('Leitura OCR: confira os campos com o original.');
    const payableCandidateCents=out.netCents==null&&payableCandidates.size===1?[...payableCandidates][0]:null;
    const issueDateCandidate=out.issueDate==null&&dateCandidates.size===1?[...dateCandidates][0]:null;
    if(payableCandidateCents!==null)warnings.add('Total cobrado identificado, mas o valor líquido não está explícito. Confira.');
    if(issueDateCandidate!==null)warnings.add('Data no cabeçalho identificada, sem rótulo de emissão. Confira.');
    return {...out,printedIssueDate:out.issueDate,competenceDate:[...competenceDates][0]||null,competenceConflict:invalidCompetence||competenceDates.size>1,payableCandidateCents,issueDateCandidate,reviewFields,evidence:[...evidence],warnings:[...warnings]};
  }

  // Sugestões não são confirmação. Mantidas separadas dos campos confirmados para
  // impedir que uma futura etapa de lançamento trate um palpite como dado fiscal.
  const invoiceFieldLabels={number:'número',issueDate:'data de emissão',netCents:'valor líquido',issuer:'emitente',issuerCnpj:'CNPJ do emitente',recipient:'tomador',recipientCnpj:'CNPJ do tomador',environment:'empresa destinatária'};
  function invoiceSuggestions(source,fields){
    const suggestions={}, reviewFields={...fields.reviewFields};
    const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
    const nameKey=s=>norm(s).replace(/[^a-z0-9]/g,'');
    const companies=[{id:'25006061000197',name:'Positiva Administradora de Benefícios Ltda',environment:'ADM'},{id:'28929873000100',name:'Positiva Corretora de Seguros Ltda',environment:'COR'}];
    const conflict=k=>fields.warnings.some(w=>norm(w).includes('conflitantes em '+norm(invoiceFieldLabels[k])+'.')||norm(w).includes('diverge')&&['recipient','recipientCnpj','environment'].includes(k));
    const propose=(k,value,reason)=>{if(fields[k]==null&&value!=null&&value!==''&&!conflict(k))suggestions[k]={value,reason};};
    const parseDate=v=>{const m=/^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(v);if(!m)return null;const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return +m[3]>=1900&&d.getUTCFullYear()===+m[3]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[1]?`${m[1]}/${m[2]}/${m[3]}`:null;};
    const parseMoney=v=>{const t=v.replace(/^r\s*\$\s*/i,'').trim();if(!/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$|^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(t))return null;const i=Math.max(t.lastIndexOf('.'),t.lastIndexOf(',')),n=Number(t.slice(0,i).replace(/[.,]/g,'')+t.slice(i+1));return Number.isSafeInteger(n)?n:null;};
    const moneyToken='(?:r\\s*\\$\\s*)?(?:\\d{1,3}(?:[.,]\\d{3})+|\\d+)[.,]\\d{2}';
    const totalLabel='(?:valor (?:total (?:cobrado|a pagar)|a pagar|cobrado)|total (?:a pagar|cobrado)|valor total (?:d[aoe] (?:nota(?: fiscal)?|nfs[- ]?e|nf[- ]?e|servicos?|recibo|operacao))|valor (?:d[aoe] (?:nota|recibo|servico))|valor total|total geral|total)';
    const totalRe=new RegExp('^('+totalLabel+')\\s*(?:\\(r\\$\\))?\\s*[:= -]*('+moneyToken+')?\\s*$','i');
    const totals=[new Set(),new Set(),new Set()];
    const ids=new Set();const parties={issuer:new Set(),issuerCnpj:new Set(),recipient:new Set(),recipientCnpj:new Set()};let firstDate=null;
    const dateRe=/(?<!\d)\d{2}[/-]\d{2}[/-]\d{4}(?!\d)/g;
    for(const page of source.pages){
      const raw=page.text.split(/\r\n|\r|\n/).map(t=>t.trim()).filter(Boolean);
      // Ordem visual de cima para baixo, esquerda para direita; texto original como reserva.
      const visual=(Array.isArray(page.layout)?page.layout:[]).filter(r=>Array.isArray(r)&&r.length>=4&&r.slice(0,3).every(Number.isFinite)&&typeof r[3]==='string').sort((a,b)=>Math.abs(a[1]-b[1])<=2.5?a[0]-b[0]:b[1]-a[1]).map(r=>r[3].trim()).filter(Boolean);
      for(const lines of [visual,raw]){
        for(let i=0;i<lines.length;i++){
          const n=norm(lines[i]),next=norm(lines[i+1]);
          // Não usar data explicitamente rotulada como vencimento, pagamento ou competência.
          if(!firstDate&&!/\b(?:vencimento|vcto|competencia|pagamento|periodo|validade|referencia)\b/.test(n)&&! /^(?:data (?:de )?)?(?:vencimento|vcto|competencia|pagamento|periodo|validade|referencia)\s*[:.-]?$/.test(norm(lines[i-1]))){
            for(const m of n.matchAll(dateRe)){const d=parseDate(m[0]);if(d){firstDate=d;break;}}
          }
          const t=totalRe.exec(n);if(t){const v=parseMoney(t[2]||next);if(v!=null){const rank=/cobrado|a pagar/.test(t[1])?0:/^total$|^total geral$|^valor total$/.test(t[1])?1:2;totals[rank].add(v);}}
          const id=/^(?:nota(?: fiscal)?(?: de servico)?|nfs[- ]?e|nf[- ]?e|recibo(?: de servicos?)?|documento de cobranca)\s*(?:n[º°o.]|numero|nro\.?)?\s*[:#-]?\s*(\d{1,12}(?:[-/]\d{2,4})?)$/.exec(n);
          if(id)ids.add(id[1].includes('-')||id[1].includes('/')?id[1]:id[1].replace(/^0+(?=\d)/,''));
          // Apenas campos dentro de blocos explicitamente rotulados, não dados de PIX/rodapé.
          const role=/^(?:prestador(?: de servicos?)?|emitente|fornecedor|contratado|beneficiario|recebedor)\b/.test(n)?'issuer':/^(?:tomador(?: de servicos?)?|cliente|destinatario|adquirente|contratante|pagador)\b/.test(n)?'recipient':null;
          if(!role||/nao identificado/.test(n))continue;
          const boundary=/^(?:prestador|emitente|fornecedor|contratado|beneficiario|recebedor|tomador|cliente|destinatario|adquirente|contratante|pagador|intermediario|discriminacao|servicos?|tributacao|valor|pagamento|dados bancarios)\b/;
          for(let j=i;j<Math.min(i+10,lines.length);j++){
            if(j>i&&boundary.test(norm(lines[j])))break;
            const line=lines[j];for(const m of line.matchAll(/(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g))parties[role+'Cnpj'].add(m[0].replace(/\D/g,''));
            const v=line.match(/^(?:nome\s*\/\s*raz[aã]o social|raz[aã]o social|nome(?: empresarial)?|prestador|emitente|fornecedor|tomador|cliente|destinat[aá]rio|adquirente)\s*:\s*(.+)$/i)?.[1]||line;
            if(/^[\p{L}][\p{L}\s.,&'-]{2,150}$/u.test(v)&&/\b(?:ltda\.?|eireli|s\.?\s*a\.?|mei|epp)\s*$/i.test(v))parties[role].add(v.trim());
          }
        }
      }
    }
    if(fields.payableCandidateCents!=null)propose('netCents',fields.payableCandidateCents,'Total cobrado utilizado como líquido; confira');
    else {const best=totals.find(x=>x.size);if(best?.size===1)propose('netCents',[...best][0],'Valor total utilizado como líquido; confira');}
    if(fields.issueDateCandidate)propose('issueDate',fields.issueDateCandidate,'Data do cabeçalho sem rótulo de emissão; confira');
    else propose('issueDate',firstDate,'Primeira data elegível do PDF, sem rótulo de emissão; confira');
    if(ids.size===1)propose('number',[...ids][0],'Número interpretado pelo título do documento; confira');
    for(const [k,set] of Object.entries(parties)){const unique=k.endsWith('Cnpj')?[...set]:[...new Map([...set].map(v=>[nameKey(v),v])).values()];if(unique.length===1)propose(k,unique[0],'Dado interpretado no bloco da parte; confira');}
    const recipient=fields.recipient??suggestions.recipient?.value,cnpj=fields.recipientCnpj??suggestions.recipientCnpj?.value;
    const byName=companies.find(c=>recipient&&nameKey(recipient.replace(/\s+(?:ltda\.?|limitada)\s*$/i,''))===nameKey(c.name.replace(/\s+(?:ltda\.?|limitada)\s*$/i,''))),byId=companies.find(c=>c.id===cnpj);
    if(byName&&!cnpj)propose('recipientCnpj',byName.id,'CNPJ sugerido pelo nome cadastrado; confira');
    if(byId&&!recipient)propose('recipient',byId.name,'Nome sugerido pelo CNPJ cadastrado; confira');
    if((byId||byName)&&(!recipient||byName)&&(!cnpj||byId)&&(!byId||!byName||byId===byName))propose('environment',(byId||byName).environment,'Empresa sugerida pelos dados do tomador; confira');
    if(source.pages.some(p=>p.method==='ocr'))for(const k of Object.keys(invoiceFieldLabels))if(fields[k]!=null&&!reviewFields[k])reviewFields[k]='Leitura visual OCR; confira';
    return applyInvoiceCompetence({...fields,suggestions,reviewFields},[fields.competenceDate],fields.competenceConflict);
  }

  // Modelos iniciais: reconhecimento por cabeçalho, nunca pelo nome do arquivo.
  function classifyInvoicePdf(source) {
    if(!source || source.ok!==true || !Array.isArray(source.pages)||!source.pages.length||source.pages.length>30)throw new Error('Análise PDF inválida.');
    let hasText=false,hasOcr=false,readable=false;const detected=new Set();
    for(const [i,page] of source.pages.entries()){
      if(!page||page.index!==i||!['text','ocr'].includes(page.method)||typeof page.text!=='string')throw new Error('Página PDF inválida.');
      hasText ||= page.method==='text';hasOcr ||= page.method==='ocr';
      const text=normalizeText(page.text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ');
      if(/[a-z]{3}/.test(text))readable=true;
      // Exige simultaneamente uma assinatura de emissor municipal e o tipo de documento.
      const header=text.slice(0,1800);
      const service=/\bnfs\s*[- ]?e\b|nota fiscal (?:eletronica de servicos|de servicos eletronica|de servicos)/.test(header);
      const city=/prefeitura (?:do municipio de |municipal de |da cidade de |de )?sao paulo\b|municipio de sao paulo\s+(?:secretaria|nota fiscal)|\bsao paulo\s+secretaria municipal da fazenda\b/.test(header);
      const national=/\bnfs\s*[- ]?e\b.*\bpadrao nacional\b|\bpadrao nacional\b.*\bnfs\s*[- ]?e\b/.test(header);
      // DANFSe nacional v2.0: assinatura do leiaute, independente do município ou fornecedor.
      // PDFium pode devolver o rodapé antes do cabeçalho; por isso não se exige a primeira linha.
      const danfseV2=/\bdanf\s*se\s*v\s*2\s*[.,]\s*0\b/.test(header) &&
        /\bdocumento auxiliar da nfs\s*[- ]?e\b/.test(header) &&
        /\bchave de acesso da nfs\s*[- ]?e\b/.test(header) &&
        /\bnumero da nfs\s*[- ]?e\b/.test(text) &&
        /\bnumero da dps\b/.test(text) && /\bserie da dps\b/.test(text) &&
        (/\bportal nacional da nfs\s*[- ]?e\b/.test(text) ||
          (/\bprestador\s*\/\s*fornecedor\b/.test(text) && /\btomador\s*\/\s*adquirente\b/.test(text)));
      if(source.pages.length===1&&invoiceAbrigoReceipt(page))detected.add('Recibo — Abrigo do Marinheiro');
      else if(danfseV2)detected.add('NFS-e — Padrão Nacional (DANFSe v2.0)');
      else if(service&&/prefeitura municipal de goiania\b/.test(header))detected.add('NFS-e — Prefeitura de Goiânia');
      else if(service&&city&&!national)detected.add('NFS-e — Prefeitura de São Paulo');
      else if(service&&national)detected.add('NFS-e — Padrão nacional (não mapeado)');
      else if(service)detected.add('NFS-e — Município não identificado');
      else if(/\bdanfe\b|documento auxiliar da nota fiscal eletronica/.test(header))detected.add('NF-e — DANFE (não mapeado)');
      else if(/\bnota de servico\s+\d|\brecibo(?: de servicos?)?\s+\d/.test(text)&&/\bcliente\s*:/.test(text)&&/\bservicos\b/.test(text)&&/\bpagamento\b/.test(text))detected.add('Nota de serviço / cobrança (natureza fiscal não confirmada)');
    }
    const mapped=[...detected].filter(x=>x!=='NFS-e — Município não identificado');
    const model=!readable?'Não identificado — leitura insuficiente':mapped.length>1?'Modelos diferentes — conferir PDF':mapped[0]||[...detected][0]||'Modelo não identificado';
    return {model,media:hasText&&hasOcr?'Misto — texto e imagem/OCR':hasOcr?'Imagem / OCR':'Texto',pageCount:source.pages.length,fields:invoiceSuggestions(source,extractInvoiceFields(source,model))};
  }

  // Comissão: maior valor monetário do documento, independente do rótulo.
  // OCR é complemento: uma lista da leitura inicial nunca é substituída pelo OCR.
  function invoiceGrossAmount(sources) {
    const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\S\r\n]+/g,' ').trim();
    const token=/(?<![\p{L}\d.,/-])(?:r\s*\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\p{L}\d.,/:-]|\s*%)/giu;
    const bank=/\b(?:agencia|ag\.?\s*[:\-]|conta(?:\s+(?:corrente|bancaria|poupanca))?|c\s*\/\s*c|chave\s+pix|pix|iban|swift|dados\s+bancarios|codigo\s+do\s+banco)\b/gi;
    const identity=/\b(?:cnpj|cpf|cep|telefone|fone|inscricao\s+(?:municipal|estadual)|codigo\s+(?:ibge|de\s+tributacao|do\s+servico|nbs|de\s+verificacao)|n[úu]mero\s+(?:da\s+nota|da\s+nfs[ -]?e|da\s+dps)|serie\s+da\s+dps|aliquota|percentual)\b/gi;
    const historical=/\b(?:saldo\s+(?:anterior|acumulado|historico)|(?:valor|total|comissao|fatura|nota|pagamento)\s+(?:do\s+|da\s+|de\s+)?(?:mes\s+anterior|periodo\s+anterior|competencia\s+anterior|anterior(?:es)?|historico|acumulad[oa])|historico\s+de\s+(?:pagamentos|comissoes|faturas)|(?:valor|total)\s+(?:ja\s+pago|de\s+outra\s+nota))\b/gi;
    const fiscal=/\b(?:valor\s+(?:bruto|liquido|total|d[oa]s?\s+(?:servicos?|nota|comissao|operacao)|a\s+pagar)|total\s+(?:bruto|liquido|geral|d[oa]s?\s+(?:servicos?|nota|comissao))|comissao\s+bruta|base\s+de\s+calculo|retenc(?:ao|oes)|desconto|issqn|irrf|inss|cofins|csll|pis|ibs|cbs)\b/gi;
    const grossLabel=/^(?:valor\s+bruto|total\s+bruto|comissao\s+bruta)\b/;
    const monetaryLabel=/^(?:valor\s+(?:bruto|liquido|total|d[oa]s?\s+(?:servicos?|nota|comissao|operacao)|a\s+pagar)|total\s+(?:bruto|liquido|geral|d[oa]s?\s+(?:servicos?|nota|comissao))|comissao\s+bruta|base\s+de\s+calculo)\b/;
    const percentageToken=/(?<![\d.,])((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})\s*[%％]/gu;
    const labels=line=>[...[[bank,'bank'],[identity,'identity'],[historical,'history'],[fiscal,'fiscal']].flatMap(([re,kind])=>[...line.matchAll(re)].map(m=>({kind,text:m[0],index:m.index,end:m.index+m[0].length})))].sort((a,b)=>a.index-b.index||b.end-a.end);
    const parse=t=>{const i=Math.max(t.lastIndexOf('.'),t.lastIndexOf(','));const n=Number(t.slice(0,i).replace(/[.,]/g,'')+t.slice(i+1));return Number.isSafeInteger(n)&&n>0?n:null;};
    for(const source of sources||[]){
      const values=new Map(),excluded=new Set(),histories=new Set(),explicitGross=new Set();
      let partial=false;
      for(const page of source?.pages||[]){
        const text=String(page.text||'');if(text.length>=8000)partial=true;
        const native=page.method==='text';
        const runs=(page.layout||[]).filter(r=>Array.isArray(r)&&r.length>=4&&r.slice(0,3).every(Number.isFinite)&&typeof r[3]==='string').sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
        const rows=[];for(const r of runs){const last=rows[rows.length-1];if(last&&Math.abs(last.y-r[1])<=2.5)last.runs.push(r);else rows.push({y:r[1],runs:[r]});}
        const layoutLines=rows.map(row=>norm(row.runs.sort((a,b)=>a[0]-b[0]).map(r=>r[3]).join(' ')));
        // OCR pode separar o sinal % do numero ou perder o simbolo em uma das leituras.
        const percentageValues=new Set();
        for(const t of [text,layoutLines.join('\n')])for(const m of t.matchAll(percentageToken)){const n=parse(m[1]);if(n!=null)percentageValues.add(n);}
        function scan(lines,layout=false){
          let previous=null;
          for(const line of lines){
            const tags=labels(line),matches=[...line.matchAll(token)];
            for(const m of matches){
              const n=parse(m[1]);if(n==null)continue;
              const currency=/^r\s*\$/i.test(m[0]);
              const before=line.slice(0,m.index),after=line.slice(m.index+m[0].length);
              const tag=tags.filter(x=>x.end<=m.index).pop()||(!before.trim()&&previous?previous:null);
              // Não interpretar fragmentos de identificadores, versões, datas ou negativos como dinheiro.
              if(/\d:\s*$/.test(before)||(/[-−–]\s*$/.test(before)&&!/[\d\p{L}]\s+[-−–]\s*$/u.test(before))||/\b(?:danf\s*se\s+)?v\s*$/i.test(before)||/^\s*%/.test(after)||/^\s*[-/]\d/.test(after))continue;
              if(tag?.kind==='history'){histories.add(n);excluded.add(n);continue;}
              if(tag?.kind==='bank'||tag?.kind==='identity'&&!currency){excluded.add(n);continue;}
              // Percentuais e aliquotas nao sao dinheiro. Em OCR, um decimal isolado
              // sem R$ e sem rotulo de valor inequívoco fica para conferencia manual.
              if(!currency&&percentageValues.has(n))continue;
              if(!native&&!currency){
                const explicit=tag?.kind==='fiscal'&&monetaryLabel.test(tag.text)&&tags.length<=1&&
                  !/\b(?:aliq(?:uota)?|percentual|reducao|reduc|taxa|cst|codigo)\b/.test(line)&&
                  /^\s*[:=\-]?\s*$/.test(before.slice(tag.end<=m.index&&tags.includes(tag)?tag.end:0))&&
                  !after.trim();
                if(!explicit)continue;
              }
              // Texto original é preferido à repetição isolada do mesmo dado no layout.
              if(layout&&excluded.has(n)&&!values.has(n))continue;
              if(tag?.kind==='fiscal'&&grossLabel.test(tag.text))explicitGross.add(n);
              values.set(n,(values.get(n)||false)||native);
            }
            // Rótulo único em uma linha e valor logo abaixo, sem espalhar o contexto pela nota.
            previous=!matches.length&&tags.length===1&&line.slice(tags[0].end).replace(/[:=\-\s()r$]/gi,'')===''?tags[0]:null;
          }
        }
        const lines=text.split(/\r\n|\r|\n/).map(norm).filter(Boolean);
        scan(lines);
        // Usa o layout apenas como resgate quando o texto não contém valores aproveitáveis nesta página.
        // Evita que um código bancário isolado em uma célula volte à lista de candidatos.
        if(!native||!lines.some(line=>[...line.matchAll(token)].some(m=>values.has(parse(m[1]))))){
          scan(layoutLines,true);
        }
      }
      const ordered=[...values.keys()].sort((a,b)=>b-a);if(!ordered.length)continue;
      const value=ordered[0],native=values.get(value),conflict=[...explicitGross].some(n=>n!==value),history=histories.size>0;
      const requiresReview=!native||history||conflict||partial;
      let reason=requiresReview?'Maior valor monetário identificado na nota — confira.':'';
      if(!native)reason+=' Leitura por OCR.';
      if(history)reason+=' Valores históricos desconsiderados.';
      if(conflict)reason+=' Diverge de valor explicitamente rotulado como bruto.';
      if(partial)reason+=' Limite da leitura textual atingido.';
      return {value,confirmed:!requiresReview,reason,requiresReview,method:'max-money',candidateCount:ordered.length,topCandidates:ordered.slice(0,5)};
    }
    return {value:null,reason:'Nenhum valor monetário identificado — preencha pelo PDF.',confirmed:false,requiresReview:true,method:'max-money',candidateCount:0,topCandidates:[]};
  }

  function invoiceNeedsVisual(analysis) {
    const f=analysis.fields;
    return analysis.media.includes('Texto')||analysis.media.includes('texto') ?
      ['number','issueDate','netCents','issuer','issuerCnpj','recipient','recipientCnpj','environment'].some(k=>f[k]==null) : false;
  }
  function mergeInvoiceVisual(primary, visual) {
    const a=primary.fields,b=visual.fields,fields={...a,suggestions:{},reviewFields:{...a.reviewFields}};
    const warnings=new Set([...a.warnings.filter(w=>!w.startsWith('Conferência manual:'))]);
    const labels={number:'número',issueDate:'data de emissão',netCents:'valor líquido',issuer:'emitente',issuerCnpj:'CNPJ do emitente',recipient:'tomador',recipientCnpj:'CNPJ do tomador',environment:'empresa destinatária'};
    const canonical=(k,v)=>typeof v==='string'&&['issuer','recipient'].includes(k)?v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''):v;
    const conflicts=(k,label,source)=>source.warnings.some(w=>w.toLowerCase().includes('conflitantes em '+label.toLowerCase()+'.'));
    const rejected=new Set();
    for(const [name,id] of [['issuer','issuerCnpj'],['recipient','recipientCnpj']]){
      if((a[id]&&b[id]&&a[id]!==b[id])||(a[name]&&b[name]&&canonical(name,a[name])!==canonical(name,b[name])&&!(a[id]&&a[id]===b[id]))){rejected.add(name);rejected.add(id);if(name==='recipient')rejected.add('environment');}
      if(a[name]&&!a[id]&&b[id]&&!b[name])rejected.add(id);
      if(a[id]&&!a[name]&&b[name]&&!b[id])rejected.add(name);
    }
    for(const [k,label] of Object.entries(labels)){
      if(a[k]!=null){if(b[k]!=null&&canonical(k,a[k])!==canonical(k,b[k]))warnings.add('OCR divergente em '+label+' — texto original preservado.');continue;}
      if(k==='issueDate'&&(a.competenceConflict||b.competenceConflict))continue;
      if(rejected.has(k)||conflicts(k,label,a)||conflicts(k,label,b)){rejected.add(k);continue;}
      if(b[k]!=null){fields[k]=b[k];fields.reviewFields[k]=b.reviewFields?.[k]||'Recuperado por OCR; confira';warnings.add(label+' recuperado por OCR — conferir.');}
    }
    if(!fields.recipientCnpj||!fields.recipient||!({'25006061000197':'ADM','28929873000100':'COR'}[fields.recipientCnpj]===fields.environment))fields.environment=null;
    for(const [k,actual] of [['payableCandidateCents','netCents'],['issueDateCandidate','issueDate']]){
      fields[k]=fields[actual]!=null?null:(a[k]!=null&&b[k]!=null&&a[k]!==b[k]?null:a[k]??b[k]??null);
    }
    // Preserva sugestões coincidentes ou de uma única leitura. Divergências ficam sem valor.
    for(const [k,label] of Object.entries(labels)){
      if(rejected.has(k)||fields[k]!=null||[...warnings].some(w=>w.includes('Divergência texto/OCR em '+label+' —')||w.includes('Valores conflitantes em '+label+'.')))continue;
      if(a[k]!=null||b[k]!=null)continue; // Campo invalidado por inconsistência de identidade.
      const x=a.suggestions?.[k],y=b.suggestions?.[k];
      if(x&&y&&canonical(k,x.value)!==canonical(k,y.value)){warnings.add('Sugestões divergentes em '+label+' — conferir.');continue;}
      if(x||y)fields.suggestions[k]=x||y;
    }
    // Não oferecer identificação de empresa em caso de divergência de nome/CNPJ.
    if([...warnings,...b.warnings].some(w=>/diverge do CNPJ|Divergência texto\/OCR em (?:tomador|CNPJ do tomador|empresa destinatária)|Sugestões divergentes em (?:tomador|CNPJ do tomador)/i.test(w)))delete fields.suggestions.environment;
    const missing=Object.keys(labels).filter(k=>fields[k]==null).map(k=>labels[k]);
    if(missing.length)warnings.add('Conferência manual: '+missing.join(', ')+'.');
    warnings.add('OCR visual complementar: valide os dados no PDF original.');
    if(!fields.environment)warnings.add('Empresa destinatária não confirmada.');
    fields.evidence=[...new Set([...(a.evidence||[]),...(b.evidence||[])])];
    fields.warnings=[...warnings];
    const model=/^Modelo não identificado|^Não identificado/.test(primary.model)&&!/^Modelo não identificado|^Não identificado/.test(visual.model)?visual.model:primary.model;
    fields.printedIssueDate=a.printedIssueDate||b.printedIssueDate||null;
    if(a.issueDate==null&&!a.competenceConflict&&!rejected.has('issueDate')&&!conflicts('issueDate',labels.issueDate,a))applyInvoiceCompetence(fields,[b.competenceDate],b.competenceConflict);
    return {...primary,model,fields,visualStatus:'OCR complementar realizado'};
  }

  function validateSantanderPaymentsReport(source) {
    const environment=source && source.environment;
    if (!source || source.ok !== true || !['COR','ADM'].includes(environment) || source.bank !== 'Santander')
      throw new Error('Conciliação Santander: origem do extrato não confirmada.');
    const fileName = String(source.fileName || '');
    const fileMatch = new RegExp('^Extrato\\s+'+environment+'\\s*-\\s*(\\d{1,2})\\s*-\\s*Pagamentos\\.xlsx$', 'i').exec(fileName);
    if (!fileMatch) throw new Error('Conciliação Santander COR: nome do Excel inesperado.');
    const dateText = String(source.paymentDate || '');
    const dateMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateText);
    if (!dateMatch || Number(fileMatch[1]) !== Number(dateMatch[1]))
      throw new Error('Conciliação Santander COR: data do extrato diverge do nome.');
    const date = new Date(Number(dateMatch[3]), Number(dateMatch[2]) - 1, Number(dateMatch[1]));
    if (Number.isNaN(date.getTime()) || date.getDate() !== Number(dateMatch[1]) ||
        date.getMonth() !== Number(dateMatch[2]) - 1 || date.getFullYear() !== Number(dateMatch[3]))
      throw new Error('Conciliação Santander COR: data de pagamento inválida.');
    const rows = source.rows;
    if (!Array.isArray(rows)) throw new Error('Conciliação Santander COR: linhas efetivadas ausentes.');
    let total = 0;
    for (const row of rows) {
      if (!row || row.paymentDate !== dateText || !/^efetivado$/i.test(String(row.situation || '').trim()) ||
          !String(row.beneficiary || '').trim() || !Number.isSafeInteger(row.valueCents) || row.valueCents <= 0 ||
          !Number.isSafeInteger(row.rowNumber) || row.rowNumber < 2)
        throw new Error('Conciliação Santander COR: linha inválida ou não efetivada.');
      total += row.valueCents; // registros repetidos são pagamentos independentes.
      if (!Number.isSafeInteger(total)) throw new Error('Conciliação Santander COR: soma fora do limite de segurança.');
    }
    if (!Number.isSafeInteger(source.totalCents) || source.totalCents !== total ||
        source.effectiveCount !== rows.length ||
        !Number.isSafeInteger(source.totalRows) || source.totalRows < rows.length ||
        source.ignoredCount !== source.totalRows - rows.length)
      throw new Error('Conciliação Santander COR: resumo do arquivo inconsistente.');
    return { ...source, rows: rows.map((row) => ({ ...row })), effectiveCount: rows.length, totalCents: total };
  }

  function validateSantanderCorReport(source) {
    if(source?.environment!=='COR')throw new Error('Santander COR: somente arquivos da Corretora.');
    return validateSantanderPaymentsReport(source);
  }
  function validateSantanderAdmReport(source) {
    if(source?.environment!=='ADM')throw new Error('Santander ADM: somente arquivos da Administradora.');
    return validateSantanderPaymentsReport(source);
  }

  // Movimento bancário Santander: correspondência por histórico, nunca por cor da célula.
  // Os modelos iniciais seguem a aba "Modelo" e as categorias do VBA antigo.
  function getSantanderBankDefaultModels() {
    const template = (id, history, category, source, destination, alias, mode) => ({
      id, history, category, sourceBank: source[0], sourceAgency: source[1], sourceAccount: source[2],
      sourceNature: source[3], targetBank: destination[0], targetAgency: destination[1],
      targetAccount: destination[2], targetNature: destination[3], alias,
      matchMode: mode || 'todos'
    });
    const santander = ['033','4268','13005212','30201'];
    const contaMax = ['APL','4268','13005212','30202'];
    const iugu = ['IUG','00001','0000000001','30101'];
    const semConta = ['','','',''];
    const destinoTarifa = ['033','4268','13005212','30105'];
    return [
      template('contamax-aplica','APLICACAO CONTAMAX','movimento',santander,contaMax,'APLICACAO CONTAMAX','primeiro'),
      template('contamax-resgata','RESGATE CONTAMAX AUTOMATICO','movimento',contaMax,['033','4268','13005212','30202'],'RESGATE CONTAMAX','primeiro'),
      template('iugu-pix','PIX RECEBIDO  28929873000100','movimento',iugu,['033','4268','13005212','30101'],'IUGU'),
      template('iugu-ted','TED RECEBIDA  TRANSFERENCIA ENTRE CONTA','movimento',iugu,['033','4268','13005212','30101'],'IUGU'),
      template('tar-ted','TAR EMISSAO TED CIP PGTO FORNEC','tarifa',semConta,destinoTarifa,'TAR EMISSAO TED CIP PGTO FORNEC'),
      template('tar-pix-outra','TAR PIX PGTO FORNEC - OUTRA INST','tarifa',semConta,destinoTarifa,'TAR PIX PGTO FORNEC - OUTRA INST'),
      template('tar-pix-mesma','TAR PIX PGTO FORNEC - MESMA INST','tarifa',semConta,destinoTarifa,'TAR PIX PGTO FORNEC - MESMA INST'),
      template('tar-mensal','TARIFA MENSALIDADE PACOTE SERVICOS*','tarifa',semConta,destinoTarifa,'TARIFA MENSALIDADE PACOTE SERVICOS'),
      template('com-sul','PIX RECEBIDO  01685053000156','comissao',semConta,semConta,'SulAmerica'),
      template('com-bra','TED RECEBIDA  92693118000160','comissao',semConta,semConta,'Bradesco'),
      template('com-porto','PIX RECEBIDO  04540010000170','comissao',semConta,semConta,'Porto Seguro'),
      template('com-odonto','TED RECEBIDA  58119199000151','comissao',semConta,semConta,'OdontoPrev')
    ];
  }


  // Modelos ADM extraidos da aba Modelo enviada pelo usuario (A:H, linha 3 a 28).
  function getSantanderAdmDefaultModels() {
    const tpl=(id,history,category,origin,dest,alias,matchMode='todos')=>({
      id,history,category,sourceBank:origin[0],sourceAgency:origin[1],sourceAccount:origin[2],
      sourceNature:origin[3],targetBank:dest[0],targetAgency:dest[1],targetAccount:dest[2],
      targetNature:dest[3],alias:alias||history,matchMode
    });
    const banco=['033','3409','13065321','30201'];
    const maxAp=['MAX','3409','13065321','30201'];
    const maxRes=['MAX','3409','13065321','30202'];
    const resgate=['033','3409','13065321','30202'];
    const iugu=['IUG','00001','0000000001','30101'];
    const iuguDest=['033','3409','13065321','30101'];
    const empty=['','','',''];
    const taxa=['033','3409','13065321','30105'];
    const tarifa=(id,h,prefix=false,tarPrefix=false)=>({ ...tpl(id,h,'tarifa',empty,taxa,h,'prefixo'),
      // VBA Analisa_Pagamento usa Like NomePagamentoBase & "*" em TODAS as tarifas.
      // Quatro historicos de periodo recebem "TAR " antes do texto completo.
      prefixAliasWithTar:tarPrefix
    });
    return [
      tpl('adm-contamax-aplica','APLICACAO CONTAMAX','movimento',banco,maxAp,'APLICACAO CONTAMAX','primeiro'),
      tpl('adm-cdb-aplica','APLICACAO CDB/RDB','movimento',banco,maxAp,'APLICACAO CDB/RDB','primeiro'),
      tpl('adm-cdb-resgata','RESGATE CDB/RDB','movimento',maxRes,resgate,'RESGATE CDB/RDB','somar'),
      tpl('adm-iugu-pix','PIX RECEBIDO  25006061000197','movimento',iugu,iuguDest,'IUGU'),
      tpl('adm-contamax-resgata','RESGATE CONTAMAX AUTOMATICO','movimento',maxRes,resgate,'RESGATE CONTAMAX','primeiro'),
      tarifa('adm-tar-ted','TAR EMISSAO TED CIP PGTO FORNEC'),
      tarifa('adm-tar-pix','TAR PIX PGTO FORNEC - OUTRA INST'),
      tarifa('adm-tar-reg','TAR REG TIT COB RAPIDA SIMP-ELETR'),
      tarifa('adm-tar-debito','TAR DEBITO AUTOMATICO EFETIVADO'),
      tarifa('adm-tar-baixa','TAR BAIXA COB SIMPLES-ELETRONICA'),
      tarifa('adm-tar-manu-tit','TARIFA MANUTENCAO TIT VENCIDO'),
      tarifa('adm-tar-manu-cc','TARIFA MANUTENCAO CONTA CORRENTE'),
      tarifa('adm-tar-extrato','TARIFA EXTRATO INTELIGENTE'),
      tarifa('adm-iof-adicional','IOF ADICIONAL - AUTOMATICO PERIODO:',true,true),
      tarifa('adm-iof-operacoes','IOF IMPOSTO OPERACOES FINANCEIRAS PERIODO:',true,true),
      tarifa('adm-tar-rejeitado','TARIFA DE DEB AUTOM REJEITADO'),
      tpl('adm-transfer-xp','TRANSF XP','movimento',banco,['102','0001','1141781','30201'],'TRANSF XP','todos'),
      tarifa('adm-multa','MULTA MORATORIA - ATRASO PERIODO:',true,true),
      tarifa('adm-juros','JUROS ADIANTAMENTO A DEPOSITANTES PERIODO:',true,true),
      tarifa('adm-tar-adiantamento','TARIFA ADIANTAMENTO DEPOSITANTE'),
      tpl('adm-iugu-ted','TED RECEBIDA TRANSFERENCIA ENTRE CONTA','movimento',iugu,iuguDest,'IUGU'),
      tarifa('adm-tar-liq-compe','TAR LIQ COB COM REG COMPE'),
      tarifa('adm-tar-liq-caixa','TAR LIQ COB COM REG CAIXA CH'),
      tarifa('adm-tar-liq-auto','TAR LIQ COB COM REG AUTO ATEND')
    ];
  }

  function normalizeSantanderBankHistory(value) {
    return String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .toUpperCase().replace(/\s+/g, ' ').trim();
  }

  function validateSantanderBankModels(models) {
    if (!Array.isArray(models) || models.length > 200) throw new Error('Movimento Bancário: cadastro de modelos inválido.');
    const allowed = new Set(['movimento','tarifa','comissao']);
    const keys = ['sourceBank','sourceAgency','sourceAccount','sourceNature','targetBank','targetAgency','targetAccount','targetNature'];
    const seen = new Set();
    return models.map((source, index) => {
      const row = source && typeof source === 'object' ? source : {};
      const id = String(row.id || '').trim();
      const history = String(row.history || '').trim();
      const category = String(row.category || 'movimento').trim().toLowerCase();
      const alias = String(row.alias || history).trim();
      const matchMode = String(row.matchMode || 'todos').trim().toLowerCase();
      if (!id || id.length > 100 || !history || history.length > 220 || !alias || alias.length > 180 ||
          !allowed.has(category) || !['todos','primeiro','prefixo','somar'].includes(matchMode) || seen.has(id))
        throw new Error('Movimento Bancário: modelo inválido ou duplicado na linha ' + (index + 1) + '.');
      seen.add(id);
      const model = { id, history, category, alias, matchMode };
      if (row.prefixAliasWithTar === true) model.prefixAliasWithTar=true;
      for (const key of keys) {
        model[key] = String(row[key] || '').trim();
        if (model[key].length > 40 || !/^[A-Za-z0-9._-]*$/.test(model[key]))
          throw new Error('Movimento Bancário: conta/natureza inválida no modelo ' + history + '.');
      }
      return model;
    });
  }

  function validateSantanderBankStatement(source) {
    if (!source || source.ok !== true || !['COR','ADM'].includes(source.environment) || source.bank !== 'Santander')
      throw new Error('Movimento Bancário: extrato COR/ADM não confirmado.');
    const environment=source.environment;
    const match = new RegExp('^Extrato\\s+'+environment+'\\s*-\\s*(\\d{1,2})\\.xlsx$','i').exec(String(source.fileName || ''));
    const dateText = String(source.statementDate || '');
    const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateText);
    if (!match || !date || +match[1] !== +date[1])
      throw new Error('Movimento Bancário: data do extrato diverge do nome.');
    const nativeDate = new Date(+date[3], +date[2] - 1, +date[1]);
    if (nativeDate.getDate() !== +date[1] || nativeDate.getMonth() !== +date[2] - 1 || nativeDate.getFullYear() !== +date[3])
      throw new Error('Movimento Bancário: data inválida.');
    if (!Array.isArray(source.rows) || source.rows.length === 0 || source.rows.length > 20000)
      throw new Error('Movimento Bancário: linhas do extrato não encontradas.');
    const seen = new Set();
    const rows = source.rows.map((row) => {
      if (!row || !Number.isSafeInteger(row.rowNumber) || row.rowNumber < 4 || seen.has(row.rowNumber) ||
          !Number.isSafeInteger(row.valueCents) || row.valueCents === 0 ||
          String(row.date || '') !== dateText || !String(row.history || '').trim())
        throw new Error('Movimento Bancário: lançamento inválido no extrato.');
      seen.add(row.rowNumber);
      return { ...row, history: String(row.history).trim() };
    });
    if (source.totalRows !== rows.length) throw new Error('Movimento Bancário: contagem de lançamentos diverge.');
    return { ...source, rows };
  }

  function correlateSantanderBankStatement(source, models) {
    const report = validateSantanderBankStatement(source);
    const rules = validateSantanderBankModels(models);
    const adm=report.environment==='ADM';
    // ADM aplica a mesma ordem do VBA, inclusive agrupamento dos resgates CDB/RDB.
    let sourceRows=report.rows;
    if(adm){
      const grouped=[], sumEntries=[];
      for(const row of report.rows){
        const key=normalizeSantanderBankHistory(row.history);
        if(key==='RESGATE CDB/RDB') sumEntries.push(row);
        else grouped.push(row);
      }
      if(sumEntries.length){
        const sign=Math.sign(sumEntries[0].valueCents);
        if(sumEntries.some(r=>Math.sign(r.valueCents)!==sign))
          throw new Error('ADM: resgates CDB/RDB com sinais diferentes; confira o extrato.');
        const cents=sumEntries.reduce((n,r)=>n+r.valueCents,0);
        if(!Number.isSafeInteger(cents)||!cents)throw new Error('ADM: soma de resgates CDB/RDB inválida.');
        grouped.push({...sumEntries[0],valueCents:cents,sourceRows:sumEntries.map(r=>r.rowNumber)});
      }
      sourceRows=grouped.sort((a,b)=>a.rowNumber-b.rowNumber);
    }
    const byHistory = new Map();
    for (const rule of rules) {
      const key = normalizeSantanderBankHistory(rule.history);
      if (!byHistory.has(key)) byHistory.set(key, []);
      byHistory.get(key).push(rule);
    }
    const historyUses = new Map();
    let iuguCount = 0;
    // Ordem VBA ADM: primeiro TODOS os PIX IUGU; depois TODOS os TED IUGU.
    // Mesmo que o extrato misture as linhas, os documentos seguem essa ordem.
    const iuguDocs=new Map();
    if(adm){
      const iuguRows=report.rows.filter(row=>
        normalizeSantanderBankHistory(row.history)==='PIX RECEBIDO 25006061000197')
        .concat(report.rows.filter(row=>
          normalizeSantanderBankHistory(row.history)==='TED RECEBIDA TRANSFERENCIA ENTRE CONTA'));
      const docBase=report.statementDate.slice(6)+report.statementDate.slice(3,5)+report.statementDate.slice(0,2);
      iuguRows.forEach((row,index)=>iuguDocs.set(row.rowNumber,index===0?docBase:docBase+(index-1)));
    }
    const result = sourceRows.map((row) => {
      const key = normalizeSantanderBankHistory(row.history);
      const xp=adm && key.startsWith('PGTO A FORNECEDORES TED') && Math.abs(row.valueCents)>50000000;
      // prefixo VBA so para tarifas com periodo variavel (sem colidir com regra exata).
      // Regras com * final aceitam sufixos variáveis (mês, data, período),
      // tanto na COR quanto na ADM. O seletor "Histórico começa com..."
      // também funciona para os dois ambientes, mesmo sem asterisco.
      // A regra exata, quando presente, tem preferência e não gera conflito
      // artificial com um modelo de prefixo para o mesmo histórico.
      const exact=(byHistory.get(key)||[]).filter(r=>
        (!adm||r.id!=='adm-transfer-xp') && !/\*\s*$/.test(r.history));
      const prefixMatches=rules.filter(r=>{
        if(adm&&r.id==='adm-transfer-xp')return false;
        const wildcard=/\*\s*$/.test(r.history);
        if(!wildcard&&r.matchMode!=='prefixo')return false;
        const prefix=normalizeSantanderBankHistory(wildcard?
          r.history.replace(/\*\s*$/, ''):r.history);
        return prefix.length>0 && key.startsWith(prefix);
      });
      const matches=xp?rules.filter(r=>r.id==='adm-transfer-xp'):
        (exact.length?exact:prefixMatches);
      if (!matches.length) return { ...row, status: 'sem-modelo', category: '', model: null, documentNumber: '' };
      if (matches.length > 1) return { ...row, status: 'conflito', category: '', model: null, documentNumber: '' };
      const model = matches[0];
      const used = historyUses.get(model.id) || 0;
      historyUses.set(model.id, used + 1);
      if (['primeiro','somar'].includes(model.matchMode) && used > 0)
        return { ...row, status: 'repeticao', category: model.category, model, documentNumber: '' };
      if (adm && model.category==='comissao')
        throw new Error('ADM: comissão detectada em regra não permitida.');
      if (model.category === 'comissao')
        return { ...row, status: 'comissao', category: model.category, model, documentNumber: '' };
      const baseDoc = report.statementDate.slice(6) + report.statementDate.slice(3,5) + report.statementDate.slice(0,2);
      // Mantém a numeração especial do VBA para múltiplas movimentações IUGU.
      const documentNumber = model.alias.toUpperCase() === 'IUGU'
        ? (adm ? iuguDocs.get(row.rowNumber) : (iuguCount++ === 0 ? baseDoc : baseDoc + (iuguCount - 2))) :
        (adm && model.id==='adm-contamax-aplica' &&
          report.rows.some(x=>normalizeSantanderBankHistory(x.history)==='APLICACAO CDB/RDB')
          ?baseDoc+'0':baseDoc);
      const autoAlias=adm && model.category==='tarifa' &&
        normalizeSantanderBankHistory(model.alias)===normalizeSantanderBankHistory(model.history);
      const adjusted=autoAlias ? {...model,alias:(model.prefixAliasWithTar?'TAR ':'')+
        String(row.history).trim()} : model;
      return { ...row, status: 'identificado', category: model.category, model:adjusted, documentNumber };
    });
    const identified = result.filter((row) => row.status === 'identificado');
    return {
      ...report, entries: result, identified,
      summary: {
        total: result.length, identified: identified.length,
        movimentos: identified.filter((r) => r.category === 'movimento').length,
        tarifas: identified.filter((r) => r.category === 'tarifa').length,
        comissoes: result.filter((r) => r.status === 'comissao').length,
        semModelo: result.filter((r) => r.status === 'sem-modelo').length,
        conflitos: result.filter((r) => r.status === 'conflito').length,
        repeticoes: result.filter((r) => r.status === 'repeticao').length,
        totalEntradasCents: identified.filter((r) => r.valueCents > 0).reduce((a,r)=>a+r.valueCents,0),
        totalSaidasCents: identified.filter((r) => r.valueCents < 0).reduce((a,r)=>a+Math.abs(r.valueCents),0)
      }
    };
  }

  // Prévia FINAL: comissões são informativas, nunca viram movimentações do ERP.
  // O nome exibido vem do apelido configurável do modelo de histórico.
  function getSantanderCorCommissionRows(report) {
    if (!report || !Array.isArray(report.entries))
      throw new Error('Comissões COR: prévia bancária não foi analisada.');
    return report.entries.filter((row) => row && row.status === 'comissao' &&
      row.category === 'comissao' && row.model && row.model.category === 'comissao' &&
      Number.isSafeInteger(row.valueCents) && row.valueCents !== 0 &&
      /^\d{2}\/\d{2}\/\d{4}$/.test(String(row.date || '')))
      .map((row) => ({date:row.date, rowNumber:row.rowNumber,
        insurer:String(row.model.alias || '').trim(),valueCents:row.valueCents}));
  }

  function formatSantanderCorCommissionsForTeams(report) {
    const rows = getSantanderCorCommissionRows(report);
    if (!rows.length) return '';
    const money = (cents) => {
      const value=Math.abs(cents);
      const reais=String(Math.floor(value/100)).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
      return (cents<0?'-R$ ':'R$ ')+reais+','+String(value%100).padStart(2,'0');
    };
    return 'Comissões:\n'+rows.map((row)=>row.date.slice(0,5)+' - '+row.insurer+
      ' '+money(row.valueCents)).join('\n');
  }

  // Cadastro independente dos lançamentos de mútuo ADM → COR.
  // Os campos da ficha (E1_*) podem mudar no cadastro sem alterar as regras do movimento bancário.
  function getSantanderReceivablesMutuoDefaultModel() {
    return {prefix:'MUT', type:'TF', nature:'40204', customer:'000001',
      history:'MUTUO - RECEBIMENTO ADM'};
  }

  function validateSantanderReceivablesMutuoModel(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Contas a Receber: configuração do mútuo inválida.');
    const limits={prefix:3,type:3,nature:10,customer:6,history:200};
    const result={};
    for(const [name,max] of Object.entries(limits)) {
      const text=String(value[name] == null ? '' : value[name]).trim();
      if(!text || text.length>max || /[\r\n\t]/.test(text))
        throw new Error('Contas a Receber: campo '+name+' do modelo é inválido.');
      result[name]=text;
    }
    if(!/^[A-Z0-9]{1,3}$/.test(result.prefix.toUpperCase()) ||
       !/^[A-Z0-9]{1,3}$/.test(result.type.toUpperCase()) ||
       !/^\d{1,10}$/.test(result.nature) || !/^\d{1,6}$/.test(result.customer))
      throw new Error('Contas a Receber: prefixo, tipo, natureza ou cliente incorretos.');
    return {...result,prefix:result.prefix.toUpperCase(),type:result.type.toUpperCase()};
  }

  // Identificadores semânticos da ficha de inclusão do Protheus (não confiar no COMP dinâmico).
  const SANTANDER_RECEIVABLE_MUTUO_FIELDS = Object.freeze([
    ['E1_PREFIXO','prefix'],['E1_NUM','number'],['E1_TIPO','type'],
    ['E1_NATUREZ','nature'],['E1_CLIENTE','customer'],
    ['E1_VENCTO','due'],['E1_VENCREA','realDue'],
    ['E1_VALOR','valueCents'],['E1_HIST','history']
  ]);

  function planSantanderReceivablesMutuoDraft(receipt, referenceDate, model) {
    const match=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(referenceDate||''));
    const date=match&&parseSantanderProtheusBaseDate(referenceDate);
    if(!date || date!==referenceDate || !receipt ||
       receipt.classification!=='POSSIVEL_MUTUO' || receipt.date!==date ||
       receipt.cnpj!=='25006061000197' ||
       !Number.isSafeInteger(receipt.valueCents) || receipt.valueCents<=0)
      throw new Error('Contas a Receber: mútuo, data ou valor do Santander inválido; inclusão bloqueada.');
    const defaults=validateSantanderReceivablesMutuoModel(model);
    const number=String(receipt.mutuoNumber||match[3]+match[2]+match[1]);
    if(!/^\d{1,20}$/.test(number))throw new Error('Contas a Receber: número do mútuo inválido.');
    return {date,number,valueCents:receipt.valueCents,
      rowNumber:receipt.rowNumber,model:defaults,
      fields:{E1_PREFIXO:defaults.prefix,E1_NUM:number,
        E1_TIPO:defaults.type,E1_NATUREZ:defaults.nature,E1_CLIENTE:defaults.customer,
        E1_VENCTO:date,E1_VENCREA:date,E1_VALOR:receipt.valueCents,E1_HIST:defaults.history}};
  }

  // A ficha Incluir usa um WA-DIALOG de tela inteira. Diferentemente dos
  // diálogos de aviso, o retângulo do WA-DIALOG pode ser reportado como inativo
  // mesmo quando os WA-TEXT-INPUT estão na tela e aceitam cliques. Identificar
  // a ficha pelo campo REAL e pelos nove nomes E1_*, não pela geometria da janela.
  function inspectSantanderReceivablesIncludeForm(doc) {
    const source=doc||document;
    const candidates=[];
    const diagnostics=[];
    const seen=new Set();
    for(const root of collectRoots(source)) {
      let prefixes=[];
      try { prefixes=Array.from(root.querySelectorAll('wa-text-input[name="M->E1_PREFIXO"]')); }
      catch (_) { continue; }
      for(const prefix of prefixes) {
        if(seen.has(prefix))continue;
        seen.add(prefix);
        let ancestor=prefix,dialog=null;
        for(let depth=0;ancestor&&depth<60;depth++) {
          if(String(ancestor.tagName||'').toUpperCase()==='WA-DIALOG') {
            dialog=ancestor;
            break;
          }
          ancestor=getComposedParentForState(ancestor);
        }
        if(!dialog) { diagnostics.push({reason:'sem-dialogo-ancestral'});continue; }
        const missing=SANTANDER_RECEIVABLE_MUTUO_FIELDS.filter(([name])=>{
          try { return dialog.querySelectorAll('wa-text-input[name="M->'+name+'"]').length!==1; }
          catch (_) { return true; }
        }).map(([name])=>name);
        let rect=null,viewport=false,styleVisible=true;
        try { rect=prefix.getBoundingClientRect(); } catch (_) {}
        if(rect&&rect.width>0&&rect.height>0) {
          const view=prefix.ownerDocument&&prefix.ownerDocument.defaultView;
          viewport=!view||((!Number.isFinite(view.innerWidth)||rect.left<view.innerWidth)&&
            (!Number.isFinite(view.innerHeight)||rect.top<view.innerHeight)&&
            rect.right>0&&rect.bottom>0);
        }
        try {
          const view=prefix.ownerDocument&&prefix.ownerDocument.defaultView;
          const style=view&&view.getComputedStyle&&view.getComputedStyle(prefix);
          if(style&&(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'))
            styleVisible=false;
        } catch (_) {}
        const opened=!!(dialog.hasAttribute&&dialog.hasAttribute('opened'));
        const ready=opened&&viewport&&styleVisible&&missing.length===0&&
          !isControlLocked(prefix);
        diagnostics.push({dialogId:dialog.id||'',opened,viewport,styleVisible,
          missing,ready,fieldCount:SANTANDER_RECEIVABLE_MUTUO_FIELDS.length});
        if(ready&&!candidates.includes(dialog))candidates.push(dialog);
      }
    }
    // Nunca selecionar arbitrariamente entre duas fichas abertas.
    return {dialog:candidates.length===1?candidates[0]:null,
      candidateCount:candidates.length,prefixCount:seen.size,diagnostics};
  }

  function findSantanderReceivablesIncludeDialog(doc) {
    return inspectSantanderReceivablesIncludeForm(doc).dialog;
  }

  function findSantanderReceivablesMutuoField(dialog,name) {
    if(!dialog || !SANTANDER_RECEIVABLE_MUTUO_FIELDS.some(([field])=>field===name)) return null;
    const controls=Array.from(dialog.querySelectorAll('wa-text-input[name="M->'+name+'"]'))
      .filter(el=>String(el.getAttribute('data-advpl')||'').toLowerCase()==='tget');
    return controls.length===1?controls[0]:null;
  }

  function getSantanderReceivablesMutuoDraftDifferences(plan,dialog) {
    if(!dialog || !plan) return SANTANDER_RECEIVABLE_MUTUO_FIELDS.map(([name])=>name);
    return SANTANDER_RECEIVABLE_MUTUO_FIELDS.map(([name])=>name).filter(name=>{
      const control=findSantanderReceivablesMutuoField(dialog,name);
      if(!control)return true;
      const value=readIssSettlementFieldValue(control);
      return name==='E1_VALOR' ? parseSantanderSettlementFieldCents(value)!==plan.valueCents :
        value!==String(plan.fields[name]);
    });
  }

  // Corrigir divergências somente na ficha Incluir, ANTES de qualquer Salvar.
  // Após um foco perdido (ex.: E1_HIST), relê o campo real e tenta de novo,
  // reacquirindo o componente. Cada campo possui no máximo três tentativas.
  async function prepareSantanderReceivablesMutuoDraft(doc,receipt,referenceDate,model,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick,text=opts.onTrustedText,key=opts.onTrustedKey;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=opts.onLog;
    if([click,text,key].some(fn=>typeof fn!=='function'))
      throw new Error('Contas a Receber: comandos confiáveis indisponíveis.');
    const plan=planSantanderReceivablesMutuoDraft(receipt,referenceDate,model);
    if(!await waitForStableCondition(()=>!!findSantanderReceivablesIncludeDialog(source),10000,100,250,signal))
      throw new Error('Contas a Receber: ficha Incluir não carregou os 9 campos obrigatórios.');
    const dialog=()=>findSantanderReceivablesIncludeDialog(source);
    const field=(name)=>findSantanderReceivablesMutuoField(dialog(),name);
    const numberControl=field('E1_NUM');
    const numberLimits=[numberControl?.getAttribute('maxlength'),getInnerEditable(numberControl)?.getAttribute('maxlength')].map(Number).filter(n=>Number.isInteger(n)&&n>0);
    if(numberLimits.some(n=>plan.number.length>n))throw new Error('Contas a Receber: número do mútuo excede o tamanho do campo; nenhum registro salvo.');
    const differences=()=>getSantanderReceivablesMutuoDraftDifferences(plan,dialog());
    const corrected=new Set(),attempts=new Map();
    const maxAttempts=3;
    const correctField=async(name)=>{
      if(!differences().includes(name))return;
      const expected=plan.fields[name];
      while(differences().includes(name)){
        throwIfAborted(signal);
        const attempt=(attempts.get(name)||0)+1;
        if(attempt>maxAttempts)
          throw new Error('Contas a Receber: '+name+' ainda divergente após '+maxAttempts+
            ' tentativas; nenhum registro salvo.');
        attempts.set(name,attempt);
        if(attempt>1){
          onStatus('CONTAS A RECEBER — corrigindo '+name+' (tentativa '+attempt+'/'+maxAttempts+')...');
          emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_FIELD_RETRY',
            'Campo divergente; reacquirindo campo e corrigindo sem salvar.',
            {field:name,attempt,maxAttempts,rowNumber:plan.rowNumber});
          await abortableSleep(2000,signal);
        }
        const ready=await waitForCondition(()=>!!dialog()&&
          !!field(name)&&isIssControlReady(field(name)),2500,80,signal);
        if(!ready)throw new Error('Contas a Receber: campo '+name+
          ' desapareceu ou ficou bloqueado; nenhum registro salvo.');
        if(!differences().includes(name))break;
        const control=field(name);
        try{
          if(name==='E1_VENCTO' || name==='E1_VENCREA'){
            await dispatchIssFilterDateControl(control,plan.date,{
              signal,onTrustedClick:click,onTrustedKey:key,onLog,resolveControl:()=>field(name)});
          }else if(name==='E1_VALOR'){
            const amount=(plan.valueCents/100).toFixed(2).replace('.',',');
            if(await Promise.resolve(click(control)) && focusIssFilterTextControl(control)){
              await Promise.resolve(text(amount,control));
              const current=field(name);
              if(current && hasIssInputFocus(current))await Promise.resolve(key('Tab',current));
            }
          }else{
            await dispatchIssFilterTextControl(control,String(expected),{
              signal,onTrustedClick:click,onTrustedText:text,onLog,resolveControl:()=>field(name)});
            const current=field(name);
            if(current && hasIssInputFocus(current))await Promise.resolve(key('Tab',current));
          }
        }catch(error){
          throwIfAborted(signal);
          // Recuperar apenas desencontro de foco/input. Falhas diferentes
          // continuam interrompendo a operação para não editar outra tela.
          if(!/ISS_INPUT_GUARD|focus-mismatch|input.*foco/i.test(String(error&&error.message||'')))throw error;
          emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_FIELD_FOCUS_LOST',
            'O Protheus mudou o foco durante a digitação; validando antes de tentar novamente.',
            {field:name,attempt,reason:String(error&&error.message||error)});
        }
        // Mesmo quando o envio retorna false, o Protheus pode ter aceitado
        // o valor antes de trocar o foco; a confirmação é pela leitura real.
        const accepted=await waitForStableCondition(()=>!differences().includes(name),
          900,75,170,signal);
        if(accepted){
          corrected.add(name);
          emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_DRAFT_FIELD',
            'Campo do mútuo preenchido e validado.',
            {field:name,rowNumber:plan.rowNumber,attempt});
          break;
        }
      }
    };
    onStatus('CONTAS A RECEBER — preenchendo e conferindo mútuo da linha '+plan.rowNumber+' (sem salvar)...');
    for(const [name] of SANTANDER_RECEIVABLE_MUTUO_FIELDS)await correctField(name);
    // Campos dependentes podem mudar após o Tab de um campo posterior.
    // Repassar a ficha e corrigir apenas os valores que voltaram a divergir.
    for(let pass=1;pass<=3;pass++){
      throwIfAborted(signal);
      await abortableSleep(120,signal);
      const changed=differences();
      if(!changed.length)break;
      emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_RECHECK',
        'Conferência identificou divergências; corrigindo campos antes de salvar.',
        {pass,fields:changed,rowNumber:plan.rowNumber});
      for(const name of changed)await correctField(name);
    }
    const remaining=differences();
    if(remaining.length)throw new Error('Contas a Receber: conferência final divergente ('+
      remaining.join(', ')+'); Salvar não acionado.');
    emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_DRAFT_READY',
      'Nove campos do mútuo conferidos; nenhuma gravação automática.',
      {rowNumber:plan.rowNumber,number:plan.number,valueCents:plan.valueCents,
        date:plan.date,checked:SANTANDER_RECEIVABLE_MUTUO_FIELDS.length,
        filled:Array.from(corrected),attempts:Object.fromEntries(attempts),saved:false});
    onStatus('CONTAS A RECEBER — mútuo preenchido e conferido; confira a ficha. Nenhum título salvo.');
    return {ok:true,saved:false,rowNumber:plan.rowNumber,number:plan.number,
      valueCents:plan.valueCents,fieldsChecked:SANTANDER_RECEIVABLE_MUTUO_FIELDS.length};
  }

  // Salvar é clicado UMA vez. O Protheus desmonta a ficha por alguns segundos
  // e depois recria o formulário zerado. A ausência TEMPORÁRIA de E1_PREFIXO
  // NÃO é falha nem confirmação da gravação: aguardar o campo REAPARECER vazio.
  // A verificação ocorre a cada 2s e não repete Salvar em hipótese alguma.
  async function saveSantanderReceivablesMutuoDraft(doc,receipt,referenceDate,model,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick;
    if(typeof click!=='function')throw new Error('Contas a Receber: clique confiável indisponível.');
    const plan=planSantanderReceivablesMutuoDraft(receipt,referenceDate,model);
    const getDialog=()=>findSantanderReceivablesIncludeDialog(source);
    let dialog=getDialog();
    if(dialog && getSantanderReceivablesMutuoDraftDifferences(plan,dialog).length){
      emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_PRESAVE_REPAIR',
        'Campo alterado desde o preenchimento; corrigindo antes do Salvar.',
        {fields:getSantanderReceivablesMutuoDraftDifferences(plan,dialog)});
      await prepareSantanderReceivablesMutuoDraft(source,receipt,referenceDate,model,opts);
      dialog=getDialog();
    }
    if(!dialog || getSantanderReceivablesMutuoDraftDifferences(plan,dialog).length)
      throw new Error('Contas a Receber: ficha alterada após conferência; Salvar bloqueado.');
    if(getDialog() && getSantanderReceivablesMutuoDraftDifferences(plan,getDialog()).length){
      emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_PRESAVE_REPAIR',
        'Nova divergência antes do Salvar; tentando corrigir sem gravar.',
        {fields:getSantanderReceivablesMutuoDraftDifferences(plan,getDialog())});
      await prepareSantanderReceivablesMutuoDraft(source,receipt,referenceDate,model,opts);
    }
    dialog=getDialog();
    if(!dialog || getSantanderReceivablesMutuoDraftDifferences(plan,dialog).length)
      throw new Error('Contas a Receber: divergência imediatamente antes de Salvar.');
    // Sempre reacquirir o botão após eventuais correções: o WebApp pode recriar a ficha.
    const buttons=Array.from(dialog.querySelectorAll('wa-button')).filter(node=>
      normalizeSantanderBankProtheusCaption(node.getAttribute&&node.getAttribute('caption'))==='salvar' &&
      isIssControlReady(node));
    const save=chooseIssReadyControl(buttons);
    if(!save)throw new Error('Contas a Receber: Salvar único não foi identificado.');
    const shop=Array.from(dialog.querySelectorAll('wa-text-input[name="M->E1_LOJA"]'));
    if(shop.length!==1 || !readIssSettlementFieldValue(shop[0]))
      throw new Error('Contas a Receber: Loja do cliente está vazia; Salvar bloqueado.');
    emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SAVE_START',
      'Ficha E1 validada; acionando Salvar UMA vez.',{number:plan.number,valueCents:plan.valueCents});
    if(!await Promise.resolve(click(save)))
      throw new Error('Contas a Receber: clique em Salvar recusado; não repetir sem conferir.');

    // Ler SEMPRE da ficha atual, nunca guardar referências aos campos anteriores
    // (os componentes são destruídos e recriados pelo WebApp durante a gravação).
    const readResetState=()=>{
      const active=getDialog();
      if(!active)return {ready:false,reason:'ficha-transitoria'};
      const prefixField=findSantanderReceivablesMutuoField(active,'E1_PREFIXO');
      if(!prefixField || !isIssControlReady(prefixField))
        return {ready:false,reason:'prefixo-ainda-indisponivel'};
      const prefix=readIssSettlementFieldValue(prefixField);
      const number=readIssSettlementFieldValue(findSantanderReceivablesMutuoField(active,'E1_NUM'));
      const value=parseSantanderSettlementFieldCents(readIssSettlementFieldValue(
        findSantanderReceivablesMutuoField(active,'E1_VALOR')));
      const history=readIssSettlementFieldValue(findSantanderReceivablesMutuoField(active,'E1_HIST'));
      const empty=!prefix&&!number&&(value==null||value===0)&&!history;
      return {ready:true,empty,prefix,number};
    };
    const started=Date.now();
    let clean=false,missingLogged=false;
    // Até 3 minutos para o Protheus responder, sempre sem novo clique Salvar.
    for(let attempt=1;attempt<=90;attempt++){
      throwIfAborted(signal);
      await abortableSleep(2000,signal);
      const state=readResetState();
      if(!state.ready){
        if(!missingLogged || attempt%5===0){
          emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SAVE_TRANSITION',
            'Ficha ou Prefixo temporariamente indisponível; aguardando reaparecer vazio (sem repetir Salvar).',
            {attempt,elapsedMs:Date.now()-started,reason:state.reason});
          missingLogged=true;
        }
        continue; // NUNCA encerrar a espera só porque o campo desapareceu.
      }
      missingLogged=false;
      if(state.empty){
        // Segundo retrato, dois segundos depois: impede confirmar um reset
        // transitório enquanto o Protheus ainda atualiza os componentes.
        await abortableSleep(2000,signal);
        const again=readResetState();
        if(again.ready && again.empty){clean=true;break;}
        emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SAVE_RESET_UNSTABLE',
          'Prefixo reapareceu vazio, mas a ficha ainda mudou; continuando a espera.',
          {attempt,elapsedMs:Date.now()-started,reason:again.reason||'',prefix:again.prefix||''});
        continue;
      }
      if(attempt===1 || attempt%5===0){
        emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SAVE_POLL',
          'Esperando o Protheus recriar os campos zerados após a gravação.',
          {attempt,elapsedMs:Date.now()-started,prefix:state.prefix,number:state.number});
      }
    }
    if(!clean)
      throw new Error('Contas a Receber: Prefixo não reapareceu zerado após aguardar; confira o título ANTES de repetir Salvar.');
    emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_FORM_CLEARED',
      'Prefixo reapareceu vazio e ficha zerada em duas conferências; seguro clicar Cancelar.',
      {number:plan.number,valueCents:plan.valueCents,elapsedMs:Date.now()-started});
    return {ok:true,cleared:true,number:plan.number,valueCents:plan.valueCents};
  }

  async function closeSantanderReceivablesInclude(doc,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const dialog=findSantanderReceivablesIncludeDialog(source);
    if(!dialog)return {ok:true,alreadyClosed:true};
    const values=['E1_PREFIXO','E1_NUM','E1_HIST'].map(name=>
      readIssSettlementFieldValue(findSantanderReceivablesMutuoField(dialog,name)));
    const amount=parseSantanderSettlementFieldCents(readIssSettlementFieldValue(
      findSantanderReceivablesMutuoField(dialog,'E1_VALOR')));
    if(values.some(Boolean)||(amount&&amount!==0))
      throw new Error('Contas a Receber: ficha contém dados não zerados; Cancelar bloqueado.');
    const buttons=Array.from(dialog.querySelectorAll('wa-button')).filter(node=>
      normalizeSantanderBankProtheusCaption(node.getAttribute&&node.getAttribute('caption'))==='cancelar' &&
      isIssControlReady(node));
    const cancel=chooseIssReadyControl(buttons);
    if(!cancel||!await Promise.resolve(opts.onTrustedClick(cancel)))
      throw new Error('Contas a Receber: Cancelar não acionado na ficha limpa.');
    if(!await waitForCondition(()=>!findSantanderReceivablesIncludeDialog(source),12000,120,signal))
      throw new Error('Contas a Receber: Cancelar não fechou a ficha; confira manualmente.');
    emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_INCLUDE_CLOSED',
      'Inclusão encerrada após confirmação da limpeza dos campos.');
    return {ok:true,closed:true};
  }

  // Terceira etapa (Contas a Receber): somente este CNPJ e entradas positivas
  // são candidatas a mútuo. A coluna de cor/realce do Excel é irrelevante.
  const SANTANDER_COR_MUTUO_CNPJ = '25006061000197';
  function extractSantanderCorMutuoReceipts(statement) {
    const source = validateSantanderBankStatement(statement);
    const eligible = source.rows.filter((row) => {
      if (row.valueCents <= 0) return false;
      const history = normalizeSantanderBankHistory(row.history);
      const match = /^PAGAMENTO A FORNECEDORES CNPJ (\d{14,15})$/.exec(history);
      return !!match && match[1].replace(/^0+(?=\d)/, '') === SANTANDER_COR_MUTUO_CNPJ;
    });
    const base=source.statementDate.slice(6)+source.statementDate.slice(3,5)+source.statementDate.slice(0,2);
    // Numera o extrato completo, nunca apenas os pendentes. A retomada mantém
    // o sufixo da linha mesmo quando os anteriores já estão baixados.
    return eligible.sort((a,b)=>a.rowNumber-b.rowNumber).map((row,index) => ({...row, cnpj: SANTANDER_COR_MUTUO_CNPJ,
      mutuoNumber:base+(index?String(index):''),
      identity: source.statementDate + '|' + row.rowNumber + '|' + row.valueCents,
      classification: 'POSSIVEL_MUTUO'}));
  }

  function findSantanderReceivablesOption(doc) {
    const options = collectIssNavigationCandidates(doc || document, 'wa-text-view', 'tsay');
    return findUniqueIssNavigationByPriority(options, ['title','caption','text'],
      ['Funcöes Ctas a Rec','Funcoes Ctas a Rec','Funções Ctas a Rec'], false);
  }

  function findSantanderReceivablesBrowseButton(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-BUTTON' &&
      normalizeText(node.getAttribute && node.getAttribute('data-advpl')) === 'tbrowsebutton' &&
      normalizeText(String(node.getAttribute && node.getAttribute('caption') || '').replace(/<[^>]*>/g,'')).includes('ctas a receber'));
    return chooseIssReadyControl(candidates);
  }

  function findSantanderReceivablesGrid(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => String(node.tagName || '').toUpperCase() === 'WA-TGRID');
    const matches = candidates.filter((grid) => {
      if (!grid.shadowRoot) return false;
      const heads = Array.from(grid.shadowRoot.querySelectorAll('thead th'))
        .map((th) => normalizeText(th.innerText || th.textContent || ''));
      return heads.some((h) => h.startsWith('vencto real') || h.startsWith('vencimento real')) &&
        heads.some((h) => h === 'tipo' || h.startsWith('tipo titulo')) &&
        heads.some((h) => h.startsWith('vlr.') || h.startsWith('valor'));
    });
    return matches.length === 1 ? matches[0] : null;
  }

  // A tela de Receber pode estar CORRETAMENTE aberta sem WA-TGRID quando
  // nao existem titulos. Nesse estado o Protheus mostra 'Sem registros...' no
  // lugar da grade. A ausencia de linhas nao significa falha de navegacao.
  function isSantanderReceivablesBrowseEmpty(doc) {
    const source=doc||document;
    if (!findSantanderReceivablesBrowseButton(source)) return false;
    if (findIssFilterManagerMarker(source) || findIssFilterCreateDialog(source)) return false;
    if (findSantanderReceivablesGrid(source)) return false;
    return !!findActiveTextMarker(source,'sem registros para o filtro selecionado', {preferLeaf:true});
  }

  function findSantanderReceivablesFilterButton(doc) {
    const source=doc||document;
    if (!findSantanderReceivablesBrowseButton(source)) return null;
    if (!findSantanderReceivablesGrid(source) && !isSantanderReceivablesBrowseEmpty(source)) return null;
    return findIssCorretoraFilterButton(source);
  }

  function getSantanderReceivablesNavigationReadiness(doc) {
    const source=doc||document;
    const browse=!!findSantanderReceivablesBrowseButton(source);
    const grid=browse&&!!findSantanderReceivablesGrid(source);
    const empty=browse&&!grid&&isSantanderReceivablesBrowseEmpty(source);
    const filter=browse&&(grid||empty)&&!!findSantanderReceivablesFilterButton(source);
    return {ready:!!(browse&&filter&&(grid||empty)),browse,grid,empty,filter};
  }

  function getSantanderReceivablesFilterRules(date) {
    const parsed = parseSantanderProtheusBaseDate(date);
    if (!parsed) throw new Error('Santander COR: data inválida no filtro de Contas a Receber.');
    return [{field:'Vencto real',operator:'Igual a',value:parsed,valueType:'date'},
      {field:'Tipo',operator:'Diferente de',value:'DP'}];
  }

  // O Protheus substitui a grade inteira por "Filtro / Sem registros para o
  // filtro selecionado." quando o resultado e zero. Isto e uma resposta
  // valida do filtro, nao um carregamento infinito. So aceitar com o banner
  // aplicado, a rotina de Receber ativa e a mensagem visivel.
  function isSantanderReceivablesEmptyFilterState(doc) {
    const source = doc || document;
    if (!findSantanderReceivablesBrowseButton(source) || !findIssFilterBanner(source)) return false;
    if (findIssFilterManagerMarker(source) || findIssFilterCreateDialog(source)) return false;
    const marker = findActiveTextMarker(source, 'sem registros para o filtro selecionado', { preferLeaf: true });
    if (!marker) return false;
    // Uma grade com registros reais invalida qualquer aviso antigo ainda montado.
    const grid = findSantanderReceivablesGrid(source);
    if (!grid || !grid.shadowRoot) return true;
    const rows = grid.shadowRoot.querySelectorAll('tbody tr');
    return !Array.from(rows).some((row) => Array.from(row.querySelectorAll('td'))
      .some((cell) => String(cell.textContent || '').trim() &&
        !/^(?:nenhum|sem registros|nao ha|não há|no records|no data)/i.test(String(cell.textContent || '').trim())));
  }

  function readSantanderReceivablesGridPage(doc) {
    const grid = findSantanderReceivablesGrid(doc);
    if (!grid || !grid.shadowRoot) {
      if (isSantanderReceivablesEmptyFilterState(doc)) return [];
      throw new Error('Santander COR: grade de Contas a Receber não identificada.');
    }
    const root = grid.shadowRoot;
    const heads = Array.from(root.querySelectorAll('thead th')).map((th) => normalizeText(th.innerText || th.textContent || ''));
    const compact=(value)=>normalizeText(value).replace(/[.\s]+/g,'');
    const col = (...names) => heads.findIndex((head) => names.some((name) => compact(head) === compact(name) || compact(head).startsWith(compact(name))));
    const columns = {date:col('vencto real','vencimento real'),type:col('tipo'),
      value:col('vlr.titulo','vlr.título','vlr.original','valor titulo','valor original','valor'),
      title:col('no. titulo','nº titulo','nº título','numero titulo','titulo'),
      customer:col('nome cliente','nome cli','cliente','razão social'),
      cnpj:col('cpf/cnpj','cnpj','cgc'),
      history:col('historico','histórico','descricao','descrição'),
      prefix:col('prefixo'),nature:col('natureza'),customerCode:col('cod cliente','cod. cliente','codigo cliente'),
      settlementDate:col('dt baixa','data baixa'),installment:col('parcela')};
    if (columns.date < 0 || columns.type < 0 || columns.value < 0)
      throw new Error('Santander COR: colunas de data/tipo/valor de Contas a Receber ausentes: ' + JSON.stringify(columns));
    const result=[];
    for (const tr of root.querySelectorAll('tbody tr')) {
      const cells=Array.from(tr.querySelectorAll('td'));
      const get=(key) => columns[key] >= 0 && cells[columns[key]] ? String(cells[columns[key]].innerText || cells[columns[key]].textContent || '').trim() : '';
      const date=get('date');
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date)) continue;
      const valueCents=parseSantanderBankProtheusMoney(get('value'));
      const entry={date,type:get('type'),valueCents,title:get('title'),customer:get('customer'),
        cnpj:get('cnpj').replace(/\D/g,''),history:get('history'),
        prefix:get('prefix'),nature:get('nature'),customerCode:get('customerCode'),
        settlementDate:get('settlementDate'),installment:get('installment')};
      entry.identity=[entry.date,entry.type,entry.valueCents,entry.title,entry.customer,entry.cnpj,entry.history].join('|');
      result.push(entry);
    }
    return result;
  }

  function isSantanderReceivablesFilterApplied(doc,rules) {
    if (!findIssFilterBanner(doc)) return false;
    if (isSantanderReceivablesEmptyFilterState(doc)) return true;
    if (!findSantanderReceivablesGrid(doc)) return false;
    let rows;
    try { rows=readSantanderReceivablesGridPage(doc); } catch (_) { return false; }
    const grid=findSantanderReceivablesGrid(doc);
    const physicalRows=grid && grid.shadowRoot && grid.shadowRoot.querySelectorAll('tbody tr');
    if (rows.length) return rows.every((row) => row.date === rules[0].value && normalizeText(row.type) !== 'dp');
    // Filtro sem resultados é válido somente quando a grade efetivamente vazia.
    return !!physicalRows && Array.from(physicalRows).every((tr) => {
      const text=Array.from(tr.querySelectorAll('td')).map((td)=>String(td.textContent||'').trim()).join(' ').trim();
      return !text || /^(nenhum|nao ha|não há|sem registros|nenhum registro|no records|no data)/i.test(text);
    });
  }

  async function collectSantanderReceivablesGridRecords(doc,options) {
    const source=doc||document, opts=options||{};
    const rows=readSantanderReceivablesGridPage(source);
    if (!rows.length) return [];
    return collectIssProtheusGridRecords(source,{...opts,
      readPage:()=>readSantanderReceivablesGridPage(source),gridResolver:findSantanderReceivablesGrid});
  }

  function findSantanderReceivablesMutuoExactMatches(records,plan) {
    if(!plan)return [];
    return (Array.isArray(records)?records:[]).filter(row=>
      row && row.date===plan.date && row.valueCents===plan.valueCents &&
      String(row.title||'').trim().replace(/^0+(?=\d)/,'')===plan.number &&
      String(row.type||'').trim().toUpperCase()===plan.model.type &&
      String(row.prefix||'').trim().toUpperCase()===plan.model.prefix &&
      (!row.nature||String(row.nature).trim()===plan.model.nature) &&
      (!row.customerCode||String(row.customerCode).trim().replace(/^0+(?=\d)/,'')===
        plan.model.customer.replace(/^0+(?=\d)/,'')));
  }

  function correlateSantanderCorMutuoReceipts(receipts,registered,expectedDate,model) {
    const rows=Array.isArray(receipts)?receipts:[];
    const previous=Array.isArray(registered)?registered:[];
    const used = new Set();
    const settings=validateSantanderReceivablesMutuoModel(model||getSantanderReceivablesMutuoDefaultModel());
    const entries=rows.map((receipt)=> {
      const plan=planSantanderReceivablesMutuoDraft(receipt,expectedDate,settings);
      const exact=findSantanderReceivablesMutuoExactMatches(previous,plan)
        .filter(record=>!used.has(previous.indexOf(record)));
      if(exact.length===1){
        const found=exact[0];used.add(previous.indexOf(found));
        // Em Contas a Receber, comprovar a inclusão basta; DT Baixa não é avaliada.
        return {...receipt,status:'JA_LANCADO',existing:found,
          evidence:'PREFIXO + NÚMERO + TIPO + VALOR + DATA'};
      }
      if(exact.length>1)return {...receipt,status:'CONFERIR',existing:null,
        evidence:'Mais de um título com mesma identificação; baixar bloqueado'};
      const possible=previous.map((record,index)=>({...record,index})).filter((record) =>
        !used.has(record.index) && record.date === expectedDate && record.type !== 'DP' &&
        record.valueCents === receipt.valueCents);
      const matching=possible.filter((record) => record.cnpj &&
        record.cnpj.replace(/^0+(?=\d)/,'') === receipt.cnpj);
      if (matching.length === 1) {
        used.add(matching[0].index);
        return {...receipt,mutuoNumber:String(matching[0].title||'').trim().replace(/^0+(?=\d)/,''), status:'JA_LANCADO',
          existing:matching[0], evidence:'CNPJ + VALOR + DATA'};
      }
      // Se a grade não traz CNPJ, igualdade apenas de valor NÃO prova identidade.
      if (possible.length) return {...receipt,status:'CONFERIR', existing:null,
        evidence:'Valor igual sem identificação segura do CNPJ'};
      return {...receipt,status:'PENDENTE',existing:null,evidence:'Sem lançamento correspondente'};
    });
    for(const entry of entries){
      if(entry.status!=='PENDENTE')continue;
      const plan=planSantanderReceivablesMutuoDraft(entry,expectedDate,settings);
      if(previous.some(row=>String(row.title||'').trim().replace(/^0+(?=\d)/,'')===plan.number&&String(row.prefix||'').trim().toUpperCase()===settings.prefix&&String(row.type||'').trim().toUpperCase()===settings.type)){
        entry.status='CONFERIR';entry.evidence='Número do mútuo ocupado por outro título; inclusão bloqueada';
      }
    }
    return {entries,already:entries.filter((x)=>x.status==='JA_LANCADO'),
      pending:entries.filter((x)=>x.status==='PENDENTE'),
      pendingSettlement:entries.filter((x)=>x.status==='PENDENTE_BAIXA'),
      review:entries.filter((x)=>x.status==='CONFERIR'),
      gridCount:previous.length};
  }

  // Exceção explícita: algumas grades de Receber não exibem DT Baixa.
  // Nunca permitir sair se houver outro mútuo pendente ou título ambíguo.
  function canFinalizeSantanderReceivablesWithoutDtBaixa(settled,comparison,receipt,exactMatchCount) {
    return !!settled&&settled.dateUnverified===true&&
      !!comparison&&!!receipt&&
      Array.isArray(comparison.pending)&&comparison.pending.length===0&&
      Array.isArray(comparison.review)&&comparison.review.length===0&&
      Array.isArray(comparison.pendingSettlement)&&comparison.pendingSettlement.length===1&&
      comparison.pendingSettlement[0].identity===receipt.identity&&
      exactMatchCount===1;
  }

  // Baixa de mútuo em Contas a Receber. Cada clique financeiro exige
  // confirmação positiva da identidade e do valor; nenhuma repetição cega.
  async function settleSantanderReceivablesMutuo(doc,receipt,referenceDate,model,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick,hover=opts.onTrustedHover;
    const text=opts.onTrustedText,key=opts.onTrustedKey;
    if([click,hover,text,key].some(fn=>typeof fn!=='function'))
      throw new Error('Recebimentos: comandos confiáveis da baixa não estão disponíveis.');
    const plan=planSantanderReceivablesMutuoDraft(receipt,referenceDate,model);
    const norm=(value)=>normalizeSantanderBankProtheusCaption(value);
    const one=(scope,selector,predicate)=>chooseIssReadyControl(
      [...new Set(collectRoots(scope).flatMap(root=>{
        try{return Array.from(root.querySelectorAll(selector));}catch(_){return [];}
      }))].filter(node=>isElementStateActive(node)&&(!predicate||predicate(node))));
    const grid=findSantanderReceivablesGrid(source);
    if(!grid||!grid.shadowRoot)
      throw new Error('Recebimentos: grade não está pronta para selecionar o mútuo.');
    const headers=Array.from(grid.shadowRoot.querySelectorAll('thead th'))
      .map(th=>normalizeText(th.innerText||th.textContent||''));
    const compact=(value)=>normalizeText(value).replace(/[.\s]+/g,'');
    const titleColumn=headers.findIndex(head=>['no. titulo','nº titulo','nº título','numero titulo','titulo']
      .some(label=>compact(head)===compact(label)||compact(head).startsWith(compact(label))));
    const rows=Array.from(grid.shadowRoot.querySelectorAll('tbody tr'));
    const candidates=rows.map(row=>{
      const cells=Array.from(row.querySelectorAll('td'));
      const title=titleColumn>=0&&cells[titleColumn] ? String(cells[titleColumn].innerText||cells[titleColumn].textContent||'').trim():'';
      const match=title.replace(/^0+(?=\d)/,'')===plan.number;
      return match?{row,cells,title}:null;
    }).filter(Boolean);
    const matching=findSantanderReceivablesMutuoExactMatches(readSantanderReceivablesGridPage(source),plan);
    if(candidates.length!==1||matching.length!==1)
      throw new Error('Recebimentos: identidade do mútuo não é única na grade; nenhuma baixa iniciada.');
    if(matching[0].settlementDate===referenceDate)
      return {ok:true,alreadySettled:true,number:plan.number};
    if(matching[0].settlementDate && /\d/.test(matching[0].settlementDate))
      throw new Error('Recebimentos: título já possui DT Baixa diferente; conferir manualmente.');
    const cell=candidates[0].cells[titleColumn];
    if(!cell||!await Promise.resolve(click(cell)))
      throw new Error('Recebimentos: clique na linha do mútuo recusado.');
    // Com delay de 200 ms a seleção da grade já muda de cor, porém o
    // Protheus ainda pode processar a seleção do título em segundo plano.
    // Espera APENAS neste ponto crítico, sem tornar cada tecla 1 s mais lenta.
    const selectedUniquely=()=>{
      const selected=Array.from(grid.shadowRoot.querySelectorAll('tbody tr')).filter(isTableRowSelected);
      return selected.length===1&&selected[0]===candidates[0].row;
    };
    if(!await waitForStableCondition(selectedUniquely,3000,90,450,signal))
      throw new Error('Recebimentos: Protheus não estabilizou a seleção única do mútuo.');
    await abortableSleep(300,signal);
    // Ctas a RECEBER tem menu próprio: Outras Ações > Baixas > Baixar.
    // NÃO reutilizar a rota Baixa Manual de Ctas a Pagar/ISS.
    const findOther=()=>one(source,'wa-button',node=>norm(node.getAttribute&&node.getAttribute('caption'))==='outras acoes');
    const findBaixas=()=>one(source,'wa-menu-popup-item',node=>
      norm(node.getAttribute&&node.getAttribute('caption'))==='baixas' &&
      Array.from(node.children||[]).some(child=>
        String(child.tagName||'').toUpperCase()==='WA-MENU-POPUP-ITEM' &&
        norm(child.getAttribute&&child.getAttribute('caption'))==='baixar'));
    const findBaixar=()=>one(source,'wa-menu-popup-item',node=>
      norm(node.getAttribute&&node.getAttribute('caption'))==='baixar' &&
      node.parentElement===findBaixas());
    // A existência de outras opções do menu permite distinguir uma animação
    // de abertura de um clique que não abriu o menu, sem alternar às cegas.
    const isOtherMenuVisible=()=>collectRoots(source).some(root=>{
      try{return Array.from(root.querySelectorAll('wa-menu-popup-item')).some(item=>
        isElementStateActive(item)&&['pesquisar','visualizar','legenda','baixas','compensacao','liquidacao']
          .includes(norm(item.getAttribute&&item.getAttribute('caption'))));}
      catch(_){return false;}
    });
    const modal=()=>one(source,'wa-dialog',node=>{
      const title=norm(node.getAttribute&&node.getAttribute('title'));
      return (title.includes('baixas a receber')||title.includes('baixa de titulo')||title.includes('baixa manual'))&&
        node.hasAttribute&&node.hasAttribute('opened')&&
        !!node.querySelector('wa-combobox[name="cMotBx"]');
    });
    const opened=await openSantanderReceivablesSettlementMenu({
      findOther,findBaixas,findBaixar,isMenuVisible:isOtherMenuVisible,
      canRetryMenu:()=>selectedUniquely()&&!modal(),dialog:modal,
      trustedClick:click,trustedHover:hover,signal,onStatus:opts.onStatus,onLog:opts.onLog,
      wait:(predicate,timeoutMs)=>waitForCondition(predicate,timeoutMs,90,signal)
    });
    if(!opened)throw new Error('Recebimentos: Baixas > Baixar foi acionado, mas a janela de baixa não foi confirmada; confira antes de repetir.');
    // A ficha de Baixas a Receber NÃO usa dDebito (Contas a Pagar).
    // Os nomes AdvPL variam com a tela/ambiente: selecionar por name,
    // label da própria ficha e, por último, pela sequência visual validada.
    const field=(names)=>{
      const dialog=modal();
      if(!dialog)return null;
      for(const name of names){
        const nodes=Array.from(dialog.querySelectorAll('wa-text-input,wa-combobox'))
          .filter(node=>node.getAttribute('name')===name && isElementStateActive(node));
        if(nodes.length===1)return nodes[0];
        if(nodes.length>1)return null;
      }
      return null;
    };
    const financialRole=(role)=>{
      const dialog=modal(); if(!dialog)return null;
      const spec={
        agency:{names:['cAgencia','cAgenc','cAgen','cAg'],regex:/agen(?:cia|c)?/i,label:/^agencia$/},
        account:{names:['cConta','cCta','cNumConta'],regex:/(?:conta|cta)(?!b)/i,label:/^conta$/},
        receiptDate:{names:['dBaixa','dReceb','dRecebe','dRecebimento'],regex:/^(?:dbaix|dreceb)/i,label:/^data receb(?:imento)?$/},
        creditDate:{names:['dCredito','dCred','dDataCredito'],regex:/(?:dcred|credito)/i,label:/^data credito$/}
      }[role];
      if(!spec)return null;
      const controls=Array.from(dialog.querySelectorAll('wa-text-input'))
        .filter(node=>isElementStateActive(node));
      const direct=controls.filter(node=>spec.names.includes(String(node.getAttribute('name')||'')));
      if(direct.length===1)return direct[0];
      if(direct.length>1)return null;
      const byName=controls.filter(node=>spec.regex.test(String(node.getAttribute('name')||'')));
      if(byName.length===1)return byName[0];
      if(byName.length>1)return null;
      const captions=Array.from(dialog.querySelectorAll('wa-text-view,wa-label'))
        .filter(node=>isElementStateActive(node) && spec.label.test(norm(
          node.getAttribute('caption')||node.getAttribute('title')||node.textContent)));
      if(captions.length===1 && typeof captions[0].getBoundingClientRect==='function'){
        const labelRect=captions[0].getBoundingClientRect();
        const aligned=controls.map(node=>({node,rect:node.getBoundingClientRect()}))
          .filter(({rect})=>rect.width>0&&rect.height>0&&rect.left>=labelRect.left &&
            rect.left-labelRect.left<360 && Math.abs((rect.top+rect.bottom-labelRect.top-labelRect.bottom)/2)<13)
          .sort((a,b)=>a.rect.left-b.rect.left);
        if(aligned.length===1)return aligned[0].node;
      }
      // Na Baixa a Receber os campos estão alinhados à esquerda nesta ordem:
      // Banco, Agência, Conta, Data Receb., Data Crédito. Não usar se a
      // geometria não comprovar os quatro controles adjacentes.
      const bank=field(['cBanco']);
      if(!bank || typeof bank.getBoundingClientRect!=='function')return null;
      const base=bank.getBoundingClientRect();
      if(!base.width||!base.height)return null;
      const aligned=controls.filter(node=>node!==bank).map(node=>({node,rect:node.getBoundingClientRect()}))
        .filter(({rect})=>rect.width>0&&rect.height>0&&rect.top>base.top+11&&
          rect.top-base.top<150 && Math.abs(rect.left-base.left)<22)
        .sort((a,b)=>a.rect.top-b.rect.top);
      if(aligned.length<4)return null;
      const four=aligned.slice(0,4), prior=[{rect:base},...four];
      if(!four.every(({rect},i)=>{
        const distance=rect.top-prior[i].rect.top;
        return distance>=16&&distance<=34;
      }))return null;
      return four[{agency:0,account:1,receiptDate:2,creditDate:3}[role]].node;
    };
    const read=(names)=>readIssSettlementFieldValue(field(names));
    const readRole=(role)=>readIssSettlementFieldValue(financialRole(role));
    const reason=()=>field(['cMotBx']);
    const readForm=()=>{
      const dialog=modal();if(!dialog)return null;
      const mot=reason();
      return {prefix:read(['SE1->E1_PREFIXO','E1_PREFIXO']),
        number:read(['SE1->E1_NUM','E1_NUM']),
        type:read(['cTipo','SE1->E1_TIPO','E1_TIPO']),
        customer:read(['SE1->E1_CLIENTE','E1_CLIENTE']),
        reason:mot?readIssFilterComboboxText(mot).toUpperCase():'',
        bank:read(['cBanco']),agency:readRole('agency'),
        account:readRole('account'),
        paymentDate:readRole('receiptDate'),creditDate:readRole('creditDate'),
        paymentValueCents:parseSantanderSettlementFieldCents(read(['nValPgto','nValRec']))};
    };
    const identityOk=(form)=>!!form &&
      String(form.prefix||'').trim().toUpperCase()===plan.model.prefix &&
      String(form.number||'').trim().replace(/^0+(?=\d)/,'')===plan.number &&
      String(form.type||'').trim().toUpperCase()===plan.model.type &&
      (!form.customer||String(form.customer).trim().replace(/^0+(?=\d)/,'')===
        plan.model.customer.replace(/^0+(?=\d)/,'')) &&
      form.paymentValueCents===plan.valueCents;
    if(!identityOk(readForm()))
      throw new Error('Recebimentos: identidade/Valor Pago da janela divergente; Salvar bloqueado.');
    if(!reason()||!setIssFilterComboboxByText(reason(),'NORMAL'))
      throw new Error('Recebimentos: não foi possível definir motivo NORMAL.');
    const bank=field(['cBanco']);
    if(!await confirmIssSettlementBank(bank,{
      signal,onTrustedClick:click,onTrustedText:text,onTrustedKey:key,
      resolveControl:()=>field(['cBanco'])
    }))throw new Error('Recebimentos: banco Santander 033 não confirmado.');
    // Diferentemente de Ctas a Pagar, o Protheus abre esta ficha com a
    // agência/conta padrão de outro banco. É preciso TROCAR e validar ambas.
    for(const [role,target] of [['agency','4268'],['account','13005212']]){
      throwIfAborted(signal);
      const control=financialRole(role);
      if(!control)throw new Error('Recebimentos: campo '+role+' não identificado com segurança; Salvar bloqueado.');
      const current=readRole(role);
      if(current!==target){
        await dispatchIssFilterTextControl(control,target,{
          signal,onTrustedClick:click,onTrustedText:text,onLog:opts.onLog,
          resolveControl:()=>financialRole(role)
        });
      }
      const confirmed=()=>financialRole(role) && readRole(role)===target;
      if(!await waitForStableCondition(confirmed,3000,80,200,signal))
        throw new Error('Recebimentos: '+role+' não corresponde ao Santander; Salvar bloqueado.');
      const active=financialRole(role);
      if(active&&hasIssInputFocus(active) && !await Promise.resolve(key('Tab',active)))
        throw new Error('Recebimentos: '+role+' não foi confirmado com TAB; Salvar bloqueado.');
      if(!await waitForStableCondition(confirmed,3000,80,200,signal))
        throw new Error('Recebimentos: '+role+' mudou após confirmar; Salvar bloqueado.');
      emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SETTLEMENT_FIELD',
        'Campo bancário conferido após a digitação.',{role,value:target});
    }
    for(const [role,label] of [['receiptDate','Data Receb'],['creditDate','Data Crédito']]){
      throwIfAborted(signal);
      const control=financialRole(role);
      if(!control)throw new Error('Recebimentos: '+label+' não encontrado; Salvar bloqueado.');
      if(readRole(role)!==referenceDate){
        await dispatchIssFilterDateControl(control,referenceDate,{
          signal,onTrustedClick:click,onTrustedKey:key,onLog:opts.onLog,
          resolveControl:()=>financialRole(role)});
      }
      if(!await waitForStableCondition(()=>readRole(role)===referenceDate,3000,80,200,signal))
        throw new Error('Recebimentos: '+label+' não confere com o extrato; Salvar bloqueado.');
    }
    const assertForm=()=>{
      const form=readForm();
      if(!identityOk(form)||form.reason!=='NORMAL'||form.bank!=='033'||
          form.agency!=='4268'||form.account.replace(/^0+(?=\d)/,'')!=='13005212'||
          form.paymentDate!==referenceDate||form.creditDate!==referenceDate)
        throw new Error('Recebimentos: baixa NORMAL / banco 033 / agência 4268 / conta 13005212 / datas / valor não conferem; Salvar bloqueado.');
      return form;
    };
    if(!await waitForStableCondition(()=>{try{return !!assertForm();}catch(_){return false;}},
        3500,90,280,signal))assertForm();
    const save=()=>one(modal(),'wa-button',node=>norm(node.getAttribute&&node.getAttribute('caption'))==='salvar');
    if(!save())throw new Error('Recebimentos: botão Salvar da baixa não encontrado.');
    emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SETTLEMENT_READY',
      'Baixa NORMAL conferida imediatamente antes de Salvar.',
      {number:plan.number,valueCents:plan.valueCents,date:referenceDate,reason:'NORMAL',bank:'033'});
    const guard=armIssClickValidation(save(),assertForm);
    let saved=false;
    try{saved=!!await Promise.resolve(click(save()))&&!guard.error();}
    finally{guard.release();}
    if(!saved)throw new Error('Recebimentos: clique Salvar baixa recusado; não repetir sem conferir.');
    const savedAt=Date.now();
    emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SAVE_SENT',
      'Salvar acionado uma vez; aguardando fechar a janela da baixa.',
      {number:plan.number,valueCents:plan.valueCents,date:referenceDate});
    // A grade de Ctas a Receber pode NÃO apresentar a coluna DT Baixa.
    // Confirma o FECHAMENTO real da janela e a existência única do título,
    // sem inventar uma data nem repetir Salvar após uma resposta incerta.
    const closed=await waitForCondition(()=>!modal(),20000,140,signal);
    if(!closed)throw new Error('Recebimentos: Salvar enviado, mas a janela de baixa não fechou; confira antes de repetir.');
    // O usuário pediu cerca de 5 s de estabilização após Salvar.
    await abortableSleep(Math.max(0,5000-(Date.now()-savedAt)),signal);
    if(modal())throw new Error('Recebimentos: janela de baixa reapareceu após Salvar; confira manualmente.');
    const help=one(source,'wa-dialog',node=>node.hasAttribute('opened')&&
      /^(?:help|erro|error|atencao|aviso)(?:\s|:|$)/.test(norm(node.getAttribute('title'))));
    if(help)throw new Error('Recebimentos: Protheus exibiu um aviso após Salvar; confira antes de encerrar.');
    const matches=findSantanderReceivablesMutuoExactMatches(readSantanderReceivablesGridPage(source),plan);
    if(matches.length!==1)
      throw new Error('Recebimentos: após Salvar, título não foi identificado uma única vez; verificar manualmente.');
    const settlementDate=String(matches[0].settlementDate||'').trim();
    if(settlementDate && settlementDate!==referenceDate)
      throw new Error('Recebimentos: título apresenta DT Baixa diferente da conciliação; confira manualmente.');
    if(settlementDate===referenceDate){
      emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_SETTLEMENT_CONFIRMED',
        'Baixa NORMAL comprovada pela DT Baixa na grade.',
        {number:plan.number,valueCents:plan.valueCents,date:referenceDate});
      return {ok:true,settled:true,dateUnverified:false,number:plan.number,date:referenceDate};
    }
    // Sem coluna DT Baixa: registrar explicitamente a falta dessa prova.
    // A etapa seguinte só poderá encerrar se NÃO houver outros recebimentos
    // pendentes e se a mesma linha continuar única na grade filtrada.
    emitDiagnostic(opts.onLog,'SANTANDER_RECEIVABLES_NO_DT_BAIXA',
      'Janela fechou após Salvar e o título persiste; DT Baixa indisponível. Não repetir Salvar.',
      {number:plan.number,valueCents:plan.valueCents,date:referenceDate,waitedMs:Date.now()-savedAt});
    return {ok:true,saveSent:true,dateUnverified:true,number:plan.number,date:referenceDate};
  }

  async function runSantanderPayablesReturnHome(doc,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick,key=opts.onTrustedKey;
    const onStatus=opts.onStatus||(()=>{}),onLog=opts.onLog||(()=>{});
    if(!findIssCorretoraAccountsPayableMarker(source))return {ok:true,alreadyHome:true};
    if(typeof click!=='function'||typeof key!=='function')
      throw new Error('Santander COR: não foi possível sair de Contas a Pagar com segurança.');
    for(let attempt=1;attempt<=4;attempt++){
      throwIfAborted(signal);
      if(!findIssCorretoraAccountsPayableMarker(source))return {ok:true,attempts:attempt-1};
      // Nunca fechar uma janela de baixa com dados pendentes.
      assertIssGridUnblocked(source);
      if(!findIssCorretoraAccountsPayableGrid(source))
        throw new Error('Santander COR: a grade de Contas a Pagar não está visível; feche as janelas antes de continuar.');
      const grid=findIssCorretoraAccountsPayableGrid(source);
      const target=grid && grid.shadowRoot && grid.shadowRoot.querySelector('tbody tr td, thead th');
      if(target){
        if(!await Promise.resolve(click(target)))throw new Error('Santander COR: não foi possível ativar a grade de Contas a Pagar antes de ESC.');
        await abortableSleep(120,signal);
      }
      onStatus('SANTANDER COR — saindo de Contas a Pagar ('+attempt+'/4)...');
      if(!await Promise.resolve(key('Escape')))throw new Error('Santander COR: ESC recusado em Contas a Pagar.');
      const returned=await waitForCondition(()=>!findIssCorretoraAccountsPayableMarker(source),4500,130,signal);
      emitDiagnostic(onLog,'SANTANDER_PAYABLES_RETURN_HOME','Retorno de Contas a Pagar verificado.',
        {attempt,returned});
      if(returned)return {ok:true,attempts:attempt};
    }
    throw new Error('Santander COR: Contas a Pagar permaneceu aberto; confira a tela antes de continuar.');
  }

  async function runSantanderReceivablesNavigation(doc,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick,key=opts.onTrustedKey;
    const onLog=opts.onLog||(()=>{}),onStatus=opts.onStatus||(()=>{});
    if(typeof click!=='function'||typeof key!=='function')throw new Error('Santander COR: comandos confiáveis indisponíveis em Contas a Receber.');
    const getReady=()=>getSantanderReceivablesNavigationReadiness(source);
    if(getReady().ready)return {ok:true,alreadyOpen:true};
    await runSantanderBankReturnHome(source,options);
    // Se a etapa anterior foi Contas a Pagar, fechar somente a rotina (nenhum titulo).
    await runSantanderPayablesReturnHome(source,options);
    await waitForCondition(()=>!!findSantanderReceivablesOption(source)||
      !!findIssCorretoraUpdatesButton(source)||getReady().ready,8000,130,signal);
    if(getReady().ready)return {ok:true,alreadyOpen:true};
    let option=findSantanderReceivablesOption(source);
    if(!option){
      const updates=findIssCorretoraUpdatesButton(source);
      if(updates){
        if(!await Promise.resolve(click(updates)))throw new Error('Santander COR: menu Atualizações recusado.');
        await waitForCondition(()=>!!findSantanderReceivablesOption(source)||getReady().ready,7500,120,signal);
        option=findSantanderReceivablesOption(source);
      }
    }
    if(getReady().ready)return {ok:true,alreadyOpen:true};
    if(!option)throw new Error('Santander COR: Funções Ctas a Rec não localizado na página inicial.');
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(signal);
      if(getReady().ready)break;
      // Readquirir o menu a cada tentativa: cliques nunca usam o DOM antigo.
      const current=findSantanderReceivablesOption(source);
      if(!current){
        // Saiu do menu: a rotina pode estar carregando. NAO clicar novamente.
        await waitForCondition(()=>getReady().ready,25000,200,signal);
        break;
      }
      onStatus('SANTANDER COR — abrindo Funções Ctas a Rec ('+attempt+'/3)...');
      emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_NAV_ATTEMPT',
        'Acessando a rotina; clique somente com o menu inicial presente.',{attempt});
      await Promise.resolve(click(current));
      if(await waitForCondition(()=>getReady().ready,attempt<3?2000:30000,150,signal))break;
      const state=getReady(),homeVisible=!!findSantanderReceivablesOption(source);
      emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_NAV_WAIT',
        'Aguardou a rotina abrir; conferindo se faltou a grade ou se o clique nao navegou.',
        {attempt,...state,homeVisible});
      if(state.browse||state.grid||!homeVisible){
        // A tela entrou em transicao; esperar sem repetir o clique.
        await waitForCondition(()=>getReady().ready,20000,180,signal);
        break;
      }
      if(attempt<3){
        // Retry APENAS quando a home continua visivel, sem tela intermediaria.
        const stillHome=await waitForStableCondition(()=>{
          const now=getReady();
          return !now.browse&&!now.grid&&!!findSantanderReceivablesOption(source);
        },2500,120,450,signal);
        if(!stillHome){
          await waitForCondition(()=>getReady().ready,20000,180,signal);
          break;
        }
        onStatus('SANTANDER COR — menu permaneceu na página inicial; tentando abrir Ctas a Rec novamente...');
      }
    }
    const ready=getReady();
    if(!ready.ready){
      emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_NOT_READY',
        'Falha de abertura com estado detalhado para identificar menu/grade vazia.',
        {...ready,homeVisible:!!findSantanderReceivablesOption(source)});
      throw new Error('Santander COR: Contas a Receber não confirmou a abertura (menu='+
        (!!findSantanderReceivablesOption(source)?'sim':'não')+', ficha='+
        (ready.browse?'sim':'não')+', grade='+
        (ready.grid?'sim':ready.empty?'sem registros':'não')+', filtro='+(ready.filter?'sim':'não')+').');
    }
    emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_READY',
      'Funções Ctas a Rec aberta; grade ou estado vazio e filtro confirmados.',ready);
    return {ok:true,alreadyOpen:false,empty:ready.empty};
  }

  async function runSantanderReceivablesReturnHome(doc,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick,key=opts.onTrustedKey;
    const onStatus=opts.onStatus||(()=>{}),onLog=opts.onLog||(()=>{});
    if(typeof click!=='function'||typeof key!=='function')
      throw new Error('Santander COR: não foi possível emitir ESC confiável em Contas a Receber.');
    for(let attempt=1;attempt<=4;attempt++){
      throwIfAborted(signal);
      const browse=findSantanderReceivablesBrowseButton(source);
      if(!browse)return {ok:true,attempts:attempt-1};
      const grid=findSantanderReceivablesGrid(source);
      const first=grid&&grid.shadowRoot&&grid.shadowRoot.querySelector('tbody tr td, thead th');
      if(first){
        if(!await Promise.resolve(click(first)))throw new Error('Santander COR: grade de Contas a Receber não ativou antes de ESC.');
        await abortableSleep(120,signal);
      } else if (isSantanderReceivablesEmptyFilterState(source)) {
        // Sem linhas, a grade deixa de existir. Posiciona o foco no botão
        // nativo da propria rotina SEM abrir o menu, antes do ESC.
        const anchor=getNativeActionTarget(browse);
        if(anchor && typeof anchor.focus==='function') {
          try { anchor.focus({preventScroll:true}); } catch (_) { try { anchor.focus(); } catch (_) {} }
          await abortableSleep(120,signal);
        }
      }
      onStatus('SANTANDER COR — saindo de Contas a Receber ('+attempt+'/4)...');
      if(!await Promise.resolve(key('Escape')))throw new Error('Santander COR: ESC não confirmado no Ctas a Receber.');
      const changed=await waitForCondition(()=>!findSantanderReceivablesBrowseButton(source),4500,110,signal);
      emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_RETURN_HOME',
        'Verificando retorno ao menu principal após ESC.',{attempt,changed});
      if(changed)return {ok:true,attempts:attempt};
    }
    throw new Error('Santander COR: Contas a Receber permaneceu aberto; volte à tela inicial manualmente.');
  }

  async function openSantanderReceivablesInclude(doc,options) {
    const source=doc||document,opts=options||{},signal=opts.signal,click=opts.onTrustedClick;
    const onLog=opts.onLog||(()=>{}),onStatus=opts.onStatus||(()=>{});
    throwIfAborted(signal);
    if(findSantanderReceivablesIncludeDialog(source))throw new Error('Santander COR: já existe ficha Incluir aberta; confira antes de continuar.');
    if(typeof click!=='function')throw new Error('Santander COR: clique confiável indisponível.');
    const browse=()=>findSantanderReceivablesBrowseButton(source);
    const dialog=()=>findSantanderReceivablesIncludeDialog(source);
    const visibleItems=()=>[...new Set(collectRoots(source).flatMap(root=>{
      try{return Array.from(root.querySelectorAll('wa-menu-popup-item')).filter(isElementStateActive);}catch(_){return [];}
    }))];
    const findIncluir=()=>chooseIssReadyControl(listIssActiveNodes(source,node=>
      String(node.tagName||'').toUpperCase()==='WA-MENU-POPUP-ITEM'&&
      normalizeSantanderBankProtheusCaption(node.getAttribute&&node.getAttribute('caption'))==='incluir'));
    const diagnostic=(phase)=>{
      const inspection=inspectSantanderReceivablesIncludeForm(source);
      emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_INCLUDE_DIAGNOSTIC','Estado do menu/ficha Incluir após as tentativas.',
        {phase,browse:!!browse(),dialogDetected:!!dialog(),candidateCount:inspection.candidateCount,prefixCount:inspection.prefixCount,
          diagnostics:inspection.diagnostics,items:visibleItems().slice(0,20).map(n=>({id:n.id,caption:String(n.getAttribute('caption')||'').slice(0,160),ready:isIssControlReady(n)}))});
    };
    if(hasSantanderBankBlockingAlert(source))throw new Error('Santander COR: aviso do Protheus impede abrir Incluir.');
    // Botão de menu pode ser repetido só enquanto não houver popup/ficha.
    // Um popup em animação deve ser aguardado, sem alternar aberto/fechado.
    const menuReady=await performVerifiedAction(source,{
      label:'CONTAS A RECEBER — abrir menu Ctas a Receber',findTarget:()=>browse(),
      execute:async target=>{
        if(hasSantanderBankBlockingAlert(source))throw new Error('Santander COR: aviso aberto antes do clique no menu.');
        if(findIncluir()||dialog())return false;
        if(visibleItems().length)return false;
        return browse()===target&&!!await Promise.resolve(click(target));
      },
      isSuccess:()=>!!findIncluir()||!!dialog(),
      inspectRetryState:()=>hasSantanderBankBlockingAlert(source)?{state:'failed',message:'Santander COR: aviso aberto; tentativas interrompidas.'}:
        {state:visibleItems().length||!browse()?'processing':'previous'},
      retryPolicy:VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,maxAttempts:3,
      effectTimeoutMs:2000,retryDelayMs:0,processingTimeoutMs:10000,effectPollMs:100,signal,onLog,onStatus
    });
    if(!menuReady){diagnostic('menu');throw new Error('Santander COR: opção Incluir não ficou disponível após 3 tentativas verificadas no menu Ctas a Receber.');}
    // Alguns botões principais podem abrir a ficha diretamente.
    if(dialog()){emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_INCLUDE_SENT','Ficha Incluir aberta pelo botão principal; nenhum clique adicional.',{dialogDetected:true});return {ok:true,includeClicked:false,dialogDetected:true,saved:false};}
    const opened=await performVerifiedAction(source,{
      label:'CONTAS A RECEBER — Incluir',findTarget:()=>findIncluir(),
      execute:async target=>{
        if(hasSantanderBankBlockingAlert(source))throw new Error('Santander COR: aviso aberto antes de Incluir.');
        if(findIncluir()!==target||dialog())return false;
        let notSent=false;
        const accepted=await Promise.resolve(click(target,{onPreDispatchBlocked:()=>{notSent=true;}}));
        if(!accepted&&!notSent)throw new Error('Santander COR: clique Incluir sem confirmação de envio; confira a tela antes de repetir.');
        return !!accepted;
      },
      isSuccess:()=>!!dialog(),retryPolicy:VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,
      maxAttempts:3,retryDelayMs:2000,effectTimeoutMs:10000,effectPollMs:120,processingTimeoutMs:0,
      signal,onLog,onStatus
    });
    if(!opened){diagnostic('ficha');throw new Error('Santander COR: Incluir acionado, mas a ficha com os campos E1_* não abriu. Nenhum clique será repetido com resultado incerto.');}
    emitDiagnostic(onLog,'SANTANDER_RECEIVABLES_INCLUDE_SENT','Ficha Incluir identificada pelos campos da operação; sem salvar.',{dialogDetected:true});
    return {ok:true,includeClicked:true,dialogDetected:true,saved:false};
  }

  // Santander e Protheus: o valor EXATO em centavos é a chave principal.
  // Nomes são usados somente quando existem vários títulos de mesmo valor.
  // A correspondência é 1:1 mesmo se o banco tiver pagamentos repetidos.
  function normalizeSantanderCorName(value) {
    return String(value == null ? '' : value).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  }

  function scoreSantanderCorName(bankName, protheusName) {
    const excluded = new Set(['LTDA', 'EIRELI', 'ME', 'MEI', 'SA', 'S', 'A', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'E', 'EPP']);
    const a = normalizeSantanderCorName(bankName);
    const b = normalizeSantanderCorName(protheusName);
    if (!a || !b) return 0;
    if (a === b) return 1000;
    if (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))) return 920;
    const words = (x) => [...new Set(x.split(' ').filter((part) => part && !excluded.has(part) && !/^\d+$/.test(part)))];
    const ta = words(a);
    const tb = words(b);
    if (!ta.length || !tb.length) return 0;
    const bs = new Set(tb);
    const common = ta.filter((word) => bs.has(word)).length;
    if (!common) return 0;
    // Cada nome só desempata valores repetidos, nunca autoriza valor diferente.
    return Math.round(400 * common / Math.min(ta.length, tb.length) +
      350 * common / (ta.length + tb.length - common) +
      (ta[0] === tb[0] ? 100 : 0));
  }

  function correlateSantanderCorPayments(report, protheusRecords) {
    const source = validateSantanderPaymentsReport(report);
    const titles = Array.isArray(protheusRecords) ? protheusRecords : [];
    const usedIdentities = new Set();
    for (const title of titles) {
      if (!title || !title.identity || usedIdentities.has(title.identity) ||
          !Number.isSafeInteger(title.titleValueCents) || title.titleValueCents < 0)
        throw new Error('Santander COR: título duplicado ou inválido na grade. Correlação interrompida.');
      usedIdentities.add(title.identity);
    }
    const banksByValue = new Map();
    const titlesByValue = new Map();
    source.rows.forEach((row, index) => {
      const arr = banksByValue.get(row.valueCents) || [];
      arr.push(index); banksByValue.set(row.valueCents, arr);
    });
    titles.forEach((title, index) => {
      const arr = titlesByValue.get(title.titleValueCents) || [];
      arr.push(index); titlesByValue.set(title.titleValueCents, arr);
    });

    const bankResults = source.rows.map((payment) => ({ payment, status: 'NOT_FOUND', titleIdentity: '', method: '' }));
    const titleResults = titles.map((title) => ({ title, status: 'NO_MATCH', shouldSettle: false,
      payment: null, method: '', nameScore: 0, candidateBankCount: 0 }));
    const isAlreadyPaid = (title) => /^\d{2}\/\d{2}\/\d{4}$/.test(String(title.settlementDate || '').trim());
    const matchedBank = new Set();
    const matchedTitle = new Set();
    const ambiguousBank = new Set();
    const ambiguousTitle = new Set();
    const score = (bi, ti) => scoreSantanderCorName(source.rows[bi].beneficiary, titles[ti].supplierName);

    function assign(bi, ti, method, nameScore) {
      if (matchedBank.has(bi) || matchedTitle.has(ti) || source.rows[bi].valueCents !== titles[ti].titleValueCents)
        throw new Error('Santander COR: tentativa de associação duplicada ou com valor diferente.');
      matchedBank.add(bi); matchedTitle.add(ti);
      const settled = isAlreadyPaid(titles[ti]);
      titleResults[ti] = { title: titles[ti], status: settled ? 'ALREADY_PAID' : 'MATCH',
        shouldSettle: !settled, payment: source.rows[bi], method, nameScore: nameScore || 0, candidateBankCount: 1 };
      bankResults[bi] = { payment: source.rows[bi], status: settled ? 'ALREADY_PAID' : 'MATCH',
        titleIdentity: titles[ti].identity, method };
    }

    // Agrupos de valores isolados: uma linha do banco nunca consome mais de um título.
    const allValues = new Set([...banksByValue.keys(), ...titlesByValue.keys()]);
    for (const value of allValues) {
      let b = [...(banksByValue.get(value) || [])];
      let t = [...(titlesByValue.get(value) || [])];
      if (!b.length || !t.length) continue;

      // Havendo títulos extras de mesmo valor, use nomes apenas quando
      // o melhor parceiro for único nos dois sentidos; senão sinalize para revisão.
      if (t.length > b.length) {
        while (b.length && t.length > b.length) {
          const options = [];
          for (const bi of b) {
            const scores = t.map((ti) => ({ ti, score: score(bi, ti) }));
            const max = Math.max(...scores.map((entry) => entry.score));
            const best = scores.filter((entry) => entry.score === max);
            if (max < 500 || best.length !== 1) continue;
            const ti = best[0].ti;
            const competing = b.map((other) => score(other, ti));
            if (competing.filter((otherScore) => otherScore === max).length !== 1 || Math.max(...competing) > max) continue;
            options.push({ bi, ti, score: max });
          }
          if (!options.length) break;
          options.sort((x,y) => y.score - x.score || x.bi - y.bi || x.ti - y.ti);
          const selected = options[0];
          assign(selected.bi, selected.ti, 'VALOR + FORNECEDOR', selected.score);
          b = b.filter((bi) => bi !== selected.bi);
          t = t.filter((ti) => ti !== selected.ti);
        }
      }

      if (!b.length || !t.length) continue;
      if (t.length > b.length) {
        for (const bi of b) ambiguousBank.add(bi);
        for (const ti of t) ambiguousTitle.add(ti);
        continue;
      }

      // Cada título restante tem cobertura por um pagamento de mesmo valor.
      // A seleção de todos os títulos é segura mesmo com nomes diferentes.
      while (t.length && b.length) {
        let best = null;
        if (t.length > 1) {
          for (const bi of b) for (const ti of t) {
            const points = score(bi, ti);
            if (!best || points > best.points ||
                (points === best.points && (bi < best.bi || (bi === best.bi && ti < best.ti))))
              best = { bi, ti, points };
          }
        }
        // Um único título do valor: nome NÃO participa da escolha.
        const bi = best ? best.bi : b[0];
        const ti = best ? best.ti : t[0];
        const points = best ? best.points : 0;
        assign(bi, ti, t.length > 1 && points > 0 ? 'VALOR + FORNECEDOR' :
          (b.length === 1 && t.length === 1 ? 'VALOR EXATO' : 'VALOR EXATO (GRUPO)'), points);
        b = b.filter((index) => index !== bi);
        t = t.filter((index) => index !== ti);
      }
    }

    for (const bi of ambiguousBank) {
      if (!matchedBank.has(bi)) bankResults[bi].status = 'REVIEW';
    }
    for (const ti of ambiguousTitle) {
      if (!matchedTitle.has(ti)) {
        titleResults[ti].status = 'REVIEW';
        titleResults[ti].candidateBankCount = ambiguousBank.size;
      }
    }
    const matched = titleResults.filter((item) => item.status === 'MATCH' || item.status === 'ALREADY_PAID');
    const pending = matched.filter((item) => item.shouldSettle);
    const alreadyPaid = matched.filter((item) => item.status === 'ALREADY_PAID');
    const bankReview = bankResults.filter((item) => item.status === 'REVIEW');
    const bankNotFound = bankResults.filter((item) => item.status === 'NOT_FOUND');
    const sum = (array, getCents) => array.reduce((total, item) => total + getCents(item), 0);
    const summary = {
      bankCount: source.rows.length,
      bankTotalCents: source.totalCents,
      matchedCount: matched.length,
      matchedCents: sum(matched, (item) => item.payment.valueCents),
      pendingCount: pending.length,
      pendingCents: sum(pending, (item) => item.payment.valueCents),
      alreadyPaidCount: alreadyPaid.length,
      alreadyPaidCents: sum(alreadyPaid, (item) => item.payment.valueCents),
      reviewBankCount: bankReview.length,
      reviewBankCents: sum(bankReview, (item) => item.payment.valueCents),
      bankNotFoundCount: bankNotFound.length,
      bankNotFoundCents: sum(bankNotFound, (item) => item.payment.valueCents),
      protheusCount: titles.length,
      protheusUnmatchedCount: titleResults.filter((item) => item.status === 'NO_MATCH').length,
      protheusReviewCount: titleResults.filter((item) => item.status === 'REVIEW').length
    };
    if (summary.matchedCents + summary.reviewBankCents + summary.bankNotFoundCents !== source.totalCents)
      throw new Error('Santander COR: conferência das somas não fechou.');
    return { titleResults, bankResults, summary };
  }


  // A decisão "Baixar títulos" usa EXCLUSIVAMENTE os vínculos 1:1 confirmados
  // na conferência; valores iguais são pagamentos distintos, não combinações.
  function planSantanderCorSettlementBatch(report, correlation) {
    const source = validateSantanderPaymentsReport(report);
    if (!correlation || !Array.isArray(correlation.titleResults) ||
        !Array.isArray(correlation.bankResults) || !correlation.summary)
      throw new Error('Santander COR: correlação ausente; nenhuma baixa autorizada.');
    const bankByRow = new Map();
    for (const payment of source.rows) {
      if (bankByRow.has(payment.rowNumber))
        throw new Error('Santander COR: duas transações na mesma linha do Excel; baixa bloqueada.');
      bankByRow.set(payment.rowNumber, payment);
    }
    const usedBankRows = new Set();
    const usedTitles = new Set();
    const pending = [];
    const alreadyPaid = [];
    for (const item of correlation.titleResults) {
      if (!item || !item.title || !item.title.identity || usedTitles.has(item.title.identity))
        throw new Error('Santander COR: títulos repetidos ou ausentes na correlação; baixa bloqueada.');
      usedTitles.add(item.title.identity);
      if (!['MATCH','ALREADY_PAID','REVIEW','NO_MATCH'].includes(item.status))
        throw new Error('Santander COR: situação de título inesperada; baixa bloqueada.');
      if (!['MATCH','ALREADY_PAID'].includes(item.status)) {
        if (item.payment || item.shouldSettle === true)
          throw new Error('Santander COR: título não conciliado marcado indevidamente para baixa.');
        continue;
      }
      const bank = item.payment && bankByRow.get(item.payment.rowNumber);
      const title = item.title;
      if (!bank || usedBankRows.has(bank.rowNumber) ||
          bank.valueCents !== item.payment.valueCents ||
          bank.beneficiary !== item.payment.beneficiary ||
          title.titleValueCents !== bank.valueCents ||
          title.actualDueDate !== source.paymentDate ||
          title.nature === '20505' ||
          !Number.isSafeInteger(title.titleValueCents) || title.titleValueCents <= 0)
        throw new Error('Santander COR: valor, data, natureza ou vínculo divergente; nenhuma baixa autorizada.');
      const bankMatch = correlation.bankResults.find((entry) => entry &&
        entry.payment && entry.payment.rowNumber === bank.rowNumber);
      if (!bankMatch || bankMatch.titleIdentity !== title.identity || bankMatch.status !== item.status)
        throw new Error('Santander COR: vínculo banco/título inconsistente; nenhuma baixa autorizada.');
      usedBankRows.add(bank.rowNumber);
      const date = String(title.settlementDate || '').trim();
      if (date.replace(/[\s/]/g, '') !== '' && !/^\d{2}\/\d{2}\/\d{4}$/.test(date))
        throw new Error('Santander COR: data de baixa ilegível no título ' + title.identity + '.');
      const wasPaid = /^\d{2}\/\d{2}\/\d{4}$/.test(date);
      if (wasPaid !== (item.status === 'ALREADY_PAID') || item.shouldSettle !== !wasPaid)
        throw new Error('Santander COR: situação do título mudou; nova conferência necessária.');
      const record = { ...title, shouldSettle: !wasPaid, santanderPayment: { ...bank } };
      (wasPaid ? alreadyPaid : pending).push(record);
    }
    if (correlation.bankResults.length !== source.rows.length ||
        correlation.summary.pendingCount !== pending.length ||
        correlation.summary.alreadyPaidCount !== alreadyPaid.length ||
        correlation.summary.bankCount !== source.rows.length)
      throw new Error('Santander COR: quantidade do banco não confere com os títulos; baixa bloqueada.');
    const totalCents = pending.reduce((total, record) => total + record.titleValueCents, 0);
    if (!Number.isSafeInteger(totalCents) || totalCents !== correlation.summary.pendingCents ||
        alreadyPaid.reduce((total, record) => total + record.titleValueCents, 0) !== correlation.summary.alreadyPaidCents)
      throw new Error('Santander COR: valor total divergente; nenhuma baixa autorizada.');
    return { pending, alreadyPaid, totalCents,
      bankNotFoundCount: correlation.summary.bankNotFoundCount,
      bankReviewCount: correlation.summary.reviewBankCount,
      paymentDate: source.paymentDate };
  }


  // A conferência permite incluir/excluir títulos manualmente. A escolha do
  // usuário é EXPLÍCITA e registrada; nunca é transformada em vínculo bancário
  // fictício. Todos os títulos são revalidados antes de Salvar no Protheus.
  function planSantanderCorManualSettlementBatch(report, correlation, overrides, adjustments) {
    const base = planSantanderCorSettlementBatch(report, correlation);
    const source = validateSantanderPaymentsReport(report);
    const chosen = overrides == null ? {} : overrides;
    const extras = adjustments == null ? {} : adjustments;
    if (typeof chosen !== 'object' || Array.isArray(chosen))
      throw new Error('Santander COR: seleção manual inválida.');
    if (typeof extras !== 'object' || Array.isArray(extras))
      throw new Error('Santander COR: ajustes de multa/desconto inválidos.');
    const identities = new Set(correlation.titleResults.map((entry) => entry.title.identity));
    for (const identity of Object.keys(extras)) {
      const entry = extras[identity];
      if (!identities.has(identity) || !entry ||
          !Number.isSafeInteger(entry.fineCents) || entry.fineCents < 0 ||
          !Number.isSafeInteger(entry.discountCents) || entry.discountCents < 0 ||
          (!entry.fineCents && !entry.discountCents) || chosen[identity] !== true)
        throw new Error('Santander COR: multa/desconto sem seleção SIM manual válida.');
    }
    for (const identity of Object.keys(chosen)) {
      if (!identities.has(identity) || typeof chosen[identity] !== 'boolean')
        throw new Error('Santander COR: seleção manual desconhecida ou inválida.');
    }
    const automatic = new Map(base.pending.map((entry) => [entry.identity, entry]));
    const pending = [];
    let manualCount = 0, manualCents = 0, excludedCount = 0, excludedCents = 0;
    const isPaid = (value) => /^\d{2}\/\d{2}\/\d{4}$/.test(String(value || '').trim());
    for (const item of correlation.titleResults) {
      const title = item.title;
      const hasOverride = Object.prototype.hasOwnProperty.call(chosen, title.identity);
      // Uma baixa já registrada na MESMA data do Santander é definitiva para
      // esta conciliação: o usuário não pode alterá-la nem manualmente.
      // Não se aplica a datas anteriores, que podem indicar baixa parcial.
      if (String(title.settlementDate || '').trim() === source.paymentDate && hasOverride)
        throw new Error('Santander COR: título com DT Baixa igual ao dia do extrato (data conciliada) está travado em NÃO.');
      // DT Baixa pode indicar baixa PARCIAL anterior. Nunca repetir por padrão:
      // somente a seleção manual explícita SIM autoriza uma nova baixa.
      const enabled = hasOverride ? chosen[title.identity] : item.status === 'MATCH';
      if (item.status === 'ALREADY_PAID' && !enabled) continue;
      if (!enabled) {
        if (item.status === 'MATCH') { excludedCount++; excludedCents += title.titleValueCents; }
        continue;
      }
      if (item.status === 'MATCH') {
        const match = automatic.get(title.identity);
        if (!match) throw new Error('Santander COR: vínculo automático indisponível; baixa bloqueada.');
        if (extras[title.identity]) {
          // Ajustar um valor originalmente vinculado passa a ser ato manual;
          // não atribuir o novo valor líquido ao pagamento bancário original.
          manualCount++; manualCents += title.titleValueCents;
          pending.push({ ...match, manualOverride: true,
            manualAdjustment: { ...extras[title.identity] }, santanderPayment: null });
        } else pending.push(match);
        continue;
      }
      // Forçar SIM não inventa uma linha do Santander. É uma exceção explícita:
      // a rotina baixa o valor original do título (não um valor bancário arbitrário).
      const date = String(title.settlementDate || '').trim();
      if (date.replace(/[\s/]/g, '') !== '' && !isPaid(date))
        throw new Error('Santander COR: DT Baixa ilegível para ' + title.identity + '.');
      if (title.actualDueDate !== source.paymentDate || title.nature === '20505' ||
          !Number.isSafeInteger(title.titleValueCents) || title.titleValueCents <= 0)
        throw new Error('Santander COR: título manual tem data, natureza ISS ou valor inválido.');
      // Uma data anterior igual à data do extrato não permitiria distinguir
      // uma baixa nova de uma baixa antiga. Interrompa ANTES de Salvar.
      if (isPaid(date) && date === source.paymentDate)
        throw new Error('Santander COR: título com DT Baixa igual ao dia do extrato; não é possível confirmar uma segunda baixa com segurança.');
      manualCount++; manualCents += title.titleValueCents;
      pending.push({ ...title, shouldSettle: true, manualOverride: true,
        allowPriorSettlement: isPaid(date), previousSettlementDate: isPaid(date) ? date : '',
        manualAdjustment: extras[title.identity] ? { ...extras[title.identity] } : null,
        santanderPayment: extras[title.identity] ? null :
          item.status === 'ALREADY_PAID' && item.payment ? { ...item.payment } : null });
    }
    const uniqueTitles = new Set(pending.map((entry) => entry.identity));
    if (uniqueTitles.size !== pending.length)
      throw new Error('Santander COR: título duplicado na seleção manual.');
    const totalCents = pending.reduce((total, item) => total + item.titleValueCents, 0);
    if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(manualCents))
      throw new Error('Santander COR: total inválido na seleção manual.');
    const priorSettlements = pending.filter((entry) => entry.allowPriorSettlement === true);
    const allowedIds = new Set(priorSettlements.map((entry) => entry.identity));
    const alreadyPaid = base.alreadyPaid.filter((entry) => !allowedIds.has(entry.identity));
    const totalFineCents = pending.reduce((sum, entry) => sum + (entry.manualAdjustment ? entry.manualAdjustment.fineCents : 0), 0);
    const totalDiscountCents = pending.reduce((sum, entry) => sum + (entry.manualAdjustment ? entry.manualAdjustment.discountCents : 0), 0);
    return { ...base, pending, alreadyPaid, priorSettlements, totalCents, manualCount, manualCents,
      totalFineCents, totalDiscountCents, excludedCount, excludedCents,
      overrides: { ...chosen }, adjustments: { ...extras } };
  }

  function normalizeSoomarHistory(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  function getSoomarPeriodInfo(date) {
    const source = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const year = source.getFullYear();
    const month = source.getMonth() + 1;
    const mm = String(month).padStart(2, '0');
    return {
      year,
      month,
      period: String(year) + mm,
      dateText: '01/' + mm + '/' + String(year),
      receiptNumber: String(year) + mm + '01'
    };
  }

  function decodeJorgePdfBase64(base64) {
    const text = String(base64 || '').replace(/\s+/g, '');
    if (!text) throw new Error('Reembolso Plano Jorge: PDF vazio ou inválido.');
    if (typeof atob === 'function') return atob(text);
    if (typeof Buffer !== 'undefined') return Buffer.from(text, 'base64').toString('latin1');
    throw new Error('Reembolso Plano Jorge: ambiente sem suporte para decodificar o PDF.');
  }

  function getJorgePdfObject(pdfText, objectNumber) {
    const pattern = new RegExp('(?:^|[\\r\\n])' + String(objectNumber) + '\\s+0\\s+obj\\b([\\s\\S]*?)endobj');
    const match = pattern.exec(pdfText);
    return match ? match[1] : '';
  }

  function getJorgePdfStream(objectText) {
    const match = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(String(objectText || ''));
    return match ? match[1] : '';
  }

  function decodeJorgePdfUnicodeHex(hex) {
    const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
    if (!clean || clean.length % 4 !== 0) return '';
    let output = '';
    for (let index = 0; index < clean.length; index += 4) {
      output += String.fromCharCode(parseInt(clean.slice(index, index + 4), 16));
    }
    return output;
  }

  function parseJorgePdfCMap(cmapText) {
    const mapping = new Map();
    const regex = /<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]{4,})>/g;
    let match;
    while ((match = regex.exec(String(cmapText || '')))) {
      mapping.set(match[1].toLowerCase(), decodeJorgePdfUnicodeHex(match[2]));
    }
    return mapping;
  }

  function decodeJorgePdfTextHex(hex, mapping) {
    const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
    if (!clean || clean.length % 4 !== 0) return '';
    let output = '';
    for (let index = 0; index < clean.length; index += 4) {
      const code = clean.slice(index, index + 4).toLowerCase();
      output += mapping && mapping.has(code) ? mapping.get(code) : '';
    }
    return output;
  }

  function extractJorgePdfText(base64) {
    const pdfText = decodeJorgePdfBase64(base64);
    const fontObjectRefs = {};
    const fontRefRegex = /\/(F\d+)\s+(\d+)\s+0\s+R/g;
    let match;
    while ((match = fontRefRegex.exec(pdfText))) {
      if (!fontObjectRefs[match[1]]) fontObjectRefs[match[1]] = Number(match[2]);
    }

    const fontMaps = {};
    for (const alias of Object.keys(fontObjectRefs)) {
      const fontObject = getJorgePdfObject(pdfText, fontObjectRefs[alias]);
      const toUnicode = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(fontObject);
      if (!toUnicode) continue;
      const cmapObject = getJorgePdfObject(pdfText, Number(toUnicode[1]));
      fontMaps[alias] = parseJorgePdfCMap(getJorgePdfStream(cmapObject));
    }

    const contentRefs = [];
    const seen = new Set();
    const contentsRegex = /\/Contents\s+(\d+)\s+0\s+R/g;
    while ((match = contentsRegex.exec(pdfText))) {
      const ref = Number(match[1]);
      if (!seen.has(ref)) {
        seen.add(ref);
        contentRefs.push(ref);
      }
    }
    if (!contentRefs.length) throw new Error('Reembolso Plano Jorge: não foi possível localizar o conteúdo textual do PDF.');

    const lines = [];
    for (const ref of contentRefs) {
      const contentObject = getJorgePdfObject(pdfText, ref);
      if (/\/FlateDecode\b/.test(contentObject)) {
        throw new Error('Reembolso Plano Jorge: o PDF usa compressão textual não suportada por esta versão.');
      }
      const stream = getJorgePdfStream(contentObject);
      let currentFont = '';
      const tokenRegex = /\/(F\d+)\s+[-\d.]+\s+Tf|<([0-9A-Fa-f]+)>\s*Tj/g;
      let token;
      while ((token = tokenRegex.exec(stream))) {
        if (token[1]) {
          currentFont = token[1];
          continue;
        }
        if (!token[2]) continue;
        const decoded = decodeJorgePdfTextHex(token[2], fontMaps[currentFont]);
        if (decoded) lines.push(decoded);
      }
    }
    return lines.join('\n');
  }

  function extractJorgeReimbursementFromPdfBase64(base64, expectedPeriod) {
    const period = String(expectedPeriod || '').trim();
    if (!/^\d{6}$/.test(period)) throw new Error('Reembolso Plano Jorge: período inválido.');
    const text = extractJorgePdfText(base64).replace(/\u00a0/g, ' ');
    const normalized = text.replace(/[ \t]+/g, ' ').replace(/\r/g, '');
    const dateMatch = /data do pagamento\s+(\d{2}\/\d{2}\/\d{4})/i.exec(normalized);
    const valueMatch = /valor do pagamento\s+R\$\s*([\d.]+,\d{2})/i.exec(normalized);
    if (!dateMatch) throw new Error('Reembolso Plano Jorge: campo "data do pagamento" não encontrado no PDF.');
    if (!valueMatch) throw new Error('Reembolso Plano Jorge: campo "valor do pagamento" não encontrado no PDF.');

    const paymentDate = dateMatch[1];
    const dateParts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(paymentDate);
    const actualPeriod = dateParts[3] + dateParts[2];
    if (actualPeriod !== period) {
      throw new Error('Reembolso Plano Jorge: a data do pagamento (' + paymentDate + ') diverge do período esperado ' + period + '.');
    }

    const numeric = valueMatch[1].replace(/\./g, '').replace(',', '.');
    const valueCents = Math.round(Number(numeric) * 100);
    if (!Number.isFinite(valueCents) || valueCents <= 0) {
      throw new Error('Reembolso Plano Jorge: valor do pagamento inválido no PDF.');
    }
    return { paymentDate, valueCents, period, extractedText: text };
  }

  function extractIssGuideNumberFromText(rawText) {
    const text = String(rawText == null ? '' : rawText).replace(/\u00a0/g, ' ');
    const documentMatch = /Documento\s+No\.?[ \t]*([0-9. \t]+)/i.exec(text);
    let documentGuideNumber = '';
    if (documentMatch) {
      const digits = String(documentMatch[1] || '').replace(/\D/g, '');
      if (digits.length >= 8) documentGuideNumber = digits.slice(-8);
    }

    let lowerSequenceGuideNumber = '';
    const sequenceRegex = /(?:^|\D)(\d{12})(?=\D|$)/g;
    let sequenceMatch;
    while ((sequenceMatch = sequenceRegex.exec(text))) {
      const candidate = String(sequenceMatch[1] || '');
      if (/^0{4}\d{8}$/.test(candidate)) {
        lowerSequenceGuideNumber = candidate.slice(-8);
        break;
      }
    }

    if (documentGuideNumber && lowerSequenceGuideNumber && documentGuideNumber !== lowerSequenceGuideNumber) {
      throw new Error('ISS Corretora: o número da guia em "Documento No." e a sequência inferior divergem.');
    }
    const guideNumber = documentGuideNumber || lowerSequenceGuideNumber;
    if (!/^\d{8}$/.test(guideNumber)) {
      throw new Error('ISS Corretora: número da guia não encontrado no conteúdo textual do PDF.');
    }
    return { guideNumber, documentGuideNumber, lowerSequenceGuideNumber };
  }

  function getIssCorretoraCompetenceFromFileName(fileName) {
    const name = String(fileName == null ? '' : fileName).trim();
    const match = /^CORRETORA_(?:GUIA_)?ISS_DAMSP_58345965_(\d{6})\.PDF$/i.exec(name);
    if (!match) throw new Error('ISS Corretora: nome do PDF fora do padrão esperado para a guia DAMSP.');
    const period = match[1];
    const year = Number(period.slice(0, 4));
    const month = Number(period.slice(4, 6));
    if (!Number.isInteger(year) || year < 2000 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error('ISS Corretora: competência inválida no nome do PDF: ' + period + '.');
    }
    return {
      period,
      year,
      month,
      competenceText: String(month).padStart(2, '0') + '/' + String(year)
    };
  }

  function getIssCorretoraCsvFilePeriod(fileName) {
    const name = String(fileName == null ? '' : fileName).trim();
    const match = /^NFSe(?:_E)?_58345965_(\d{8})_(\d{8})\.csv$/i.exec(name);
    if (!match) throw new Error('ISS Corretora: nome de CSV fora do padrão esperado: ' + name + '.');
    const startPeriod = match[1].slice(0, 6);
    const endPeriod = match[2].slice(0, 6);
    if (startPeriod !== endPeriod) throw new Error('ISS Corretora: intervalo do CSV cruza competências: ' + name + '.');
    return startPeriod;
  }

  function getIssCorretoraCsvFileNames(periodValue) {
    const period = String(periodValue == null ? '' : periodValue).trim();
    const match = /^(\d{4})(\d{2})$/.exec(period);
    if (!match) throw new Error('ISS Corretora: competência inválida para localizar os CSVs: ' + period + '.');
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (!Number.isInteger(year) || year < 2000 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error('ISS Corretora: competência inválida para localizar os CSVs: ' + period + '.');
    }
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const monthDays = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const endDay = String(monthDays[month - 1]).padStart(2, '0');
    const range = period + '01_' + period + endDay;
    return [
      'NFSe_E_58345965_' + range + '.csv',
      'NFSe_58345965_' + range + '.csv'
    ];
  }

  function getIssCorretoraConferenceFields(data) {
    data = data || {};
    const fields = [
      { key: 'competence', label: 'Competência', value: String(data.competenceText || '') },
      { key: 'guideNumber', label: 'Nº da guia', value: String(data.guideNumber || '') },
      { key: 'pdfName', label: 'Arquivo', value: String(data.pdfName || '') },
      { key: 'guideTotal', label: 'Total da guia', value: 'R$ ' + formatCentsBR(data.guideTotalCents) }
    ];

    const analysis = data.csvAnalysis;
    if (analysis && Array.isArray(analysis.sources)) {
      const sourceE = analysis.sources.find((item) => item && item.sourceType === 'NFSe_E') || { recordCount: 0, issDueCents: 0 };
      const sourceN = analysis.sources.find((item) => item && item.sourceType === 'NFSe') || { recordCount: 0, issDueCents: 0 };
      const totalCount = Array.isArray(analysis.records) ? analysis.records.length : Number(analysis.recordCount || 0);
      const totalCents = Number(analysis.totalIssDueCents || 0);
      const noteLabel = (count) => Number(count) === 1 ? 'nota' : 'notas';
      fields.push(
        { key: 'nfseE', label: 'NFSe_E', value: String(sourceE.recordCount || 0) + ' ' + noteLabel(sourceE.recordCount) + ' • R$ ' + formatCentsBR(sourceE.issDueCents || 0) },
        { key: 'nfse', label: 'NFSe', value: String(sourceN.recordCount || 0) + ' ' + noteLabel(sourceN.recordCount) + ' • R$ ' + formatCentsBR(sourceN.issDueCents || 0) },
        { key: 'csvTotal', label: 'Total CSVs', value: String(totalCount || 0) + ' ' + noteLabel(totalCount) + ' • R$ ' + formatCentsBR(totalCents) }
      );
    }
    return fields;
  }

  function parseIssCorretoraSemicolonCsv(rawText) {
    const text = String(rawText == null ? '' : rawText).replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;

    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (char === '"') {
          if (text[index + 1] === '"') {
            field += '"';
            index += 1;
          } else {
            quoted = false;
          }
        } else {
          field += char;
        }
        continue;
      }

      if (char === '"') {
        quoted = true;
      } else if (char === ';') {
        row.push(field);
        field = '';
      } else if (char === '\r' || char === '\n') {
        if (char === '\r' && text[index + 1] === '\n') index += 1;
        row.push(field);
        field = '';
        if (row.some((value) => String(value || '').trim() !== '')) rows.push(row);
        row = [];
      } else {
        field += char;
      }
    }

    if (quoted) throw new Error('ISS Corretora: CSV inválido, campo entre aspas não foi encerrado.');
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      if (row.some((value) => String(value || '').trim() !== '')) rows.push(row);
    }
    return rows;
  }

  function getIssCorretoraCsvSourceType(sourceName) {
    const name = String(sourceName == null ? '' : sourceName).trim();
    if (/^NFSe_E_/i.test(name)) return 'NFSe_E';
    if (/^NFSe_/i.test(name)) return 'NFSe';
    return name || 'CSV';
  }

  function parseIssCorretoraCsvRecords(rawText, options) {
    options = options || {};
    const sourceName = String(options.sourceName || '').trim();
    const expectedGuide = String(options.guideNumber || '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(expectedGuide)) throw new Error('ISS Corretora: número da guia inválido para filtrar os CSVs.');

    const matrix = parseIssCorretoraSemicolonCsv(rawText);
    if (matrix.length < 2) throw new Error('ISS Corretora: CSV vazio ou sem registros: ' + (sourceName || 'arquivo sem nome') + '.');

    const header = matrix[0].map((value) => normalizeText(String(value || '').replace(/^\uFEFF/, '')));
    const required = {
      recordType: 'tipo de registro',
      nfseNumber: 'nº nfs-e',
      guideNumber: 'nº da guia',
      serviceCode: 'código do serviço prestado na nota fiscal',
      issDue: 'iss devido'
    };
    const indexes = {};
    Object.keys(required).forEach((key) => {
      indexes[key] = header.indexOf(required[key]);
      if (indexes[key] < 0) {
        throw new Error('ISS Corretora: coluna obrigatória "' + required[key] + '" não encontrada em ' + (sourceName || 'CSV') + '.');
      }
    });

    const sourceType = getIssCorretoraCsvSourceType(sourceName);
    const records = [];
    for (let rowIndex = 1; rowIndex < matrix.length; rowIndex += 1) {
      const row = matrix[rowIndex];
      const recordType = String(row[indexes.recordType] == null ? '' : row[indexes.recordType]).trim();
      if (recordType !== '2') continue;

      const rowGuide = String(row[indexes.guideNumber] == null ? '' : row[indexes.guideNumber]).replace(/\D/g, '');
      if (rowGuide !== expectedGuide) continue;

      const rawIss = String(row[indexes.issDue] == null ? '' : row[indexes.issDue]).trim();
      if (!/^-?(?:\d{1,3}(?:\.\d{3})*|\d+)(?:,\d{1,2})?$/.test(rawIss)) {
        throw new Error('ISS Corretora: valor de ISS devido inválido na linha ' + String(rowIndex + 1) + ' de ' + (sourceName || 'CSV') + ': ' + rawIss + '.');
      }
      const issDueCents = parseProtheusMoneyToCents(rawIss);
      if (!Number.isSafeInteger(issDueCents) || issDueCents < 0) {
        throw new Error('ISS Corretora: valor de ISS devido inválido na linha ' + String(rowIndex + 1) + ' de ' + (sourceName || 'CSV') + '.');
      }

      records.push({
        sourceName,
        sourceType,
        nfseNumber: String(row[indexes.nfseNumber] == null ? '' : row[indexes.nfseNumber]).trim(),
        guideNumber: rowGuide,
        serviceCode: String(row[indexes.serviceCode] == null ? '' : row[indexes.serviceCode]).trim(),
        issDueCents
      });
    }
    return records;
  }

  function analyzeIssCorretoraCsvSources(sources, guideNumber) {
    if (!Array.isArray(sources) || sources.length !== 2) {
      throw new Error('ISS Corretora: são esperados exatamente dois arquivos CSV da Prefeitura.');
    }
    const normalizedGuide = String(guideNumber || '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(normalizedGuide)) throw new Error('ISS Corretora: número da guia inválido para analisar os CSVs.');

    const records = [];
    const summaries = [];
    const seenTypes = new Set();
    sources.forEach((source) => {
      const fileName = String(source && (source.fileName || source.csvName) || '').trim();
      const csvText = String(source && (source.csvText || source.text) || '');
      const sourceType = getIssCorretoraCsvSourceType(fileName);
      if (sourceType !== 'NFSe_E' && sourceType !== 'NFSe') {
        throw new Error('ISS Corretora: arquivo CSV inesperado: ' + (fileName || 'sem nome') + '.');
      }
      if (seenTypes.has(sourceType)) throw new Error('ISS Corretora: arquivo CSV duplicado para a origem ' + sourceType + '.');
      seenTypes.add(sourceType);

      const sourceRecords = parseIssCorretoraCsvRecords(csvText, { sourceName: fileName, guideNumber: normalizedGuide });
      const issDueCents = sourceRecords.reduce((sum, record) => sum + record.issDueCents, 0);
      records.push.apply(records, sourceRecords);
      summaries.push({ sourceType, fileName, recordCount: sourceRecords.length, issDueCents });
    });

    if (!seenTypes.has('NFSe_E') || !seenTypes.has('NFSe')) {
      throw new Error('ISS Corretora: os dois CSVs esperados (NFSe_E e NFSe) não foram identificados.');
    }
    summaries.sort((left, right) => left.sourceType === right.sourceType ? 0 : (left.sourceType === 'NFSe_E' ? -1 : 1));
    const totalIssDueCents = records.reduce((sum, record) => sum + record.issDueCents, 0);
    if (records.length === 0) throw new Error('ISS Corretora: nenhum registro dos CSVs pertence à guia ' + normalizedGuide + '.');
    return { guideNumber: normalizedGuide, records, sources: summaries, totalIssDueCents };
  }

  function extractIssGuideNumberFromDamspBarcode(value) {
    const digits = String(value == null ? '' : value).replace(/\D/g, '');
    if (!/^8\d{43}$/.test(digits)) {
      throw new Error('ISS Corretora: código de barras DAMSP inválido ou não reconhecido.');
    }
    const guideNumber = digits.slice(29, 37);
    if (!/^\d{8}$/.test(guideNumber)) {
      throw new Error('ISS Corretora: não foi possível derivar o número da guia do código de barras DAMSP.');
    }
    return guideNumber;
  }

  function extractIssGuideTotalCentsFromDamspBarcode(value) {
    const digits = String(value == null ? '' : value).replace(/\D/g, '');
    if (!/^8\d{43}$/.test(digits)) throw new Error('ISS Corretora: código de barras DAMSP inválido.');
    // No DAMSP com indicador de valor 8, as posições 5 a 15 são o valor em centavos.
    if (digits[2] !== '8') throw new Error('ISS Corretora: código DAMSP sem indicador monetário em reais.');
    const cents = Number(digits.slice(4, 15));
    if (!Number.isSafeInteger(cents) || cents <= 0)
      throw new Error('ISS Corretora: valor total da guia ausente ou inválido no código de barras.');
    return cents;
  }

  function extractIssGuideTotalCentsFromText(rawText) {
    const text = String(rawText == null ? '' : rawText).replace(/\u00a0/g, ' ');
    const totals = Array.from(text.matchAll(/\bTotal\s*\(R\$\)\s*([\d.]+,\d{2})/gi), (match) => {
      const value = match[1].replace(/\./g, '').replace(',', '');
      return Number(value);
    });
    if (!totals.length || !totals.every((total) => Number.isSafeInteger(total) && total > 0))
      throw new Error('ISS Corretora: campo Total da guia não identificado no texto do PDF.');
    if (totals.some((total) => total !== totals[0]))
      throw new Error('ISS Corretora: os valores Total das vias da guia divergem.');
    return totals[0];
  }

  function decodePdfBase64Bytes(base64) {
    const text = String(base64 || '').replace(/\s+/g, '');
    if (!text) throw new Error('ISS Corretora: PDF vazio ou inválido.');
    if (typeof atob === 'function') {
      const binary = atob(text);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index) & 0xff;
      return bytes;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(text, 'base64'));
    throw new Error('ISS Corretora: ambiente sem suporte para decodificar o PDF.');
  }

  function bytesToLatin1(bytes) {
    const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    let output = '';
    const chunkSize = 8192;
    for (let index = 0; index < source.length; index += chunkSize) {
      output += String.fromCharCode.apply(null, source.subarray(index, Math.min(index + chunkSize, source.length)));
    }
    return output;
  }

  function getPdfStreamStart(pdfText, streamTokenIndex) {
    let index = streamTokenIndex + 6;
    if (pdfText[index] === '\r' && pdfText[index + 1] === '\n') return index + 2;
    if (pdfText[index] === '\r' || pdfText[index] === '\n') return index + 1;
    return index;
  }

  function getPdfObjectStreamBytes(pdfBytes, pdfText, objectNumber) {
    const marker = new RegExp('(?:^|[\\r\\n])' + String(objectNumber) + '\\s+0\\s+obj\\b', 'g');
    const match = marker.exec(pdfText);
    if (!match) return null;
    const objectStart = match.index + (match[0][0] === '\r' || match[0][0] === '\n' ? 1 : 0);
    const streamTokenIndex = pdfText.indexOf('stream', objectStart);
    if (streamTokenIndex < 0) return null;
    const endObjectIndex = pdfText.indexOf('endobj', objectStart);
    if (endObjectIndex >= 0 && streamTokenIndex > endObjectIndex) return null;
    const dictionary = pdfText.slice(objectStart, streamTokenIndex);
    const lengthMatch = /\/Length\s+(\d+)/.exec(dictionary);
    if (!lengthMatch) return null;
    const length = Number(lengthMatch[1]);
    const start = getPdfStreamStart(pdfText, streamTokenIndex);
    if (!Number.isInteger(length) || length <= 0 || start + length > pdfBytes.length) return null;
    return { dictionary, bytes: pdfBytes.slice(start, start + length) };
  }

  function findIssPdfIndexedImage(pdfBytes, pdfText) {
    let searchIndex = 0;
    while (searchIndex < pdfText.length) {
      const subtypeIndex = pdfText.indexOf('/Subtype/Image', searchIndex);
      if (subtypeIndex < 0) break;
      const objectTokenIndex = pdfText.lastIndexOf('obj', subtypeIndex);
      const lineStart = Math.max(0, pdfText.lastIndexOf('\n', objectTokenIndex) + 1);
      const header = pdfText.slice(lineStart, subtypeIndex);
      const objectMatch = /(\d+)\s+0\s+obj/.exec(header);
      if (!objectMatch) {
        searchIndex = subtypeIndex + 13;
        continue;
      }
      const objectNumber = Number(objectMatch[1]);
      const streamInfo = getPdfObjectStreamBytes(pdfBytes, pdfText, objectNumber);
      if (!streamInfo) {
        searchIndex = subtypeIndex + 13;
        continue;
      }
      const dictionary = streamInfo.dictionary;
      const widthMatch = /\/Width\s+(\d+)/.exec(dictionary);
      const heightMatch = /\/Height\s+(\d+)/.exec(dictionary);
      const bitsMatch = /\/BitsPerComponent\s+(\d+)/.exec(dictionary);
      const paletteMatch = /\/ColorSpace\s*\[\s*\/Indexed\s*\/DeviceRGB\s+(\d+)\s+(\d+)\s+0\s+R\s*\]/.exec(dictionary);
      const flate = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dictionary);
      if (widthMatch && heightMatch && bitsMatch && Number(bitsMatch[1]) === 8 && paletteMatch && flate) {
        return {
          width: Number(widthMatch[1]),
          height: Number(heightMatch[1]),
          maxPaletteIndex: Number(paletteMatch[1]),
          paletteObjectNumber: Number(paletteMatch[2]),
          compressedBytes: streamInfo.bytes
        };
      }
      searchIndex = subtypeIndex + 13;
    }
    throw new Error('ISS Corretora: imagem raster da guia DAMSP não encontrada no PDF.');
  }

  async function inflateDeflateBytes(bytes) {
    if (typeof DecompressionStream !== 'function' || typeof Blob !== 'function' || typeof Response !== 'function') {
      throw new Error('ISS Corretora: o Edge atual não oferece suporte à descompressão necessária para ler a guia.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }

  function buildPaletteDarkMap(paletteBytes, maxPaletteIndex) {
    const count = Number(maxPaletteIndex) + 1;
    if (!(paletteBytes instanceof Uint8Array) || paletteBytes.length < count * 3) {
      throw new Error('ISS Corretora: paleta de cores inválida no PDF.');
    }
    const dark = new Uint8Array(count);
    for (let index = 0; index < count; index += 1) {
      const base = index * 3;
      const r = paletteBytes[base];
      const g = paletteBytes[base + 1];
      const b = paletteBytes[base + 2];
      const luminance = (r * 299 + g * 587 + b * 114) / 1000;
      dark[index] = luminance < 128 ? 1 : 0;
    }
    return dark;
  }

  const I25_DIGIT_PATTERNS = Object.freeze({
    nnwwn: '0', wnnnw: '1', nwnnw: '2', wwnnn: '3', nnwnw: '4',
    wnwnn: '5', nwwnn: '6', nnnww: '7', wnnwn: '8', nwnwn: '9'
  });

  function clusterI25Widths(lengths) {
    if (!Array.isArray(lengths) || lengths.length === 0) return null;
    let low = Math.min.apply(null, lengths);
    let high = Math.max.apply(null, lengths);
    if (!(low > 0) || high <= low) return null;
    for (let iteration = 0; iteration < 8; iteration += 1) {
      let lowSum = 0;
      let lowCount = 0;
      let highSum = 0;
      let highCount = 0;
      const boundary = (low + high) / 2;
      for (const value of lengths) {
        if (value <= boundary) {
          lowSum += value;
          lowCount += 1;
        } else {
          highSum += value;
          highCount += 1;
        }
      }
      if (!lowCount || !highCount) return null;
      low = lowSum / lowCount;
      high = highSum / highCount;
    }
    if (high < low) [low, high] = [high, low];
    const ratio = high / low;
    if (ratio < 1.45 || ratio > 3.6) return null;
    return { low, high, threshold: (low + high) / 2 };
  }

  function decodeI25Runs(runs, startIndex) {
    const requiredRuns = 227;
    if (!Array.isArray(runs) || startIndex < 0 || startIndex + requiredRuns > runs.length) return '';
    const segment = runs.slice(startIndex, startIndex + requiredRuns);
    if (!segment[0].dark || !segment[requiredRuns - 1].dark) return '';
    const cluster = clusterI25Widths(segment.map((run) => run.length));
    if (!cluster) return '';
    const shape = segment.map((run) => run.length > cluster.threshold ? 'w' : 'n');
    if (shape.slice(0, 4).join('') !== 'nnnn') return '';
    if (shape.slice(-3).join('') !== 'wnn') return '';

    let digits = '';
    const dataShape = shape.slice(4, -3);
    if (dataShape.length !== 220) return '';
    for (let offset = 0; offset < dataShape.length; offset += 10) {
      let barPattern = '';
      let spacePattern = '';
      for (let pairIndex = 0; pairIndex < 5; pairIndex += 1) {
        barPattern += dataShape[offset + pairIndex * 2];
        spacePattern += dataShape[offset + pairIndex * 2 + 1];
      }
      const first = I25_DIGIT_PATTERNS[barPattern];
      const second = I25_DIGIT_PATTERNS[spacePattern];
      if (first == null || second == null) return '';
      digits += first + second;
    }
    return digits;
  }

  function makeBinaryRuns(indexedPixels, width, row, darkMap) {
    const runs = [];
    const rowStart = row * width;
    let start = 0;
    let current = !!darkMap[indexedPixels[rowStart]];
    for (let x = 1; x < width; x += 1) {
      const dark = !!darkMap[indexedPixels[rowStart + x]];
      if (dark === current) continue;
      runs.push({ dark: current, start, length: x - start });
      start = x;
      current = dark;
    }
    runs.push({ dark: current, start, length: width - start });
    return runs;
  }

  function decodeDamspI25FromIndexedImage(indexedPixels, width, height, darkMap) {
    if (!(indexedPixels instanceof Uint8Array) || indexedPixels.length < width * height) {
      throw new Error('ISS Corretora: pixels da guia inválidos.');
    }
    const startRow = Math.max(0, Math.floor(height * 0.78));
    const endRow = Math.min(height - 1, Math.ceil(height * 0.985));
    for (let row = startRow; row <= endRow; row += 1) {
      const runs = makeBinaryRuns(indexedPixels, width, row, darkMap);
      if (runs.length < 229) continue;
      for (let index = 1; index + 227 < runs.length; index += 1) {
        if (!runs[index].dark) continue;
        const before = runs[index - 1];
        const after = runs[index + 227];
        if (!before || before.dark || !after || after.dark) continue;
        if (before.length < 5 || after.length < 5) continue;
        const digits = decodeI25Runs(runs, index);
        if (!/^8\d{43}$/.test(digits)) continue;
        return digits;
      }
    }
    throw new Error('ISS Corretora: código de barras DAMSP não pôde ser lido da imagem do PDF.');
  }

  async function extractIssGuideFromPdfBase64(base64) {
    const pdfBytes = decodePdfBase64Bytes(base64);
    const pdfText = bytesToLatin1(pdfBytes);

    // Guias futuras podem voltar a oferecer uma camada textual; o total
    // precisa ser lido do próprio PDF também nesse caso.
    let textualGuide = null;
    try {
      const text = extractJorgePdfText(base64);
      const parsed = extractIssGuideNumberFromText(text);
      if (parsed && parsed.guideNumber) textualGuide = { text, parsed };
    } catch (_) {
      // A guia DAMSP atual é rasterizada; segue para leitura determinística do código I25.
    }
    if (textualGuide) {
      const guideTotalCents = extractIssGuideTotalCentsFromText(textualGuide.text);
      return Object.assign({ method: 'pdf-text', barcodeDigits: '', guideTotalCents }, textualGuide.parsed);
    }

    const image = findIssPdfIndexedImage(pdfBytes, pdfText);
    const paletteInfo = getPdfObjectStreamBytes(pdfBytes, pdfText, image.paletteObjectNumber);
    if (!paletteInfo) throw new Error('ISS Corretora: paleta da imagem DAMSP não encontrada no PDF.');
    const indexedPixels = await inflateDeflateBytes(image.compressedBytes);
    if (indexedPixels.length !== image.width * image.height) {
      throw new Error('ISS Corretora: tamanho inesperado da imagem raster da guia.');
    }
    const darkMap = buildPaletteDarkMap(paletteInfo.bytes, image.maxPaletteIndex);
    const barcodeDigits = decodeDamspI25FromIndexedImage(indexedPixels, image.width, image.height, darkMap);
    const guideNumber = extractIssGuideNumberFromDamspBarcode(barcodeDigits);
    const guideTotalCents = extractIssGuideTotalCentsFromDamspBarcode(barcodeDigits);
    return { guideNumber, guideTotalCents, barcodeDigits, method: 'damsp-i25-barcode' };
  }

  // 7.1.1 — Cadastro e conferência manual de reembolso. Nenhum acesso de escrita ao ERP.
  const REIMBURSEMENT_COLLABORATORS = {"administradora":[{"code":"000001","name":"PAULO SAMPAIO"},{"code":"000002","name":"MIGUEL LUONGO"},{"code":"000003","name":"ANA CANEVER"},{"code":"000004","name":"MARISA CAMARGO"},{"code":"000005","name":"RICHARD PETITO GARBUGGIO"},{"code":"000006","name":"GLICIELE SILVA"},{"code":"000007","name":"ADRIANA BRANCO"},{"code":"000008","name":"ALTRUDES FERRELLI LOURES"},{"code":"000009","name":"EDUARDO RAIMO"},{"code":"000010","name":"CLAUDIO HAIDAMUS"},{"code":"000011","name":"BRUNO CHIMINAZZO"},{"code":"000012","name":"CAMILA ROMEIRO QUEIROZ SAMPAIO"},{"code":"000013","name":"MICHELE ANTUNES"},{"code":"000014","name":"MAYRA MITSUE YABUTA"},{"code":"000015","name":"RISIA MARTINS BALDO"},{"code":"000016","name":"JORGE VIDOTE"},{"code":"000017","name":"ANA CAROLINA LUZ BERTOLINE"},{"code":"000018","name":"ADRIANA ASTOPPELLI"},{"code":"000019","name":"RENATO LOPES"},{"code":"000020","name":"LUCAS CIRQUEIRA"},{"code":"000021","name":"RAFAEL CASTELLO BRANCO ROMANO"},{"code":"000022","name":"CARLA CABRAL"},{"code":"000024","name":"NUBIA BORSARI DE LIMA"},{"code":"000025","name":"JONAS TESTE TI"},{"code":"000026","name":"AILTON NEVES BEZERRA"},{"code":"000027","name":"SOLANGE FUENTES"},{"code":"000028","name":"GABRIELLY SILVA"},{"code":"000029","name":"VINICIUS OLIVEIRA DE SOUZA"},{"code":"000030","name":"ALEXANDRE MALLORCA SILVEIRA"},{"code":"000031","name":"PAULO CESAR DOS SANTOS"},{"code":"000032","name":"CECILIA ARRUDA ALTRUDA"},{"code":"000033","name":"CAROLINE PEREIRA ALVES"},{"code":"000034","name":"VICTOR HUGO SOUZA DOS SANTOS"},{"code":"000035","name":"CAROLINA EVANGELISTA"},{"code":"000036","name":"ELISANGELA DA ROCHA PENHA"},{"code":"000037","name":"MARCELO LOPES LOURENÇO"}],"corretora":[{"code":"000001","name":"PAULO SAMPAIO"},{"code":"000002","name":"ANA CANEVER"},{"code":"000003","name":"ANA CAROLINA LUZ BERTOLINE"},{"code":"000004","name":"ADRIANA ASTOPPELLI"},{"code":"000005","name":"RENATO LOPES"},{"code":"000006","name":"LUCAS CIRQUEIRA"},{"code":"000007","name":"JORGE GERALDO"},{"code":"000008","name":"SOOMAR"},{"code":"000009","name":"JORGE VIDOTE"},{"code":"000010","name":"ASSURE ADMINISTRACAO"},{"code":"000011","name":"AVIDA CORRETORA DE SEGUROS LTDA"},{"code":"000012","name":"JONAS TESTE"},{"code":"000013","name":"HENRIQUE JORGE DUARTE BRANDÃO JUNIOR"},{"code":"000014","name":"ALEXANDRE MALLORCA SILVEIRA"},{"code":"000015","name":"CAROLINA DE SOUZA EVANGELISTA"},{"code":"000016","name":"TIAGO C. CARVALHO"},{"code":"000017","name":"ADRIANA GOMES"},{"code":"000018","name":"EDSON CAVALCANTE"},{"code":"000019","name":"ALINE SANTOS"},{"code":"000020","name":"CLEDISON REZENDE ALMEIDA"},{"code":"000021","name":"RENATO LUIZ DA SILVA COSTA"},{"code":"000022","name":"ANDERSON SANTOS"},{"code":"000023","name":"ISABELLY PIRES"},{"code":"000024","name":"ROBSON LUIZ VIANA FERREIRA"},{"code":"000025","name":"PRISCILLA PESSANHA BARBOSA"},{"code":"000026","name":"ROBERTO MIGUEL"},{"code":"000027","name":"SIMONE COSTA"},{"code":"000028","name":"LEANDRO RIBEIRO DA FONSECA"},{"code":"000029","name":"FELIPE FREITAS"},{"code":"000030","name":"MARCELO LOPES LOURENÇO"}]};
  function normalizeReimbursementCollaborators(rows) {
    if (!Array.isArray(rows)) throw new Error('Lista de colaboradores inválida.');
    const seen = new Set();
    return rows.map(row => {
      const code = String(row?.code ?? '').trim();
      const name = String(row?.name ?? '').trim();
      if (!/^\d{6}$/.test(code) || !name || seen.has(code)) throw new Error('Código ou nome inválido/duplicado na lista de colaboradores.');
      seen.add(code);
      return {code, name};
    });
  }
  function getReimbursementDefaultCollaborators(environment) {
    if (!Object.prototype.hasOwnProperty.call(REIMBURSEMENT_COLLABORATORS, environment)) throw new Error('Empresa inválida.');
    return normalizeReimbursementCollaborators(REIMBURSEMENT_COLLABORATORS[environment]);
  }
  // Cadastro compartilhado de tipos de despesa (ADM e COR).
  const REIMBURSEMENT_EXPENSE_TYPES = [{"code":"001","name":"DIARIAS"},{"code":"002","name":"PASSAGEM AEREA"},{"code":"003","name":"PASSAGEM AEREA (TERCEIROS)"},{"code":"004","name":"PASSAGEM RODOVIARIA"},{"code":"005","name":"PASSAGEM RODOVIARIA (TERCEIROS"},{"code":"006","name":"HOSPEDAGEM"},{"code":"007","name":"HOSPEDAGENS (TERCEIROS)"},{"code":"008","name":"TAXI"},{"code":"009","name":"TAXI (TERCEIROS)"},{"code":"010","name":"TRANSPORTE URBANO PUBLICO"},{"code":"011","name":"REFEICAO"},{"code":"012","name":"REFEICOES DE TERCEIROS"},{"code":"013","name":"REFEICAO RAPIDA (HORAS EXTRAS)"},{"code":"014","name":"ALUGUEL DE VEICULO"},{"code":"015","name":"ALUGUEL DE VEICULO (TERCEIROS)"},{"code":"016","name":"PEDAGIO"},{"code":"017","name":"PEDAGIO DE TERCEIROS"},{"code":"018","name":"COMBUSTIVEL"},{"code":"019","name":"QUILOMETRAGEM"},{"code":"020","name":"COMBUSTIVEL DE TERCEIROS"},{"code":"021","name":"ESTACIONAMENTO"},{"code":"022","name":"REEMBOLSO DE TELEFONIA MOVEL"},{"code":"023","name":"CORREIOS"},{"code":"024","name":"CARTORIO"},{"code":"025","name":"CURSOS"},{"code":"026","name":"SERV. MOTOQUEIRO"},{"code":"027","name":"OUTROS GASTOS"},{"code":"028","name":"OUTROS GASTOS DE TERCEIROS"},{"code":"029","name":"VERBA DE REPRESENTACAO"},{"code":"030","name":"FA - ALUGUEL"},{"code":"031","name":"FA - CONDOMINIO"},{"code":"032","name":"INTERNET"},{"code":"033","name":"EXAME ADMISSIONAL/ DEMISSIONAL"},{"code":"034","name":"HOMOLOGACAO"},{"code":"035","name":"MATERIAL DE USO E CONSUMO"},{"code":"036","name":"MATERIAL DE ESCRITORIO"},{"code":"037","name":"MATERIAL DE INFORMATICA"},{"code":"038","name":"TAXI NA CIDADE DE TRABALHO"},{"code":"039","name":"FA - DIVERSOS"},{"code":"040","name":"FRIGOBAR (AGUA E REFRIGERANTE)"},{"code":"041","name":"FRETES"},{"code":"042","name":"CAMPANHAS PROMOCIONAIS- BRINDE"},{"code":"043","name":"SUPRIMENTOS DE TI"},{"code":"044","name":"DATACENTER"},{"code":"045","name":"LICENÇAS SOFTWARE"},{"code":"047","name":"DESENVOLVIMENTO SOFTWARE"},{"code":"048","name":"REFORMA IMÓVEL"},{"code":"049","name":"FRETES"},{"code":"050","name":"AJUDA DE CUSTO - CLT"},{"code":"051","name":"AJUDA DE CUSTO - PJ"},{"code":"052","name":"TRAFEGO PAGO - GOOGLE E META A"},{"code":"053","name":"PLANO DE SAUDE"}];
  function normalizeReimbursementExpenseTypes(rows) {
    if(!Array.isArray(rows))throw Error('Lista de tipos de despesa inválida.');
    const seen=new Set();return rows.map(row=>{const code=String(row?.code??'').trim(),name=String(row?.name??'').trim();if(!/^\d{3}$/.test(code)||!name||seen.has(code))throw Error('Código ou descrição inválido/duplicado.');seen.add(code);return {code,name};});
  }
  function getReimbursementDefaultExpenseTypes(){return normalizeReimbursementExpenseTypes(REIMBURSEMENT_EXPENSE_TYPES);}
  function buildManualReimbursementBatch(drafts,collaborators,expenseTypes){
    if(!Array.isArray(drafts)||!drafts.length)throw Error('Inclua ao menos um reembolso.');
    const types=new Map(normalizeReimbursementExpenseTypes(expenseTypes).map(r=>[r.code,r.name]));
    const reimbursements=drafts.map((draft,index)=>{try{
      if(!normalizeReimbursementCollaborators(collaborators).some(r=>r.code===String(draft.collaboratorCode||'')))throw Error('Selecione um colaborador cadastrado.');
      if(!Array.isArray(draft.rows)||!draft.rows.length)throw Error('Inclua uma despesa.');
      const rows=draft.rows.map((row,i)=>{const code=String(row.typeCode||'').trim();if(!types.has(code))throw Error('Linha '+(i+1)+': selecione um tipo de despesa cadastrado.');return {...row,typeCode:code,description:types.get(code),receiptNumber:reimbursementReceiptFromDate(row.dateText)};});
      const preview=buildManualReimbursementPreview({...draft,rows},collaborators);
      const attachments=(draft.attachments||[]).map(file=>{if(typeof file.path!=='string'||!file.path||typeof file.fileName!=='string'||!file.fileName)throw Error('Comprovante sem caminho válido.');return {path:file.path,fileName:file.fileName};});
      return {...preview,attachments};
    }catch(e){throw Error('Reembolso '+(index+1)+': '+String(e.message||e));}});
    const totalCents=reimbursements.reduce((sum,r)=>sum+r.totalCents,0);if(!Number.isSafeInteger(totalCents))throw Error('Valor total excede o limite numérico.');return {reimbursements,totalCents};
  }

  function reimbursementReceiptFromDate(value) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value ?? '').trim());
    if (!m) return '';
    const d = new Date(Number(m[3]), Number(m[2])-1, Number(m[1]));
    if (d.getFullYear() !== Number(m[3]) || d.getMonth()+1 !== Number(m[2]) || d.getDate() !== Number(m[1])) return '';
    return m[3]+m[2]+m[1];
  }
  function parseManualReimbursementMoney(value) {
    const text = String(value ?? '').trim();
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)) return null;
    const [integer, fraction=''] = text.split(',');
    const cents = Number(integer.replace(/\./g,'')+fraction.padEnd(2,'0'));
    return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
  }
  function buildManualReimbursementSinglePreview(input, collaborators) {
    const fields = input || {};
    const collaborator = normalizeReimbursementCollaborators(collaborators).find(row=>row.code===String(fields.collaboratorCode||''));
    if (!collaborator) throw new Error('Selecione um colaborador cadastrado.');
    const dateText = String(fields.dateText||'').trim(), autoReceipt = reimbursementReceiptFromDate(dateText);
    if (!autoReceipt) throw new Error('Informe uma data de despesa válida (DD/MM/AAAA).');
    const typeCode = String(fields.typeCode||'').trim();
    if (!/^\d{3}$/.test(typeCode)) throw new Error('Informe o código de Tipo Despesa com 3 dígitos.');
    const description = String(fields.description||'').replace(/\s+/g,' ').trim();
    if (!description) throw new Error('Informe a descrição correspondente ao tipo de despesa.');
    const valueCents = parseManualReimbursementMoney(fields.value);
    if (valueCents === null) throw new Error('Informe um valor positivo válido (ex.: 1.234,56).');
    const receiptNumber = String(fields.receiptNumber||'').trim();
    if (!/^\d{8}$/.test(receiptNumber)) throw new Error('Informe o número do recibo com 8 dígitos.');
    const observation = String(fields.observation||'').replace(/\s+/g,' ').trim();
    if (!observation) throw new Error('Informe a observação da despesa.');
    // O formato mantém compatibilidade com buildSoomarFirstExpenseCellPlan; a descrição ainda não foi validada no ERP.
    return {collaboratorCode:collaborator.code, collaboratorName:collaborator.name,
      period:autoReceipt.slice(0,6), dateText, receiptNumber,
      rows:[{dateText,typeCode,description,valueCents,receiptNumber,observation,quantityKm:0,valueKmCents:0,mappingFound:false}]};
  }

  // 7.1.2 — um colaborador, várias despesas; nenhuma gravação no ERP nesta etapa.
  function buildManualReimbursementPreview(input, collaborators) {
    const fields=input||{};
    if (!Object.prototype.hasOwnProperty.call(fields,'rows')) return buildManualReimbursementSinglePreview(fields,collaborators);
    if (!Array.isArray(fields.rows)||!fields.rows.length) throw Error('Inclua ao menos uma despesa.');
    const roster=normalizeReimbursementCollaborators(collaborators);
    const collaborator=roster.find(row=>row.code===String(fields.collaboratorCode||''));
    if(!collaborator)throw Error('Selecione um colaborador cadastrado.');
    const rows=fields.rows.map((row,index)=>{
      try {return buildManualReimbursementSinglePreview({...row,collaboratorCode:collaborator.code},roster).rows[0];}
      catch(error){throw Error('Linha '+(index+1)+': '+String(error.message||error));}
    });
    const totalCents=rows.reduce((sum,row)=>sum+row.valueCents,0);
    if(!Number.isSafeInteger(totalCents))throw Error('Valor total excede o limite numérico.');
    return {collaboratorCode:collaborator.code,collaboratorName:collaborator.name,rows,totalCents};
  }

  function buildJorgeReimbursementPreview(sourceData, date) {
    const source = sourceData || {};
    const paymentDateText = String(source.paymentDate || '').trim();
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(paymentDateText);
    if (!match) throw new Error('Reembolso Plano Jorge: data do pagamento inválida no PDF.');

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const paymentDate = new Date(year, month - 1, day);
    if (paymentDate.getFullYear() !== year || paymentDate.getMonth() !== month - 1 || paymentDate.getDate() !== day) {
      throw new Error('Reembolso Plano Jorge: data do pagamento inválida no PDF.');
    }

    const reference = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    if (reference.getFullYear() !== year || reference.getMonth() + 1 !== month) {
      throw new Error('Reembolso Plano Jorge: a data do pagamento do PDF não pertence ao mês/período atual.');
    }

    const valueCents = Math.round(Number(source.valueCents || 0));
    if (!Number.isFinite(valueCents) || valueCents <= 0) {
      throw new Error('Reembolso Plano Jorge: valor do pagamento inválido no PDF.');
    }

    const monthNames = Object.freeze([
      'JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO',
      'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'
    ]);
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    const period = String(year) + mm;
    const receiptNumber = period + dd;
    const row = {
      dateText: paymentDateText,
      typeCode: '053',
      description: 'PLANO DE SAUDE',
      quantityKm: 0,
      valueKmCents: 0,
      valueCents,
      receiptNumber,
      observation: 'PLANO DE SAUDE ' + monthNames[month - 1] + '.',
      mappingFound: true
    };
    return { year, month, period, dateText: paymentDateText, receiptNumber, rows: [row] };
  }

  function findSoomarExpenseMapping(history) {
    const normalized = normalizeSoomarHistory(history);
    if (normalized.startsWith('INTERNET')) {
      return { history: normalized, typeCode: '032', description: 'INTERNET' };
    }
    return SOOMAR_EXPENSE_TYPE_MAP.find((item) => normalizeSoomarHistory(item.history) === normalized) || null;
  }

  function buildSoomarExpensePreview(rawRows, date) {
    const periodInfo = getSoomarPeriodInfo(date);
    const rows = [];
    for (const sourceRow of Array.isArray(rawRows) ? rawRows : []) {
      const valueCents = Number(sourceRow && sourceRow.valueCents || 0);
      if (!Number.isFinite(valueCents) || valueCents === 0) continue;
      const observation = String(sourceRow && sourceRow.history || '').replace(/\s+/g, ' ').trim();
      if (!observation) continue;
      const mapping = findSoomarExpenseMapping(observation);
      rows.push({
        dateText: periodInfo.dateText,
        typeCode: mapping ? mapping.typeCode : '',
        description: mapping ? mapping.description : 'SEM MAPEAMENTO',
        quantityKm: 0,
        valueKmCents: 0,
        valueCents: Math.round(valueCents),
        receiptNumber: periodInfo.receiptNumber,
        observation,
        mappingFound: !!mapping
      });
    }
    return Object.assign({}, periodInfo, { rows });
  }


  function findSoomarEntryOpenButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP3077', '');
  }

  function findSoomarParametersDialog(doc) {
    return findActiveElementByExactId(doc || document, 'COMP4500', '');
  }

  function findSoomarParameterCodeControl(doc) {
    return findActiveElementByExactId(doc || document, 'COMP4515', '');
  }

  function findSoomarParameterConfirmButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP4522', '');
  }

  function getSoomarParameterEditable(control) {
    if (!control) return null;
    let tag = '';
    try { tag = String(control.tagName || '').toUpperCase(); } catch (_) {}
    if (tag === 'INPUT' || tag === 'TEXTAREA') return control;
    try {
      if (control.getAttribute && String(control.getAttribute('contenteditable') || '').toLowerCase() === 'true') return control;
    } catch (_) {}
    return getInnerEditable(control);
  }

  function readSoomarParameterCode(control) {
    if (!control || String(control.id || '') !== 'COMP4515') return '';
    const inner = getSoomarParameterEditable(control);
    if (!inner) return '';
    try { return String(inner.value == null ? '' : inner.value).trim(); } catch (_) { return ''; }
  }

  function setSoomarParameterCode(control, value) {
    if (!control || String(control.id || '') !== 'COMP4515' || isControlLocked(control)) return false;
    const inner = getSoomarParameterEditable(control);
    if (!inner || isControlLocked(inner)) return false;
    const text = String(value == null ? '' : value).trim();
    if (!text) return false;

    try { if (typeof inner.focus === 'function') inner.focus(); } catch (_) {}
    try { if (typeof inner.select === 'function') inner.select(); } catch (_) {}
    if (!setNativeEditableValue(inner, '')) return false;
    dispatchSyntheticEvent(inner, 'input', { data: '', inputType: 'deleteContentBackward' });

    let current = '';
    for (const char of text) {
      dispatchSyntheticEvent(inner, 'keydown', { key: char, code: 'Digit' + char, data: char });
      dispatchSyntheticEvent(inner, 'beforeinput', { data: char, inputType: 'insertText' });
      current += char;
      if (!setNativeEditableValue(inner, current)) return false;
      dispatchSyntheticEvent(inner, 'input', { data: char, inputType: 'insertText' });
      dispatchSyntheticEvent(inner, 'keyup', { key: char, code: 'Digit' + char, data: char });
    }
    dispatchSyntheticEvent(inner, 'change');
    try { if (typeof inner.blur === 'function') inner.blur(); } catch (_) {}
    return readSoomarParameterCode(control) === text;
  }

  async function fillSoomarParameterCodeReliably(doc, value, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const text = String(value == null ? '' : value).trim();

    for (let attempt = 1; attempt <= 6; attempt++) {
      throwIfAborted(signal);
      const control = findSoomarParameterCodeControl(source);
      if (control && setSoomarParameterCode(control, text)) {
        await applySoomarStepDelay(stepDelayMs, signal);
        const verified = findSoomarParameterCodeControl(source);
        if (verified && readSoomarParameterCode(verified) === text) {
          emitDiagnostic(onLog, 'SOOMAR_PARAMETER_SET', 'Parâmetro do lançamento Soomar preenchido e validado.', { value: text, attempt });
          return true;
        }
      }
      await applySoomarStepDelay(stepDelayMs, signal);
    }
    return false;
  }

  async function runSoomarEntryPreparation(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const parameterValue = '96';
    const company=opts.manualEnvironment==='administradora'?'Positiva / Administradora':opts.manualEnvironment==='corretora'?'Positiva / Corretora':null;
    const findCompany=company?currentDoc=>findUniqueSoomarSemanticElement(currentDoc,'wa-button',company):findSoomarEntryOpenButton;
    opts.checkEnvironment?.();
    if(company&&!findCompany(source))throw Error('Reembolso: botão do ambiente original não identificado.');

    throwIfAborted(signal);
    onStatus('SOOMAR — abrindo parâmetros do lançamento...');
    const opened = await performConfirmedClick(source, {
      label: 'Soomar — abrir parâmetros',
      findTarget: findCompany,
      isSuccess: (currentDoc) => !!findSoomarParametersDialog(currentDoc),
      triggerTarget: dispatchWaButtonGesture,
      onStatus,
      onLog,
      signal,
      stepDelayMs,
      maxAttempts: 3,
      effectTimeoutMs: 7000,
      effectPollMs: 150
    });
    if (!opened) throw new Error('Soomar: o botão COMP3077 foi acionado, mas a janela de parâmetros COMP4500 não abriu.');

    const codeControl = await waitForElement(source, findSoomarParameterCodeControl, stepDelayMs, signal);
    if (!codeControl) throw new Error('Soomar: o campo de parâmetro COMP4515 não foi encontrado.');

    onStatus('SOOMAR — preenchendo parâmetro 96...');
    if (!await fillSoomarParameterCodeReliably(source, parameterValue, { signal, onLog, stepDelayMs })) {
      throw new Error('Soomar: não foi possível preencher e validar o valor 96 em COMP4515.');
    }

    onStatus('SOOMAR — parâmetro 96 preenchido. Confirmando...');
    const confirmed = await performConfirmedClick(source, {
      label: 'Soomar — confirmar parâmetro 96',
      findTarget: findSoomarParameterConfirmButton,
      isSuccess: (currentDoc) => !findSoomarParametersDialog(currentDoc),
      triggerTarget: dispatchWaButtonGesture,
      onStatus,
      onLog,
      signal,
      stepDelayMs,
      maxAttempts: 3,
      effectTimeoutMs: 7000,
      effectPollMs: 150
    });
    if (!confirmed) throw new Error('Soomar: o botão Confirmar COMP4522 foi acionado, mas a janela de parâmetros não fechou.');

    emitDiagnostic(onLog, 'SOOMAR_ENTRY_PREPARED', 'Parâmetro 96 confirmado no Protheus.', { value: parameterValue });
    return { ok: true, parameterValue };
  }

  function normalizeSoomarSemanticLabel(value) {
    return normalizeText(String(value == null ? '' : value)
      .replace(/<[^>]*>/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/^[\s•·-]+/, '')
      .replace(/\s*\(\d+\)\s*$/, ''));
  }

  function getSoomarSemanticLabels(el) {
    if (!el) return [];
    const values = [];
    const pushData = function (node) {
      if (!node) return;
      const data = getElementTextData(node);
      values.push(data.title, data.caption, data.text, data.value, data.ariaLabel);
    };
    pushData(el);
    try {
      const native = getNativeActionTarget(el);
      if (native && native !== el) pushData(native);
    } catch (_) {}
    return Array.from(new Set(values.map(normalizeSoomarSemanticLabel).filter(Boolean)));
  }

  function findUniqueSoomarSemanticElement(doc, selector, expectedLabel) {
    const source = doc || document;
    const roots = collectRoots(source);
    const wanted = normalizeSoomarSemanticLabel(expectedLabel);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(selector)); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (!isElementActive(node) || isControlLocked(node)) continue;
        if (!getSoomarSemanticLabels(node).includes(wanted)) continue;
        matches.push(node);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function listSoomarNavigationCandidates(doc, selector) {
    const source = doc || document;
    const roots = collectRoots(source);
    const output = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(selector)); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (!isElementActive(node) || isControlLocked(node)) continue;
        output.push(Object.assign({}, describeActionTarget(node) || {}, { semanticLabels: getSoomarSemanticLabels(node) }));
      }
    }
    return output;
  }

  function normalizeIssNavigationLabel(value, stripCounter) {
    let text = String(value == null ? '' : value)
      .replace(/<[^>]*>/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/^[\s•·-]+/, '')
      .trim();
    if (stripCounter !== false) text = text.replace(/\s*\(\d+\)\s*$/, '').trim();
    return normalizeText(text);
  }

  function collectIssNavigationCandidates(doc, selector, expectedAdvpl) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(selector)); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (!isElementActive(node) || isControlLocked(node)) continue;
        if (expectedAdvpl) {
          let advpl = '';
          try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
          if (advpl !== String(expectedAdvpl).toLowerCase()) continue;
        }
        matches.push(node);
      }
    }
    return matches;
  }

  function findUniqueIssNavigationByPriority(candidates, priorities, acceptedLabels, stripCounter) {
    const accepted = new Set((acceptedLabels || []).map((value) => normalizeIssNavigationLabel(value, stripCounter)).filter(Boolean));
    if (!accepted.size) return null;
    const readValue = function (node, field) {
      try {
        if (field === 'text') return getRenderedText(node) || node.innerText || node.textContent || '';
        return node.getAttribute ? node.getAttribute(field) || '' : '';
      } catch (_) { return ''; }
    };
    for (const field of priorities || []) {
      const fieldMatches = candidates.filter((node) => accepted.has(normalizeIssNavigationLabel(readValue(node, field), stripCounter)));
      if (fieldMatches.length === 1) return fieldMatches[0];
      if (fieldMatches.length > 1) return null;
    }
    return null;
  }

  function findIssCorretoraAccountsPayableOption(doc) {
    const candidates = collectIssNavigationCandidates(doc || document, 'wa-text-view', 'tsay');
    return findUniqueIssNavigationByPriority(
      candidates,
      ['title', 'caption', 'text'],
      ['Funcöes Ctas a Pag', 'Funcoes Ctas a Pag', 'Funções Ctas a Pag'],
      false
    );
  }

  // Santander COR: a segunda etapa usa a opção Movimento Bancario,
  // que é uma rotina DIFERENTE de Funcoes Ctas a Pag.
  function findSantanderBankMovementOption(doc) {
    // O item de menu possui o marcador literal "•" no caption. Um título
    // idêntico da tela bancária não pode ser confundido com esse botão.
    const candidates = collectIssNavigationCandidates(doc || document, 'wa-text-view', 'tsay')
      .filter((node) => {
        const caption = String(node.getAttribute && node.getAttribute('caption') || '').trim();
        return /^[•·]/.test(caption) &&
          normalizeIssNavigationLabel(caption, false).normalize('NFD').replace(/[\u0300-\u036f]/g, '') === 'movimento bancario';
      });
    return candidates.length === 1 ? candidates[0] : null;
  }

  function getSantanderBankMovementReadiness(doc) {
    const source = doc || document;
    const accountsMarker = findIssCorretoraAccountsPayableMarker(source);
    const accountsReadiness = getIssCorretoraAccountsPayableReadiness(source);
    const accountsPayableOpen = accountsReadiness.ready && !!accountsMarker && isElementStateActive(accountsMarker);
    const menuOption = findSantanderBankMovementOption(source);
    const bankNames = new Set(['movimento bancario', 'movimentos bancarios', 'movimentacao bancaria']);
    const bankLabel = (value) => normalizeIssNavigationLabel(value, false)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const isBankTitle = (node) => {
      for (const field of ['title', 'caption']) {
        let value = '';
        try { value = node.getAttribute && node.getAttribute(field) || ''; } catch (_) {}
        if (bankNames.has(bankLabel(value)) || bankLabel(value).startsWith('movimento bancario -')) return true;
      }
      return false;
    };
    const screenMarkers = listIssActiveNodes(source, (node) => {
      const tag = String(node.tagName || '').toUpperCase();
      if (tag !== 'WA-DIALOG' && tag !== 'WA-WINDOW' && tag !== 'WA-TEXT-VIEW') return false;
      if (node === menuOption || !isBankTitle(node)) return false;
      return isElementStateActive(node);
    });
    const bankGrid = listIssActiveNodes(source, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-TGRID' && isElementStateActive(node)
    );
    // Uma grade genérica não prova sozinha qual rotina está aberta.
    const bankReady = !accountsPayableOpen && screenMarkers.length > 0;
    return { bankReady, menuReady: !!menuOption, accountsPayableOpen,
      bankMarkerCount: screenMarkers.length, gridCount: bankGrid.length };
  }

  async function runSantanderBankMovementNavigation(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const trustedClick = opts.onTrustedClick;
    const trustedKey = opts.onTrustedKey;
    if (typeof trustedClick !== 'function' || typeof trustedKey !== 'function')
      throw new Error('Santander COR: navegação segura sem clique/ESC confiáveis.');
    const stopBeforeBank = opts.stopBeforeBank === true;
    let state = getSantanderBankMovementReadiness(source);
    if (state.bankReady) {
      // A prévia pode surgir sem tocar na tela bancária já aberta. Não
      // enviar ESC se há risco de fechar uma movimentação em andamento.
      if (stopBeforeBank) {
        emitDiagnostic(onLog, 'SANTANDER_BANK_PREVIEW_SCREEN_READY',
          'Prévia permitida; Movimento Bancário já estava aberto e foi preservado.', state);
        return { ok: true, previewReady: true, alreadyOpen: true, homeReady: false, ...state };
      }
      emitDiagnostic(onLog, 'SANTANDER_BANK_ALREADY_READY', 'Movimento Bancário já aberto; não repetir navegação.', state);
      return { ok: true, alreadyOpen: true, ...state };
    }
    if (state.accountsPayableOpen) {
      // Não enviar ESC numa janela de baixa nem num diálogo ainda aberto.
      assertIssGridUnblocked(source);
      onStatus('MOVIMENTO BANCÁRIO COR — saindo de Contas a Pagar...');
      for (let attempt = 1; attempt <= 3; attempt++) {
        throwIfAborted(signal);
        state = getSantanderBankMovementReadiness(source);
        if (!state.accountsPayableOpen) break;
        const dispatched = await Promise.resolve(trustedKey('Escape'));
        emitDiagnostic(onLog, 'SANTANDER_BANK_EXIT_ACCOUNTS', 'ESC para voltar à página principal.', {attempt, dispatched});
        if (!dispatched) throw new Error('Santander COR: ESC não foi enviado; saída de Contas a Pagar bloqueada.');
        const closed = await waitForCondition(
          () => !getSantanderBankMovementReadiness(source).accountsPayableOpen,
          6500, 150, signal
        );
        if (closed) break;
      }
      state = getSantanderBankMovementReadiness(source);
      if (state.accountsPayableOpen)
        throw new Error('Santander COR: Contas a Pagar continua aberto. Não é seguro navegar para Movimento Bancário.');
      emitDiagnostic(onLog, 'SANTANDER_BANK_BACK_HOME', 'Contas a Pagar foi fechado antes da rotina bancária.', state);
    }
    if (stopBeforeBank) {
      // Etapa de conferência: NÃO clicar na opção Movimento Bancário antes
      // de o usuário visualizar e autorizar a prévia do extrato.
      emitDiagnostic(onLog, 'SANTANDER_BANK_PREVIEW_HOME_READY',
        'Retorno à página principal confirmado; prévia será exibida antes da navegação.', state);
      return { ok: true, previewReady: true, homeReady: !state.bankReady && !state.accountsPayableOpen, ...state };
    }
    await waitForCondition(() => {
      const current = getSantanderBankMovementReadiness(source);
      return current.bankReady || current.menuReady;
    }, 8000, 150, signal);
    state = getSantanderBankMovementReadiness(source);
    if (state.bankReady) return { ok: true, alreadyOpen: true, ...state };
    let option = findSantanderBankMovementOption(source);
    if (!option) {
      // O menu Atualizações pode estar recolhido na página inicial.
      const updates = findIssCorretoraUpdatesButton(source);
      if (!updates) throw new Error('Santander COR: opção Movimento Bancario indisponível; retorne à página principal.');
      onStatus('MOVIMENTO BANCÁRIO COR — abrindo menu Atualizações...');
      if (!await Promise.resolve(trustedClick(updates)))
        throw new Error('Santander COR: menu Atualizações não pôde ser aberto.');
      const revealed = await waitForCondition(() => !!findSantanderBankMovementOption(source), 10000, 150, signal);
      if (!revealed) throw new Error('Santander COR: Movimento Bancario não apareceu no menu Atualizações.');
      option = findSantanderBankMovementOption(source);
    }
    if (!option) throw new Error('Santander COR: Movimento Bancario não encontrado no menu.');
    const targetId = String(option.id || '');
    const beforeGridCount = state.gridCount;
    onStatus('MOVIMENTO BANCÁRIO COR — abrindo Movimento Bancario...');
    emitDiagnostic(onLog, 'SANTANDER_BANK_NAV_START', 'Abrindo a rotina Movimento Bancario, não Contas a Pagar.', {targetId});
    const clicked = await Promise.resolve(trustedClick(option));
    if (!clicked) throw new Error('Santander COR: clique em Movimento Bancario recusado.');
    const isOpened = () => {
      const current = getSantanderBankMovementReadiness(source);
      // Se o Protheus não expõe o título da janela, a opção precisa sumir
      // da página principal E uma grade nova deve ser renderizada após o clique.
      return current.bankReady || (
        !current.accountsPayableOpen && !current.menuReady && current.gridCount > beforeGridCount
      );
    };
    const ready = await waitForCondition(isOpened, 30000, 180, signal);
    if (!ready || !isOpened())
      throw new Error('Santander COR: Movimento Bancario foi clicado, mas a tela não confirmou o carregamento.');
    state = getSantanderBankMovementReadiness(source);
    emitDiagnostic(onLog, 'SANTANDER_BANK_NAV_READY', 'Movimento Bancário carregado; rotina anterior encerrada.', {targetId, ...state});
    return { ok: true, targetId, alreadyOpen: false, ...state };
  }


  // Retorna da tela bancária à página inicial sem fechar lançamentos ainda editados.
  // Necessário tanto para a prévia inicial quanto antes de abrir Contas a Pagar.
  async function runSantanderBankReturnHome(doc, options) {
    const source=doc||document, opts=options||{};
    const signal=opts.signal;
    const key=opts.onTrustedKey;
    const click=opts.onTrustedClick;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=typeof opts.onLog==='function'?opts.onLog:()=>{};
    if(typeof key!=='function')throw new Error('Santander COR: comando ESC seguro indisponível.');
    let state=getSantanderBankMovementReadiness(source);
    if(state.accountsPayableOpen)
      return {ok:true,alreadyHome:false,accountsPayableOpen:true}; // A navegação bancária já sabe sair do Contas a Pagar.
    if(!state.bankReady)return {ok:true,alreadyHome:true};
    for(let attempt=1;attempt<=4;attempt++) {
      throwIfAborted(signal);
      const dialog=findSantanderBankTransferDialog(source);
      if(dialog) {
        const values=getSantanderBankDraftValues(dialog);
        if(!values)throw new Error('Santander COR: formulário bancário não pôde ser conferido antes de sair.');
        // Somente fecha um formulário sem documento, histórico ou valor lançado.
        const money=String(values.nValorTran||'').replace(/[R$\s.]/g,'').replace(',','.');
        const numeric=Number(money||'0');
        if(String(values.cDocTran||'').trim() || String(values.cHist100||'').trim() ||
            !Number.isFinite(numeric) || numeric!==0)
          throw new Error('Santander COR: janela de transferência contém dados; feche-a manualmente após conferir.');
      }
      // A tecla ESC é enviada ao elemento com foco. O log DB4A mostrou que
      // nas tentativas 1 a 3 o foco estava no BODY e o Protheus ignorou ESC.
      // Só após o clique humano na WA-TGRID o ESC saiu da rotina.
      // Portanto, antes do ESC, dar um clique CONFIÁVEL em uma célula da
      // grade bancária (seleção visual apenas; não altera lançamentos).
      if(!dialog && typeof click==='function') {
        const grid=findSantanderBankGrid(source);
        const focusCell=grid && grid.shadowRoot && grid.shadowRoot.querySelector('tbody tr td');
        if(focusCell) {
          const focused=!!(await Promise.resolve(click(focusCell)));
          emitDiagnostic(onLog,'SANTANDER_BANK_RETURN_GRID_FOCUS',
            'Grade bancaria ativada por clique confiavel antes de ESC.',
            {attempt,focused,gridId:String(grid.id||'')});
          if(focused)await abortableSleep(120,signal);
        } else {
          emitDiagnostic(onLog,'SANTANDER_BANK_RETURN_GRID_MISSING',
            'Grade bancária não disponível para ativação; tentando ESC sem clique.',{attempt});
        }
      }
      onStatus('SANTANDER COR — retornando à página inicial ('+attempt+'/4)...');
      if(!await Promise.resolve(key('Escape')))
        throw new Error('Santander COR: ESC não foi confirmado ao sair do Movimento Bancário.');
      const changed=await waitForCondition(()=>{
        const now=getSantanderBankMovementReadiness(source);
        return !now.bankReady || (dialog && !findSantanderBankTransferDialog(source));
      },4500,110,signal);
      state=getSantanderBankMovementReadiness(source);
      emitDiagnostic(onLog,'SANTANDER_BANK_RETURN_HOME_STEP','Conferindo saída da tela bancária.',
        {attempt,changed,bankReady:state.bankReady,dialogOpen:!!findSantanderBankTransferDialog(source)});
      if(!state.bankReady)return {ok:true,attempts:attempt,alreadyHome:false};
    }
    throw new Error('Santander COR: Movimento Bancário permaneceu aberto; retorne à página inicial antes de Contas a Pagar.');
  }

  // Santander COR: data-base operacional do Protheus DEVE ser a data
  // escolhida pelo usuario ANTES de qualquer movimentacao ou baixa.
  // Usa apenas os controles identificados na janela "TOTVS Linha Protheus".
  function parseSantanderProtheusBaseDate(value) {
    const text = String(value || '').trim();
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
    if (!match) return '';
    const day = Number(match[1]), month = Number(match[2]), year = Number(match[3]);
    const date = new Date(year, month - 1, day, 12);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? text : '';
  }

  // Data-base: leitura e clique possuem critérios diferentes. Um diálogo de
  // inclusão pode bloquear a barra global (inert/aria-hidden/blocked), sem
  // ocultá-la visualmente. Isso não torna sua data ilegível nem autoriza clique.
  function santanderBaseDateRendered(node, allowOffscreen=false) {
    if(!node||node.isConnected===false)return false;
    for(let p=node,i=0;p&&i<60;p=getComposedParentForState(p),i++){
      if(p.hidden===true||p.hasAttribute?.('hidden'))return false;
      const st=getElementView(p)?.getComputedStyle?.(p)||p.style||{};
      if(st.display==='none'||['hidden','collapse'].includes(st.visibility)||st.contentVisibility==='hidden'||(st.opacity!==undefined&&st.opacity!==''&&Number(st.opacity)<=0.001))return false;
    }
    // O host e seu botão nativo podem ter retângulos diferentes. Basta que
    // um esteja renderizado na viewport, sem coordenadas/medidas predefinidas.
    return [node,node.shadowRoot?.querySelector('button')].some(n=>{
      if(!n?.getBoundingClientRect)return false;
      const r=n.getBoundingClientRect(),v=getElementView(node);
      if(!r||r.width<=0||r.height<=0)return false;
      return allowOffscreen || !(v?.innerWidth>0&&(r.right<=0||r.left>=v.innerWidth)||v?.innerHeight>0&&(r.bottom<=0||r.top>=v.innerHeight));
    });
  }
  // Cabeçalho clássico e cabeçalho do workspace usam a mesma data operacional.
  // Abas de negócio, grades e diálogos de formulário nunca são cabeçalhos.
  function inspectSantanderBaseDateContext(node) {
    let main=null;const workspaces=[];
    const reject=(reason,p)=>({main:null,reason,ancestor:p?{id:p.id,tag:p.tagName,advpl:p.getAttribute('data-advpl')}:null,workspaces});
    let p=getComposedParentForState(node),i=0;
    for(;p&&i<60;p=getComposedParentForState(p),i++){
      const advpl=String(p.getAttribute?.('data-advpl')||'').toLowerCase();
      if(['WA-DIALOG','WA-WINDOW'].includes(p.tagName)){
        if(advpl!=='twindow'||!p.hasAttribute('opened')||main)return reject('nested-or-closed-dialog',p);
        main=p;
      }
      if(['WA-TAB-PAGE','WA-TAB-VIEW'].includes(p.tagName)){
        const expected=p.tagName==='WA-TAB-PAGE'?'tworkspace':'tworkspacefolder';
        if(main||advpl!==expected)return reject('business-tab-not-header',p);
        workspaces.push({id:p.id,tag:p.tagName,advpl});
      }
      if(['WA-TGRID','WA-TGETDADOS','WA-GRID','WA-TEXT-INPUT','WA-TCBROWSE','WA-TBROWSE'].includes(p.tagName))return reject('form-or-grid-not-header',p);
    }
    if(p)return reject('ancestor-depth-limit',p);
    if(!main)return reject('main-window-missing');
    return {main,reason:'',ancestor:null,workspaces};
  }
  function santanderBaseDateMain(node) {
    return inspectSantanderBaseDateContext(node).main;
  }
  function santanderBaseDateMainVisible(main){
    if(!main||main.isConnected===false)return false;
    // Contêineres podem ter display:contents/retângulo vazio com filhos visíveis.
    // Não exigir área do pai; a área e visibilidade do próprio botão são conferidas.
    for(let p=main,i=0;p&&i<60;p=getComposedParentForState(p),i++){
      if(p.hidden===true||p.hasAttribute?.('hidden'))return false;
      const st=getElementView(p)?.getComputedStyle?.(p)||p.style||{};
      if(st.display==='none'||['hidden','collapse'].includes(st.visibility)||st.contentVisibility==='hidden'||(st.opacity!==undefined&&st.opacity!==''&&Number(st.opacity)<=0.001))return false;
    }
    return true;
  }
  function inspectSantanderBaseDateHeader(node){
    const result={identity:'',anchors:[],labels:[]};
    try{
      if(!node||node.tagName!=='WA-BUTTON'||String(node.getAttribute('data-advpl')||'').toLowerCase()!=='tbutton')return result;
      const main=santanderBaseDateMain(node);
      if(!main||!santanderBaseDateMainVisible(main))return result;
      if(['COMP3078','COMP3007'].includes(node.id)){result.identity='known-id';return result;}
      // A barra da Corretora pode não expor F12/Sair. Reconhecer também empresa,
      // usuário e servidor na MESMA barra, sem fixar outro COMP nem aceitar datas de formulários.
      for(let p=getComposedParentForState(node),depth=0;p&&p!==main&&depth<12;p=getComposedParentForState(p),depth++){
        if(['WA-TAB-PAGE','WA-TAB-VIEW'].includes(p.tagName))break;
        if(!p.querySelectorAll)continue;
        const peers=Array.from(p.querySelectorAll('wa-button,wa-text-view')).filter(n=>n!==node&&santanderBaseDateMain(n)===main&&santanderBaseDateRendered(n));
        const labels=[...new Set(peers.flatMap(n=>[n.getAttribute('caption'),n.getAttribute('title'),n.shadowRoot?.querySelector('button')?.textContent,n.shadowRoot?.querySelector('label')?.textContent]).map(normalizeSantanderBankProtheusCaption).filter(Boolean))];
        const anchors=[];
        if(labels.includes('f12'))anchors.push('f12');
        if(labels.some(v=>/(?:^|\s)sair$/.test(v)))anchors.push('sair');
        if(labels.some(v=>/\bpositiva\b.*\b(?:corretora|administradora)\b/.test(v)))anchors.push('company');
        if(labels.some(v=>/(?:totvs|protheus).*(?:mssql|positiva)/.test(v)))anchors.push('server');
        if(peers.some(n=>n.tagName==='WA-BUTTON'&&String(n.getAttribute('data-advpl')||'').toLowerCase()==='tbutton'&&/^[a-z0-9]+(?:[._-][a-z0-9]+)+$/.test(normalizeSantanderBankProtheusCaption(n.getAttribute('caption')))))anchors.push('user');
        if(anchors.length>result.anchors.length){result.anchors=anchors;result.labels=labels.slice(0,30);}
        if(anchors.length>=2){result.identity='header-peers';return result;}
        // Algumas barras expõem apenas usuário e data. Exigir o botão de
        // usuário nessa barra, fora de diálogos/grades. A leitura abaixo exige
        // concordância entre todas as datas; o clique exige controle único.
        if(anchors.includes('user')&&isSantanderBaseDateCandidate(node)){result.identity='header-user-date';return result;}
      }
    }catch(e){result.error=String(e.message||e);}
    return result;
  }
  function santanderBaseDateHeaderIdentity(node){return inspectSantanderBaseDateHeader(node).identity;}
  function readSantanderProtheusBaseDateButtonText(node) {
    try {
      const caption=parseSantanderProtheusBaseDate(node.getAttribute('caption'));
      const inner=node.shadowRoot?.querySelector('button');
      const native=parseSantanderProtheusBaseDate(inner?.textContent||inner?.innerText);
      return caption&&native===caption?caption:'';
    }catch(_){return '';}
  }
  function isSantanderBaseDateCandidate(node){
    // IDs COMP são reutilizados pelo WebApp. Um ID conhecido pode passar a
    // representar empresa, usuário etc.; só texto com formato de data é candidato.
    // Datas inválidas ou divergentes ainda entram na validação e bloqueiam.
    const shape=v=>/^\d{2}\/\d{2}\/\d{4}$/.test(String(v||'').trim());
    return shape(node.getAttribute('caption'))||shape(node.shadowRoot?.querySelector('button')?.textContent);
  }
  function listSantanderProtheusHeaderDateButtons(doc) {
    const seen=new Set(),candidates=[];
    for(const root of collectRoots(doc||document)){
      let nodes=[];try{nodes=Array.from(root.querySelectorAll('wa-button'));}catch(_){}
      for(const node of nodes){
        if(seen.has(node))continue;seen.add(node);
        if(!isSantanderBaseDateCandidate(node))continue;
        const identity=santanderBaseDateHeaderIdentity(node);
        if(!identity)continue;
        // Não se exige que a barra esteja interativa durante um diálogo.
        // Renderização real, identidade e concordância caption/nativo são
        // suficientes para LEITURA; qualquer divergência permanece bloqueada.
        candidates.push({node,date:readSantanderProtheusBaseDateButtonText(node),identity,active:isElementStateActive(node),rendered:santanderBaseDateRendered(node,identity==='known-id')});
      }
    }
    return candidates;
  }
  function santanderCurrentHeaderDateCandidates(doc){
    return listSantanderProtheusHeaderDateButtons(doc).filter(x=>x.rendered);
  }
  function findSantanderProtheusBaseDateButton(doc) {
    const candidates=santanderCurrentHeaderDateCandidates(doc);
    // Clique para alterar continua restrito à barra ativa e inequívoca.
    return candidates.length===1&&candidates[0].date&&candidates[0].active&&santanderBaseDateRendered(candidates[0].node)&&!isControlLocked(candidates[0].node)?candidates[0].node:null;
  }
  function readSantanderProtheusBaseDate(doc) {
    const candidates=santanderCurrentHeaderDateCandidates(doc);
    return candidates.length&&candidates.every(x=>x.date&&x.date===candidates[0].date)?candidates[0].date:'';
  }
  // Diagnóstico separado: nunca participa da autorização de clique ou gravação.
  function diagnoseSantanderBaseDate(doc){
    const rows=[],seen=new Set();
    const view=n=>{
      const r=n.getBoundingClientRect(),st=getElementView(n)?.getComputedStyle?.(n)||{};
      return {id:n.id,tag:n.tagName,advpl:n.getAttribute('data-advpl'),connected:n.isConnected,
        rect:[r.left,r.top,r.width,r.height].map(Math.round),display:st.display,visibility:st.visibility,
        opacity:st.opacity,contentVisibility:st.contentVisibility,hidden:n.hasAttribute('hidden'),
        opened:n.hasAttribute('opened'),inert:n.hasAttribute('inert'),ariaHidden:n.getAttribute('aria-hidden'),
        blocked:n.hasAttribute('blocked'),state:n.getAttribute('state')};
    };
    for(const root of collectRoots(doc||document))for(const node of root.querySelectorAll('wa-button')){
      if(seen.has(node))continue;seen.add(node);
      if(!['COMP3078','COMP3007'].includes(node.id)&&!isSantanderBaseDateCandidate(node))continue;
      try{
        const identity=santanderBaseDateHeaderIdentity(node),active=isElementStateActive(node),rendered=santanderBaseDateRendered(node,identity==='known-id'),date=readSantanderProtheusBaseDateButtonText(node);
        const context=inspectSantanderBaseDateContext(node),main=context.main,mainRendered=santanderBaseDateMainVisible(main),parents=[],reasons=[];
        if(node.tagName!=='WA-BUTTON')reasons.push('wrong-tag');
        if(String(node.getAttribute('data-advpl')||'').toLowerCase()!=='tbutton')reasons.push('wrong-advpl');
        if(!main)reasons.push(context.reason||'main-window-not-identified');
        else if(!mainRendered)reasons.push('main-window-not-rendered');
        if(!identity)reasons.push('header-identity-rejected');
        if(!rendered)reasons.push('button-not-rendered');
        if(!isSantanderBaseDateCandidate(node))reasons.push('not-a-date-control');
        else if(!date)reasons.push('caption-native-invalid-or-disagree');
        for(let n=node,i=0;n&&i<60;n=getComposedParentForState(n),i++){
          const st=getElementView(n)?.getComputedStyle?.(n)||{};
          const obstacle=n.hidden||n.hasAttribute?.('hidden')||st.display==='none'||['hidden','collapse'].includes(st.visibility)||st.contentVisibility==='hidden'||(st.opacity!==undefined&&st.opacity!==''&&Number(st.opacity)<=0.001);
          if(i===0||n===main||['WA-DIALOG','WA-WINDOW','WA-TAB-PAGE','WA-TAB-VIEW','WA-TGRID','WA-TGETDADOS','WA-GRID','WA-TEXT-INPUT','WA-TCBROWSE','WA-TBROWSE'].includes(n.tagName)||obstacle){
            if(parents.length<16)parents.push({...view(n),depth:i,renderObstacle:!!obstacle});
          }
        }
        rows.push({...view(node),caption:parseSantanderProtheusBaseDate(node.getAttribute('caption')),
          native:parseSantanderProtheusBaseDate(node.shadowRoot?.querySelector('button')?.textContent),
          nativeButton:node.shadowRoot?.querySelector('button')?view(node.shadowRoot.querySelector('button')):null,
          context:{reason:context.reason,ancestor:context.ancestor,workspaces:context.workspaces},headerEvidence:inspectSantanderBaseDateHeader(node),active,rendered,viewportVisible:santanderBaseDateRendered(node),identity,eligible:isSantanderBaseDateCandidate(node)&&!!identity&&rendered&&!!date,reasons,rawCaption:String(node.getAttribute('caption')||'').slice(0,100),rawNative:String(node.shadowRoot?.querySelector('button')?.textContent||'').slice(0,100),main:main?{...view(main),rendered:mainRendered}:null,parents});
      }catch(e){rows.push({id:node.id,diagnosticError:String(e.message||e)});}
      if(rows.length>=20)return rows;
    }
    return rows;
  }
  function diagnoseInvoiceControls(doc){
    const out={dialogs:[],buttons:[],grids:[],viewport:{width:doc.documentElement?.clientWidth,height:doc.documentElement?.clientHeight,scrollX:doc.defaultView?.scrollX,scrollY:doc.defaultView?.scrollY}};
    const seen=new Set();
    const brief=n=>{if(!n)return null;const r=n.getBoundingClientRect?.(),st=getElementView(n)?.getComputedStyle?.(n)||{};return {id:n.id||null,tag:n.tagName,advpl:n.getAttribute?.('data-advpl'),caption:n.getAttribute?.('caption'),title:n.getAttribute?.('title'),rect:r?[r.left,r.top,r.width,r.height].map(Math.round):null,connected:n.isConnected,display:st.display,visibility:st.visibility,opacity:st.opacity,pointerEvents:st.pointerEvents,blocked:n.hasAttribute?.('blocked'),opened:n.hasAttribute?.('opened'),hidden:n.hasAttribute?.('hidden'),inert:n.hasAttribute?.('inert'),disabled:isControlLocked(n)};};
    for(const root of collectRoots(doc))for(const n of root.querySelectorAll('wa-dialog,wa-window,wa-button,wa-tgrid,wa-tgetdados,wa-tbrowse,wa-tcbrowse')){
      if(seen.has(n))continue;seen.add(n);
      try{
        if(['WA-DIALOG','WA-WINDOW'].includes(n.tagName)){if(out.dialogs.length<40)out.dialogs.push({...brief(n),active:isElementStateActive(n)});continue;}
        if(n.tagName!=='WA-BUTTON'){if(out.grids.length<30)out.grids.push({...brief(n),active:isElementStateActive(n),headers:[...n.shadowRoot?.querySelectorAll('thead th')||[]].map(h=>h.textContent.trim()),rows:n.shadowRoot?.querySelectorAll('tbody tr').length||0});continue;}
        const caption=invoiceOrderNorm(n.getAttribute('caption'));
        if(!['incluir','filtrar','filtro','filtros','atualizacoes','cancelar','salvar','confirmar','ok','outrasacoes'].includes(caption)||out.buttons.length>=60)continue;
        const native=getNativeActionTarget(n),r=native?.getBoundingClientRect?.();let hit=null;
        if(r){const x=r.left+r.width/2,y=r.top+r.height/2;hit=doc.elementFromPoint(x,y);while(hit?.shadowRoot&&typeof hit.shadowRoot.elementFromPoint==='function'){const inner=hit.shadowRoot.elementFromPoint(x,y);if(!inner||inner===hit)break;hit=inner;}}
        const parents=[];for(let p=n,i=0;p&&i<60;p=getComposedParentForState(p),i++)if(['WA-DIALOG','WA-WINDOW'].includes(p.tagName)||p.hasAttribute?.('blocked')||p.hasAttribute?.('hidden')||p.hasAttribute?.('inert'))parents.push(brief(p));
        out.buttons.push({...brief(n),active:isElementStateActive(n),ready:isIssControlReady(n),exposed:invoiceOrderExposed(n),native:brief(native),hit:brief(hit),parents,html:describeActionTarget(n)});
      }catch(e){out.error=String(e.message||e);}
    }
    return out;
  }
  function logInvoiceScreenSnapshot(doc,opts,phase,extra={}){
    // Apenas metadados dos controles relevantes; sem HTML completo ou conteúdo de PDFs.
    try{emitDiagnostic(opts.onLog,'NF_SCREEN_SNAPSHOT','Estado da tela e critérios de identificação.',{
      phase,...extra,visibility:doc.visibilityState,focus:doc.hasFocus?.(),
      baseDate:readSantanderProtheusBaseDate(doc),candidates:diagnoseSantanderBaseDate(doc),
      entryReady:invoiceEntryReady(doc),entryBrowseReady:invoiceEntryBrowseReady(doc),
      entryGrid:!!invoiceEntryGrid(doc),entryEmpty:invoiceEntryEmpty(doc),
      entryMarker:!!findInvoiceEntryMarker(doc),include:!!invoiceEntryIncludeButton(doc),
      draft:invoiceEntryDraftVisible(doc),picker:invoiceEntryPickerOpening(doc),payment:!!invoicePaymentScope(doc),
      filterManager:!!findIssFilterManagerMarker(doc),filterCreate:!!findIssFilterCreateDialog(doc),
      blockingAlert:hasSantanderBankBlockingAlert(doc),entryOption:describeActionTarget(findInvoiceEntryOption(doc)),controls:diagnoseInvoiceControls(doc)
    });}catch(e){emitDiagnostic(opts.onLog,'NF_DIAGNOSTIC_ERROR','Falha isolada no diagnóstico.',{phase,error:String(e.message||e)});}
  }

  function findSantanderProtheusBaseDateDialog(doc) {
    const source = doc || document;
    const candidates = listIssActiveNodes(source, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-DIALOG' && node.hasAttribute('opened') &&
      !!node.querySelector('wa-text-input[name="__dInfoData"]') &&
      !!node.querySelector('wa-button[caption="Confirmar"]'));
    return candidates.length === 1 ? candidates[0] : null;
  }

  function findSantanderProtheusBaseDateField(doc) {
    const dialog = findSantanderProtheusBaseDateDialog(doc);
    if (!dialog) return null;
    const fields = Array.from(dialog.querySelectorAll('wa-text-input[name="__dInfoData"]'))
      .filter((node) => node.getAttribute('type') === 'date' &&
        node.getAttribute('data-advpl') === 'tget' &&
        node.getAttribute('picture') === '@D 99/99/9999' && isElementStateActive(node));
    return fields.length === 1 ? fields[0] : null;
  }

  function findSantanderProtheusBaseDateConfirm(doc) {
    const dialog = findSantanderProtheusBaseDateDialog(doc);
    if (!dialog) return null;
    const buttons = Array.from(dialog.querySelectorAll('wa-button[caption="Confirmar"]'))
      .filter((node) => node.getAttribute('data-advpl') === 'tbrowsebutton' && isElementStateActive(node));
    return buttons.length === 1 ? buttons[0] : null;
  }

  async function ensureSantanderProtheusBaseDate(doc, expectedDate, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
    const trustedClick = opts.onTrustedClick;
    const trustedKey = opts.onTrustedKey;
    const wanted = parseSantanderProtheusBaseDate(expectedDate);
    if (!wanted) throw new Error('Santander COR: data selecionada inválida; rotina bloqueada.');
    if (typeof trustedClick !== 'function' || typeof trustedKey !== 'function')
      throw new Error('Santander COR: clique ou digitação confiável indisponíveis para corrigir a data-base.');
    throwIfAborted(signal);
    const state = getSantanderBankMovementReadiness(source);
    if (state.bankReady || state.accountsPayableOpen)
      throw new Error('Santander COR: volte à página inicial antes de ajustar a data-base.');
    const dateVisible = await waitForStableCondition(() => !!readSantanderProtheusBaseDate(source),
      6000, 120, 200, signal);
    if (!dateVisible) {
      emitDiagnostic(onLog, 'SANTANDER_BASE_DATE_NOT_FOUND',
        'Data-base nao confirmada na barra superior.',{candidates:diagnoseSantanderBaseDate(source)});
      throw new Error('Santander COR: data-base da barra superior não localizada ou divergente na página inicial.');
    }
    const current = readSantanderProtheusBaseDate(source);
    emitDiagnostic(onLog, 'SANTANDER_BASE_DATE_CHECK', 'Conferindo data-base do Protheus antes das duas etapas.',
      {currentDate:current,expectedDate:wanted,candidates:diagnoseSantanderBaseDate(source)});
    if (findSantanderProtheusBaseDateDialog(source))
      throw new Error('Santander COR: janela de data-base já estava aberta; confira manualmente antes de continuar.');
    if (current === wanted) return {ok:true,changed:false,date:wanted};
    if (!current) throw new Error('Santander COR: data-base deixou de estar confirmada; alteração bloqueada.');
    onStatus('SANTANDER COR — ajustando data-base do Protheus para '+wanted+'...');
    const button = findSantanderProtheusBaseDateButton(source);
    if (!button || readSantanderProtheusBaseDateButtonText(button)!==current ||
        readSantanderProtheusBaseDate(source)!==current || !await Promise.resolve(trustedClick(button)))
      throw new Error('Santander COR: clique no botão da data-base recusado ou alvo ambíguo.');
    const opened = await waitForCondition(() =>
      !!findSantanderProtheusBaseDateField(source) && !!findSantanderProtheusBaseDateConfirm(source),
      8500, 100, signal);
    if (!opened) throw new Error('Santander COR: janela de alteração da data-base não abriu corretamente.');
    const field = findSantanderProtheusBaseDateField(source);
    // Não alterar Grupo, Filial, Ambiente ou Papel de Trabalho.
    if (readIssFilterTextControl(field) !== wanted) {
      const written = await dispatchIssFilterDateControl(field, wanted, {
        signal,onTrustedClick:trustedClick,onTrustedKey:trustedKey,onLog,
        resolveControl: () => findSantanderProtheusBaseDateField(source)
      });
      if (!written && readIssFilterTextControl(findSantanderProtheusBaseDateField(source)) !== wanted)
        throw new Error('Santander COR: data-base não foi preenchida corretamente. Confirmar bloqueado.');
    }
    // Confirmação independente, inclusive se a máscara atualizou o campo sozinha.
    const confirmedField = await waitForStableCondition(() =>
      readIssFilterTextControl(findSantanderProtheusBaseDateField(source)) === wanted,
      2500, 80, 200, signal);
    if (!confirmedField) throw new Error('Santander COR: data-base divergente após digitação; Confirmar bloqueado.');
    const confirm = findSantanderProtheusBaseDateConfirm(source);
    if (!confirm || !await Promise.resolve(trustedClick(confirm)))
      throw new Error('Santander COR: botão Confirmar da data-base não foi acionado.');
    // Não repetir confirmação: observar resultado real na barra superior.
    const updated = await waitForStableCondition(() =>
      !findSantanderProtheusBaseDateDialog(source) && readSantanderProtheusBaseDate(source) === wanted,
      12000, 130, 300, signal);
    if (!updated)
      throw new Error('Santander COR: Protheus não confirmou a nova data-base; rotina interrompida.');
    emitDiagnostic(onLog, 'SANTANDER_BASE_DATE_UPDATED', 'Data-base do Protheus confirmada.',
      {previousDate:current,date:wanted,changed:true});
    return {ok:true,changed:true,date:wanted,previousDate:current};
  }

  // Movimento Bancário tem cabeçalhos e marcador próprios. Reutilize a
  // criação CONFIÁVEL do filtro, não a validação de Contas a Pagar.
  function findSantanderBankGrid(doc) {
    const grids=listIssActiveNodes(doc || document, node=>String(node.tagName||'').toUpperCase()==='WA-TGRID');
    const matching=grids.filter(grid=>{
      if(!grid.shadowRoot)return false;
      const heads=Array.from(grid.shadowRoot.querySelectorAll('thead th')).map(th=>normalizeText(th.innerText||th.textContent||''));
      return heads.includes('natureza') && heads.some(h=>h==='dt movimen'||h==='dt movimento') &&
        heads.some(h=>h==='numerario'||h==='numerari') && heads.some(h=>h.startsWith('vlr.movim'));
    });
    return matching.length===1?matching[0]:null;
  }

  function findSantanderBankFilterButton(doc) {
    if(!getSantanderBankMovementReadiness(doc).bankReady)return null;
    const candidates=listIssActiveNodes(doc||document,node=>{
      const tag=String(node.tagName||'').toUpperCase();
      return tag==='WA-BUTTON' || tag==='WA-TEXT-VIEW';
    }).filter(node=>normalizeSantanderBankProtheusCaption(node.getAttribute('title')||node.getAttribute('caption'))==='filtrar');
    return chooseIssReadyControl(candidates);
  }

  function getSantanderBankFilterRules(date) {
    const day=String(date||'').trim();
    if(!/^\d{2}\/\d{2}\/\d{4}$/.test(day)||!isSantanderBankDocumentDateConsistent(day,day.slice(6)+day.slice(3,5)+day.slice(0,2)))
      throw new Error('Movimento Bancário COR: data do extrato inválida.');
    return [
      {field:'DT Movimen',operator:'Igual a',value:day,valueType:'date'},
      {field:'Numerario',operator:'Diferente de',value:'01'}
    ];
  }

  // Movimento Bancario tambem remove completamente a WA-TGRID quando o
  // filtro nao encontra lancamentos. A mensagem "Sem registros" indica um
  // browse vazio valido, desde que a rotina bancaria e o banner estejam
  // ativos e nenhum gerenciador/modal de filtro esteja aberto.
  function isSantanderBankBrowseEmpty(doc) {
    const source=doc||document;
    if (!getSantanderBankMovementReadiness(source).bankReady) return false;
    if (findIssFilterManagerMarker(source) || findIssFilterCreateDialog(source)) return false;
    const marker=findActiveTextMarker(source,'sem registros para o filtro selecionado',{preferLeaf:true});
    if (!marker) return false;
    const grid=findSantanderBankGrid(source);
    if (!grid || !grid.shadowRoot) return true;
    return !Array.from(grid.shadowRoot.querySelectorAll('tbody tr')).some(row=>
      Array.from(row.querySelectorAll('td')).some(cell=>{
        const content=String(cell.textContent||'').trim();
        return content && !/^(?:nenhum|sem registros|nao ha|não há|no records|no data)/i.test(content);
      }));
  }

  function isSantanderBankEmptyFilterState(doc) {
    const source=doc||document;
    return !!findIssFilterBanner(source) && isSantanderBankBrowseEmpty(source);
  }

  function isSantanderBankFilterApplied(doc,rules) {
    if(!findIssFilterBanner(doc)) return false;
    if(isSantanderBankEmptyFilterState(doc)) return true;
    if(!findSantanderBankGrid(doc))return false;
    // Confirma valores reais do browse, sem depender do nome abreviado do
    // cabeçalho ("DT Movimen" e "Numerari" variam conforme a versão).
    const grid=findSantanderBankGrid(doc);
    const trs=grid&&grid.shadowRoot&&grid.shadowRoot.querySelectorAll('tbody tr');
    if(!trs)return false;
    const data=String(rules[0]&&rules[0].value||'');
    const entries=readSantanderBankGridPage(doc);
    if(entries.length)return entries.every(row=>row.date===data&&String(row.type||'').trim()!=='01');
    // Se a grade está completamente vazia, o filtro continua válido.
    return !Array.from(trs).some(row=>Array.from(row.querySelectorAll('td')).some(td=>String(td.textContent||'').trim()));
  }

  function parseSantanderBankProtheusMoney(value) {
    const text=String(value||'').replace(/\s/g,'').replace(/R\$/gi,'').replace(/\./g,'').replace(',','.');
    if(!/^-?\d+(?:\.\d{1,2})?$/.test(text))throw new Error('Movimento Bancário COR: valor ilegível na grade: '+String(value));
    const cents=Math.round(Number(text)*100);
    if(!Number.isSafeInteger(cents))throw new Error('Movimento Bancário COR: valor fora do limite seguro.');
    return Math.abs(cents);
  }

  function readSantanderBankGridPage(doc) {
    const grid=findSantanderBankGrid(doc);
    if(!grid||!grid.shadowRoot) {
      if(isSantanderBankEmptyFilterState(doc)) return [];
      throw new Error('Movimento Bancário COR: grade filtrada não disponível.');
    }
    const root=grid.shadowRoot;
    const headers=Array.from(root.querySelectorAll('thead th')).map(th=>normalizeText(th.innerText||th.textContent||''));
    const index=(...options)=>headers.findIndex(h=>options.some(opt=>h===normalizeText(opt)||h.startsWith(normalizeText(opt))));
    const indices={date:index('DT Movimen','DT Movimento'),type:index('Numerario','Numerari'),
      value:index('Vlr.Movim','Vlr.Movimento'),nature:index('Natureza'),bank:index('Banco'),
      agency:index('Agencia','Agência'),account:index('Conta Banco'),
      cheque:index('Num Cheque'),document:index('Documento'),history:index('Historico','Histórico')};
    if(Object.values(indices).some(i=>i<0))throw new Error('Movimento Bancário COR: colunas necessárias ausentes da grade ('+JSON.stringify(indices)+').');
    const rows=[];
    for(const tr of root.querySelectorAll('tbody tr')){
      const cells=Array.from(tr.querySelectorAll('td'));
      if(cells.length<=Math.max(...Object.values(indices)))continue;
      const val=(field)=>String(cells[indices[field]].innerText||cells[indices[field]].textContent||'').trim();
      const date=val('date');
      if(!/^\d{2}\/\d{2}\/\d{4}$/.test(date))continue;
      const result={date,type:val('type'),valueCents:parseSantanderBankProtheusMoney(val('value')),
        nature:val('nature'),bank:val('bank'),agency:val('agency'),account:val('account'),
        cheque:val('cheque'),document:val('document'),history:val('history')};
      result.identity=[result.date,result.type,result.valueCents,result.nature,result.bank,result.agency,
        result.account,result.cheque,result.document,result.history].join('|');
      rows.push(result);
    }
    return rows;
  }

  // Atalho conservador: uma grade curta só é completa quando início, fim
  // e retorno ao início coincidem integralmente. Caso contrário, paginação original.
  async function collectSantanderBankGridRecords(doc,options) {
    const source=doc||document,opts=options||{},signal=opts.signal;
    const started=Date.now();
    const read=()=>readSantanderBankGridPage(source);
    const fingerprint=rows=>JSON.stringify(rows.map(r=>r.identity));
    const first=read();
    if(!first.length){
      if(!isSantanderBankEmptyFilterState(source))throw Error('Movimento Bancário: grade vazia sem confirmação do filtro.');
      return [];
    }
    const checkPage=()=>{
      assertIssGridUnblocked(source);
      if(hasSantanderBankBlockingAlert(source)||findSantanderBankTransferDialog(source))throw Error('Movimento Bancário: janela impede leitura da grade.');
      const grid=findSantanderBankGrid(source),rows=read();
      if(!grid||!rows.length||!findIssFilterBanner(source)||
        (opts.expectedDate&&rows.some(r=>r.date!==opts.expectedDate||r.type==='01')))
        throw Error('Movimento Bancário: grade ou filtro mudou durante a leitura.');
      return {grid,rows,fingerprint:fingerprint(rows)};
    };
    const stablePage=async()=>{
      let last=null,since=0;
      const ok=await waitForCondition(()=>{try{
        const p=checkPage();if(!last||last.grid!==p.grid||last.fingerprint!==p.fingerprint)since=Date.now();last=p;
        return Date.now()-since>=350;
      }catch(_){last=null;since=0;return false;}},8000,80,signal);
      if(!ok||!last)throw Error('Movimento Bancário: grade não estabilizou.');return last;
    };
    const move=async(action,before)=>{
      const target=findIssGridNavigationButton(source,action,findSantanderBankGrid);
      if(!target||!isIssControlReady(target)||!invoiceOrderExposed(target))return null;
      const validate=()=>{const p=checkPage();if(p.grid!==before.grid||p.fingerprint!==before.fingerprint||findIssGridNavigationButton(source,action,findSantanderBankGrid)!==target)throw Error('Grade mudou antes do clique.');};
      if(!await invoiceOrderGuardedClick(target,validate,opts))return null;
      // Em uma posição de limite não há mudança de conteúdo: aguardar o ERP
      // antes de concluir que o extremo é igual. Não repetir cliques de página.
      await abortableSleep(1800,signal);
      return stablePage();
    };
    if(first.length<=8&&typeof opts.onTrustedClick==='function'){
      try{
        const initial=await stablePage();
        const top=await move('top',initial);
        const bottom=top&&await move('bottom',top);
        if(top&&bottom&&top.fingerprint===bottom.fingerprint){
          const restored=await move('top',bottom);
          if(restored&&restored.fingerprint===top.fingerprint&&restored.rows.length===new Set(restored.rows.map(r=>r.identity)).size){
            emitDiagnostic(opts.onLog,'SANTANDER_BANK_GRID_SHORT','Grade curta: início, fim e retorno conferidos.',{rows:restored.rows.length,durationMs:Date.now()-started});
            return restored.rows;
          }
        }
      }catch(error){throwIfAborted(signal);emitDiagnostic(opts.onLog,'SANTANDER_BANK_GRID_FALLBACK','Atalho não confirmou todos os registros; leitura completa.',{reason:String(error.message||error)});}
    }
    // Não alterar a rotina de filtros nem a estratégia original para grades grandes.
    if(hasSantanderBankBlockingAlert(source)||findSantanderBankTransferDialog(source))throw Error('Movimento Bancário: janela impede leitura completa da grade.');
    const records=await collectIssProtheusGridRecords(source,{...opts,
      readPage:read,gridResolver:findSantanderBankGrid});
    if(opts.expectedDate&&records.some(r=>r.date!==opts.expectedDate||r.type==='01'))throw Error('Movimento Bancário: leitura contém registros fora do filtro.');
    emitDiagnostic(opts.onLog,'SANTANDER_BANK_GRID_FULL','Leitura completa da grade concluída.',{rows:records.length,durationMs:Date.now()-started});
    return records;
  }

  function correlateSantanderBankWithProtheus(report,records) {
    const source=report||{},list=Array.isArray(records)?records:[];
    const entries=source.identified||[];
    const norm=value=>normalizeSantanderBankHistory(String(value||''));
    // Uma linha existente não pode quitar dois lançamentos iguais: usa cada
    // registro no máximo uma vez, inclusive quando duas tarifas são idênticas.
    const used=new Set();
    const matched=entries.map(entry=>{
      const m=entry.model;
      const targetDoc=String(entry.documentNumber||'');
      const rows=list.map((row,index)=>({row,index})).filter(({row})=>
        row.date===source.statementDate &&
        (String(row.cheque||'').trim()===targetDoc || String(row.document||'').trim()===targetDoc));
      const onSide=row=>{
        if(m.category==='tarifa')return !!m.targetBank &&
          row.bank===m.targetBank && (!m.targetAgency||row.agency===m.targetAgency) &&
          (!m.targetAccount||row.account===m.targetAccount) &&
          (!m.targetNature||row.nature===m.targetNature);
        return [[m.sourceBank,m.sourceAgency,m.sourceAccount,m.sourceNature],
          [m.targetBank,m.targetAgency,m.targetAccount,m.targetNature]].some(([bank,ag,acct,nature])=>
          bank&&row.bank===bank&&(!ag||row.agency===ag)&&(!acct||row.account===acct)&&(!nature||row.nature===nature));
      };
      const kind=m.category==='tarifa'?'M1':'TB';
      const exact=rows.filter(({row,index})=>!used.has(index) &&
        row.valueCents===Math.abs(entry.valueCents) &&
        norm(row.history)===norm(m.alias) && onSide(row) && norm(row.type)===kind);
      if(exact.length)used.add(exact[0].index);
      const occupied=rows.some(({row})=>norm(row.type)===kind &&
        (m.category==='tarifa'
          // Uma tarifa com mesma data/documento/histórico/valor e conta
          // diferente é CONFERIR, nunca autorização para gravar duplicata.
          ? norm(row.history)===norm(m.alias)&&row.valueCents===Math.abs(entry.valueCents)
          : onSide(row)));
      return {...entry,bankStatus:exact.length?'JA_LANCADO':occupied?'CONFERIR':'PENDENTE',
        existingCount:exact.length,documentConflict:occupied&&!exact.length};
    });
    return {entries:matched,already:matched.filter(x=>x.bankStatus==='JA_LANCADO'),
      pending:matched.filter(x=>x.bankStatus==='PENDENTE'),review:matched.filter(x=>x.bankStatus==='CONFERIR'),
      gridCount:list.length};
  }


  // Tarifas são lançadas exclusivamente pelo +Pagar, depois de todas as
  // transferências. Os dados vêm da linha APROVADA na conferência inicial.
  const SANTANDER_BANK_PAY_FIELDS=Object.freeze([
    ['E5_DATA','date'],['E5_MOEDA','numerario'],['E5_VALOR','value'],
    ['E5_NATUREZ','nature'],['E5_BANCO','bank'],['E5_AGENCIA','agency'],
    ['E5_CONTA','account'],['E5_DOCUMEN','document'],['E5_HISTOR','history']
  ]);
  function getSantanderBankFeePlan(report) {
    const entry=report&&Array.isArray(report.identified)&&report.identified[0];
    if(!entry||entry.category!=='tarifa'||entry.status!=='identificado'||!entry.model||
       !Number.isSafeInteger(entry.valueCents)||entry.valueCents>=0)
      throw new Error('Tarifas COR: lançamento não é uma tarifa negativa identificada no relatório.');
    const m=validateSantanderBankModels([entry.model])[0];
    const date=String(report.statementDate||'');
    const document=String(entry.documentNumber||'');
    if(!isSantanderBankDocumentDateConsistent(date,document) ||
       !m.targetBank||!m.targetAgency||!m.targetAccount||!m.targetNature)
      throw new Error('Tarifas COR: data, documento ou regra de conta bancária incompletos.');
    return {rowNumber:entry.rowNumber,date,valueCents:Math.abs(entry.valueCents),
      values:{E5_DATA:date,E5_MOEDA:'M1',E5_VALOR:Math.abs(entry.valueCents),
        E5_NATUREZ:m.targetNature,E5_BANCO:m.targetBank,E5_AGENCIA:m.targetAgency,
        E5_CONTA:m.targetAccount,E5_DOCUMEN:document,E5_HISTOR:m.alias}};
  }
  // Uma única leitura do DOM/Shadow DOM por conferência, evitando dezenas
  // de varreduras em cada campo e as demoras do Protheus sob carga.
  // O Protheus pode montar o cabeçalho e os inputs +Pagar em momentos
  // diferentes. Observar o estado parcial evita clicar no botão outra vez
  // quando uma abertura já foi iniciada (COR ou ADM).
  function inspectSantanderBankPayOpeningState(doc) {
    const source=doc||document;
    const nodes=listIssActiveNodes(source,node=>
      ['WA-TEXT-INPUT','WA-TEXT-VIEW','WA-BUTTON'].includes(String(node.tagName||'').toUpperCase()));
    const markers=nodes.filter(node=>
      String(node.tagName||'').toUpperCase()==='WA-TEXT-VIEW'&&
      normalizeSantanderBankProtheusCaption(node.getAttribute('caption')||node.getAttribute('title'))
        .includes('movimentacao bancaria - pagar'));
    const payDialogs=listIssActiveNodes(source,node=>
      String(node.tagName||'').toUpperCase()==='WA-DIALOG'&&
      node.hasAttribute&&node.hasAttribute('opened')&&
      normalizeSantanderBankProtheusCaption(node.getAttribute('title')).includes('movimentacao bancaria - pagar'));
    const fields={},missing=[],ambiguous=[];
    for(const [name] of SANTANDER_BANK_PAY_FIELDS){
      const matches=nodes.filter(node=>String(node.tagName||'').toUpperCase()==='WA-TEXT-INPUT'&&
        String(node.getAttribute('name')||'').replace(/^M->/,'')===name);
      fields[name]=chooseIssReadyControl(matches);
      if(!matches.length)missing.push(name);
      else if(matches.length>1||!fields[name])ambiguous.push(name);
    }
    const buttons=nodes.filter(node=>String(node.tagName||'').toUpperCase()==='WA-BUTTON'&&
      node.getAttribute('data-advpl')==='tbrowsebutton');
    const saves=buttons.filter(node=>normalizeSantanderBankProtheusCaption(node.getAttribute('caption'))==='salvar');
    const cancels=buttons.filter(node=>normalizeSantanderBankProtheusCaption(node.getAttribute('caption'))==='cancelar');
    const ready=missing.length===0&&ambiguous.length===0&&saves.length>0&&cancels.length>0;
    // Nove nomes E5_ únicos identificam a ficha com segurança mesmo quando
    // o título ainda não apareceu (ou o ERP varia a grafia do título).
    const partial=markers.length>0||payDialogs.length>0||SANTANDER_BANK_PAY_FIELDS.length-missing.length>0;
    return {source,nodes,markers,payDialogs,fields,buttons,ready,partial,missing,ambiguous,
      saveCount:saves.length,cancelCount:cancels.length};
  }
  function inspectSantanderBankPayForm(doc) {
    const state=inspectSantanderBankPayOpeningState(doc);
    if(!state.ready)return null;
    return {source:state.source,marker:state.markers[0]||state.fields.E5_MOEDA,
      fields:state.fields,buttons:state.buttons};
  }
  function summarizeSantanderBankPayOpeningState(doc) {
    const s=inspectSantanderBankPayOpeningState(doc);
    return {ready:s.ready,partial:s.partial,markerCount:s.markers.length,payDialogCount:s.payDialogs.length,
      identifiedFields:SANTANDER_BANK_PAY_FIELDS.length-s.missing.length,
      missingFields:s.missing,ambiguousFields:s.ambiguous,
      saveCount:s.saveCount,cancelCount:s.cancelCount,
      transferOpen:!!findSantanderBankTransferDialog(doc),
      blockingAlert:hasSantanderBankBlockingAlert(doc)};
  }
  function findSantanderBankPayField(doc,name) {
    const form=inspectSantanderBankPayForm(doc);
    return form&&form.fields[name]||null;
  }
  function findSantanderBankPayForm(doc) {
    return inspectSantanderBankPayForm(doc);
  }
  function findSantanderBankPayButton(doc,caption) {
    const form=inspectSantanderBankPayForm(doc);
    if(!form)return null;
    const expected=normalizeSantanderBankProtheusCaption(caption);
    const candidates=form.buttons.filter(node=>normalizeSantanderBankProtheusCaption(node.getAttribute('caption'))===expected);
    const exact=candidates.filter(node=>node.id===(expected==='salvar'?'COMP6047':'COMP6048'));
    if(exact.length)return chooseIssReadyControl(exact);
    let parent=form.marker.parentElement;
    for(let depth=0;parent&&depth<12;depth++){
      if(typeof parent.contains==='function'){
        const inside=candidates.filter(node=>parent.contains(node));
        if(inside.length===1)return chooseIssReadyControl(inside);
        if(inside.length>1)return null;
      }
      parent=parent.parentElement||(parent.getRootNode&&parent.getRootNode().host);
    }
    return null;
  }
  function findSantanderBankPayLauncher(doc) {
    if(!getSantanderBankMovementReadiness(doc).bankReady || findSantanderBankTransferDialog(doc)) return null;
    const matches=listIssActiveNodes(doc||document,node=>
      String(node.tagName||'').toUpperCase()==='WA-BUTTON'&&
      normalizeSantanderBankProtheusCaption(node.getAttribute('caption'))==='pagar'&&
      node.getAttribute('data-advpl')==='tbrowsebutton');
    return chooseIssReadyControl(matches);
  }
  function readSantanderBankPayForm(doc) {
    const form=inspectSantanderBankPayForm(doc);
    if(!form)return null;
    const values={};
    for(const [name] of SANTANDER_BANK_PAY_FIELDS)
      values[name]=readIssSettlementFieldValue(form.fields[name]);
    return values;
  }
  function getSantanderBankPayMismatches(plan,form) {
    if(!plan||!form)return ['formulario indisponivel'];
    return SANTANDER_BANK_PAY_FIELDS.map(([name])=>name).filter(name=>{
      const expected=plan.values[name];
      if(name==='E5_VALOR')return parseSantanderSettlementFieldCents(form[name])!==plan.valueCents;
      return String(form[name]||'').trim()!==String(expected);
    });
  }
  function isSantanderBankPayEmpty(doc,date) {
    const form=readSantanderBankPayForm(doc);
    if(!form||hasSantanderBankBlockingAlert(doc))return false;
    // A data pode ser conservada. O numerário e valor devem ser zerados após
    // a gravação; nunca aceitar só um modal desaparecido como sucesso.
    return form.E5_MOEDA.trim()==='' &&
      (form.E5_VALOR.trim()==='' || parseSantanderSettlementFieldCents(form.E5_VALOR)===0) &&
      parseSantanderProtheusBaseDate(form.E5_DATA)===parseSantanderProtheusBaseDate(date);
  }
  async function cancelSantanderBankTransferForFees(doc,date,options) {
    const opts=options||{},signal=opts.signal;
    const dialog=findSantanderBankTransferDialog(doc);
    if(!dialog)return;
    if(!await waitForStableCondition(()=>isSantanderBankTransferFormEmpty(doc,date),6000,90,300,signal))
      throw new Error('Tarifas COR: transferência possui dados; não pode ser descartada para abrir +Pagar.');
    const button=findSantanderBankTransferCancelButton(dialog);
    if(!button||!await Promise.resolve(opts.onTrustedClick(button)))
      throw new Error('Tarifas COR: não foi possível cancelar transferência vazia.');
    if(!await waitForStableCondition(()=>!findSantanderBankTransferDialog(doc),8000,90,250,signal))
      throw new Error('Tarifas COR: transferência não fechou após Cancelar.');
  }
  async function openSantanderBankPayForm(doc,date,options) {
    const opts=options||{},signal=opts.signal,click=opts.onTrustedClick;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=opts.onLog;
    if(typeof click!=='function')throw new Error('Tarifas COR/ADM: clique confiável indisponível.');
    const existing=findSantanderBankPayForm(doc);
    if(existing){
      if(!isSantanderBankPayEmpty(doc,date))
        throw new Error('Tarifas COR/ADM: formulário +Pagar já contém dados; não sobrescrever.');
      return {alreadyOpen:true};
    }
    await cancelSantanderBankTransferForFees(doc,date,opts);
    // O clique pode ser aceito pelo Edge sem que o Protheus abra a ficha.
    // Repetir só quando NENHUM indício da janela estiver visível.
    emitDiagnostic(onLog,'SANTANDER_BANK_PAY_INITIAL_DELAY','Aguardando 1 segundo antes da primeira tentativa de +Pagar.',{delayMs:1000});
    await abortableSleep(1000,signal);
    const maxAttempts=3;
    for(let attempt=1;attempt<=maxAttempts;attempt++){
      throwIfAborted(signal);
      if(findSantanderBankPayForm(doc)){
        if(!isSantanderBankPayEmpty(doc,date))
          throw new Error('Tarifas COR/ADM: formulário +Pagar contém dados; não sobrescrever.');
        return {alreadyOpen:attempt===1,attempts:attempt-1};
      }
      let state=summarizeSantanderBankPayOpeningState(doc);
      if(state.blockingAlert)
        throw new Error('Tarifas COR/ADM: o Protheus exibiu um aviso; confira a janela antes de tentar novamente.');
      if(state.transferOpen)
        throw new Error('Tarifas COR/ADM: janela de transferência reapareceu; +Pagar bloqueado.');
      if(state.partial){
        // Título ou campos E5 montados: nunca clicar de novo nessa situação.
        emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN_PARTIAL',
          'Janela +Pagar detectada parcialmente; aguardando sem repetir o clique.',{attempt,...state});
        if(await waitForStableCondition(()=>!!findSantanderBankPayForm(doc),12000,120,300,signal)){
          emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN',
            'Ficha +Pagar ficou pronta sem novo clique.',{attempt,...summarizeSantanderBankPayOpeningState(doc)});
          return {alreadyOpen:true,attempts:attempt-1};
        }
        throw new Error('Tarifas COR/ADM: +Pagar abriu parcialmente, mas nem todos os campos ficaram prontos. Confira a janela (nenhum clique repetido).');
      }
      // Após a primeira tentativa, o Protheus pode estar remontando a
      // barra do browse. Aguardar reaparecer, em vez de desistir de imediato.
      if(!findSantanderBankPayLauncher(doc) && !state.partial){
        await waitForCondition(()=>!!findSantanderBankPayLauncher(doc)||
          summarizeSantanderBankPayOpeningState(doc).partial,4000,170,signal);
      }
      if(findSantanderBankPayForm(doc)){
        if(!isSantanderBankPayEmpty(doc,date))throw new Error('Tarifas COR/ADM: formulário +Pagar já contém dados; não sobrescrever.');
        return {alreadyOpen:true,attempts:attempt-1};
      }
      state=summarizeSantanderBankPayOpeningState(doc);
      if(state.partial){
        if(await waitForStableCondition(()=>!!findSantanderBankPayForm(doc),12000,120,350,signal))
          return {alreadyOpen:true,attempts:attempt-1};
        throw new Error('Tarifas COR/ADM: +Pagar abriu parcialmente enquanto a barra carregava; não repetir clique.');
      }
      if(state.blockingAlert||state.transferOpen)
        throw new Error('Tarifas COR/ADM: outra janela ativa impediu a abertura do +Pagar.');
      const launcher=findSantanderBankPayLauncher(doc);
      if(!launcher)
        throw new Error('Tarifas COR/ADM: botão +Pagar não encontrado/indisponível na Movimentação Bancária.');
      onStatus('MOVIMENTO BANCÁRIO — abrindo +Pagar (tentativa '+attempt+'/'+maxAttempts+')...');
      emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN_ATTEMPT',
        'Tentativa de abertura da ficha +Pagar, sem lançamentos.',{attempt,maxAttempts,...state});
      const clicked=!!await Promise.resolve(click(launcher));
      emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN_CLICK',
        'Clique de abertura retornou; aguardando resultado no Protheus.',{attempt,clicked});
      if(await waitForStableCondition(()=>!!findSantanderBankPayForm(doc),9000,120,350,signal)){
        emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN',
          'Janela específica +Pagar com campos identificados.',{attempt,...summarizeSantanderBankPayOpeningState(doc)});
        return {alreadyOpen:false,attempts:attempt};
      }
      // A resposta do clique é apenas um sinal de transporte; confira o DOM
      // antes de decidir se é seguro fazer uma nova tentativa.
      state=summarizeSantanderBankPayOpeningState(doc);
      emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN_RECHECK',
        'Formulário não ficou completo após o clique; verificando se há abertura parcial.',
        {attempt,clicked,...state});
      if(state.partial){
        if(await waitForStableCondition(()=>!!findSantanderBankPayForm(doc),12000,120,350,signal)){
          emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN',
            'Abertura tardia da ficha +Pagar confirmada.',{attempt,...summarizeSantanderBankPayOpeningState(doc)});
          return {alreadyOpen:false,attempts:attempt};
        }
        throw new Error('Tarifas COR/ADM: janela +Pagar parcialmente aberta; não repetir clique para não fechar ou duplicar a ação.');
      }
      if(state.blockingAlert||state.transferOpen)
        throw new Error('Tarifas COR/ADM: Protheus mudou de estado durante +Pagar; nova tentativa bloqueada.');
      if(attempt<maxAttempts){
        await abortableSleep(750,signal);
        const beforeRetry=summarizeSantanderBankPayOpeningState(doc);
        if(beforeRetry.partial||beforeRetry.blockingAlert||beforeRetry.transferOpen)
          continue; // próximo ciclo apenas revalida; nunca clica às cegas
        emitDiagnostic(onLog,'SANTANDER_BANK_PAY_OPEN_RETRY_SAFE',
          'Nenhum elemento +Pagar apareceu; nova tentativa autorizada.',{attempt,nextAttempt:attempt+1});
      }
    }
    throw new Error('Tarifas COR/ADM: +Pagar não abriu após 3 tentativas verificadas; nenhum Salvar foi enviado.');
  }
  async function saveSantanderBankFee(doc,report,options) {
    const opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick,text=opts.onTrustedText,key=opts.onTrustedKey;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=opts.onLog;
    if(![click,text,key].every(fn=>typeof fn==='function'))
      throw new Error('Tarifas COR: comandos confiáveis incompletos; Salvar bloqueado.');
    const plan=getSantanderBankFeePlan(report);
    throwIfAborted(signal);
    await openSantanderBankPayForm(doc,plan.date,opts);
    const read=()=>readSantanderBankPayForm(doc);
    const field=name=>findSantanderBankPayField(doc,name);
    if(!read())throw new Error('Tarifas COR: formulário +Pagar não disponível.');
    async function repair(name){
      throwIfAborted(signal);
      const control=field(name);
      if(!control)throw new Error('Tarifas COR: campo '+name+' indisponível; Salvar bloqueado.');
      if(name==='E5_DATA'){
        await dispatchIssFilterDateControl(control,plan.date,{signal,onTrustedClick:click,
          onTrustedKey:key,onLog,resolveControl:()=>field(name)});
      } else if(name==='E5_VALOR'){
        if(!await Promise.resolve(click(control))||!focusIssFilterTextControl(control))
          throw new Error('Tarifas COR: valor não recebeu foco; Salvar bloqueado.');
        await Promise.resolve(text((plan.valueCents/100).toFixed(2).replace('.',','),control));
        if(field(name)&&hasIssInputFocus(field(name))) await Promise.resolve(key('Tab',field(name)));
      } else {
        await dispatchIssFilterTextControl(control,String(plan.values[name]),{
          signal,onTrustedClick:click,onTrustedText:text,onLog,resolveControl:()=>field(name)});
        if(field(name)&&hasIssInputFocus(field(name))) await Promise.resolve(key('Tab',field(name)));
      }
      return !!await waitForStableCondition(()=>{
        const form=read();return form&&!getSantanderBankPayMismatches(plan,form).includes(name);
      },3000,90,180,signal);
    }
    // Preenche na ordem natural do formulário. Reajusta APENAS os campos
    // divergentes, sem repetir Salvar nem descartar os dados parcialmente digitados.
    onStatus('MOVIMENTO BANCÁRIO COR — preenchendo tarifa da linha '+plan.rowNumber+' via +Pagar...');
    for(const [name] of SANTANDER_BANK_PAY_FIELDS){
      // O Protheus desmonta o painel por instantes quando valida códigos.
      // Esperar a ficha reaparecer antes de considerar que a digitação falhou.
      if(!await waitForStableCondition(()=>!!read(),4500,90,180,signal))
        throw new Error('Tarifas COR: formulário não reapareceu durante digitação.');
      const current=read();
      if(!current)throw new Error('Tarifas COR: formulário mudou durante digitação.');
      if(!getSantanderBankPayMismatches(plan,current).includes(name))continue;
      let ok=false;
      for(let attempt=1;attempt<=3&&!ok;attempt++){
        emitDiagnostic(onLog,'SANTANDER_BANK_PAY_REPAIR','Corrigindo campo da tarifa.',{name,attempt,rowNumber:plan.rowNumber});
        ok=await repair(name);
        if(!ok)await abortableSleep(250,signal);
      }
      if(!ok)throw new Error('Tarifas COR: '+name+' divergente após 3 tentativas; nenhum Salvar enviado.');
    }
    // Releitura global: o ERP pode preencher automaticamente conta/natureza
    // ao completar o banco. Ajustar diferenças sem perder as demais validações.
    for(let pass=0;pass<2;pass++){
      const differences=getSantanderBankPayMismatches(plan,read());
      if(!differences.length)break;
      for(const name of differences)if(!await repair(name))
        throw new Error('Tarifas COR: '+name+' divergente na conferência final; Salvar bloqueado.');
    }
    if(getSantanderBankPayMismatches(plan,read()).length)
      throw new Error('Tarifas COR: dados divergentes antes de Salvar; nenhum lançamento feito.');
    const save=findSantanderBankPayButton(doc,'Salvar');
    if(!save)throw new Error('Tarifas COR: botão Salvar indisponível ou ambíguo.');
    throwIfAborted(signal);
    if(getSantanderBankPayMismatches(plan,read()).length)
      throw new Error('Tarifas COR: formulário mudou antes do Salvar; operação bloqueada.');
    emitDiagnostic(onLog,'SANTANDER_BANK_PAY_READY','Nove campos e valores da regra conferidos antes do Salvar.',
      {rowNumber:plan.rowNumber,date:plan.date,valueCents:plan.valueCents,modelDocument:plan.values.E5_DOCUMEN});
    onStatus('MOVIMENTO BANCÁRIO COR — salvando tarifa da linha '+plan.rowNumber+'...');
    const dispatched=await Promise.resolve(click(save));
    emitDiagnostic(onLog,'SANTANDER_BANK_PAY_SAVE_SENT','Salvar de tarifa enviado uma única vez; sem repetição.',
      {rowNumber:plan.rowNumber,dispatched:!!dispatched});
    if(!dispatched)throw new Error('Tarifas COR: clique Salvar incerto; confira antes de repetir.');
    // Pode ficar invisível enquanto o Protheus processa: aguardar o Numerário
    // reaparecer vazio e a ficha zerada por dois ciclos; não repetir o clique.
    const cleared=await waitForStableCondition(()=>isSantanderBankPayEmpty(doc,plan.date),65000,2000,2500,signal);
    if(!cleared)throw new Error('Tarifas COR: Salvar enviado, mas ficha +Pagar não reapareceu vazia; confira antes de repetir.');
    emitDiagnostic(onLog,'SANTANDER_BANK_PAY_SAVED','+Pagar reapareceu zerado após Salvar; próxima tarifa liberada.',
      {rowNumber:plan.rowNumber,valueCents:plan.valueCents});
    return {ok:true,rowNumber:plan.rowNumber,saved:true,valueCents:plan.valueCents};
  }
  async function finishSantanderBankFees(doc,date,options) {
    const opts=options||{},signal=opts.signal;
    if(!findSantanderBankPayForm(doc))return {closed:false};
    if(!await waitForStableCondition(()=>isSantanderBankPayEmpty(doc,date),7000,110,450,signal))
      throw new Error('Tarifas COR: ficha +Pagar contém dados; Cancelar bloqueado.');
    const cancel=findSantanderBankPayButton(doc,'Cancelar');
    if(!cancel||!await Promise.resolve(opts.onTrustedClick(cancel)))
      throw new Error('Tarifas COR: falha ao cancelar ficha +Pagar zerada.');
    if(!await waitForStableCondition(()=>!findSantanderBankPayForm(doc),10000,110,400,signal))
      throw new Error('Tarifas COR: +Pagar não fechou após Cancelar.');
    emitDiagnostic(opts.onLog,'SANTANDER_BANK_PAY_FINISHED','Formulário +Pagar zerado fechado; retornando ao Movimento Bancário.',{});
    return {closed:true};
  }

  // Santander COR - Movimento Bancário: preparação do primeiro movimento, sem OK
  // nesta fase. A confirmação separada confere e grava com UM clique único.
  const SANTANDER_BANK_DRAFT_FIELDS = Object.freeze([
    ['cBcoOrig', 'sourceBank'], ['cAgenOrig', 'sourceAgency'],
    ['cCtaOrig', 'sourceAccount'], ['cNaturOri', 'sourceNature'],
    ['cBcoDest', 'targetBank'], ['cAgenDest', 'targetAgency'],
    ['cCtaDest', 'targetAccount'], ['cNaturDes', 'targetNature']
  ]);

  function normalizeSantanderBankProtheusCaption(value) {
    return String(value == null ? '' : value)
      .replace(/<[^>]*>/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function findSantanderBankTransferDialog(doc) {
    const dialogs = listIssActiveNodes(doc || document, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-DIALOG' &&
      node.hasAttribute && node.hasAttribute('opened') &&
      normalizeSantanderBankProtheusCaption(node.getAttribute('title')) === 'movimentacao bancaria'
    );
    return dialogs.length === 1 ? dialogs[0] : null;
  }

  function findSantanderBankTransferMenuItem(doc) {
    const matches = listIssActiveNodes(doc || document, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-MENU-POPUP-ITEM' &&
      normalizeSantanderBankProtheusCaption(node.getAttribute('caption')) === 'transferencia entre c/c'
    );
    return chooseIssReadyControl(matches);
  }

  function findSantanderBankOtherActionsButton(doc) {
    if (!getSantanderBankMovementReadiness(doc).bankReady) return null;
    const matches = listIssActiveNodes(doc || document, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-BUTTON' &&
      normalizeSantanderBankProtheusCaption(node.getAttribute('caption')) === 'outras acoes'
    );
    // A própria rotina bancária pode viver dentro de um WA-DIALOG principal.
    // Excluir apenas botões de popups de TRANSFERÊNCIA antigos/filhos.
    return chooseIssReadyControl(matches.filter((node) => {
      let parent = node.parentElement || (node.getRootNode && node.getRootNode().host);
      for (let depth = 0; parent && depth < 40; depth++) {
        if (String(parent.tagName || '').toUpperCase() === 'WA-DIALOG' &&
            normalizeSantanderBankProtheusCaption(parent.getAttribute('title')) === 'movimentacao bancaria') return false;
        parent = parent.parentElement || (parent.getRootNode && parent.getRootNode().host);
      }
      return true;
    }));
  }

  function findSantanderBankDraftField(dialog, name) {
    if (!dialog || !name) return null;
    const matches = listIssActiveNodes(dialog, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-TEXT-INPUT' &&
      node.getAttribute && node.getAttribute('name') === name
    );
    return chooseIssReadyControl(matches);
  }

  function getSantanderBankDraftValues(dialog) {
    if (!dialog) return null;
    const names = [...SANTANDER_BANK_DRAFT_FIELDS.map((x) => x[0]),
      'dDataCred', 'cTipoTran', 'cDocTran', 'nValorTran', 'cHist100', 'cBenef100'];
    const result = {};
    for (const name of names) {
      const field = findSantanderBankDraftField(dialog, name);
      if (!field) return null;
      result[name] = readIssSettlementFieldValue(field);
    }
    return result;
  }

  // Depois de OK o Protheus reabre automaticamente o formulário vazio.
  // Não interpretar um simples fechamento como autorização para novo lançamento.
  function hasSantanderBankBlockingAlert(doc) {
    // A mensagem "Help: 100DOCEXIS" sinaliza que o OK NÃO foi gravado.
    // Nunca interpretar formulário vazio atrás de um aviso como sucesso.
    const alerts=listIssActiveNodes(doc || document, node => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-DIALOG' ||
          !node.hasAttribute || !node.hasAttribute('opened')) return false;
      const title=normalizeSantanderBankProtheusCaption(node.getAttribute('title'));
      return /(?:^|\s)(?:help|erro|error|problema|aviso|atencao)(?:\b|:)/.test(title) ||
        /100docexis/.test(title);
    });
    if (alerts.length) return true;
    const markers=listIssActiveNodes(doc || document, node => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-TEXT-VIEW') return false;
      const caption=normalizeSantanderBankProtheusCaption(node.getAttribute('caption'));
      return /100docexis|ja existe documento com essa numeracao|\bexistnf\b/.test(caption);
    });
    return markers.length>0;
  }

  function isSantanderBankTransferFormEmpty(doc, expectedDate) {
    const dialog = findSantanderBankTransferDialog(doc);
    if (!dialog || hasSantanderBankBlockingAlert(doc)) return false;
    const values = getSantanderBankDraftValues(dialog);
    if (!values) return false;
    const blankFields = [...SANTANDER_BANK_DRAFT_FIELDS.map(([name]) => name),
      'cTipoTran', 'cDocTran', 'cHist100', 'cBenef100'];
    if (blankFields.some(name => String(values[name] || '').trim() !== '')) return false;
    if (parseSantanderSettlementFieldCents(values.nValorTran) !== 0) return false;
    // A data não é zerada pelo Protheus; deve manter a competência escolhida.
    return parseSantanderProtheusBaseDate(values.dDataCred) ===
      parseSantanderProtheusBaseDate(expectedDate);
  }

  function findSantanderBankTransferCancelButton(dialog) {
    if (!dialog) return null;
    const buttons = listIssActiveNodes(dialog, node =>
      String(node.tagName || '').toUpperCase() === 'WA-BUTTON' &&
      normalizeSantanderBankProtheusCaption(node.getAttribute('caption') || node.getAttribute('title')) === 'cancelar'
    );
    return chooseIssReadyControl(buttons);
  }

  // Exclusivamente ao término de TODOS os pendentes. Fecha o diálogo pelo
  // botão Cancelar, e depois volta à página principal com ESC.
  async function finishSantanderBankMovement(doc, expectedDate, options) {
    const opts=options || {}, signal=opts.signal;
    const click=opts.onTrustedClick, key=opts.onTrustedKey;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=typeof opts.onLog==='function'?opts.onLog:()=>{};
    if (typeof click!=='function' || typeof key!=='function')
      throw new Error('Movimento Bancário COR: comandos seguros indisponíveis para finalizar.');
    throwIfAborted(signal);
    const dialog=findSantanderBankTransferDialog(doc);
    if (dialog) {
      onStatus('MOVIMENTO BANCÁRIO COR — aguardando formulário zerado para sair...');
      const reset=await waitForStableCondition(
        ()=>isSantanderBankTransferFormEmpty(doc,expectedDate),14000,90,350,signal);
      if (!reset) throw new Error('Movimento Bancário COR: formulário não zerou; Cancelar e ESC bloqueados para evitar perda ou duplicação.');
      const cancel=findSantanderBankTransferCancelButton(findSantanderBankTransferDialog(doc));
      if (!cancel) throw new Error('Movimento Bancário COR: botão Cancelar não encontrado no formulário zerado.');
      // Reconfere imediatamente antes do clique — nunca descartar edição em andamento.
      if (!isSantanderBankTransferFormEmpty(doc,expectedDate))
        throw new Error('Movimento Bancário COR: formulário mudou antes de Cancelar; ação bloqueada.');
      emitDiagnostic(onLog,'SANTANDER_BANK_EMPTY_CONFIRMED',
        'Formulário vazio confirmado, podendo encerrar sem descartar um movimento.',{date:expectedDate});
      if (!await Promise.resolve(click(cancel)))
        throw new Error('Movimento Bancário COR: clique em Cancelar recusado.');
      if (!await waitForStableCondition(
        ()=>!findSantanderBankTransferDialog(doc),8000,90,250,signal))
        throw new Error('Movimento Bancário COR: Cancelar enviado, mas o formulário permanece aberto.');
      emitDiagnostic(onLog,'SANTANDER_BANK_EMPTY_CANCELLED','Formulário vazio fechado pelo botão Cancelar.',{});
    }
    // Aguarda a navegação estabilizar antes de pressionar ESC.
    await abortableSleep(850,signal);
    onStatus('MOVIMENTO BANCÁRIO COR — saindo da movimentação bancária...');
    const home=await runSantanderBankReturnHome(doc,{
      signal,onTrustedClick:click,onTrustedKey:key,onStatus,onLog
    });
    if (getSantanderBankMovementReadiness(doc).bankReady)
      throw new Error('Movimento Bancário COR: ESC não retornou à página inicial.');
    emitDiagnostic(onLog,'SANTANDER_BANK_PHASE_FINISHED',
      'Movimento Bancário encerrado e tela principal confirmada.',{date:expectedDate,home});
    return {ok:true,closedEmptyForm:!!dialog,home};
  }

  function getSantanderBankFirstDraftPlan(report) {
    if (!report || !Array.isArray(report.identified) || !report.identified.length)
      throw new Error('Movimento Bancário COR: nenhum movimento com modelo identificado.');
    const entry = report.identified[0];
    if (!entry || entry.status !== 'identificado' || !entry.model ||
        !Number.isSafeInteger(entry.valueCents) || entry.valueCents === 0 ||
        !/^[0-9]{8,15}$/.test(String(entry.documentNumber || '')) ||
        !/^\d{2}\/\d{2}\/\d{4}$/.test(String(report.statementDate || '')))
      throw new Error('Movimento Bancário COR: primeiro movimento inválido; formulário não será preenchido.');
    const model = validateSantanderBankModels([entry.model])[0];
    if (model.category === 'comissao' || !['movimento', 'tarifa'].includes(model.category))
      throw new Error('Movimento Bancário COR: tipo de movimento sem modelo válido.');
    const absCents = Math.abs(entry.valueCents);
    if (!Number.isSafeInteger(absCents) || absCents <= 0)
      throw new Error('Movimento Bancário COR: valor inválido.');
    const values = {};
    for (const [fieldName, property] of SANTANDER_BANK_DRAFT_FIELDS)
      values[fieldName] = model[property];
    return {
      rowNumber: entry.rowNumber,
      history: entry.history,
      date: report.statementDate,
      valueCents: absCents,
      values: {
        ...values, dDataCred: report.statementDate, cTipoTran: 'TB',
        cDocTran: String(entry.documentNumber), nValorTran: absCents,
        cHist100: model.alias
      },
      // Beneficiário não será alterado, conforme a regra da rotina.
      beneficiaryIsExcluded: true
    };
  }

  // A data de crédito precisa ser a MESMA data contida nos primeiros oito
  // dígitos do número documento (AAAAMMDD). Sufixos IUGU são preservados.
  function isSantanderBankDocumentDateConsistent(date, documentNumber) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(date || ''));
    const docNumber = String(documentNumber || '');
    if (!match || !/^\d{8,15}$/.test(docNumber)) return false;
    const day=+match[1], month=+match[2], year=+match[3];
    const check = new Date(year, month - 1, day);
    if (check.getFullYear() !== year || check.getMonth() !== month-1 || check.getDate() !== day) return false;
    return docNumber.slice(0,8) === match[3]+match[2]+match[1];
  }

  const SANTANDER_BANK_CHECK_FIELDS = Object.freeze([
    ...SANTANDER_BANK_DRAFT_FIELDS.map(([name]) => name),
    'dDataCred', 'cTipoTran', 'cDocTran', 'nValorTran', 'cHist100'
  ]);

  function getSantanderBankDraftMismatches(plan, form) {
    if (!plan || !plan.values || !form ||
        !isSantanderBankDocumentDateConsistent(plan.date, plan.values.cDocTran))
      return ['data/documento do extrato'];
    const mismatches = [];
    for (const name of SANTANDER_BANK_CHECK_FIELDS) {
      const expected = plan.values[name];
      if (name === 'nValorTran') {
        if (parseSantanderSettlementFieldCents(form[name]) !== plan.valueCents) mismatches.push(name);
      } else if (name === 'dDataCred') {
        if (String(form[name] || '').trim() !== plan.date) mismatches.push(name);
      } else if (name === 'cDocTran') {
        if (String(form[name] || '').trim() !== expected ||
            !isSantanderBankDocumentDateConsistent(form.dDataCred, form.cDocTran)) mismatches.push(name);
      } else if (expected && String(form[name] || '').trim() !== expected) {
        // Modelos de tarifa podem deixar campos de origem sem preenchimento.
        mismatches.push(name);
      }
    }
    return mismatches;
  }

  function verifySantanderBankFirstDraft(plan, form) {
    return getSantanderBankDraftMismatches(plan, form).length === 0;
  }

  function findSantanderBankTransferOkButton(dialog) {
    if (!dialog) return null;
    const buttons = listIssActiveNodes(dialog, node =>
      String(node.tagName || '').toUpperCase() === 'WA-BUTTON' &&
      normalizeSantanderBankProtheusCaption(node.getAttribute('caption') || node.getAttribute('title')) === 'ok'
    );
    return chooseIssReadyControl(buttons);
  }

  // A última conferência faz uma passada rápida, corrige SOMENTE divergências,
  // relê todos os campos e só então envia UM clique em OK. Não há retry de OK.
  // Uma transferência confirmada pela grade exige evidência nova dos DOIS
  // lados, comparada à fotografia anterior e às transferências desta execução.
  // A mera presença de um documento com a mesma data não comprova gravação.
  function santanderBankTransferProof(plan,before,after,previousPlans=[]){
    if(!Array.isArray(before)||!Array.isArray(after))return false;
    const side=(p,kind)=>kind==='source'?[p.values.cBcoOrig,p.values.cAgenOrig,p.values.cCtaOrig,p.values.cNaturOri]:[p.values.cBcoDest,p.values.cAgenDest,p.values.cCtaDest,p.values.cNaturDes];
    const sides=['source','target'].map(k=>side(plan,k));
    if(sides.some(a=>a.some(v=>!v))||JSON.stringify(sides[0])===JSON.stringify(sides[1]))return false;
    const norm=normalizeSantanderBankHistory;
    const identity=(p,a)=>JSON.stringify([p.date,p.values.cDocTran,p.valueCents,norm(p.values.cHist100),...a]);
    const count=(rows,a)=>rows.filter(r=>r.date===plan.date&&norm(r.type)==='TB'&&r.valueCents===plan.valueCents&&norm(r.history)===norm(plan.values.cHist100)&&
      (String(r.cheque||'').trim()===plan.values.cDocTran||String(r.document||'').trim()===plan.values.cDocTran)&&
      [r.bank,r.agency,r.account,r.nature].every((v,i)=>String(v||'').trim()===a[i])).length;
    return sides.every(a=>{
      const key=identity(plan,a);
      const earlier=previousPlans.reduce((n,p)=>n+['source','target'].filter(k=>identity(p,side(p,k))===key).length,0);
      return count(after,a)===count(before,a)+earlier+1;
    });
  }

  function inspectSantanderBankCommit(doc,date){
    const dialogs=listIssActiveNodes(doc,node=>node.tagName==='WA-DIALOG'&&node.hasAttribute('opened'));
    const transfers=dialogs.filter(n=>normalizeSantanderBankProtheusCaption(n.getAttribute('title'))==='movimentacao bancaria');
    const alerts=dialogs.filter(n=>/(?:help|erro|error|problema|aviso|atencao|100docexis)/.test(normalizeSantanderBankProtheusCaption(n.getAttribute('title'))));
    const values=transfers.length===1?getSantanderBankDraftValues(transfers[0]):null;
    return {transferDialogs:transfers.length,blockingAlert:hasSantanderBankBlockingAlert(doc),
      alertTitles:alerts.map(n=>String(n.getAttribute('title')||'').slice(0,200)),
      alertMessages:alerts.flatMap(n=>listIssActiveNodes(n,x=>x.tagName==='WA-TEXT-VIEW').map(x=>String(x.getAttribute('caption')||'').replace(/<[^>]*>/g,'').slice(0,200))).slice(0,8),
      formReadable:!!values,nonEmptyFields:values?Object.keys(values).filter(k=>k!=='dDataCred'&&(k==='nValorTran'?parseSantanderSettlementFieldCents(values[k])!==0:!!String(values[k]||'').trim())):[],
      dateMatches:!!values&&parseSantanderProtheusBaseDate(values.dDataCred)===date};
  }

  async function confirmSantanderBankFirstDraft(doc, report, options) {
    const opts=options || {};
    const signal=opts.signal;
    const click=opts.onTrustedClick;
    const text=opts.onTrustedText;
    const key=opts.onTrustedKey;
    const onLog=opts.onLog;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    if (![click,text,key].every(fn=>typeof fn==='function'))
      throw new Error('Movimento Bancário COR: comandos confiáveis indisponíveis; OK bloqueado.');
    const plan=getSantanderBankFirstDraftPlan(report);
    if (!isSantanderBankDocumentDateConsistent(plan.date,plan.values.cDocTran))
      throw new Error('Movimento Bancário COR: documento e data do extrato divergem; OK bloqueado.');
    const dialog=()=>findSantanderBankTransferDialog(doc);
    if (!dialog()) throw new Error('Movimento Bancário COR: janela de transferência não está aberta; OK bloqueado.');
    const field=name=>findSantanderBankDraftField(dialog(),name);
    const read=()=>getSantanderBankDraftValues(dialog());
    if (!read()) throw new Error('Movimento Bancário COR: campos não encontrados; OK bloqueado.');
    const fixed=[];
    onStatus('MOVIMENTO BANCÁRIO COR — conferência rápida dos campos...');
    let current=read();
    for (const name of SANTANDER_BANK_CHECK_FIELDS) {
      throwIfAborted(signal);
      if (!current || !dialog()) throw new Error('Movimento Bancário COR: formulário mudou durante conferência; OK bloqueado.');
      if (!getSantanderBankDraftMismatches(plan,current).includes(name)) continue;
      const control=field(name);
      if (!control) throw new Error('Movimento Bancário COR: '+name+' indisponível; OK bloqueado.');
      const expected=plan.values[name];
      emitDiagnostic(onLog,'SANTANDER_BANK_FIELD_REPAIR','Divergência identificada; ajustando apenas o campo.',{field:name});
      if (name==='dDataCred') {
        await dispatchIssFilterDateControl(control,plan.date,{
          signal,onTrustedClick:click,onTrustedKey:key,onLog,resolveControl:()=>field(name)
        });
      } else if (name==='nValorTran') {
        if (!await Promise.resolve(click(control)) || !focusIssFilterTextControl(control))
          throw new Error('Movimento Bancário COR: não foi possível focar Valor; OK bloqueado.');
        await Promise.resolve(text((plan.valueCents/100).toFixed(2).replace('.',','),control));
        if (hasIssInputFocus(field(name)) && !await Promise.resolve(key('Tab',field(name))))
          throw new Error('Movimento Bancário COR: Valor não confirmado; OK bloqueado.');
      } else {
        await dispatchIssFilterTextControl(control,expected,{
          signal,onTrustedClick:click,onTrustedText:text,onLog,resolveControl:()=>field(name),bankFast:true
        });
        if (hasIssInputFocus(field(name)) && !await Promise.resolve(key('Tab',field(name))))
          throw new Error('Movimento Bancário COR: '+name+' não confirmado; OK bloqueado.');
      }
      const repaired=await waitForCondition(()=>{
        const form=read();
        return form && !getSantanderBankDraftMismatches(plan,form).includes(name);
      },1800,65,signal);
      if (!repaired) throw new Error('Movimento Bancário COR: '+name+' continua divergente; OK bloqueado.');
      fixed.push(name);current=read();
    }
    // Conferência INDEPENDENTE após percorrer todos: alterações de um campo
    // podem modificar automaticamente outros campos do formulário.
    const complete=read();
    const differences=getSantanderBankDraftMismatches(plan,complete);
    if (differences.length) throw new Error('Movimento Bancário COR: conferência final falhou ('+differences.join(', ')+'); OK bloqueado.');
    await abortableSleep(100,signal);
    throwIfAborted(signal);
    const beforeClick=read();
    if (getSantanderBankDraftMismatches(plan,beforeClick).length)
      throw new Error('Movimento Bancário COR: Protheus alterou campos antes do OK; lançamento bloqueado.');
    if(hasSantanderBankBlockingAlert(doc))throw Error('Movimento Bancário: aviso aberto; OK bloqueado.');
    const ok=findSantanderBankTransferOkButton(dialog());
    if (!ok) throw new Error('Movimento Bancário COR: botão OK não encontrado ou ambíguo; lançamento bloqueado.');
    emitDiagnostic(onLog,'SANTANDER_BANK_FINAL_CHECK','Todos os campos e data/documento confirmados antes do OK.',{
      rowNumber:plan.rowNumber,checked:SANTANDER_BANK_CHECK_FIELDS.length,repaired:fixed,
      date:plan.date,documentNumber:plan.values.cDocTran,valueCents:plan.valueCents
    });
    onStatus('MOVIMENTO BANCÁRIO COR — campos conferidos; salvando movimento da linha '+plan.rowNumber+'...');
    // Ponto de commit: um único clique por movimento; sem retentativa de OK.
    const clicked=await Promise.resolve(click(ok));
    emitDiagnostic(onLog,'SANTANDER_BANK_OK_SENT','Clique único em OK enviado; aguardando fechamento da janela.',{
      clicked:!!clicked,rowNumber:plan.rowNumber,documentNumber:plan.values.cDocTran
    });
    if (!clicked) throw new Error('Movimento Bancário COR: envio do OK incerto; confirme manualmente antes de repetir.');
    // O Protheus fecha o formulário e abre outro vazio automaticamente.
    // A baixa só segue para a próxima linha após a limpeza ESTÁVEL de todos
    // os campos — jamais repetir OK num estado incerto.
    const started=Date.now();let state='',stableSince=0;
    const reset=await waitForCondition(()=>{
      const next=hasSantanderBankBlockingAlert(doc)?'alert':isSantanderBankTransferFormEmpty(doc,plan.date)?'reset':'';
      if(next!==state){state=next;stableSince=Date.now();}
      return !!state&&Date.now()-stableSince>=400;
    },45000,100,signal);
    if(reset&&state==='alert'){
      emitDiagnostic(onLog,'SANTANDER_BANK_OK_ALERT','Protheus exibiu aviso após OK; nenhuma repetição.',inspectSantanderBankCommit(doc,plan.date));
      throw Error('Movimento Bancário: Protheus apresentou aviso após OK; confira a mensagem. Não repita OK.');
    }
    let proof='reset';
    if(!reset){
      const detail=inspectSantanderBankCommit(doc,plan.date);
      emitDiagnostic(onLog,'SANTANDER_BANK_OK_TIMEOUT','45 segundos sem reset confirmado.',{...detail,rowNumber:plan.rowNumber});
      // Não fechar um formulário preenchido nem navegar atrás de um modal.
      const grid=findSantanderBankGrid(doc),rules=getSantanderBankFilterRules(plan.date);
      if(detail.transferDialogs||detail.blockingAlert||!grid||!invoiceOrderExposed(grid)||
        !getSantanderBankMovementReadiness(doc).bankReady||!isSantanderBankFilterApplied(doc,rules)||!Array.isArray(opts.registeredBefore))
        throw Error('Movimento Bancário: OK enviado; gravação incerta ou formulário ainda aberto. Confira manualmente; não repita OK.');
      onStatus('MOVIMENTO BANCÁRIO — verificando a transferência na grade, sem repetir OK...');
      const rows=await collectSantanderBankGridRecords(doc,{...opts,expectedDate:plan.date});
      const previous=(opts.confirmedBefore||[]).map(entry=>getSantanderBankFirstDraftPlan({...report,identified:[entry]}));
      if(!santanderBankTransferProof(plan,opts.registeredBefore,rows,previous)||hasSantanderBankBlockingAlert(doc)||findSantanderBankTransferDialog(doc))
        throw Error('Movimento Bancário: não foi possível comprovar ambos os lados na grade. Confira manualmente; não repita OK.');
      proof='grid';
    }
    if (!getSantanderBankMovementReadiness(doc).bankReady)
      throw new Error('Movimento Bancário COR: rotina bancária não confirmada após OK.');
    emitDiagnostic(onLog,proof==='grid'?'SANTANDER_BANK_OK_GRID':'SANTANDER_BANK_OK_RESET',
      proof==='grid'?'Transferência nova comprovada nos dois lados da grade.':'Após OK, formulário reaberto e zerado.',{
      rowNumber:plan.rowNumber,repaired:fixed,checked:SANTANDER_BANK_CHECK_FIELDS.length,durationMs:Date.now()-started
    });
    return {ok:true,firstRow:plan.rowNumber,documentNumber:plan.values.cDocTran,
      date:plan.date,valueCents:plan.valueCents,fieldsChecked:SANTANDER_BANK_CHECK_FIELDS.length,
      fieldsRepaired:fixed,saved:true,dialogReset:proof==='reset',confirmation:proof};
  }

  async function prepareSantanderBankFirstDraft(doc, report, options) {
    const opts = options || {};
    const signal = opts.signal;
    const trustedClick = opts.onTrustedClick;
    const trustedText = opts.onTrustedText;
    const trustedKey = opts.onTrustedKey;
    const onLog = opts.onLog;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
    if (![trustedClick, trustedText, trustedKey].every((fn) => typeof fn === 'function'))
      throw new Error('Movimento Bancário COR: interação confiável indisponível.');
    const plan = getSantanderBankFirstDraftPlan(report);
    throwIfAborted(signal);
    if (!getSantanderBankMovementReadiness(doc).bankReady)
      throw new Error('Movimento Bancário COR: tela do banco não está pronta; não abrir transferência.');
    const existing=findSantanderBankTransferDialog(doc);
    if (existing) {
      const reset=await waitForStableCondition(
        ()=>isSantanderBankTransferFormEmpty(doc,plan.date),3500,85,250,signal);
      if (!reset)
        throw new Error('Movimento Bancário COR: há formulário com dados; não sobrescrever nem abrir outra transferência.');
      emitDiagnostic(onLog,'SANTANDER_BANK_EMPTY_REUSED',
        'Formulário reaberto e zerado pelo Protheus, reutilizado para o próximo lançamento.',{rowNumber:plan.rowNumber});
    } else {
      onStatus('MOVIMENTO BANCÁRIO COR — abrindo Outras Ações...');
      await abortableSleep(500, signal); // estabiliza o menu da rotina
      let menu = findSantanderBankTransferMenuItem(doc);
      for (let attempt = 1; !menu && attempt <= 5; attempt++) {
      throwIfAborted(signal);
      const other = findSantanderBankOtherActionsButton(doc);
      if (!other) throw new Error('Movimento Bancário COR: Outras Ações não encontrado na grade.');
      // Componente pode abrir com atraso; verificar ANTES de clicar evita fechar menu já aberto.
      if (!findSantanderBankTransferMenuItem(doc)) {
        const clicked = await Promise.resolve(trustedClick(other));
        emitDiagnostic(onLog, 'SANTANDER_BANK_MENU_CLICK', 'Outras Ações solicitado para transferência.', {attempt,clicked});
        if (!clicked) throw new Error('Movimento Bancário COR: clique em Outras Ações recusado.');
      }
      await waitForCondition(() => !!findSantanderBankTransferMenuItem(doc), 3000, 80, signal);
      menu = findSantanderBankTransferMenuItem(doc);
      // A espera acima cobre o intervalo entre tentativas (3 segundos).
    }
    if (!menu) throw new Error('Movimento Bancário COR: menu Transferência entre C/C não abriu em 5 tentativas.');
    throwIfAborted(signal);
    onStatus('MOVIMENTO BANCÁRIO COR — abrindo Transferência entre C/C...');
    if (!await Promise.resolve(trustedClick(menu)))
      throw new Error('Movimento Bancário COR: Transferência entre C/C não aceitou clique.');
    const opened = await waitForCondition(() => !!findSantanderBankTransferDialog(doc), 12000, 90, signal);
      if (!opened) throw new Error('Movimento Bancário COR: janela Movimentação Bancária não abriu.');
    }
    const dialog = findSantanderBankTransferDialog(doc);
    if (!dialog) throw new Error('Movimento Bancário COR: janela de transferência ambígua.');
    emitDiagnostic(onLog, 'SANTANDER_BANK_DRAFT_OPEN', 'Formulário aberto para preencher; OK somente após conferência independente.', {
      rowNumber: plan.rowNumber, valueCents: plan.valueCents, date: plan.date
    });

    async function setText(name, value) {
      throwIfAborted(signal);
      if (!value) return; // modelo indica campo não utilizado; manter sem escrever.
      const resolve = () => findSantanderBankDraftField(findSantanderBankTransferDialog(doc), name);
      const field = resolve();
      if (!field) throw new Error('Movimento Bancário COR: campo ' + name + ' não encontrado.');
      const read = () => readIssSettlementFieldValue(resolve());
      if (read() === value) return;
      await dispatchIssFilterTextControl(field, value, {
        signal, onTrustedClick: trustedClick, onTrustedText: trustedText,
        onLog, resolveControl: resolve,bankFast:true
      });
      if (!await waitForCondition(() => read() === value, 2500, 40, signal))
        throw new Error('Movimento Bancário COR: ' + name + ' não recebeu o valor esperado. OK não acionado.');
      const active = resolve();
      if (active && hasIssInputFocus(active) && !await Promise.resolve(trustedKey('Tab', active)))
        throw new Error('Movimento Bancário COR: falha ao confirmar ' + name + '. OK não acionado.');
      if (!await waitForStableCondition(() => {const c=resolve();return !!c&&isIssControlReady(c)&&!hasSantanderBankBlockingAlert(doc)&&read()===value;}, 2500, 50, 100, signal))
        throw new Error('Movimento Bancário COR: ' + name + ' mudou após confirmação. OK não acionado.');
      emitDiagnostic(onLog, 'SANTANDER_BANK_DRAFT_FIELD', 'Campo preenchido e conferido.', {field:name});
    }

    for (const [name] of SANTANDER_BANK_DRAFT_FIELDS) await setText(name, plan.values[name]);
    const dateName = 'dDataCred';
    const dateControl = findSantanderBankDraftField(findSantanderBankTransferDialog(doc), dateName);
    if (!dateControl) throw new Error('Movimento Bancário COR: data de crédito indisponível.');
    if (readIssSettlementFieldValue(dateControl) !== plan.date) {
      if (!await dispatchIssFilterDateControl(dateControl, plan.date, {
        signal, onTrustedClick: trustedClick, onTrustedKey: trustedKey,
        onLog, resolveControl: () => findSantanderBankDraftField(findSantanderBankTransferDialog(doc), dateName)
      })) throw new Error('Movimento Bancário COR: data de crédito divergente; OK não acionado.');
    }
    await setText('cTipoTran', 'TB');
    await setText('cDocTran', plan.values.cDocTran);
    const money = () => findSantanderBankDraftField(findSantanderBankTransferDialog(doc), 'nValorTran');
    const moneyControl = money();
    if (!moneyControl) throw new Error('Movimento Bancário COR: valor indisponível.');
    if (parseSantanderSettlementFieldCents(readIssSettlementFieldValue(moneyControl)) !== plan.valueCents) {
      const writtenValue = (plan.valueCents / 100).toFixed(2).replace('.', ',');
      if (!hasIssInputFocus(moneyControl)&&!await Promise.resolve(trustedClick(moneyControl)))
        throw new Error('Movimento Bancário COR: não foi possível focar Valor.');
      const activeMoney=await waitForIssInputReady(moneyControl,{signal,resolveControl:money,bankFast:true},false);
      if(!activeMoney||!focusIssFilterTextControl(activeMoney))throw Error('Movimento Bancário: Valor indisponível.');
      await Promise.resolve(trustedText(writtenValue, activeMoney));
      if (!await waitForCondition(() => parseSantanderSettlementFieldCents(readIssSettlementFieldValue(money())) === plan.valueCents, 3000, 80, signal))
        throw new Error('Movimento Bancário COR: Valor divergente. OK não acionado.');
      const current = money();
      if (current && hasIssInputFocus(current) && !await Promise.resolve(trustedKey('Tab', current)))
        throw new Error('Movimento Bancário COR: valor não confirmado.');
    }
    await setText('cHist100', plan.values.cHist100);
    const finalForm = getSantanderBankDraftValues(findSantanderBankTransferDialog(doc));
    if (!finalForm) throw new Error('Movimento Bancário COR: formulário desapareceu após preencher; OK bloqueado.');
    // Eventuais mudanças automáticas entre campos serão corrigidas pela segunda
    // passagem rápida, imediatamente antes de confirmar o lançamento.
    const mismatches = getSantanderBankDraftMismatches(plan, finalForm);
    emitDiagnostic(onLog, 'SANTANDER_BANK_FIRST_DRAFT_READY',
      'Primeiro movimento preenchido; conferência independente será executada antes do OK.', {
        rowNumber:plan.rowNumber, valueCents:plan.valueCents, date:plan.date, doc:plan.values.cDocTran,
        type:'TB', fieldsChecked:13, mismatches, okClicked:false
      });
    onStatus('MOVIMENTO BANCÁRIO COR — preenchimento concluído; conferindo antes de gravar...');
    return { ok:true, firstRow:plan.rowNumber, valueCents:plan.valueCents,
      date:plan.date, documentNumber:plan.values.cDocTran, saved:false };
  }

  function findIssCorretoraUpdatesButton(doc) {
    const candidates = collectIssNavigationCandidates(doc || document, 'wa-menu-item', 'tmenuitem');
    return findUniqueIssNavigationByPriority(
      candidates,
      ['caption', 'title', 'text'],
      ['Atualizações'],
      true
    );
  }

  async function runIssCorretoraAccountsPayableNavigation(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const stepDelayMs = Math.max(1, Number(opts.stepDelayMs) || 200);
    const maxRevealAttempts = Math.max(1, Math.trunc(Number(opts.maxRevealAttempts) || 25));
    if (!onTrustedClick) throw new Error('ISS Corretora: clique confiável não foi disponibilizado para a navegação.');

    const trustedClick = async (target) => !!(await Promise.resolve(onTrustedClick(target)));
    const revealTimeoutMs = Math.max(5000, maxRevealAttempts * stepDelayMs);
    let option = findIssCorretoraAccountsPayableOption(source);
    let usedUpdatesMenu = false;

    if (!option) {
      onStatus('ISS CORRETORA — abrindo Atualizações...');
      const updatesOpened = await performVerifiedAction(source, {
        label: 'ISS Corretora — Atualizações',
        findTarget: findIssCorretoraUpdatesButton,
        execute: trustedClick,
        isSuccess: (currentDoc) => !!findIssCorretoraAccountsPayableOption(currentDoc),
        inspectRetryState: (currentDoc) => {
          if (findIssCorretoraAccountsPayableOption(currentDoc)) return { state: 'success', reason: 'opção revelada' };
          if (findIssCorretoraUpdatesButton(currentDoc)) return { state: 'previous', reason: 'menu Atualizações ainda está disponível' };
          return { state: 'processing', reason: 'menu em transição' };
        },
        retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,
        maxAttempts: 2,
        effectTimeoutMs: revealTimeoutMs,
        processingTimeoutMs: revealTimeoutMs,
        effectPollMs: Math.min(stepDelayMs, 200),
        onStatus,
        onLog,
        signal
      });
      if (!updatesOpened) {
        throw new Error('ISS Corretora: Atualizações foi acionado, mas Funcoes Ctas a Pag não apareceu sem uma repetição cega do menu.');
      }
      usedUpdatesMenu = true;
      option = findIssCorretoraAccountsPayableOption(source);
    }

    if (!option) throw new Error('ISS Corretora: Funcoes Ctas a Pag não foi localizada semanticamente.');
    const optionTargetId = String(option.id || '');
    const optionSemanticLabels = getSoomarSemanticLabels(option);

    onStatus('ISS CORRETORA — abrindo Funcoes Ctas a Pag...');
    const opened = await performVerifiedAction(source, {
      label: 'ISS Corretora — Funcoes Ctas a Pag',
      findTarget: findIssCorretoraAccountsPayableOption,
      execute: trustedClick,
      isSuccess: (currentDoc) => {
        const readiness = getIssCorretoraAccountsPayableReadiness(currentDoc);
        return readiness.screenReady || readiness.gridReady || readiness.filterReady;
      },
      inspectRetryState: (currentDoc) => {
        const readiness = getIssCorretoraAccountsPayableReadiness(currentDoc);
        if (readiness.screenReady || readiness.gridReady || readiness.filterReady) {
          return { state: 'success', reason: 'Contas a Pagar começou a carregar' };
        }
        if (findIssCorretoraAccountsPayableOption(currentDoc)) {
          return { state: 'previous', reason: 'opção Funcoes Ctas a Pag continua disponível e a tela de destino não apareceu' };
        }
        return { state: 'processing', reason: 'opção deixou o menu e a tela de destino ainda está carregando' };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 20000,
      processingTimeoutMs: 20000,
      effectPollMs: 120,
      retryDelayMs: 300,
      onStatus,
      onLog,
      signal
    });
    if (!opened) throw new Error('ISS Corretora: Funcoes Ctas a Pag foi acionado, mas o Protheus não confirmou a abertura de Contas a Pagar.');

    emitDiagnostic(onLog, 'ISS_CORRETORA_ACCOUNTS_PAYABLE_CLICKED', 'Funcoes Ctas a Pag foi confirmada pela infraestrutura de ação verificada.', {
      usedUpdatesMenu,
      targetId: optionTargetId,
      semanticLabels: optionSemanticLabels
    });
    return { ok: true, usedUpdatesMenu, targetId: optionTargetId };
  }

  function listIssActiveNodes(doc, predicate) {
    const source = doc || document;
    const matches = [], seen = new Set(), visited = new Set();
    // Uma travessia por chamada: nunca reutilizar elementos após clique/await.
    const visit = root => {
      if(!root||visited.has(root))return;
      visited.add(root);
      let nodes=[];try{nodes=Array.from(root.querySelectorAll('*'));}catch(_){}
      for(const node of nodes){
        if(!node||seen.has(node))continue;seen.add(node);
        try{if((!predicate||predicate(node))&&isElementActive(node)&&!isControlLocked(node))matches.push(node);}catch(_){}
      }
      for(const node of nodes){
        try{if(node.shadowRoot)visit(node.shadowRoot);}catch(_){}
        try{if(node.tagName==='IFRAME'&&node.contentDocument)visit(node.contentDocument);}catch(_){}
      }
    };
    visit(source);
    return matches;
  }

  function findIssCorretoraAccountsPayableMarker(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-TEXT-VIEW') return false;
      let advpl = '';
      try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return !advpl || advpl === 'tsay';
    });
    return findUniqueIssNavigationByPriority(candidates, ['caption', 'title', 'text'], ['Contas a Pagar'], false);
  }

  function findIssCorretoraAccountsPayableGrid(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-TGRID') return false;
      let advpl = '';
      try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return !advpl || advpl === 'tgrid';
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  function findIssCorretoraFilterButton(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-BUTTON') return false;
      let advpl = '';
      try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return !advpl || advpl === 'thbutton' || advpl === 'tbutton';
    });
    return findUniqueIssNavigationByPriority(candidates, ['title', 'caption', 'text'], ['Filtrar'], false);
  }

  function getIssCorretoraAccountsPayableReadiness(doc) {
    const source = doc || document;
    const marker = findIssCorretoraAccountsPayableMarker(source);
    const grid = findIssCorretoraAccountsPayableGrid(source);
    const filterButton = findIssCorretoraFilterButton(source);
    const state = {
      screenReady: !!marker,
      gridReady: !!grid,
      filterReady: !!filterButton
    };
    state.ready = state.screenReady && state.gridReady && state.filterReady;
    return state;
  }

  async function waitForIssCorretoraAccountsPayableReady(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || 60000);
    const pollMs = Math.max(50, Number(opts.pollMs) || 100);
    let state = getIssCorretoraAccountsPayableReadiness(source);
    if (state.ready) return state;
    await waitForCondition(() => {
      state = getIssCorretoraAccountsPayableReadiness(source);
      return state.ready;
    }, timeoutMs, pollMs, signal);
    return getIssCorretoraAccountsPayableReadiness(source);
  }

  function findUniqueIssNamedControl(doc, tagName, name, advpl) {
    const wantedTag = String(tagName || '').toUpperCase();
    const wantedName = String(name || '');
    const wantedAdvpl = String(advpl || '').toLowerCase();
    const matches = listIssActiveNodes(doc || document, (node) => {
      let nodeName = '';
      let nodeAdvpl = '';
      try { nodeName = String(node.getAttribute && node.getAttribute('name') || ''); } catch (_) {}
      try { nodeAdvpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return String(node.tagName || '').toUpperCase() === wantedTag &&
        nodeName === wantedName &&
        (!wantedAdvpl || nodeAdvpl === wantedAdvpl);
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function findIssFilterNameControl(doc) {
    return findUniqueIssNamedControl(doc || document, 'wa-text-input', 'Self:cName', 'tget');
  }

  function findIssFilterFieldControl(doc) {
    return findUniqueIssNamedControl(doc || document, 'wa-combobox', 'Self:cField', 'tcombobox');
  }

  function findIssFilterOperatorControl(doc) {
    return findUniqueIssNamedControl(doc || document, 'wa-combobox', 'Self:cOper', 'tcombobox');
  }

  function getIssFilterNativeSelect(control) {
    if (!control) return null;
    try {
      if (String(control.tagName || '').toUpperCase() === 'SELECT') return control;
      if (control.shadowRoot) return control.shadowRoot.querySelector('select');
    } catch (_) {}
    return null;
  }

  function getIssOptionText(option) {
    if (!option) return '';
    try { return String(option.textContent || option.innerText || option.label || '').trim(); } catch (_) { return ''; }
  }

  function readIssFilterComboboxText(control) {
    const select = getIssFilterNativeSelect(control);
    if (!select) return '';
    let options = [];
    try { options = Array.from(select.options || select.querySelectorAll('option') || []); } catch (_) {}
    if (!options.length) return '';
    let selectedIndex = Number(select.selectedIndex);
    if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= options.length) {
      const value = String(select.value == null ? '' : select.value);
      selectedIndex = options.findIndex((option) => String(option && option.value == null ? '' : option.value) === value);
    }
    return selectedIndex >= 0 && selectedIndex < options.length ? getIssOptionText(options[selectedIndex]) : '';
  }

  function setIssFilterComboboxByText(control, label) {
    const select = getIssFilterNativeSelect(control);
    if (!select || isControlLocked(control) || isControlLocked(select)) return false;
    let options = [];
    try { options = Array.from(select.options || select.querySelectorAll('option') || []); } catch (_) {}
    const wanted = normalizeText(label);
    const matches = options.map((option, index) => ({ option, index }))
      .filter((item) => normalizeText(getIssOptionText(item.option)) === wanted);
    if (matches.length !== 1) return false;

    const selected = matches[0];
    const value = String(selected.option && selected.option.value == null ? '' : selected.option.value);
    try { select.selectedIndex = selected.index; } catch (_) {}
    try { select.value = value; } catch (_) {}
    dispatchSyntheticEvent(select, 'input');
    dispatchSyntheticEvent(select, 'change');
    return normalizeText(readIssFilterComboboxText(control)) === wanted;
  }

  function findIssFilterManagerMarker(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => String(node.tagName || '').toUpperCase() === 'WA-TEXT-VIEW');
    return findUniqueIssNavigationByPriority(candidates, ['caption', 'title', 'text'], ['Gerenciador de Filtros'], false);
  }

  function findIssCorretoraRemoveAppliedFiltersButton(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => String(node.tagName || '').toUpperCase() === 'WA-BUTTON');
    return findUniqueIssNavigationByPriority(candidates, ['caption', 'title', 'text'], ['Remover'], false);
  }

  function findIssFilterManagerCreateButton(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-BUTTON') return false;
      let advpl = '';
      try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return !advpl || advpl === 'tbutton';
    });
    return findUniqueIssNavigationByPriority(candidates, ['caption', 'title', 'text'], ['Criar Filtro'], false);
  }

  function activateIssFilterManagerCreateButton(control) {
    if (!control || isControlLocked(control)) return false;
    const target = getNativeActionTarget(control);
    if (!target || target === control || isControlLocked(target)) return false;
    let tag = '';
    try { tag = String(target.tagName || '').toUpperCase(); } catch (_) {}
    if (tag !== 'BUTTON' && tag !== 'INPUT') return false;
    try {
      if (typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (_) {} }
      }
      if (typeof target.click === 'function') {
        target.click();
        return true;
      }
    } catch (_) {}
    return false;
  }

  function findIssFilterCreateDialogMarker(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-TEXT-VIEW') return false;
      let advpl = '';
      try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return !advpl || advpl === 'tsay';
    });
    return findUniqueIssNavigationByPriority(candidates, ['caption', 'title', 'text'], ['Criar Filtro'], false);
  }

  function findIssFilterCreateDialog(doc) {
    const marker = findIssFilterCreateDialogMarker(doc || document);
    if (!marker) return null;
    try {
      const closest = marker.closest && marker.closest('wa-dialog');
      if (closest && isElementActive(closest)) return closest;
    } catch (_) {}
    const dialogs = listIssActiveNodes(doc || document, (node) => String(node.tagName || '').toUpperCase() === 'WA-DIALOG');
    const contained = dialogs.filter((dialog) => {
      try { return typeof dialog.contains === 'function' && dialog.contains(marker); } catch (_) { return false; }
    });
    if (contained.length === 1) return contained[0];

    let markerRect = null;
    try { markerRect = marker.getBoundingClientRect && marker.getBoundingClientRect(); } catch (_) {}
    if (!markerRect) return null;
    const centerX = Number(markerRect.left) + Number(markerRect.width) / 2;
    const centerY = Number(markerRect.top) + Number(markerRect.height) / 2;
    const geometric = dialogs.filter((dialog) => {
      try {
        const rect = dialog.getBoundingClientRect();
        return centerX >= rect.left && centerX <= rect.right && centerY >= rect.top && centerY <= rect.bottom;
      } catch (_) { return false; }
    });
    return geometric.length === 1 ? geometric[0] : null;
  }

  function findIssFilterExpressionControl(doc) {
    const dialog = findIssFilterCreateDialog(doc || document);
    if (!dialog) return null;
    const roots = collectRoots(dialog);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('wa-text-input')); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node) || !isElementActive(node) || isControlLocked(node)) continue;
        seen.add(node);
        let name = '';
        let advpl = '';
        try { name = String(node.getAttribute && node.getAttribute('name') || ''); } catch (_) {}
        try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
        if (name === 'Self:cName') continue;
        if (advpl && advpl !== 'tget') continue;
        matches.push(node);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findUniqueIssButtonByCaption(doc, caption, expectedAdvpl, scope) {
    const source = scope || doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('wa-button')); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node) || !isElementActive(node) || isControlLocked(node)) continue;
        seen.add(node);
        if (String(node.tagName || '').toUpperCase() !== 'WA-BUTTON') continue;
        let advpl = '';
        try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
        if (expectedAdvpl && advpl !== String(expectedAdvpl).toLowerCase()) continue;
        let nodeCaption = '';
        try { nodeCaption = node.getAttribute && node.getAttribute('caption') || ''; } catch (_) {}
        if (normalizeIssNavigationLabel(nodeCaption, false) === normalizeIssNavigationLabel(caption, false)) matches.push(node);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findIssFilterAddButton(doc) {
    const dialog = findIssFilterCreateDialog(doc || document);
    return dialog ? findUniqueIssButtonByCaption(doc || document, 'Adicionar', 'tbutton', dialog) : null;
  }

  function findIssFilterSaveButton(doc) {
    const dialog = findIssFilterCreateDialog(doc || document);
    return dialog ? findUniqueIssButtonByCaption(doc || document, 'Salvar', 'tbrowsebutton', dialog) : null;
  }

  function findIssFilterConditionButton(doc, caption) {
    const dialog = findIssFilterCreateDialog(doc || document);
    return dialog ? findUniqueIssButtonByCaption(doc || document, caption, 'tbutton', dialog) : null;
  }

  function issFilterTokensEqual(actual,expected){
    return Array.isArray(actual)&&actual.length===expected.length&&actual.every((caption,i)=>normalizeIssNavigationLabel(caption,false)===normalizeIssNavigationLabel(expected[i],false));
  }
  function readIssFilterExpressionTokens(doc){
    const dialog=findIssFilterCreateDialog(doc);if(!dialog)return null;
    const panels=[...dialog.querySelectorAll('wa-panel[data-advpl="tscrollbox"]')].filter(isElementActive);
    if(panels.length!==1)return null;
    return [...panels[0].querySelectorAll('wa-button[data-advpl="tbutton"]')].filter(isElementActive).map(n=>n.getAttribute('caption')||'');
  }
  function isIssFilterTokenSequenceValid(panel, conditionCaptions, expressionTokens) {
    if (!panel || !conditionCaptions.length) return false;
    const expected = expressionTokens||conditionCaptions.flatMap((caption, index) => index ? ['e', caption] : [caption]);
    const actual = Array.from(panel.querySelectorAll('wa-button[data-advpl="tbutton"]'))
      .filter(isElementActive).map((node) => node.getAttribute('caption') || '');
    return actual.length === expected.length && actual.every((caption, index) =>
      normalizeIssNavigationLabel(caption, false) === normalizeIssNavigationLabel(expected[index], false));
  }

  function isIssFilterExpressionComplete(doc, conditionCaptions, expressionTokens) {
    const first = findIssFilterConditionButton(doc, conditionCaptions[0]);
    // Na gravação, os tokens são filhos do tscrollbox da expressão (não da toolbar).
    const panel = first && first.closest('wa-panel[data-advpl="tscrollbox"]');
    return isIssFilterTokenSequenceValid(panel, conditionCaptions, expressionTokens);
  }

  function findIssFilterLogicalConnectorButton(doc, caption) {
    const dialog = findIssFilterCreateDialog(doc || document);
    if (!dialog) return null;
    const clearButton = findUniqueIssButtonByCaption(doc || document, 'Limpar Filtro', 'tbutton', dialog);
    if (!clearButton) return null;
    let toolbar = null;
    try { toolbar = clearButton.parentElement; } catch (_) {}
    if (!toolbar) return null;
    return findUniqueIssButtonByCaption(doc || document, caption, 'tbutton', toolbar);
  }

  function countIssFilterButtonsByCaption(doc, caption) {
    const dialog = findIssFilterCreateDialog(doc || document);
    if (!dialog) return 0;
    const wanted = normalizeIssNavigationLabel(caption, false);
    const roots = collectRoots(dialog);
    const seen = new Set();
    let count = 0;
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('wa-button')); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node) || !isElementActive(node)) continue;
        seen.add(node);
        let advpl = '';
        let nodeCaption = '';
        try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
        try { nodeCaption = node.getAttribute && node.getAttribute('caption') || ''; } catch (_) {}
        if (advpl === 'tbutton' && normalizeIssNavigationLabel(nodeCaption, false) === wanted) count += 1;
      }
    }
    return count;
  }

  function findIssFilterApplyButton(doc) {
    return findUniqueIssButtonByCaption(doc || document, 'Aplicar filtros selecionados', 'tbrowsebutton');
  }

  function findIssSavedFilterCheckbox(doc, caption) {
    const wanted = normalizeIssNavigationLabel(caption, false);
    const matches = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-CHECKBOX') return false;
      let nodeCaption = '';
      try { nodeCaption = node.getAttribute && node.getAttribute('caption') || ''; } catch (_) {}
      return normalizeIssNavigationLabel(nodeCaption, false) === wanted;
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function isIssCheckboxChecked(control) {
    if (!control) return false;
    const candidates = [control];
    try {
      if (control.shadowRoot) {
        let internals = [];
        try {
          internals = Array.from(control.shadowRoot.querySelectorAll('input,[role="checkbox"]'));
        } catch (_) {}
        if (!internals.length) {
          try {
            const fallback = control.shadowRoot.querySelector('input,[role="checkbox"]');
            if (fallback) internals = [fallback];
          } catch (_) {}
        }
        for (const node of internals) if (node && !candidates.includes(node)) candidates.push(node);
      }
    } catch (_) {}

    for (const candidate of candidates) {
      if (!candidate) continue;
      try { if (candidate.checked === true) return true; } catch (_) {}
      try {
        if (candidate.getAttribute && String(candidate.getAttribute('aria-checked') || '').toLowerCase() === 'true') return true;
      } catch (_) {}
      try { if (candidate.matches && candidate.matches(':checked')) return true; } catch (_) {}
    }
    return false;
  }

  function shouldProceedAfterIssFilterSelectionClick(state) {
    const info = state && typeof state === 'object' ? state : {};
    return info.executed === true && info.observedChecked === true;
  }

  function getIssTrustedClickAnchor(control) {
    if (control && String(control.tagName || '').toUpperCase() === 'WA-CHECKBOX') {
      const input = control.shadowRoot && control.shadowRoot.querySelector('input[type="checkbox"]');
      return input && input.isConnected && !isControlLocked(input) ? input : null;
    }
    return getNativeActionTarget(control);
  }

  async function activateIssSavedFilterCheckbox(control, options) {
    const opts = options || {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    if (!control || isControlLocked(control)) return false;
    if (isIssCheckboxChecked(control)) return true;

    if (!onTrustedClick) return false;
    const executed = !!(await Promise.resolve(onTrustedClick(control)));
    emitDiagnostic(onLog, 'ISS_CORRETORA_FILTER_SELECTION_TRUSTED', 'Clique confiável direcionado ao quadradinho do checkbox; aguardando confirmação de seleção.', {
      executed,
      checked: isIssCheckboxChecked(control),
      target: describeActionTarget(control)
    });
    return executed;
  }

  function findIssFilterBanner(doc) {
    const candidates = listIssActiveNodes(doc || document, (node) => String(node.tagName || '').toUpperCase() === 'WA-BUTTON');
    return findUniqueIssNavigationByPriority(candidates, ['caption', 'title', 'text'], ['Há filtros aplicados ao browse'], false);
  }

  function normalizeIssFilterTextValue(value) {
    return String(value == null ? '' : value).trim();
  }

  function readIssFilterTextControl(control) {
    const inner = getInnerEditable(control);
    if (!inner) return '';
    try { return normalizeIssFilterTextValue(inner.value); } catch (_) { return ''; }
  }

  function isIssControlReady(control) {
    if (!control || control.isConnected !== true || isControlLocked(control)) return false;
    // Um diálogo externo pode estar bloqueado pela própria janela modal filha.
    // A trava relevante é a do diálogo que possui este controle.
    let node = control;
    for (let depth = 0; node && depth < 60; depth++) {
      if (node.hasAttribute && (node.hasAttribute('inert') || node.hasAttribute('hidden'))) return false;
      if (String(node.tagName || '').toUpperCase() === 'WA-DIALOG') {
        if (!node.hasAttribute('blocked')) return true;
        // Alguns diálogos permanecem com blocked após o retorno à grade.
        // Aceitar somente quando o controle REAL estiver exposto ao clique:
        // modal ativo, sombra ou sobreposição fazem o hit-test falhar.
        const anchor = getNativeActionTarget(control);
        const doc = control.ownerDocument;
        if (!anchor || !doc || typeof doc.elementFromPoint !== 'function') return false;
        const rect = anchor.getBoundingClientRect && anchor.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (x < 0 || y < 0 || x >= doc.documentElement.clientWidth || y >= doc.documentElement.clientHeight) return false;
        let hit = doc.elementFromPoint(x, y);
        while (hit && hit.shadowRoot && typeof hit.shadowRoot.elementFromPoint === 'function') {
          const inner = hit.shadowRoot.elementFromPoint(x, y);
          if (!inner || inner === hit) break;
          hit = inner;
        }
        for (let depth = 0; hit && depth < 60; depth++) {
          if (hit === anchor) return true;
          hit = hit.parentElement || (hit.getRootNode && hit.getRootNode().host);
        }
        return false;
      }
      node = node.parentElement || (node.getRootNode && node.getRootNode().host);
    }
    return true;
  }

  function hasIssInputFocus(control) {
    const inner = getInnerEditable(control);
    if (!isIssControlReady(control) || !inner || inner.isConnected !== true || isControlLocked(inner)) return false;
    let active = control.ownerDocument && control.ownerDocument.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
    return active === inner;
  }

  function issInputSignature(control) {
    return JSON.stringify(['id', 'name', 'type', 'picture', 'maxlength'].map((name) => control.getAttribute(name)));
  }

  function armIssClickValidation(control, validate) {
    const doc = control.ownerDocument;
    let failure = null;
    const capture = (event) => {
      if (!event.composedPath().includes(control)) return;
      try { validate(); } catch (error) {
        failure = error;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    doc.addEventListener('click', capture, true);
    return { error: () => failure, release: () => doc.removeEventListener('click', capture, true) };
  }

  function armIssInputEventGuard(control) {
    const input = getInnerEditable(control);
    const doc = control && control.ownerDocument;
    if (!input || !doc) throw new Error('ISS: input não identificado para proteção de eventos.');
    let blocked = false;
    const signature = issInputSignature(control);
    const types = ['keydown', 'keypress', 'beforeinput'];
    const capture = (event) => {
      const target = event.composedPath()[0];
      if (target === input && input.isConnected && isIssControlReady(control) && issInputSignature(control) === signature) return;
      blocked = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of types) doc.addEventListener(type, capture, true);
    return {
      blocked: () => blocked,
      release: () => { for (const type of types) doc.removeEventListener(type, capture, true); }
    };
  }

  async function waitForIssInputReady(control, options, dateOnly) {
    const opts = options || {};
    const resolve = typeof opts.resolveControl === 'function' ? opts.resolveControl : () => control;
    let candidate = null;
    let previousInput = null;
    let stableSince = 0;
    const stability=opts.bankFast===true?70:180;
    const ready = await waitForCondition(() => {
      candidate = resolve();
      const inner = getInnerEditable(candidate);
      const typed = !dateOnly || (candidate && candidate.getAttribute('type') === 'date' &&
        String(candidate.getAttribute('picture') || '').includes('99/99/9999') &&
        candidate.getAttribute('maxlength') === '10' &&
        (dateOnly !== 'mask' || /^\s*[\d ]{0,2}\s*\/\s*[\d ]{0,2}\s*\/\s*[\d ]{0,4}\s*$/.test(String(inner && inner.value || ''))));
      if (!isIssControlReady(candidate) || !inner || inner.isConnected !== true || isControlLocked(inner) || !typed) {
        previousInput = null;
        stableSince = 0;
        return false;
      }
      if (inner !== previousInput) { previousInput = inner; stableSince = Date.now(); }
      return Date.now() - stableSince >= stability;
    }, 5000, opts.bankFast===true?35:60, opts.signal);
    return ready ? candidate : null;
  }

  function focusIssFilterTextControl(control, options) {
    const inner = getInnerEditable(control);
    if (!isIssControlReady(control) || !inner || inner.isConnected !== true || isControlLocked(inner)) return false;
    const opts = options || {};
    const selectAll = opts.selectAll !== false;
    try {
      if (typeof inner.focus === 'function') {
        try { inner.focus({ preventScroll: true }); } catch (_) { try { inner.focus(); } catch (_) {} }
      }
      if (selectAll && typeof inner.select === 'function') {
        try { inner.select(); } catch (_) {}
      }
      return hasIssInputFocus(control);
    } catch (_) {
      return false;
    }
  }

  async function dispatchIssFilterTextControl(control, value, options) {
    const opts = options || {};
    const target = String(value == null ? '' : value);
    const writeValue = String(opts.writeValue == null ? target : opts.writeValue);
    const signal = opts.signal;
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const onTrustedText = typeof opts.onTrustedText === 'function' ? opts.onTrustedText : null;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : null;
    control = await waitForIssInputReady(control, opts, false);
    if (!control) return false;
    const current = readIssFilterTextControl(control);
    if (current === target) return true;
    if (!onTrustedText) return false;

    emitDiagnostic(onLog, 'ISS_CORRETORA_TEXT_BEFORE', 'Valor atual do campo antes da escrita confiável.', {
      target: describeActionTarget(control),
      currentValue: current,
      targetValue: target
    });

    if (onTrustedClick && !(opts.bankFast===true&&hasIssInputFocus(control))) {
      const clicked = await Promise.resolve(onTrustedClick(control));
      if (!clicked) return false;
      control = await waitForIssInputReady(control, opts, false);
    } else if(opts.bankFast!==true)control = await waitForIssInputReady(control, opts, false);
    if (!control || !focusIssFilterTextControl(control)) return false;
    emitDiagnostic(onLog, 'ISS_CORRETORA_TEXT_WRITE', 'Enviando texto confiável para o input interno selecionado.', {
      target: describeActionTarget(control),
      targetValue: target,
      writeValue
    });
    const written = !!(await Promise.resolve(onTrustedText(writeValue, control)));
    const confirmed = written && await waitForStableCondition(
      () => isIssControlReady(control) && readIssFilterTextControl(control) === target,
      2500, opts.bankFast===true?35:60, opts.bankFast===true?70:180, signal);
    emitDiagnostic(onLog, 'ISS_CORRETORA_TEXT_AFTER', 'Valor do campo imediatamente após a escrita confiável.', {
      target: describeActionTarget(control),
      writeAccepted: written,
      currentValue: readIssFilterTextControl(control),
      targetValue: target
    });
    return confirmed;
  }

  async function confirmIssSettlementBank(control, options) {
    const opts = options || {};
    if (!control) return false;
    // O Protheus pode completar o banco e avançar para Agência durante
    // Input.insertText. A guarda bloqueia o evento seguinte, mas o retorno
    // da escrita fica false mesmo quando o próprio banco já está correto.
    await dispatchIssFilterTextControl(control, '033', opts);
    const resolve = typeof opts.resolveControl === 'function' ? opts.resolveControl : () => control;
    const confirmed = () => {
      const current = resolve();
      return isIssControlReady(current) && readIssSettlementFieldValue(current) === '033';
    };
    if (!await waitForStableCondition(confirmed, 2500, 80, 180, opts.signal)) return false;
    const current = resolve();
    if (hasIssInputFocus(current) &&
        (typeof opts.onTrustedKey !== 'function' || !await opts.onTrustedKey('Tab', current))) return false;
    return !!(await waitForStableCondition(confirmed, 2500, 80, 180, opts.signal));
  }


  async function dispatchIssFilterDateControl(control, value, options) {
    const opts = options || {};
    const target = String(value == null ? '' : value);
    const digits = target.replace(/\D/g, '');
    const signal = opts.signal;
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const onTrustedKey = typeof opts.onTrustedKey === 'function' ? opts.onTrustedKey : null;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : null;
    if (!onTrustedKey || digits.length !== 8) return false;
    control = await waitForIssInputReady(control, opts, true);
    if (!control) return false;
    if (readIssFilterTextControl(control) === target) return true;

    emitDiagnostic(onLog, 'ISS_CORRETORA_DATE_BEFORE', 'Valor atual do campo de data antes da digitação por teclas confiáveis.', {
      target: describeActionTarget(control),
      currentValue: readIssFilterTextControl(control),
      targetValue: target
    });

    if (onTrustedClick) {
      const clicked = await Promise.resolve(onTrustedClick(control));
      if (!clicked) return false;
    }
    control = await waitForIssInputReady(control, opts, 'mask');
    if (!control || !focusIssFilterTextControl(control)) return false;
    const input = getInnerEditable(control);
    const signature = issInputSignature(control);
    const sameEditor = () => getInnerEditable(control) === input && issInputSignature(control) === signature;
    let prefix = '';

    for (const digit of digits) {
      throwIfAborted(signal);
      // Não force foco a cada tecla: perder o foco durante a escrita é um
      // estado de erro, não uma autorização para continuar em outro campo.
      if (!sameEditor() || !hasIssInputFocus(control)) {
        emitDiagnostic(onLog, 'ISS_INPUT_GUARD_BLOCKED', 'Digitação interrompida: o input foi recriado ou perdeu foco.', { target: describeActionTarget(control), digitsConfirmed: prefix.length });
        return false;
      }
      const sent = !!(await Promise.resolve(onTrustedKey(digit, control)));
      if (!sent) return false;
      prefix += digit;
      const acknowledged = await waitForCondition(() =>
        isIssControlReady(control) && sameEditor() &&
        readIssFilterTextControl(control).replace(/\D/g, '') === prefix, 1000, 40, signal);
      if (!acknowledged) return false;
    }

    throwIfAborted(signal);
    // A máscara pode avançar automaticamente após o oitavo dígito (gravação).
    // Nesse caso não refocalize nem envie um segundo Tab para outro controle.
    let commitKey = null;
    if (!sameEditor()) return false;
    if (hasIssInputFocus(control)) {
      if (!await Promise.resolve(onTrustedKey('Tab', control))) return false;
      commitKey = 'Tab';
    }
    const confirmed = await waitForStableCondition(() =>
      isIssControlReady(control) && sameEditor() &&
      readIssFilterTextControl(control) === target, 2500, 60, 240, signal);

    emitDiagnostic(onLog, 'ISS_CORRETORA_DATE_AFTER', 'Data validada após digitação e saída do campo.', {
      target: describeActionTarget(control),
      currentValue: readIssFilterTextControl(control),
      targetValue: target,
      keyCount: digits.length,
      commitKey,
      confirmed
    });
    return confirmed;
  }

  async function fillIssFilterTextControl(control, value, options) {
    const opts = options || {};
    const target = String(value == null ? '' : value);
    if (readIssFilterTextControl(control) === target) return true;
    if (!await dispatchIssFilterTextControl(control, target, opts)) return false;
    return waitForCondition(() => readIssFilterTextControl(control) === target, 2500, 60, opts.signal);
  }

  function formatIssDayTenOfCurrentMonth(dateValue) {
    const date = dateValue instanceof Date ? dateValue : new Date();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = String(date.getFullYear());
    return '10/' + month + '/' + year;
  }

  function formatIssFilterConditionCaption(rule) {
    const item = rule || {};
    const field = String(item.field == null ? '' : item.field).trim();
    const operator = String(item.operator == null ? '' : item.operator).trim();
    const rawValue = String(item.value == null ? '' : item.value);
    const value = rawValue.replace(/'/g, "''");
    if (!field || !operator) return '';
    if (String(item.valueType || '').toLowerCase() === 'date') return field + ' ' + operator + ' ' + rawValue;
    return field + ' ' + operator + " '" + value + "'";
  }

  function getIssGridColumnValues(doc, headerLabel) {
    const wanted = normalizeText(headerLabel);
    const grids = listIssActiveNodes(doc || document, (node) => {
      if (String(node.tagName || '').toUpperCase() !== 'WA-TGRID') return false;
      let advpl = '';
      try { advpl = String(node.getAttribute && node.getAttribute('data-advpl') || '').toLowerCase(); } catch (_) {}
      return !advpl || advpl === 'tgrid';
    });
    const matching = [];
    for (const grid of grids) {
      let root = null;
      try { root = grid.shadowRoot; } catch (_) {}
      if (!root) continue;
      let headers = [];
      try { headers = Array.from(root.querySelectorAll('thead th')); } catch (_) {}
      const index = headers.findIndex((th) => {
        let text = '';
        try { text = th.innerText || th.textContent || ''; } catch (_) {}
        return normalizeText(text) === wanted;
      });
      if (index < 0) continue;
      matching.push({ grid, root, index });
    }
    if (matching.length !== 1) return [];
    let rows = [];
    try { rows = Array.from(matching[0].root.querySelectorAll('tbody tr')); } catch (_) {}
    return rows.map((row) => {
      let cells = [];
      try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
      const cell = cells[matching[0].index];
      try { return String(cell && (cell.innerText || cell.textContent) || '').trim(); } catch (_) { return ''; }
    });
  }

  function parseIssProtheusCurrencyCents(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return 0;
    const negative = /^\s*-/.test(raw);
    const normalized = raw.replace(/[^0-9,.-]/g, '').replace(/\./g, '').replace(',', '.');
    const numeric = Number(normalized);
    if (!Number.isFinite(numeric)) return 0;
    const cents = Math.round(Math.abs(numeric) * 100);
    return negative ? -cents : cents;
  }

  function parseIssProtheusGridMatrix(headers, rows) {
    const sourceHeaders = Array.isArray(headers) ? headers : [];
    const sourceRows = Array.isArray(rows) ? rows : [];
    const headerIndex = new Map();
    sourceHeaders.forEach((header, index) => headerIndex.set(normalizeText(header), index));

    const fields = [
      ['prefix', 'Prefixo'], ['title', 'No. Titulo'], ['installment', 'Parcela'], ['type', 'Tipo'],
      ['supplier', 'Fornecedor'], ['store', 'Loja'], ['supplierName', 'Nome Fornece'],
      ['nature', 'Natureza'], ['natureDescription', 'Desc. Natur.'], ['issueDate', 'DT Emissao'],
      ['dueDate', 'Vencimento'], ['actualDueDate', 'Vencto Real'], ['titleValueText', 'Vlr.Titulo']
    ];
    const missing = fields.filter((field) => !headerIndex.has(normalizeText(field[1]))).map((field) => field[1]);
    if (missing.length) {
      throw new Error('ISS Corretora: a grade do Protheus não contém as colunas obrigatórias: ' + missing.join(', ') + '.');
    }

    return sourceRows.map((row) => {
      const cells = Array.isArray(row) ? row : [];
      const record = {};
      fields.forEach(([key, label]) => {
        const value = cells[headerIndex.get(normalizeText(label))];
        record[key] = String(value == null ? '' : value).trim();
      });
      record.settlementDate = headerIndex.has(normalizeText('DT Baixa'))
        ? String(cells[headerIndex.get(normalizeText('DT Baixa'))] || '').trim() : '';
      record.titleValueCents = parseIssProtheusCurrencyCents(record.titleValueText);
      record.identity = [record.prefix, record.title, record.installment, record.type, record.supplier, record.store].join('|');
      return record;
    }).filter((record) => record.identity.replace(/\|/g, '') !== '');
  }

  function getIssProtheusPageFingerprint(records) {
    const list = Array.isArray(records) ? records : [];
    if (!list.length) return 'empty';
    return [list.length, list[0].identity, list[list.length - 1].identity].join('::');
  }

  function armIssGridPageClickValidation(control, readPage, expectedFingerprint) {
    let pageChanged = false;
    const guard = armIssClickValidation(control, () => {
      const current = getIssProtheusPageFingerprint(readPage());
      if (current === expectedFingerprint) return;
      pageChanged = true;
      throw new Error('ISS Corretora: a página da grade mudou antes do clique de repetição.');
    });
    return {
      pageChanged: () => pageChanged,
      error: guard.error,
      release: guard.release
    };
  }

  function buildIssProtheusRecordsSummary(records) {
    const list = Array.isArray(records) ? records : [];
    const uniqueValue = (key, multipleLabel) => {
      const values = Array.from(new Set(list.map((item) => String(item && item[key] || '').trim()).filter(Boolean)));
      return values.length === 1 ? values[0] : (values.length > 1 ? multipleLabel : '—');
    };
    return {
      recordCount: list.length,
      totalTitleValueCents: list.reduce((total, item) => total + (Number(item && item.titleValueCents) || 0), 0),
      issCount: list.filter((item) => normalizeText(item && item.type) === 'iss').length,
      txCount: list.filter((item) => normalizeText(item && item.type) === 'tx').length,
      actualDueDate: uniqueValue('actualDueDate', 'Múltiplos'),
      nature: uniqueValue('nature', 'Múltiplas')
    };
  }

  function buildIssProtheusSummarySections(summaryData, reconciliationData) {
    const summary = summaryData || {};
    const reconciliation = reconciliationData || {};
    const pluralTitles = Number(reconciliation.subsetSelectedCount) === 1 ? 'título' : 'títulos';
    return [
      {
        id: 'settlement',
        title: 'Conciliação da guia',
        items: [
          { id: 'guide', label: 'Total da guia', valueCents: reconciliation.guideTotalCents, tone: 'blue' },
          { id: 'direct', label: 'Baixas diretas', valueCents: reconciliation.directSettlementValueCents, tone: 'green' },
          ...(Number(reconciliation.alreadyPaidUnmatchedValueCents) > 0 ? [{
            id: 'already-paid', label: 'Já baixados sem par no CSV',
            valueCents: reconciliation.alreadyPaidUnmatchedValueCents, tone: 'slate'
          }] : []),
          { id: 'missing', label: 'Valor faltante', valueCents: reconciliation.subsetTargetCents, tone: 'amber' },
          {
            id: 'subset', label: 'Subconjunto escolhido', valueCents: reconciliation.subsetSelectedValueCents,
            detail: String(Number(reconciliation.subsetSelectedCount) || 0) + ' ' + pluralTitles, tone: 'purple'
          },
          { id: 'residual', label: 'Saldo residual', valueCents: reconciliation.subsetResidualCents, tone: 'slate' }
        ]
      },
      {
        id: 'protheus',
        title: 'Resumo do Protheus',
        items: [
          { id: 'records', label: 'Total de registros', value: summary.recordCount },
          { id: 'total', label: 'Valor total', valueCents: summary.totalTitleValueCents },
          { id: 'iss', label: 'Títulos ISS', value: summary.issCount },
          { id: 'tx', label: 'Títulos TX', value: summary.txCount },
          { id: 'due-date', label: 'Vencto real', value: summary.actualDueDate },
          { id: 'nature', label: 'Natureza', value: summary.nature }
        ]
      },
      {
        id: 'conference',
        title: 'Conferência com a Prefeitura',
        items: [
          {
            id: 'matched', label: 'Correspondências diretas', value: reconciliation.matchedCount,
            detailCents: reconciliation.matchedValueCents
          },
          { id: 'one-cent', label: 'Diferença de R$ 0,01', value: reconciliation.oneCentMatchedCount },
          {
            id: 'not-found', label: 'ISS não encontrados', value: reconciliation.notFoundCount,
            detailCents: reconciliation.notFoundValueCents
          },
          {
            id: 'municipal-only', label: 'Prefeitura sem título', value: reconciliation.unmatchedMunicipalCount,
            detailCents: reconciliation.unmatchedMunicipalValueCents
          }
        ]
      }
    ];
  }

  async function findBestIssSubset(items, targetCents, options) {
    const opts = options || {};
    throwIfAborted(opts.signal);
    const target = Number(targetCents);
    if (!Number.isSafeInteger(target) || target <= 0) {
      return {
        selectedIndexes: [],
        selectedValueCents: 0,
        residualCents: Math.max(0, Number.isSafeInteger(target) ? target : 0),
        candidateCount: 0
      };
    }

    const source = Array.isArray(items) ? items : [];
    const candidates = source.map((item, index) => ({
      index,
      cents: Number(item && item.titleValueCents)
    })).filter((item) => Number.isSafeInteger(item.cents) && item.cents > 0 && item.cents <= target);

    const candidateTotal = candidates.reduce((sum, item) => sum + item.cents, 0);
    const searchLimit = Math.min(target, candidateTotal);
    if (searchLimit <= 0) {
      return { selectedIndexes: [], selectedValueCents: 0, residualCents: target, candidateCount: candidates.length };
    }
    if (candidateTotal <= target) {
      return {
        selectedIndexes: candidates.map((candidate) => candidate.index),
        selectedValueCents: candidateTotal,
        residualCents: target - candidateTotal,
        candidateCount: candidates.length
      };
    }

    const unreachable = 0x7fffffff;
    const rowBytes = Math.ceil((searchLimit + 1) / 8);
    const estimatedDpBytes = ((searchLimit + 1) * 4) + (candidates.length * rowBytes);
    const maxDpBytes = 128 * 1024 * 1024;
    if (!Number.isSafeInteger(estimatedDpBytes) || estimatedDpBytes > maxDpBytes) {
      throw new Error('ISS Corretora: o cálculo do subconjunto excedeu o limite de memória segura. Reduza os títulos candidatos antes de continuar.');
    }
    const counts = new Int32Array(searchLimit + 1);
    counts.fill(unreachable);
    counts[0] = 0;
    const decisions = candidates.map(() => new Uint8Array(rowBytes));
    let workUntilYield = 65536;
    let lastYieldAt = Date.now();

    for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
      const candidate = candidates[candidateIndex];
      for (let sum = searchLimit; sum >= candidate.cents; sum--) {
        if (--workUntilYield === 0) {
          throwIfAborted(opts.signal);
          if (Date.now() - lastYieldAt >= 8) {
            await abortableSleep(0, opts.signal);
            lastYieldAt = Date.now();
          }
          workUntilYield = 65536;
        }
        const prior = sum - candidate.cents;
        if (counts[prior] === unreachable) continue;
        const nextCount = counts[prior] + 1;
        if (nextCount >= counts[sum]) continue;
        counts[sum] = nextCount;
        decisions[candidateIndex][sum >> 3] |= 1 << (sum & 7);
      }
      throwIfAborted(opts.signal);
      if (candidateIndex % 4 === 3) await abortableSleep(0, opts.signal);
    }

    let best = searchLimit;
    while (best > 0 && counts[best] === unreachable) best--;
    const selectedIndexes = [];
    let remaining = best;
    for (let candidateIndex = candidates.length - 1; candidateIndex >= 0 && remaining > 0; candidateIndex--) {
      const selected = (decisions[candidateIndex][remaining >> 3] & (1 << (remaining & 7))) !== 0;
      if (!selected) continue;
      selectedIndexes.push(candidates[candidateIndex].index);
      remaining -= candidates[candidateIndex].cents;
    }
    selectedIndexes.sort((left, right) => left - right);

    return {
      selectedIndexes,
      selectedValueCents: best,
      residualCents: target - best,
      candidateCount: candidates.length
    };
  }

  function reconcileIssMunicipalWithProtheus(municipalRecords, protheusRecords) {
    const municipal = Array.isArray(municipalRecords) ? municipalRecords : [];
    const protheus = Array.isArray(protheusRecords) ? protheusRecords : [];
    const municipalEntries = municipal.map((record, index) => ({ record: record || {}, index, used: false }));
    const availableByValue = new Map();

    municipalEntries.forEach((entry) => {
      const cents = Number(entry.record.issDueCents);
      if (!Number.isSafeInteger(cents) || cents < 0) return;
      if (!availableByValue.has(cents)) availableByValue.set(cents, []);
      availableByValue.get(cents).push(entry);
    });

    const records = protheus.map((sourceRecord) => {
      const record = Object.assign({}, sourceRecord || {});
      record.municipalMatchStatus = 'not-found';
      record.municipalMatchKind = 'none';
      record.municipalSourceType = '';
      record.municipalNfseNumber = '';
      record.municipalGuideNumber = '';
      record.municipalServiceCode = '';
      record.municipalIssDueCents = 0;
      record.municipalDifferenceCents = 0;
      record.shouldSettle = false;
      return record;
    });

    const takeAvailableByValue = (cents) => {
      const queue = availableByValue.get(cents);
      if (!queue) return null;
      while (queue.length && queue[0].used) queue.shift();
      return queue.length ? queue.shift() : null;
    };

    const peekAvailableByValue = (cents) => {
      const queue = availableByValue.get(cents);
      if (!queue) return null;
      while (queue.length && queue[0].used) queue.shift();
      return queue.length ? queue[0] : null;
    };

    const applyMatch = (record, match, kind) => {
      if (!record || !match) return false;
      match.used = true;
      record.municipalMatchStatus = 'matched';
      record.municipalMatchKind = kind;
      record.municipalSourceType = String(match.record.sourceType || '');
      record.municipalNfseNumber = String(match.record.nfseNumber || '');
      record.municipalGuideNumber = String(match.record.guideNumber || '');
      record.municipalServiceCode = String(match.record.serviceCode || '');
      record.municipalIssDueCents = Number(match.record.issDueCents) || 0;
      record.municipalDifferenceCents = Number(record.titleValueCents) - Number(match.record.issDueCents);
      record.shouldSettle = true;
      return true;
    };

    // Primeira análise: reserva todos os valores exatos antes de usar tolerância.
    records.forEach((record) => {
      const cents = Number(record.titleValueCents);
      if (!Number.isSafeInteger(cents) || cents < 0) return;
      applyMatch(record, takeAvailableByValue(cents), 'exact');
    });

    // Segunda análise: somente títulos ainda não encontrados, com limite absoluto de um centavo.
    records.forEach((record) => {
      if (record.municipalMatchStatus === 'matched') return;
      const cents = Number(record.titleValueCents);
      if (!Number.isSafeInteger(cents) || cents < 0) return;
      const candidates = [peekAvailableByValue(cents - 1), peekAvailableByValue(cents + 1)]
        .filter(Boolean).sort((left, right) => left.index - right.index);
      const selected = candidates[0] || null;
      if (!selected) return;
      const municipalCents = Number(selected.record.issDueCents);
      applyMatch(record, takeAvailableByValue(municipalCents), 'one-cent');
    });

    const unmatchedMunicipalRecords = municipalEntries.filter((entry) => !entry.used).map((entry) => entry.record);
    const matched = records.filter((record) => record.municipalMatchStatus === 'matched');
    const notFound = records.filter((record) => record.municipalMatchStatus === 'not-found');
    return {
      records,
      unmatchedMunicipalRecords,
      summary: {
        matchedCount: matched.length,
        matchedValueCents: matched.reduce((sum, record) => sum + (Number(record.titleValueCents) || 0), 0),
        exactMatchedCount: matched.filter((record) => record.municipalMatchKind === 'exact').length,
        oneCentMatchedCount: matched.filter((record) => record.municipalMatchKind === 'one-cent').length,
        notFoundCount: notFound.length,
        notFoundValueCents: notFound.reduce((sum, record) => sum + (Number(record.titleValueCents) || 0), 0),
        notApplicableCount: records.length - matched.length - notFound.length,
        unmatchedMunicipalCount: unmatchedMunicipalRecords.length,
        unmatchedMunicipalValueCents: unmatchedMunicipalRecords.reduce((sum, record) => sum + (Number(record && record.issDueCents) || 0), 0)
      }
    };
  }

  async function applyIssSubsetSelection(reconciliation, guideTotalCents, options) {
    const source = reconciliation && typeof reconciliation === 'object' ? reconciliation : {};
    const result = Object.assign({}, source, {
      records: (Array.isArray(source.records) ? source.records : []).map((record) => Object.assign({}, record)),
      summary: Object.assign({}, source.summary || {}),
      unmatchedMunicipalRecords: Array.isArray(source.unmatchedMunicipalRecords)
        ? source.unmatchedMunicipalRecords.slice() : []
    });
    const guideTotal = Number(guideTotalCents);
    if (!Number.isSafeInteger(guideTotal) || guideTotal <= 0)
      throw new Error('ISS Corretora: total pago da guia inválido; baixa bloqueada.');

    result.records.forEach((record) => {
      const date = String(record.settlementDate || '').trim();
      const hasDate = date.replace(/[\s/]/g, '') !== '';
      if (hasDate && !/^\d{2}\/\d{2}\/\d{4}$/.test(date))
        throw new Error('ISS Corretora: DT Baixa ilegível para ' + record.identity + '; cálculo da guia bloqueado.');
      record.settlementSource = record.shouldSettle === true ? 'direct' : hasDate ? 'already-paid' : 'none';
      if (record.settlementSource === 'already-paid') record.shouldSettle = true;
    });
    const directSettlementValueCents = result.records
      .filter((record) => record.settlementSource === 'direct')
      .reduce((sum, record) => sum + (Number.isSafeInteger(Number(record.titleValueCents)) ? Number(record.titleValueCents) : 0), 0);
    const alreadyPaidUnmatchedValueCents = result.records
      .filter((record) => record.settlementSource === 'already-paid')
      .reduce((sum, record) => sum + (Number.isSafeInteger(Number(record.titleValueCents)) ? Number(record.titleValueCents) : 0), 0);
    if (directSettlementValueCents + alreadyPaidUnmatchedValueCents > guideTotal)
      throw new Error('ISS Corretora: títulos diretos e já baixados excedem o total pago na guia; baixa bloqueada.');
    const subsetTargetCents = guideTotal - directSettlementValueCents - alreadyPaidUnmatchedValueCents;
    const candidateRecords = result.records.filter((record) => record.settlementSource === 'none');
    const subset = await findBestIssSubset(candidateRecords, subsetTargetCents, options);
    const selectedIndexes = new Set(subset.selectedIndexes);

    candidateRecords.forEach((record, index) => {
      if (!selectedIndexes.has(index)) return;
      record.shouldSettle = true;
      record.settlementSource = 'subset';
    });

    Object.assign(result.summary, {
      guideTotalCents: guideTotal,
      directSettlementValueCents,
      alreadyPaidUnmatchedValueCents,
      subsetTargetCents,
      subsetCandidateCount: subset.candidateCount,
      subsetSelectedCount: subset.selectedIndexes.length,
      subsetSelectedValueCents: subset.selectedValueCents,
      subsetResidualCents: subset.residualCents,
      totalSettlementValueCents: directSettlementValueCents + alreadyPaidUnmatchedValueCents + subset.selectedValueCents
    });
    return result;
  }

  function getIssRunDisplayOptions(options) {
    const source = options && typeof options === 'object' ? options : {};
    return {
      showGuideConference: source.showGuideConference === true,
      showProtheusRecords: source.showProtheusRecords === true,
      settleAllRecords: source.settleAllRecords === true,
      startAfterFilter: source.startAfterFilter === true,
      pauseAtDueDate: source.pauseAtDueDate === true
    };
  }

  function chooseIssReadyControl(nodes) {
    const ready = [...new Set(Array.isArray(nodes) ? nodes : [])].filter(isIssControlReady);
    return ready.length === 1 ? ready[0] : null;
  }

  function isIssSettlementMenuItemSelected(node, expectedCaption) {
    const caption = String(node && node.getAttribute && node.getAttribute('caption') || '')
      .replace(/<[^>]*>/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    if (caption !== expectedCaption || !node.classList || !node.classList.contains('selected')) return false;
    if (expectedCaption === 'baixa manual') return node.classList.contains('expanded');
    if (expectedCaption === 'baixar') return isIssSettlementMenuItemSelected(node.parentElement, 'baixa manual');
    return false;
  }

  // Fluxo independente de Receber. O menu Baixas contém o submenu Baixar;
  // a opção Baixa Manual usada no ISS NÃO existe nesta rotina.
  async function openSantanderReceivablesSettlementMenu(options) {
    const opts=options||{}, wait=opts.wait;
    if(typeof wait!=='function'||typeof opts.trustedClick!=='function'||
       typeof opts.trustedHover!=='function')
      throw new Error('Recebimentos: comandos de menu indisponíveis.');
    const log=(code,msg,data)=>emitDiagnostic(opts.onLog,code,msg,data);
    const group=()=>opts.findBaixas&&opts.findBaixas();
    const action=()=>opts.findBaixar&&opts.findBaixar();
    if(!await wait(()=>!!(opts.findOther&&opts.findOther())||!!group(),5000))
      throw new Error('Recebimentos: Outras Ações não foi localizado na grade.');
    // Abrir o menu só se Baixas não estiver visível. Evita cliques de
    // alternância que fecham o menu já aberto.
    if(!group()){
      // Um clique 200 ms após selecionar a linha pode anteceder a atualização
      // do menu pelo Protheus. Espera a opção ficar utilizável; se nenhum
      // popup apareceu, tenta abrir até três vezes, com seleção revalidada.
      for(let attempt=1;attempt<=3&&!group();attempt++){
        throwIfAborted(opts.signal);
        if(attempt>1 && typeof opts.canRetryMenu==='function' && !opts.canRetryMenu())
          throw new Error('Recebimentos: seleção mudou antes da nova tentativa de abrir o menu.');
        const button=opts.findOther&&opts.findOther();
        if(button)await Promise.resolve(opts.trustedClick(button));
        if(await wait(()=>!!group(),2000))break;
        const visiblyOpen=!!(opts.isMenuVisible&&opts.isMenuVisible());
        log('SANTANDER_RECEIVABLES_MENU_WAIT',
          'Opção Baixas ainda não ficou pronta após Outras Ações.',{attempt,visiblyOpen});
        if(visiblyOpen){
          if(await wait(()=>!!group(),3500))break;
          throw new Error('Recebimentos: menu aberto mas Baixas indisponível; nenhuma baixa iniciada.');
        }
        // Somente tentar novo clique quando não houver popup aberto.
        
      }
      if(!group())throw new Error('Recebimentos: menu Outras Ações não exibiu Baixas após tentativa verificada.');
    }
    log('SANTANDER_RECEIVABLES_MENU_GROUP',
      'Menu Baixas encontrado; expandindo o submenu de Contas a Receber.',
      {caption:'Baixas',action:'Baixar'});
    // Hover é necessário para abrir o submenu sem disparar a ação financeira.
    // Se já expandido, não alternar nem clicar novamente no menu.
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(opts.signal);
      const expanded=group()&&group().classList&&group().classList.contains('expanded');
      if(expanded&&action())break;
      const item=group();
      if(!item)throw new Error('Recebimentos: menu Baixas desapareceu.');
      await Promise.resolve(opts.trustedHover(item));
      if(await wait(()=>{
        const item=group();return !!(item&&item.classList&&item.classList.contains('expanded')&&action());
      },2000))break;
    }
    const submenu=group();
    if(!submenu||!submenu.classList||!submenu.classList.contains('expanded')||!action())
      throw new Error('Recebimentos: submenu Baixas > Baixar não abriu; nenhuma baixa iniciada.');
    log('SANTANDER_RECEIVABLES_SUBMENU_READY',
      'Submenu Baixas > Baixar identificado no Contas a Receber.');
    let selected=false;
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(opts.signal);
      const item=action();
      if(!item)break;
      if(item.classList&&item.classList.contains('selected')){selected=true;break;}
      await Promise.resolve(opts.trustedHover(item));
      selected=await wait(()=>{
        const target=action();return !!(target&&target.classList&&target.classList.contains('selected'));
      },2000);
      if(selected)break;
    }
    if(!selected)throw new Error('Recebimentos: opção Baixar não foi selecionada; operação cancelada por segurança.');
    // Baixa é operação financeira: clique ÚNICO; nunca repetir sem ler o estado.
    if(!await Promise.resolve(opts.trustedClick(action())))
      throw new Error('Recebimentos: clique Baixar recusado; verifique o Protheus antes de repetir.');
    const opened=await wait(()=>!!opts.dialog(),10000);
    if(!opened){
      log('SANTANDER_RECEIVABLES_DIALOG_NOT_CONFIRMED',
        'Baixar acionado, mas a janela de baixa não pôde ser identificada. Não repetir clique.',
        {group:'Baixas',action:'Baixar'});
      return null;
    }
    log('SANTANDER_RECEIVABLES_DIALOG_CONFIRMED',
      'Baixa a Receber aberta por Outras Ações > Baixas > Baixar.');
    return opts.dialog();
  }

  async function openIssSettlementMenu(options) {
    const opts = options || {};
    const wait = opts.wait;
    const maxOpenAttempts = 5;
    const openIntervalMs = 3000;
    const report = (category, message, data) => emitDiagnostic(opts.onLog, category, message, data);

    // Outras Ações alterna o menu: nunca clicar novamente se Baixa Manual
    // já estiver visível (mesmo que ainda não esteja pronto para receber hover).
    if (!await wait(() => !!opts.findOther() || !!opts.findManual(), 4000))
      throw new Error('ISS Corretora: Outras Ações não está disponível no diálogo ativo; confira janelas abertas.');

    let menuReady = !!opts.findManual();
    for (let attempt = 1; !menuReady && attempt <= maxOpenAttempts; attempt++) {
      throwIfAborted(opts.signal);
      // Um item ainda em transição pode existir no DOM mas não estar clicável.
      // Neste caso não alternamos Outras Ações: apenas esperamos ficar pronto.
      const menuRendered = !!(opts.findManualAny && opts.findManualAny());
      const other = !menuRendered ? opts.findOther() : null;
      if (opts.onStatus) opts.onStatus('ISS CORRETORA — abrindo Outras Ações (' + attempt + '/' + maxOpenAttempts + ')...');
      let clicked = false;
      if (other) clicked = !!(await opts.trustedClick(other));
      report('ISS_SETTLEMENT_MENU_ATTEMPT', 'Verificando abertura de Outras Ações para Baixa Manual.', {
        attempt, maxAttempts: maxOpenAttempts, clicked, menuRendered
      });
      // A cada 3 segundos, verifica a presença da opção antes de autorizar
      // qualquer novo clique; também reavalia se o CDP retornou false.
      menuReady = !!(await wait(() => !!opts.findManual(), openIntervalMs));
      if (menuReady) break;
      if (attempt < maxOpenAttempts) {
        report('ISS_SETTLEMENT_MENU_RETRY', 'Baixa Manual ainda não apareceu; aguardando para readquirir Outras Ações.', {
          attempt, nextAttempt: attempt + 1, intervalMs: openIntervalMs
        });
      }
    }
    if (!menuReady)
      throw new Error('ISS Corretora: opção Baixa Manual não apareceu após 5 verificações de Outras Ações (intervalos de 3 segundos).');

    report('ISS_SETTLEMENT_MENU_READY', 'Opção Baixa Manual encontrada; nenhuma nova abertura de Outras Ações será enviada.');
    if (!await opts.trustedHover(opts.findManual()) ||
        !await wait(() => isIssSettlementMenuItemSelected(opts.findManual(), 'baixa manual'), 4000))
      throw new Error('ISS Corretora: submenu Baixa Manual não ficou expandido e selecionado.');
    if (!await wait(() => !!opts.findAction(), 4000))
      throw new Error('ISS Corretora: submenu abriu mas a opção Baixar não ficou visível.');
    const action = opts.findAction();
    if (!action || !await opts.trustedHover(action) ||
        !await wait(() => isIssSettlementMenuItemSelected(opts.findAction(), 'baixar'), 2000))
      throw new Error('ISS Corretora: opção Baixar não ficou selecionada; nenhuma baixa iniciada.');
    // Baixar abre a operação financeira: clique único, sem retry cego.
    if (!await opts.trustedClick(action)) return null;
    if (!await wait(() => !!opts.dialog(), 5000)) return null;
    return opts.dialog();
  }

  function assertIssPreappliedFilter(records, rules) {
    if (!Array.isArray(records) || !records.length) throw new Error('ISS Corretora: filtro pré-aplicado sem registros para conferência.');
    const fields = { Natureza: 'nature', 'Vencto Real': 'actualDueDate' };
    if (!Array.isArray(rules) || rules.length !== 2 ||
        !rules.some((rule) => rule.field === 'Natureza' && String(rule.value) === '20505') ||
        !rules.some((rule) => rule.field === 'Vencto Real' && /^10\/\d{2}\/\d{4}$/.test(String(rule.value))))
      throw new Error('ISS Corretora: regras do filtro pré-aplicado não foram definidas com segurança.');
    for (const rule of rules || []) {
      const field = String(rule && rule.field || '');
      const key = fields[field];
      if (!key || !records.every((record) => normalizeText(record && record[key]) === normalizeText(rule.value))) {
        throw new Error('ISS Corretora: filtro pré-aplicado não confere com ' + field + '; nenhuma baixa iniciada.');
      }
    }
    return true;
  }

  function chooseFirstIssSettlementRecord(records) {
    return (Array.isArray(records) ? records : []).find((item) => item && item.shouldSettle === true &&
      !/^\d{2}\/\d{2}\/\d{4}$/.test(String(item.settlementDate || '').trim())) || null;
  }

  // Exceção Santander restrita a títulos selecionados manualmente e
  // expressamente autorizados após o alerta de DT Baixa anterior.
  function isAuthorizedSantanderPriorSettlement(record, options) {
    const opts = options || {};
    const date = String(record && record.settlementDate || '').trim();
    return !!(record && opts.allowPreviouslySettled === true &&
      /^\d{2}\/\d{2}\/\d{4}$/.test(String(opts.expectedPaymentDate || '')) &&
      record.manualOverride === true && record.allowPriorSettlement === true &&
      /^\d{2}\/\d{2}\/\d{4}$/.test(date) &&
      record.previousSettlementDate === date && date !== opts.expectedPaymentDate);
  }

  function planIssSettlementBatch(records, options) {
    const pending = [];
    const alreadyPaid = [];
    const seen = new Set();
    for (const record of Array.isArray(records) ? records : []) {
      if (!record || record.shouldSettle !== true) continue;
      if (!record.identity || seen.has(record.identity) ||
          !Number.isSafeInteger(record.titleValueCents) || record.titleValueCents <= 0)
        throw new Error('ISS Corretora: título SIM duplicado ou sem identificação/valor válido; lote bloqueado.');
      seen.add(record.identity);
      const date = String(record.settlementDate || '').trim();
      const hasDate = date.replace(/[\s/]/g, '') !== '';
      if (hasDate && !/^\d{2}\/\d{2}\/\d{4}$/.test(date))
        throw new Error('ISS Corretora: DT Baixa ilegível para ' + record.identity + '; lote bloqueado.');
      (hasDate && !isAuthorizedSantanderPriorSettlement(record, options) ? alreadyPaid : pending).push(record);
    }
    return { pending, alreadyPaid, totalCents: pending.reduce((sum, record) => sum + record.titleValueCents, 0) };
  }

  async function runIssSettlementBatch(records, options) {
    const opts = options || {};
    const plan = planIssSettlementBatch(records, opts);
    const result = { ...plan, settled: [], cancelled: false };
    if (!plan.pending.length) return result;
    if (typeof opts.confirm !== 'function' || typeof opts.settle !== 'function')
      throw new Error('ISS Corretora: confirmação e execução do lote indisponíveis.');
    throwIfAborted(opts.signal);
    if (!await opts.confirm(plan)) return { ...result, cancelled: true };
    for (const record of plan.pending) {
      throwIfAborted(opts.signal);
      if (opts.onProgress) opts.onProgress(record, result.settled.length, plan.pending.length);
      const confirmed = await opts.settle(record);
      if (!confirmed || confirmed.identity !== record.identity)
        throw new Error('ISS Corretora: baixa de ' + record.identity + ' não foi confirmada; lote interrompido.');
      result.settled.push(record);
    }
    return result;
  }

  function isIssSettlementConfirmed(record, rows, expectedDate) {
    if (!record || !record.identity || !/^\d{2}\/\d{2}\/\d{4}$/.test(String(expectedDate || ''))) return false;
    const matches = (Array.isArray(rows) ? rows : []).filter((entry) => entry && entry.identity === record.identity);
    return matches.length === 1 && matches[0].titleValueCents === record.titleValueCents &&
      String(matches[0].settlementDate || '').trim() === expectedDate;
  }

  function isIssSettlementGridReady(doc) {
    try { return assertIssGridUnblocked(doc); } catch (_) { return false; }
  }

  function readIssSettlementFieldValue(control) {
    if (!control) return '';
    let inner = null;
    try { inner = control.shadowRoot && control.shadowRoot.querySelector('input,textarea,select'); } catch (_) {}
    return String(inner && inner.value != null ? inner.value : control.value == null ? '' : control.value).trim();
  }

  // Ajustes só podem vir da escolha SIM feita manualmente na conferência Santander.
  // Centesimos inteiros evitam arredondamento em operação financeira.
  function getSantanderCorSettlementAdjustment(record, options) {
    if (!record || !options || options.allowSettlementAdjustments !== true ||
        !/^\d{2}\/\d{2}\/\d{4}$/.test(String(options.expectedPaymentDate || '')) ||
        record.manualOverride !== true || !record.manualAdjustment) return null;
    const item = record.manualAdjustment;
    if (!Number.isSafeInteger(item.fineCents) || item.fineCents < 0 ||
        !Number.isSafeInteger(item.discountCents) || item.discountCents < 0 ||
        (!item.fineCents && !item.discountCents)) return null;
    return item;
  }

  function parseSantanderSettlementFieldCents(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) return null;
    if (/^-?\d+\.\d{1,2}$/.test(text)) return Math.round(Number(text) * 100);
    if (/^-?\d+$/.test(text)) return Number(text) * 100;
    if (!/^-?[\d.,]+$/.test(text)) return null;
    const cents = parseIssProtheusCurrencyCents(text);
    return Number.isSafeInteger(cents) ? cents : null;
  }

  // Valor Pago deve refletir EXATAMENTE: restante antes da baixa + multa - desconto.
  function verifySantanderCorSettlementAdjustment(record, form, options) {
    const adjustment = getSantanderCorSettlementAdjustment(record, options);
    if (!adjustment) return true;
    const originalBase = record.settlementBasePaymentValueCents;
    const expected = originalBase + adjustment.fineCents - adjustment.discountCents;
    return Number.isSafeInteger(originalBase) && originalBase > 0 &&
      Number.isSafeInteger(expected) && expected > 0 &&
      form && form.fineCents === adjustment.fineCents &&
      form.discountCents === adjustment.discountCents && form.paymentValueCents === expected;
  }

  function getIssSettlementIdentityDifferences(record, form, options) {
    const keys = ['prefix', 'title', 'installment', 'type', 'supplier'];
    const differences = keys.filter((key) => !form || String(form[key] || '').trim() !== String(record && record[key] || '').trim());
    const original = record && record.titleValueCents;
    const paidNow = form && form.paymentValueCents;
    const authorizedPartial = isAuthorizedSantanderPriorSettlement(record, options);
    const adjustment = getSantanderCorSettlementAdjustment(record, options);
    const adjustedPayment = adjustment && Number.isSafeInteger(record.settlementBasePaymentValueCents) ?
      record.settlementBasePaymentValueCents + adjustment.fineCents - adjustment.discountCents : null;
    // O Protheus já desconta Pagtos.Parciais do campo Valor Pago: por
    // exemplo, original 7.800,00 e pagamento anterior 3.900,00 => 3.900,00.
    // Somente a seleção manual de título com DT Baixa ANTERIOR pode usar
    // esse valor parcial (ou integral se ainda exibido assim). Exige confirmação
    // explícita do usuário; jamais se aplica ao ISS ou à baixa automática.
    const correctValue = Number.isSafeInteger(original) && original > 0 &&
      Number.isSafeInteger(paidNow) && paidNow > 0 &&
      (adjustedPayment !== null
        ? paidNow === adjustedPayment && verifySantanderCorSettlementAdjustment(record, form, options)
        : authorizedPartial
          ? paidNow <= original && (!record.santanderPayment ||
              record.santanderPayment.valueCents === paidNow)
          : paidNow === original);
    if (!correctValue) differences.push('paymentValueCents');
    return differences;
  }

  function assertIssSettlementForm(record, form, options) {
    const expectedDate = String(options && options.expectedPaymentDate || '').trim();
    if (record && record.manualAdjustment &&
        (!getSantanderCorSettlementAdjustment(record, options) ||
          !verifySantanderCorSettlementAdjustment(record, form, options)))
      throw new Error('Santander COR: Multa/Desconto ou Valor Pago divergente; Salvar bloqueado.');
    if (getIssSettlementIdentityDifferences(record, form, options).length ||
        form.reason !== 'DEBITO CC' || form.bank !== '033' ||
        !/^\d{2}\/\d{2}\/\d{4}$/.test(form.paymentDate || '') ||
        form.paymentDate !== form.debitDate ||
        (expectedDate && (form.paymentDate !== expectedDate || form.debitDate !== expectedDate))) {
      throw new Error('Baixa: formulário divergente; Salvar bloqueado. Confira título, banco 033, motivo, datas e valor.');
    }
  }

  async function runIssSingleSettlement(record, adapter, options) {
    const opts = options || {};
    const authorizedPartial = isAuthorizedSantanderPriorSettlement(record, opts);
    if (!record || record.shouldSettle !== true || !record.identity ||
        (/^\d{2}\/\d{2}\/\d{4}$/.test(String(record.settlementDate || '').trim()) && !authorizedPartial))
      throw new Error('ISS Corretora: título para baixa não foi confirmado ou já possui data de baixa.');
    throwIfAborted(opts.signal);
    const located = await adapter.locate(record);
    if (!located || located.identity !== record.identity || located.titleValueCents !== record.titleValueCents ||
        (authorizedPartial ? String(located.settlementDate || '').trim() !== record.previousSettlementDate :
          /^\d{2}\/\d{2}\/\d{4}$/.test(String(located.settlementDate || '').trim())))
      throw new Error('ISS Corretora: linha selecionada divergente; nenhuma baixa iniciada.');
    const opened = await adapter.open(record);
    if (!opened) throw new Error('ISS Corretora: janela de baixa não abriu.');
    const prepared = await adapter.configure(record, opened);
    assertIssSettlementForm(record, prepared, opts);
    throwIfAborted(opts.signal);
    if (!await adapter.approve(record, prepared)) {
      if (adapter.cancel && !await adapter.cancel()) throw new Error('ISS Corretora: cancelamento da janela não foi confirmado.');
      return null;
    }
    // Leia de novo imediatamente antes do clique: a aprovação humana não autoriza
    // uma janela ou um título que mudou durante a confirmação.
    const finalForm = adapter.read ? await adapter.read(record) : prepared;
    assertIssSettlementForm(record, finalForm, opts);
    if ((isAuthorizedSantanderPriorSettlement(record, opts) ||
         getSantanderCorSettlementAdjustment(record, opts)) &&
        (finalForm.paymentValueCents !== prepared.paymentValueCents ||
         finalForm.fineCents !== prepared.fineCents ||
         finalForm.discountCents !== prepared.discountCents))
      throw new Error('Santander COR: Valor Pago mudou ou multa/desconto foi alterado após a confirmação; Salvar bloqueado.');
    throwIfAborted(opts.signal);
    if (!await adapter.save(record, finalForm)) throw new Error('ISS Corretora: clique em Salvar recusado; não repetir automaticamente.');
    if (!await adapter.verify(record, finalForm)) throw new Error('ISS Corretora: o Protheus não confirmou a baixa; confira manualmente antes de tentar novamente.');
    // Registrar o Valor Pago REAL do formulário, que pode ser menor do que o
    // valor original em baixas complementares. Só gravar após confirmação.
    record.settledPaymentValueCents = finalForm.paymentValueCents;
    if (getSantanderCorSettlementAdjustment(record, opts)) {
      record.settledFineCents = finalForm.fineCents;
      record.settledDiscountCents = finalForm.discountCents;
    }
    return record;
  }

  // O CDP confirma a entrega do clique, não a mudança de seleção da grade.
  // Aguarde a identidade exata e única permanecer selecionada antes de abrir a baixa.
  function readSelectedIssSettlementTitle(readRows, wanted, options) {
    const rows = readRows();
    const matches = rows.filter((entry) => entry.record && entry.record.identity === wanted.identity);
    const selected = rows.filter((entry) => options && options.admGridSelection === true
      ? entry.row.classList.contains('selected-row') : isTableRowSelected(entry.row));
    return matches.length === 1 && selected.length === 1 && selected[0] === matches[0] &&
      matches[0].record.titleValueCents === wanted.titleValueCents ? matches[0].record : null;
  }

  async function confirmIssSettlementTitleSelection(readRows, wanted, options) {
    const opts = options || {};
    const started = Date.now();
    let confirmed = null;
    const stable = await waitForStableCondition(() => {
      confirmed = readSelectedIssSettlementTitle(readRows, wanted, opts);
      return !!confirmed;
    }, 4000, 80, 450, opts.signal);
    if (!stable || !confirmed) {
      let selected = [];
      try {
        selected = readRows().filter((entry) => isTableRowSelected(entry.row))
          .map((entry) => entry.record ? entry.record.identity : null);
      } catch (_) {}
      emitDiagnostic(opts.onLog, 'ISS_SETTLEMENT_SELECTION_TIMEOUT',
        'Seleção exata do título não estabilizou; baixa bloqueada.', {
          identity: wanted.identity, selected, elapsedMs: Date.now() - started
        });
      throw new Error('ISS Corretora: Protheus não confirmou a seleção do título.');
    }
    emitDiagnostic(opts.onLog, 'ISS_SETTLEMENT_SELECTION_CONFIRMED',
      'Seleção única do título estabilizada antes da baixa.', {
        identity: confirmed.identity, elapsedMs: Date.now() - started
      });
    return confirmed;
  }

  // ADM: a grade real usa selection-mode=row, um scroller focável e células
  // contendo div/label. O primeiro clique pode só devolver foco à grade.
  // Nunca simular a classe selected-row nem usar o índice como identidade.
  async function selectAdmSettlementTitle(readRows, wanted, options) {
    const opts = options || {};
    const signal = opts.signal;
    const log = (strategy, data) => emitDiagnostic(opts.onLog, 'SANTANDER_ADM_GRID_SELECTION',
      'Seleção verificada de título na grade ADM.', { identity: wanted.identity, strategy, ...data });
    const snapshot = (entry) => ({ identity: entry.record.identity,
      value: entry.record.titleValueText, settlementDate: entry.record.settlementDate });
    const getHit = () => {
      const rows = readRows();
      const hits = rows.filter((entry) => entry.record && entry.record.identity === wanted.identity);
      if (hits.length !== 1 || hits[0].record.titleValueCents !== wanted.titleValueCents ||
          hits[0].record.settlementDate !== wanted.settlementDate)
        throw new Error('Santander ADM: título, valor ou data de baixa mudou durante a seleção.');
      return hits[0];
    };
    const selected = (rows) => rows.filter((entry) => entry.record && entry.row.classList.contains('selected-row'));
    const scrollerFor = (entry) => {
      const scroll = entry.row.closest('.horizontal-scroll[tabindex]');
      const host = scroll && scroll.getRootNode().host;
      if (!host || String(host.tagName).toUpperCase() !== 'WA-TGRID' ||
          host.getAttribute('selection-mode') !== 'row') return null;
      return scroll;
    };
    const focusGrid = (scroll) => {
      if (!scroll || !scroll.isConnected) return false;
      try { scroll.focus({ preventScroll: true }); } catch (_) { return false; }
      return scroll.getRootNode().activeElement === scroll;
    };
    const waitSelected = async (timeout) => {
      const ok = await waitForStableCondition(() => {
        getHit();
        return !!readSelectedIssSettlementTitle(readRows, wanted, opts);
      }, timeout, 80, 350, signal);
      return ok ? readSelectedIssSettlementTitle(readRows, wanted, opts) : null;
    };
    // A cada tentativa resolver novamente a linha, pois o Lit pode reciclá-la.
    // Priorizar o label que contém o número real e depois sua célula/div.
    for (const strategy of ['title-label', 'title-div', 'title-cell', 'supplier-label']) {
      throwIfAborted(signal);
      let hit = getHit();
      const scroll = scrollerFor(hit);
      if (!scroll) throw new Error('Santander ADM: estrutura de seleção da grade não reconhecida.');
      if (readSelectedIssSettlementTitle(readRows, wanted, opts)) {
        const ready = await waitSelected(1000);
        if (ready) { log('already-selected', {}); return ready; }
      }
      const focus = focusGrid(scroll);
      hit = getHit();
      const cell = strategy === 'supplier-label' ? hit.supplierCell : hit.titleCell;
      const target = strategy.endsWith('-label') ? cell && cell.querySelector('label') :
        strategy === 'title-div' ? cell && cell.querySelector('div') : cell;
      if (!target || !target.isConnected) continue;
      // Fazer o scroll só na célula e não recentralizar o host inteiro no CDP.
      try { target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) {}
      if (getHit().row !== hit.row || !hit.row.contains(target)) continue;
      log(strategy, { focus, rowId: hit.row.id, before: selected(readRows()).map(e => e.record.identity) });
      const sent = await opts.onTrustedClick(target, { noScroll: true, settlementGridRow: snapshot(hit) });
      const ready = await waitSelected(2200);
      if (ready) { log(strategy + '-confirmed', { sent }); return ready; }
      log(strategy + '-unconfirmed', { sent, selected: selected(readRows()).map(e => e.record.identity) });
    }
    // Se o mouse não mudar a seleção, navegar pelo teclado no scroller real.
    // Cada seta deve mover exatamente para a linha vizinha conhecida; se não,
    // parar. O índice é apenas direção, nunca uma autorização de baixa.
    const maxSteps = readRows().length;
    for (let step = 0; step < maxSteps; step++) {
      throwIfAborted(signal);
      let hit = getHit();
      const scroll = scrollerFor(hit);
      if (!focusGrid(scroll)) break;
      const rows = readRows();
      const active = selected(rows);
      hit = getHit();
      if (active.length !== 1) break;
      const from = rows.findIndex(entry => entry.row === active[0].row);
      const to = rows.findIndex(entry => entry.row === hit.row);
      if (from < 0 || to < 0) break;
      if (from === to) {
        const ready = await waitSelected(1000);
        if (ready) { log('keyboard-confirmed', { steps: step }); return ready; }
        break;
      }
      const direction = to > from ? 1 : -1;
      const next = rows[from + direction];
      if (!next || !next.record || scrollerFor(next) !== scroll) break;
      const expected = snapshot(next);
      const key = direction > 0 ? 'ArrowDown' : 'ArrowUp';
      log('keyboard-step', { key, from: active[0].record.identity, expected: expected.identity });
      const sent = await opts.onTrustedKey(key, scroll, { settlementGridRow: snapshot(active[0]), gridNavigation: true });
      if (!sent) break;
      const moved = await waitForStableCondition(() => {
        getHit();
        const current = selected(readRows());
        return current.length === 1 && current[0].record.identity === expected.identity &&
          current[0].record.titleValueText === expected.value && current[0].record.settlementDate === expected.settlementDate;
      }, 3000, 80, 180, signal);
      if (!moved) break;
      const ready = readSelectedIssSettlementTitle(readRows, wanted, opts);
      if (ready) {
        const stable = await waitSelected(1000);
        if (stable) { log('keyboard-confirmed', { steps: step + 1 }); return stable; }
        break;
      }
    }
    // Última validação (sem enviar outra ação) e falha segura com diagnóstico.
    getHit();
    return confirmIssSettlementTitleSelection(readRows, wanted, opts);
  }

  async function settleIssRecordInProtheus(doc, record, options) {
    const opts = options || {};
    const signal = opts.signal;
    const expectedPaymentDate = String(opts.expectedPaymentDate || '').trim();
    if (expectedPaymentDate && !/^\d{2}\/\d{2}\/\d{4}$/.test(expectedPaymentDate))
      throw new Error('Santander COR: data do banco inválida; baixa bloqueada.');
    const trustedClick = opts.onTrustedClick;
    const trustedHover = opts.onTrustedHover;
    const trustedText = opts.onTrustedText;
    const trustedKey = opts.onTrustedKey;
    const caption = (node) => String(node && node.getAttribute && node.getAttribute('caption') || '')
      .replace(/<[^>]*>/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    if (typeof trustedClick !== 'function' || typeof trustedText !== 'function' ||
        typeof trustedKey !== 'function' || typeof trustedHover !== 'function' || typeof opts.onApprove !== 'function')
      throw new Error('ISS Corretora: controles confiáveis da baixa não estão disponíveis.');
    const unique = (scope, selector, predicate, requireReady) => {
      const nodes = [...new Set(collectRoots(scope).flatMap((root) => {
        try { return Array.from(root.querySelectorAll(selector)); } catch (_) { return []; }
      }))].filter((node) => isElementStateActive(node) && (!predicate || predicate(node)));
      return requireReady ? chooseIssReadyControl(nodes) : (nodes.length === 1 ? nodes[0] : null);
    };
    const dialog = () => unique(doc, 'wa-dialog[title="Baixas a Pagar"]', null, true);
    const field = (name) => {
      const panel = dialog();
      return panel && unique(panel, 'wa-text-input,wa-combobox', (node) => node.getAttribute('name') === name);
    };
    const value = (name) => {
      const control = field(name);
      return readIssSettlementFieldValue(control);
    };
    const readForm = () => {
      const reason = field('cMotBx');
      return dialog() && reason ? {
        prefix: value('SE2->E2_PREFIXO'), title: value('SE2->E2_NUM'), installment: value('SE2->E2_PARCELA'),
        type: value('cTipo'), supplier: value('SE2->E2_FORNECE'),
        reason: readIssFilterComboboxText(reason).toUpperCase(), bank: value('cBanco'),
        paymentDate: value('dBaixa'), debitDate: value('dDebito'),
        paymentValueCents: parseIssProtheusCurrencyCents(value('nValPgto')),
        discountCents: parseSantanderSettlementFieldCents(value('nDescont')),
        fineCents: parseSantanderSettlementFieldCents(value('nMulta'))
      } : null;
    };
    const readRows = () => {
      const grid = findIssProtheusGrid(doc);
      const root = grid && grid.shadowRoot;
      if (!root) throw new Error('ISS Corretora: grade não encontrada para a baixa.');
      const headers = Array.from(root.querySelectorAll('thead th')).map((th) => String(th.innerText || th.textContent || '').trim());
      if (!headers.some((header) => normalizeText(header) === 'dt baixa'))
        throw new Error('ISS Corretora: coluna DT Baixa ausente; não é seguro prosseguir.');
      const titleColumns = headers.map((header, index) => normalizeText(header) === 'no. titulo' ? index : -1)
        .filter((index) => index >= 0);
      if (titleColumns.length !== 1)
        throw new Error('ISS Corretora: coluna No. Titulo não identificada de forma única; baixa bloqueada.');
      const supplierColumn = headers.findIndex(header => normalizeText(header) === 'fornecedor');
      return Array.from(root.querySelectorAll('tbody tr')).map((row) => {
        const cells = Array.from(row.querySelectorAll('td'));
        return {
          row, titleCell: cells[titleColumns[0]], supplierCell: cells[supplierColumn],
          record: parseIssProtheusGridMatrix(headers, [cells.map((cell) => String(cell.innerText || cell.textContent || '').trim())])[0]
        };
      });
    };
    // ISS: esperar apenas leituras transitórias; não repetir ações de gravação.
    const adaptive=opts.issAdaptiveWait===true;
    const assertNoIssAlert=()=>{
      if(adaptive&&hasSantanderBankBlockingAlert(doc))throw Error('ISS: aviso do Protheus ativo; operação interrompida. Confira antes de repetir.');
    };
    const readReadyRows=async()=>{
      if(!adaptive)return readRows();
      assertNoIssAlert();
      try { return readRows(); } catch(error) {
        emitDiagnostic(opts.onLog,'ISS_GRID_READ_WAIT','Grade temporariamente indisponível; aguardando leitura.',{error:String(error.message||error)});
        let rows=null;
        await waitForCondition(()=>{
          if(hasSantanderBankBlockingAlert(doc))return true;
          try{rows=readRows();return true;}catch(_){return false;}
        },5000,100,signal);
        assertNoIssAlert();
        if(rows===null)throw error;
        return rows;
      }
    };
    const adapter = {
      locate: async (wanted) => {
        const seen = new Set();
        for (let page = 0; page < 500; page++) {
          throwIfAborted(signal);
          const rows = await readReadyRows();
          const hits = rows.filter((entry) => entry.record && entry.record.identity === wanted.identity);
          if (hits.length) {
            if (hits.length !== 1 || hits[0].record.titleValueCents !== wanted.titleValueCents)
              throw new Error('ISS Corretora: identidade ou valor do título divergente na grade; baixa bloqueada.');
            if (opts.admGridSelection === true) return selectAdmSettlementTitle(readRows, wanted, opts);
            const cell = hits[0].titleCell;
            if (!cell || !await trustedClick(cell)) throw new Error('ISS Corretora: seleção do título recusada.');
            // Não repita o clique às cegas: apenas espere a seleção real.
            return confirmIssSettlementTitleSelection(readRows, wanted, opts);
          }
          const fingerprint = getIssProtheusPageFingerprint(rows.map((entry) => entry.record));
          if (seen.has(fingerprint)) break;
          seen.add(fingerprint);
          const next = findIssGridNavigationButton(doc, 'pageDown');
          if (!next || !isIssControlReady(next) || !await trustedClick(next)) break;
          const changed = await waitForCondition(() => {
            if(adaptive&&hasSantanderBankBlockingAlert(doc))return true;
            const pageRows=readIssProtheusGridPage(doc);
            return (!adaptive||pageRows.length>0)&&getIssProtheusPageFingerprint(pageRows)!==fingerprint;
          }, adaptive?5000:3000, 80, signal);
          assertNoIssAlert();
          if (!changed) break;
        }
        throw new Error('ISS Corretora: título indicado como SIM não localizado na grade; nenhuma baixa efetuada.');
      },
      open: async (wanted) => {
        if (!readSelectedIssSettlementTitle(readRows, wanted, opts))
          throw new Error('ISS Corretora: seleção mudou antes de abrir a baixa; operação bloqueada.');
        // O Protheus mantém componentes de janelas antigas no DOM. Um botão
        // ainda visível dentro de wa-dialog[blocked] não pode receber CDP.
        const findOther = () => unique(doc, 'wa-button', (node) => caption(node) === 'outras acoes', true);
        const findManual = () => unique(doc, 'wa-menu-popup-item', (node) => caption(node) === 'baixa manual', true);
        const findManualAny = () => unique(doc, 'wa-menu-popup-item', (node) => caption(node) === 'baixa manual', false);
        const findAction = () => unique(doc, 'wa-menu-popup-item', (node) =>
          caption(node) === 'baixar' && node.parentElement === findManual(), true);
        return openIssSettlementMenu({
          findOther, findManual, findManualAny, findAction, dialog, trustedClick, trustedHover,
          signal, onLog: opts.onLog, onStatus: opts.onStatus,
          wait: (predicate, timeoutMs) => waitForCondition(predicate, timeoutMs, 80, signal)
        });
      },
      configure: async () => {
        let initial = readForm();
        if(adaptive){
          assertNoIssAlert();
          const incomplete=f=>!f||['prefix','title','installment','type','supplier'].some(k=>String(record[k]||'').trim()&&!String(f[k]||'').trim())||!Number.isSafeInteger(f.paymentValueCents)||f.paymentValueCents<=0;
          if(incomplete(initial)){
            emitDiagnostic(opts.onLog,'ISS_SETTLEMENT_FORM_WAIT','Formulário de baixa ainda incompleto; aguardando campos.',{identity:record.identity});
            await waitForCondition(()=>{
              if(hasSantanderBankBlockingAlert(doc))return true;
              initial=readForm();return !incomplete(initial);
            },5000,100,signal);
            assertNoIssAlert();
            initial=readForm();
          }
        }
        const adjustment = getSantanderCorSettlementAdjustment(record, opts);
        const originalRecord = adjustment ? { ...record, manualAdjustment: null } : record;
        const differences = getIssSettlementIdentityDifferences(originalRecord, initial, opts);
        if (differences.length)
          throw new Error('ISS Corretora: dados da janela divergentes (' + differences.join(', ') + '); Salvar bloqueado.');
        if (record.manualAdjustment && !adjustment)
          throw new Error('Santander COR: ajuste de multa/desconto não autorizado.');
        if (adjustment && (initial.fineCents !== 0 || initial.discountCents !== 0))
          throw new Error('Santander COR: formulário já contém multa ou desconto; confira manualmente.');
        const reason = field('cMotBx');
        if (!reason || !setIssFilterComboboxByText(reason, 'DEBITO CC')) throw new Error('ISS Corretora: motivo DÉBITO CC não confirmado.');
        const bank = field('cBanco');
        if (!await confirmIssSettlementBank(bank, {
          signal, onTrustedClick: trustedClick, onTrustedText: trustedText, onTrustedKey: trustedKey,
          resolveControl: () => field('cBanco')
        })) throw new Error('ISS Corretora: banco 033 não confirmado.');
        if (expectedPaymentDate) {
          // No ISS as datas predefinidas são preservadas. No Santander devem
          // coincidir EXATAMENTE com a data do pagamento do Excel.
          for (const name of ['dBaixa', 'dDebito']) {
            throwIfAborted(signal);
            const control = field(name);
            if (!control) throw new Error('Santander COR: campo ' + name + ' indisponível; Salvar bloqueado.');
            if (readIssSettlementFieldValue(control) !== expectedPaymentDate) {
              const accepted = await dispatchIssFilterDateControl(control, expectedPaymentDate, {
                signal, onTrustedClick: trustedClick, onTrustedKey: trustedKey,
                onLog: opts.onLog, resolveControl: () => field(name)
              });
              if (!accepted) throw new Error('Santander COR: data ' + name +
                ' não foi aceita pelo Protheus (' + expectedPaymentDate + '); Salvar bloqueado.');
            }
          }
          const datesReady = await waitForStableCondition(() => {
            const form = readForm();
            return !!form && form.paymentDate === expectedPaymentDate && form.debitDate === expectedPaymentDate;
          }, 3500, 80, 250, signal);
          if (!datesReady) throw new Error('Santander COR: datas de baixa e débito não conferem com o Excel; Salvar bloqueado.');
          emitDiagnostic(opts.onLog, 'SANTANDER_COR_SETTLEMENT_DATES_READY',
            'Data de baixa e débito verificadas contra o pagamento efetivado.', {
              identity: record.identity, paymentDate: expectedPaymentDate
            });
        }
        // O saldo antes dos ajustes deve permanecer o mesmo após banco e datas.
        const beforeAdjustments = readForm();
        if (!beforeAdjustments || beforeAdjustments.paymentValueCents !== initial.paymentValueCents)
          throw new Error('Santander COR: Valor Pago mudou antes de preencher multa/desconto; Salvar bloqueado.');
        if (adjustment) {
          record.settlementBasePaymentValueCents = beforeAdjustments.paymentValueCents;
          const expectedPaid = record.settlementBasePaymentValueCents +
            adjustment.fineCents - adjustment.discountCents;
          if (!Number.isSafeInteger(expectedPaid) || expectedPaid <= 0)
            throw new Error('Santander COR: valor calculado após multa/desconto inválido; Salvar bloqueado.');
          for (const [fieldName, amount] of [['nMulta', adjustment.fineCents], ['nDescont', adjustment.discountCents]]) {
            if (!amount) continue;
            const target = field(fieldName);
            if (!target || !isIssControlReady(target))
              throw new Error('Santander COR: campo ' + fieldName + ' indisponível; Salvar bloqueado.');
            const fmt = (amount / 100).toFixed(2).replace('.', ',');
            if (!await trustedClick(target) || !focusIssFilterTextControl(target))
              throw new Error('Santander COR: não foi possível focar ' + fieldName + '; Salvar bloqueado.');
            // A máscara numérica pode mudar o foco durante a digitação:
            // confirme o campo pela LEITURA, não apenas pelo retorno do CDP.
            await trustedText(fmt, target);
            const typed = await waitForCondition(() => {
              const form = readForm();
              return form && form[fieldName === 'nMulta' ? 'fineCents' : 'discountCents'] === amount;
            }, 2500, 70, signal);
            if (!typed) throw new Error('Santander COR: ' + fieldName + ' não recebeu o valor solicitado; Salvar bloqueado.');
            // O Protheus calcula Valor Pago após a saída do campo (blur).
            await trustedKey('Tab', target);
            if (!await waitForStableCondition(() => {
              const updated = readForm();
              return updated && updated[fieldName === 'nMulta' ? 'fineCents' : 'discountCents'] === amount;
            }, 4500, 80, 220, signal))
              throw new Error('Santander COR: ' + fieldName + ' não corresponde ao valor informado; Salvar bloqueado.');
          }
          if (!await waitForStableCondition(() => verifySantanderCorSettlementAdjustment(record, readForm(), opts),
              4500, 80, 250, signal))
            throw new Error('Santander COR: Valor Pago não refletiu multa/desconto; Salvar bloqueado.');
          emitDiagnostic(opts.onLog, 'SANTANDER_COR_ADJUSTMENT_VERIFIED',
            'Multa/Desconto e Valor Pago calculado confirmados na janela do Protheus.', {
              identity: record.identity, baseCents: record.settlementBasePaymentValueCents,
              fineCents: adjustment.fineCents, discountCents: adjustment.discountCents,
              finalCents: expectedPaid
            });
        }
        const prepared = readForm();
        return prepared;
      },
      read: readForm,
      approve: opts.onApprove,
      cancel: async () => {
        const panel = dialog();
        const button = panel && unique(panel, 'wa-button', (node) => caption(node) === 'cancelar', true);
        return !!button && !!(await trustedClick(button)) && !!(await waitForCondition(() => !dialog(), 4000, 80, signal));
      },
      save: async () => {
        assertNoIssAlert();
        const button = dialog() && unique(dialog(), 'wa-button', (node) => caption(node) === 'salvar', true);
        if (!button || !isIssControlReady(button)) return false;
        const guard = armIssClickValidation(button, () => {assertNoIssAlert();assertIssSettlementForm(record, readForm(), opts);});
        try { return !!(await trustedClick(button)) && !guard.error(); }
        finally { guard.release(); }
      },
      verify: async (_wanted, form) => {
        // A janela pode ficar no DOM marcada como blocked logo após Salvar.
        // Só leia a grade quando a janela realmente deixar de cobri-la.
        const ready = await waitForStableCondition(() => {
          if(adaptive&&hasSantanderBankBlockingAlert(doc))return true;
          if(!isIssSettlementGridReady(doc))return false;
          if(!adaptive)return true;
          // Janela fechada sozinha não prova que a grade terminou de atualizar.
          try{readRows();return !!findIssProtheusGrid(doc);}catch(_){return false;}
        }, adaptive?20000:12000, 100, 250, signal);
        assertNoIssAlert();
        if (!ready) return false;
        const localConfirmed = await waitForCondition(() => {
          if(adaptive&&hasSantanderBankBlockingAlert(doc))return true;
          try { return isIssSettlementConfirmed(record, readIssProtheusGridPage(doc), form.paymentDate); }
          catch (_) { return false; }
        }, adaptive?7000:4000, 100, signal);
        assertNoIssAlert();
        if (localConfirmed) return true;
        // A grade pode saltar de página após Salvar: nesse caso percorra tudo
        // e exija encontrar exatamente o título baixado com a data esperada.
        if(adaptive)emitDiagnostic(opts.onLog,'ISS_SETTLEMENT_VERIFY_GRID','Baixa enviada uma única vez; buscando confirmação na grade completa.',{identity:record.identity});
        const all = await collectIssProtheusGridRecords(doc, { signal, onTrustedClick: trustedClick });
        assertNoIssAlert();
        return isIssSettlementConfirmed(record, all, form.paymentDate);
      }
    };
    return runIssSingleSettlement(record, adapter, opts);
  }

  function findIssProtheusGrid(doc) {
    const required = ['prefixo', 'no. titulo', 'natureza', 'vencto real', 'vlr.titulo'];
    const grids = listIssActiveNodes(doc || document, (node) => String(node.tagName || '').toUpperCase() === 'WA-TGRID');
    const matches = grids.filter((grid) => {
      let root = null;
      try { root = grid.shadowRoot; } catch (_) {}
      if (!root) return false;
      let labels = [];
      try { labels = Array.from(root.querySelectorAll('thead th')).map((th) => normalizeText(th.innerText || th.textContent || '')); } catch (_) {}
      return required.every((label) => labels.includes(label));
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function readIssProtheusGridPage(doc) {
    const grid = findIssProtheusGrid(doc || document);
    if (!grid) throw new Error('ISS Corretora: a grade filtrada do Contas a Pagar não foi localizada de forma única.');
    let root = null;
    try { root = grid.shadowRoot; } catch (_) {}
    if (!root) throw new Error('ISS Corretora: a grade filtrada não disponibilizou seu conteúdo para leitura.');
    const text = (node) => {
      try { return String(node && (node.innerText || node.textContent) || '').trim(); } catch (_) { return ''; }
    };
    let headers = [];
    let rows = [];
    try {
      headers = Array.from(root.querySelectorAll('thead th')).map(text);
      rows = Array.from(root.querySelectorAll('tbody tr')).map((row) => Array.from(row.querySelectorAll('td')).map(text));
    } catch (_) {}
    if (!rows.length) throw new Error('ISS Corretora: o filtro foi aplicado, mas a grade não apresentou registros para conferência.');
    return parseIssProtheusGridMatrix(headers, rows);
  }

  function findIssGridNavigationButton(doc, action, gridResolver) {
    const fileByAction = {
      top: 'fwskin_scroll_top.png',
      bottom: 'fwskin_scroll_btm.png',
      pageDown: 'fwskin_scroll_pgdown.png'
    };
    const expected = fileByAction[action];
    if (!expected) return null;
    const source = doc || document;
    const grid = typeof gridResolver === 'function' ? gridResolver(source) : findIssProtheusGrid(source);
    let scope = grid;
    for (let depth = 0; scope && depth < 60 && String(scope.tagName || '').toUpperCase() !== 'WA-DIALOG'; depth++) {
      scope = scope.parentElement || (scope.getRootNode && scope.getRootNode().host);
    }
    const roots = collectRoots(scope || source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let buttons = [];
      try { buttons = Array.from(root.querySelectorAll('wa-button')); } catch (_) {}
      for (const button of buttons) {
        if (!button || seen.has(button)) continue;
        seen.add(button);
        let source = '';
        try { source += String(button.getAttribute('style') || ''); } catch (_) {}
        try { source += ' ' + String(button.shadowRoot && button.shadowRoot.innerHTML || ''); } catch (_) {}
        if (source.toLowerCase().includes(expected)) matches.push(button);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function assertIssGridUnblocked(doc) {
    const openSettlement = listIssActiveNodes(doc || document, (node) =>
      String(node.tagName || '').toUpperCase() === 'WA-DIALOG' &&
      String(node.getAttribute && node.getAttribute('title') || '') === 'Baixas a Pagar'
    ).some(isElementStateActive);
    if (openSettlement) {
      throw new Error('ISS Corretora: feche a janela Baixas a Pagar com Cancelar antes de ler a grade; se Salvar já foi acionado, confira a baixa antes de prosseguir.');
    }
    return true;
  }

  async function collectIssProtheusGridRecords(doc, options) {
    const source = doc || (typeof document !== 'undefined' ? document : null);
    const opts = options || {};
    const signal = opts.signal;
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const readPage = typeof opts.readPage === 'function' ? opts.readPage : () => readIssProtheusGridPage(source);
    const clickNavigation = async (action, expectedFingerprint) => {
      if (source) assertIssGridUnblocked(source);
      let target = null;
      const ready = await waitForStableCondition(() => {
        target = findIssGridNavigationButton(source, action, opts.gridResolver);
        return !!target && isIssControlReady(target);
      }, 5000, 80, 180, signal);
      if (!ready && target && isControlLocked(target)) return action === 'top';
      if (!ready) throw new Error('ISS Corretora: a navegação "' + action + '" da grade não ficou pronta; o diálogo permaneceu bloqueado ou em transição.');
      if (!target) throw new Error('ISS Corretora: o botão de navegação "' + action + '" da grade não foi localizado de forma única.');
      if (expectedFingerprint && getIssProtheusPageFingerprint(readPage()) !== expectedFingerprint) return 'page-changed';
      if (!onTrustedClick) throw new Error('ISS Corretora: interação confiável não foi disponibilizada para percorrer a grade.');
      const pageGuard = expectedFingerprint ? armIssGridPageClickValidation(target, readPage, expectedFingerprint) : null;
      try {
        const clicked = !!(await Promise.resolve(onTrustedClick(target)));
        if (pageGuard && pageGuard.pageChanged()) return 'page-changed';
        if (!clicked) {
          if (source) assertIssGridUnblocked(source);
          throw new Error('ISS Corretora: o Protheus recusou o clique de navegação "' + action + '" da grade; verifique se há uma janela aberta sobre o filtro.');
        }
        return true;
      } finally {
        if (pageGuard) pageGuard.release();
      }
    };
    const advancePage = typeof opts.advancePage === 'function' ? opts.advancePage : () => clickNavigation('pageDown');
    const retryAdvancePage = typeof opts.retryAdvancePage === 'function'
      ? opts.retryAdvancePage
      : (fingerprint) => clickNavigation('pageDown', fingerprint);
    const restoreTop = typeof opts.restoreTop === 'function' ? opts.restoreTop : () => clickNavigation('top');
    const waitForPageChange = typeof opts.waitForPageChange === 'function'
      ? opts.waitForPageChange
      : (fingerprint) => waitForCondition(() => getIssProtheusPageFingerprint(readPage()) !== fingerprint, 3000, 80, signal);
    const confirmEnd = typeof opts.confirmEnd === 'function'
      ? opts.confirmEnd
      : (typeof opts.advancePage === 'function'
        ? async () => true
        : async (fingerprint) => {
            let bottomClicked = await clickNavigation('bottom');
            if (!bottomClicked) {
              await abortableSleep(400, signal);
              if (getIssProtheusPageFingerprint(readPage()) !== fingerprint) return false;
              bottomClicked = await clickNavigation('bottom');
              if (!bottomClicked) {
                throw new Error('ISS Corretora: os controles inferiores da grade permaneceram bloqueados; não foi possível confirmar o fim dos registros.');
              }
            }
            return !(await Promise.resolve(waitForPageChange(fingerprint)));
          });
    const maxPages = Math.max(1, Number(opts.maxPages) || 500);
    const recordsByIdentity = new Map();
    let topFingerprint = '';

    const waitForNavigationReady = typeof opts.waitForNavigationReady === 'function'
      ? opts.waitForNavigationReady
      : (source
        ? () => waitForStableCondition(() => {
            const top = findIssGridNavigationButton(source, 'top', opts.gridResolver);
            return !!top && isIssControlReady(top);
          }, 8000, 80, 250, signal)
        : async () => true);
    if (source) assertIssGridUnblocked(source);
    const navigationReady = await Promise.resolve(waitForNavigationReady());
    if (!navigationReady) {
      throw new Error('ISS Corretora: a navegação da grade não ficou pronta porque o diálogo do Protheus permaneceu bloqueado.');
    }

    const restoredInitially = await Promise.resolve(restoreTop());
    if (!restoredInitially) throw new Error('ISS Corretora: não foi possível restaurar o início da grade antes da conferência.');
    if (typeof opts.restoreTop !== 'function') {
      await abortableSleep(350, signal);
      const candidateFingerprint = getIssProtheusPageFingerprint(readPage());
      const restoredAgain = await Promise.resolve(restoreTop());
      if (!restoredAgain) throw new Error('ISS Corretora: não foi possível confirmar o início da grade antes da conferência.');
      const movedToTop = await Promise.resolve(waitForPageChange(candidateFingerprint));
      if (movedToTop) await abortableSleep(350, signal);
    }

    try {
      for (let page = 0; page < maxPages; page++) {
        throwIfAborted(signal);
        const records = readPage();
        if (page === 0) topFingerprint = getIssProtheusPageFingerprint(records);
        records.forEach((record) => { if (!recordsByIdentity.has(record.identity)) recordsByIdentity.set(record.identity, record); });
        const fingerprint = getIssProtheusPageFingerprint(records);
        const advanced = await Promise.resolve(advancePage());
        if (!advanced) {
          const reachedEnd = await Promise.resolve(confirmEnd(fingerprint));
          if (!reachedEnd) {
            throw new Error('ISS Corretora: a grade ainda possuía registros abaixo, mas a paginação não avançou com segurança.');
          }
          break;
        }
        let changed = await Promise.resolve(waitForPageChange(fingerprint));
        if (!changed && (typeof opts.advancePage !== 'function' || typeof opts.retryAdvancePage === 'function')) {
          const retryResult = await Promise.resolve(retryAdvancePage(fingerprint));
          if (retryResult === 'page-changed') changed = true;
          else if (retryResult) changed = await Promise.resolve(waitForPageChange(fingerprint));
        }
        if (!changed) {
          const reachedEnd = await Promise.resolve(confirmEnd(fingerprint));
          if (!reachedEnd) {
            throw new Error('ISS Corretora: a grade ainda possuía registros abaixo, mas a paginação não avançou com segurança.');
          }
          break;
        }
        if (page === maxPages - 1) throw new Error('ISS Corretora: a leitura da grade excedeu o limite seguro de páginas.');
      }
    } finally {
      const restored = await Promise.resolve(restoreTop());
      if (!restored) throw new Error('ISS Corretora: não foi possível restaurar o início da grade após a conferência.');
      const verifyTopRestored = typeof opts.verifyTopRestored === 'function'
        ? opts.verifyTopRestored
        : () => getIssProtheusPageFingerprint(readPage()) === topFingerprint;
      const topRestored = topFingerprint && await waitForCondition(verifyTopRestored, 5000, 80, signal);
      if (!topRestored) throw new Error('ISS Corretora: o comando de retorno foi enviado, mas a grade não confirmou a restauração ao início.');
    }

    const records = Array.from(recordsByIdentity.values());
    if (!records.length) throw new Error('ISS Corretora: nenhum registro foi coletado da grade filtrada.');
    return records;
  }

  function isIssGridFilteredByNatureza(doc, expectedValue) {
    const values = getIssGridColumnValues(doc || document, 'Natureza');
    const wanted = normalizeText(expectedValue);
    return values.length > 0 && values.every((value) => normalizeText(value) === wanted);
  }

  function isIssGridFilteredByRules(doc, rules) {
    const sourceRules = Array.isArray(rules) ? rules : [];
    if (!sourceRules.length) return false;
    return sourceRules.every((rule) => {
      const field = String(rule && rule.field || '').trim();
      const expected = String(rule && rule.value == null ? '' : rule.value).trim();
      if (!field) return false;
      const values = getIssGridColumnValues(doc || document, field);
      const wanted = normalizeText(expected);
      const operator = normalizeText(rule && rule.operator || 'Igual a');
      if (operator !== 'igual a' && operator !== 'diferente de') return false;
      return values.length > 0 && values.every((value) =>
        operator === 'diferente de' ? normalizeText(value) !== wanted : normalizeText(value) === wanted
      );
    });
  }

  function getSantanderCorFilterRules(report) {
    const date = String(report && report.paymentDate || '').trim();
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
    if (!match) throw new Error('Santander COR: data do extrato ausente ou inválida.');
    const real = new Date(+match[3], +match[2] - 1, +match[1]);
    if (real.getFullYear() !== +match[3] || real.getMonth() !== +match[2] - 1 || real.getDate() !== +match[1])
      throw new Error('Santander COR: data de pagamento inválida para o filtro.');
    // A imagem de referência mostra 20505, que é a natureza do ISS a excluir.
    return [
      { field: 'Natureza', operator: 'Diferente de', value: '20505' },
      { field: 'Vencto Real', operator: 'Igual a', value: date, valueType: 'date' }
    ];
  }


  function findInvoicePurchaseOrderOption(doc){return findUniqueIssNavigationByPriority(collectIssNavigationCandidates(doc,'wa-text-view','tsay').filter(n=>/^[•·]/.test(String(n.getAttribute('caption')||'').trim())),['title','caption','text'],['Pedidos de Compra'],false);}
  function findInvoicePurchaseOrderMarker(doc){const nodes=listIssActiveNodes(doc,n=>['WA-TEXT-VIEW','WA-DIALOG','WA-WINDOW'].includes(n.tagName)&&!/^[•·]/.test(String(n.getAttribute('caption')||'').trim()));return findUniqueIssNavigationByPriority(nodes,['caption','title','text'],['Pedidos de Compra','Pedido de Compra','Pedidos de Compras'],false);}
  function invoicePurchaseOrderGrid(doc){const matches=[];for(const g of listIssActiveNodes(doc,n=>n.tagName==='WA-TGRID')){const root=g.shadowRoot;if(!root)continue;const headers=Array.from(root.querySelectorAll('thead th'));const names=headers.map(h=>normalizeText(h.textContent||''));const supplier=names.findIndex(n=>n==='fornecedor');const order=names.findIndex(n=>/^(?:(?:n[ºo°.]?|n[uú]m(?:ero)?\.?)\s*(?:do\s*)?)?pedido(?:\s+de\s+compra)?$/.test(n)||(/^n[uú]mero$/.test(n)&&names.some(h=>invoiceOrderNorm(h)==='dataemissao')&&names.some(h=>invoiceOrderNorm(h)==='vlrtotal')&&names.includes('item')));if(supplier>=0&&(order>=0||findInvoicePurchaseOrderMarker(doc))&&!names.includes('no. titulo')&&!names.includes('vlr.titulo'))matches.push({g,root,supplier,headers});}return matches.length===1?matches[0]:null;}
  function invoicePurchaseOrderEmpty(doc){if(!findInvoicePurchaseOrderMarker(doc)&&!invoicePurchaseOrderGrid(doc))return false;if(findIssFilterManagerMarker(doc)||findIssFilterCreateDialog(doc))return false;const marker=findActiveTextMarker(doc,'sem registros para o filtro selecionado',{preferLeaf:true});if(!marker)return false;const grid=invoicePurchaseOrderGrid(doc);return !grid||!Array.from(grid.root.querySelectorAll('tbody tr')).some(r=>Array.from(r.querySelectorAll('td')).some(t=>String(t.textContent||'').trim()&&!/sem registros para o filtro selecionado/i.test(t.textContent)));}
  function invoicePurchaseOrderReady(doc){return !!findIssCorretoraFilterButton(doc)&&!!(invoicePurchaseOrderGrid(doc)||invoicePurchaseOrderEmpty(doc))&&!findIssFilterManagerMarker(doc)&&!findIssFilterCreateDialog(doc);}
  function invoicePurchaseOrderSupplierValues(doc){const grid=invoicePurchaseOrderGrid(doc);if(!grid)return [];return Array.from(grid.root.querySelectorAll('tbody tr')).filter(r=>Array.from(r.querySelectorAll('td')).some(t=>String(t.textContent||'').trim())).map(r=>String(r.querySelectorAll('td')[grid.supplier]?.textContent||'').trim());}
  function invoiceDateKey(value){const d=parseSantanderProtheusBaseDate(value);return d?d.slice(6)+d.slice(3,5)+d.slice(0,2):'';}
  function invoiceFourMonthStart(value){const d=parseSantanderProtheusBaseDate(value);if(!d)throw Error('NF: emissão inválida para filtro de quatro meses.');const year=Number(d.slice(6)),month=Number(d.slice(3,5)),day=Number(d.slice(0,2));const first=new Date(year,month-1-4,1,12),last=new Date(first.getFullYear(),first.getMonth()+1,0,12).getDate();return String(Math.min(day,last)).padStart(2,'0')+'/'+String(first.getMonth()+1).padStart(2,'0')+'/'+String(first.getFullYear());}
  const invoiceDateFieldAliases=['dataemissao','dtemissao','emissao','datadeemissao','dtdeemissao','dataemiss','dtemiss'];
  const invoiceDateOperatorAliases=['maiorouiguala','maiorouigual','maiorigual','maioriguala','maiorqueouiguala','maiorqueouigual','maiorouigualque','apartirde'];
  function invoiceDateOperatorMatches(label){return String(label||'').trim()==='>='||invoiceDateOperatorAliases.includes(invoiceOrderNorm(label));}
  function invoiceRecentRules(fields){return [{field:'Fornecedor',operator:'Igual a',value:fields.supplierCode},{field:'Data Emissao',operator:'Maior ou igual a',value:invoiceFourMonthStart(fields.issueDate),valueType:'date',invoiceRecentDate:true}];}
  function invoiceRecentRulesValid(rules){return rules.length===2&&rules[0].field==='Fornecedor'&&rules[0].operator==='Igual a'&&invoiceDateFieldAliases.includes(invoiceOrderNorm(rules[1].field))&&invoiceDateOperatorMatches(rules[1].operator)&&rules[1].valueType==='date'&&!!invoiceDateKey(rules[1].value);}
  function buildInvoiceSupplierFilter(requested){
    if(!Array.isArray(requested)||!requested.length||requested.length>20||requested.some(r=>!Array.isArray(r)||!invoiceRecentRulesValid(r)))throw Error('NF: regras de fornecedor/data inválidas.');
    const suppliers=requested.map(r=>String(r[0].value));
    if(suppliers.some(v=>!/^\d{6}$/.test(v))||new Set(suppliers).size!==suppliers.length)throw Error('NF: fornecedores inválidos ou repetidos no filtro.');
    // Um único corte de emissão, pelo menor início solicitado, preserva a busca
    // de todos os fornecedores. Correspondência final continua por nota/fornecedor.
    const earliest=requested.map(r=>r[1]).sort((a,b)=>invoiceDateKey(a.value).localeCompare(invoiceDateKey(b.value)))[0];
    const sets=requested.map(r=>[{...r[0]},{...earliest}]);
    const combined=sets.length>1;
    const rules=sets.map((r,i)=>({...r[0],invoiceTokensBefore:combined?(i?['ou']:['(']):[]}));
    rules.push({...earliest,invoiceTokensBefore:combined?[')','e']:['e']});
    return {sets,rules,suppliers,date:earliest.value};
  }
  const invoiceCombinedFilters=new WeakMap();
  function invoiceRuleKey(rules){return invoiceRecentRulesValid(rules)?String(rules[0].value)+'|'+invoiceDateKey(rules[1].value):'';}
  function invoiceRuleSetsMatch(sets,supplier,date){const key=invoiceDateKey(date);return !!key&&sets.some(r=>String(r[0].value)===supplier&&key>=invoiceDateKey(r[1].value));}
  function invoiceBrowseRuleSets(doc,mode,rules){
    if(!invoiceRecentRulesValid(rules))return [];
    const state=invoiceCombinedFilters.get(doc);
    if(!state||state.mode!==mode)return [rules];
    if(state.banner!==findIssFilterBanner(doc)||state.button!==findIssCorretoraFilterButton(doc))return [];
    return state.sets.some(r=>String(r[0].value)===String(rules[0].value)&&invoiceDateKey(r[1].value)<=invoiceDateKey(rules[1].value))?state.sets:[];
  }
  function invoiceRecentGridMatches(grid,rules,sets=[rules]){
    if(!grid||!sets.length)return false;
    const cols=invoiceOrderColumns(grid.root,{supplier:['fornecedor'],date:invoiceDateFieldAliases});if(!cols)return false;
    const rows=[...grid.root.querySelectorAll('tbody tr')].filter(r=>[...r.querySelectorAll('td')].some(t=>invoiceOrderCellValue(t)));
    return rows.length>0&&rows.every(r=>invoiceRuleSetsMatch(sets,invoiceOrderCellValue(invoiceOrderCell(r,cols.supplier)),invoiceOrderCellValue(invoiceOrderCell(r,cols.date))));
  }
  function invoicePurchaseOrderFilterApplied(doc,rules){const sets=invoiceBrowseRuleSets(doc,'purchase',rules);return sets.length>0&&invoicePurchaseOrderReady(doc)&&!!findIssFilterBanner(doc)&&(invoicePurchaseOrderEmpty(doc)||invoiceRecentGridMatches(invoicePurchaseOrderGrid(doc),rules,sets));}
  // 6.2.18 — consulta dos últimos itens do fornecedor e inclusão assistida de um único pedido COR.
  // Nunca usa COMP fixo, nunca grava sem confirmação explícita, nem repete Salvar.
  const invoiceOrderNorm = v => normalizeSantanderBankProtheusCaption(v).replace(/[^a-z0-9]/g,'');
  function invoiceOrderColumns(root, definitions) {
    const heads=Array.from(root.querySelectorAll('thead th'));
    const result={};
    for(const [key,aliases] of Object.entries(definitions)){
      const found=heads.map((h,i)=>({h,i})).filter(({h})=>aliases.includes(invoiceOrderNorm(h.textContent)));
      if(found.length!==1)return null;
      const {h,i}=found[0];result[key]={index:i,id:h.getAttribute('id'),label:String(h.textContent).trim()};
    }
    return result;
  }
  function invoiceOrderCell(row,col){
    const cells=Array.from(row.querySelectorAll('td'));
    if(col.id!=null&&cells.some(c=>c.hasAttribute('id'))){const matched=cells.filter(c=>c.id===col.id);return matched.length===1?matched[0]:null;}
    return cells[col.index]||null;
  }
  function invoiceOrderCellValue(cell){return String(cell?.querySelector('label')?.textContent??cell?.textContent??'').trim();}
  function invoiceOrderBrowsePage(doc,fields){
    const rules=invoiceRecentRules(fields);
    const ruleSets=invoiceBrowseRuleSets(doc,'purchase',rules);
    if(!ruleSets.length||!invoicePurchaseOrderFilterApplied(doc,rules)||hasSantanderBankBlockingAlert(doc))throw Error('NF: filtro de pedidos não confirmado ou janela de aviso aberta.');
    if(invoicePurchaseOrderEmpty(doc))return {grid:null,rows:[],empty:true,fingerprint:'EMPTY'};
    const grid=invoicePurchaseOrderGrid(doc);if(!grid)throw Error('NF: grade de pedidos ausente.');
    const cols=invoiceOrderColumns(grid.root,{number:['numero','pedido','numerodopedido','numeropedido','npedido','nopedido','numerodepedido','pedidodecompra'],date:['dataemissao','dtemissao','emissao'],supplier:['fornecedor'],value:['vlrtotal','valortotal','total'],item:['item']});
    if(!cols)throw Error('NF: colunas Número, Data Emissão, Fornecedor, Item e Vlr.Total não identificadas de forma única.');
    const rows=[];
    for(const row of grid.root.querySelectorAll('tbody tr')){
      const get=k=>invoiceOrderCellValue(invoiceOrderCell(row,cols[k]));
      const number=get('number'),item=get('item'),date=parseSantanderProtheusBaseDate(get('date')),supplier=get('supplier'),cents=parseSantanderSettlementFieldCents(get('value'));
      if(!Array.from(row.querySelectorAll('td')).some(td=>invoiceOrderCellValue(td)))continue;
      if(!/^\d+$/.test(number)||!/^\d+$/.test(item)||!date||!invoiceRuleSetsMatch(ruleSets,supplier,date)||!Number.isSafeInteger(cents)||cents<0)throw Error('NF: registro da grade incompleto ou divergente; consulta interrompida.');
      rows.push({number,item,date,supplier,cents});
    }
    if(!rows.length)throw Error('NF: grade sem linhas, mas ausência de pedidos não confirmada.');
    if(new Set(rows.map(r=>r.number+'|'+r.item+'|'+r.supplier)).size!==rows.length)throw Error('NF: identidade dos itens ambígua na grade.');
    return {grid:grid.g,rows,empty:false,fingerprint:JSON.stringify(rows)};
  }
  function invoiceOrderNavButton(doc,page,action){
    if(!page.grid)return null;
    const classes={bottom:'vcbottom',top:'vctop',pageDown:'vcpgdown',pageUp:'vcpgup',up:'vcup'};
    const native=[];for(const s of page.grid.shadowRoot.querySelectorAll('wa-scroll')){const n=s.shadowRoot?.querySelector('.'+classes[action]);if(n)native.push(n);}
    if(native.length===1)return native[0];if(native.length>1)return null;
    if(action==='pageUp'||action==='up'){const icon=action==='pageUp'?'fwskin_scroll_pgup.png':'fwskin_scroll_up.png';let scope=page.grid;while(scope&&scope.tagName!=='WA-DIALOG')scope=scope.parentElement||scope.getRootNode()?.host;const candidates=collectRoots(scope||doc).flatMap(r=>Array.from(r.querySelectorAll('wa-button'))).filter(b=>String(b.getAttribute('style')||'').toLowerCase().includes(icon)||String(b.shadowRoot?.innerHTML||'').toLowerCase().includes(icon));return candidates.length===1?candidates[0]:null;}
    return findIssGridNavigationButton(doc,action,()=>page.grid);
  }
  function invoiceOrderExposed(node){
    const n=getNativeActionTarget(node);if(!n||!isElementStateActive(n)||!isIssControlReady(n))return false;
    const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    let hit=n.ownerDocument.elementFromPoint(x,y);
    while(hit?.shadowRoot&&typeof hit.shadowRoot.elementFromPoint==='function'){const child=hit.shadowRoot.elementFromPoint(x,y);if(!child||child===hit)break;hit=child;}
    for(let depth=0;hit&&depth<60;depth++,hit=hit.parentElement||hit.getRootNode()?.host)if(hit===n)return true;
    return false;
  }
  function invoiceOrderGuardedClick(target,validate,opts,double=false){
    throwIfAborted(opts.signal);validate();const doc=target.ownerDocument,n=getNativeActionTarget(target);
    let blocked=false,started=false,guardError=null;
    const guard=e=>{if(!e.composedPath().includes(n)&&!e.composedPath().includes(target))return;
      if(!started&&!blocked){try{validate();throwIfAborted(opts.signal);started=true;}catch(error){blocked=true;guardError=String(error?.message||error);}}
      if(blocked){e.preventDefault();e.stopImmediatePropagation();}
    };
    const events=['pointerdown','mousedown','click','dblclick'];events.forEach(t=>doc.addEventListener(t,guard,true));
    return (async()=>{try{const ok=await (double?opts.onTrustedDoubleClick(target):opts.onTrustedClick(target));emitDiagnostic(opts.onLog,'NF_CLICK_GUARD_RESULT','Resultado da guarda de eventos.',{ok:!!ok,blocked,started,guardError,target:describeActionTarget(target)});if(blocked&&!started){try{opts.onPreDispatchBlocked?.({guardError});}catch(_){}}return !!ok&&!blocked;}finally{events.forEach(t=>doc.removeEventListener(t,guard,true));}})();
  }
  async function invoiceOrderStablePage(doc,fields,opts){
    let previous='',since=0,last=null,error='';
    const ok=await waitForCondition(()=>{try{const p=invoiceOrderBrowsePage(doc,fields);if(p.fingerprint!==previous){previous=p.fingerprint;since=Date.now();}last=p;return Date.now()-since>=Math.max(550,opts.stepDelayMs||200);}catch(e){error=String(e.message||e);previous='';last=null;return false;}},12000,100,opts.signal);
    if(!ok||!last){emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_SCAN_FAILURE','Grade não estabilizou.',{error});throw Error('NF: grade de pedidos não estabilizou. '+error);}return last;
  }
  async function invoiceOrderMove(doc,fields,opts,action,stableBefore=null){
    const before=stableBefore||await invoiceOrderStablePage(doc,fields,opts);if(before.empty)return before;
    const target=invoiceOrderNavButton(doc,before,action);
    if(target&&(isControlLocked(target)||target.getAttribute('aria-disabled')==='true')&&isElementStateActive(target)){emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_BOUNDARY','Controle de navegação desabilitado no limite.',{action});return before;}
    if(!target||!invoiceOrderExposed(target))throw Error('NF: controle '+action+' da grade não encontrado/exposto.');
    const validate=()=>{const p=invoiceOrderBrowsePage(doc,fields);if(p.grid!==before.grid||p.fingerprint!==before.fingerprint||invoiceOrderNavButton(doc,p,action)!==target)throw Error('Grade mudou antes da navegação.');};
    if(!await invoiceOrderGuardedClick(target,validate,opts))throw Error('NF: navegação '+action+' recusada.');
    await abortableSleep(Math.max(950,opts.stepDelayMs||200),opts.signal);
    return invoiceOrderStablePage(doc,fields,opts);
  }
  // A grade pode receber os itens recém-gravados enquanto navegamos entre
  // os extremos. Reiniciar somente a leitura, descartando todos os dados
  // da tentativa anterior. Nunca repetir Salvar nem aceitar página parcial.
  async function scanInvoicePurchaseOrders(doc,fields,opts){
    const transient=new Set(['NF: fim da grade mudou durante a consulta.','NF: fim da grade não confirmado. Inclusão bloqueada.','NF: últimos registros mudaram durante a consulta.','NF: grade esvaziou durante a consulta.','NF: paginação anterior não pôde ser conciliada.']);
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(opts.signal);
      const local=attempt===1?opts:{...opts,stepDelayMs:Math.max(Number(opts.stepDelayMs)||200,1200)};
      try{return await scanInvoicePurchaseOrdersOnce(doc,fields,local);}
      catch(e){
        throwIfAborted(opts.signal);
        if(attempt===3||!transient.has(String(e.message||e)))throw e;
        emitDiagnostic(opts.onLog,'NF_PURCHASE_SCAN_RESTART','Grade mudou; descartando leitura anterior e conferindo novamente, sem gravar.',{attempt,error:String(e.message||e)});
        opts.onStatus?.('NOTA FISCAL — grade atualizada pelo Protheus; reconferindo ('+(attempt+1)+'/3)…');
        await abortableSleep(1200*attempt,opts.signal);
      }
    }
  }
  async function scanInvoicePurchaseOrdersOnce(doc,fields,opts){
    const limit=Number.isInteger(opts.recentLimit)&&opts.recentLimit>=10&&opts.recentLimit<=200?opts.recentLimit:10;
    opts.onStatus?.('NOTA FISCAL — conferindo os últimos '+limit+' registros do fornecedor…');
    let end=await invoiceOrderStablePage(doc,fields,opts),records=end.rows;
    const supplierRows=rows=>rows.filter(r=>r.supplier===fields.supplierCode);
    const sets=invoiceBrowseRuleSets(doc,'purchase',invoiceRecentRules(fields));
    const combined=sets.length>1;
    const suppliers=opts.batchAllSuppliers===true?sets.map(r=>String(r[0].value)):[fields.supplierCode];
    if(!suppliers.length||!suppliers.includes(fields.supplierCode))throw Error('NF: escopo da consulta de pedidos não confirmado.');
    const needsMore=rows=>{const counts=new Map();for(const r of rows)counts.set(r.supplier,(counts.get(r.supplier)||0)+1);return suppliers.some(code=>(counts.get(code)||0)<limit);};
    if(!end.empty){
      const initial=end;
      end=await invoiceOrderMove(doc,fields,opts,'bottom',initial);
      if(end.empty)throw Error('NF: grade esvaziou durante a consulta.');
      let shortConfirmed=false;
      // Para grades curtas, confirme também o início: estar no fim sozinho
      // não prova que não existem linhas acima em uma janela pequena.
      if(needsMore(end.rows)&&end.fingerprint===initial.fingerprint&&invoiceOrderNavButton(doc,end,'top')){
        const top=await invoiceOrderMove(doc,fields,opts,'top',end);
        shortConfirmed=top.fingerprint===end.fingerprint;
        if(!shortConfirmed){const back=await invoiceOrderMove(doc,fields,opts,'bottom',top);if(back.fingerprint!==end.fingerprint)throw Error('NF: fim da grade mudou durante a consulta.');end=back;}
        emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_SHORT_PAGE','Conferência dos extremos da grade curta.',{rows:end.rows.length,confirmed:shortConfirmed});
      }
      if(!shortConfirmed){
        const action=invoiceOrderNavButton(doc,end,'pageDown')?'pageDown':'bottom';
        const probe=await invoiceOrderMove(doc,fields,opts,action,end);
        if(probe.fingerprint!==end.fingerprint||probe.empty)throw Error('NF: fim da grade não confirmado. Inclusão bloqueada.');
        end=probe;
      }
      records=end.rows;
      if(!shortConfirmed&&needsMore(records)){
        let current=end;const identity=r=>r.number+'|'+r.item+'|'+r.supplier;
        // Volte páginas apenas para completar os dez últimos. Exija sobreposição
        // coerente (ou uma página anterior totalmente distinta e ordenada).
        for(let i=0;i<(combined?500:limit)&&needsMore(records);i++){
          const action=invoiceOrderNavButton(doc,current,'pageUp')?'pageUp':invoiceOrderNavButton(doc,current,'up')?'up':null;
          if(!action)break;
          const prior=await invoiceOrderMove(doc,fields,opts,action,current);if(prior.fingerprint===current.fingerprint)break;
          const known=new Set(records.map(identity));let overlap=prior.rows.findIndex(r=>known.has(identity(r)));
          if(overlap<0)overlap=prior.rows.length;
          const prefix=prior.rows.slice(0,overlap),tail=prior.rows.slice(overlap);
          if(!prefix.length||tail.some((r,j)=>JSON.stringify(r)!==JSON.stringify(records[j]))||prefix.some(r=>known.has(identity(r))))throw Error('NF: paginação anterior não pôde ser conciliada.');
          if(!tail.length&&identity(prefix[prefix.length-1])>=identity(records[0]))throw Error('NF: ordem da grade não confirmada.');
          records=[...prefix,...records];current=prior;
        }
        if(needsMore(records)){const top=await invoiceOrderMove(doc,fields,opts,'top',current);if(top.fingerprint!==current.fingerprint)throw Error('NF: histórico anterior não conferido. Não é seguro criar.');current=top;}
        const bottom=await invoiceOrderMove(doc,fields,opts,'bottom',current);if(bottom.fingerprint!==end.fingerprint)throw Error('NF: últimos registros mudaram durante a consulta.');end=bottom;
      }
    }
    const recent=supplierRows(records).slice(-limit);const matches=invoicePurchaseRecentMatches(recent,fields);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_SCAN','Últimos registros conferidos por fornecedor, data e centavos.',{count:recent.length,limit,rows:recent,matchCount:matches.length,empty:end.empty});
    return {recent,matches,fingerprint:end.fingerprint,...(opts.batchAllSuppliers===true?{recentBySupplier:Object.fromEntries(suppliers.map(code=>[code,records.filter(r=>r.supplier===code).slice(-limit)]))}:{})};
  }
  function invoicePurchaseRecentMatches(recent,fields){
    recent=recent.filter(r=>r.supplier===fields.supplierCode);
    const matches=recent.filter(r=>r.date===fields.issueDate&&r.cents===fields.netCents);
    // Um pedido pode ter vários itens. Considere também a soma visível de itens
    // da mesma data/número como candidato, sem afirmar que está apto para entrada.
    const groups=new Map();for(const r of recent.filter(r=>r.date===fields.issueDate)){if(!groups.has(r.number))groups.set(r.number,[]);groups.get(r.number).push(r);}
    const possible=Array.from(groups.values()).filter(rs=>rs.length>1&&rs.reduce((a,r)=>a+r.cents,0)===fields.netCents).map(rs=>({number:rs[0].number,date:rs[0].date,supplier:rs[0].supplier,cents:fields.netCents,item:'soma de '+rs.length+' itens'}));
    return [...matches,...possible];
  }
  const invoiceDraftDefinitions={item:['item'],product:['produto'],qty:['quantidade'],price:['prcunitario','precounitario'],total:['vlrtotal','valortotal'],warehouse:['armazem'],center:['centrocusto','centrodecusto']};
  function invoiceDraftGrid(doc){
    const candidates=listIssActiveNodes(doc,n=>n.tagName==='WA-TGETDADOS'&&n.getAttribute('data-advpl')==='msbrgetdbase'&&n.getAttribute('selection-mode')==='cell');
    const grids=candidates.map(g=>({g,root:g.shadowRoot,cols:g.shadowRoot&&invoiceOrderColumns(g.shadowRoot,invoiceDraftDefinitions)})).filter(g=>g.cols);
    return grids.length===1?grids[0]:null;
  }
  function invoiceDraftScope(grid){let n=grid?.g;for(let i=0;n&&i<60;i++,n=n.parentElement||n.getRootNode()?.host)if(n.tagName==='WA-DIALOG'||n.tagName==='WA-WINDOW')return n;return null;}
  function invoiceDraftField(doc,name,maxlength){const grid=invoiceDraftGrid(doc),scope=invoiceDraftScope(grid)||doc;return chooseIssReadyControl(listIssActiveNodes(scope,n=>n.tagName==='WA-TEXT-INPUT'&&n.getAttribute('data-advpl')==='tget'&&n.getAttribute('name')===name&&n.getAttribute('maxlength')===String(maxlength)&&!!getInnerEditable(n)));}
  function invoiceDraftRows(doc){
    const grid=invoiceDraftGrid(doc);if(!grid)throw Error('NF: grade de inclusão não localizada de forma única.');
    const rows=Array.from(grid.root.querySelectorAll('tbody tr')).filter(r=>Array.from(r.querySelectorAll('td')).some(td=>invoiceOrderCellValue(td)));
    const ids=rows.map(r=>invoiceOrderCellValue(invoiceOrderCell(r,grid.cols.item)));
    if(!rows.length||rows.length>20||ids.some((id,i)=>id!==String(i+1).padStart(4,'0')))throw Error('NF: sequência de itens do pedido não confirmada.');
    return {...grid,rows,ids};
  }
  function invoiceDraftRow(doc,item=null){const grid=invoiceDraftRows(doc);if(item==null&&grid.rows.length!==1)throw Error('NF: inclusão exige uma única linha de item 0001.');const i=grid.ids.indexOf(item||'0001');if(i<0)throw Error('NF: item solicitado não localizado.');return {...grid,row:grid.rows[i]};}
  function invoiceDraftRead(doc,item=null){const d=invoiceDraftRow(doc,item),get=k=>invoiceOrderCellValue(invoiceOrderCell(d.row,d.cols[k]));return {product:get('product'),quantity:parseSantanderSettlementFieldCents(get('qty')),price:parseSantanderSettlementFieldCents(get('price')),total:parseSantanderSettlementFieldCents(get('total')),warehouse:get('warehouse'),center:get('center'),supplier:readIssSettlementFieldValue(invoiceDraftField(doc,'cA120Forn',6)),condition:readIssSettlementFieldValue(invoiceDraftField(doc,'cCondicao',3))};}
  function invoiceDraftButton(doc,label,mode){
    const g=mode==='draft'?invoiceDraftGrid(doc):invoicePurchaseOrderGrid(doc);const scope=mode==='draft'?(invoiceDraftScope(g)||doc):doc;
    return chooseIssReadyControl(listIssActiveNodes(scope,n=>n.tagName==='WA-BUTTON'&&n.getAttribute('data-advpl')==='tbrowsebutton'&&normalizeSantanderBankProtheusCaption(n.getAttribute('caption'))===label&&invoiceOrderExposed(n)));
  }
  function invoiceDraftAssert(doc,item=null){if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso do Protheus aberto; verifique manualmente.');invoiceDraftRow(doc,item);}
  // No pedido, digitar não basta: TAB confirma o campo no servidor e dispara
  // os preenchimentos dependentes. O guard pode bloquear um evento tardio
  // mesmo com o valor correto; nunca repetir texto às cegas nem desligar a guarda.
  async function invoiceDraftFillHeader(doc,name,max,value,opts){
    const resolve=()=>invoiceDraftField(doc,name,max);
    const read=()=>readIssFilterTextControl(resolve());
    const valid=()=>{invoiceDraftAssert(doc);const c=resolve();return !!c&&isIssControlReady(c)&&read()===value;};
    const control=await waitForIssInputReady(resolve(),{...opts,resolveControl:resolve},false);
    if(!control)throw Error('NF: campo '+name+' não encontrado.');
    let written=true;
    if(read()!==value)written=await dispatchIssFilterTextControl(control,value,{...opts,resolveControl:resolve});
    throwIfAborted(opts.signal);invoiceDraftAssert(doc);
    // Aceita somente o valor exato no próprio campo readquirido, não o retorno
    // isolado do CDP. Não envia TAB para outro campo que recebeu foco sozinho.
    if(!await waitForCondition(valid,2500,80,opts.signal))throw Error('NF: campo '+name+' não confirmou a digitação.');
    let current=resolve();const focusBefore=hasIssInputFocus(current);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_HEADER_TEXT','Digitação conferida antes do TAB.',{field:name,expected:value,actual:read(),writeAccepted:written,focused:focusBefore});
    if(!focusBefore){
      const ensure=()=>{throwIfAborted(opts.signal);if(!valid()||resolve()!==current||!invoiceOrderExposed(current))throw Error('NF: campo mudou antes do TAB.');};
      if(!await invoiceOrderGuardedClick(current,ensure,opts))throw Error('NF: não foi possível recuperar o foco de '+name+'.');
      current=await waitForIssInputReady(resolve(),{...opts,resolveControl:resolve},false);
      if(current&&valid()&&resolve()===current&&!hasIssInputFocus(current))focusIssFilterTextControl(current,{selectAll:false});
    }
    if(!current||!valid()||resolve()!==current||!hasIssInputFocus(current))throw Error('NF: foco de '+name+' não confirmado para TAB.');
    throwIfAborted(opts.signal);
    const tabAccepted=await opts.onTrustedKey('Tab',current);
    const settleMs=Math.max(0,Number(opts.stepDelayMs)||0);
    await abortableSleep(settleMs,opts.signal);
    const committed=await waitForStableCondition(()=>valid()&&!hasIssInputFocus(resolve()),9000,150,400,opts.signal);
    invoiceDraftAssert(doc);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_HEADER_COMMIT','Conferência após TAB e espera de processamento.',{field:name,expected:value,actual:read(),tabAccepted,settleMs,committed,focused:hasIssInputFocus(resolve())});
    if(!committed)throw Error('NF: campo '+name+' não confirmou o valor após TAB.');
  }
  // Editor temporário: somente slot da célula, ou campo recém-ativado com nome
  // conhecido/posição sobre a célula. Nunca escrever no input genérico focado.
  function invoiceDraftEditor(doc,key,previous,item=null){
    let d;try{d=invoiceDraftRow(doc,item);}catch(_){return null;}
    const cell=invoiceOrderCell(d.row,d.cols[key]);if(!cell)return null;
    const active=()=>{let a=doc.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;return a;};
    const slot=cell.querySelector('slot[name]');const assigned=slot?.assignedElements({flatten:true})||[];
    const eligible=n=>n?.tagName==='WA-TEXT-INPUT'&&!!getInnerEditable(n)&&isIssControlReady(n)&&isElementStateActive(n)&&getInnerEditable(n)===active()&&invoiceOrderExposed(n);
    const direct=assigned.filter(eligible);if(direct.length===1)return direct[0];if(direct.length>1)return null;
    const names={product:'c7_produto',qty:'c7_quant',price:'c7_preco',center:'c7_cc'};
    const rect=cell.getBoundingClientRect();
    const others=listIssActiveNodes(doc,n=>n.tagName==='WA-TEXT-INPUT'&&getInnerEditable(n)===active()).filter(n=>{
      if(!eligible(n)||n===previous||['cA120Forn','cCondicao'].includes(n.getAttribute('name')))return false;
      if(n.hasAttribute('slot')&&n.getAttribute('slot')!==slot?.name)return false;
      const name=String(n.getAttribute('name')||'').toLowerCase();
      const r=getInnerEditable(n).getBoundingClientRect();const overlap=Math.min(r.right,rect.right)-Math.max(r.left,rect.left)>0&&Math.min(r.bottom,rect.bottom)-Math.max(r.top,rect.top)>0;
      return overlap||!!names[key]&&(name===names[key]||name.endsWith('->'+names[key]));
    });return others.length===1?others[0]:null;
  }
  async function invoiceDraftEditCell(doc,key,value,expected,opts,allowProductReset=false){
    const item=opts.purchaseItem||null;throwIfAborted(opts.signal);invoiceDraftAssert(doc,item);
    // A seleção de uma célula pode recriar a grade e o scrollIntoView pode
    // deslocar a janela inteira. Readquirir pelo cabeçalho e item 0001.
    const previous=Array.from(collectRoots(doc)).flatMap(r=>Array.from(r.querySelectorAll('wa-text-input'))).find(hasIssInputFocus)||null;
    const snapshot=()=>{try{
      const d=invoiceDraftRow(doc,item),col=d.cols[key],cell=col&&invoiceOrderCell(d.row,col),scope=invoiceDraftScope(d);
      if(!cell||!scope)return null;
      const header={supplier:readIssSettlementFieldValue(invoiceDraftField(doc,'cA120Forn',6)),condition:readIssSettlementFieldValue(invoiceDraftField(doc,'cCondicao',3))};
      const identity=JSON.stringify({header,otherRows:d.rows.filter(r=>r!==d.row).map(r=>Object.keys(d.cols).map(k=>invoiceOrderCellValue(invoiceOrderCell(r,d.cols[k])))),column:col.label,others:Object.keys(d.cols).filter(k=>k!==key).map(k=>[k,invoiceOrderCellValue(invoiceOrderCell(d.row,d.cols[k]))])});
      return {d,cell,scope,identity,value:invoiceOrderCellValue(cell)};
    }catch(_){return null;}};
    const initial=snapshot();if(!initial)throw Error('NF: célula '+key+' não encontrada.');
    const matching=()=>{const n=snapshot();return n&&n.scope===initial.scope&&n.identity===initial.identity&&!hasSantanderBankBlockingAlert(doc)?n:null;};
    const getEditor=()=>matching()?invoiceDraftEditor(doc,key,previous,item):null;
    const acquire=()=>{const n=matching();if(!n||n.value!==initial.value)return null;
      const scroll=n.d.root.querySelector('.horizontal-scroll');
      if(scroll){const c=n.cell.getBoundingClientRect(),v=scroll.getBoundingClientRect();if(c.left<v.left)scroll.scrollLeft+=c.left-v.left;else if(c.right>v.right)scroll.scrollLeft+=c.right-v.right;}
      return invoiceOrderExposed(n.cell)?n:null;};
    const local={...opts,onTrustedClick:(n,o)=>opts.onTrustedClick(n,{...o,noScroll:true}),onTrustedDoubleClick:(n,o)=>opts.onTrustedDoubleClick(n,{...o,noScroll:true})};
    for(let attempt=1;attempt<=3&&!getEditor();attempt++){
      throwIfAborted(opts.signal);
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso aberto durante edição do pedido.');
      for(const double of [false,true]){
        if(getEditor())break;
        if(double&&typeof opts.onTrustedDoubleClick!=='function')break;
        let target=null;
        const ready=await waitForCondition(()=>{if(getEditor())return true;target=acquire();return !!target;},3500,100,opts.signal);
        if(getEditor())break;
        if(!ready||!target){emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_CELL_REACQUIRE','Célula ainda não exposta; aguardando grade.',{field:key,attempt,double,sameData:!!matching()});break;}
        const guard=()=>{throwIfAborted(opts.signal);const n=matching();if(!n||n.cell!==target.cell||n.value!==initial.value||!invoiceOrderExposed(target.cell)||getEditor()){const e=Error('Célula mudou antes do clique.');e.code='NF_PURCHASE_CELL_CHANGED';throw e;}};
        let clicked=false;
        try{clicked=await invoiceOrderGuardedClick(target.cell,guard,local,double);}catch(e){if(e.code!=='NF_PURCHASE_CELL_CHANGED')throw e;}
        const opened=await waitForCondition(()=>!!getEditor(),double?3500:1200,100,opts.signal);
        emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_CELL_REACQUIRE','Célula readquirida pelo cabeçalho, sem deslocar o formulário.',{field:key,attempt,double,clicked,opened,redrawn:snapshot()?.cell!==target.cell,sameData:!!matching()});
        if(opened)break;
      }
    }
    const editor=getEditor(),cell=matching()?.cell;
    if(!editor||!cell){emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_EDITOR_MISSING','Editor não confirmado após readquirir a grade.',{field:key,column:initial.d.cols[key],sameData:!!matching(),cell:describeActionTarget(cell),focused:Array.from(collectRoots(doc)).flatMap(r=>Array.from(r.querySelectorAll('wa-text-input'))).filter(hasIssInputFocus).map(describeActionTarget)});throw Error('NF: editor '+key+' não abriu com segurança após 3 tentativas.');}
    const slot=cell.querySelector('slot[name]')?.name||'';const inner=getInnerEditable(editor);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_EDITOR','Editor de item localizado.',{field:key,slot,name:editor.getAttribute('name'),type:editor.getAttribute('type'),picture:editor.getAttribute('picture'),before:readIssFilterTextControl(editor)});
    if(!focusIssFilterTextControl(editor)||invoiceDraftEditor(doc,key,previous,item)!==editor)throw Error('NF: foco de '+key+' não confirmado.');
    const protectedInput=async action=>{let blocked=false;const verify=e=>{if(e.composedPath()[0]!==inner||invoiceDraftEditor(doc,key,previous,item)!==editor||opts.signal?.aborted){blocked=true;e.preventDefault();e.stopImmediatePropagation();}};const events=['keydown','keypress','beforeinput'];events.forEach(t=>doc.addEventListener(t,verify,true));try{return !!await action()&&!blocked;}finally{events.forEach(t=>doc.removeEventListener(t,verify,true));}};
    // CDP pode inserir o texto corretamente e o guard bloquear um evento
    // posterior da máscara. O retorno isolado não comprova nem invalida o valor.
    // Nunca redigitar às cegas; confirme o editor exato e o valor em centavos.
    const numeric=key==='qty'||key==='price';const read=()=>invoiceDraftRead(doc,item);
    const field=key==='qty'?'quantity':key;
    const validValue=v=>numeric?parseSantanderSettlementFieldCents(v)===expected:String(v).trim()===expected;
    const currentEditor=()=>invoiceDraftEditor(doc,key,previous,item);
    const editorMatches=()=>currentEditor()===editor&&getInnerEditable(editor)===inner&&hasIssInputFocus(editor)&&validValue(readIssFilterTextControl(editor));
    const committedValue=()=>{const v=read();return v[field]===expected&&(key!=='price'||v.total===expected);};
    const readState=()=>({editorValue:readIssFilterTextControl(editor),focused:hasIssInputFocus(editor),sameEditor:currentEditor()===editor,actual:read()});
    const writeAccepted=await protectedInput(()=>opts.onTrustedText(String(value),editor));
    throwIfAborted(opts.signal);invoiceDraftAssert(doc,item);
    const typed=await waitForCondition(()=>{invoiceDraftAssert(doc,item);return editorMatches()||(!hasIssInputFocus(editor)&&!currentEditor()&&committedValue());},2500,80,opts.signal);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_CELL_TEXT','Conferência do editor após digitação, antes de Enter.',{field:key,expected,writeAccepted,typed,...readState()});
    if(!typed)throw Error('NF: valor digitado em '+key+' não confirmado.');
    let enterAccepted=null;
    if(editorMatches()){
      // Enter só pode ser enviado para o próprio editor identificado e com
      // o valor correto. A guarda continua ativa também durante a confirmação.
      throwIfAborted(opts.signal);invoiceDraftAssert(doc,item);
      enterAccepted=await protectedInput(()=>opts.onTrustedKey('Enter',editor));
    }else if(hasIssInputFocus(editor)||currentEditor()||!committedValue()){
      throw Error('NF: foco/valor de '+key+' mudou antes do Enter.');
    }
    const settleMs=Math.max(allowProductReset?1000:0,Number(opts.stepDelayMs)||0);
    await abortableSleep(settleMs,opts.signal);
    const committed=await waitForStableCondition(()=>{try{const v=read();return !hasSantanderBankBlockingAlert(doc)&&!hasIssInputFocus(editor)&&!currentEditor()&&(committedValue()||(allowProductReset&&enterAccepted!==null&&!v.product&&v.quantity===0));}catch(_){return false;}},9000,150,400,opts.signal);
    invoiceDraftAssert(doc,item);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_CELL_COMMIT','Conferência após Enter e processamento.',{field:key,expected,writeAccepted,enterAccepted,committed,settleMs,actual:(()=>{try{return read();}catch(_){return null;}})()});
    if(!committed)throw Error('NF: célula '+key+' não confirmou o valor'+(key==='price'?' e total':'')+' após Enter.');
  }

  function invoiceDraftVerify(doc,fields,product,item=null){
    try{invoiceDraftAssert(doc,item);const v=invoiceDraftRead(doc,item),errors=[];
      if(v.supplier!==fields.supplierCode)errors.push('Fornecedor');if(v.condition!=='001')errors.push('Condição');if(v.product!==product)errors.push('Produto');if(v.quantity!==100)errors.push('Quantidade');if(v.price!==fields.netCents)errors.push('Preço unitário');if(v.total!==fields.netCents)errors.push('Valor total');if(!v.center)errors.push('Centro de custo');if(!v.warehouse)errors.push('Armazém');
      if(readSantanderProtheusBaseDate(doc)!==fields.issueDate)errors.push('Data-base');
      if(!invoiceDraftButton(doc,'salvar','draft'))errors.push('Salvar indisponível');
      return {ok:errors.length===0,errors,values:v};
    }catch(e){return {ok:false,errors:[String(e.message||e)],values:null};}
  }
  // Formulário pode desaparecer durante a gravação e voltar com novo número.
  // Não interpretar o browse por trás da janela como fim da inclusão.
  function invoicePurchaseDraftVisible(doc){
    return collectRoots(doc).some(root=>Array.from(root.querySelectorAll('wa-dialog,wa-window')).some(n=>isElementStateActive(n)&&/^pedidos?decompraincluir$/.test(invoiceOrderNorm(n.getAttribute('title')||n.getAttribute('caption')))))||!!invoiceDraftGrid(doc);
  }
  function invoicePurchaseBlankDraft(doc){
    try{
      if(hasSantanderBankBlockingAlert(doc)||!invoicePurchaseDraftVisible(doc))return false;
      const g=invoiceDraftGrid(doc),scope=invoiceDraftScope(g);
      if(!scope||!invoiceDraftField(doc,'cA120Forn',6)||!invoiceDraftField(doc,'cCondicao',3))return false;
      const v=invoiceDraftRead(doc);
      return !v.supplier&&!v.condition&&!v.product&&v.quantity===0&&v.price===0&&v.total===0&&!!invoiceDraftButton(doc,'cancelar','draft');
    }catch(_){return false;}
  }
  function invoicePurchaseBrowseExposed(doc){
    return !invoicePurchaseDraftVisible(doc)&&!hasSantanderBankBlockingAlert(doc)&&invoicePurchaseOrderReady(doc)&&!!invoiceDraftButton(doc,'incluir','browse');
  }
  async function invoicePurchaseClickWithEffect(doc,opts,{label,find,allowed,success,timeout=6000,maxAttempts=3}){
    for(let attempt=1;attempt<=maxAttempts;attempt++){
      throwIfAborted(opts.signal);
      if(success())return true;
      if(hasSantanderBankBlockingAlert(doc)||!allowed()){
        logInvoiceScreenSnapshot(doc,opts,'navigation-precondition-blocked',{label,attempt,allowed:!!allowed(),target:describeActionTarget(find())});
        throw Error('NF: '+label+' bloqueado pelo estado da tela.');
      }
      const target=find();let clicked=false,preDispatchBlocked=false;
      opts.onStatus?.('NOTA FISCAL — '+label+' (tentativa '+attempt+'/'+maxAttempts+')…');
      const attemptStartedAt=Date.now();
      logInvoiceScreenSnapshot(doc,opts,'navigation-before',{label,attempt,target:describeActionTarget(target)});
      if(target){
        const navigationOpts={...opts,onPreDispatchBlocked:()=>{preDispatchBlocked=true;},onTrustedClick:n=>opts.onTrustedClick(n,{noScroll:opts.noScroll===true||invoiceOrderExposed(n),onPreDispatchBlocked:()=>{preDispatchBlocked=true;}})};
        if(!allowed()||find()!==target||hasSantanderBankBlockingAlert(doc)){preDispatchBlocked=true;emitDiagnostic(opts.onLog,'NF_NAV_PRE_DISPATCH_BLOCKED','Estado mudou antes de despachar o clique.',{label,attempt,target:describeActionTarget(target),current:describeActionTarget(find())});}
        else clicked=await invoiceOrderGuardedClick(target,()=>{if(!allowed()||find()!==target||hasSantanderBankBlockingAlert(doc))throw Error('Alvo mudou.');},navigationOpts);
      }
      emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_BUTTON_ATTEMPT','Ação de navegação, com conferência antes de repetir.',{label,attempt,found:!!target,clicked,preDispatchBlocked});
      if(!clicked&&(!target||preDispatchBlocked)){
        if(await waitForStableCondition(success,800,100,300,opts.signal))return true;
        if(!allowed()||hasSantanderBankBlockingAlert(doc))break;
        emitDiagnostic(opts.onLog,'NF_ENTRY_NAV_REACQUIRE','Clique não enviado; readquirindo botão sem esperar o carregamento integral.',{attempt,preDispatchBlocked});
        opts.onStatus?.('NOTA FISCAL — localizando novamente '+label+'…');
        await abortableSleep(2000,opts.signal);continue;
      }
      let nextProgress=Date.now()+3000,checks=0;
      const observed=()=>{checks++;const matched=success();if(Date.now()>=nextProgress){nextProgress=Date.now()+3000;logInvoiceScreenSnapshot(doc,opts,'navigation-progress',{label,attempt,checks,matched,elapsedMs:Date.now()-attemptStartedAt});}return matched;};
      if(await waitForStableCondition(observed,timeout,150,500,opts.signal)){emitDiagnostic(opts.onLog,'NF_NAV_EFFECT_CONFIRMED','Efeito da navegação confirmado.',{label,attempt,checks,elapsedMs:Date.now()-attemptStartedAt});logInvoiceScreenSnapshot(doc,opts,'navigation-confirmed',{label,attempt});return true;}
      logInvoiceScreenSnapshot(doc,opts,'navigation-timeout',{label,attempt,clicked,checks,elapsedMs:Date.now()-attemptStartedAt});
      // Um clique de inclusão entregue pode ter iniciado um formulário ainda não reconhecido.
      // Nunca duplicar esse clique quando o resultado não é conhecido.
      if(/^Incluir\b/i.test(label))break;
      // Clique entregue: não repetir durante uma transição ambígua.
      if(!allowed()||hasSantanderBankBlockingAlert(doc))break;
      await abortableSleep(2000,opts.signal);
    }
    throw Error('NF: '+label+' não confirmado após tentativas. Confira a tela.');
  }
  function invoicePurchaseBrowseCloseButton(doc){
    if(!invoicePurchaseBrowseExposed(doc))return null;
    const markers=listIssActiveNodes(doc,n=>n.tagName==='WA-TEXT-VIEW'&&/^(?:pedidos? de compra)$/.test(normalizeSantanderBankProtheusCaption(n.getAttribute('caption')||n.getAttribute('title')))&&!/^[•·]/.test(String(n.getAttribute('caption')||'').trim()));
    const candidates=new Set();
    for(const marker of markers){
      const parent=getComposedParentForState(marker);if(!parent)continue;
      for(const b of listIssActiveNodes(parent,n=>n.tagName==='WA-BUTTON'&&n.getAttribute('data-advpl')==='tbtnbmp'&&!String(n.getAttribute('caption')||'').trim()&&/fwskin_delete_ico\.png/i.test(n.getAttribute('style')||''))){
        if(getComposedParentForState(b)===parent&&invoiceOrderExposed(b))candidates.add(b);
      }
    }
    return candidates.size===1?[...candidates][0]:null;
  }
  async function closeInvoicePurchaseOrderBrowse(doc,opts){
    opts.onStatus?.('NOTA FISCAL — fechando Pedidos de Compra…');
    const closed=()=>!invoicePurchaseDraftVisible(doc)&&!invoicePurchaseOrderGrid(doc)&&!findInvoicePurchaseOrderMarker(doc)&&!hasSantanderBankBlockingAlert(doc)&&!!findInvoicePurchaseOrderOption(doc)&&invoiceOrderExposed(findInvoicePurchaseOrderOption(doc));
    await invoicePurchaseClickWithEffect(doc,opts,{label:'Fechar Pedidos de Compra',find:()=>invoicePurchaseBrowseCloseButton(doc),allowed:()=>invoicePurchaseBrowseExposed(doc),success:closed,timeout:6000});
    invoiceCombinedFilters.delete(doc);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_BROWSE_CLOSED','Pedidos de Compra encerrado; menu disponível.',{});
  }
  // Documento de Entrada: identidade própria, sem reutilizar a grade de compras.
  const invoiceEntryNames=['Documento Entrada','Documento de Entrada','Documentos de Entrada','Documentos Entrada'];
  const invoiceEntryDefinitions={number:['numero'],series:['serie'],supplier:['fornecedor'],store:['loja'],date:['dtemissao','dataemissao','emissao'],value:['vlrbruto','valorbruto']};
  function findInvoiceEntryOption(doc){return findUniqueIssNavigationByPriority(collectIssNavigationCandidates(doc,'wa-text-view','tsay').filter(n=>/^[•·]/.test(String(n.getAttribute('caption')||'').trim())),['title','caption','text'],invoiceEntryNames,false);}
  function findInvoiceEntryMarker(doc){return findUniqueIssNavigationByPriority(listIssActiveNodes(doc,n=>['WA-TEXT-VIEW','WA-DIALOG','WA-WINDOW'].includes(n.tagName)&&!/^[•·]/.test(String(n.getAttribute('caption')||'').trim())),['caption','title','text'],invoiceEntryNames,false);}
  function invoiceEntryGrid(doc){const found=listIssActiveNodes(doc,n=>n.tagName==='WA-TGRID'&&n.getAttribute('data-advpl')==='tgrid').map(g=>({g,root:g.shadowRoot,cols:g.shadowRoot&&invoiceOrderColumns(g.shadowRoot,invoiceEntryDefinitions)})).filter(x=>x.cols&&isElementStateActive(x.g));return found.length===1?found[0]:null;}
  function invoiceEntryEmpty(doc){if(!findInvoiceEntryMarker(doc)||findIssFilterManagerMarker(doc)||findIssFilterCreateDialog(doc))return false;const marker=findActiveTextMarker(doc,'sem registros para o filtro selecionado',{preferLeaf:true});if(!marker)return false;const g=invoiceEntryGrid(doc);return !g||!Array.from(g.root.querySelectorAll('tbody tr')).some(r=>invoiceOrderCellValue(invoiceOrderCell(r,g.cols.number)));}
  function invoiceEntryReady(doc){return !!findIssCorretoraFilterButton(doc)&&!!(invoiceEntryGrid(doc)||invoiceEntryEmpty(doc))&&!findIssFilterManagerMarker(doc)&&!findIssFilterCreateDialog(doc)&&!hasSantanderBankBlockingAlert(doc);}
  function invoiceEntrySupplierValues(doc){const g=invoiceEntryGrid(doc);return g?Array.from(g.root.querySelectorAll('tbody tr')).filter(r=>Array.from(r.querySelectorAll('td')).some(t=>invoiceOrderCellValue(t))).map(r=>invoiceOrderCellValue(invoiceOrderCell(r,g.cols.supplier))):[];}
  function invoiceEntryFilterApplied(doc,rules){const sets=invoiceBrowseRuleSets(doc,'entry',rules);return sets.length>0&&invoiceEntryReady(doc)&&!!findIssFilterBanner(doc)&&(invoiceEntryEmpty(doc)||invoiceRecentGridMatches(invoiceEntryGrid(doc),rules,sets));}
  function invoiceHomeReady(doc){
    if(hasSantanderBankBlockingAlert(doc)||invoicePurchaseDraftVisible(doc)||findInvoicePurchaseOrderMarker(doc)||findInvoiceEntryMarker(doc)||findIssFilterManagerMarker(doc)||findIssFilterCreateDialog(doc)||findSantanderProtheusBaseDateDialog(doc))return false;
    if(listIssActiveNodes(doc,n=>['WA-TGRID','WA-TGETDADOS'].includes(n.tagName)).some(isElementStateActive))return false;
    const menu=findIssCorretoraUpdatesButton(doc),purchase=findInvoicePurchaseOrderOption(doc),entry=findInvoiceEntryOption(doc);
    // Menu lateral sozinho pode continuar visível por trás de outra rotina.
    const dialog=listIssActiveNodes(doc,n=>n.tagName==='WA-DIALOG'&&n.hasAttribute('opened')&&n.getAttribute('data-advpl')!=='twindow'&&!!String(n.getAttribute('title')||'').trim()).some(isElementStateActive);
    return !dialog&&((!!purchase&&invoiceOrderExposed(purchase)&&!!entry&&invoiceOrderExposed(entry))|| (!!menu&&invoiceOrderExposed(menu)&&!findIssCorretoraFilterButton(doc)));
  }
  async function openInvoiceEntryDocument(doc,opts){
    if(invoiceEntryReady(doc))return;
    invoiceCombinedFilters.delete(doc);
    const home=()=>invoiceHomeReady(doc);
    if(!home())throw Error('NF: volte à tela inicial do Protheus antes de abrir Documento de Entrada.');
    if(!findInvoiceEntryOption(doc)||!invoiceOrderExposed(findInvoiceEntryOption(doc)))await invoicePurchaseClickWithEffect(doc,opts,{label:'Atualizações',find:()=>findIssCorretoraUpdatesButton(doc),allowed:home,success:()=>!!findInvoiceEntryOption(doc)&&invoiceOrderExposed(findInvoiceEntryOption(doc)),timeout:10000});
    await invoicePurchaseClickWithEffect(doc,opts,{label:'Documento de Entrada',find:()=>findInvoiceEntryOption(doc),allowed:()=>home()&&!!findInvoiceEntryOption(doc)&&invoiceOrderExposed(findInvoiceEntryOption(doc)),success:()=>invoiceEntryReady(doc),timeout:35000});
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_OPENED','Documento de Entrada aberto, grade identificada.',{});
  }
  function invoiceEntryNumber(value){const s=String(value||'').trim();return /^\d{1,9}$/.test(s)?s.padStart(9,'0'):null;}
  // Apenas após autorização de duplicidade: remove zeros de preenchimento,
  // reserva o último dígito para 0..9 e compara com todos os números do fornecedor.
  function invoiceDuplicateNumberCandidates(value){
    const original=invoiceEntryNumber(value);if(!original)return [];
    const base=original.replace(/^0+(?=\d)/,'').slice(0,8);
    return Array.from({length:10},(_,i)=>(base+String(i)).padStart(9,'0')).filter(n=>n!==original);
  }
  function resolveInvoiceEntryDuplicate(fields,scan){
    const original=invoiceEntryNumber(fields.number);
    if(!original||!Array.isArray(scan?.occupiedNumbers)||!Array.isArray(scan?.matches)||!scan.matches.length)throw Error('NF: consulta de duplicidade incompleta.');
    const used=new Set(scan.occupiedNumbers);
    if(!used.has(original)||scan.matches.some(r=>r.number!==original))throw Error('NF: número original não confirmado na consulta.');
    const chosen=invoiceDuplicateNumberCandidates(original).find(n=>!used.has(n));
    if(!chosen)throw Error('NF: todos os sufixos de 0 a 9 estão ocupados. Defina outro número manualmente; inclusão bloqueada.');
    return chosen;
  }

  function invoiceEntryPage(doc,fields){
    const rules=invoiceRecentRules(fields),ruleSets=invoiceBrowseRuleSets(doc,'entry',rules);
    if(!ruleSets.length||!invoiceEntryFilterApplied(doc,rules))throw Error('NF: filtro do Documento de Entrada não confirmado.');
    if(invoiceEntryEmpty(doc))return {grid:null,rows:[],empty:true,fingerprint:'EMPTY'};
    const g=invoiceEntryGrid(doc);if(!g)throw Error('NF: grade do Documento de Entrada não encontrada.');
    const rows=[];for(const r of g.root.querySelectorAll('tbody tr')){if(!Array.from(r.querySelectorAll('td')).some(t=>invoiceOrderCellValue(t)))continue;
      const get=k=>invoiceOrderCellValue(invoiceOrderCell(r,g.cols[k]));const raw=get('number'),supplier=get('supplier'),store=get('store'),series=get('series'),date=parseSantanderProtheusBaseDate(get('date')),cents=parseSantanderSettlementFieldCents(get('value'));
      // Números antigos alfanuméricos são registros válidos, mas não equivalem a uma NF numérica.
      if(!raw||!invoiceRuleSetsMatch(ruleSets,supplier,date)||!store)throw Error('NF: registro do Documento de Entrada incompleto ou fornecedor divergente.');
      rows.push({number:invoiceEntryNumber(raw),raw,series,supplier,store,date,cents});
    }
    if(!rows.length)throw Error('NF: grade vazia sem confirmação de ausência de registros.');
    return {grid:g.g,rows,empty:false,fingerprint:JSON.stringify(rows)};
  }
  async function scanInvoiceEntryDocuments(doc,fields,opts){
    const scanStartedAt=Date.now();
    const number=invoiceEntryNumber(fields.number);if(!number)throw Error('NF: número da nota inválido.');
    const read=()=>invoiceEntryPage(doc,fields);const records=new Map();const key=r=>JSON.stringify([r.raw,r.series,r.supplier,r.store]);
    const stable=async()=>{let prior=null,since=0,last=null,error='';const ok=await waitForCondition(()=>{try{const page=read();if(page.fingerprint!==prior){prior=page.fingerprint;since=Date.now();}last=page;return Date.now()-since>=800;}catch(e){prior=null;last=null;error=String(e.message||e);return false;}},15000,150,opts.signal);if(!ok||!last)throw Error('NF: grade de entrada não estabilizou. '+error);return last;};
    const move=async(action,before,probeOnce=false,fastBoundary=false)=>{for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(opts.signal);const current=read();if(current.fingerprint!==before.fingerprint)return stable();
      const target=invoiceOrderNavButton(doc,current,action);if(target&&isElementStateActive(target)&&(isControlLocked(target)||target.getAttribute('aria-disabled')==='true'))return current;
      if(!target||!invoiceOrderExposed(target))throw Error('NF: navegação '+action+' do Documento de Entrada indisponível.');
      const clicked=await invoiceOrderGuardedClick(target,()=>{const p=read();if(p.grid!==current.grid||p.fingerprint!==current.fingerprint||invoiceOrderNavButton(doc,p,action)!==target)throw Error('Grade de entrada mudou.');},opts);
      emitDiagnostic(opts.onLog,'NF_COR_ENTRY_NAV','Navegação da grade de entrada.',{action,attempt,clicked});
      await waitForCondition(()=>{try{return read().fingerprint!==before.fingerprint;}catch(_){return false;}},fastBoundary?Math.max(950,opts.stepDelayMs||200):1200,150,opts.signal);
      const after=await stable();if(after.fingerprint!==before.fingerprint)return after;
      // Mesma estabilização usada na busca de compras, apenas para conferir os dois extremos.
      // Mesmo nos extremos, aguardar atualização tardia antes de concluir que nada mudou.
      // Retente só quando não houve efeito. Nunca avança novamente se a página mudou.
      if(await waitForCondition(()=>{try{return read().fingerprint!==before.fingerprint;}catch(_){return false;}},2000,150,opts.signal))return stable();
      if(clicked&&(action!=='pageDown'||probeOnce))return after;
      if(attempt===3){if(clicked)return after;throw Error('NF: clique de navegação não confirmado.');}
    }};
    const collect=p=>{for(const row of p.rows){const k=key(row),old=records.get(k);if(old&&JSON.stringify(old)!==JSON.stringify(row))throw Error('NF: documento mudou durante a conferência.');records.set(k,row);}};
    let current=await stable();let pages=0;
    opts.onStatus?.('NOTA FISCAL — conferindo documentos do fornecedor…');
    // Confira os extremos independentemente da quantidade de linhas visíveis.
    // Só conclui se TODOS os registros coincidirem nos dois extremos.
    if(!current.empty&&invoiceOrderNavButton(doc,current,'top')&&invoiceOrderNavButton(doc,current,'bottom')){
      const top=await move('top',current,false,true);
      if(!top.empty){
        const bottom=await move('bottom',top,false,true);
        const same=!bottom.empty&&bottom.fingerprint===top.fingerprint;
        emitDiagnostic(opts.onLog,'NF_COR_ENTRY_SHORT_FAST','Conferência dos extremos da grade visível.',{rows:top.rows.length,confirmed:same});
        if(same){collect(bottom);current=bottom;pages=1;
          if(opts.locateEntry&&current.rows.some(r=>JSON.stringify(r)===JSON.stringify(opts.locateEntry))){await selectInvoiceAttachmentRow(doc,fields,opts.locateEntry,opts);return {located:true};}
        }else current=bottom;
      }else current=top;
      if(current.empty)throw Error('NF: grade esvaziou durante a conferência dos extremos.');
    }
    if(!current.empty&&!pages){
      current=await move('top',current);const top=await move('top',current);if(top.fingerprint!==current.fingerprint)throw Error('NF: início da grade de entrada não confirmado.');current=top;
      const visited=new Set();let finished=false,shortPageShortcut=true;
      for(let i=0;i<500;i++){
        throwIfAborted(opts.signal);if(visited.has(current.fingerprint))throw Error('NF: paginação circular na grade de entrada.');visited.add(current.fingerprint);collect(current);pages++;
        if(opts.locateEntry&&current.rows.some(r=>JSON.stringify(r)===JSON.stringify(opts.locateEntry))){await selectInvoiceAttachmentRow(doc,fields,opts.locateEntry,opts);return {located:true};}
        opts.onStatus?.('NOTA FISCAL — conferindo documentos do fornecedor ('+records.size+' registros)…');
        // Uma página com menos de dez registros normalmente já é a última.
        // Confirme pelo botão de fim, sem três tentativas de avançar página.
        // Se a janela estiver pequena ou a paginação for diferente, reinicie
        // a busca normal para não deixar registros intermediários sem análise.
        if(shortPageShortcut&&current.rows.length<10){
          const bottomButton=invoiceOrderNavButton(doc,current,'bottom');
          if(bottomButton){
            const bottom=await move('bottom',current);
            const same=bottom.fingerprint===current.fingerprint;
            emitDiagnostic(opts.onLog,'NF_COR_ENTRY_SHORT_PAGE','Página curta: conferência direta do fim da grade.',{rows:current.rows.length,confirmed:same,pages,count:records.size});
            if(same){collect(bottom);finished=true;break;}
            if(bottom.empty)throw Error('NF: grade esvaziou durante a conferência.');
            shortPageShortcut=false;current=await move('top',bottom);const verified=await move('top',current);
            if(verified.empty||verified.fingerprint!==current.fingerprint)throw Error('NF: início da grade não confirmado após página curta.');
            current=verified;visited.clear();records.clear();pages=0;continue;
          }
        }
        const next=await move('pageDown',current,true);if(next.empty)throw Error('NF: grade esvaziou durante a conferência.');
        if(next.fingerprint===current.fingerprint){const bottom=await move('bottom',current);if(bottom.fingerprint!==current.fingerprint)throw Error('NF: fim da grade divergente; conferência incompleta.');collect(bottom);finished=true;break;}
        current=next;
      }
      if(!finished)throw Error('NF: limite de páginas excedido; não foi possível conferir todos os documentos.');
    }
    const allRecords=[...records.values()],all=allRecords.filter(r=>r.supplier===fields.supplierCode),matches=all.filter(r=>r.number===number),occupiedNumbers=[...new Set(all.map(r=>r.number).filter(Boolean))];emitDiagnostic(opts.onLog,'NF_COR_ENTRY_SCAN','Conferência por número em toda a grade filtrada.',{number,pages,count:all.length,matches,empty:current.empty,occupiedCount:occupiedNumbers.length,elapsedMs:Date.now()-scanStartedAt});return {matches,count:all.length,pages,occupiedNumbers,records:all,allRecords};
  }
  function invoiceEntryIncludeButton(doc){if(!invoiceEntryReady(doc))return null;return chooseIssReadyControl(listIssActiveNodes(doc,n=>n.tagName==='WA-BUTTON'&&n.getAttribute('data-advpl')==='tbrowsebutton'&&normalizeSantanderBankProtheusCaption(n.getAttribute('caption'))==='incluir'&&invoiceOrderExposed(n)));}
  // c103Form (Nao/Sim) identifica a tela, não é o número da nota.
  // dDEmissao é data, não fornecedor. Nunca escrevemos nesses controles como texto de NF.
  function invoiceEntryDraftScope(doc){
    const markers=listIssActiveNodes(doc,n=>n.tagName==='WA-COMBOBOX'&&n.getAttribute('data-advpl')==='tcombobox'&&n.getAttribute('name')==='c103Form'&&!!n.shadowRoot?.querySelector('select'));
    if(markers.length!==1||hasSantanderBankBlockingAlert(doc))return null;
    const marker=markers[0],options=[...marker.shadowRoot.querySelector('select').options].map(o=>invoiceOrderNorm(o.textContent));
    if(!options.includes('nao')||!options.includes('sim'))return null;
    for(let n=marker;n;n=n.parentElement||n.getRootNode()?.host){if(n.tagName==='WA-DIALOG'||n.tagName==='WA-WINDOW')return isElementStateActive(n)?n:null;}
    return null;
  }
  function invoiceEntryHeaderField(doc,key){
    const scope=invoiceEntryDraftScope(doc);if(!scope)return null;
    const def={number:{max:'9',names:['cdoc','cdocumento','cnumdoc','cnumero','cnotafiscal','cnumnota','cnumnf','cnf','cnota','cddoc','f1doc'],labels:['numero','numerodanota','numerodocumento','numdoc','nrodoc','documento','nf','notafiscal','numeronf','numeronota','numerodoc','numnota']},supplier:{max:'6',names:['cfornecedor','cfornece','cforn','ccodfor','ccodforn','ccodfornecedor','cdfornece','cdfornecedor','cdforn','f1fornece'],labels:['fornecedor','codfornecedor','codigofornecedor','codforn','fornec','forn']},species:{max:'5',names:['cespecie'],labels:['especdoc','especiedoc','especiedocumento']},series:{max:['1','2','3'],names:['cserie','cserienf','cseriedoc','cseriedocumento','cnfserie','f1serie','cserieNota'.toLowerCase()],labels:['serie','seriedanota','seriedocumento','seriedoc']}}[key];
    if(!def)return null;
    const controls=listIssActiveNodes(scope,n=>n.tagName==='WA-TEXT-INPUT'&&n.getAttribute('data-advpl')==='tget'&&n.getAttribute('type')==='string'&&(Array.isArray(def.max)?def.max.includes(n.getAttribute('maxlength')):n.getAttribute('maxlength')===def.max)&&!!getInnerEditable(n));
    const named=controls.filter(n=>def.names.includes(invoiceOrderNorm(n.getAttribute('name'))));
    if(named.length===1)return named[0];if(named.length>1||key==='species')return null;
    // Alternativa sem nome conhecido: rótulo exato, próximo, à esquerda/acima do campo.
    // Não escolhe pelo tamanho sozinho e rejeita ambiguidades.
    const labels=listIssActiveNodes(scope,n=>n.tagName==='WA-TEXT-VIEW'&&def.labels.includes(invoiceOrderNorm(n.getAttribute('caption')||n.getAttribute('title')||n.shadowRoot?.querySelector('label')?.textContent)));
    const found=new Set();
    for(const label of labels){const l=label.getBoundingClientRect();const near=controls.map(n=>{const r=n.getBoundingClientRect(),gap=r.left-l.right,dy=Math.abs((r.top+r.bottom-l.top-l.bottom)/2),above=r.top-l.bottom;const dx=Math.abs(r.left-l.left);return {n,score:gap>=-5&&gap<=180&&dy<=15?gap+dy*5:above>=-3&&above<=30&&dx<=25?100+above+dx*3:Infinity};}).filter(x=>Number.isFinite(x.score)).sort((a,b)=>a.score-b.score);
      if(near.length&&(near.length===1||near[1].score-near[0].score>=20))found.add(near[0].n);
    }
    return found.size===1?[...found][0]:null;
  }
  function invoiceEntryHistoricalNumber(fields){
    const original=String(fields.number||'');
    return fields.species==='NFS'&&fields.duplicateOriginalNumber==null&&fields.historicalOriginalNumber==null&&/^0[0-9]{8}$/.test(original)?'1'+original.slice(1):null;
  }
  function invoiceEntryExistNFDialog(doc){
    if(!invoiceEntryDraftVisible(doc))return null;
    const dialogs=listIssActiveNodes(doc,n=>n.tagName==='WA-DIALOG'&&n.hasAttribute('opened')&&n.hasAttribute('frameless'));
    const matched=dialogs.filter(d=>listIssActiveNodes(d,n=>n.tagName==='WA-TEXT-VIEW'&&/helpexistnfproblemanumerodenotafiscaljacadastrado/.test(invoiceOrderNorm(n.getAttribute('caption')||n.shadowRoot?.querySelector('label')?.textContent))).length===1);
    return matched.length===1?matched[0]:null;
  }
  async function recoverInvoiceEntryHistoricalNumber(doc,previous,fields,opts){
    throwIfAborted(opts.signal);
    if(invoiceEntryHistoricalNumber(previous)!==fields.number||fields.historicalOriginalNumber!==previous.number)throw Error('NF: substituição histórica inválida.');
    const dialog=invoiceEntryExistNFDialog(doc);
    if(!dialog)throw Error('NF: aviso EXISTNF não está mais disponível. Confira manualmente.');
    const close=()=>listIssActiveNodes(dialog,n=>n.tagName==='WA-BUTTON'&&invoiceOrderNorm(n.getAttribute('caption'))==='fechar'&&invoiceOrderExposed(n));
    const buttons=close();if(buttons.length!==1)throw Error('NF: botão Fechar do EXISTNF não identificado.');
    const target=buttons[0];
    if(!await invoiceOrderGuardedClick(target,()=>{if(invoiceEntryExistNFDialog(doc)!==dialog||close().length!==1||close()[0]!==target)throw Error('NF: aviso EXISTNF mudou.');},{...opts,onTrustedClick:t=>opts.onTrustedClick(t,{noScroll:true})}))throw Error('NF: não foi possível fechar EXISTNF.');
    if(!await waitForStableCondition(()=>!hasSantanderBankBlockingAlert(doc)&&!!invoiceEntryDraftScope(doc),5000,100,400,opts.signal))throw Error('NF: EXISTNF permanece aberto. Confira manualmente.');
    const read=k=>readIssFilterTextControl(invoiceEntryHeaderField(doc,k));
    const item=invoiceEntryReadItems(doc);
    if(read('number')!==previous.number||read('supplier')!==previous.supplierCode||read('series')!==previous.series||(read('species')&&read('species')!==previous.species)||!item||item.item!=='0001'||item.product||item.order||item.quantity!==0||item.total!==0)throw Error('NF: formulário mudou ou possui itens; não é seguro alterar o número.');
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_EXISTNF_RENUMBER','Número histórico autorizado; alterando somente no rascunho não salvo.',{originalNumber:previous.number,newNumber:fields.number});
    return fillInvoiceEntryHeader(doc,fields,opts);
  }
  function invoiceEntryExpectedNumber(fields){
    if(fields.historicalOriginalNumber!=null){
      const original={...fields,number:fields.historicalOriginalNumber,historicalOriginalNumber:null};
      return invoiceEntryHistoricalNumber(original)===fields.number?fields.number:null;
    }
    const original=fields.duplicateOriginalNumber??fields.number;
    if(fields.species==='REC'){
      const date=parseSantanderProtheusBaseDate(fields.originalIssueDate||fields.issueDate),expected=date?date.slice(6)+date.slice(3,5)+date.slice(0,2):'';
      if(!expected||original!==expected)return null;
    }else if(!/^\d{9}$/.test(String(original||'')))return null;
    if(fields.duplicateOriginalNumber!=null)return invoiceDuplicateNumberCandidates(original).includes(fields.number)?fields.number:null;
    return fields.number;
  }
  function invoiceEntryNumberMatches(actual,fields){const expected=invoiceEntryExpectedNumber(fields);return !!expected&&(actual===expected||fields.species==='REC'&&expected.length===8&&actual==='0'+expected);}
  async function fillInvoiceEntryHeader(doc,fields,opts){
    const expected={number:invoiceEntryExpectedNumber(fields),series:String(fields.series||''),supplier:String(fields.supplierCode||''),species:String(fields.species||'')};
    if(!expected.number||!/^[A-Z0-9]{1,3}$/.test(expected.series)||!/^[A-Z0-9]{1,6}$/.test(expected.supplier)||!['REC','NFS'].includes(expected.species))throw Error('NF: número, fornecedor ou espécie inválido.');
    const inspect=()=>{const scope=invoiceEntryDraftScope(doc);return scope?listIssActiveNodes(scope,n=>n.tagName==='WA-TEXT-INPUT').map(n=>({name:n.getAttribute('name'),type:n.getAttribute('type'),maxlength:n.getAttribute('maxlength'),caption:n.getAttribute('caption'),title:n.getAttribute('title')})).slice(0,80):[];};
    const available=()=>Object.keys(expected).every(k=>!!invoiceEntryHeaderField(doc,k));
    if(!await waitForStableCondition(available,12000,150,500,opts.signal)){emitDiagnostic(opts.onLog,'NF_COR_ENTRY_HEADER_UNRESOLVED','Campos de cabeçalho não identificados com segurança.',{found:Object.fromEntries(Object.keys(expected).map(k=>[k,!!invoiceEntryHeaderField(doc,k)])),controls:inspect()});throw Error('NF: campos de número/série/fornecedor/espécie não identificados; confira o HTML dos campos. Nenhum documento salvo.');}
    for(const [key,value] of Object.entries(expected)){
      const resolve=()=>invoiceEntryHeaderField(doc,key);
      if(key==='series'&&value.length>Number(resolve()?.getAttribute('maxlength')||0))throw Error('NF: série excede o tamanho do campo no Protheus.');
      const read=()=>readIssFilterTextControl(resolve());
      const valid=()=>!!resolve()&&isIssControlReady(resolve())&&(key==='number'?invoiceEntryNumberMatches(read(),fields):read()===value)&&!hasSantanderBankBlockingAlert(doc);
      let done=false;
      for(let attempt=1;attempt<=3&&!done;attempt++){
        throwIfAborted(opts.signal);let control=await waitForIssInputReady(resolve(),{...opts,resolveControl:resolve},false);
        if(!control||!invoiceEntryDraftScope(doc)||!invoiceOrderExposed(control))throw Error('NF: campo de entrada '+key+' indisponível.');
        const clicked=async n=>invoiceOrderGuardedClick(n,()=>{if(resolve()!==n||!invoiceEntryDraftScope(doc)||!invoiceOrderExposed(n))throw Error('Campo mudou.');},opts);
        const written=valid()||await dispatchIssFilterTextControl(control,value,{...opts,onTrustedClick:clicked,resolveControl:resolve});
        const typed=await waitForCondition(valid,2500,100,opts.signal);
        emitDiagnostic(opts.onLog,'NF_COR_ENTRY_HEADER_TEXT','Conferência da digitação no cabeçalho de entrada.',{key,attempt,expected:value,actual:read(),written,typed,target:describeActionTarget(resolve())});
        if(!typed){if(hasSantanderBankBlockingAlert(doc))break;await abortableSleep(1000,opts.signal);continue;}
        control=resolve();if(!hasIssInputFocus(control)){if(!await clicked(control))continue;control=resolve();if(control&&!hasIssInputFocus(control))focusIssFilterTextControl(control,{selectAll:false});}
        if(!control||!valid()||resolve()!==control||!hasIssInputFocus(control))throw Error('NF: foco não confirmado antes do TAB em '+key+'.');
        const tab=await opts.onTrustedKey('Tab',control);await abortableSleep(Math.max(0,Number(opts.stepDelayMs)||0),opts.signal);
        done=await waitForStableCondition(()=>hasSantanderBankBlockingAlert(doc)||valid()&&!hasIssInputFocus(resolve()),9000,150,400,opts.signal);
        if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso do Protheus durante o cabeçalho de entrada.');
        emitDiagnostic(opts.onLog,'NF_COR_ENTRY_HEADER_COMMIT','Conferência após TAB no cabeçalho de entrada.',{key,attempt,tab,done,actual:read()});
        if(!done&&(!valid()||hasSantanderBankBlockingAlert(doc)))break;
      }
      if(!done)throw Error('NF: preenchimento de '+key+' não confirmado. Nenhum documento salvo.');
    }
    const actual=Object.fromEntries(Object.keys(expected).map(k=>[k,readIssFilterTextControl(invoiceEntryHeaderField(doc,k))]));
    if(Object.keys(expected).some(k=>k==='number'?!invoiceEntryNumberMatches(actual[k],fields):actual[k]!==expected[k]))throw Error('NF: cabeçalho mudou durante o preenchimento.');
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_HEADER_READY','Cabeçalho preenchido; documento não salvo.',{actual});return {ok:true,actual};
  }
  function invoiceEntryIncludeGate(doc,fields,opts,rules){
    const observedDate=readSantanderProtheusBaseDate(doc),expectedDate=fields.issueDate;
    const alert=hasSantanderBankBlockingAlert(doc),ready=invoiceEntryBrowseReady(doc),button=invoiceEntryIncludeButton(doc);
    const prechecked=opts.batchPrechecked===true,filterOk=prechecked?null:invoiceEntryFilterApplied(doc,rules);
    const reasons=[];
    if(!observedDate)reasons.push('data-base não identificada');else if(observedDate!==expectedDate)reasons.push('data-base divergente: '+observedDate+' / '+expectedDate);
    if(alert)reasons.push('aviso do ERP ativo');
    if(!ready)reasons.push('grade de entrada ainda não disponível ou janela sobreposta');
    if(!button)reasons.push('botão Incluir não localizado, desabilitado, ambíguo ou encoberto');
    if(!prechecked&&!filterOk)reasons.push('filtro de fornecedor/data não confirmado');
    return {ok:reasons.length===0,reasons,observedDate,expectedDate,alert,ready,prechecked,filterOk,button:describeActionTarget(button)};
  }
  async function waitInvoiceEntryIncludeGate(doc,fields,opts,rules){
    let state,last='',next=0;const startedAt=Date.now();
    const inspect=()=>{state=invoiceEntryIncludeGate(doc,fields,opts,rules);const key=JSON.stringify([state.reasons,state.observedDate,state.button?.id]);
      if(key!==last||Date.now()>=next){last=key;next=Date.now()+3000;emitDiagnostic(opts.onLog,'NF_ENTRY_INCLUDE_GATE','Condições para inclusão de Documento de Entrada.',{...state,elapsedMs:Date.now()-startedAt});}
      return state.ok;
    };
    logInvoiceScreenSnapshot(doc,opts,'entry-include-wait-start',{expectedDate:fields.issueDate,prechecked:opts.batchPrechecked===true});
    const ok=await waitForStableCondition(inspect,15000,200,500,opts.signal);
    if(!ok){state=invoiceEntryIncludeGate(doc,fields,opts,rules);logInvoiceScreenSnapshot(doc,opts,'entry-include-wait-timeout',{gate:state});throw Error('NF: Incluir Documento de Entrada indisponível: '+(state.reasons.join('; ')||'estado não estabilizou')+'.');}
    logInvoiceScreenSnapshot(doc,opts,'entry-include-wait-ready',{gate:state});
  }
  async function beginInvoiceEntryDocument(doc,fields,opts){
    const rules=invoiceRecentRules(fields);
    const draft=()=>!!invoiceEntryDraftScope(doc);
    if(opts.reuseBlank===true){if(!invoiceEntryBlankDraft(doc)||readSantanderProtheusBaseDate(doc)!==fields.issueDate)throw Error('NF: formulário vazio ou data-base não confirmada para a próxima nota.');}
    else {
      if(invoiceEntryDraftVisible(doc))throw Error('NF: formulário de entrada já aberto antes da inclusão; não será reutilizado sem autorização.');
      await waitInvoiceEntryIncludeGate(doc,fields,opts,rules);
      await invoicePurchaseClickWithEffect(doc,opts,{label:'Incluir Documento de Entrada',find:()=>invoiceEntryIncludeButton(doc),allowed:()=>{
        // Guarda rápida: repetir a leitura real antes de cada despacho, sem confiar no snapshot.
        return !hasSantanderBankBlockingAlert(doc)&&readSantanderProtheusBaseDate(doc)===fields.issueDate&&invoiceEntryBrowseExposed(doc)&&(opts.batchPrechecked===true||invoiceEntryFilterApplied(doc,rules));
      },success:draft,timeout:20000});
    }
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_DRAFT','Inclusão aberta; nenhum documento preenchido ou salvo.',{number:fields.number});return {ok:true};
  }
  // Documento de Entrada: o pedido é vinculado via F6, não por digitação do número na grade.
  const invoiceEntryItemDefs={item:['itemnf'],product:['produto'],qty:['quantidade'],price:['vlrunitario','prcunitario'],total:['vlrtotal'],tes:['tipoentrada'],order:['nodopedido','numerodopedido'],orderItem:['itemdoped']};
  const invoiceEntryDueDefs={parcel:['parcela'],due:['vencimento','vencto','dtvencimento','datavencimento','venctoreal','vencimentoreal'],amount:['valor','vlrparcela','valorparcela','vlrduplicata','valorduplicata','vlrdup','vlr','vlrtitulo']};
  function invoiceEntryGridByHeaders(doc,defs,scope){
    const grids=listIssActiveNodes(scope||doc,n=>n.tagName==='WA-TGETDADOS'&&n.getAttribute('data-advpl')==='msbrgetdbase'&&n.getAttribute('selection-mode')==='cell').map(g=>({g,root:g.shadowRoot,cols:g.shadowRoot&&invoiceOrderColumns(g.shadowRoot,defs)})).filter(x=>x.cols);
    return grids.length===1?grids[0]:null;
  }
  function invoiceEntryItems(doc){const scope=invoiceEntryDraftScope(doc);return scope?invoiceEntryGridByHeaders(doc,invoiceEntryItemDefs,scope):null;}
  function invoiceEntryDueGrid(doc){const scope=invoiceEntryDraftScope(doc);if(!scope)return null;const tab=invoiceEntryDuplicatesTab(doc);if(!tab||!tab.hasAttribute('active'))return null;const page=tab.id?.startsWith('BUTTON-')?listIssActiveNodes(scope,n=>n.tagName==='WA-TAB-PAGE'&&n.id===tab.id.slice(7)):[];return invoiceEntryGridByHeaders(doc,{parcel:invoiceEntryDueDefs.parcel,due:invoiceEntryDueDefs.due},page.length===1?page[0]:scope);}
  function invoiceEntryDuplicatesTab(doc){const scope=invoiceEntryDraftScope(doc);if(!scope)return null;const nodes=listIssActiveNodes(scope,n=>n.tagName==='WA-TAB-BUTTON'&&invoiceOrderNorm(n.textContent)==='duplicatas');return nodes.length===1?nodes[0]:null;}
  function invoiceEntrySingleRow(grid){if(!grid)return null;const rows=[...grid.root.querySelectorAll('tbody tr')].filter(r=>[...r.querySelectorAll('td')].some(td=>invoiceOrderCellValue(td)));return rows.length===1?rows[0]:null;}
  function invoiceEntryReadItems(doc){const g=invoiceEntryItems(doc),row=invoiceEntrySingleRow(g);if(!row)return null;const get=k=>invoiceOrderCellValue(invoiceOrderCell(row,g.cols[k]));return {item:get('item'),product:get('product'),quantity:parseSantanderSettlementFieldCents(get('qty')),price:parseSantanderSettlementFieldCents(get('price')),total:parseSantanderSettlementFieldCents(get('total')),tes:get('tes'),order:get('order'),orderItem:get('orderItem')};}
  function invoiceEntryPicker(doc){
    const labels=listIssActiveNodes(doc,n=>n.tagName==='WA-TEXT-VIEW'&&invoiceOrderNorm(n.getAttribute('caption')||n.textContent)==='selecioneopedidodecompra');if(labels.length!==1)return null;
    let scope=labels[0];while(scope&&!['WA-DIALOG','WA-WINDOW'].includes(scope.tagName))scope=scope.parentElement||scope.getRootNode()?.host;if(!scope)return null;
    const defs={number:['numeropc','numeropedido','numerodopedido'],item:['item'],product:['produto'],qty:['quantidade'],price:['prcunitario','precounitario','vlrunitario']};
    // O seletor real do F6 usa wa-tcbrowse (tcbrowse), com as células no Shadow DOM.
    // Manter suporte às variantes anteriores, sempre limitado ao diálogo do seletor.
    const grids=listIssActiveNodes(scope,n=>['WA-TBROWSE','WA-TGRID'].includes(n.tagName)||n.tagName==='WA-TCBROWSE'&&n.getAttribute('data-advpl')==='tcbrowse').map(g=>({g,root:g.shadowRoot,cols:g.shadowRoot&&invoiceOrderColumns(g.shadowRoot,defs)})).filter(x=>x.cols);if(grids.length!==1)return null;
    return {...grids[0],scope};
  }
  function invoiceEntryPickerRows(doc){const p=invoiceEntryPicker(doc);if(!p)return null;const rows=[];
    for(const row of p.root.querySelectorAll('tbody tr')){const get=k=>invoiceOrderCellValue(invoiceOrderCell(row,p.cols[k]));if(!get('number')&&!get('product'))continue;
      const check=row.querySelector('td[id="0"] .image-cell')||row.cells[0]?.querySelector('.image-cell');const icon=String(check?.getAttribute('style')||'').toLowerCase();const checked=/\blbok_mdi\.png\b/.test(icon)?true:/\blbno_mdi\.png\b/.test(icon)?false:null;
      const data={number:get('number'),item:get('item'),product:get('product'),quantity:parseSantanderSettlementFieldCents(get('qty')),price:parseSantanderSettlementFieldCents(get('price'))};if(!/^\d+$/.test(data.number)||!/^\d+$/.test(data.item)||!data.product||!Number.isSafeInteger(data.quantity)||!Number.isSafeInteger(data.price)||checked===null)return null;
      rows.push({...data,checked,check,row});}
    if(new Set(rows.map(r=>r.number+'|'+r.item)).size!==rows.length)return null;return {...p,rows};
  }
  const invoiceEntryOrderIdentity=r=>r.number+'|'+r.item;
  function invoiceEntryOrderCandidates(rows,known,fields){const numbers=new Set(known.map(r=>r.number));return rows.filter(r=>r.quantity===100&&r.price===fields.netCents&&(!numbers.size||numbers.has(r.number))&&(!numbers.size||known.some(k=>k.number===r.number&&(k.item===r.item||String(k.item).startsWith('soma de ')))));}
  function invoiceEntryPickerSave(doc){const p=invoiceEntryPicker(doc);if(!p)return null;const found=listIssActiveNodes(p.scope,n=>n.tagName==='WA-BUTTON'&&n.getAttribute('data-advpl')==='tbrowsebutton'&&invoiceOrderNorm(n.getAttribute('caption'))==='salvar'&&invoiceOrderExposed(n));return found.length===1?found[0]:null;}
  // F6 aceita o foco real do componente ou o foco lógico do WebApp quando
  // o navegador mantém foco neutro. Não envia F6 para outro campo de edição.
  function invoiceEntryF6State(scroll,purchaseItem=null) {
    const fail=reason=>({ok:false,reason});
    const root=scroll?.getRootNode(),host=root?.host,doc=scroll?.ownerDocument;
    if(!scroll?.isConnected||host?.tagName!=='WA-TGETDADOS'||host.getAttribute('data-advpl')!=='msbrgetdbase'||!scroll.matches('.horizontal-scroll[tabindex]'))return fail('grid-changed');
    const parent=n=>n?.parentElement||n?.getRootNode?.()?.host||null;
    const within=(n,ancestor)=>{for(let i=0;n&&i<60;i++,n=parent(n))if(n===ancestor)return true;return false;};
    const header=[...root.querySelectorAll('thead th')].filter(h=>h.textContent.trim()===(purchaseItem?'Item':'Item NF'));
    if(header.length!==1)return fail('item-header-changed');
    const col=header[0].id, itemCells=[...root.querySelectorAll('tbody tr td')].filter(t=>t.id===col),cells=itemCells.filter(t=>(t.querySelector('label')?.textContent||t.textContent).trim()===(purchaseItem||'0001'));
    if(purchaseItem&&(!/^\d{4}$/.test(purchaseItem)||itemCells[itemCells.length-1]!==cells[0]))return fail('not-last-purchase-item');
    if(cells.length!==1)return fail('item-0001-missing');
    const cell=cells[0];let scope=host;while(scope&&!['WA-DIALOG','WA-WINDOW'].includes(scope.tagName))scope=parent(scope);
    if(!scope||!(purchaseItem?/pedido\s+de\s+compra\s*-\s*incluir/i:/documento\s+de\s+entrada\s*-\s*incluir/i).test(scope.getAttribute('title')||''))return fail('dialog-changed');
    // Hit-test na célula, e não no centro de uma grade de milhares de pixels.
    const r=cell.getBoundingClientRect();if(r.width<=0||r.height<=0)return fail('item-hidden');
    let hit=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    while(hit?.shadowRoot&&typeof hit.shadowRoot.elementFromPoint==='function'){const next=hit.shadowRoot.elementFromPoint(r.left+r.width/2,r.top+r.height/2);if(!next||next===hit)break;hit=next;}
    if(!within(hit,cell))return fail('item-occluded');
    let active=doc.activeElement;while(active?.shadowRoot?.activeElement)active=active.shadowRoot.activeElement;
    if(!active)return fail('no-active-element');
    if(active.matches?.('input,textarea,select,button,[contenteditable]:not([contenteditable="false"])')||active.isContentEditable)return fail('other-editor-focused');
    const real=within(active,host);
    const neutral=active===doc.body||active===doc.documentElement||active===scope||within(active,scope)&&within(host,active);
    if(!real&&!(neutral&&host.classList.contains('focus')))return fail('grid-focus-not-observed');
    return {ok:true,active,cell,scope,mode:real?'native-grid':'logical-grid'};
  }
  function invoiceEntryPickerOpening(doc){
    return listIssActiveNodes(doc,n=>n.tagName==='WA-TEXT-VIEW'&&invoiceOrderNorm(n.getAttribute('caption')||n.textContent)==='selecioneopedidodecompra'||['WA-DIALOG','WA-WINDOW'].includes(n.tagName)&&/selecionarpedidodecompra/.test(invoiceOrderNorm(n.getAttribute('title')))).length>0;
  }
  async function openInvoiceEntryPickerF6(doc,opts){
    const ready=()=>!!invoiceEntryPicker(doc);
    const opening=()=>ready()||invoiceEntryPickerOpening(doc);
    const waitOpened=async()=>{
      const ok=await waitForStableCondition(ready,12000,150,400,opts.signal);
      const picker=invoiceEntryPicker(doc);
      if(ok&&picker){
        emitDiagnostic(opts.onLog,'NF_COR_ENTRY_F6_GRID','Grade do seletor F6 identificada.',{tag:picker.g.tagName,advpl:picker.g.getAttribute('data-advpl'),columns:picker.cols,rows:picker.root.querySelectorAll('tbody tr').length});
      }else{
        const dialogs=listIssActiveNodes(doc,n=>['WA-DIALOG','WA-WINDOW'].includes(n.tagName)&&/selecionarpedidodecompra/.test(invoiceOrderNorm(n.getAttribute('title'))));
        const grids=dialogs.flatMap(d=>collectRoots(d).flatMap(r=>[...r.querySelectorAll('wa-tcbrowse,wa-tbrowse,wa-tgrid,wa-tgetdados')])).map(g=>({tag:g.tagName,advpl:g.getAttribute('data-advpl'),active:isElementActive(g),shadow:!!g.shadowRoot,headers:[...g.shadowRoot?.querySelectorAll('thead th')||[]].map(h=>h.textContent.trim()),rows:g.shadowRoot?.querySelectorAll('tbody tr').length||0}));
        emitDiagnostic(opts.onLog,'NF_COR_ENTRY_F6_GRID_FAILURE','Seletor F6 aberto, mas estrutura da grade não reconhecida.',{dialogs:dialogs.map(d=>d.getAttribute('title')),grids});
      }
      return ok;
    };
    for(let attempt=1;attempt<=4;attempt++){
      throwIfAborted(opts.signal);
      if(opening()){if(await waitOpened())return;throw Error('NF: seletor F6 abriu, mas a estrutura da grade não foi reconhecida.');}
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso aberto antes do F6.');
      let g=invoiceEntryItems(doc),row=invoiceEntrySingleRow(g),cell=row&&invoiceOrderCell(row,g.cols.item),scroll=g?.root.querySelector('.horizontal-scroll[tabindex]');
      if(!cell||!scroll)throw Error('NF: grade de itens não localizada.');
      let state=invoiceEntryF6State(scroll),clicked=null;
      // Primeira tentativa seleciona a grade; última sempre seleciona 0001 novamente.
      // Nas intermediárias preserva a seleção já reconhecida, evitando trocar de editor.
      if(attempt===1||attempt===4||!state.ok){
        cell.scrollIntoView({block:'nearest',inline:'nearest'});
        if(invoiceOrderExposed(cell))clicked=await invoiceOrderGuardedClick(cell,()=>{if(opening()||invoiceEntryItems(doc)?.g!==g.g||invoiceEntrySingleRow(invoiceEntryItems(doc))!==row||!invoiceOrderExposed(cell))throw Error('Grade mudou.');},opts);
        await abortableSleep(Math.max(1000,Number(opts.stepDelayMs)||0),opts.signal);
      }
      if(opening()){if(await waitOpened())return;throw Error('NF: seletor F6 abriu, mas a estrutura da grade não foi reconhecida.');}
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso aberto antes do F6.');
      g=invoiceEntryItems(doc);scroll=g?.root.querySelector('.horizontal-scroll[tabindex]');
      if(!scroll)throw Error('NF: grade de itens não localizada após seleção.');
      state=invoiceEntryF6State(scroll);row=invoiceEntrySingleRow(g);cell=row&&invoiceOrderCell(row,g.cols.item);
      if(!state.ok&&['grid-focus-not-observed','other-editor-focused','no-active-element'].includes(state.reason)&&clicked===true&&cell&&invoiceOrderExposed(cell)){
        scroll.focus({preventScroll:true});await abortableSleep(300,opts.signal);state=invoiceEntryF6State(scroll);
      }
      const active=state.active||doc.activeElement;
      emitDiagnostic(opts.onLog,'NF_COR_ENTRY_F6_FOCUS','Conferência de foco físico/lógico antes do F6.',{attempt,clicked,focusOk:state.ok,mode:state.mode,reason:state.reason,gridClass:g.g.className,active:describeActionTarget(active),lastReselect:attempt===4});
      if(opening()){if(await waitOpened())return;throw Error('NF: seletor F6 abriu, mas a estrutura da grade não foi reconhecida.');}
      let sent=false;
      if(state.ok)sent=await opts.onTrustedKey('F6',scroll,{invoiceEntryF6:true});
      emitDiagnostic(opts.onLog,'NF_COR_ENTRY_F6','Tentativa de abrir seletor de pedido; verifica antes de repetir.',{attempt,sent,focusOk:state.ok,mode:state.mode,reason:state.reason});
      // Mesmo que o CDP retorne falha, aguarda o efeito para não enviar F6 duas vezes.
      if(await waitForCondition(()=>opening()||hasSantanderBankBlockingAlert(doc),state.ok?6000:800,150,opts.signal)){if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso durante o F6.');if(await waitOpened())return;throw Error('NF: seletor F6 abriu, mas a estrutura da grade não foi reconhecida.');}
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso durante o F6.');
    }
    throw Error('NF: seletor de pedido não abriu após 4 tentativas de F6 (última com nova seleção do item 0001).');
  }
  async function linkInvoiceEntryPurchase(doc,fields,known,opts){
    const initial=invoiceEntryReadItems(doc);if(!initial||initial.item!=='0001'||initial.product||initial.order||initial.quantity!==0||initial.total!==0)throw Error('NF: grade de entrada não está vazia ou não foi reconhecida.');
    opts.onStatus?.('NOTA FISCAL — abrindo seleção de pedido via F6…');
    await openInvoiceEntryPickerF6(doc,opts);
    const picker=invoiceEntryPickerRows(doc);if(!picker)throw Error('NF: seletor F6 ou estado dos checkboxes não identificado.');
    const plain=r=>({number:r.number,item:r.item,product:r.product,quantity:r.quantity,price:r.price,checked:r.checked});
    const candidates=invoiceEntryOrderCandidates(picker.rows,known,fields).filter(r=>!(opts.excludedOrders||[]).includes(r.number)&&!(opts.excludedItems||[]).includes(r.number+'|'+r.item));emitDiagnostic(opts.onLog,'NF_COR_ENTRY_PC_CANDIDATES','Pedidos exibidos no F6, comparados com número e preço.',{known,rows:picker.rows.map(plain),candidates:candidates.map(plain)});
    if(!candidates.length)throw Error('NF: pedido correspondente não localizado na grade exibida do F6. Confira manualmente; nenhum documento salvo.');
    // Um único candidato compatível não precisa de confirmação, inclusive quando a etapa de compras foi pulada.
    if(candidates.length===1&&opts.requireOrderChoice!==true)emitDiagnostic(opts.onLog,'NF_COR_ENTRY_PC_UNIQUE','Único pedido compatível; selecionado automaticamente.',plain(candidates[0]));
    let chosen=candidates[0];if(candidates.length!==1||opts.requireOrderChoice===true){if(!opts.chooseOrder)throw Error('NF: pedido ambíguo.');const id=await opts.chooseOrder(candidates.map(plain));chosen=candidates.find(r=>invoiceEntryOrderIdentity(r)===id);if(!chosen)throw Error('NF: seleção de pedido cancelada.');}
    const current=()=>{const p=invoiceEntryPickerRows(doc);const hits=p?.rows.filter(r=>invoiceEntryOrderIdentity(r)===invoiceEntryOrderIdentity(chosen)&&r.product===chosen.product&&r.price===chosen.price&&r.quantity===chosen.quantity)||[];return hits.length===1?{p,r:hits[0]}:null;};
    const safe=()=>{const c=current();return c&&!c.p.rows.some(r=>r.checked&&invoiceEntryOrderIdentity(r)!==invoiceEntryOrderIdentity(chosen))&&!hasSantanderBankBlockingAlert(doc)?c:null;};
    for(let attempt=1;attempt<=3;attempt++){const c=safe();if(!c)throw Error('NF: seleção mudou ou outro pedido está marcado.');if(c.r.checked)break;const target=c.r.check;target.scrollIntoView({block:'nearest',inline:'nearest'});await invoiceOrderGuardedClick(target,()=>{const n=safe();if(!n||n.r.check!==target||n.r.checked||!invoiceOrderExposed(target))throw Error('Checkbox mudou.');},opts,true);if(await waitForStableCondition(()=>safe()?.r.checked===true,2500,100,400,opts.signal))break;}
    if(safe()?.r.checked!==true)throw Error('NF: checkbox do pedido não confirmado.');
    const target=invoiceEntryPickerSave(doc);if(!target)throw Error('NF: Salvar do seletor F6 não localizado.');
    const clicked=await invoiceOrderGuardedClick(target,()=>{if(safe()?.r.checked!==true||invoiceEntryPickerSave(doc)!==target)throw Error('Seleção mudou antes de salvar.');},opts);emitDiagnostic(opts.onLog,'NF_COR_ENTRY_PC_LINK','Clique único em Salvar do seletor; não grava o documento.',{chosen:plain(chosen),clicked});
    const loaded=()=>{const v=invoiceEntryReadItems(doc);return !invoiceEntryPicker(doc)&&v&&v.order===chosen.number&&v.orderItem===chosen.item&&v.product===chosen.product&&v.quantity===chosen.quantity&&v.price===chosen.price&&v.total===fields.netCents;};
    if(!await waitForStableCondition(loaded,18000,250,500,opts.signal))throw Error('NF: vínculo do pedido não confirmado na grade de entrada. Confira manualmente.');
    return plain(chosen);
  }
  function invoiceEntryCellEditor(doc,grid,row,key){const cell=invoiceOrderCell(row,grid.cols[key]),slot=cell?.querySelector('slot[name]');if(!cell)return null;const eligible=n=>n?.tagName==='WA-TEXT-INPUT'&&hasIssInputFocus(n)&&invoiceOrderExposed(n);const assigned=(slot?.assignedElements({flatten:true})||[]).filter(eligible);if(assigned.length===1)return assigned[0];if(assigned.length>1)return null;const rect=cell.getBoundingClientRect();const nodes=listIssActiveNodes(doc,n=>n.tagName==='WA-TEXT-INPUT'&&hasIssInputFocus(n)).filter(n=>{if(!eligible(n)||n.hasAttribute('slot')&&n.getAttribute('slot')!==slot?.name)return false;const r=getInnerEditable(n).getBoundingClientRect();return Math.min(rect.right,r.right)>Math.max(rect.left,r.left)&&Math.min(rect.bottom,r.bottom)>Math.max(rect.top,r.top);});return nodes.length===1?nodes[0]:null;}
  async function invoiceEntryEditCell(doc,resolve,key,value,opts){
    const payment=key==='paymentType'||key==='paymentLine';
    const normalize=v=>key==='paymentLine'?String(v??'').replace(/[.\s-]/g,''):v;
    const read=()=>{const g=resolve(doc),r=invoiceEntrySingleRow(g);return r?normalize(invoiceOrderCellValue(invoiceOrderCell(r,g.cols[key]))):null;};
    const masked=v=>key==='paymentLine'?(v==null?null:String(v).length+' dígitos'):v;
    if(read()===value)return;
    // O clique de seleção pode recriar o tbody inteiro (especialmente em
    // Duplicatas). Identificar novamente a célula pelo conteúdo e cabeçalho,
    // nunca reutilizar o TD antigo depois de uma atualização do WebApp.
    const snapshot=()=>{const g=resolve(doc),r=invoiceEntrySingleRow(g),col=g?.cols[key],cell=r&&col&&invoiceOrderCell(r,col);if(!cell)return null;
      const identity=JSON.stringify({column:col.label,values:payment?['prefix','number','parcel','type','supplier','store','amount'].map(k=>[k,invoiceOrderCellValue(invoiceOrderCell(r,g.cols[k]))]):[...r.querySelectorAll('td')].filter(t=>t!==cell).map(t=>[t.getAttribute('id'),invoiceOrderCellValue(t)])});
      return {g,r,cell,identity,value:normalize(invoiceOrderCellValue(cell))};};
    const initial=snapshot();if(!initial)throw Error('NF: célula '+key+' não localizada.');
    const matching=()=>{const n=snapshot();return n&&n.identity===initial.identity&&!hasSantanderBankBlockingAlert(doc)?n:null;};
    const previousDialogs=payment?new Set(invoiceAttachmentDialogs(doc)):null;
    const getEditor=()=>{const n=matching();if(!n)return null;
      if(payment)return typeof opts.resolvePaymentEditor==='function'?opts.resolvePaymentEditor(n,previousDialogs,key):null;
      const editor=invoiceEntryCellEditor(doc,n.g,n.r,key);if(!editor)return null;
      const name=String(editor.getAttribute('name')||'').toUpperCase();
      if(name&&!(key==='due'?/(?:^|[>:_])E2_VENCTO$/.test(name):/(?:^|[>:_])D1_TES$/.test(name)))return null;
      return editor;};
    const local={...opts,onTrustedClick:n=>opts.onTrustedClick(n,{noScroll:true}),onTrustedDoubleClick:n=>opts.onTrustedDoubleClick(n,{noScroll:true})};
    const acquire=()=>{const n=matching();if(!n||n.value!==initial.value)return null;
      const scroll=n.g.root.querySelector('.horizontal-scroll');
      if(scroll){const c=n.cell.getBoundingClientRect(),v=scroll.getBoundingClientRect();if(c.left<v.left)scroll.scrollLeft+=c.left-v.left;else if(c.right>v.right)scroll.scrollLeft+=c.right-v.right;}
      return invoiceOrderExposed(n.cell)?n:null;};
    for(let attempt=1;attempt<=3&&!getEditor();attempt++){
      throwIfAborted(opts.signal);
      for(const double of [false,true]){
        if(getEditor())break;
        let target=null;
        const ready=await waitForCondition(()=>{if(getEditor())return true;target=acquire();return !!target;},3500,100,opts.signal);
        if(getEditor())break;
        if(!ready||!target){emitDiagnostic(opts.onLog,'NF_COR_ENTRY_CELL_REACQUIRE','Célula ainda não disponível após atualização.',{key,attempt,double,sameData:!!matching(),actual:masked(read())});break;}
        const guard=()=>{const n=matching();if(!n||n.cell!==target.cell||n.value!==initial.value||!invoiceOrderExposed(target.cell)||getEditor()){const e=Error('Célula mudou antes do clique.');e.code='NF_COR_ENTRY_CELL_CHANGED';throw e;}};
        let clicked=false;
        try{clicked=await invoiceOrderGuardedClick(target.cell,guard,local,double);}catch(e){if(e.code!=='NF_COR_ENTRY_CELL_CHANGED')throw e;}
        const opened=await waitForCondition(()=>!!getEditor(),double?3500:1200,100,opts.signal);
        emitDiagnostic(opts.onLog,'NF_COR_ENTRY_CELL_REACQUIRE','Clique com célula readquirida pelo cabeçalho.',{key,attempt,double,clicked,opened,redrawn:snapshot()?.cell!==target.cell,sameData:!!matching(),actual:masked(read())});
        if(opened)break;
      }
    }
    const editor=getEditor();if(!editor)throw Error('NF: editor '+key+' não abriu com segurança após 3 tentativas. Confira a célula.');
    if(!focusIssFilterTextControl(editor)||getEditor()!==editor)throw Error('NF: foco do editor '+key+' não confirmado.');
    let wrote;
    if(key==='due'&&editor.getAttribute('type')==='date'&&String(editor.getAttribute('picture')).includes('99/99/9999')){
      let prefix='';for(const digit of value.replace(/\D/g,'')){if(getEditor()!==editor)throw Error('NF: editor de vencimento perdeu foco.');await opts.onTrustedKey(digit,editor);prefix+=digit;if(!await waitForCondition(()=>readIssFilterTextControl(editor).replace(/\D/g,'')===prefix||read()===value,1200,80,opts.signal))throw Error('NF: máscara de vencimento não confirmou dígito.');}wrote=true;
    }else wrote=await opts.onTrustedText(value,editor);
    const entered=await waitForCondition(()=>read()===value||getEditor()===editor&&normalize(readIssFilterTextControl(editor))===value,2500,100,opts.signal);emitDiagnostic(opts.onLog,'NF_COR_ENTRY_CELL_TEXT','Validação de célula.',{key,value:masked(value),wrote,entered,actual:masked(read())});if(!entered)throw Error('NF: digitação de '+key+' não confirmada.');
    if(getEditor()===editor&&normalize(readIssFilterTextControl(editor))===value){await opts.onTrustedKey('Enter',editor);}else if(getEditor()||read()!==value)throw Error('NF: editor alterado antes de confirmar.');
    await abortableSleep(Math.max(0,Number(opts.stepDelayMs)||0),opts.signal);
    const committed=await waitForStableCondition(()=>read()===value&&!hasIssInputFocus(editor)&&!getEditor()&&!hasSantanderBankBlockingAlert(doc),13500,150,800,opts.signal);
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_CELL_COMMIT','Conferência após Enter.',{key,value:masked(value),actual:masked(read()),committed,editorFocused:hasIssInputFocus(editor)});
    if(!committed)throw Error('NF: '+key+' não confirmado após Enter.');
  }
  function invoiceEntryNature(doc){const scope=invoiceEntryDraftScope(doc);if(!scope||!invoiceEntryDuplicatesTab(doc)?.hasAttribute('active'))return null;const fields=listIssActiveNodes(scope,n=>n.tagName==='WA-TEXT-INPUT'&&n.getAttribute('name')==='cNatureza'&&n.getAttribute('maxlength')==='10'&&!!getInnerEditable(n));return fields.length===1?fields[0]:null;}
  // Não chamar scrollIntoView em abas: o WebApp usa painéis absolutos e
  // centralizar a aba pode deslocar todo o formulário e cobrir o próprio alvo.
  function invoiceEntryTabDiagnostic(doc,tab){
    const n=getNativeActionTarget(tab),r=n?.getBoundingClientRect();
    if(!r)return {found:!!tab};
    const x=r.left+r.width/2,y=r.top+r.height/2;let hit=doc.elementFromPoint(x,y);
    while(hit?.shadowRoot&&typeof hit.shadowRoot.elementFromPoint==='function'){const next=hit.shadowRoot.elementFromPoint(x,y);if(!next||next===hit)break;hit=next;}
    return {found:true,tab:describeActionTarget(tab),active:tab.hasAttribute('active'),rect:{x,y,width:r.width,height:r.height},hit:describeActionTarget(hit),windowScroll:{x:doc.defaultView.scrollX,y:doc.defaultView.scrollY}};
  }
  async function invoiceEntryOpenDuplicates(doc,opts){
    const ready=()=>!!invoiceEntryDuplicatesTab(doc)?.hasAttribute('active')&&!!invoiceEntryNature(doc)&&!!invoiceEntryDueGrid(doc);
    const local={...opts,onTrustedClick:n=>opts.onTrustedClick(n,{noScroll:true})};
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(opts.signal);
      if(await waitForStableCondition(ready,1200,150,500,opts.signal))return true;
      if(!invoiceEntryDraftScope(doc)||hasSantanderBankBlockingAlert(doc))throw Error('NF: formulário indisponível para Duplicatas.');
      const tab=invoiceEntryDuplicatesTab(doc);
      emitDiagnostic(opts.onLog,'NF_COR_ENTRY_DUPLICATES_TARGET','Diagnóstico da aba sem deslocar o formulário.',{attempt,...invoiceEntryTabDiagnostic(doc,tab)});
      let clicked=false;
      // Se a aba já estiver ativa, esperar os campos; não clicar outra vez.
      if(tab&&!tab.hasAttribute('active'))clicked=await invoiceOrderGuardedClick(tab,()=>{if(invoiceEntryDuplicatesTab(doc)!==tab||hasSantanderBankBlockingAlert(doc))throw Error('Aba mudou.');},local);
      emitDiagnostic(opts.onLog,'NF_COR_ENTRY_DUPLICATES_CLICK','Abertura da aba Duplicatas.',{attempt,clicked});
      if(await waitForStableCondition(ready,7000,150,600,opts.signal))return true;
      await abortableSleep(1000,opts.signal);
    }
    throw Error('NF: Duplicatas não abriu ou seus campos não carregaram após 3 tentativas. Confira o formulário.');
  }
  // A natureza pode ficar com foco mesmo após o TAB recebido pelo WebApp.
  // Confirmar a saída real do campo, sem reescrever um valor já correto.
  async function invoiceEntryCommitNature(doc,value,opts){
    const resolve=()=>invoiceEntryNature(doc),read=()=>readIssFilterTextControl(resolve());
    const scope=invoiceEntryDraftScope(doc);
    const parcel=()=>{const g=invoiceEntryDueGrid(doc),r=invoiceEntrySingleRow(g);return r&&invoiceOrderCell(r,g.cols.parcel);};
    const safe=()=>!!scope&&invoiceEntryDraftScope(doc)===scope&&!hasSantanderBankBlockingAlert(doc)&&!!resolve()&&!!parcel()&&invoiceOrderExposed(parcel());
    const correct=()=>safe()&&read()===value;
    const committed=()=>correct()&&!hasIssInputFocus(resolve());
    const local={...opts,onTrustedClick:n=>opts.onTrustedClick(n,{noScroll:true})};
    const click=n=>invoiceOrderGuardedClick(n,()=>{if(!safe()||resolve()!==n||!invoiceOrderExposed(n))throw Error('Natureza mudou.');},local);
    opts.onStatus?.('NOTA FISCAL — confirmando natureza…');
    if(!safe())throw Error('NF: Natureza ou grade de duplicatas indisponível.');
    const changed=read()!==value;
    if(changed){
      await dispatchIssFilterTextControl(resolve(),value,{...opts,onTrustedClick:click,resolveControl:resolve});
      if(!await waitForCondition(correct,2500,100,opts.signal))throw Error('NF: Natureza não digitada.');
    }
    if(!changed&&await waitForStableCondition(committed,1200,100,400,opts.signal))return;
    // Se a digitação já transferiu o foco, verificar sem enviar tecla a outro campo.
    if(changed&&await waitForStableCondition(committed,1000,100,400,opts.signal))return;
    if(!correct()||!hasIssInputFocus(resolve()))throw Error('NF: foco ou valor da Natureza não confirmado.');
    const tab=await opts.onTrustedKey('Tab',resolve());
    await abortableSleep(Math.max(0,Number(opts.stepDelayMs)||0),opts.signal);
    let done=await waitForStableCondition(committed,4500,150,500,opts.signal);
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_NATURE_TAB','Conferência da natureza após TAB.',{expected:value,actual:read(),tab,committed:done,focused:hasIssInputFocus(resolve()),safe:safe()});
    if(done)return;
    // Só clicar na célula Parcela da única duplicata quando o mesmo
    // formulário segue exposto, o valor é exato e o foco continua na Natureza.
    // Não clicar em Vencimento, Salvar, nem fechar avisos automaticamente.
    if(correct()&&hasIssInputFocus(resolve())){
      const target=parcel();
      const clicked=await invoiceOrderGuardedClick(target,()=>{if(!correct()||!hasIssInputFocus(resolve())||parcel()!==target||!invoiceOrderExposed(target))throw Error('NF: Natureza ou parcela mudou antes da confirmação.');},local);
      await abortableSleep(Math.max(0,Number(opts.stepDelayMs)||0),opts.signal);
      done=await waitForStableCondition(committed,9000,150,600,opts.signal);
      emitDiagnostic(opts.onLog,'NF_COR_ENTRY_NATURE_BLUR','Confirmação por clique na parcela, sem alterar dados.',{expected:value,actual:read(),clicked,committed:done,focused:hasIssInputFocus(resolve()),safe:safe()});
    }else if(correct())done=await waitForStableCondition(committed,4000,100,600,opts.signal);
    if(!done)throw Error('NF: Natureza não confirmada após TAB/clique seguro.');
  }
  async function completeInvoiceEntryDraft(doc,fields,known,opts){
    if(!/^\d{3}$/.test(fields.entryType)||!/^\d{1,10}$/.test(fields.nature)||!parseSantanderProtheusBaseDate(fields.dueDate))throw Error('NF: tipo de entrada, natureza ou vencimento inválido.');
    const linked=await linkInvoiceEntryPurchase(doc,fields,known||[],opts);
    opts.onStatus?.('NOTA FISCAL — conferindo tipo de entrada…');await invoiceEntryEditCell(doc,invoiceEntryItems,'tes',fields.entryType,opts);
    const items=invoiceEntryReadItems(doc);if(!items||items.tes!==fields.entryType||items.order!==linked.number||items.total!==fields.netCents)throw Error('NF: dados do item divergentes após Tipo Entrada.');
    await invoiceEntryOpenDuplicates(doc,opts);
    await invoiceEntryCommitNature(doc,fields.nature,opts);
    const read=()=>readIssFilterTextControl(invoiceEntryNature(doc));
    await invoiceEntryEditCell(doc,invoiceEntryDueGrid,'due',fields.dueDate,opts);
    const due=invoiceEntryDueGrid(doc),row=invoiceEntrySingleRow(due),dueDate=row&&invoiceOrderCellValue(invoiceOrderCell(row,due.cols.due));const actual=invoiceEntryReadItems(doc);const header=Object.fromEntries(['number','series','supplier','species'].map(k=>[k,readIssFilterTextControl(invoiceEntryHeaderField(doc,k))]));
    if(!actual||actual.order!==linked.number||actual.orderItem!==linked.item||actual.product!==linked.product||actual.quantity!==100||actual.price!==fields.netCents||actual.total!==fields.netCents||actual.tes!==fields.entryType||read()!==fields.nature||dueDate!==fields.dueDate||!invoiceEntryNumberMatches(header.number,fields)||header.series!==fields.series||header.supplier!==fields.supplierCode||header.species!==fields.species||hasSantanderBankBlockingAlert(doc))throw Error('NF: conferência final divergente. Nenhum documento salvo.');
    const summary={...header,...actual,nature:read(),dueDate};emitDiagnostic(opts.onLog,'NF_COR_ENTRY_FINAL_REVIEW','Documento preenchido e conferido, sem gravação.',summary);return summary;
  }

  function invoiceEntryDraftVisible(doc){
    return collectRoots(doc).some(root=>[...root.querySelectorAll('wa-dialog,wa-window')].some(n=>isElementStateActive(n)&&/^documentos?(?:de)?entradaincluir$/.test(invoiceOrderNorm(n.getAttribute('title')||n.getAttribute('caption')))))||!!invoiceEntryDraftScope(doc);
  }
  function invoiceEntryDraftAction(doc,label){
    const scope=invoiceEntryDraftScope(doc);if(!scope||invoiceEntryPickerOpening(doc)||hasSantanderBankBlockingAlert(doc))return null;
    const buttons=listIssActiveNodes(scope,n=>n.tagName==='WA-BUTTON'&&n.getAttribute('data-advpl')==='tbrowsebutton'&&invoiceOrderNorm(n.getAttribute('caption'))===label&&invoiceOrderExposed(n));
    return buttons.length===1?buttons[0]:null;
  }
  function invoiceEntryBlankDraft(doc){
    try{if(!invoiceEntryDraftVisible(doc)||!invoiceEntryDraftScope(doc)||hasSantanderBankBlockingAlert(doc)||invoiceEntryPickerOpening(doc))return false;
      const number=invoiceEntryHeaderField(doc,'number'),supplier=invoiceEntryHeaderField(doc,'supplier'),v=invoiceEntryReadItems(doc);
      return !!number&&!!supplier&&!readIssFilterTextControl(number)&&!readIssFilterTextControl(supplier)&&!!v&&!v.product&&!v.order&&!v.orderItem&&v.quantity===0&&v.price===0&&v.total===0&&!!invoiceEntryDraftAction(doc,'cancelar');
    }catch(_){return false;}
  }
  function invoiceEntryBrowseReady(doc){
    return !invoiceEntryDraftVisible(doc)&&!invoiceEntryPickerOpening(doc)&&!hasSantanderBankBlockingAlert(doc)&&invoiceEntryReady(doc)&&!invoicePaymentScope(doc);
  }
  function invoiceEntryBrowseExposed(doc){return invoiceEntryBrowseReady(doc)&&!!invoiceEntryIncludeButton(doc);}
  async function waitInvoicePurchaseBatchDate(doc,opts){
    let observed='',last='',ready=false;
    const stable=await waitForStableCondition(()=>{
      ready=invoicePurchaseOrderReady(doc);observed=readSantanderProtheusBaseDate(doc);
      const same=observed===last;last=observed;
      return ready&&!!observed&&same;
    },15000,150,300,opts.signal);
    emitDiagnostic(opts.onLog,'NF_BATCH_PURCHASE_BASE_DATE','Conferencia da data-base na grade de pedidos.',{observed,ready,stable,...(!stable?{candidates:diagnoseSantanderBaseDate(doc)}:{})});
    if(!stable)throw Error('Data-base não confirmada em Pedidos de Compra.');
    return observed;
  }
  async function waitInvoiceBatchBrowse(doc,day,opts,requireInclude=false){
    let observed='',ready=false,include=false;
    const startedAt=Date.now();let nextSnapshot=startedAt+5000;
    logInvoiceScreenSnapshot(doc,opts,'entry-wait-start',{day,requireInclude});
    const stable=await waitForStableCondition(()=>{
      observed=readSantanderProtheusBaseDate(doc);
      ready=invoiceEntryBrowseReady(doc);
      include=ready&&(!requireInclude||!!invoiceEntryIncludeButton(doc));
      if(Date.now()>=nextSnapshot){nextSnapshot=Date.now()+5000;logInvoiceScreenSnapshot(doc,opts,'entry-wait-progress',{day,observed,ready,include,elapsedMs:Date.now()-startedAt});}
      return observed===day&&ready&&include;
    },15000,150,300,opts.signal);
    if(stable){emitDiagnostic(opts.onLog,'NF_BATCH_ENTRY_READY','Grade e data-base confirmadas.',{day,observed,elapsedMs:Date.now()-startedAt});return;}
    logInvoiceScreenSnapshot(doc,opts,'entry-wait-timeout',{day,observed,elapsedMs:Date.now()-startedAt});
    emitDiagnostic(opts.onLog,'NF_BATCH_ENTRY_NOT_READY','Documento de Entrada não estabilizou.',{day,observed,ready,requireInclude,include,candidates:diagnoseSantanderBaseDate(doc)});
    if(!observed)throw Error('NF: não foi possível ler a data-base. Esperada: '+day+'.');
    if(observed!==day)throw Error('NF: data-base do Protheus '+observed+'; esperada '+day+'.');
    throw Error(ready&&requireInclude?'NF: botão Incluir indisponível no Documento de Entrada.':'NF: grade do Documento de Entrada indisponível. Confira se há uma janela aberta.');
  }
  function invoiceEntryReviewedDiagnostic(doc,fields,review){
    const errors=[];let now=null;
    try{
      if(!review)return {ok:false,errors:['conferência ausente'],now};
      if(!invoiceEntryDraftScope(doc))errors.push('formulário não identificado');
      if(hasSantanderBankBlockingAlert(doc))errors.push('aviso do Protheus');
      if(invoiceEntryPickerOpening(doc))errors.push('seletor de pedidos aberto');
      if(errors.length)return {ok:false,errors,now};
      const due=invoiceEntryDueGrid(doc),row=invoiceEntrySingleRow(due),actual=invoiceEntryReadItems(doc),header=Object.fromEntries(['number','series','supplier','species'].map(k=>[k,readIssFilterTextControl(invoiceEntryHeaderField(doc,k))]));
      if(!row)errors.push('duplicata não identificada');
      if(!actual)errors.push('item não identificado');
      if(!invoiceEntryNumberMatches(header.number,fields))errors.push('número da nota');
      now={...header,...actual,nature:readIssFilterTextControl(invoiceEntryNature(doc)),dueDate:row?invoiceOrderCellValue(invoiceOrderCell(row,due.cols.due)):null};
      for(const k of Object.keys(review))if(now[k]!==review[k])errors.push(k);
    }catch(e){errors.push(String(e.message||e));}
    return {ok:errors.length===0,errors,now};
  }
  function invoiceEntryReviewedState(doc,fields,review){return invoiceEntryReviewedDiagnostic(doc,fields,review).ok;}
  function invoiceEntrySavePreflight(doc,fields,review){
    const form=invoiceEntryReviewedDiagnostic(doc,fields,review),date=readSantanderProtheusBaseDate(doc),expectedDate=parseSantanderProtheusBaseDate(fields.issueDate);
    return {ok:form.ok&&!!expectedDate&&date===expectedDate,formOk:form.ok,errors:form.errors,actual:form.now,date,expectedDate,dateOk:!!expectedDate&&date===expectedDate};
  }
  // Conferir imediatamente, sem inferir gravação por desaparecimento da janela.
  async function waitInvoiceEntryReset(doc,opts){
    const started=Date.now();let stableSince=null,previous=null,attempt=0;
    for(;;){
      throwIfAborted(opts.signal);
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso após Salvar. Confira antes de repetir.');
      const reset=invoiceEntryBlankDraft(doc),now=Date.now();attempt++;
      if(reset!==previous){emitDiagnostic(opts.onLog,'NF_COR_ENTRY_RESET_WAIT','Verificação do formulário após Salvar.',{attempt,reset,elapsedMs:now-started});previous=reset;}
      if(reset){if(stableSince===null)stableSince=now;if(now-stableSince>=3000){emitDiagnostic(opts.onLog,'NF_ENTRY_RESET_CONFIRMED','Formulário vazio confirmado por leituras consecutivas.',{attempt,elapsedMs:now-started});return true;}}
      else stableSince=null;
      if(now-started>=45000)throw Error('NF: formulário não zerou após Salvar. Confira manualmente; não repita a gravação.');
      await abortableSleep(Math.min(1000,45000-(now-started)),opts.signal);
    }
  }
  async function saveInvoiceEntryDocument(doc,fields,review,opts){
    throwIfAborted(opts.signal);
    // O formulário pode estar terminando um redesenho após abrir Duplicatas.
    // Releitura curta e estável, sem refazer digitação nem clicar em Salvar.
    let preflight=null;
    const inspect=()=>invoiceEntrySavePreflight(doc,fields,review);
    const stable=await waitForStableCondition(()=>{preflight=inspect();return preflight.ok;},4500,120,240,opts.signal);
    const validateState=()=>{
      const state=inspect();
      if(!state.ok){
        emitDiagnostic(opts.onLog,'NF_ENTRY_SAVE_BLOCKED','Conferência separada de documento e data-base antes de Salvar.',{...state,review,candidates:diagnoseSantanderBaseDate(doc)});
        if(!state.dateOk)throw Error('NF: data-base '+(state.date||'não localizada')+'; esperada '+state.expectedDate+'. Salvar bloqueado.');
        throw Error('NF: conferência do documento divergente: '+state.errors.join(', ')+'. Salvar bloqueado.');
      }
      return state;
    };
    if(!stable){validateState();throw Error('NF: documento ou data-base instável após conferência. Salvar bloqueado.');}
    const verified=validateState();
    emitDiagnostic(opts.onLog,'NF_ENTRY_SAVE_PREFLIGHT','Documento e data-base confirmados antes de Salvar.',{...verified});
    const target=invoiceEntryDraftAction(doc,'salvar');if(!target)throw Error('NF: Salvar do Documento de Entrada não localizado.');
    const noScroll={...opts,onTrustedClick:(t,o)=>opts.onTrustedClick(t,{...o,noScroll:true})};
    const validate=()=>{validateState();if(invoiceEntryDraftAction(doc,'salvar')!==target)throw Error('NF: botão Salvar alterado antes de salvar.');};
    opts.onSaveAttempt?.();emitDiagnostic(opts.onLog,'NF_COR_ENTRY_SAVE_ATTEMPT','Gravação autorizada; clique único no formulário de entrada.',{review});
    const clicked=await invoiceOrderGuardedClick(target,validate,noScroll);
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_SAVE_CLICK','Clique enviado; nunca repetir Salvar.',{clicked});
    opts.onStatus?.('NOTA FISCAL — aguardando gravação e formulário zerado…');
    await waitInvoiceEntryReset(doc,opts);
    if(!clicked)throw Error('NF: formulário zerou, mas clique em Salvar não confirmado. Confira manualmente.');
    opts.onSaveConfirmed?.();
    if(opts.batchSave===true&&opts.keepBlank===true)return {ok:true,reset:true,closed:false,confirmation:'formulario-zerado'};
    opts.onStatus?.('NOTA FISCAL — gravação processada; cancelando somente o formulário vazio…');
    await invoicePurchaseClickWithEffect(doc,noScroll,{label:'Cancelar formulário vazio de entrada',find:()=>invoiceEntryDraftAction(doc,'cancelar'),allowed:()=>invoiceEntryBlankDraft(doc),success:()=>invoiceEntryBrowseExposed(doc),timeout:8000});
    emitDiagnostic(opts.onLog,'NF_COR_ENTRY_SAVED','Inclusão encerrada após confirmação da gravação.',{number:fields.number,confirmation:'formulario-zerado'});
    return {ok:true,reset:true,closed:true,confirmation:'formulario-zerado'};
  }


  // Anexo da nota: localizar o registro NOVO antes de abrir Conhecimento.
  function invoiceAttachmentRow(doc,fields,wanted){
    if(wanted.supplier!==fields.supplierCode||!invoiceEntryBrowseExposed(doc))return null;
    const page=invoiceEntryPage(doc,fields),g=invoiceEntryGrid(doc);if(!g||page.empty)return null;
    const hits=[...g.root.querySelectorAll('tbody tr')].filter(row=>{
      const get=k=>invoiceOrderCellValue(invoiceOrderCell(row,g.cols[k]));
      return get('number')===wanted.raw&&get('series')===wanted.series&&get('supplier')===wanted.supplier&&get('store')===wanted.store&&parseSantanderProtheusBaseDate(get('date'))===wanted.date&&parseSantanderSettlementFieldCents(get('value'))===wanted.cents;
    });
    return hits.length===1?{row:hits[0],grid:g,cell:invoiceOrderCell(hits[0],g.cols.number)}:null;
  }
  function invoiceAttachmentSelected(doc,fields,wanted,allowLostFocus=false){
    const hit=invoiceAttachmentRow(doc,fields,wanted);if(!hit)return false;
    const selected=[...hit.grid.root.querySelectorAll('tbody tr')].filter(r=>isTableRowSelected(r)||(allowLostFocus&&r.classList.contains('lost-selected-row')));
    return selected.length===1&&selected[0]===hit.row;
  }
  async function selectInvoiceAttachmentRow(doc,fields,wanted,opts){
    for(let i=0;i<3;i++){
      throwIfAborted(opts.signal);const hit=invoiceAttachmentRow(doc,fields,wanted);if(!hit)throw Error('NF: documento recém-criado não localizado para anexar.');
      if(invoiceAttachmentSelected(doc,fields,wanted))return;
      const target=getBrowseSelectionActionTarget(hit.cell);if(target&&invoiceOrderExposed(target))await invoiceOrderGuardedClick(target,()=>{if(invoiceAttachmentRow(doc,fields,wanted)?.row!==hit.row)throw Error('Registro mudou.');},opts);
      if(await waitForStableCondition(()=>invoiceAttachmentSelected(doc,fields,wanted),2500,150,400,opts.signal))return;
    }
    throw Error('NF: seleção do documento recém-criado não confirmada.');
  }
  function invoiceAttachmentButton(scope,label,advpl){
    if(!scope)return null;
    const found=listIssActiveNodes(scope,n=>n.tagName==='WA-BUTTON'&&(!advpl||n.getAttribute('data-advpl')===advpl)&&invoiceOrderNorm(n.getAttribute('caption'))===label&&invoiceOrderExposed(n));
    return found.length===1?found[0]:null;
  }
  function invoiceAttachmentMenu(doc,label){
    const found=listIssActiveNodes(doc,n=>n.tagName==='WA-MENU-POPUP-ITEM'&&invoiceOrderNorm(n.getAttribute('caption'))===label&&invoiceOrderExposed(n));return found.length===1?found[0]:null;
  }
  function invoiceAttachmentDialogs(doc){return listIssActiveNodes(doc,n=>['WA-DIALOG','WA-WINDOW'].includes(n.tagName)&&isElementStateActive(n));}
  function invoiceAttachmentOwns(scope,node){for(let n=node;n;n=getComposedParentForState(n)){if(n===scope)return true;if(n!==node&&['WA-DIALOG','WA-WINDOW'].includes(n.tagName))return false;}return false;}
  function invoiceAttachmentKnowledge(doc,previous){
    const found=invoiceAttachmentDialogs(doc).filter(d=>!previous.has(d)&&['outrasacoes','salvar'].every(label=>listIssActiveNodes(d,n=>n.tagName==='WA-BUTTON'&&invoiceOrderNorm(n.getAttribute('caption'))===label&&invoiceAttachmentOwns(d,n)).length===1)&&(/conhecimento/.test(invoiceOrderNorm(d.getAttribute('title')))||collectRoots(d).some(root=>[...root.querySelectorAll('wa-button')].some(n=>invoiceOrderNorm(n.getAttribute('caption'))==='abrir'&&isElementStateActive(n)&&invoiceAttachmentOwns(d,n)))));
    return found.length===1?found[0]:null;
  }
  function invoiceAttachmentWizard(doc){
    const found=[...new Set(collectRoots(doc).flatMap(root=>[...root.querySelectorAll('wa-text-input[name="cObj"][readonly]')]))].filter(isElementStateActive);
    if(found.length!==1)return null;
    for(let n=found[0];n;n=getComposedParentForState(n))if(['WA-DIALOG','WA-WINDOW'].includes(n.tagName))return {scope:n,field:found[0]};return null;
  }
  function invoiceAttachmentObject(wizard){
    const f=wizard?.field;return String(f?.shadowRoot?.querySelector('input')?.value??f?.value??f?.getAttribute('value')??'').trim();
  }
  function invoiceAttachmentFileMatches(value,fileName){return !!value&&String(value).trim().replace(/^"|"$/g,'').split(/[\\/]/).pop().toLowerCase()===String(fileName).toLowerCase();}
  // Detecta apenas marcadores visíveis da janela de upload observada.
  // Não depende de COMP fixo nem de um seletor HTML ainda não confirmado.
  function invoiceAttachmentUploadState(doc){
    const titles=[],progress=[],files=[];
    const seen=new Set();
    for(const root of collectRoots(doc)){
      for(const node of root.querySelectorAll('wa-dialog,wa-window,wa-text-view,label,span,div,p,[title],[caption],[role]')){
        if(seen.has(node))continue;seen.add(node);
        const values=[node.getAttribute('title'),node.getAttribute('caption'),node.getAttribute('aria-label'),Array.from(node.childNodes||[]).filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ')];
        if(!node.children?.length){const t=node.textContent;if(t&&t.length<100)values.push(t);}
        const texts=values.map(v=>normalizeText(v));
        const title=texts.includes('upload de arquivos');
        const pct=texts.map(t=>t.match(/^progresso\s*:\s*(\d{1,3})\s*%$/)).find(Boolean);
        const count=texts.map(t=>t.match(/^arquivo\s+(\d+)\s+de\s+(\d+)$/)).find(Boolean);
        if(!(title||pct||count)||!isElementStateActive(node))continue;
        if(title)titles.push(node);
        if(pct&&Number(pct[1])<=100)progress.push({node,percent:Number(pct[1])});
        if(count)files.push({node,current:Number(count[1]),total:Number(count[2])});
      }
    }
    const within=(node,scope)=>{for(let n=node;n;n=getComposedParentForState(n))if(n===scope)return true;return false;};
    const candidates=new Map();
    for(const title of titles){
      for(let scope=title,depth=0;scope&&depth<12;scope=getComposedParentForState(scope),depth++){
        if(['BODY','HTML'].includes(scope.tagName)||scope.getAttribute?.('data-advpl')==='twindow')break;
        const r=scope.getBoundingClientRect?.();if(!r||r.width>900||r.height>650)continue;
        const pp=progress.filter(p=>within(p.node,scope)),ff=files.filter(f=>within(f.node,scope));
        if(!pp.length||!ff.length)continue;
        const percents=new Set(pp.map(p=>p.percent));
        if(percents.size!==1||ff.some(f=>f.current!==1||f.total!==1))return {visible:true,complete:false,ambiguous:true};
        const percent=pp[0].percent;
        candidates.set(pp[0].node,{visible:true,complete:percent===100,percent,scope,title:describeActionTarget(title),progress:describeActionTarget(pp[0].node),file:describeActionTarget(ff[0].node)});break;
      }
    }
    if(candidates.size!==1)return {visible:titles.length>0,complete:false,ambiguous:candidates.size>1};
    const result=[...candidates.values()][0];delete result.scope;return result;
  }
  function invoiceAttachmentCloseButton(doc){
    if(!invoiceEntryBrowseExposed(doc))return null;
    const markers=listIssActiveNodes(doc,n=>n.tagName==='WA-TEXT-VIEW'&&invoiceEntryNames.some(x=>invoiceOrderNorm(x)===invoiceOrderNorm(n.getAttribute('caption')))&&!/^[•·]/.test(String(n.getAttribute('caption')||'').trim()));
    const hits=new Set();for(const marker of markers){const parent=getComposedParentForState(marker);if(!parent)continue;for(const b of listIssActiveNodes(parent,n=>n.tagName==='WA-BUTTON'&&n.getAttribute('data-advpl')==='tbtnbmp'&&!String(n.getAttribute('caption')||'').trim()&&/fwskin_delete_ico\.png/i.test(n.getAttribute('style')||'')))if(getComposedParentForState(b)===parent&&invoiceOrderExposed(b))hits.add(b);}
    return hits.size===1?[...hits][0]:null;
  }
  const invoicePaymentDefs={prefix:['prefixo'],number:['notitulo','numerotitulo','numerodotitulo'],parcel:['parcela'],type:['tipo'],supplier:['fornecedor'],store:['loja'],amount:['vlrtitulo'],paymentType:['tipopagto','tipopgto','tipopagamento'],paymentLine:['linhadig','linhadigitavel']};
  function invoicePaymentScope(doc){
    const found=invoiceAttachmentDialogs(doc).filter(d=>invoiceOrderNorm(d.getAttribute('title')||d.getAttribute('caption'))==='formadepagamentotituloapagar');
    return found.length===1?found[0]:null;
  }
  function invoicePaymentGrid(doc,scope,wanted){
    if(!scope||invoicePaymentScope(doc)!==scope||hasSantanderBankBlockingAlert(doc))return null;
    const g=invoiceEntryGridByHeaders(doc,invoicePaymentDefs,scope);
    if(!g||!invoiceAttachmentOwns(scope,g.g))return null;
    const row=invoiceEntrySingleRow(g);if(!row)return null;
    const get=k=>invoiceOrderCellValue(invoiceOrderCell(row,g.cols[k]));
    // Título financeiro pode ter valor diferente da nota por retenções.
    // Conferir número, prefixo, fornecedor e loja; nunca editar outra linha.
    if(invoiceEntryNumber(get('number'))!==wanted.number||get('prefix')!==wanted.series||get('supplier')!==wanted.supplier||get('store')!==wanted.store)return null;
    return g;
  }
  // Linha digitável é específica de cada documento: nunca reaproveitar do cadastro.
  function invoicePaymentLineValid(value){const v=String(value||'');return /^\d{47}$/.test(v)||/^8\d{47}$/.test(v);}
  function invoicePaymentCellEditor(doc,scope,n,previousDialogs,key){
    const slot=n.cell.querySelector('slot[name]'),header=n.g.root.querySelector('thead th[id="'+n.cell.id+'"]');
    const c=n.cell.getBoundingClientRect();
    const candidates=listIssActiveNodes(doc,e=>e.tagName==='WA-TEXT-INPUT'&&hasIssInputFocus(e));
    const eligible=candidates.filter(editor=>{
      const input=getInnerEditable(editor);if(!input||!invoiceOrderExposed(input)||editor.hasAttribute('readonly')||input.readOnly||input.disabled)return false;
      const type=String(editor.getAttribute('type')||'string');if(!['string','numeric','number'].includes(type))return false;
      const declared=editor.getAttribute('slot');if(declared&&declared!==slot?.name)return false;
      const max=Number(editor.getAttribute('maxlength')||input.getAttribute('maxlength')||0);
      if(key==='paymentType'&&max>0&&max<2||key==='paymentLine'&&max>0&&max<47)return false;
      // Slot exato é prova direta. O Protheus também pode criar um tget
      // flutuante, fora do grid ou em um diálogo frameless separado.
      if(slot?.assignedElements({flatten:true}).some(e=>e===editor||e.contains(editor)))return invoiceAttachmentOwns(scope,editor)||n.g.g.contains(editor);
      const r=input.getBoundingClientRect(), overlap=Math.min(c.right,r.right)-Math.max(c.left,r.left);
      if(c.width<=0||r.width<=0||overlap<Math.min(c.width,r.width)*.65||Math.abs(r.left-c.left)>12||Math.abs((r.top+r.bottom-c.top-c.bottom)/2)>8)return false;
      if(!header?.classList.contains('checked')&&!n.cell.classList.contains('checked')&&!n.cell.classList.contains('focus'))return false;
      if(invoiceAttachmentOwns(scope,editor))return true;
      // Um editor externo só é aceito se for o novo popup sem título criado
      // por este clique, exatamente sobre a célula selecionada; não por nome presumido.
      let dialog=null;for(let e=editor;e;e=getComposedParentForState(e)){if(e.tagName==='WA-DIALOG'){dialog=e;break;}}
      return !!dialog&&dialog.hasAttribute('frameless')&&!String(dialog.getAttribute('title')||'').trim()&&!previousDialogs.has(dialog);
    });
    return eligible.length===1?eligible[0]:null;
  }
  async function configureInvoiceEntryPayment(doc,fields,wanted,opts){
    const step=cfg=>invoicePurchaseClickWithEffect(doc,opts,cfg);
    throwIfAborted(opts.signal);
    if(!invoiceEntryBrowseExposed(doc)||invoicePaymentScope(doc))throw Error('NF: retorno à grade para Forma Pagto não confirmado.');
    opts.onStatus?.('NOTA FISCAL — configurando Forma Pagto do documento salvo…');
    if(invoiceAttachmentRow(doc,fields,wanted))await selectInvoiceAttachmentRow(doc,fields,wanted,opts);
    else{const located=await scanInvoiceEntryDocuments(doc,fields,{...opts,locateEntry:wanted});if(!located.located)throw Error('NF: documento salvo não localizado para Forma Pagto.');}
    const selected=()=>invoiceAttachmentSelected(doc,fields,wanted);
    const previous=new Set(invoiceAttachmentDialogs(doc));
    const scopeNow=()=>{const d=invoicePaymentScope(doc);return d&&!previous.has(d)?d:null;};
    await step({label:'Outras Ações para Forma Pagto',find:()=>invoiceAttachmentButton(doc,'outrasacoes','tbrowsebutton'),allowed:selected,success:()=>!!invoiceAttachmentMenu(doc,'formapagto'),timeout:6000});
    await step({label:'Forma Pagto',find:()=>invoiceAttachmentMenu(doc,'formapagto'),allowed:()=>invoiceAttachmentSelected(doc,fields,wanted,true)&&!!invoiceAttachmentMenu(doc,'formapagto'),success:()=>!!scopeNow(),timeout:15000});
    const scope=scopeNow();if(!scope)throw Error('NF: janela Forma de Pagamento não localizada.');
    const resolve=()=>invoicePaymentGrid(doc,scope,wanted);
    const read=key=>{const g=resolve(),r=invoiceEntrySingleRow(g);return r?invoiceOrderCellValue(invoiceOrderCell(r,g.cols[key])):null;};
    if(!await waitForStableCondition(()=>!!resolve(),12000,150,500,opts.signal))throw Error('NF: título de pagamento não identificado de forma única; confira a janela.');
    emitDiagnostic(opts.onLog,'NF_COR_PAYMENT_TITLE','Título financeiro identificado; configurando forma de pagamento.',{number:wanted.number,supplier:wanted.supplier,store:wanted.store,series:wanted.series,before:read('paymentType')});
    let paymentType=String(fields.paymentType||''),line='',ignoreLine=false;
    if(!['01','03'].includes(paymentType)||paymentType==='03'){
      if(typeof opts.choosePayment!=='function')throw Error('NF: tipo de pagamento ou linha digitável não informado.');
      const chosen=await opts.choosePayment(paymentType,wanted);throwIfAborted(opts.signal);
      if(!chosen||!['01','03'].includes(chosen.paymentType))throw Error('NF: forma de pagamento não informada.');
      ignoreLine=chosen.paymentType==='03'&&chosen.ignoreLine===true;
      if(chosen.ignoreLine===true&&!ignoreLine||ignoreLine&&String(chosen.line||'')!==''||chosen.paymentType==='03'&&!ignoreLine&&!invoicePaymentLineValid(chosen.line))throw Error('NF: forma de pagamento ou linha digitável inválida.');
      paymentType=chosen.paymentType;line=paymentType==='03'&&!ignoreLine?chosen.line:'';
    }
    if(!resolve())throw Error('NF: título mudou durante a escolha de pagamento.');
    const editOpts={...opts,resolvePaymentEditor:(n,dialogs,key)=>invoicePaymentCellEditor(doc,scope,n,dialogs,key)};
    if(read('paymentType')!==paymentType)await invoiceEntryEditCell(doc,resolve,'paymentType',paymentType,editOpts);
    let ignoredOriginal=null;
    if(paymentType==='03'){
      if(read('paymentType')!=='03')throw Error('NF: Tipo Pagto 03 não confirmado.');
      if(ignoreLine){
        ignoredOriginal=read('paymentLine');if(ignoredOriginal===null)throw Error('NF: campo da linha digitável indisponível.');
        emitDiagnostic(opts.onLog,'NF_PAYMENT_LINE_SKIPPED','Linha digitável ignorada por autorização expressa; não escrever nem apagar o campo.',{number:wanted.number,existingLine:!!String(ignoredOriginal).trim()});
      }else await invoiceEntryEditCell(doc,resolve,'paymentLine',line,editOpts);
    }
    const ready=()=>read('paymentType')===paymentType&&(paymentType!=='03'||(ignoreLine?read('paymentLine')===ignoredOriginal:String(read('paymentLine')||'').replace(/[.\s-]/g,'')===line))&&!hasSantanderBankBlockingAlert(doc)&&!!resolve();
    if(!await waitForStableCondition(ready,5000,150,500,opts.signal))throw Error('NF: Tipo Pagto ou linha digitável não confirmado.');
    const confirm=()=>{const b=invoiceAttachmentButton(scope,'confirmar');return b&&invoiceAttachmentOwns(scope,b)?b:null;};
    const target=confirm();if(!target)throw Error('NF: Confirmar da Forma de Pagamento não localizado.');
    opts.onPaymentConfirmAttempt?.();
    const clicked=await invoiceOrderGuardedClick(target,()=>{if(!ready()||confirm()!==target)throw Error('Forma de Pagamento mudou antes de Confirmar.');},opts);
    emitDiagnostic(opts.onLog,'NF_COR_PAYMENT_CONFIRM','Clique único em Confirmar; nenhum pagamento executado pela automação.',{clicked,number:wanted.number,paymentType,lineDigits:line.length,ignoreLine});
    if(!clicked||!await waitForStableCondition(()=>!isElementStateActive(scope)&&!invoicePaymentScope(doc)&&invoiceEntryBrowseExposed(doc),20000,200,500,opts.signal))throw Error('NF: confirmação da Forma Pagto não verificada; confira o documento salvo.');
    opts.onPaymentConfirmed?.();
    return {ok:true,paymentType,ignoreLine};
  }

  async function closeInvoiceEntryBatchBrowse(doc,opts){
    await invoicePurchaseClickWithEffect(doc,opts,{label:'Fechar Documento de Entrada',find:()=>invoiceAttachmentCloseButton(doc),allowed:()=>invoiceEntryBrowseExposed(doc)&&!invoicePaymentScope(doc),success:()=>invoiceHomeReady(doc),timeout:8000});
    invoiceCombinedFilters.delete(doc);
  }
  function invoiceAttachmentScanReusable(scan,page,key){
    return !!scan&&scan.key===key&&scan.records.length>0&&!page.empty&&
      scan.records.length===page.rows.length&&
      new Set(scan.records.map(r=>JSON.stringify(r))).size===scan.records.length&&
      page.rows.every(r=>scan.records.some(q=>JSON.stringify(q)===JSON.stringify(r)));
  }
  async function invoiceAttachmentScan(doc,fields,opts){
    const cache=opts.attachmentScans;
    if(!(cache instanceof Map))return scanInvoiceEntryDocuments(doc,fields,opts);
    const key=JSON.stringify([fields.environment,readSantanderProtheusBaseDate(doc),invoiceRecentRules(fields)]);
    const saved=cache.get(key);let page=null;
    try{page=invoiceEntryPage(doc,fields);}catch(_){cache.delete(key);}
    if(page&&invoiceAttachmentScanReusable(saved,page,key)){
      emitDiagnostic(opts.onLog,'NF_ATTACHMENT_SCAN_REUSED','Consulta completa ainda presente na grade; identidade será reconferida antes de cada clique.',{count:saved.records.length});
      return {...saved,matches:saved.records.filter(r=>r.number===invoiceEntryNumber(fields.number))};
    }
    cache.clear();
    const scan=await scanInvoiceEntryDocuments(doc,fields,opts);
    cache.set(key,{...scan,key,records:scan.records.map(r=>({...r}))});return scan;
  }
  async function attachInvoiceEntryPdf(doc,fields,prior,opts){
    const local={...opts,onTrustedClick:(n,o)=>opts.onTrustedClick(n,{...o,noScroll:true})};
    const step=cfg=>invoicePurchaseClickWithEffect(doc,local,cfg);
    const identity=r=>JSON.stringify([r.number,r.series,r.supplier,r.store]);
    if(!prior||!Array.isArray(prior.matches))throw Error('NF: consulta anterior indisponível para localizar o novo documento.');
    const old=new Set(prior.matches.map(identity));let wanted=null;
    for(let i=1;i<=3;i++){
      opts.onStatus?.('NOTA FISCAL — localizando documento recém-gravado para anexar PDF…');
      const after=await invoiceAttachmentScan(doc,fields,local);
      const fresh=after.matches.filter(r=>!old.has(identity(r))&&r.date===fields.issueDate&&r.store===fields.supplierStore&&r.series===fields.series&&r.cents===fields.netCents);
      emitDiagnostic(opts.onLog,'NF_COR_ATTACHMENT_RECORD','Identidade do novo documento.',{attempt:i,found:fresh});
      if(fresh.length>1)throw Error('NF: mais de um documento novo corresponde à nota; anexo bloqueado.');
      if(fresh.length===1){wanted=fresh[0];break;}if(i<3)await abortableSleep(4000,opts.signal);
    }
    if(!wanted)throw Error('NF: documento novo não localizado de forma única; não anexar a outro registro.');
    if(invoiceAttachmentRow(doc,fields,wanted))await selectInvoiceAttachmentRow(doc,fields,wanted,local);
    else{const located=await scanInvoiceEntryDocuments(doc,fields,{...local,locateEntry:wanted});if(!located.located)throw Error('NF: documento não localizado para seleção.');}
    const previous=new Set(invoiceAttachmentDialogs(doc));const selected=()=>invoiceAttachmentSelected(doc,fields,wanted);
    const knowledge=()=>invoiceAttachmentKnowledge(doc,previous);
    await step({label:'Outras Ações do documento',find:()=>invoiceAttachmentButton(doc,'outrasacoes','tbrowsebutton'),allowed:selected,success:()=>!!invoiceAttachmentMenu(doc,'conhecimento'),timeout:6000});
    // O menu pode alterar o foco, mas não pode alterar a identidade do registro.
    await step({label:'Conhecimento',find:()=>invoiceAttachmentMenu(doc,'conhecimento'),allowed:()=>invoiceAttachmentSelected(doc,fields,wanted,true)&&!!invoiceAttachmentMenu(doc,'conhecimento'),success:()=>!!knowledge(),timeout:15000});
    const k=knowledge();if(!k)throw Error('NF: janela Conhecimento não identificada.');
    const kw=()=>knowledge()===k;
    await step({label:'Outras Ações do Conhecimento',find:()=>invoiceAttachmentButton(k,'outrasacoes','tbrowsebutton'),allowed:kw,success:()=>!!invoiceAttachmentMenu(doc,'wizard'),timeout:6000});
    await step({label:'Wizard do Conhecimento',find:()=>invoiceAttachmentMenu(doc,'wizard'),allowed:()=>kw()&&!!invoiceAttachmentMenu(doc,'wizard'),success:()=>!!invoiceAttachmentWizard(doc),timeout:12000});
    let w=invoiceAttachmentWizard(doc);if(!w||invoiceAttachmentObject(w))throw Error('NF: Wizard não está vazio; anexo bloqueado.');
    const pick=invoiceAttachmentButton(w.scope,'selecionar','tbutton');if(!pick)throw Error('NF: Selecionar arquivo não localizado.');
    if(typeof opts.waitManualAttachment!=='function')throw Error('NF: controle de retomada do anexo indisponível.');
    const fileReadyFor=now=>!!now&&now.scope===w.scope&&k.isConnected&&!hasSantanderBankBlockingAlert(doc)&&invoiceAttachmentFileMatches(invoiceAttachmentObject(now),opts.fileName)&&!!invoiceAttachmentButton(w.scope,'avancar','tbutton');
    const fileReady=()=>fileReadyFor(invoiceAttachmentWizard(doc));
    const manualState=(inspectUpload=false)=>{const now=invoiceAttachmentWizard(doc),sameWizard=!!now&&now.scope===w.scope,object=sameWizard?invoiceAttachmentObject(now):'';return {ok:fileReadyFor(now),sameWizard,originalWizardPresent:w.scope.isConnected!==false&&k.isConnected!==false,otherWizard:!!now&&!sameWizard,object,correctFile:invoiceAttachmentFileMatches(object,opts.fileName),upload:inspectUpload?invoiceAttachmentUploadState(doc):null};};
    opts.onStatus?.('NOTA FISCAL — abrindo seletor para anexar PDF manualmente…');
    const clicked=await invoiceOrderGuardedClick(pick,()=>{const now=invoiceAttachmentWizard(doc);if(now?.scope!==w.scope||invoiceAttachmentObject(now)||invoiceAttachmentButton(w.scope,'selecionar','tbutton')!==pick||hasSantanderBankBlockingAlert(doc))throw Error('Wizard mudou.');},local);
    // Não usar o helper de seleção nativa. Mesmo se o retorno do clique for
    // incerto, não repetir às cegas: o usuário pode abrir Selecionar no Wizard.
    emitDiagnostic(opts.onLog,'NF_COR_ATTACHMENT_MANUAL_WAIT','Aguardando seleção manual do PDF e clique em Continuar.',{clicked,fileName:opts.fileName});
    await opts.waitManualAttachment(manualState,clicked);throwIfAborted(opts.signal);
    if(!await waitForStableCondition(fileReady,6000,250,500,opts.signal))throw Error('NF: campo Objeto não confirmou o PDF original após Continuar.');
    emitDiagnostic(opts.onLog,'NF_COR_ATTACHMENT_MANUAL_RESUME','PDF selecionado pelo usuário; nome e Wizard conferidos.',{fileName:opts.fileName});
    await step({label:'Avançar no Wizard',find:()=>invoiceAttachmentButton(w.scope,'avancar','tbutton'),allowed:fileReady,success:()=>!!invoiceAttachmentButton(w.scope,'finalizar','tbutton'),timeout:10000});
    // O HTML enviado de Finalizar era Avançar desabilitado; usar somente a legenda real.
    const finish=invoiceAttachmentButton(w.scope,'finalizar','tbutton');if(!finish)throw Error('NF: Finalizar não localizado.');
    const finalized=await invoiceOrderGuardedClick(finish,()=>{if(!isElementStateActive(w.scope)||invoiceAttachmentButton(w.scope,'finalizar','tbutton')!==finish||hasSantanderBankBlockingAlert(doc))throw Error('Wizard mudou.');},local);
    emitDiagnostic(opts.onLog,'NF_COR_ATTACHMENT_FINALIZE','Clique único em Finalizar.',{clicked:finalized});
    if(!await waitForStableCondition(()=>!isElementStateActive(w.scope)&&!invoiceAttachmentWizard(doc)&&kw()&&!!invoiceAttachmentButton(k,'salvar','tbrowsebutton'),17000,250,500,opts.signal))throw Error('NF: retorno ao Conhecimento não confirmado após Finalizar.');
    const save=invoiceAttachmentButton(k,'salvar','tbrowsebutton');opts.onAttachmentSaveAttempt?.();
    const saved=await invoiceOrderGuardedClick(save,()=>{if(!kw()||invoiceAttachmentWizard(doc)||invoiceAttachmentButton(k,'salvar','tbrowsebutton')!==save)throw Error('Conhecimento mudou.');},local);
    emitDiagnostic(opts.onLog,'NF_COR_ATTACHMENT_SAVE','Clique único em Salvar do Conhecimento.',{clicked:saved});
    if(!saved||!await waitForStableCondition(()=>!isElementStateActive(k)&&!knowledge()&&!invoiceAttachmentWizard(doc)&&invoiceEntryBrowseExposed(doc),22000,250,500,opts.signal))throw Error('NF: salvamento do anexo não confirmado; não repita o documento.');
    opts.onAttachmentSaved?.();
    const payment=await configureInvoiceEntryPayment(doc,fields,wanted,local);
    if(opts.keepBrowse!==true)await step({label:'Fechar Documento de Entrada',find:()=>invoiceAttachmentCloseButton(doc),allowed:()=>invoiceEntryBrowseExposed(doc)&&!invoicePaymentScope(doc),success:()=>invoiceHomeReady(doc),timeout:8000});
    else if(!invoiceEntryBrowseExposed(doc)||invoicePaymentScope(doc)||readSantanderProtheusBaseDate(doc)!==fields.issueDate)throw Error('NF: anexo e pagamento confirmados; grade ou data-base mudou. Confira antes de repetir.');
    emitDiagnostic(opts.onLog,'NF_COR_ATTACHMENT_DONE',opts.keepBrowse===true?'Conhecimento salvo, Forma Pagto confirmada; permanecendo na rotina.':'Conhecimento salvo, Forma Pagto confirmada e rotina encerrada.',{number:wanted.raw,series:wanted.series,paymentType:payment.paymentType,keepBrowse:opts.keepBrowse===true});
    return {ok:true,record:wanted,payment};
  }

  async function prepareInvoicePurchaseOrder(doc,fields,scan,opts){
    throwIfAborted(opts.signal);
    if(scan.matches.length&&opts.allowMatchingOrder!==true)throw Error('NF: pedido correspondente já encontrado; autorize expressamente a inclusão de outro.');
    // A consulta já foi concluída e o usuário autorizou a inclusão.
    // Não comparar novamente a grade, filtro ou data-base neste ponto.
    // Manter somente a proteção do alvo do clique, sem repetir a consulta.
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_INCLUDE_AUTHORIZED','Inclusão autorizada; prosseguindo sem nova conferência da grade ou data.',{checkedRecords:scan.recent?.length||0,matchingOrderAuthorized:opts.allowMatchingOrder===true});
    if(invoicePurchaseDraftVisible(doc)&&!(opts.reuseBlank===true&&invoicePurchaseBlankDraft(doc)))throw Error('NF: já existe formulário de inclusão aberto; confira antes de continuar.');
    const formReady=()=>!!invoiceDraftGrid(doc)&&!!invoiceDraftField(doc,'cA120Forn',6)&&!!invoiceDraftField(doc,'cCondicao',3)&&!hasSantanderBankBlockingAlert(doc);
    if(opts.reuseBlank===true){if(!invoicePurchaseBlankDraft(doc)||readSantanderProtheusBaseDate(doc)!==fields.issueDate)throw Error('NF: formulário vazio ou data-base não confirmada para o próximo pedido.');}else await invoicePurchaseClickWithEffect(doc,opts,{label:'Incluir pedido',find:()=>invoiceDraftButton(doc,'incluir','browse'),allowed:()=>!invoicePurchaseDraftVisible(doc)&&invoicePurchaseOrderReady(doc),success:formReady,timeout:25000});
    opts.onStatus?.('NOTA FISCAL — preenchendo fornecedor e condição 001…');
    await invoiceDraftFillHeader(doc,'cA120Forn',6,fields.supplierCode,opts);
    await invoiceDraftFillHeader(doc,'cCondicao',3,'001',opts);
    const ready=await waitForStableCondition(()=>{try{return /^\d+$/.test(invoiceDraftRead(doc).product)&&!hasSantanderBankBlockingAlert(doc);}catch(_){return false;}},10000,100,500,opts.signal);
    if(!ready)throw Error('NF: produto padrão não identificado; não será inventado um código.');
    const product=invoiceDraftRead(doc).product;
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_PRODUCT_CAPTURE','Código original do produto preservado.',{product,initial:invoiceDraftRead(doc)});
    opts.onStatus?.('NOTA FISCAL — preenchendo o item do pedido…');
    await invoiceDraftEditCell(doc,'qty','1',100,opts,true);
    // Mesmo se não desaparecer, reescreve o código original conforme fluxo manual.
    await invoiceDraftEditCell(doc,'product',product,product,opts);
    await invoiceDraftEditCell(doc,'qty','1',100,opts);
    const money=(fields.netCents/100).toFixed(2).replace('.',',');
    await invoiceDraftEditCell(doc,'price',money,fields.netCents,opts);
    if(!invoiceDraftRead(doc).center)await invoiceDraftEditCell(doc,'center','13102','13102',opts);
    const review=invoiceDraftVerify(doc,fields,product);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_DRAFT','Pedido preenchido; aguardando confirmação humana.',review);
    return {product,review};
  }
  function invoiceDraftVerifyGroup(doc,fields,items){
    try{
      const grid=invoiceDraftRows(doc),errors=[],rows=[];
      if(grid.ids.length!==items.length)errors.push('Quantidade de itens divergente');
      for(const x of items){const r=invoiceDraftVerify(doc,{...fields,netCents:x.cents},x.product,x.item);if(!r.ok)errors.push(...r.errors.map(e=>x.item+': '+e));if(r.values){if(x.center&&r.values.center!==x.center)errors.push(x.item+': Centro de custo divergente do primeiro item');rows.push({item:x.item,...r.values});}}
      const total=rows.reduce((sum,r)=>sum+r.total,0),wanted=items.reduce((sum,r)=>sum+r.cents,0);
      if(total!==wanted||rows.length!==items.length)errors.push('Total dos itens divergente');
      const first=rows[0]||{};return {ok:errors.length===0,errors,values:{...first,total,items:rows}};
    }catch(e){return {ok:false,errors:[String(e.message||e)],values:null};}
  }
  // Seta para baixo apenas na última linha do pedido, sem editor de texto ativo.
  async function invoiceDraftAppendItem(doc,items,fields,opts){
    const previous=items[items.length-1],next=String(items.length+1).padStart(4,'0');
    const original=invoiceDraftVerifyGroup(doc,fields,items);
    if(!original.ok&&original.errors.some(e=>!/^\d{4}: Armazém$/.test(e)))throw Error('NF: confira os itens anteriores antes de adicionar '+next+'. '+original.errors.join(', '));
    const snapshot=JSON.stringify(original.values);
    const same=()=>{const r=invoiceDraftVerifyGroup(doc,fields,items);return r.values&&r.errors.every(e=>/^\d{4}: Armazém$/.test(e))&&JSON.stringify(r.values)===snapshot;};
    const acquire=()=>{if(!same())return null;const d=invoiceDraftRow(doc,previous.item),cell=invoiceOrderCell(d.row,d.cols.item),scroll=d.root.querySelector('.horizontal-scroll[tabindex]');if(!cell||!scroll)return null;
      const r=cell.getBoundingClientRect(),v=scroll.getBoundingClientRect();if(r.left<v.left)scroll.scrollLeft+=r.left-v.left;else if(r.right>v.right)scroll.scrollLeft+=r.right-v.right;
      return invoiceOrderExposed(cell)?{d,cell,scroll}:null;};
    let target=null;
    if(!await waitForCondition(()=>!!(target=acquire()),3500,100,opts.signal))throw Error('NF: último item não está exposto para seleção.');
    const local={...opts,onTrustedClick:(n,o)=>opts.onTrustedClick(n,{...o,noScroll:true})};
    const clicked=await invoiceOrderGuardedClick(target.cell,()=>{const q=acquire();if(!q||q.cell!==target.cell)throw Error('NF: último item mudou antes da seleção.');},local);
    if(!clicked)throw Error('NF: seleção do último item recusada.');
    let scroll=null;const focus=()=>{if(!same())return false;const d=invoiceDraftRow(doc,previous.item);scroll=d.root.querySelector('.horizontal-scroll[tabindex]');return !!scroll&&invoiceEntryF6State(scroll,previous.item).ok;};
    if(!await waitForStableCondition(focus,3500,100,300,opts.signal))throw Error('NF: foco da última linha não confirmado. Nenhuma seta enviada.');
    throwIfAborted(opts.signal);if(!focus())throw Error('NF: foco mudou antes da seta.');
    const sent=await opts.onTrustedKey('ArrowDown',scroll,{invoicePurchaseAppend:previous.item});
    const ready=()=>{try{if(hasSantanderBankBlockingAlert(doc))return false;const g=invoiceDraftRows(doc);if(g.ids.length!==items.length+1||g.ids[g.ids.length-1]!==next)return false;
      const rows=items.map(x=>({item:x.item,...invoiceDraftRead(doc,x.item)}));if(JSON.stringify(rows)!==JSON.stringify(original.values.items))return false;
      const v=invoiceDraftRead(doc,next);return v.quantity===0&&v.price===0&&v.total===0&&v.supplier===fields.supplierCode&&v.condition==='001'&&(!v.product||v.product===previous.product);
    }catch(_){return false;}};
    // Nunca repetir ArrowDown: pode criar item extra se a resposta estiver atrasada.
    const added=await waitForStableCondition(ready,12000,100,500,opts.signal);
    emitDiagnostic(opts.onLog,'NF_PURCHASE_APPEND','Seta para baixo enviada uma vez; conferência dos itens.',{previous:previous.item,next,sent,added});
    if(!added)throw Error('NF: novo item '+next+' não confirmado; confira o pedido antes de repetir.');return next;
  }
  async function prepareInvoicePurchaseGroup(doc,fields,notes,scan,opts){
    if(!Array.isArray(notes)||notes.length<2||notes.length>20||notes.some(f=>f.supplierKey!==fields.supplierKey||!Number.isSafeInteger(f.netCents)||f.netCents<=0))throw Error('NF: agrupamento inválido.');
    const first=await prepareInvoicePurchaseOrder(doc,fields,scan,opts);
    // O cadastro do fornecedor pode preencher outro centro. A referência pertence
    // somente a este pedido, e deve ser preservada em todos os seus itens.
    const center=invoiceDraftRead(doc,'0001').center;
    if(!center)throw Error('NF: centro de custo do primeiro item não confirmado.');
    const items=[{item:'0001',product:first.product,cents:fields.netCents,center}];
    emitDiagnostic(opts.onLog,'NF_PURCHASE_GROUP_CENTER','Centro do primeiro item adotado para todos os itens do pedido.',{supplier:fields.supplierCode,sourceItem:'0001',center});
    for(const f of notes.slice(1)){
      const item=await invoiceDraftAppendItem(doc,items,fields,opts),local={...opts,purchaseItem:item};
      const product=first.product;
      if(invoiceDraftRead(doc,item).product!==product)await invoiceDraftEditCell(doc,'product',product,product,local);
      await invoiceDraftEditCell(doc,'qty','1',100,local);
      await invoiceDraftEditCell(doc,'price',(f.netCents/100).toFixed(2).replace('.',','),f.netCents,local);
      const previousCenter=invoiceDraftRead(doc,item).center;
      if(previousCenter!==center)await invoiceDraftEditCell(doc,'center',center,center,local);
      emitDiagnostic(opts.onLog,'NF_PURCHASE_ITEM_CENTER','Centro de custo conferido com o primeiro item.',{item,sourceItem:'0001',expected:center,previous:previousCenter,actual:invoiceDraftRead(doc,item).center});
      items.push({item,product,cents:f.netCents,center});
      const result=invoiceDraftVerifyGroup(doc,fields,items);
      // Armazém pode ser preenchido na conferência humana, mas demais campos não podem divergir.
      if(!result.ok&&result.errors.some(e=>!/^\d{4}: Armazém$/.test(e)))throw Error('NF: item do grupo divergente: '+result.errors.join(', '));
    }
    return {product:first.product,items,review:invoiceDraftVerifyGroup(doc,fields,items)};
  }
  function invoiceFindNewPurchaseGroup(before,after,fields,items){
    const prior=new Set(before.map(r=>r.number));const candidates=new Map();
    for(const r of after){if(prior.has(r.number)||r.supplier!==fields.supplierCode||r.date!==fields.issueDate)continue;if(!candidates.has(r.number))candidates.set(r.number,[]);candidates.get(r.number).push(r);}
    const matches=[...candidates.values()].filter(rows=>rows.length===items.length&&items.every(x=>rows.filter(r=>r.item===x.item&&r.cents===x.cents).length===1));
    return matches.length===1?items.map(x=>matches[0].find(r=>r.item===x.item)):null;
  }
  // O browse pode reaparecer por vários segundos antes da reinclusão.
  // Confirmar estados contínuos, nunca confundir transição com fim da gravação.
  async function waitInvoicePurchaseSaveOutcome(doc,opts){
    const started=Date.now();let state='',since=started,attempt=0;
    for(;;){
      throwIfAborted(opts.signal);
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso do Protheus após Salvar. Confira manualmente antes de repetir.');
      const reset=invoicePurchaseBlankDraft(doc),closed=invoicePurchaseBrowseExposed(doc),now=Date.now();
      const next=reset&&!closed?'blank':closed&&!reset?'browse':'transition';
      if(next!==state){state=next;since=now;emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_RESET_WAIT','Estado após Salvar; aguardando estabilização.',{attempt:++attempt,reset,closed,draftVisible:invoicePurchaseDraftVisible(doc),elapsedMs:now-started});}
      if(state==='blank'&&now-since>=3000){emitDiagnostic(opts.onLog,'NF_PURCHASE_SAVE_OUTCOME','Formulário vazio confirmado.',{state,stableMs:now-since});return {reset:true,closed:false};}
      if(state==='browse'&&now-started>=30000&&now-since>=18000){emitDiagnostic(opts.onLog,'NF_PURCHASE_SAVE_OUTCOME','Retorno prolongado à grade; conferir o novo pedido sem repetir Salvar.',{state,stableMs:now-since});return {reset:false,closed:true};}
      if(now-started>=57000)return {reset:false,closed:false};
      await abortableSleep(500,opts.signal);
    }
  }
  async function confirmInvoicePurchaseBrowseSave(doc,fields,product,prior,opts){
    const expected=opts.groupItems||[{item:'0001',product,cents:fields.netCents}];
    const before=[...prior.recent,...(prior.matches||[])];
    let matched=null;
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(opts.signal);
      if(hasSantanderBankBlockingAlert(doc))throw Error('NF: aviso após Salvar; não repetir a gravação.');
      // A reinclusão ainda pode aparecer após a espera da grade.
      if(invoicePurchaseBlankDraft(doc)){
        const stable=await waitInvoicePurchaseSaveOutcome(doc,opts);
        if(stable.reset)return {reset:true,closed:false,matches:null};
        if(!stable.closed)throw Error('NF: estado do pedido não confirmado após Salvar.');
      }
      if(!invoicePurchaseBrowseExposed(doc))throw Error('NF: grade de pedidos não disponível para confirmar a gravação.');
      if(!invoicePurchaseOrderFilterApplied(doc,invoiceRecentRules(fields))){
        if(typeof opts.ensurePurchaseFilter!=='function')throw Error('NF: filtro do fornecedor não confirmado após Salvar.');
        await opts.ensurePurchaseFilter();throwIfAborted(opts.signal);
      }
      if(!invoicePurchaseBrowseExposed(doc)||!invoicePurchaseOrderFilterApplied(doc,invoiceRecentRules(fields)))throw Error('NF: grade ou filtro divergente após Salvar.');
      const after=await scanInvoicePurchaseOrders(doc,fields,{...opts,recentLimit:200});
      matched=invoiceFindNewPurchaseGroup(before,after.recent,fields,expected);
      emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_POST_SAVE_SCAN','Conferência do novo pedido, sem repetir Salvar.',{attempt,matches:matched});
      if(matched&&invoicePurchaseBrowseExposed(doc))return {reset:false,closed:true,matches:matched};
      if(attempt<3)await abortableSleep(1500,opts.signal);
    }
    throw Error('NF: novo pedido não localizado de forma única após Salvar. Confira manualmente; não repita a gravação.');
  }
  async function saveInvoicePurchaseOrder(doc,fields,product,opts){
    const prior=opts.priorScan;
    if(!prior||!Array.isArray(prior.recent))throw Error('NF: histórico anterior indisponível para identificar o novo pedido.');
    const verify=()=>opts.groupItems?invoiceDraftVerifyGroup(doc,fields,opts.groupItems):invoiceDraftVerify(doc,fields,product);const initial=verify();if(!initial.ok)throw Error('NF: Salvar bloqueado: '+initial.errors.join(', '));
    if(!opts.reviewedValues||JSON.stringify(initial.values)!==JSON.stringify(opts.reviewedValues))throw Error('NF: valores mudaram depois da confirmação; Salvar bloqueado.');
    const target=invoiceDraftButton(doc,'salvar','draft');if(!target)throw Error('NF: Salvar não identificado.');
    const validate=()=>{const result=verify();if(!result.ok||JSON.stringify(result.values)!==JSON.stringify(initial.values)||invoiceDraftButton(doc,'salvar','draft')!==target)throw Error('NF: pedido alterado antes de salvar.');};
    opts.onSaveAttempt?.();emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_SAVE_ATTEMPT','Salvar autorizado; clique único.',{values:initial.values});
    const saveClickAccepted=await invoiceOrderGuardedClick(target,validate,opts);
    emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_SAVE_CLICK','Resultado do clique; confirmar efeito, nunca repetir Salvar.',{saveClickAccepted});
    opts.onStatus?.('NOTA FISCAL — aguardando o Protheus gravar e reabrir o formulário vazio…');
    let {reset,closed}=await waitInvoicePurchaseSaveOutcome(doc,opts);
    if(!reset&&!closed)throw Error('NF: formulário não zerou após Salvar. Confira manualmente; não repita o lançamento.');
    if(opts.express===true){
      // Sem consulta anterior não se pode inferir qual registro é novo na grade.
      // Exigir a confirmação de reinclusão vazia, sem novo clique em Salvar.
      if(!saveClickAccepted||!reset||!invoicePurchaseBlankDraft(doc))throw Error('NF Express: gravação não confirmada pelo formulário vazio. Confira manualmente; não repita o pedido.');
      opts.onSaveConfirmed?.();emitDiagnostic(opts.onLog,'NF_EXPRESS_PURCHASE_SAVED','Pedido gravado; formulário vazio confirmado. Número será selecionado no F6 após aprovação.',{});
      if(opts.keepBlank===true)return {reset:true,closed:false,matches:[]};
      await invoicePurchaseClickWithEffect(doc,opts,{label:'Cancelar formulário vazio',find:()=>invoiceDraftButton(doc,'cancelar','draft'),allowed:()=>invoicePurchaseBlankDraft(doc),success:()=>invoicePurchaseBrowseExposed(doc),timeout:6000});
      return {reset:true,closed:true,matches:[]};
    }
    if(opts.batchSave===true){
      if(!saveClickAccepted)throw Error('NF: clique em Salvar não confirmado; confira antes de repetir.');
      if(!reset&&closed){
        const result=await confirmInvoicePurchaseBrowseSave(doc,fields,product,prior,opts);
        if(result.closed){opts.onSaveConfirmed?.();return result;}
        reset=result.reset;closed=result.closed;
      }
      if(!reset||!invoicePurchaseBlankDraft(doc))throw Error('NF: formulário vazio não confirmado após Salvar; confira antes de repetir.');
      opts.onSaveConfirmed?.();
      if(opts.keepBlank===true)return {reset:true,closed:false};
      await invoicePurchaseClickWithEffect(doc,opts,{label:'Cancelar formulário vazio',find:()=>invoiceDraftButton(doc,'cancelar','draft'),allowed:()=>invoicePurchaseBlankDraft(doc),success:()=>invoicePurchaseBrowseExposed(doc),timeout:6000});
      return {reset:true,closed:true};
    }
    if(reset){
      opts.onStatus?.('NOTA FISCAL — pedido processado; cancelando apenas o novo formulário vazio…');
      await invoicePurchaseClickWithEffect(doc,opts,{label:'Cancelar formulário vazio',find:()=>invoiceDraftButton(doc,'cancelar','draft'),allowed:()=>invoicePurchaseBlankDraft(doc),success:()=>invoicePurchaseBrowseExposed(doc),timeout:6000});
    }
    // Nunca repetir Salvar. Somente releituras da grade, após Cancelar.
    // Excluir números vistos antes de gravar, inclusive duplicidades autorizadas.
    const before=new Set([...prior.recent,...(prior.matches||[])].map(r=>r.number));
    for(let attempt=1;attempt<=3;attempt++){
      await abortableSleep(4000,opts.signal);
      let matches=[],error=null;
      try{if(!invoicePurchaseBrowseExposed(doc))throw Error('Grade ainda não disponível.');const after=await scanInvoicePurchaseOrders(doc,fields,opts);matches=after.matches.filter(r=>!before.has(r.number));}catch(e){throwIfAborted(opts.signal);error=String(e.message||e);}
      emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_POST_SAVE_SCAN','Conferência do novo pedido, sem repetir Salvar.',{attempt,matches,error,excludedNumbers:[...before]});
      const numbers=new Set(matches.map(r=>r.number));
      if(numbers.size===1&&matches.length===1){emitDiagnostic(opts.onLog,'NF_COR_PURCHASE_SAVED','Novo pedido localizado após Salvar e retorno à grade.',{matches});return matches;}
    }
    throw Error('NF: novo pedido não localizado de forma única após 3 consultas. Confira manualmente; não repita Salvar.');
  }

  async function runInvoicePurchaseOrderNavigation(doc,opts){const source=doc||document;const {signal,onTrustedClick,onStatus,onLog}=opts;throwIfAborted(signal);if(typeof onTrustedClick!=='function')throw new Error('Clique confiável indisponível.');if(invoicePurchaseOrderReady(source))return {ok:true,alreadyOpen:true};const step=async(label,findTarget,isSuccess,timeout)=>performVerifiedAction(source,{label,findTarget,execute:target=>onTrustedClick(target),isSuccess,retryPolicy:VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,maxAttempts:1,effectTimeoutMs:timeout,processingTimeoutMs:timeout,effectPollMs:100,onStatus,onLog,signal});if(!findInvoicePurchaseOrderOption(source)){if(!await step('NF — Atualizações',findIssCorretoraUpdatesButton,d=>!!findInvoicePurchaseOrderOption(d),12000))throw new Error('Pedidos de Compra não apareceu após Atualizações.');}if(!await step('NF — Pedidos de Compra',findInvoicePurchaseOrderOption,invoicePurchaseOrderReady,35000)){emitDiagnostic(onLog,'NF_COR_PURCHASE_NAV_FAILURE','Grade ou rotina de compras não confirmada.',{option:!!findInvoicePurchaseOrderOption(source),marker:!!findInvoicePurchaseOrderMarker(source),filter:!!findIssCorretoraFilterButton(source),grids:listIssActiveNodes(source,n=>n.tagName==='WA-TGRID').map(g=>Array.from(g.shadowRoot?.querySelectorAll('thead th')||[]).map(h=>String(h.textContent||'').trim())).slice(0,5)});throw new Error('Pedidos de Compra não ficou disponível para consulta segura.');}return {ok:true};}

  async function runIssCorretoraDynamicFilter(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const purchaseMode=opts.purchaseOrders===true;
    const entryMode=opts.entryDocuments===true;
    const bankMode=opts.bankMovement===true;
    const receivablesMode=opts.receivables===true;
    const mode=entryMode?'entry':purchaseMode?'purchase':null;
    const requested=opts.invoiceFilterSets;
    if(requested!==undefined&&(!mode||!Array.isArray(requested)||!requested.length||requested.length>20||requested.some(r=>!Array.isArray(r)||!invoiceRecentRulesValid(r))||new Set(requested.map(r=>String(r[0].value))).size!==requested.length))throw Error('NF: conjunto de filtros inválido.');
    if(mode)invoiceCombinedFilters.delete(source);
    const invoicePlan=mode?buildInvoiceSupplierFilter(requested||[opts.rules]):null;
    const sets=invoicePlan?invoicePlan.sets:[opts.rules];
    const combined=sets.length>1;
    const findFilterButton=receivablesMode?findSantanderReceivablesFilterButton:(bankMode?findSantanderBankFilterButton:findIssCorretoraFilterButton);
    const filterApplied=(doc)=>combined?(!!findIssFilterBanner(doc)&&(entryMode?invoiceEntryReady(doc)&&(invoiceEntryEmpty(doc)||invoiceRecentGridMatches(invoiceEntryGrid(doc),sets[0],sets)):invoicePurchaseOrderReady(doc)&&(invoicePurchaseOrderEmpty(doc)||invoiceRecentGridMatches(invoicePurchaseOrderGrid(doc),sets[0],sets)))):entryMode?invoiceEntryFilterApplied(doc,opts.rules):purchaseMode?invoicePurchaseOrderFilterApplied(doc,opts.rules):receivablesMode?isSantanderReceivablesFilterApplied(doc,opts.rules):(bankMode?isSantanderBankFilterApplied(doc,opts.rules):isIssGridFilteredByRules(doc,opts.rules));
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const onTrustedText = typeof opts.onTrustedText === 'function' ? opts.onTrustedText : null;
    const onTrustedKey = typeof opts.onTrustedKey === 'function' ? opts.onTrustedKey : null;
    const onManualDatePause = typeof opts.onManualDatePause === 'function' ? opts.onManualDatePause : null;
    const stepDelayMs = Number.isFinite(Number(opts.stepDelayMs)) ? normalizeSoomarStepDelayMs(opts.stepDelayMs) : 0;
    let rules = invoicePlan?invoicePlan.rules:(Array.isArray(opts.rules) ? opts.rules : []);
    if (!rules.length) throw new Error('ISS Corretora: ao menos uma regra é necessária para criação dinâmica do filtro.');
    if (!onTrustedClick || !onTrustedText || (rules.some((rule) => String(rule && rule.valueType || '').toLowerCase() === 'date') && !onTrustedKey)) throw new Error('ISS Corretora: interação confiável não foi disponibilizada para criar o filtro.');

    let conditionCaptions = rules.map(formatIssFilterConditionCaption);
    if (conditionCaptions.some((caption) => !caption)) throw new Error('ISS Corretora: regra de filtro inválida.');
    const rootFilterName = String(opts.filterName || ('POS AUTO ISS ' + Date.now())).trim();
    let filterName=rootFilterName;
    const names=[];
    if (!filterName) throw new Error('ISS Corretora: nome automático do filtro inválido.');

    const trustedClick = async (target, validate) => {
      const ready = await waitForStableCondition(() => isIssControlReady(target), 5000, 60, 180, signal);
      if (!ready) return false;
      if (typeof validate === 'function') validate();
      const guard = typeof validate === 'function' ? armIssClickValidation(target, validate) : null;
      try {
        const sent = !!(await Promise.resolve(onTrustedClick(target)));
        if (guard && guard.error()) throw guard.error();
        return sent;
      } finally {
        if (guard) guard.release();
      }
    };

    onStatus(entryMode?'NF — aguardando Documento de Entrada carregar...':purchaseMode?'NF — aguardando Pedidos de Compra carregar...':'ISS CORRETORA — aguardando Contas a Pagar carregar...');
    const accountsPayableReady=entryMode?await waitForCondition(()=>invoiceEntryReady(source),60000,100,signal):purchaseMode?await waitForCondition(()=>invoicePurchaseOrderReady(source),60000,100,signal):(bankMode||receivablesMode)
      ? await waitForCondition(()=>receivablesMode
          ? getSantanderReceivablesNavigationReadiness(source).ready
          : (!!findSantanderBankGrid(source)||isSantanderBankBrowseEmpty(source))&&!!findFilterButton(source),60000,100,signal)
      : await waitForIssCorretoraAccountsPayableReady(source, { signal, timeoutMs:60000, pollMs:100 });
    if ((entryMode||purchaseMode||bankMode||receivablesMode) ? !accountsPayableReady : !accountsPayableReady.ready) {
      if(entryMode)throw new Error('Documento de Entrada: grade ou Filtrar não disponível.');
      if(purchaseMode)throw new Error('Pedidos de Compra: grade ou Filtrar não disponível.');
      if(bankMode||receivablesMode)throw new Error('Santander COR: grade ou Filtrar não ficou disponível.');
      emitDiagnostic(onLog, 'ISS_CORRETORA_ACCOUNTS_PAYABLE_NOT_READY', 'Contas a Pagar não concluiu a prontidão semântica dentro da trava de segurança.', accountsPayableReady);
      throw new Error(
        'ISS Corretora: Contas a Pagar não ficou pronta ' +
        '(tela=' + (accountsPayableReady.screenReady ? 'sim' : 'não') +
        ', grade=' + (accountsPayableReady.gridReady ? 'sim' : 'não') +
        ', Filtrar=' + (accountsPayableReady.filterReady ? 'sim' : 'não') + ').'
      );
    }
    emitDiagnostic(onLog, bankMode?'SANTANDER_BANK_FILTER_SCREEN_READY':'ISS_CORRETORA_ACCOUNTS_PAYABLE_READY',
      'Rotina e grade ficaram prontas antes do filtro.', accountsPayableReady);

    if (findIssFilterBanner(source)) {
      onStatus('ISS CORRETORA — removendo filtros anteriores do browse...');
      const cleared = await performVerifiedAction(source, {
        label: 'ISS Corretora — Remover filtros anteriores',
        findTarget: findIssCorretoraRemoveAppliedFiltersButton,
        execute: trustedClick,
        isSuccess: (currentDoc) => !findIssFilterBanner(currentDoc),
        inspectRetryState: (currentDoc) => {
          if (!findIssFilterBanner(currentDoc)) return { state: 'success', reason: 'banner removido' };
          if (findIssCorretoraRemoveAppliedFiltersButton(currentDoc)) return { state: 'previous', reason: 'banner e Remover continuam disponíveis' };
          return { state: 'processing', reason: 'banner permanece, botão Remover está em transição' };
        },
        retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
        maxAttempts: 2,
        effectTimeoutMs: 10000,
        processingTimeoutMs: 10000,
        effectPollMs: 100,
        onStatus,
        onLog,
        signal
      });
      if (!cleared) throw new Error('ISS Corretora: o Protheus não confirmou a remoção dos filtros anteriores.');
    }

    onStatus('ISS CORRETORA — abrindo gerenciador de filtros...');
    const managerCondition = (currentDoc) => !!findIssFilterManagerMarker(currentDoc) && !!findIssFilterManagerCreateButton(currentDoc);
    const managerReady = await performVerifiedAction(source, {
      label: 'ISS Corretora — Abrir Gerenciador de Filtros',
      findTarget: findFilterButton,
      execute: trustedClick,
      isSuccess: managerCondition,
      inspectRetryState: (currentDoc) => {
        if (managerCondition(currentDoc)) return { state: 'success', reason: 'Gerenciador de Filtros visível' };
        if (findIssFilterManagerMarker(currentDoc)) return { state: 'processing', reason: 'Gerenciador apareceu parcialmente' };
        if (findFilterButton(currentDoc)) return { state: 'previous', reason: 'Filtrar continua disponível e o gerenciador não apareceu' };
        return { state: 'processing', reason: 'Filtrar saiu de cena e o gerenciador ainda está carregando' };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 5000,
      processingTimeoutMs: 8000,
      effectPollMs: 100,
      retryDelayMs: 250,
      onStatus,
      onLog,
      signal
    });
    if (!managerReady) throw new Error('ISS Corretora: Gerenciador de Filtros não ficou disponível após retry seguro.');

    const selectSaved=async(name)=>{
      const selected=()=>findIssSavedFilterCheckbox(source,name);
      const ok=await performVerifiedAction(source,{
        label:'NF — Selecionar filtro '+name,findTarget:()=>selected(),
        execute:target=>activateIssSavedFilterCheckbox(target,{onTrustedClick:trustedClick,onLog}),
        isSuccess:()=>!!selected()&&isIssCheckboxChecked(selected()),
        retryPolicy:VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,maxAttempts:2,effectTimeoutMs:2000,processingTimeoutMs:1500,effectPollMs:100,successStabilityMs:150,onStatus,onLog,signal
      });
      if(!ok||!selected()||!isIssCheckboxChecked(selected()))throw Error('NF: seleção do filtro não confirmada.');
    };
    conditionCaptions=rules.map(formatIssFilterConditionCaption);
    const expressionTokens=[];
    if(conditionCaptions.some(x=>!x))throw Error('NF: regra inválida.');
    filterName=rootFilterName;
    if(invoicePlan)emitDiagnostic(onLog,'NF_SUPPLIER_FILTER_PLAN','Filtro único: fornecedores unidos por OU, agrupados antes da data.',{mode,suppliers:invoicePlan.suppliers,date:invoicePlan.date,conditions:conditionCaptions});
    onStatus('ISS CORRETORA — criando filtro pelo código...');
    const createCondition = (currentDoc) => {
      return !!findIssFilterNameControl(currentDoc) && !!findIssFilterFieldControl(currentDoc) && !!findIssFilterOperatorControl(currentDoc) &&
        !!findIssFilterExpressionControl(currentDoc) && !!findIssFilterAddButton(currentDoc) && !!findIssFilterSaveButton(currentDoc);
    };
    const createReady = await performVerifiedAction(source, {
      label: 'ISS Corretora — Abrir Criar Filtro',
      findTarget: findIssFilterManagerCreateButton,
      execute: trustedClick,
      isSuccess: createCondition,
      inspectRetryState: (currentDoc) => {
        if (createCondition(currentDoc)) return { state: 'success', reason: 'construtor completo' };
        if (findIssFilterCreateDialogMarker(currentDoc) || findIssFilterNameControl(currentDoc) || findIssFilterFieldControl(currentDoc)) {
          return { state: 'processing', reason: 'construtor apareceu parcialmente' };
        }
        if (findIssFilterManagerMarker(currentDoc) && findIssFilterManagerCreateButton(currentDoc)) {
          return { state: 'previous', reason: 'Gerenciador continua íntegro e Criar Filtro permanece disponível' };
        }
        return { state: 'processing', reason: 'transição entre gerenciador e construtor' };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 5000,
      processingTimeoutMs: 8000,
      effectPollMs: 80,
      retryDelayMs: 250,
      onStatus,
      onLog,
      signal
    });
    if (!createReady) throw new Error('ISS Corretora: construtor Criar Filtro não ficou pronto após retry seguro.');

    const nameReady = await performVerifiedAction(source, {
      label: 'ISS Corretora — Preencher nome do filtro',
      findTarget: findIssFilterNameControl,
      execute: (control) => dispatchIssFilterTextControl(control, filterName, { signal, onTrustedClick, onTrustedText, onLog, resolveControl: () => findIssFilterNameControl(source) }),
      isSuccess: (currentDoc) => readIssFilterTextControl(findIssFilterNameControl(currentDoc)) === filterName,
      inspectRetryState: (currentDoc) => {
        const control = findIssFilterNameControl(currentDoc);
        if (!control) return { state: 'processing', reason: 'controle do nome foi recriado/está indisponível' };
        const value = readIssFilterTextControl(control);
        if (value === filterName) return { state: 'success', reason: 'nome confirmado' };
        if (value === '') return { state: 'previous', reason: 'campo continua vazio' };
        return { state: 'ambiguous', reason: 'campo contém valor inesperado: ' + value };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 2500,
      processingTimeoutMs: 2500,
      effectPollMs: 60,
      onStatus,
      onLog,
      signal
    });
    if (!nameReady) throw new Error('ISS Corretora: não foi possível preencher e confirmar o nome automático do filtro.');

    for (let ruleIndex = 0; ruleIndex < rules.length; ruleIndex += 1) {
      if (stepDelayMs) await abortableSleep(stepDelayMs, signal);
      const rule = rules[ruleIndex];
      let conditionCaption = conditionCaptions[ruleIndex];

      const before=rule.invoiceTokensBefore||(ruleIndex?['e']:[]);
      for(const token of before){
        const expected=[...expressionTokens,token];
        const joinedReady=await performVerifiedAction(source,{
          label:'Filtro — inserir '+token,
          findTarget:d=>findIssFilterLogicalConnectorButton(d,token),
          execute:target=>trustedClick(target,()=>{if(!issFilterTokensEqual(readIssFilterExpressionTokens(source),expressionTokens))throw Error('NF: expressão alterada antes do operador '+token+'.');}),
          isSuccess:d=>issFilterTokensEqual(readIssFilterExpressionTokens(d),expected),
          retryPolicy:VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,maxAttempts:1,
          effectTimeoutMs:4000,processingTimeoutMs:4000,effectPollMs:80,onStatus,onLog,signal
        });
        if(!joinedReady)throw Error('NF: operador '+token+' não confirmado; filtro não será salvo.');
        expressionTokens.push(token);
        emitDiagnostic(onLog,'ISS_FILTER_LOGIC_READY','Operador ou parêntese confirmado na expressão.',{filterName,ruleIndex,token,tokens:[...expressionTokens]});
      }

      if(rule.invoiceRecentDate===true&&(purchaseMode||entryMode)){
        const chooseLabel=(control,predicate)=>{const select=getIssFilterNativeSelect(control);const matches=[...(select?.options||[])].filter(o=>!o.disabled&&predicate(getIssOptionText(o)));return matches.length===1?getIssOptionText(matches[0]):'';};
        const field=chooseLabel(findIssFilterFieldControl(source),v=>invoiceDateFieldAliases.includes(invoiceOrderNorm(v)));
        if(!field){emitDiagnostic(onLog,'NF_COR_DATE_FILTER_UNRESOLVED','Campo emissão não identificado.',{options:[...(getIssFilterNativeSelect(findIssFilterFieldControl(source))?.options||[])].map(getIssOptionText)});throw Error('NF: campo de emissão do filtro não identificado.');}
        rule.field=field;
      }
      const fieldReady = await performVerifiedAction(source, {
        label: 'ISS Corretora — Selecionar campo ' + String(rule.field || ''),
        findTarget: findIssFilterFieldControl,
        execute: (control) => setIssFilterComboboxByText(control, rule.field),
        isSuccess: (currentDoc) => normalizeText(readIssFilterComboboxText(findIssFilterFieldControl(currentDoc))) === normalizeText(rule.field),
        inspectRetryState: (currentDoc) => {
          const control = findIssFilterFieldControl(currentDoc);
          if (!control) return { state: 'processing', reason: 'combobox Campo indisponível durante atualização' };
          return normalizeText(readIssFilterComboboxText(control)) === normalizeText(rule.field)
            ? { state: 'success', reason: 'campo confirmado' }
            : { state: 'previous', reason: 'campo ainda não corresponde ao esperado' };
        },
        retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
        maxAttempts: 2,
        effectTimeoutMs: 1500,
        processingTimeoutMs: 1200,
        effectPollMs: 60,
        onStatus,
        onLog,
        signal
      });
      if (!fieldReady) throw new Error('ISS Corretora: campo do filtro não pôde ser selecionado semanticamente: ' + String(rule.field || ''));

      if (stepDelayMs) await abortableSleep(stepDelayMs, signal);
      if(rule.invoiceRecentDate===true&&(purchaseMode||entryMode)){
        const labels=()=>[...(getIssFilterNativeSelect(findIssFilterOperatorControl(source))?.options||[])].filter(o=>!o.disabled).map(getIssOptionText);
        let matched=[];await waitForCondition(()=>{matched=labels().filter(invoiceDateOperatorMatches);return matched.length===1;},3000,100,signal);
        if(matched.length!==1){emitDiagnostic(onLog,'NF_COR_DATE_FILTER_UNRESOLVED','Operador de data não identificado.',{options:labels()});throw Error('NF: operador maior ou igual não identificado.');}
        rule.operator=matched[0];conditionCaption=formatIssFilterConditionCaption(rule);conditionCaptions[ruleIndex]=conditionCaption;
        emitDiagnostic(onLog,'NF_COR_DATE_FILTER','Filtro de emissão dos últimos quatro meses.',{field:rule.field,operator:rule.operator,value:rule.value});
      }
      const operatorReady = await performVerifiedAction(source, {
        label: 'ISS Corretora — Selecionar operador ' + String(rule.operator || ''),
        findTarget: findIssFilterOperatorControl,
        execute: (control) => setIssFilterComboboxByText(control, rule.operator),
        isSuccess: (currentDoc) => normalizeText(readIssFilterComboboxText(findIssFilterOperatorControl(currentDoc))) === normalizeText(rule.operator),
        inspectRetryState: (currentDoc) => {
          const control = findIssFilterOperatorControl(currentDoc);
          if (!control) return { state: 'processing', reason: 'combobox Operador indisponível durante atualização' };
          return normalizeText(readIssFilterComboboxText(control)) === normalizeText(rule.operator)
            ? { state: 'success', reason: 'operador confirmado' }
            : { state: 'previous', reason: 'operador ainda não corresponde ao esperado' };
        },
        retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
        maxAttempts: 2,
        effectTimeoutMs: 1500,
        processingTimeoutMs: 1200,
        effectPollMs: 60,
        onStatus,
        onLog,
        signal
      });
      if (!operatorReady) throw new Error('ISS Corretora: operador do filtro não pôde ser selecionado semanticamente: ' + String(rule.operator || ''));

      if (stepDelayMs) await abortableSleep(stepDelayMs, signal);
      let expectedExpression = String(rule.value == null ? '' : rule.value);
      const isDateRule = String(rule.valueType || '').toLowerCase() === 'date';

      if (isDateRule && onManualDatePause) {
        const manualControl = await waitForIssInputReady(findIssFilterExpressionControl(source), {
          signal,
          resolveControl: () => findIssFilterExpressionControl(source)
        }, 'mask');
        if (!manualControl) throw new Error('ISS Corretora: o campo de data não ficou disponível para a pausa manual.');

        // A pausa manual não pode falhar só porque o Protheus recusou/moveu o foco.
        // Tentamos posicionar o cursor localmente apenas como conveniência; se não der,
        // o usuário ainda pode clicar no campo normalmente e informar a data.
        const focused = focusIssFilterTextControl(manualControl, { selectAll: true });
        if (!focused) {
          emitDiagnostic(onLog, 'ISS_CORRETORA_DATE_MANUAL_FOCUS_OPTIONAL', 'Campo Vencto Real ficou disponível, mas o foco automático não foi confirmado; a pausa seguirá para permitir clique manual.', {
            ruleIndex,
            field: String(rule.field || ''),
            target: describeActionTarget(manualControl)
          });
        }

        onStatus('ISS CORRETORA — PAUSADO: ajuste manualmente o Vencto Real e clique em Continuar.');
        emitDiagnostic(onLog, 'ISS_CORRETORA_DATE_MANUAL_PAUSE', 'Rotina pausada antes de preencher Vencto Real; aguardando ajuste manual do usuário.', {
          ruleIndex,
          field: String(rule.field || ''),
          suggestedValue: expectedExpression
        });
        await Promise.resolve(onManualDatePause({
          field: String(rule.field || ''),
          suggestedValue: expectedExpression,
          ruleIndex
        }));
        throwIfAborted(signal);
        await abortableSleep(250, signal);

        const currentControl = findIssFilterExpressionControl(source);
        const manualValue = readIssFilterTextControl(currentControl).trim();
        const dateMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(manualValue);
        let validManualDate = false;
        if (dateMatch) {
          const day = Number(dateMatch[1]);
          const month = Number(dateMatch[2]);
          const year = Number(dateMatch[3]);
          const parsed = new Date(year, month - 1, day);
          validManualDate = parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
        }
        if (!validManualDate) {
          throw new Error('ISS Corretora: informe manualmente uma data válida no Vencto Real no formato DD/MM/AAAA antes de clicar em Continuar.');
        }

        rule.value = manualValue;
        expectedExpression = manualValue;
        conditionCaption = formatIssFilterConditionCaption(rule);
        conditionCaptions[ruleIndex] = conditionCaption;
        emitDiagnostic(onLog, 'ISS_CORRETORA_DATE_MANUAL_RESUME', 'Pausa manual concluída; Vencto Real informado pelo usuário será usado no restante do filtro.', {
          ruleIndex,
          field: String(rule.field || ''),
          value: manualValue,
          conditionCaption
        });
      }

      const expressionReady = await performVerifiedAction(source, {
        label: 'ISS Corretora — Preencher expressão do filtro',
        findTarget: findIssFilterExpressionControl,
        execute: (control) => isDateRule
          ? dispatchIssFilterDateControl(control, expectedExpression, { signal, onTrustedClick, onTrustedKey, onLog, resolveControl: () => findIssFilterExpressionControl(source) })
          : dispatchIssFilterTextControl(control, expectedExpression, { signal, onTrustedClick, onTrustedText, onLog, resolveControl: () => findIssFilterExpressionControl(source) }),
        isSuccess: (currentDoc) => readIssFilterTextControl(findIssFilterExpressionControl(currentDoc)) === expectedExpression,
        inspectRetryState: (currentDoc) => {
          const control = findIssFilterExpressionControl(currentDoc);
          if (!control) return { state: 'processing', reason: 'controle Expressão foi recriado/está indisponível' };
          const value = readIssFilterTextControl(control);
          if (value === expectedExpression) return { state: 'success', reason: 'expressão confirmada' };
          if (value === '' || (String(rule.valueType || '').toLowerCase() === 'date' && /^\/\s*\/$/.test(value.replace(/\s+/g, '')))) {
            return { state: 'previous', reason: 'Expressão continua vazia' };
          }
          return { state: 'ambiguous', reason: 'Expressão contém valor inesperado: ' + value };
        },
        retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
        maxAttempts: 2,
        effectTimeoutMs: 2500,
        processingTimeoutMs: 2500,
        effectPollMs: 60,
        onStatus,
        onLog,
        signal
      });
      if (!expressionReady) throw new Error('ISS Corretora: não foi possível preencher e confirmar a expressão do filtro.');

      const conditionReady = await performVerifiedAction(source, {
        label: 'ISS Corretora — Adicionar condição',
        findTarget: findIssFilterAddButton,
        execute: (target) => trustedClick(target, () => {
          if (readIssFilterTextControl(findIssFilterNameControl(source)) !== filterName ||
              readIssFilterTextControl(findIssFilterExpressionControl(source)) !== expectedExpression ||
              normalizeText(readIssFilterComboboxText(findIssFilterFieldControl(source))) !== normalizeText(rule.field) ||
              normalizeText(readIssFilterComboboxText(findIssFilterOperatorControl(source))) !== normalizeText(rule.operator) ||
              !issFilterTokensEqual(readIssFilterExpressionTokens(source),expressionTokens)) {
            throw new Error('ISS Corretora: nome, campo, operador ou expressão mudou antes de Adicionar. Nenhuma condição foi adicionada.');
          }
        }),
        isSuccess: (currentDoc) => !!findIssFilterConditionButton(currentDoc, conditionCaption)&&issFilterTokensEqual(readIssFilterExpressionTokens(currentDoc),[...expressionTokens,conditionCaption]),
        inspectRetryState: (currentDoc) => {
          if (findIssFilterConditionButton(currentDoc, conditionCaption)&&issFilterTokensEqual(readIssFilterExpressionTokens(currentDoc),[...expressionTokens,conditionCaption])) return { state: 'success', reason: 'chip e sequência confirmados' };
          if (findIssFilterCreateDialog(currentDoc) && findIssFilterAddButton(currentDoc)) return { state: 'processing', reason: 'construtor continua aberto após Adicionar' };
          return { state: 'ambiguous', reason: 'estado após Adicionar não é conclusivo' };
        },
        retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,
        maxAttempts: 2,
        effectTimeoutMs: 6000,
        processingTimeoutMs: 6000,
        effectPollMs: 80,
        onStatus,
        onLog,
        signal
      });
      if (!conditionReady) throw new Error('ISS Corretora: a condição criada não foi confirmada pelo Protheus: ' + conditionCaption);
      expressionTokens.push(conditionCaption);

      emitDiagnostic(onLog, 'ISS_CORRETORA_FILTER_RULE_READY', 'Condição do filtro criada pelo Protheus.', {
        filterName, ruleIndex, field: String(rule.field || ''), operator: String(rule.operator || ''), value: expectedExpression, valueType: String(rule.valueType || ''), conditionCaption
      });
    }

    const savedReady = await performVerifiedAction(source, {
      label: 'ISS Corretora — Salvar filtro',
      findTarget: findIssFilterSaveButton,
      execute: (target) => trustedClick(target, () => {
        const actualName = readIssFilterTextControl(findIssFilterNameControl(source));
        const complete = isIssFilterExpressionComplete(source, conditionCaptions,expressionTokens);
        if (actualName !== filterName || !complete) {
          emitDiagnostic(onLog, 'ISS_FILTER_INTEGRITY_BLOCKED', 'Salvar bloqueado: nome ou condições do filtro divergiram.', { expectedName: filterName, actualName, complete,expectedTokens:expressionTokens,actualTokens:readIssFilterExpressionTokens(source) });
          throw new Error('ISS Corretora: filtro alterado durante a criação. Salvar bloqueado para evitar gravar nome/condições incorretos.');
        }
      }),
      isSuccess: (currentDoc) => !findIssFilterCreateDialog(currentDoc) && !!findIssFilterManagerMarker(currentDoc) && !!findIssSavedFilterCheckbox(currentDoc, filterName),
      inspectRetryState: (currentDoc) => {
        if (!findIssFilterCreateDialog(currentDoc) && findIssFilterManagerMarker(currentDoc) && findIssSavedFilterCheckbox(currentDoc, filterName)) {
          return { state: 'success', reason: 'filtro salvo no gerenciador' };
        }
        if (findIssFilterCreateDialog(currentDoc)) return { state: 'processing', reason: 'diálogo de criação ainda está aberto' };
        if (findIssFilterManagerMarker(currentDoc)) return { state: 'processing', reason: 'gerenciador voltou, aguardando filtro salvo aparecer' };
        return { state: 'ambiguous', reason: 'estado após Salvar não é conclusivo' };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 10000,
      processingTimeoutMs: 10000,
      effectPollMs: 80,
      onStatus,
      onLog,
      signal
    });
    if (!savedReady) throw new Error('ISS Corretora: filtro automático não apareceu no Gerenciador de Filtros após Salvar; o clique não foi repetido cegamente.');

    let filterSelectionObserved = false;
    const selectionReady = await performVerifiedAction(source, {
      label: 'ISS Corretora — Selecionar filtro salvo',
      findTarget: (currentDoc) => findIssSavedFilterCheckbox(currentDoc, filterName),
      execute: async (target) => {
        const before = isIssCheckboxChecked(target);
        const strategy = 'trusted-indicator';
        const executed = await activateIssSavedFilterCheckbox(target, { onTrustedClick: trustedClick, onLog });
        const after = isIssCheckboxChecked(target);
        if (after) filterSelectionObserved = true;
        emitDiagnostic(onLog, 'ISS_CORRETORA_FILTER_SELECTION_STATE', 'Tentativa de seleção enviada; Aplicar só será liberado depois que o checkbox estiver realmente marcado.', {
          strategy,
          before,
          after,
          executed,
          filterSelectionObserved,
          validationDeferredToApply: false,
          target: describeActionTarget(target)
        });
        return executed;
      },
      isSuccess: (currentDoc) => {
        const saved = findIssSavedFilterCheckbox(currentDoc, filterName);
        const checked = !!saved && isIssCheckboxChecked(saved);
        if (checked) filterSelectionObserved = true;
        return checked;
      },
      inspectRetryState: (currentDoc) => {
        const saved = findIssSavedFilterCheckbox(currentDoc, filterName);
        if (saved && isIssCheckboxChecked(saved)) return { state: 'success', reason: 'checkbox do filtro confirmado como marcado' };
        if (findIssFilterManagerMarker(currentDoc) && findIssFilterApplyButton(currentDoc) && saved) {
          return { state: 'processing', reason: 'checkbox ainda desmarcado; aguardando confirmação sem repetir um clique já enviado' };
        }
        return { state: 'processing', reason: 'gerenciador está atualizando a seleção do filtro' };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 1500,
      processingTimeoutMs: 1200,
      effectPollMs: 40,
      retryDelayMs: 120,
      successStabilityMs: 120,
      onStatus,
      onLog,
      signal
    });
    if (!selectionReady || !filterSelectionObserved) {
      throw new Error('ISS Corretora: o filtro automático foi salvo, mas o checkbox não ficou marcado; Aplicar não será acionado sem seleção confirmada.');
    }

    names.push(filterName);
    // Saving a later filter can rebuild the manager. Recheck every selection.
    function checkedManagerFilters(){
      let scope=findIssFilterManagerMarker(source);
      while(scope&&!['WA-DIALOG','WA-WINDOW'].includes(scope.tagName))scope=getComposedParentForState(scope);
      if(!scope||!findIssFilterManagerMarker(source)||findIssFilterCreateDialog(source))throw Error('NF: gerenciador de filtros não identificado.');
      const all=new Set(collectRoots(scope).flatMap(root=>[...root.querySelectorAll('wa-checkbox')]).filter(isElementActive));
      return [...all].filter(isIssCheckboxChecked);
    }
    function selectionsExact(){
      if(!mode)return true;
      const wanted=names.map(name=>findIssSavedFilterCheckbox(source,name));
      if(wanted.some(n=>!n)||new Set(wanted).size!==names.length)return false;
      const marked=checkedManagerFilters();
      return marked.length===wanted.length&&wanted.every(n=>marked.includes(n));
    }
    if(mode){
      // Um único filtro por operação. Seleções antigas em conjunto fariam E
      // entre fornecedores distintos e esconderiam os documentos já gravados.
      for(const old of checkedManagerFilters()){
        if(old===findIssSavedFilterCheckbox(source,filterName))continue;
        const name=old.getAttribute('caption');
        const resolve=()=>findIssSavedFilterCheckbox(source,name);
        const target=resolve();if(!name||!target)throw Error('NF: filtro anterior não identificado para desmarcar.');
        if(!isIssCheckboxChecked(target))continue;
        await trustedClick(target,()=>{if(resolve()!==target||!isIssCheckboxChecked(target))throw Error('NF: seleção anterior mudou antes de desmarcar.');});
        if(!await waitForCondition(()=>!!resolve()&&!isIssCheckboxChecked(resolve()),4000,100,signal))throw Error('NF: filtro anterior permaneceu marcado; Aplicar bloqueado.');
      }
      await selectSaved(filterName);
      if(!selectionsExact())throw Error('NF: deve haver somente o filtro recém-criado marcado.');
    }
    onStatus('ISS CORRETORA — aplicando filtro criado pelo código...');
    const applied = await performVerifiedAction(source, {
      label: 'ISS Corretora — Aplicar filtros selecionados',
      findTarget: findIssFilterApplyButton,
      execute: target=>trustedClick(target,()=>{if(!selectionsExact())throw Error('NF: seleção de filtros mudou antes de Aplicar.');}),
      isSuccess: (currentDoc) => !!findIssFilterBanner(currentDoc) && filterApplied(currentDoc),
      inspectRetryState: (currentDoc) => {
        if (findIssFilterBanner(currentDoc) && filterApplied(currentDoc)) {
          return { state: 'success', reason: 'banner e grade confirmados' };
        }
        if (findIssFilterBanner(currentDoc)) return { state: 'processing', reason: 'banner apareceu; grade ainda está atualizando' };
        const saved = findIssSavedFilterCheckbox(currentDoc, filterName);
        if (findIssFilterManagerMarker(currentDoc) && findIssFilterApplyButton(currentDoc) && saved) {
          return { state: 'previous', reason: 'gerenciador ainda está aberto após Apply; é seguro repetir apenas o Apply sem tocar novamente na seleção' };
        }
        return { state: 'processing', reason: 'gerenciador fechou e o browse ainda está aplicando o filtro' };
      },
      retryPolicy: VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY,
      maxAttempts: 2,
      effectTimeoutMs: 12000,
      processingTimeoutMs: 20000,
      effectPollMs: 100,
      retryDelayMs: 300,
      successStabilityMs: (purchaseMode||entryMode)?800:receivablesMode ? 300 : 0,
      onStatus,
      onLog,
      signal
    });
    if (!applied) throw new Error('ISS Corretora: o filtro não foi confirmado pelo banner e pela grade após retry seguro.');
    if(combined){
      invoiceCombinedFilters.set(source,{mode,sets:sets.map(r=>r.map(q=>({...q}))),banner:findIssFilterBanner(source),button:findIssCorretoraFilterButton(source)});
      emitDiagnostic(onLog,'NF_BATCH_FILTERS_APPLIED','Filtro único do lote aplicado com fornecedores em OU e data em E.',{names,suppliers:sets.map(r=>r[0].value),date:invoicePlan.date,tokens:expressionTokens});
    }
    if (bankMode && isSantanderBankEmptyFilterState(source)) {
      emitDiagnostic(onLog, 'SANTANDER_BANK_FILTER_EMPTY_CONFIRMED',
        'Movimento Bancario: filtro aplicado com zero registros; a conferencia continuara sem grade.',
        {filterName, conditionCaptions, renderedRows:0});
    }
    if (receivablesMode && isSantanderReceivablesEmptyFilterState(source)) {
      emitDiagnostic(onLog, 'SANTANDER_RECEIVABLES_FILTER_EMPTY_CONFIRMED',
        'Filtro aplicado no Ctas a Receber e Protheus confirmou zero registros; a conferencia prosseguira com grade vazia.',
        {filterName, conditionCaptions, renderedRows:0});
    }

    const values = entryMode?invoiceEntrySupplierValues(source):purchaseMode?invoicePurchaseOrderSupplierValues(source):receivablesMode
      ? readSantanderReceivablesGridPage(source).map((row)=>row.date)
      : getIssGridColumnValues(source,bankMode?'DT Movimen':'Natureza');
    emitDiagnostic(onLog, 'ISS_CORRETORA_FILTER_APPLIED', 'Filtro dinâmico criado e aplicado; grade validada em todas as regras.', {
      filterName, conditionCaptions, expressionTokens, renderedRows: values.length, rules: rules.map((rule) => ({ field: String(rule.field || ''), operator: String(rule.operator || ''), value: String(rule.value == null ? '' : rule.value), valueType: String(rule.valueType || '') }))
    });
    onStatus('ISS CORRETORA — filtro aplicado e validado (' + values.length + ' linha(s) visíveis).');
    return { ok: true, filterName, filterNames:names, expressionTokens, conditionCaption: conditionCaptions[0], conditionCaptions, renderedRows: values.length };
  }

  // 5.20.10 - Preparo, confirmacao, impressao e salvamento mensal.
  // O preparo isolado nao imprime; a segunda etapa confirma OK e Imprimir.
  function normalizeMonthlyStatementLabel(value) {
    return String(value == null ? '' : value)
      .replace(/<[^>]*>/g, '').replace(/\u00a0/g, ' ').replace(/^[\s•·-]+/, '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function getMonthlyStatementPreviousPeriod(referenceDate, environment) {
    const env = String(environment || '').toLowerCase();
    if (!['administradora', 'corretora'].includes(env))
      throw new Error('Extrato Bancario: ambiente ADM/COR nao identificado.');
    const current = referenceDate instanceof Date ? new Date(referenceDate.getTime()) : new Date();
    if (!Number.isFinite(current.getTime())) throw new Error('Extrato Bancario: data local invalida.');
    const first = new Date(current.getFullYear(), current.getMonth() - 1, 1, 12);
    const last = new Date(current.getFullYear(), current.getMonth(), 0, 12);
    const br = date => String(date.getDate()).padStart(2,'0')+'/'+String(date.getMonth()+1).padStart(2,'0')+'/'+date.getFullYear();
    const bank = env === 'administradora'
      ? { bank:'033',agency:'3409',account:'13065321' }
      : { bank:'033',agency:'4268',account:'13005212' };
    return { environment:env, ...bank, from:br(first), to:br(last), currency:'1',
      month:String(first.getMonth()+1).padStart(2,'0')+'/'+first.getFullYear() };
  }

  function monthlyStatementCandidates(source, selector) {
    const seen=new Set(), found=[];
    for (const root of collectRoots(source || document)) {
      let nodes=[];
      try { nodes=Array.from(root.querySelectorAll(selector)); } catch (_) {}
      for(const node of nodes){
        if (!seen.has(node) && isElementActive(node) && !isControlLocked(node)) {
          seen.add(node); found.push(node);
        }
      }
    }
    return found;
  }

  function monthlyStatementCaption(node) {
    if(!node) return '';
    const parts=[node.getAttribute&&node.getAttribute('caption'),node.getAttribute&&node.getAttribute('title')];
    try { parts.push(node.innerText,node.textContent); } catch (_) {}
    return parts.map(normalizeMonthlyStatementLabel).find(Boolean)||'';
  }

  function findMonthlyStatementModuleToggle(source) {
    const buttons=monthlyStatementCandidates(source,'wa-button[data-advpl="tbutton"],wa-button')
      .filter(x=>normalizeMonthlyStatementLabel(x.getAttribute('caption'))==='trocar modulo');
    return buttons.length===1?buttons[0]:null;
  }

  function getMonthlyStatementSearchButton(control) {
    if(!control||String(control.tagName||'').toUpperCase()!=='WA-TEXT-INPUT')return null;
    // O campo cGet tem o botão real como filho do LIGHT DOM; o input fica
    // no Shadow DOM. O placeholder muda para vazio após uma pesquisa.
    const matches=[];
    const add=(node)=>{
      if(!node||matches.includes(node)||isControlLocked(node))return;
      if(String(node.tagName||'').toLowerCase()!=='button')return;
      if(!String(node.className||node.getAttribute?.('class')||'').split(/\s+/).includes('button-image'))return;
      if(!/fwskin_icon_lookup/i.test(String(node.getAttribute?.('style')||'')))return;
      // Para o filho direto do cGet, não depender de getComputedStyle herdado:
      // o botão pode estar no slot e ainda receber cliques normalmente.
      const rect=node.getBoundingClientRect?.();
      if(rect&&(rect.width<=0||rect.height<=0))return;
      matches.push(node);
    };
    for(const root of [control,control.shadowRoot]){
      if(!root||typeof root.querySelectorAll!=='function')continue;
      for(const node of Array.from(root.querySelectorAll('button.button-image')))add(node);
    }
    return matches.length===1?matches[0]:null;
  }

  function findMonthlyStatementSearchControl(source) {
    const controls=monthlyStatementCandidates(source,'wa-text-input').filter(node=>{
      const inner=node.shadowRoot?.querySelector('input:not([disabled])');
      return !!inner&&String(node.getAttribute('type')||'').toLowerCase()!=='date';
    });
    // Identidade estável fornecida pelo Protheus. O placeholder pode ser "".
    const cGet=controls.filter(node=>node.getAttribute('name')==='cGet');
    if(cGet.length===1)return cGet[0];
    const semantic=controls.filter(node=>/pesquis|buscar|procura|search|localiz/i.test(
      [node.getAttribute('name'),node.getAttribute('title'),node.getAttribute('placeholder'),
       node.getAttribute('aria-label'),node.shadowRoot?.querySelector('input')?.getAttribute('placeholder')].join(' ')));
    const withLookup=controls.filter(node=>!!getMonthlyStatementSearchButton(node));
    const combined=withLookup.filter(node=>semantic.includes(node));
    if(combined.length===1)return combined[0];
    if(withLookup.length===1)return withLookup[0];
    return semantic.length===1?semantic[0]:null;
  }

  function findMonthlyStatementModuleItem(source, environment) {
    const categories=monthlyStatementCandidates(source,'wa-menu-item[data-advpl="tmenuitem"],wa-menu-item');
    const caption=node=>monthlyStatementCaption(node).replace(/\s*\(\d+\)$/,'');
    // A categoria da PESQUISA e "Administradora de Beneficios (1)" mesmo no
    // site COR (confirmado na gravacao manual). Ela nao identifica a empresa
    // logada; o endereco do Protheus ja determinou ADM/COR anteriormente.
    const adm=categories.filter(node=>caption(node)==='administradora de beneficios');
    const cor=categories.filter(node=>caption(node)==='corretora de seguros');
    if(environment==='administradora')return adm.length===1?adm[0]:null;
    if(environment==='corretora'){
      if(adm.length===1)return adm[0];
      return cor.length===1?cor[0]:null;
    }
    return null;
  }

  function findMonthlyStatementReportOption(source) {
    const matches=monthlyStatementCandidates(source,'wa-text-view[data-advpl="tsay"],wa-text-view')
      .filter(node=>{
        const title=normalizeMonthlyStatementLabel(node.getAttribute('title'));
        const cap=String(node.getAttribute('caption')||'').trim();
        return /^\s*[•·]/.test(cap)&&
          (title==='extrato bancario'||normalizeMonthlyStatementLabel(cap)==='extrato bancario');
      });
    return matches.length===1?matches[0]:null;
  }

  function findMonthlyStatementReportActions(source) {
    const buttons=monthlyStatementCandidates(source,'wa-button[data-advpl="tbrowsebutton"],wa-button')
      .filter(node=>normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='outras acoes');
    if(buttons.length===1)return buttons[0];
    const linked=buttons.filter(button=>{
      let parent=button;
      for(let i=0;parent&&i<12;i++,parent=parent.parentElement){
        const labels=Array.from(parent.querySelectorAll?.('wa-text-view,wa-button')||[])
          .map(node=>normalizeMonthlyStatementLabel(node.getAttribute('caption')));
        if(labels.includes('extrato bancario')&&labels.includes('imprimir'))return true;
      }
      return false;
    });
    return linked.length===1?linked[0]:null;
  }

  function findMonthlyStatementParametersMenuItem(source) {
    const matches=monthlyStatementCandidates(source,'wa-menu-popup-item')
      .filter(node=>normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='parametros');
    return matches.length===1?matches[0]:null;
  }

  function findMonthlyStatementParametersOkButton(source) {
    const dialog=findMonthlyStatementParametersDialog(source);
    if(!dialog)return null;
    // Somente OK da janela de Parametros; nunca clicar em um OK global.
    const candidates=Array.from(dialog.querySelectorAll('wa-button[data-advpl="tbrowsebutton"],wa-button'))
      .filter(node=>isElementActive(node)&&!isControlLocked(node)
        && normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='ok');
    return candidates.length===1?candidates[0]:null;
  }

  function findMonthlyStatementPrintButton(source) {
    // A presenca do botao Outras Acoes identifica a janela do relatorio.
    const actions=findMonthlyStatementReportActions(source);
    if(!actions||findMonthlyStatementParametersDialog(source))return null;
    const candidates=monthlyStatementCandidates(source,'wa-button[data-advpl="tbrowsebutton"],wa-button')
      .filter(node=>normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='imprimir');
    if(candidates.length===1)return candidates[0];
    // Mais de um botao Imprimir: escolher APENAS se for unico no painel
    // especifico do Extrato Bancario que contem Outras Acoes.
    let parent=actions.parentElement;
    for(let i=0;parent&&i<10;i++,parent=parent.parentElement){
      const inPanel=candidates.filter(node=>typeof parent.contains==='function'&&parent.contains(node));
      if(inPanel.length===1)return inPanel[0];
      if(inPanel.length>1)return null;
    }
    return null;
  }

  // O nome temporario da impressao nao e o nome do PDF final. O Protheus
  // reutiliza FINR470 no spool; gerar outro nome antes de cada tentativa.
  function makeMonthlyStatementSpoolName(date = new Date()) {
    const pad = (value, length = 2) => String(value).padStart(length, '0');
    const stamp = pad(date.getFullYear(), 4) + pad(date.getMonth() + 1) + pad(date.getDate())
      + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds())
      + pad(date.getMilliseconds(), 3);
    const suffix = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(3)),
      value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
    return 'FINR470' + stamp + suffix;
  }

  function findMonthlyStatementSpoolControl(source) {
    if (!findMonthlyStatementReportActions(source) || findMonthlyStatementParametersDialog(source)) return null;
    const candidates = monthlyStatementCandidates(source, 'wa-text-input[name="cFile"][data-advpl="tget"]')
      .filter(node => node.getAttribute('maxlength') === '30' &&
        !!node.shadowRoot?.querySelector('input:not([disabled]):not([readonly])') &&
        monthlyStatementClickExposure(node).ok);
    return candidates.length === 1 ? candidates[0] : null;
  }

  async function setMonthlyStatementSpoolName(source, options) {
    const opts = options || {}, signal = opts.signal;
    const resolve = () => findMonthlyStatementSpoolControl(source);
    const name = makeMonthlyStatementSpoolName();
    if (!/^[A-Z0-9]{30}$/.test(name)) throw new Error('Extrato Bancario: nome temporario invalido.');
    for (let attempt = 1; attempt <= 3; attempt++) {
      throwIfAborted(signal);
      if (attempt > 1) await abortableSleep(2000, signal);
      if (!await waitForStableCondition(() => !!resolve(), 6000, 100, 250, signal)) continue;
      const control = resolve();
      if (!control) continue;
      try {
        if (!await dispatchIssFilterTextControl(control, name, opts)) continue;
        const current = resolve();
        if (!current || monthlyStatementReadField(current) !== name) continue;
        // Confirma a saida do campo para o ADVPL persistir o nome digitado.
        if (hasIssInputFocus(current) && !await opts.onTrustedKey('Tab', current)) continue;
        if (!await waitForStableCondition(() => {
          const fresh = resolve();
          return !!fresh && !hasIssInputFocus(fresh) && monthlyStatementReadField(fresh) === name;
        }, 2500, 80, 250, signal)) continue;
        emitDiagnostic(opts.onLog, 'EXTRATO_MENSAL_SPOOL_NAME', 'Nome temporario de impressao confirmado.', { name, attempt });
        return name;
      } catch (error) {
        if (signal?.aborted) throw error;
        emitDiagnostic(opts.onLog, 'EXTRATO_MENSAL_SPOOL_RETRY', 'Nome temporario ainda nao confirmado.',
          { attempt, message: String(error?.message || error) });
      }
    }
    throw new Error('Extrato Bancario: campo Impressao (cFile) nao confirmado. Impressao bloqueada para evitar reutilizar FINR470.');
  }

  // Renderizado nao significa clicavel: o Protheus conserva janelas atras de modais.
  function monthlyStatementClickExposure(control) {
    const anchor=getNativeActionTarget(control), doc=control?.ownerDocument;
    if(!anchor||!doc||typeof doc.elementFromPoint!=='function')return {ok:false,reason:'no-hit-test'};
    const rect=anchor.getBoundingClientRect();
    const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    if(rect.width<=0||rect.height<=0||x<0||y<0||x>=doc.documentElement.clientWidth||y>=doc.documentElement.clientHeight)
      return {ok:false,reason:'outside-viewport'};
    let hit=doc.elementFromPoint(x,y);
    while(hit?.shadowRoot&&typeof hit.shadowRoot.elementFromPoint==='function'){
      const inner=hit.shadowRoot.elementFromPoint(x,y);
      if(!inner||inner===hit)break;
      hit=inner;
    }
    const blocker=hit;
    for(let depth=0;hit&&depth<60;depth++,hit=getComposedParentForState(hit)){
      if(hit===anchor)return {ok:true};
    }
    const chain=[];
    for(let node=blocker,depth=0;node&&depth<10;node=getComposedParentForState(node),depth++){
      chain.push({tag:String(node.tagName||''),id:String(node.id||''),caption:String(node.getAttribute?.('caption')||''),title:String(node.getAttribute?.('title')||'')});
    }
    return {ok:false,reason:'target-occluded',chain};
  }

  function monthlyStatementOutputCandidates(source) {
    return monthlyStatementCandidates(source,'wa-button[data-advpl="sbutton"]')
      .filter(node=>normalizeMonthlyStatementLabel(node.getAttribute('title'))==='imprimir'
        &&normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='imprimir'
        && !!node.shadowRoot?.querySelector('button:not([disabled])'));
  }

  function logMonthlyStatementPrintBlockers(doc,onLog) {
    emitDiagnostic(onLog,'EXTRATO_MENSAL_PRINT_BLOCKERS','Estado dos botoes e modais na impressao final.',{
      candidates:monthlyStatementOutputCandidates(doc).map(node=>({target:describeActionTarget(node),exposure:monthlyStatementClickExposure(node)})),
      dialogs:monthlyStatementCandidates(doc,'wa-dialog,wa-window').map(node=>({title:String(node.getAttribute('title')||node.getAttribute('caption')||''),
        labels:Array.from(node.querySelectorAll('wa-text-view,wa-button')).filter(el=>isElementActive(el)).slice(0,20).map(el=>String(el.getAttribute('caption')||el.getAttribute('title')||'').slice(0,200))})).slice(-8)
    });
  }

  function findMonthlyStatementPrintConfirmationYes(source) {
    const matches=monthlyStatementCandidates(source,'wa-button[data-advpl="tbrowsebutton"],wa-button')
      .filter(node=>normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='sim'&&monthlyStatementClickExposure(node).ok);
    if(matches.length!==1)return null;
    const yes=matches[0];
    // Impede clicar Sim numa confirmacao nao relacionada: etapa do extrato
    // ja deve ter sido acionada e o botao secundario ainda nao pode existir.
    if(findMonthlyStatementOutputPrintButton(source))return null;
    return yes;
  }

  function findMonthlyStatementOutputPrintButton(source) {
    const matches=monthlyStatementOutputCandidates(source).filter(node=>monthlyStatementClickExposure(node).ok);
    return matches.length===1?matches[0]:null;
  }

  // O visualizador FINR470 possui sua propria lista de impressoras (nao e o
  // preview do Edge). Nunca enviar o extrato a uma impressora fisica.
  function isMonthlyStatementPdfPrinter(label) {
    return ['microsoft print to pdf','microsoft imprimir em pdf','microsoft impressao em pdf',
      'salvar como pdf','save as pdf'].includes(normalizeMonthlyStatementLabel(label));
  }

  function findMonthlyStatementPrinterSelect(source) {
    const print=findMonthlyStatementOutputPrintButton(source);
    if(!print)return null;
    const selects=monthlyStatementCandidates(source,'select')
      .filter(node=>node.ownerDocument===print.ownerDocument&&monthlyStatementClickExposure(node).ok);
    const candidates=selects.filter(node=>Array.from(node.options||[]).some(option=>
      !option.disabled&&isMonthlyStatementPdfPrinter(getIssOptionText(option))));
    return candidates.length===1?candidates[0]:null;
  }

  function monthlyStatementPrinterChoice(source) {
    const select=findMonthlyStatementPrinterSelect(source);
    if(!select)return null;
    const options=Array.from(select.options||[]).filter(option=>!option.disabled&&isMonthlyStatementPdfPrinter(getIssOptionText(option)));
    const microsoft=options.filter(option=>normalizeMonthlyStatementLabel(getIssOptionText(option)).startsWith('microsoft '));
    const preferred=microsoft.length?microsoft:options;
    if(preferred.length!==1)return null;
    return {select,label:getIssOptionText(preferred[0])};
  }

  async function selectMonthlyStatementPdfPrinter(source,opts) {
    const signal=opts.signal;
    if(!await waitForStableCondition(()=>!!monthlyStatementPrinterChoice(source),6000,100,300,signal)){
      emitDiagnostic(opts.onLog,'EXTRATO_MENSAL_PRINTER_LIST','Lista de impressoras PDF nao identificada.',{
        selects:monthlyStatementCandidates(source,'select').filter(node=>monthlyStatementClickExposure(node).ok).map(node=>({
          target:describeActionTarget(node),selected:readIssFilterComboboxText(node),
          options:Array.from(node.options||[]).map(getIssOptionText).slice(0,40)
        }))
      });
      throw new Error('Extrato Bancario: impressora PDF nao localizada na visualizacao. Impressao fisica bloqueada.');
    }
    const choice=monthlyStatementPrinterChoice(source);
    if(!choice)throw new Error('Extrato Bancario: lista de impressoras mudou.');
    const previous=readIssFilterComboboxText(choice.select);
    if(normalizeMonthlyStatementLabel(previous)!==normalizeMonthlyStatementLabel(choice.label)){
      if(!setIssFilterComboboxByText(choice.select,choice.label))
        throw new Error('Extrato Bancario: nao foi possivel selecionar a impressora PDF.');
    }
    const confirmed=()=>{
      const current=monthlyStatementPrinterChoice(source);
      return !!current&&normalizeMonthlyStatementLabel(readIssFilterComboboxText(current.select))===normalizeMonthlyStatementLabel(choice.label);
    };
    if(!await waitForStableCondition(confirmed,5000,100,800,signal))
      throw new Error('Extrato Bancario: selecao da impressora PDF nao persistiu. Impressao bloqueada.');
    emitDiagnostic(opts.onLog,'EXTRATO_MENSAL_PDF_PRINTER','Impressora PDF selecionada e conferida.',{previous,selected:choice.label});
    return {label:choice.label,confirmed};
  }

  async function finalizeMonthlyStatementPrintDialog(source,environment,options) {
    const doc=source||document,opts=options||{},signal=opts.signal;
    const click=opts.onTrustedClick;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=typeof opts.onLog==='function'?opts.onLog:()=>{};
    if(typeof click!=='function')throw new Error('Extrato Bancario: clique confiavel indisponivel.');
    if(!opts.printed||opts.printed.printRequested!==true||opts.printed.environment!==environment)
      throw new Error('Extrato Bancario: primeira impressao nao confirmada; a etapa seguinte foi bloqueada.');
    onStatus('EXTRATO MENSAL — aguardando confirmacao Sim...');
    // O dialogo pode nao aparecer em algumas versoes do Protheus. Somente
    // ignorar se o botao de impressao do relatorio final ja estiver pronto.
    const offered=await waitForStableCondition(()=>
      !!findMonthlyStatementPrintConfirmationYes(doc)||!!findMonthlyStatementOutputPrintButton(doc),12000,100,250,signal);
    if(!offered){logMonthlyStatementPrintBlockers(doc,onLog);throw new Error('Extrato Bancario: confirmacao Sim ou Imprimir final nao esta acessivel. Confira se existe uma janela sobreposta.');}
    if(!findMonthlyStatementOutputPrintButton(doc)){
      try { await clickMonthlyStatementStep({
        description:'confirmar Sim do extrato',signal,waitMs:6500,click,
        findTarget:()=>findMonthlyStatementPrintConfirmationYes(doc),
        isDone:()=>!!findMonthlyStatementOutputPrintButton(doc),
        onRetry:(label,attempt,reason)=>emitDiagnostic(onLog,'EXTRATO_MENSAL_RETRY',
          'Aguardando confirmacao apos Sim.',{label,attempt,reason})
      }); } catch(error) { logMonthlyStatementPrintBlockers(doc,onLog); throw error; }
    }
    const ready=await waitForStableCondition(()=>!!findMonthlyStatementOutputPrintButton(doc),12000,100,300,signal);
    if(!ready){logMonthlyStatementPrintBlockers(doc,onLog);throw new Error('Extrato Bancario: janela final Imprimir nao esta acessivel.');}
    // Folga solicitada para renderizacao do relatorio antes de imprimir.
    await abortableSleep(1200,signal);
    onStatus('EXTRATO MENSAL — selecionando impressora PDF...');
    const printer=await selectMonthlyStatementPdfPrinter(doc,opts);
    // Inicia o observador nativo ANTES do clique: window.print pode bloquear a pagina.
    if(!findMonthlyStatementOutputPrintButton(doc)){logMonthlyStatementPrintBlockers(doc,onLog);throw new Error('Extrato Bancario: Imprimir final foi encoberto antes do clique.');}
    if(typeof opts.onBeforeFinalPrint==='function')await opts.onBeforeFinalPrint(printer.label);
    onStatus('EXTRATO MENSAL — imprimindo relatorio final...');
    let clicked=false;
    for(let attempt=1;attempt<=3&&!clicked;attempt++){
      throwIfAborted(signal);
      if(attempt>1){await abortableSleep(2000,signal);}
      if(!printer.confirmed())throw new Error('Extrato Bancario: impressora PDF mudou antes do clique.');
      const button=findMonthlyStatementOutputPrintButton(doc);
      if(!button){logMonthlyStatementPrintBlockers(doc,onLog);throw new Error('Extrato Bancario: janela de impressao mudou ou foi encoberta; nao repetir clique.');}
      emitDiagnostic(onLog,'EXTRATO_MENSAL_PRINT_FINAL_TARGET','Botao sbutton Imprimir da visualizacao final.',{
        attempt,target:describeActionTarget(button),exposure:monthlyStatementClickExposure(button)
      });
      try{clicked=!!(await Promise.resolve(click(button,{noScroll:true})));}
      catch(error){emitDiagnostic(onLog,'EXTRATO_MENSAL_PRINT_FINAL_FAIL',
        'Edge nao confirmou o clique no relatorio final.',{attempt,message:String(error?.message||error)});}
      // Nao dar clique duplo quando o primeiro pode ter aberto o preview.
      if(!clicked){await abortableSleep(650,signal);
        if(!findMonthlyStatementOutputPrintButton(doc)){
          logMonthlyStatementPrintBlockers(doc,onLog);
          throw new Error('Extrato Bancario: botao mudou apos o clique; confira se abriu a impressao.');
        }}
    }
    if(!clicked){logMonthlyStatementPrintBlockers(doc,onLog);throw new Error('Extrato Bancario: botao Imprimir final nao confirmado em 3 tentativas.');}
    emitDiagnostic(onLog,'EXTRATO_MENSAL_PRINT_PREVIEW','Clique final recebido; aguardando dialogo de salvamento PDF do Windows/Edge.',
      {environment,month:opts.printed.month,printer:printer.label});
    return {ok:true,previewRequested:true};
  }

  function findMonthlyStatementParametersDialog(source) {
    const candidateDialogs=monthlyStatementCandidates(source,'wa-dialog,wa-window')
      .filter(node=>{
        const title=normalizeMonthlyStatementLabel(node.getAttribute('caption')||node.getAttribute('title'));
        const hasTitle=title==='parametros'||Array.from(node.querySelectorAll('wa-text-view')).some(x=>
          normalizeMonthlyStatementLabel(x.getAttribute('caption'))==='parametros');
        return hasTitle&&node.querySelectorAll('wa-text-input').length>=6;
      });
    // O wa-dialog PRINCIPAL do Protheus engloba todos os outros dialogs. Se
    // ambos contiverem "Parametros", selecionar somente a janela INTERNA.
    // A gravação confirma os seis campos MV_PAR01..MV_PAR06 nessa janela.
    const innermost=candidateDialogs.filter(node=>!candidateDialogs.some(other=>
      other!==node&&typeof node.contains==='function'&&node.contains(other)));
    if(innermost.length===1)return innermost[0];
    if(innermost.length>1)return null;
    // Fallback para builds que montam os parametros como painel modal.
    const headers=monthlyStatementCandidates(source,'wa-text-view')
      .filter(node=>normalizeMonthlyStatementLabel(node.getAttribute('caption'))==='parametros');
    if(headers.length!==1)return null;
    let parent=headers[0].parentElement;
    for(let i=0;parent&&i<14;i++,parent=parent.parentElement){
      const fields=parent.querySelectorAll('wa-text-input');
      if(fields.length>=6 && fields.length<=16)return parent;
    }
    return null;
  }

  function getMonthlyStatementParametersFields(source) {
    const dialog=findMonthlyStatementParametersDialog(source);
    if(!dialog)return null;
    const names=['bank','agency','account','from','to','currency'];
    const classify=text=>{
      const s=normalizeMonthlyStatementLabel(text).replace(/[?]/g,'').trim();
      if(/^do banco$/.test(s))return 'bank';
      if(/^da agencia$/.test(s))return 'agency';
      if(/^da conta$/.test(s))return 'account';
      if(/^da data$/.test(s))return 'from';
      if(/^ate (a )?data$/.test(s))return 'to';
      if(/^qual moeda$/.test(s))return 'currency';
      return '';
    };
    const controls=Array.from(dialog.querySelectorAll('wa-text-input')).filter(isElementActive);
    const mapped={}, ambiguous=new Set();
    let mostRecent='';
    for(const element of Array.from(dialog.querySelectorAll('label,wa-text-view,wa-text-input'))){
      const tag=String(element.tagName||'').toLowerCase();
      if(tag==='label'||tag==='wa-text-view'){
        const label=element.getAttribute('caption')||element.innerText||element.textContent||'';
        const role=classify(label);
        if(role)mostRecent=role;
      }else if(tag==='wa-text-input'&&controls.includes(element)){
        if(mostRecent){if(mapped[mostRecent])ambiguous.add(mostRecent);else mapped[mostRecent]=element;}
        mostRecent='';
      }
    }
    if(ambiguous.size)return null;
    const complete=names.every(name=>mapped[name])&&new Set(Object.values(mapped)).size===6;
    if(complete)return {dialog,fields:mapped,method:'labels'};
    // Fallback: apenas se o formulario contiver EXATAMENTE os 6 campos conhecidos.
    // Em formulários com campos extras, nunca adivinhar posicoes.
    if(controls.length!==6)return null;
    const fields={};
    for(let i=0;i<names.length;i++) fields[names[i]]=controls[i];
    return {dialog,fields,method:'six-controls'};
  }

  function monthlyStatementReadField(control) {
    return readIssSettlementFieldValue(control);
  }

  async function clickMonthlyStatementStep(opts) {
    const p=opts||{},signal=p.signal;
    if(typeof p.isDone!=='function'||typeof p.findTarget!=='function'||typeof p.click!=='function')
      throw new Error('Extrato Bancario: configuracao de clique incompleta.');
    const description=String(p.description||'clique');
    const timeout=Math.max(100,Number(p.waitMs)||6000);
    let lastReason='';
    for(let attempt=1;attempt<=3;attempt++){
      throwIfAborted(signal);
      if(p.isDone())return {ok:true,attempts:attempt-1,alreadyDone:true};
      if(attempt>1){
        p.onRetry?.(description,attempt,lastReason);
        await abortableSleep(2000,signal);
        if(p.isDone())return {ok:true,attempts:attempt-1,alreadyDone:true};
      }
      const target=p.findTarget();
      if(!target){lastReason='controle nao encontrado';}
      else{
        try {
          const accepted=!!(await Promise.resolve(p.click(target)));
          lastReason=accepted?'efeito do clique nao apareceu':'clique nao confirmado';
        }catch(error){lastReason=String(error?.message||error||'falha de clique');}
      }
      if(await waitForStableCondition(()=>!!p.isDone(),timeout,100,250,signal))
        return {ok:true,attempts:attempt,alreadyDone:false};
    }
    throw new Error('Extrato Bancario: '+description+' falhou apos 3 tentativas ('+lastReason+').');
  }

  async function prepareMonthlyBankStatementParameters(source,environment,options) {
    const doc=source||document,opts=options||{},signal=opts.signal;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=typeof opts.onLog==='function'?opts.onLog:()=>{};
    const click=opts.onTrustedClick,text=opts.onTrustedText,key=opts.onTrustedKey;
    if([click,text,key].some(fn=>typeof fn!=='function'))
      throw new Error('Extrato Bancario: comandos confiaveis do Edge indisponiveis.');
    const expected=getMonthlyStatementPreviousPeriod(opts.referenceDate,environment);
    const act=async(target)=>!!(await Promise.resolve(click(target)));
    const announce=(message)=>{onStatus(message);emitDiagnostic(onLog,'EXTRATO_MENSAL_ETAPA',message,{environment:expected.environment});};
    const retry=(label,attempt,reason)=>{
      announce('EXTRATO MENSAL — '+label+': tentativa '+attempt+'/3 (intervalo de 2s)...');
      emitDiagnostic(onLog,'EXTRATO_MENSAL_RETRY','Tentativa segura apos verificar estado.',{step:label,attempt,reason});
    };
    const step=async(label,findTarget,isDone,waitMs=6000)=>clickMonthlyStatementStep({
      description:label,findTarget,isDone,waitMs,click:act,signal,onRetry:retry
    });
    throwIfAborted(signal);

    // É sempre permitido retomar uma janela já aberta: sem cliques duplicados.
    if(!findMonthlyStatementParametersDialog(doc)&&!findMonthlyStatementReportActions(doc)){
      let option=findMonthlyStatementReportOption(doc);
      if(!option){
        if(!findMonthlyStatementSearchControl(doc)){
          announce('EXTRATO MENSAL — abrindo pesquisa do Protheus...');
          await step('Trocar modulo',()=>findMonthlyStatementModuleToggle(doc),
            ()=>!!findMonthlyStatementSearchControl(doc),7000);
        }
        let search=findMonthlyStatementSearchControl(doc);
        if(!search)throw new Error('Extrato Bancario: busca nao identificada com seguranca.');
        announce('EXTRATO MENSAL — procurando Extrato Bancario...');
        for(let attempt=1;attempt<=3;attempt++){
          if(monthlyStatementReadField(search)==='Extrato Bancario')break;
          if(attempt>1){retry('texto da pesquisa',attempt,'valor nao confirmado');await abortableSleep(2000,signal);}
          search=findMonthlyStatementSearchControl(doc);
          if(!search)continue;
          try{
            await dispatchIssFilterTextControl(search,'Extrato Bancario',{
              signal,onTrustedClick:click,onTrustedText:text,onLog
            });
          }catch(error){emitDiagnostic(onLog,'EXTRATO_MENSAL_TEXT_RETRY','Digitação nao confirmada.',{attempt,message:String(error?.message||error)});}
          if(await waitForStableCondition(()=>monthlyStatementReadField(findMonthlyStatementSearchControl(doc))==='Extrato Bancario',1600,80,180,signal))break;
        }
        if(monthlyStatementReadField(findMonthlyStatementSearchControl(doc))!=='Extrato Bancario')
          throw new Error('Extrato Bancario: busca nao aceitou o texto apos 3 tentativas.');
        // O botao .button-image está no light DOM do wa-text-input[name=cGet].
        // O clique CDP usa guard especial para validar esse filho do host.
        await step('Pesquisar',()=>getMonthlyStatementSearchButton(findMonthlyStatementSearchControl(doc)),
          ()=>!!findMonthlyStatementModuleItem(doc,expected.environment)||!!findMonthlyStatementReportOption(doc),7000);
        option=findMonthlyStatementReportOption(doc);
        if(!option){
          announce('EXTRATO MENSAL — abrindo modulo do relatorio...');
          await step('modulo do relatorio',()=>findMonthlyStatementModuleItem(doc,expected.environment),
            ()=>!!findMonthlyStatementReportOption(doc),7000);
        }
      }
      announce('EXTRATO MENSAL — abrindo relatorio bancario...');
      await step('abrir Extrato Bancario',()=>findMonthlyStatementReportOption(doc),
        ()=>!!findMonthlyStatementReportActions(doc)||!!findMonthlyStatementParametersDialog(doc),9000);
    }
    if(!findMonthlyStatementParametersDialog(doc)){
      announce('EXTRATO MENSAL — abrindo Outras Acoes > Parametros...');
      if(!findMonthlyStatementParametersMenuItem(doc))
        await step('Outras Acoes',()=>findMonthlyStatementReportActions(doc),
          ()=>!!findMonthlyStatementParametersMenuItem(doc),5000);
      await step('Parametros',()=>findMonthlyStatementParametersMenuItem(doc),
        ()=>!!findMonthlyStatementParametersDialog(doc),7000);
    }
    const required=['bank','agency','account','from','to','currency'];
    const values={bank:expected.bank,agency:expected.agency,account:expected.account,
      from:expected.from,to:expected.to,currency:expected.currency};
    const read=name=>{
      const plan=getMonthlyStatementParametersFields(doc);
      return plan?.fields?.[name]?monthlyStatementReadField(plan.fields[name]):'';
    };
    if(!getMonthlyStatementParametersFields(doc))
      throw new Error('Extrato Bancario: janela Parametros aberta, mas seis campos nao foram identificados. Nenhum OK foi acionado.');
    announce('EXTRATO MENSAL — preenchendo '+expected.month+' ('+expected.environment+')...');
    for(const name of required){
      throwIfAborted(signal);
      if(read(name)===values[name])continue;
      let ok=false;
      for(let attempt=1;attempt<=3&&!ok;attempt++){
        if(attempt>1){retry('campo '+name,attempt,'valor divergente');await abortableSleep(2000,signal);}
        if(read(name)===values[name]){ok=true;break;}
        const plan=getMonthlyStatementParametersFields(doc);
        const control=plan?.fields?.[name];
        if(!control)continue;
        const isDate=name==='from'||name==='to';
        const settings={signal,onTrustedClick:click,onTrustedText:text,onTrustedKey:key,onLog};
        try{
          if(isDate){
            const picture=String(control.getAttribute('picture')||'');
            if(control.getAttribute('type')==='date'&&picture.includes('99/99/9999'))
              await dispatchIssFilterDateControl(control,values[name],settings);
            else await dispatchIssFilterTextControl(control,values[name],settings);
          }else await dispatchIssFilterTextControl(control,values[name],settings);
        }catch(error){emitDiagnostic(onLog,'EXTRATO_MENSAL_FIELD_RETRY',
          'Campo nao confirmado; aguardando para conferir novamente.',{name,attempt,message:String(error?.message||error)});}
        ok=await waitForStableCondition(()=>read(name)===values[name],1700,80,180,signal);
      }
      if(!ok)throw new Error('Extrato Bancario: '+name+' divergente apos 3 tentativas; nenhum OK acionado.');
      emitDiagnostic(onLog,'EXTRATO_MENSAL_CAMPO','Campo preparado e conferido.',{name,value:values[name]});
    }
    if(!required.every(name=>read(name)===values[name]))
      throw new Error('Extrato Bancario: parametro mudou apos preencher; OK bloqueado.');
    emitDiagnostic(onLog,'EXTRATO_MENSAL_PARAMETROS_PRONTOS',
      'Parametros conferidos; janela aberta, sem OK e sem impressao.',{...expected});
    announce('EXTRATO MENSAL — parametros prontos! Confira a janela; OK nao foi acionado.');
    return {ok:true,prepared:true,clickedOk:false,printed:false,...expected};
  }


  async function confirmAndPrintMonthlyBankStatement(source,environment,options) {
    const doc=source||document,opts=options||{},signal=opts.signal;
    const onStatus=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
    const onLog=typeof opts.onLog==='function'?opts.onLog:()=>{};
    const click=opts.onTrustedClick;
    if([click,opts.onTrustedText,opts.onTrustedKey].some(fn=>typeof fn!=='function'))
      throw new Error('Extrato Bancario: comandos confiaveis do Edge indisponiveis.');
    const expected=opts.prepared;
    const period=getMonthlyStatementPreviousPeriod(opts.referenceDate,environment);
    if(!expected||expected.ok!==true||expected.prepared!==true||
       ['bank','agency','account','from','to','month','environment'].some(k=>expected[k]!==period[k]))
      throw new Error('Extrato Bancario: preparacao anterior nao corresponde ao ambiente/mes. OK bloqueado.');
    const names=['bank','agency','account','from','to','currency'];
    const wanted={bank:period.bank,agency:period.agency,account:period.account,
      from:period.from,to:period.to,currency:period.currency};
    const verify=()=>{
      const plan=getMonthlyStatementParametersFields(doc);
      return !!plan&&names.every(name=>monthlyStatementReadField(plan.fields[name])===wanted[name]);
    };
    if(!verify())throw new Error('Extrato Bancario: parametros alterados desde a conferencia; nenhum OK acionado.');
    onStatus('EXTRATO MENSAL — confirmando parametros do extrato...');
    await clickMonthlyStatementStep({
      description:'OK dos Parametros',signal,waitMs:7000,click,
      findTarget:()=>verify()?findMonthlyStatementParametersOkButton(doc):null,
      isDone:()=>!findMonthlyStatementParametersDialog(doc),
      onRetry:(label,attempt,reason)=>{
        onStatus('EXTRATO MENSAL — '+label+': tentativa '+attempt+'/3...');
        emitDiagnostic(onLog,'EXTRATO_MENSAL_RETRY','OK ainda nao fechou a janela.',{label,attempt,reason});
      }
    });
    if(findMonthlyStatementParametersDialog(doc))
      throw new Error('Extrato Bancario: janela Parametros permaneceu aberta; impressao bloqueada.');
    emitDiagnostic(onLog,'EXTRATO_MENSAL_OK','Parametros confirmados; janela fechou.',{...period});
    onStatus('EXTRATO MENSAL — aguardando botao Imprimir...');
    const printReady=await waitForStableCondition(()=>!!findMonthlyStatementPrintButton(doc),9000,100,300,signal);
    if(!printReady)throw new Error('Extrato Bancario: OK confirmado, mas o botao Imprimir nao apareceu.');
    // Uma impressao pode iniciar download sem modificar o DOM. NUNCA repetir
    // apos clique confiavel aceito, mesmo se o botao continuar visivel.
    onStatus('EXTRATO MENSAL — acionando Imprimir...');
    let issued=false;
    for(let attempt=1;attempt<=3&&!issued;attempt++){
      throwIfAborted(signal);
      if(attempt>1){
        onStatus('EXTRATO MENSAL — Imprimir: tentativa '+attempt+'/3...');
        emitDiagnostic(onLog,'EXTRATO_MENSAL_RETRY','Clique Imprimir nao foi confirmado pelo Edge.',{attempt});
        await abortableSleep(2000,signal);
      }
      // A cada tentativa real, grava outro nome e confirma a persistencia.
      onStatus('EXTRATO MENSAL — preparando nome unico de impressao...');
      const spoolName=await setMonthlyStatementSpoolName(doc,opts);
      const button=findMonthlyStatementPrintButton(doc);
      const spoolControl=findMonthlyStatementSpoolControl(doc);
      if(!button||!spoolControl||monthlyStatementReadField(spoolControl)!==spoolName){
        throw new Error('Extrato Bancario: tela ou nome mudou durante impressao; nao repetir automaticamente.');
      }
      onStatus('EXTRATO MENSAL — acionando Imprimir...');
      try{issued=!!(await Promise.resolve(click(button)));}
      catch(error){
        emitDiagnostic(onLog,'EXTRATO_MENSAL_PRINT_FAIL',
          'Edge nao confirmou clique Imprimir.',{attempt,message:String(error?.message||error)});
      }
      if(!issued){
        // Um clique nao confirmado pode ter produzido um dialogo/download;
        // se houve mudanca de estado, falhar em vez de imprimir duas vezes.
        await abortableSleep(600,signal);
        if(!findMonthlyStatementPrintButton(doc))
          throw new Error('Extrato Bancario: Imprimir mudou a tela sem confirmacao; nao repetir.');
      }
    }
    if(!issued)throw new Error('Extrato Bancario: clique Imprimir nao confirmado apos 3 tentativas.');
    emitDiagnostic(onLog,'EXTRATO_MENSAL_IMPRIMIR',
      'Clique Imprimir confirmado pelo Edge; arquivo gerado ainda depende do Protheus.',
      {environment:period.environment,month:period.month,printRequested:true});
    onStatus('EXTRATO MENSAL — Imprimir acionado! Confira o arquivo gerado.');
    return {ok:true,prepared:true,clickedOk:true,printRequested:true,
      downloadVerified:false,...period};
  }

  function findSoomarUpdatesButton(doc) {
    return findUniqueSoomarSemanticElement(doc || document, 'wa-menu-item[data-advpl="tmenuitem"],wa-menu-item', 'Atualizações');
  }

  function findSoomarUpdatesOption(doc) {
    return findUniqueSoomarSemanticElement(doc || document, 'wa-text-view[data-advpl="tsay"],wa-text-view', 'Prest. Contas/reembolso');
  }

  function isSoomarUpdatesMenuReady(doc) {
    // O menu pode fechar imediatamente depois de navegar. O efeito confiável
    // da ação é a opção semanticamente correta aparecer na página seguinte.
    return !!findSoomarUpdatesOption(doc || document);
  }

  function findSoomarExpenseEntryOption(doc) {
    return findActiveElementByExactId(doc || document, 'COMP4561', '');
  }

  function findSoomarCollaboratorCodeControl(doc) {
    return findActiveElementByExactId(doc || document, 'COMP6021', '');
  }

  function getSoomarCollaboratorEditable(control) {
    return getSoomarParameterEditable(control);
  }

  function readSoomarCollaboratorCode(control) {
    if (!control || String(control.id || '') !== 'COMP6021') return '';
    const inner = getSoomarCollaboratorEditable(control);
    if (!inner) return '';
    try { return String(inner.value == null ? '' : inner.value).trim(); } catch (_) { return ''; }
  }

  function setSoomarCollaboratorCode(control, value) {
    if (!control || String(control.id || '') !== 'COMP6021' || isControlLocked(control)) return false;
    const inner = getSoomarCollaboratorEditable(control);
    if (!inner || isControlLocked(inner)) return false;
    const text = String(value == null ? '' : value).trim();
    if (!/^\d{6}$/.test(text)) return false;

    try { if (typeof inner.focus === 'function') inner.focus(); } catch (_) {}
    try { if (typeof inner.select === 'function') inner.select(); } catch (_) {}
    if (!setNativeEditableValue(inner, '')) return false;
    dispatchSyntheticEvent(inner, 'input', { data: '', inputType: 'deleteContentBackward' });

    let current = '';
    for (const char of text) {
      dispatchSyntheticEvent(inner, 'keydown', { key: char, code: 'Digit' + char, data: char });
      dispatchSyntheticEvent(inner, 'beforeinput', { data: char, inputType: 'insertText' });
      current += char;
      if (!setNativeEditableValue(inner, current)) return false;
      dispatchSyntheticEvent(inner, 'input', { data: char, inputType: 'insertText' });
      dispatchSyntheticEvent(inner, 'keyup', { key: char, code: 'Digit' + char, data: char });
    }
    dispatchSyntheticEvent(inner, 'change');
    try { if (typeof inner.blur === 'function') inner.blur(); } catch (_) {}
    return readSoomarCollaboratorCode(control) === text;
  }

  async function fillSoomarCollaboratorCodeReliably(doc, value, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const text = String(value == null ? '' : value).trim();

    for (let attempt = 1; attempt <= 6; attempt++) {
      throwIfAborted(signal);
      const control = findSoomarCollaboratorCodeControl(source);
      if (control && setSoomarCollaboratorCode(control, text)) {
        await applySoomarStepDelay(stepDelayMs, signal);
        const verified = findSoomarCollaboratorCodeControl(source);
        if (verified && readSoomarCollaboratorCode(verified) === text) {
          emitDiagnostic(onLog, 'SOOMAR_COLLABORATOR_SET', 'Código do colaborador Soomar preenchido e validado.', { value: text, attempt });
          return true;
        }
      }
      await applySoomarStepDelay(stepDelayMs, signal);
    }
    return false;
  }

  async function runSoomarPostParameterNavigation(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const collaboratorCode = String(opts.collaboratorCode || '000011').trim();

    const trustedThenFallback = async function (target) {
      throwIfAborted(signal);
      if (onTrustedClick) {
        const trusted = await Promise.resolve(onTrustedClick(target));
        emitDiagnostic(onLog, 'SOOMAR_TRUSTED_CLICK', 'Clique confiável via Edge/CDP executado na navegação Soomar.', {
          trusted: !!trusted,
          target: describeActionTarget(target),
          semanticLabels: getSoomarSemanticLabels(target)
        });
        if (trusted) return true;
      }
      const fallback = dispatchWaButtonGesture(target) || clickElement(target);
      emitDiagnostic(onLog, 'SOOMAR_CLICK_FALLBACK', 'Fallback sintético usado na navegação Soomar.', {
        fallback: !!fallback,
        target: describeActionTarget(target),
        semanticLabels: getSoomarSemanticLabels(target)
      });
      return fallback;
    };

    throwIfAborted(signal);
    onStatus('SOOMAR — aguardando 2 segundos antes de abrir Atualizações...');
    await abortableSleep(2000, signal);

    emitDiagnostic(onLog, 'SOOMAR_NAV_CANDIDATES', 'Candidatos de menu antes de abrir Atualizações.', {
      menuItems: listSoomarNavigationCandidates(source, 'wa-menu-item[data-advpl="tmenuitem"],wa-menu-item')
    });
    onStatus('SOOMAR — abrindo Atualizações...');
    const updatesOpened = await performConfirmedClick(source, {
      label: 'Soomar — Atualizações',
      findTarget: findSoomarUpdatesButton,
      isSuccess: isSoomarUpdatesMenuReady,
      triggerTarget: trustedThenFallback,
      onStatus,
      onLog,
      signal,
      stepDelayMs,
      maxAttempts: 2,
      retryDelayMs: stepDelayMs,
      effectTimeoutMs: 4000,
      effectPollMs: 100
    });
    if (!updatesOpened) {
      emitDiagnostic(onLog, 'SOOMAR_NAV_FAIL', 'Atualizações não abriu ou não revelou a opção correta.', {
        menuItems: listSoomarNavigationCandidates(source, 'wa-menu-item[data-advpl="tmenuitem"],wa-menu-item'),
        textViews: listSoomarNavigationCandidates(source, 'wa-text-view[data-advpl="tsay"],wa-text-view')
      });
      throw new Error('Soomar: não foi possível abrir o menu Atualizações e localizar Prest. Contas/reembolso pelo texto.');
    }

    const updatesOption = findSoomarUpdatesOption(source);
    emitDiagnostic(onLog, 'SOOMAR_SEMANTIC_TARGET', 'Opção Prest. Contas/reembolso localizada semanticamente.', {
      target: describeActionTarget(updatesOption),
      semanticLabels: getSoomarSemanticLabels(updatesOption),
      textViews: listSoomarNavigationCandidates(source, 'wa-text-view[data-advpl="tsay"],wa-text-view')
    });
    if (!updatesOption) {
      throw new Error('Soomar: Prest. Contas/reembolso não foi localizado de forma única no menu Atualizações.');
    }

    onStatus('SOOMAR — abrindo Prest. Contas/reembolso...');
    const optionOpened = await performConfirmedClick(source, {
      label: 'Soomar — Prest. Contas/reembolso',
      findTarget: findSoomarUpdatesOption,
      isSuccess: (currentDoc) => !!findSoomarExpenseEntryOption(currentDoc),
      triggerTarget: trustedThenFallback,
      onStatus,
      onLog,
      signal,
      stepDelayMs,
      maxAttempts: 2,
      retryDelayMs: stepDelayMs,
      effectTimeoutMs: 7000,
      effectPollMs: 120
    });
    if (!optionOpened) {
      emitDiagnostic(onLog, 'SOOMAR_NAV_FAIL', 'Prest. Contas/reembolso foi localizado, mas a próxima opção não apareceu.', {
        expected: 'COMP4561',
        selectedTarget: describeActionTarget(findSoomarUpdatesOption(source)),
        textViews: listSoomarNavigationCandidates(source, 'wa-text-view[data-advpl="tsay"],wa-text-view')
      });
      throw new Error('Soomar: Prest. Contas/reembolso foi acionado, mas a opção seguinte COMP4561 não apareceu.');
    }

    if(typeof opts.onBeforeEntryOpen==='function'){await opts.onBeforeEntryOpen(source);throwIfAborted(signal);}
    onStatus('SOOMAR — abrindo tela de lançamento...');
    const entryOpened = await performConfirmedClick(source, {
      label: 'Soomar — abrir lançamento COMP4561',
      findTarget: findSoomarExpenseEntryOption,
      isSuccess: (currentDoc) => !!findSoomarCollaboratorCodeControl(currentDoc),
      triggerTarget: trustedThenFallback,
      onStatus,
      onLog,
      signal,
      stepDelayMs,
      maxAttempts: 2,
      retryDelayMs: stepDelayMs,
      effectTimeoutMs: 12000,
      effectPollMs: 200
    });
    if (!entryOpened) throw new Error('Soomar: COMP4561 foi acionado, mas a tela com COMP6021 não carregou.');

    const collaboratorControl = await waitForElement(source, findSoomarCollaboratorCodeControl, stepDelayMs, signal);
    if (!collaboratorControl) throw new Error('Soomar: o campo COMP6021 não foi encontrado após carregar a tela de lançamento.');

    onStatus('SOOMAR — preenchendo colaborador ' + collaboratorCode + '...');
    if (!await fillSoomarCollaboratorCodeReliably(source, collaboratorCode, { signal, onLog, stepDelayMs })) {
      throw new Error('Soomar: não foi possível preencher e validar o valor ' + collaboratorCode + ' em COMP6021.');
    }

    emitDiagnostic(onLog, 'SOOMAR_POST_PARAMETER_READY', 'Navegação pós-parâmetro concluída e colaborador preenchido.', { collaboratorCode });
    return { ok: true, collaboratorCode };
  }

  function formatSoomarExpenseMoneyInput(cents) {
    const value = Math.round(Number(cents) || 0);
    const negative = value < 0;
    const absolute = Math.abs(value);
    const integer = Math.floor(absolute / 100);
    const fraction = String(absolute % 100).padStart(2, '0');
    return (negative ? '-' : '') + String(integer) + ',' + fraction;
  }

  function buildSoomarFirstExpenseCellPlan(row) {
    const source = row || {};
    const typeCode = String(source.typeCode || '').trim();
    if (!source.mappingFound || !/^\d{3}$/.test(typeCode)) {
      throw new Error('Soomar: a despesa está sem mapeamento de Tipo Despesa e não será lançada automaticamente.');
    }
    const dateText = String(source.dateText || '').trim();
    const receiptNumber = String(source.receiptNumber || '').trim();
    const observation = String(source.observation || '').replace(/\s+/g, ' ').trim();
    const valueCents = Math.round(Number(source.valueCents) || 0);
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dateText)) throw new Error('Soomar: Data Despesa inválida para o lançamento.');
    if (!/^\d{8}$/.test(receiptNumber)) throw new Error('Soomar: Num. Recibo inválido para o lançamento.');
    if (!observation) throw new Error('Soomar: Observação vazia para o lançamento.');
    if (valueCents <= 0) throw new Error('Soomar: Vlr. Despesa inválido para o lançamento.');

    return [
      { columnIndex: 1, label: 'Data Despesa', value: dateText, kind: 'date', editorName: 'M->PV7_DATA' },
      { columnIndex: 2, label: 'Tipo Despesa', value: typeCode, kind: 'code', editorName: 'M->PV7_TIPDES' },
      { columnIndex: 6, label: 'Vlr. Despesa', value: formatSoomarExpenseMoneyInput(valueCents), kind: 'money', editorName: 'M->PV7_VALOR' },
      { columnIndex: 7, label: 'Num. Recibo', value: receiptNumber, kind: 'text', editorName: 'M->PV7_RECIBO' },
      { columnIndex: 8, label: 'Observacao', value: observation, kind: 'text', editorName: 'M->PV7_OBS' }
    ];
  }

  function findSoomarExpenseGrid(doc) {
    return findActiveElementByExactId(doc || document, 'COMP6050', 'WA-TGRID');
  }

  function findSoomarGridCell(grid, rowIndex, columnIndex) {
    if (!grid) return null;
    let root = null;
    try { root = grid.shadowRoot || null; } catch (_) {}
    if (!root) return null;

    let rows = [];
    try { rows = Array.from(root.querySelectorAll('tbody tr')); } catch (_) {}
    const wantedRow = String(rowIndex);
    const row = rows.find((candidate) => String(candidate && candidate.id || '') === wantedRow) || rows[rowIndex] || null;
    if (!row) return null;

    let cells = [];
    try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
    const wantedColumn = String(columnIndex);
    return cells.find((candidate) => String(candidate && candidate.id || '') === wantedColumn) || cells[columnIndex] || null;
  }

  function getSoomarGridCellText(grid, rowIndex, columnIndex) {
    const cell = findSoomarGridCell(grid, rowIndex, columnIndex);
    return cell ? String(getNodeText(cell) || '').replace(/\s+/g, ' ').trim() : '';
  }

  function formatSoomarGridItem(rowIndex) {
    const numeric = Math.max(0, Math.floor(Number(rowIndex) || 0)) + 1;
    return String(numeric).padStart(3, '0');
  }

  function getSoomarGridRowItem(grid, rowIndex) {
    return String(getSoomarGridCellText(grid, rowIndex, 0) || '').replace(/\s+/g, ' ').trim();
  }

  function isSoomarExpectedGridRow(grid, rowIndex) {
    if (!grid) return false;
    return getSoomarGridRowItem(grid, rowIndex) === formatSoomarGridItem(rowIndex);
  }

  function getSoomarGridCellSlotName(rowIndex, columnIndex) {
    return 'cell-widget' + String(rowIndex) + '|' + String(columnIndex);
  }

  function getSoomarControlName(node) {
    if (!node) return '';
    try { return String(node.getAttribute && node.getAttribute('name') || node.name || '').trim(); } catch (_) { return ''; }
  }

  function findSoomarNamedGridControl(doc, editorName) {
    const wanted = String(editorName || '').trim();
    if (!doc || !wanted) return null;
    const matches = [];
    for (const root of collectRoots(doc)) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('[name]')); } catch (_) {}
      for (const node of nodes) {
        if (getSoomarControlName(node) !== wanted) continue;
        matches.push(node);
      }
    }
    if (!matches.length) return null;
    const score = (node) => {
      let tag = '';
      try { tag = String(node.tagName || '').toUpperCase(); } catch (_) {}
      if (tag === 'WA-TEXT-INPUT' || tag === 'WA-NUMBER-INPUT' || tag === 'WA-DATE-INPUT') return 30;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return 25;
      if (tag === 'WA-BUTTON') return 5;
      return 10;
    };
    matches.sort((a, b) => score(b) - score(a));
    return matches[0] || null;
  }

  function shouldUseSoomarCodeKeyboardFallback(doc, editorName) {
    const control = findSoomarNamedGridControl(doc, editorName);
    if (!control) return false;
    let tag = '';
    try { tag = String(control.tagName || '').toUpperCase(); } catch (_) {}
    return tag === 'WA-BUTTON' && !getSoomarGridEditableFromNode(control);
  }

  async function typeSoomarCodeWithTrustedKeys(value, onTrustedKey) {
    if (typeof onTrustedKey !== 'function') return false;
    const text = String(value == null ? '' : value);
    if (!text) return false;
    for (const char of text) {
      let ok = false;
      try { ok = !!(await Promise.resolve(onTrustedKey(char))); } catch (_) { ok = false; }
      if (!ok) return false;
    }
    return true;
  }

  function getSoomarGridEditableFromNode(node) {
    if (!node) return null;
    let tag = '';
    try { tag = String(node.tagName || '').toUpperCase(); } catch (_) {}
    if (tag === 'INPUT' || tag === 'TEXTAREA') return isControlLocked(node) ? null : node;
    try {
      if (node.getAttribute && String(node.getAttribute('contenteditable') || '').toLowerCase() === 'true' && !isControlLocked(node)) return node;
    } catch (_) {}
    const inner = getInnerEditable(node);
    if (inner && !isControlLocked(inner)) return inner;
    try {
      const nested = node.querySelector && node.querySelector('input:not([disabled]):not([readonly]),textarea:not([disabled]):not([readonly]),[contenteditable="true"]');
      if (nested && !isControlLocked(nested)) return nested;
    } catch (_) {}
    return null;
  }

  function isSoomarGridEditorFocused(node) {
    if (!node) return false;
    try {
      if (typeof node.matches === 'function' && node.matches(':focus')) return true;
    } catch (_) {}
    try {
      if (node.shadowRoot && node.shadowRoot.activeElement) return true;
    } catch (_) {}
    try {
      const root = typeof node.getRootNode === 'function' ? node.getRootNode() : null;
      if (root && root.activeElement === node) return true;
    } catch (_) {}
    return false;
  }

  function findSoomarGridCellEditor(grid, rowIndex, columnIndex, editorName) {
    if (!grid) return null;
    const wantedName = String(editorName || '').trim();
    const slotName = getSoomarGridCellSlotName(rowIndex, columnIndex);
    const cell = findSoomarGridCell(grid, rowIndex, columnIndex);

    if (cell) {
      try {
        const slot = cell.querySelector('slot[name="' + slotName.replace(/"/g, '\\"') + '"]');
        if (slot && typeof slot.assignedElements === 'function') {
          const assigned = slot.assignedElements({ flatten: true });
          for (const node of assigned) {
            const editable = getSoomarGridEditableFromNode(node);
            if (editable) return editable;
          }
        }
      } catch (_) {}
    }

    try {
      const host = grid.querySelector('[slot="' + slotName.replace(/"/g, '\\"') + '"]');
      const editable = getSoomarGridEditableFromNode(host);
      if (editable) return editable;
    } catch (_) {}

    // O editor do tgrid é criado em um wa-dialog irmão da grade (ex.: COMP7500),
    // não necessariamente dentro do Shadow DOM de COMP6050. Os COMP750x são
    // reciclados, então a identidade estável é o name AdvPL (M->PV7_*).
    const searchRoot = grid.ownerDocument || grid;
    if (wantedName) {
      const namedControl = findSoomarNamedGridControl(searchRoot, wantedName);
      const namedEditable = getSoomarGridEditableFromNode(namedControl);
      if (namedEditable && (isSoomarGridEditorFocused(namedControl) || isSoomarGridEditorFocused(namedEditable))) return namedEditable;
    }
    const roots = collectRoots(searchRoot);
    for (const root of roots) {
      let candidates = [];
      try {
        candidates = Array.from(root.querySelectorAll('input:not([disabled]):not([readonly]),textarea:not([disabled]):not([readonly]),[contenteditable="true"],wa-text-input,wa-number-input,wa-date-input'));
      } catch (_) {}
      for (const candidate of candidates) {
        let slot = '';
        try { slot = String(candidate.getAttribute && candidate.getAttribute('slot') || ''); } catch (_) {}
        if (slot && slot !== slotName) continue;
        if (wantedName) {
          const candidateName = getSoomarControlName(candidate);
          let parentName = '';
          try {
            const rootNode = typeof candidate.getRootNode === 'function' ? candidate.getRootNode() : null;
            parentName = getSoomarControlName(rootNode && rootNode.host);
          } catch (_) {}
          if (candidateName !== wantedName && parentName !== wantedName) continue;
        }
        const editable = getSoomarGridEditableFromNode(candidate);
        if (!editable) continue;
        if (slot === slotName) return editable;
        // O tgrid pode criar o editor ativo sem atributo slot. Nesse caso,
        // aceitamos somente o WA/input que realmente está com foco, evitando
        // confundir com outros campos visíveis da tela (ex.: colaborador).
        if (!slot && isSoomarGridEditorFocused(candidate)) return editable;
      }
    }
    return null;
  }

  async function waitForSoomarGridCellEditor(grid, rowIndex, columnIndex, editorName, timeoutMs, signal, pollMs) {
    const timeout = Math.max(100, Number(timeoutMs) || 1500);
    const every = normalizeSoomarStepDelayMs(pollMs);
    const startedAt = Date.now();
    for (;;) {
      throwIfAborted(signal);
      const editor = findSoomarGridCellEditor(grid, rowIndex, columnIndex, editorName);
      if (editor) return editor;
      if (Date.now() - startedAt >= timeout) return null;
      await abortableSleep(every, signal);
    }
  }

  function dispatchSoomarGridCellEditGesture(cell) {
    if (!cell) return false;
    let target = cell;
    try { target = cell.querySelector('div') || cell; } catch (_) {}
    if (!dispatchWaButtonGesture(target)) return false;

    try {
      const view = getElementView(target);
      const MouseCtor = view && view.MouseEvent ? view.MouseEvent : (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
      if (MouseCtor && typeof target.dispatchEvent === 'function') {
        const rect = target.getBoundingClientRect ? target.getBoundingClientRect() : null;
        const init = {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: view || null,
          detail: 2,
          button: 0,
          buttons: 0,
          clientX: rect && Number.isFinite(rect.left) ? rect.left + ((rect.width || 0) / 2) : 0,
          clientY: rect && Number.isFinite(rect.top) ? rect.top + ((rect.height || 0) / 2) : 0
        };
        target.dispatchEvent(new MouseCtor('dblclick', init));
      }
    } catch (_) {}
    return true;
  }

  function getSoomarGridEditorInputValue(editable, kind, value) {
    const text = String(value == null ? '' : value);
    if (String(kind || '').toLowerCase() !== 'date') return text;
    let inputType = '';
    try { inputType = String(editable && (editable.type || (editable.getAttribute && editable.getAttribute('type'))) || '').toLowerCase(); } catch (_) {}
    if (inputType !== 'date') return text;
    const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return match ? match[3] + '-' + match[2] + '-' + match[1] : text;
  }

  function setSoomarGridEditableValue(editable, value, kind) {
    if (!editable || isControlLocked(editable)) return false;
    const text = getSoomarGridEditorInputValue(editable, kind, value);
    let inputType = '';
    try { inputType = String(editable.type || (editable.getAttribute && editable.getAttribute('type')) || '').toLowerCase(); } catch (_) {}
    try { if (typeof editable.focus === 'function') editable.focus(); } catch (_) {}
    try { if (typeof editable.select === 'function') editable.select(); } catch (_) {}

    if (String(kind || '').toLowerCase() === 'date' && inputType === 'date') {
      if (!setNativeEditableValue(editable, text)) return false;
      dispatchSyntheticEvent(editable, 'input', { data: text, inputType: 'insertText' });
      dispatchSyntheticEvent(editable, 'change');
      try { return String(editable.value == null ? '' : editable.value) === text; } catch (_) { return true; }
    }

    if (!setNativeEditableValue(editable, '')) return false;
    dispatchSyntheticEvent(editable, 'input', { data: '', inputType: 'deleteContentBackward' });

    let current = '';
    for (const char of text) {
      dispatchSyntheticEvent(editable, 'keydown', { key: char, data: char });
      dispatchSyntheticEvent(editable, 'beforeinput', { data: char, inputType: 'insertText' });
      current += char;
      if (!setNativeEditableValue(editable, current)) return false;
      dispatchSyntheticEvent(editable, 'input', { data: char, inputType: 'insertText' });
      dispatchSyntheticEvent(editable, 'keyup', { key: char, data: char });
    }
    dispatchSyntheticEvent(editable, 'change');
    return true;
  }

  function isSoomarGridCellCommitted(grid, rowIndex, step) {
    const rendered = getSoomarGridCellText(grid, rowIndex, step.columnIndex);
    if (step.kind === 'money') {
      return parseProtheusMoneyToCents(rendered) === parseProtheusMoneyToCents(step.value);
    }
    return normalizeText(rendered) === normalizeText(step.value);
  }

  async function fillSoomarGridCell(doc, rowIndex, step, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedDoubleClick = typeof opts.onTrustedDoubleClick === 'function' ? opts.onTrustedDoubleClick : null;
    const onTrustedKey = typeof opts.onTrustedKey === 'function' ? opts.onTrustedKey : null;
    const onTrustedText = typeof opts.onTrustedText === 'function' ? opts.onTrustedText : null;
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const maxAttempts = 2;

    throwIfAborted(signal);
    const grid = findSoomarExpenseGrid(source);
    if (!grid) throw new Error('Soomar: a grade COMP6050 deixou de estar disponível durante o preenchimento.');
    const cell = findSoomarGridCell(grid, rowIndex, step.columnIndex);
    if (!cell) throw new Error('Soomar: célula ' + step.label + ' da linha 001 não foi encontrada na grade COMP6050.');

    await applySoomarStepDelay(stepDelayMs, signal);

    let activation = 'synthetic-double-click';
    let activated = false;
    if (onTrustedDoubleClick) {
      activation = 'trusted-double-click';
      activated = !!(await Promise.resolve(onTrustedDoubleClick(cell)));
      emitDiagnostic(onLog, 'SOOMAR_GRID_TRUSTED_DOUBLE_CLICK', 'Duplo clique confiável enviado para ativar a célula.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        activated
      });
    }
    if (!activated) {
      activated = dispatchSoomarGridCellEditGesture(cell);
      emitDiagnostic(onLog, 'SOOMAR_GRID_SYNTHETIC_ACTIVATION', 'Fallback sintético usado para ativar a célula.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        activated
      });
    }

    await applySoomarStepDelay(stepDelayMs, signal);
    let editor = await waitForSoomarGridCellEditor(grid, rowIndex, step.columnIndex, step.editorName, 2200, signal, stepDelayMs);
    if (!editor) {
      emitDiagnostic(onLog, 'SOOMAR_GRID_EDITOR_RECOVERY', 'Editor não apareceu após duplo clique; executando uma única recuperação com F2.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        attempt: 1,
        maxAttempts,
        activation
      });
      let keySent = false;
      if (onTrustedKey) keySent = !!(await Promise.resolve(onTrustedKey('F2')));
      if (!keySent) {
        dispatchSyntheticEvent(cell, 'keydown', { key: 'F2', code: 'F2' });
        dispatchSyntheticEvent(cell, 'keyup', { key: 'F2', code: 'F2' });
      }
      await applySoomarStepDelay(stepDelayMs, signal);
      editor = await waitForSoomarGridCellEditor(grid, rowIndex, step.columnIndex, step.editorName, 1800, signal, stepDelayMs);
    }

    if (!editor && step.kind === 'code' && shouldUseSoomarCodeKeyboardFallback(source, step.editorName)) {
      emitDiagnostic(onLog, 'SOOMAR_GRID_CODE_FALLBACK', 'Tipo Despesa expôs apenas o controle auxiliar; digitando o código por teclado confiável na célula ativa.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        editorName: step.editorName,
        value: step.value
      });
      await applySoomarStepDelay(stepDelayMs, signal);
      let typed = false;
      if (onTrustedKey) typed = await typeSoomarCodeWithTrustedKeys(step.value, onTrustedKey);
      if (typed) {
        await applySoomarStepDelay(stepDelayMs, signal);
        let enterSent = false;
        try { enterSent = !!(await Promise.resolve(onTrustedKey('Enter'))); } catch (_) { enterSent = false; }
        await applySoomarStepDelay(stepDelayMs, signal);
        const committedByKeyboard = await waitForCondition(() => {
          const currentGrid = findSoomarExpenseGrid(source);
          return !!currentGrid && isSoomarGridCellCommitted(currentGrid, rowIndex, step);
        }, 5000, 120, signal);
        if (committedByKeyboard) {
          emitDiagnostic(onLog, 'SOOMAR_GRID_CODE_SET', 'Tipo Despesa preenchido e validado pelo fallback de teclado confiável.', {
            rowIndex,
            columnIndex: step.columnIndex,
            label: step.label,
            value: step.value,
            enterSent
          });
          return true;
        }
      }
    }

    if (!editor) {
      emitDiagnostic(onLog, 'SOOMAR_GRID_EDITOR_MISSING', 'Editor da célula não apareceu após duplo clique confiável e recuperação F2.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        editorName: step.editorName,
        attempt: 2,
        maxAttempts
      });
      return false;
    }

    emitDiagnostic(onLog, 'SOOMAR_GRID_EDITOR_READY', 'Editor da célula localizado após ativação.', {
      rowIndex,
      columnIndex: step.columnIndex,
      label: step.label,
      editorName: step.editorName,
      editor: describeActionTarget(editor)
    });

    await applySoomarStepDelay(stepDelayMs, signal);
    let valueSet = false;
    if (onTrustedText) {
      try { if (typeof editor.focus === 'function') editor.focus(); } catch (_) {}
      try { if (typeof editor.select === 'function') editor.select(); } catch (_) {}
      try { valueSet = !!(await Promise.resolve(onTrustedText(String(step.value == null ? '' : step.value)))); } catch (_) { valueSet = false; }
      if (valueSet) {
        await applySoomarStepDelay(stepDelayMs, signal);
        let editorValue = '';
        try { editorValue = String(editor.value == null ? '' : editor.value); } catch (_) {}
        if (step.kind === 'money') valueSet = parseProtheusMoneyToCents(editorValue) === parseProtheusMoneyToCents(step.value);
        else valueSet = normalizeText(editorValue) === normalizeText(step.value);
      }
      emitDiagnostic(onLog, 'SOOMAR_GRID_TRUSTED_TEXT', 'Texto confiável enviado ao editor ativo da célula.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        value: step.value,
        trusted: valueSet,
        editor: describeActionTarget(editor)
      });
    }
    if (!valueSet) valueSet = setSoomarGridEditableValue(editor, step.value, step.kind);
    if (!valueSet) return false;

    // A digitação acima altera o valor; um Enter confiável consolida a
    // edição no componente quando o Protheus exige uma tecla real.
    await applySoomarStepDelay(stepDelayMs, signal);
    let enterCommitted = false;
    if (onTrustedKey) {
      try { enterCommitted = !!(await Promise.resolve(onTrustedKey('Enter'))); } catch (_) {}
    }
    if (!enterCommitted) {
      dispatchSyntheticEvent(editor, 'keydown', { key: 'Enter', code: 'Enter' });
      dispatchSyntheticEvent(editor, 'keyup', { key: 'Enter', code: 'Enter' });
    }
    try { if (typeof editor.blur === 'function') editor.blur(); } catch (_) {}

    await applySoomarStepDelay(stepDelayMs, signal);
    const committed = await waitForCondition(() => {
      const currentGrid = findSoomarExpenseGrid(source);
      return !!currentGrid && isSoomarGridCellCommitted(currentGrid, rowIndex, step);
    }, 5000, 120, signal);
    if (committed) {
      emitDiagnostic(onLog, 'SOOMAR_GRID_CELL_SET', 'Célula da primeira despesa preenchida e validada.', {
        rowIndex,
        columnIndex: step.columnIndex,
        label: step.label,
        value: step.value,
        attempt: 1
      });
      return true;
    }

    emitDiagnostic(onLog, 'SOOMAR_GRID_COMMIT_MISSING', 'Editor recebeu o valor, mas a célula não confirmou o conteúdo renderizado.', {
      rowIndex,
      columnIndex: step.columnIndex,
      label: step.label,
      value: step.value
    });
    return false;
  }

  async function fillSoomarExpenseRow(doc, row, rowIndex, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedDoubleClick = typeof opts.onTrustedDoubleClick === 'function' ? opts.onTrustedDoubleClick : null;
    const onTrustedKey = typeof opts.onTrustedKey === 'function' ? opts.onTrustedKey : null;
    const onTrustedText = typeof opts.onTrustedText === 'function' ? opts.onTrustedText : null;
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const plan = buildSoomarFirstExpenseCellPlan(row);
    const item = formatSoomarGridItem(rowIndex);

    throwIfAborted(signal);
    const grid = await waitForElement(source, findSoomarExpenseGrid, stepDelayMs, signal);
    if (!grid) throw new Error('Soomar: a grade COMP6050 não foi encontrada na tela de inclusão.');
    if (!isSoomarExpectedGridRow(grid, rowIndex)) {
      throw new Error('Soomar: a linha ' + item + ' não está disponível/identificada corretamente; preenchimento interrompido para evitar sobreposição.');
    }
    await applySoomarStepDelay(stepDelayMs, signal);

    for (let index = 0; index < plan.length; index++) {
      const step = plan[index];
      throwIfAborted(signal);
      const currentGrid = findSoomarExpenseGrid(source);
      if (!currentGrid || !isSoomarExpectedGridRow(currentGrid, rowIndex)) {
        throw new Error('Soomar: a linha ativa esperada ' + item + ' mudou antes de ' + step.label + '; rotina interrompida para evitar sobrescrever outra linha.');
      }
      onStatus('SOOMAR — linha ' + item + ': preenchendo ' + step.label + ' (' + (index + 1) + '/' + plan.length + ')...');
      const ok = await fillSoomarGridCell(source, rowIndex, step, { signal, onLog, onTrustedDoubleClick, onTrustedKey, onTrustedText, stepDelayMs });
      if (!ok) throw new Error('Soomar: não foi possível preencher/confirmar ' + step.label + ' na linha ' + item + '.');
    }

    const expectedDescription = String(row && row.description || '').replace(/\s+/g, ' ').trim();
    if (expectedDescription) {
      await applySoomarStepDelay(stepDelayMs, signal);
      const descriptionReady = await waitForCondition(
        () => {
          const currentGrid = findSoomarExpenseGrid(source);
          return !!currentGrid && isSoomarExpectedGridRow(currentGrid, rowIndex) && normalizeText(getSoomarGridCellText(currentGrid, rowIndex, 3)) === normalizeText(expectedDescription);
        },
        5000,
        Math.max(100, stepDelayMs),
        signal
      );
      if (!descriptionReady) {
        throw new Error('Soomar: Tipo Despesa foi preenchido, mas a descrição automática da linha ' + item + ' não ficou como "' + expectedDescription + '".');
      }
    }

    emitDiagnostic(onLog, 'SOOMAR_EXPENSE_ROW_COMPLETE', 'Linha da prestação de contas preenchida e validada.', {
      rowIndex,
      item,
      dateText: row.dateText,
      typeCode: row.typeCode,
      description: row.description,
      valueCents: row.valueCents,
      receiptNumber: row.receiptNumber,
      observation: row.observation
    });
    return { ok: true, rowIndex, item, fields: plan };
  }

  async function runSoomarFirstExpenseRow(doc, row, options) {
    const opts = options || {};
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    onStatus('SOOMAR — preparando primeira linha da prestação de contas...');
    const result = await fillSoomarExpenseRow(doc, row, 0, opts);
    emitDiagnostic(typeof opts.onLog === 'function' ? opts.onLog : function () {}, 'SOOMAR_FIRST_ROW_COMPLETE', 'Primeira linha da prestação de contas preenchida e validada.', {
      dateText: row && row.dateText,
      typeCode: row && row.typeCode,
      description: row && row.description,
      valueCents: row && row.valueCents,
      receiptNumber: row && row.receiptNumber,
      observation: row && row.observation
    });
    onStatus('SOOMAR — linha 001 preenchida para conferência.');
    return result;
  }

  async function runSoomarExpenseRows(doc, rows, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const onTrustedKey = typeof opts.onTrustedKey === 'function' ? opts.onTrustedKey : null;
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);
    const expenses = Array.isArray(rows) ? rows : [];
    if (!expenses.length) throw new Error('Soomar: não há despesas com valor para lançar.');

    onStatus('SOOMAR — preparando ' + expenses.length + ' linha(s) da prestação de contas...');
    const grid = await waitForElement(source, findSoomarExpenseGrid, stepDelayMs, signal);
    if (!grid) throw new Error('Soomar: a grade COMP6050 não foi encontrada na tela de inclusão.');

    for (let rowIndex = 0; rowIndex < expenses.length; rowIndex++) {
      throwIfAborted(signal);
      const item = formatSoomarGridItem(rowIndex);
      const rowReady = await waitForCondition(() => {
        const currentGrid = findSoomarExpenseGrid(source);
        return !!currentGrid && isSoomarExpectedGridRow(currentGrid, rowIndex);
      }, 5000, Math.max(100, stepDelayMs), signal);
      if (!rowReady) {
        throw new Error('Soomar: a linha ' + item + ' não apareceu como esperado; rotina interrompida para evitar sobreposição.');
      }

      await fillSoomarExpenseRow(source, expenses[rowIndex], rowIndex, opts);

      if (rowIndex >= expenses.length - 1) continue;
      await applySoomarStepDelay(stepDelayMs, signal);

      const currentGrid = findSoomarExpenseGrid(source);
      const focusTarget = findSoomarGridCell(currentGrid, rowIndex, 0) || currentGrid;
      let gridFocused = false;
      if (focusTarget && onTrustedClick) {
        try { gridFocused = !!(await Promise.resolve(onTrustedClick(focusTarget))); } catch (_) { gridFocused = false; }
      }
      if (!gridFocused && focusTarget) {
        try { if (typeof focusTarget.focus === 'function') focusTarget.focus(); } catch (_) {}
        try { dispatchSyntheticEvent(focusTarget, 'click'); } catch (_) {}
      }
      emitDiagnostic(onLog, 'SOOMAR_GRID_FOCUS_BEFORE_ARROW', 'Grade refocada antes de solicitar a próxima linha.', {
        completedItem: item,
        nextItem: formatSoomarGridItem(rowIndex + 1),
        trusted: gridFocused,
        targetColumn: 0
      });
      await applySoomarStepDelay(stepDelayMs, signal);

      let arrowSent = false;
      if (onTrustedKey) {
        try { arrowSent = !!(await Promise.resolve(onTrustedKey('ArrowDown'))); } catch (_) { arrowSent = false; }
      }
      if (!arrowSent) {
        const currentGrid = findSoomarExpenseGrid(source);
        dispatchSyntheticEvent(currentGrid, 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
        dispatchSyntheticEvent(currentGrid, 'keyup', { key: 'ArrowDown', code: 'ArrowDown' });
      }
      emitDiagnostic(onLog, 'SOOMAR_NEXT_ROW_REQUESTED', 'Seta para baixo enviada para criar/avançar à próxima linha.', {
        completedItem: item,
        nextItem: formatSoomarGridItem(rowIndex + 1),
        trusted: arrowSent
      });

      await applySoomarStepDelay(stepDelayMs, signal);
      const nextReady = await waitForCondition(() => {
        const currentGrid = findSoomarExpenseGrid(source);
        return !!currentGrid && isSoomarExpectedGridRow(currentGrid, rowIndex + 1);
      }, 5000, Math.max(100, stepDelayMs), signal);
      if (!nextReady) {
        throw new Error('Soomar: a próxima linha ' + formatSoomarGridItem(rowIndex + 1) + ' não foi criada/identificada após ArrowDown.');
      }
    }

    emitDiagnostic(onLog, 'SOOMAR_ALL_ROWS_COMPLETE', 'Todas as despesas foram preenchidas e validadas sem acionar confirmação final.', {
      total: expenses.length,
      lastItem: formatSoomarGridItem(expenses.length - 1)
    });
    onStatus('SOOMAR — ' + expenses.length + ' despesa(s) preenchida(s) para conferência.');
    return { ok: true, total: expenses.length, lastItem: formatSoomarGridItem(expenses.length - 1) };
  }



  // 7.1.4 — Reembolso manual: releitura integral da grade antes de qualquer gravação.
  function validateManualReimbursementGrid(expected, actual) {
    const errors=[];let totalCents=0;
    const rows=expected?.rows||[], found=actual?.rows||[];
    if(!/^\d{6}$/.test(String(expected?.collaboratorCode||''))||actual?.collaboratorCode!==expected.collaboratorCode)errors.push('Colaborador divergente.');
    if(!rows.length||found.length!==rows.length)errors.push('Quantidade de linhas divergente: '+found.length+' / '+rows.length+'.');
    const text=v=>String(v??'').replace(/\s+/g,' ').trim();
    for(let i=0;i<found.length;i++){
      const f=found[i],e=rows[i],item=formatSoomarGridItem(i);
      const cents=parseManualReimbursementMoney(text(f.value));
      if(cents===null)errors.push('Linha '+item+': valor inválido na grade.');else totalCents+=cents;
      if(!e)continue;
      const pairs=[['item',item],['dateText',e.dateText],['typeCode',e.typeCode],['receiptNumber',e.receiptNumber],['observation',e.observation]];
      for(const [key,wanted] of pairs){
        const comparable=v=>key==='observation'?text(v).normalize('NFC').toLocaleUpperCase('pt-BR'):text(v);
        if(comparable(f[key])!==comparable(wanted))errors.push('Linha '+item+': '+key+' divergente.');
      }
      if(cents!==e.valueCents)errors.push('Linha '+item+': valor divergente.');
      if(!text(f.description))errors.push('Linha '+item+': descrição automática ausente.');
      for(const k of ['quantityKm','valueKm'])if(f[k]==null||!/^(?:\s*|0+(?:[.,]0+)?)$/.test(text(f[k])))errors.push('Linha '+item+': '+k+' não zerado ou ilegível.');
    }
    const expectedTotal=rows.reduce((sum,r)=>sum+r.valueCents,0);
    if(!Number.isSafeInteger(totalCents)||!Number.isSafeInteger(expectedTotal)||expectedTotal!==expected.totalCents||totalCents!==expectedTotal)errors.push('Total divergente: '+totalCents+' / '+expectedTotal+' centavos.');
    return {ok:errors.length===0,errors,totalCents,expectedTotal,actualCount:found.length,expectedCount:rows.length};
  }
  function readManualReimbursementGrid(doc){
    const grid=findSoomarExpenseGrid(doc),control=findSoomarCollaboratorCodeControl(doc);
    if(!grid?.shadowRoot||!control)throw Error('Reembolso: grade ou colaborador não identificado.');
    const trs=[...grid.shadowRoot.querySelectorAll('tbody tr')];
    const rows=trs.map((tr,i)=>{
      const cells=[...tr.querySelectorAll('td')];
      const read=j=>{const cell=cells.find(c=>String(c.id||'')===String(j))||cells[j];if(!cell)throw Error('Reembolso: célula '+j+' da linha '+(i+1)+' ausente.');return String(getNodeText(cell)||'').replace(/\s+/g,' ').trim();};
      return {item:read(0),dateText:read(1),typeCode:read(2),description:read(3),quantityKm:read(4),valueKm:read(5),value:read(6),receiptNumber:read(7),observation:read(8)};
    });
    return {collaboratorCode:readSoomarCollaboratorCode(control),rows};
  }
  function manualReimbursementButton(doc,id,label){return findActiveElementByExactId(doc,id,'WA-BUTTON',node=>getSoomarSemanticLabels(node).includes(normalizeSoomarSemanticLabel(label)));}
  async function runManualReimbursementSave(doc,expected,options){
    const opts=options||{},signal=opts.signal,log=opts.onLog||(()=>{}),status=opts.onStatus||(()=>{});
    const check=()=>{throwIfAborted(signal);if(opts.checkEnvironment)opts.checkEnvironment();};
    const mark=async(stage)=>{check();await opts.onStage?.(stage);check();};
    const wait=async(test,ms,message)=>{if(!await waitForStableCondition(()=>{check();return test();},ms,150,450,signal))throw Error(message);check();};
    const fresh=()=>{check();return readManualReimbursementGrid(doc);};
    const verify=()=>{const actual=fresh();const result=validateManualReimbursementGrid(expected,actual);return {actual,result,expected:{collaboratorCode:expected.collaboratorCode,rows:expected.rows.map(r=>({dateText:r.dateText,typeCode:r.typeCode,valueCents:r.valueCents,receiptNumber:r.receiptNumber,observation:r.observation}))}};};
    check();
    await wait(()=>!!findSoomarExpenseGrid(doc)&&!!findSoomarCollaboratorCodeControl(doc)&&!hasSantanderBankBlockingAlert(doc),15000,'Reembolso: grade da inclusão não ficou disponível.');
    const initial=fresh();
    if(initial.collaboratorCode!==expected.collaboratorCode||initial.rows.length!==1||initial.rows[0].item!=='001'||initial.rows[0].typeCode||initial.rows[0].receiptNumber||initial.rows[0].observation||!/^\s*(?:0+(?:[.,]0+)?)?\s*$/.test(initial.rows[0].value))throw Error('Reembolso: formulário não está vazio ou colaborador divergente; não será sobrescrito.');
    // A descrição da lista é informativa. O código é validado na preparação e a descrição é gerada pelo ERP.
    const expenses=expected.rows.map(r=>({...r,mappingFound:true,description:''}));
    await runSoomarExpenseRows(doc,expenses,opts);check();
    status('REEMBOLSO — relendo todas as despesas e somando os valores…');
    let validation;
    const stable=await waitForStableCondition(()=>{if(hasSantanderBankBlockingAlert(doc))return false;validation=verify();return validation.result.ok;},5000,200,600,signal);
    check();validation=verify();log('REIMBURSEMENT_FINAL_VALIDATION','Conferência de todos os campos e soma em centavos antes da gravação.',validation);
    if(!stable||!validation.result.ok||hasSantanderBankBlockingAlert(doc))throw Error('Reembolso: conferência final falhou. '+validation.result.errors.join(' ')+' Nada foi confirmado.');
    if(findSoomarFinalYesButton(doc)||findSoomarPostSubmitCloseButton(doc))throw Error('Reembolso: há uma confirmação anterior aberta.');
    const click=async(target)=>{check();if(!target||!opts.onTrustedClick)throw Error('Reembolso: botão não identificado com segurança.');const accepted=await opts.onTrustedClick(target);check();return accepted;};
    await mark('confirmar-solicitado');
    // Revalidar depois da persistência do estado e imediatamente antes do clique único.
    validation=verify();if(!validation.result.ok||hasSantanderBankBlockingAlert(doc))throw Error('Reembolso: a grade mudou antes de salvar.');
    const confirm=manualReimbursementButton(doc,'COMP6056','Confirmar');
    if(!confirm)throw Error('Reembolso: Confirmar COMP6056 não identificado.');
    status('REEMBOLSO — Confirmar (clique único)…');
    const accepted=await click(confirm);log('REIMBURSEMENT_SAVE_CLICK','Confirmar acionado uma única vez.',{accepted,target:describeActionTarget(confirm)});
    await wait(()=>!!findSoomarFinalYesButton(doc)&&!findSoomarPostSubmitCloseButton(doc),15000,'Reembolso: confirmação Sim não apareceu; confira antes de repetir.');
    // O mesmo fluxo nativo de gravação do Soomar exige Sim. Não abre nem marca a rotina de aprovação.
    await mark('sim-solicitado');
    const yes=findSoomarFinalYesButton(doc);if(!yes||findSoomarPostSubmitCloseButton(doc))throw Error('Reembolso: confirmação mudou antes de Sim.');
    status('REEMBOLSO — confirmando a gravação (clique único)…');
    const yesAccepted=await click(yes);log('REIMBURSEMENT_SAVE_YES','Sim acionado uma única vez.',{accepted:yesAccepted,target:describeActionTarget(yes)});
    await wait(()=>!findSoomarFinalYesButton(doc)&&!!findSoomarPostSubmitCloseButton(doc)&&!hasSantanderBankBlockingAlert(doc),45000,'Reembolso: retorno final da gravação não confirmado; não repita sem conferir.');
    await mark('retorno-gravacao-confirmado');
    log('REIMBURSEMENT_SAVE_RETURN','Retorno final Fechar observado, conforme fluxo Soomar; sem aprovação ou anexação.',{collaboratorCode:expected.collaboratorCode,totalCents:validation.result.totalCents});
    return {ok:true,totalCents:validation.result.totalCents,approvalRows:expected.rows.map((r,i)=>({...r,description:validation.actual.rows[i].description}))};
  }
  // 7.1.5 — consulta somente de leitura da listagem de solicitações.
  // Não escolhe uma linha por índice nem clica em uma solicitação alternativa.
  function readManualReimbursementBrowse(doc,allowLostFocus=false){
    if(findSoomarExpenseGrid(doc)||findSoomarCollaboratorCodeControl(doc)||findSoomarFinalYesButton(doc)||findSoomarPostSubmitCloseButton(doc)||hasSantanderBankBlockingAlert(doc))return null;
    const matches=[],seen=new Set();
    for(const root of collectRoots(doc))for(const grid of root.querySelectorAll('wa-tgrid,wa-tcbrowse')){
      if(seen.has(grid))continue;seen.add(grid);
      if(!grid.shadowRoot||!isElementStateActive(grid))continue;
      const cols=invoiceOrderColumns(grid.shadowRoot,{code:['codigo'],date:['data'],type:['tipo'],collaborator:['colaborador'],name:['nome']});
      if(!cols)continue;
      let scope=grid;
      for(let i=0;scope&&i<40&&String(scope.tagName).toUpperCase()!=='WA-DIALOG';i++)scope=getComposedParentForState(scope);
      if(!scope)continue;
      const include=findUniqueSoomarSemanticElement(scope,'wa-button','Incluir');
      const other=findUniqueSoomarSemanticElement(scope,'wa-button','Outras Ações');
      // Após abrir o menu, o botão pode estar bloqueado ou perder o foco.
      if(!allowLostFocus&&(!include||!other))continue;
      const rows=[];let invalid=false;
      for(const row of grid.shadowRoot.querySelectorAll('tbody tr')){
        const get=k=>invoiceOrderCellValue(invoiceOrderCell(row,cols[k]));
        const code=get('code'),collaborator=get('collaborator'),date=get('date'),type=get('type'),name=get('name');
        if(!code&&!collaborator&&!date&&!type&&!name)continue;
        if(!/^\d{6}$/.test(code)||!/^\d{6}$/.test(collaborator)){invalid=true;break;}
        const selected=isTableRowSelected(row)||(allowLostFocus&&row.classList.contains('lost-selected-row'));
        rows.push({code,collaborator,date,type,name,selected});
      }
      if(invalid||new Set(rows.map(r=>r.code)).size!==rows.length)continue;
      const selected=rows.filter(r=>r.selected);
      matches.push({grid,include,other,rows,selected:selected.length===1?selected[0]:null});
    }
    return matches.length===1?matches[0]:null;
  }
  function manualReimbursementSelectionValid(before,selected,expected){
    return !!(before&&Array.isArray(before.codes)&&selected&&/^\d{6}$/.test(selected.code)&&
      !before.codes.includes(selected.code)&&selected.collaborator===expected.collaboratorCode&&
      normalizeSoomarSemanticLabel(selected.type)==='reembolso');
  }
  function findManualReimbursementAnexos(doc){
    const found=[],seen=new Set();
    for(const root of collectRoots(doc))for(const node of root.querySelectorAll('wa-menu-popup[active] > wa-menu-popup-item')){
      if(seen.has(node))continue;seen.add(node);
      if(node.getAttribute('data-advpl')==='tmenuitem'&&isElementStateActive(node)&&!isControlLocked(node)&&getSoomarSemanticLabels(node).includes('anexos'))found.push(node);
    }
    return found.length===1?found[0]:null;
  }
  async function captureManualReimbursementBrowse(doc,opts){
    const signal=opts.signal,log=opts.onLog||(()=>{});let current;
    const ok=await waitForStableCondition(()=>{current=readManualReimbursementBrowse(doc);return !!current;},5000,200,450,signal);
    throwIfAborted(signal);opts.checkEnvironment?.();
    const snapshot=ok&&current?{codes:current.rows.map(r=>r.code),selected:current.selected}:null;
    log('REIMBURSEMENT_BROWSE_BEFORE','Listagem antes da inclusão; códigos visíveis e seleção anterior.',{snapshot,grid:describeActionTarget(current?.grid)});
    return snapshot;
  }
  async function openManualReimbursementAttachments(doc,expected,before,opts){
    const signal=opts.signal,log=opts.onLog||(()=>{}),status=opts.onStatus||(()=>{});
    const check=()=>{throwIfAborted(signal);opts.checkEnvironment?.();};
    const mark=async v=>{check();await opts.onStage?.(v);check();};
    const click=async(target,label)=>{check();if(!target||!opts.onTrustedClick)throw Error('Reembolso gravado: controle '+label+' não identificado.');const accepted=await opts.onTrustedClick(target,{issGuard:true,noScroll:true});check();log('REIMBURSEMENT_ATTACHMENT_ACTION',label,{accepted,target:describeActionTarget(target)});if(!accepted)throw Error('Reembolso gravado: '+label+' não confirmado. Não repita a gravação.');};
    const wait=async(test,ms,msg)=>{if(!await waitForStableCondition(test,ms,200,450,signal))throw Error('Reembolso gravado: '+msg+' Não repita a gravação.');check();};
    check();status('REEMBOLSO — fechando a mensagem final da gravação…');
    await click(findSoomarPostSubmitCloseButton(doc),'Fechar mensagem final');
    await wait(()=>!findSoomarPostSubmitCloseButton(doc)&&!!readManualReimbursementBrowse(doc),20000,'retorno à listagem não confirmado.');
    await mark('gravado-listagem');
    status('REEMBOLSO — aguardando 3 segundos pela seleção automática…');
    await abortableSleep(3000,signal);check();
    let current,signature='',stableSince=0;
    const selectedReady=await waitForCondition(()=>{
      current=readManualReimbursementBrowse(doc);
      const row=current?.selected;
      if(!manualReimbursementSelectionValid(before,row,expected)){signature='';stableSince=0;return false;}
      const key=JSON.stringify(row);
      if(signature!==key){signature=key;stableSince=Date.now();return false;}
      return Date.now()-stableSince>=600;
    },15000,200,signal);
    check();log('REIMBURSEMENT_BROWSE_AFTER','Seleção automática após gravação; comparação com listagem anterior.',{before,selected:current?.selected,expectedCollaborator:expected.collaboratorCode,accepted:selectedReady});
    if(!selectedReady||!current?.selected)throw Error('Reembolso gravado: seleção do novo registro não confirmada; Anexos não acionado.');
    const chosen={...current.selected};
    const sameSelection=allowLost=>{const state=readManualReimbursementBrowse(doc,allowLost);return state&&manualReimbursementSelectionValid(before,state.selected,expected)&&state.selected.code===chosen.code?state:null;};
    await opts.onSavedSelection?.(chosen);check();
    if(opts.ignoreAttachments===true)return {ok:true,selected:chosen};
    status('REEMBOLSO — Outras Ações → Anexos · '+chosen.code+'…');
    if(findManualReimbursementAnexos(doc))throw Error('Reembolso gravado: menu Anexos já estava aberto.');
    await click(sameSelection(false)?.other,'Outras Ações');
    await wait(()=>!!findManualReimbursementAnexos(doc)&&!!sameSelection(true),6000,'menu Anexos ou seleção não confirmada.');
    await mark('anexos-solicitado');
    if(!sameSelection(true))throw Error('Reembolso gravado: seleção mudou antes de Anexos.');
    await opts.onBeforeAnexos?.(chosen);check();
    if(!sameSelection(true))throw Error('Reembolso gravado: seleção mudou antes da abertura da página.');
    await click(findManualReimbursementAnexos(doc),'Anexos');
    await mark('anexos-acionado');
    log('REIMBURSEMENT_ATTACHMENT_HANDOFF','Anexos acionado; aguardando identificação da página do novo registro.',{selected:chosen,attachmentCount:expected.attachments?.length||0});
    return {ok:true,selected:chosen};
  }
  async function openManualReimbursementFromBrowse(doc,collaboratorCode,opts){
    const signal=opts.signal,check=()=>{throwIfAborted(signal);opts.checkEnvironment?.();};
    check();const before=await captureManualReimbursementBrowse(doc,opts);check();
    const state=readManualReimbursementBrowse(doc);
    if(!before||!state?.include||findManualReimbursementAnexos(doc))throw Error('Reembolso: listagem não confirmada antes da próxima inclusão.');
    const clicked=await opts.onTrustedClick(state.include,{issGuard:true,noScroll:true});check();
    opts.onLog?.('REIMBURSEMENT_NEXT_INCLUDE','Incluir próximo reembolso (clique único).',{clicked,target:describeActionTarget(state.include)});
    if(!clicked)throw Error('Reembolso: inclusão seguinte não confirmada.');
    if(!await waitForStableCondition(()=>!!findSoomarCollaboratorCodeControl(doc)&&!!findSoomarExpenseGrid(doc)&&!hasSantanderBankBlockingAlert(doc),20000,200,450,signal))throw Error('Reembolso: formulário seguinte não identificado.');
    check();if(!await fillSoomarCollaboratorCodeReliably(doc,collaboratorCode,opts))throw Error('Reembolso: colaborador da nova inclusão não confirmado.');check();return before;
  }
  async function openManualReimbursementNext(doc,collaboratorCode,opts){
    const signal=opts.signal,check=()=>{throwIfAborted(signal);opts.checkEnvironment?.();};
    const wait=async(test,message)=>{if(!await waitForStableCondition(test,15000,150,450,signal))throw Error(message);check();};
    const once=async(target)=>{check();if(!target)throw Error('Reembolso: navegação de retorno não identificada.');await opts.onTrustedClick(target);check();};
    if(hasSantanderBankBlockingAlert(doc)||findSoomarFinalYesButton(doc))throw Error('Reembolso: aviso ou confirmação pendente.');
    await once(findSoomarPostSubmitCloseButton(doc));
    await wait(()=>!findSoomarPostSubmitCloseButton(doc)&&!!findSoomarEntryWindowCloseButton(doc)&&!hasSantanderBankBlockingAlert(doc),'Reembolso: mensagem final não fechou.');
    await once(findSoomarEntryWindowCloseButton(doc));
    await wait(()=>!findSoomarExpenseGrid(doc)&&!findSoomarCollaboratorCodeControl(doc)&&!!findSoomarExpenseEntryOption(doc)&&!hasSantanderBankBlockingAlert(doc),'Reembolso: retorno ao menu de prestação de contas não confirmado.');
    await once(findSoomarExpenseEntryOption(doc));
    await wait(()=>!!findSoomarCollaboratorCodeControl(doc)&&!hasSantanderBankBlockingAlert(doc),'Reembolso: nova inclusão não abriu.');
    if(!await fillSoomarCollaboratorCodeReliably(doc,collaboratorCode,opts))throw Error('Reembolso: colaborador da nova inclusão não confirmado.');
    check();
  }

  // 7.1.8: aprovação do lote manual. Identidade pelo código gravado, nunca pelo último registro.
  function manualApprovalBrowse(doc){
    if(findSoomarApprovalDialog(doc)||hasSantanderBankBlockingAlert(doc))return null;
    const analyze=findUniqueSoomarSemanticElement(doc,'wa-button','Analisar');
    if(!analyze)return null;
    let scope=analyze;
    while(scope&&scope.tagName!=='WA-DIALOG')scope=getComposedParentForState(scope);
    if(!scope)return null;
    const matches=[],seen=new Set();
    for(const root of collectRoots(scope))for(const grid of root.querySelectorAll('wa-tgrid,wa-tcbrowse')){
      if(seen.has(grid))continue;seen.add(grid);
      if(!grid.shadowRoot||!isElementStateActive(grid))continue;
      const cols=invoiceOrderColumns(grid.shadowRoot,{code:['codigo','codigoreembolso','codigoprestacao','numeroreembolso','numreembolso'],collaborator:['colaborador','codcolaborador','codigocolaborador']});
      if(!cols)continue;
      const rows=[];
      for(const row of grid.shadowRoot.querySelectorAll('tbody tr')){
        const cell=invoiceOrderCell(row,cols.code),code=invoiceOrderCellValue(cell),collaborator=invoiceOrderCellValue(invoiceOrderCell(row,cols.collaborator));
        if(!code&&!collaborator)continue;
        if(!/^\d{6}$/.test(code)||!/^\d{6}$/.test(collaborator))continue;
        rows.push({code,collaborator,cell,selected:isTableRowSelected(row)||row.classList.contains('lost-selected-row')});
      }
      if(new Set(rows.map(r=>r.code)).size!==rows.length)continue;
      const selected=rows.filter(r=>r.selected);
      matches.push({grid,scope,analyze,rows,selected:selected.length===1?selected[0]:null});
    }
    return matches.length===1?matches[0]:null;
  }
  function soomarApprovalMoney(text){
    const value=String(text??'').trim();
    return /^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(value)?parseProtheusMoneyToCents(value):null;
  }
  function manualApprovalChecked(info){return !!info&&String(info.status).trim()==='2'&&Number.isSafeInteger(info.valueCents)&&info.valueCents>0&&soomarApprovalMoney(info.approvedText)===info.valueCents;}
  function manualApprovalUnchecked(info){return !!info&&String(info.status).trim()==='1'&&Number.isSafeInteger(info.valueCents)&&info.valueCents>0&&soomarApprovalMoney(info.approvedText)===0&&!/lbyes/i.test(String(info.checkboxBackground||''));}
  function manualApprovalTotal(rows,expected){
    if(!expected.length||!validateSoomarApprovalRows(rows,expected).ok||!rows.every(manualApprovalChecked))return null;
    const total=rows.reduce((sum,row)=>sum+row.approvedCents,0);
    return Number.isSafeInteger(total)&&total>0&&total===expected.reduce((sum,row)=>sum+Number(row.valueCents),0)?total:null;
  }
  function manualApprovalFooterTotal(dialog){
    if(!dialog)return null;
    const controls=[...new Set(collectRoots(dialog).flatMap(root=>[...root.querySelectorAll('wa-text-input[name="_nTotAprov"]')]))].filter(n=>invoiceAttachmentOwns(dialog,n)&&isElementStateActive(n));
    if(controls.length!==1)return null;
    const input=controls[0].shadowRoot?.querySelector('input');
    return soomarApprovalMoney(input?.value);
  }
  function manualApprovalScopedButton(dialog,label){
    if(!dialog)return null;
    const buttons=[...new Set(collectRoots(dialog).flatMap(root=>[...root.querySelectorAll('wa-button')]))].filter(n=>invoiceAttachmentOwns(dialog,n)&&getSoomarSemanticLabels(n).includes(normalizeSoomarSemanticLabel(label))&&invoiceOrderExposed(n));
    return buttons.length===1?buttons[0]:null;
  }
  function manualApprovalEndDialog(doc){
    const dialogs=[...new Set(collectRoots(doc).flatMap(root=>[...root.querySelectorAll('wa-dialog[opened]')]))].filter(d=>isElementStateActive(d));
    const matches=dialogs.filter(d=>{
      const labels=[...new Set(collectRoots(d).flatMap(root=>[...root.querySelectorAll('wa-text-view')]))].filter(n=>invoiceAttachmentOwns(d,n)&&isElementStateActive(n)).map(n=>normalizeSoomarSemanticLabel(n.getAttribute('caption')||getNodeText(n)).normalize('NFD').replace(/[\u0300-\u036f]/g,''));
      return labels.includes('analise pendente')&&labels.some(t=>t.includes('nao existem itens que faltam ser aprovados/reprovados')&&t.includes('encerrar a analise')&&t.includes('em aberto'));
    });
    return matches.length===1?matches[0]:null;
  }
  async function finalizeManualSoomarApproval(doc,expected,opts){
    const check=()=>{throwIfAborted(opts.signal);opts.checkEnvironment?.();if(hasSantanderBankBlockingAlert(doc))throw Error('Reembolso: aviso do Protheus durante aprovação.');};
    if(!opts.manualApprovalRecord)throw Error('Reembolso: identidade da aprovação não informada.');
    const dialog=findSoomarApprovalDialog(doc);
    const total=()=>{const t=manualApprovalTotal(getSoomarApprovalRows(doc),expected);return t!==null&&manualApprovalFooterTotal(dialog)===t?t:null;};
    check();if(!dialog||manualApprovalEndDialog(doc))throw Error('Reembolso: janela de aprovação não confirmada.');
    if(!await waitForStableCondition(()=>findSoomarApprovalDialog(doc)===dialog&&total()!==null&&!!manualApprovalScopedButton(dialog,'OK'),8000,150,300,opts.signal))throw Error('Reembolso: total aprovado ou botão OK não confirmado.');
    check();const approved=total(),ok=manualApprovalScopedButton(dialog,'OK');
    const guardOK=()=>{check();if(!ok||findSoomarApprovalDialog(doc)!==dialog||total()!==approved||approved===null||manualApprovalScopedButton(dialog,'OK')!==ok||manualApprovalEndDialog(doc))throw Error('Reembolso: aprovação mudou antes do OK.');};
    guardOK();emitDiagnostic(opts.onLog,'REIMBURSEMENT_APPROVAL_OK_ATTEMPT','Todas as despesas e total do ERP conferidos; enviando OK uma única vez.',{code:opts.manualApprovalRecord.code,totalCents:approved,target:describeActionTarget(ok)});
    opts.onStatus?.('SOOMAR — confirmando OK da aprovação...');
    if(!await invoiceOrderGuardedClick(ok,guardOK,opts))throw Error('Reembolso: OK não confirmado. Confira o ERP antes de repetir.');
    if(!await waitForStableCondition(()=>!!manualApprovalScopedButton(manualApprovalEndDialog(doc),'Encerrar'),10000,100,200,opts.signal))throw Error('Reembolso: janela Análise pendente não confirmada após OK. Confira o ERP.');
    check();const end=manualApprovalEndDialog(doc),button=manualApprovalScopedButton(end,'Encerrar');
    const guardEnd=()=>{check();if(!end||!button||manualApprovalEndDialog(doc)!==end||manualApprovalScopedButton(end,'Encerrar')!==button)throw Error('Reembolso: janela de encerramento mudou.');};
    guardEnd();emitDiagnostic(opts.onLog,'REIMBURSEMENT_APPROVAL_END_ATTEMPT','Janela confirma ausência de itens pendentes; acionando Encerrar.',{code:opts.manualApprovalRecord.code,target:describeActionTarget(button)});
    opts.onStatus?.('SOOMAR — encerrando análise...');
    if(!await invoiceOrderGuardedClick(button,guardEnd,opts))throw Error('Reembolso: Encerrar não confirmado. Confira o ERP.');
    if(!await waitForStableCondition(()=>{const browse=manualApprovalBrowse(doc);return !manualApprovalEndDialog(doc)&&!findSoomarApprovalDialog(doc)&&!!browse&&invoiceOrderExposed(browse.analyze);},15000,150,500,opts.signal))throw Error('Reembolso: retorno à listagem após Encerrar não confirmado. Confira o ERP.');
    check();emitDiagnostic(opts.onLog,'REIMBURSEMENT_APPROVAL_END_CONFIRMED','Encerrar acionado e retorno à listagem confirmado.',{code:opts.manualApprovalRecord.code,totalCents:approved});
    return {ok:true,totalCents:approved};
  }
  function manualApprovalRecordMatches(row,expected){return !!row&&row.code===expected.code&&row.collaborator===expected.collaborator;}
  function manualApprovalSelectionReady(doc,expected){return manualApprovalRecordMatches(manualApprovalBrowse(doc)?.selected,expected);}
  async function closeManualReimbursementBrowse(doc,expected,opts){
    opts.checkEnvironment?.();throwIfAborted(opts.signal);
    const state=readManualReimbursementBrowse(doc,true);
    if(!state||!manualApprovalRecordMatches(state.selected,expected)||findManualReimbursementAnexos(doc))throw Error('Reembolso: listagem final ou registro gravado não confirmado.');
    const close=findActiveElementByExactId(doc,'COMP4514','WA-BUTTON');
    // O botão original de fechamento precisa pertencer à mesma janela da grade.
    let scope=state.grid;while(scope&&scope.tagName!=='WA-DIALOG')scope=getComposedParentForState(scope);
    if(!close||!scope||!invoiceAttachmentOwns(scope,close))throw Error('Reembolso: fechamento da listagem não identificado.');
    if(!await opts.onTrustedClick(close))throw Error('Reembolso: fechamento da listagem não confirmado.');
    if(!await waitForStableCondition(()=>!readManualReimbursementBrowse(doc,true)&&!!findSoomarDepartmentApprovalOption(doc)&&!hasSantanderBankBlockingAlert(doc),15000,200,500,opts.signal))throw Error('Reembolso: retorno ao menu de aprovação não confirmado.');
    opts.checkEnvironment?.();
  }
  async function selectManualApprovalRecord(doc,expected,opts){
    const check=()=>{throwIfAborted(opts.signal);opts.checkEnvironment?.();};
    const ready=()=>manualApprovalSelectionReady(doc,expected);
    check();let state=manualApprovalBrowse(doc);
    // A seleção manual é fallback somente se a grade não expuser o código ou a linha não estiver visível.
    if(!ready()){
      let row=state?.rows.find(r=>manualApprovalRecordMatches(r,expected));
      if(!row&&state){
        const bottom=findSoomarApprovalBottomButton(doc);
        if(bottom&&invoiceAttachmentOwns(state.scope,bottom)){
          await opts.onTrustedClick(bottom);check();await abortableSleep(1000,opts.signal);check();
          state=manualApprovalBrowse(doc);row=state?.rows.find(r=>manualApprovalRecordMatches(r,expected));
        }
      }
      if(row){
        const target=row.cell;
        if(!await invoiceOrderGuardedClick(target,()=>{check();const now=manualApprovalBrowse(doc);if(!now?.rows.some(r=>r.cell===target&&manualApprovalRecordMatches(r,expected)))throw Error('Registro mudou.');},opts))throw Error('Reembolso: seleção na aprovação não confirmada.');
        await waitForStableCondition(ready,5000,150,450,opts.signal);check();
      }
    }
    if(!ready()){
      opts.onLog?.('REIMBURSEMENT_APPROVAL_POSITION','Registro não disponível na seleção atual; solicitando posicionamento manual.',{expected,visibleCodes:state?.rows.map(r=>r.code)||[],headers:collectRoots(doc).flatMap(root=>[...root.querySelectorAll('thead th')].map(h=>String(h.textContent||'').trim())).slice(0,100)});
      if(!opts.onPositionApproval)throw Error('Reembolso: registro '+expected.code+' não localizado com segurança na aprovação.');
      await opts.onPositionApproval(expected,ready);check();
    }
    if(!ready())throw Error('Reembolso: identidade do registro de aprovação não confirmada.');
    opts.onLog?.('REIMBURSEMENT_APPROVAL_IDENTITY','Código e colaborador gravados confirmados na aprovação.',{expected});
  }

  function normalizeSoomarApprovalDate(value) {
    const text = String(value == null ? '' : value).trim();
    if (/^\d{8}$/.test(text)) return text;
    const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return match ? (match[3] + match[2] + match[1]) : text.replace(/\D/g, '');
  }

  function findSoomarFinalConfirmButton(doc) {
    const source = doc || document;
    return findActiveElementByExactId(source, 'COMP6056', '')
      || findUniqueSoomarSemanticElement(source, 'wa-button[data-advpl="tbutton"],wa-button[data-advpl="tbrowsebutton"],wa-button', 'Confirmar');
  }

  function findSoomarFinalYesButton(doc) {
    const source = doc || document;
    const exact = findActiveElementByExactId(source, 'COMP7511', '', (node) => getSoomarSemanticLabels(node).includes(normalizeSoomarSemanticLabel('Sim')));
    return exact
      || findUniqueSoomarSemanticElement(source, 'wa-button[data-advpl="tbutton"],wa-button[data-advpl="tbrowsebutton"],wa-button', 'Sim');
  }

  function findSoomarPostSubmitCloseButton(doc) {
    const source = doc || document;
    const wanted = normalizeSoomarSemanticLabel('Fechar');
    return findActiveElementByExactId(source, 'COMP7511', '', (node) => getSoomarSemanticLabels(node).includes(wanted));
  }

  function findSoomarEntryWindowCloseButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP4514', '');
  }

  function classifySoomarApprovalContext(state) {
    const value = state || {};
    if (value.dialogOpen) return 'dialog';
    if (value.browseReady) return 'browse';
    if (value.optionVisible) return 'menu';
    return 'unknown';
  }

  function getSoomarApprovalContext(doc) {
    const source = doc || document;
    const dialogOpen = !!findSoomarApprovalDialog(source) && !!findSoomarApprovalBrowse(source);
    const browseReady = !dialogOpen && !!findSoomarApprovalBottomButton(source) && !!findSoomarApprovalAnalyzeButton(source);
    const optionVisible = !dialogOpen && !browseReady && !!findSoomarDepartmentApprovalOption(source);
    return {
      stage: classifySoomarApprovalContext({ dialogOpen, browseReady, optionVisible }),
      dialogOpen,
      browseReady,
      optionVisible
    };
  }

  function findSoomarDepartmentApprovalOption(doc) {
    return findUniqueSoomarSemanticElement(doc || document, 'wa-text-view[data-advpl="tsay"],wa-text-view', 'Aprov. Depto Prest. Contas');
  }

  function findSoomarApprovalBottomButton(doc) {
    const source = doc || document;
    const exact = findActiveElementByExactId(source, 'COMP4510', '');
    if (exact) return exact;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('wa-button[data-advpl="tbtnbmp"],wa-button')); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (!isElementActive(node) || isControlLocked(node)) continue;
        let css = '';
        try { css = String(node.getAttribute('style') || '') + ' ' + String(node.style && node.style.backgroundImage || ''); } catch (_) {}
        if (/fwskin_scroll_btm\.png/i.test(css)) matches.push(node);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findSoomarApprovalAnalyzeButton(doc) {
    const source = doc || document;
    return findActiveElementByExactId(source, 'COMP4565', '')
      || findUniqueSoomarSemanticElement(source, 'wa-button[data-advpl="tbrowsebutton"],wa-button[data-advpl="tbutton"],wa-button', 'Analisar');
  }

  function findSoomarApprovalDialog(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let dialogs = [];
      try { dialogs = Array.from(root.querySelectorAll('wa-dialog')); } catch (_) {}
      for (const dialog of dialogs) {
        if (!dialog || seen.has(dialog)) continue;
        seen.add(dialog);
        if (!isElementStateActive(dialog)) continue;
        const title = normalizeSoomarSemanticLabel((dialog.getAttribute && dialog.getAttribute('title')) || dialog.title || '');
        if (title === normalizeSoomarSemanticLabel('Aprovação Despesas')) matches.push(dialog);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findSoomarApprovalBrowse(doc) {
    const dialog = findSoomarApprovalDialog(doc || document);
    if (!dialog) return null;
    const roots = collectRoots(dialog);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('wa-tcbrowse[data-advpl="tcbrowse"],wa-tcbrowse')); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (!isElementStateActive(node)) continue;
        matches.push(node);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function getSoomarApprovalCellText(cell) {
    if (!cell) return '';
    try {
      const label = cell.querySelector && cell.querySelector('label');
      if (label) return String(label.textContent == null ? '' : label.textContent).replace(/\s+/g, ' ').trim();
    } catch (_) {}
    return String(cell.textContent == null ? '' : cell.textContent).replace(/\s+/g, ' ').trim();
  }

  function getSoomarApprovalRowInfo(row, rowIndex) {
    let cells = [];
    try { cells = Array.from(row && row.querySelectorAll ? row.querySelectorAll('td') : []); } catch (_) {}
    const checkboxCell = cells[0] || null;
    let checkboxTarget = null;
    let checkboxBackground = '';
    try {
      if (checkboxCell && checkboxCell.querySelector) {
        checkboxTarget = checkboxCell.querySelector('div.image-cell') || checkboxCell.querySelector('.image-cell');
      }
    } catch (_) {}
    if (!checkboxTarget) checkboxTarget = checkboxCell;
    try {
      checkboxBackground = String((checkboxTarget && checkboxTarget.style && checkboxTarget.style.backgroundImage) || (checkboxTarget && checkboxTarget.getAttribute && checkboxTarget.getAttribute('style')) || '');
    } catch (_) {}
    return {
      row,
      rowIndex: Number(rowIndex) || 0,
      checkboxCell,
      checkboxTarget,
      checkboxBackground,
      item: getSoomarApprovalCellText(cells[1]),
      dateText: getSoomarApprovalCellText(cells[2]),
      typeCode: getSoomarApprovalCellText(cells[3]),
      description: getSoomarApprovalCellText(cells[4]),
      valueCents: parseProtheusMoneyToCents(getSoomarApprovalCellText(cells[5])),
      approvedText: getSoomarApprovalCellText(cells[6]),
      approvedCents: parseProtheusMoneyToCents(getSoomarApprovalCellText(cells[6])),
      observation: getSoomarApprovalCellText(cells[7]),
      status: getSoomarApprovalCellText(cells[8]),
      km: getSoomarApprovalCellText(cells[9]),
      receiptNumber: getSoomarApprovalCellText(cells[10])
    };
  }

  function getSoomarApprovalRowsFromBrowse(browse) {
    if (!browse) return [];
    const roots = [];
    const seenRoots = new Set();
    const addRoot = function (root) {
      if (!root || seenRoots.has(root)) return;
      seenRoots.add(root);
      roots.push(root);
    };
    addRoot(browse);
    try {
      if (browse.shadowRoot) {
        for (const root of collectRoots(browse.shadowRoot)) addRoot(root);
      }
    } catch (_) {}
    for (const root of collectRoots(browse)) addRoot(root);

    const rows = [];
    const seen = new Set();
    for (const root of roots) {
      let found = [];
      try { found = Array.from(root.querySelectorAll('tbody tr')); } catch (_) {}
      for (const row of found) {
        if (!row || seen.has(row)) continue;
        seen.add(row);
        rows.push(getSoomarApprovalRowInfo(row, rows.length));
      }
    }
    return rows;
  }

  function getSoomarApprovalRows(doc) {
    const browse = findSoomarApprovalBrowse(doc || document);
    return getSoomarApprovalRowsFromBrowse(browse);
  }

  async function waitForSoomarApprovalRows(getRows, expectedCount, options) {
    const getter = typeof getRows === 'function' ? getRows : function () { return []; };
    const opts = options || {};
    const expected = Math.max(0, Number(expectedCount) || 0);
    const timeoutMs = Math.max(0, Number(opts.timeoutMs) || 8000);
    const pollMs = Math.max(25, Number(opts.pollMs) || 120);
    const signal = opts.signal;
    const startedAt = Date.now();
    let latest = [];
    for (;;) {
      throwIfAborted(signal);
      try { latest = getter() || []; } catch (_) { latest = []; }
      if (expected > 0 ? latest.length === expected : latest.length > 0) return latest;
      if (Date.now() - startedAt >= timeoutMs) return latest;
      await abortableSleep(Math.min(pollMs, Math.max(25, timeoutMs - (Date.now() - startedAt))), signal);
    }
  }

  function isSoomarApprovalCheckboxChecked(info) {
    const text = String(info && info.checkboxBackground || '').toLowerCase();
    if (!text) return false;
    if (text.includes('lbno_mdi.png') || text.includes('lbno')) return false;
    return text.includes('lbyes') || text.includes('yes') || text.includes('check') || text.includes('.png');
  }

  function didSoomarApprovalCheckboxToggle(previousBackground, latestInfo) {
    const before = String(previousBackground == null ? '' : previousBackground).trim().toLowerCase();
    const after = String(latestInfo && latestInfo.checkboxBackground || '').trim().toLowerCase();
    if (!after || after === before) return false;
    return isSoomarApprovalCheckboxChecked(latestInfo);
  }

  function validateSoomarApprovalRows(actualRows, expectedExpenses) {
    const actual = Array.isArray(actualRows) ? actualRows : [];
    const expected = Array.isArray(expectedExpenses) ? expectedExpenses : [];
    if (actual.length !== expected.length) {
      return { ok: false, reason: 'count', actual: actual.length, expected: expected.length };
    }
    for (let index = 0; index < expected.length; index++) {
      const a = actual[index] || {};
      const e = expected[index] || {};
      const expectedItem = formatSoomarGridItem(index);
      const mismatches = [];
      if (String(a.item || '').trim() !== expectedItem) mismatches.push('item');
      if (normalizeSoomarApprovalDate(a.dateText) !== normalizeSoomarApprovalDate(e.dateText)) mismatches.push('data');
      if (String(a.typeCode || '').trim() !== String(e.typeCode || '').trim()) mismatches.push('tipo');
      if (normalizeText(a.description) !== normalizeText(e.description)) mismatches.push('descrição');
      if (Number(a.valueCents || 0) !== Number(e.valueCents || 0)) mismatches.push('valor');
      if (normalizeText(a.observation) !== normalizeText(e.observation)) mismatches.push('observação');
      if (String(a.receiptNumber || '').trim() !== String(e.receiptNumber || '').trim()) mismatches.push('recibo');
      if (mismatches.length) {
        return { ok: false, reason: 'row-mismatch', rowIndex: index, item: expectedItem, mismatches, actual: a, expected: e };
      }
    }
    return { ok: true, total: expected.length };
  }

  async function runSoomarSubmissionAndApprovalSelection(doc, expenses, options) {
    const source = doc || document;
    const rowsExpected = Array.isArray(expenses) ? expenses : [];
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);

    const trustedThenFallback = async function (target) {
      throwIfAborted(signal);
      await applySoomarStepDelay(stepDelayMs, signal);
      if (onTrustedClick) {
        let trusted = false;
        try { trusted = !!(await Promise.resolve(onTrustedClick(target))); } catch (_) { trusted = false; }
        if (trusted) return true;
      }
      return dispatchWaButtonGesture(target) || clickElement(target);
    };

    if (!rowsExpected.length) throw new Error('Soomar: não há despesas para confirmar e preparar aprovação.');

    onStatus('SOOMAR — confirmando a prestação de contas...');
    const finalConfirmed = await performConfirmedClick(source, {
      label: 'Soomar — Confirmar prestação de contas',
      findTarget: findSoomarFinalConfirmButton,
      isSuccess: (currentDoc) => !!findSoomarFinalYesButton(currentDoc),
      triggerTarget: trustedThenFallback,
      onStatus, onLog, signal, stepDelayMs,
      maxAttempts: 2, retryDelayMs: stepDelayMs, effectTimeoutMs: 8000, effectPollMs: 120
    });
    if (!finalConfirmed) throw new Error('Soomar: o Confirmar da prestação de contas foi acionado, mas a confirmação Sim não apareceu.');

    onStatus('SOOMAR — enviando prestação de contas para aprovação...');
    const yesConfirmed = await performConfirmedClick(source, {
      label: 'Soomar — confirmar Sim',
      findTarget: findSoomarFinalYesButton,
      isSuccess: (currentDoc) => !findSoomarFinalYesButton(currentDoc),
      triggerTarget: trustedThenFallback,
      onStatus, onLog, signal, stepDelayMs,
      maxAttempts: 2, retryDelayMs: stepDelayMs, effectTimeoutMs: 10000, effectPollMs: 150
    });
    if (!yesConfirmed) throw new Error('Soomar: o botão Sim foi acionado, mas a janela de confirmação não fechou.');

    onStatus('SOOMAR — aguardando mensagem final do lançamento...');
    const postCloseReady = await waitForCondition(
      () => !!findSoomarPostSubmitCloseButton(source),
      10000,
      Math.max(100, stepDelayMs),
      signal
    );
    if (!postCloseReady) throw new Error('Soomar: após o Sim, a janela final com o botão Fechar não apareceu.');

    const postClosed = await performConfirmedClick(source, {
      label: 'Soomar — fechar mensagem final',
      findTarget: findSoomarPostSubmitCloseButton,
      isSuccess: (currentDoc) => !findSoomarPostSubmitCloseButton(currentDoc),
      triggerTarget: trustedThenFallback,
      onStatus, onLog, signal, stepDelayMs,
      maxAttempts: 2, retryDelayMs: stepDelayMs, effectTimeoutMs: 10000, effectPollMs: 150
    });
    if (!postClosed) throw new Error('Soomar: o botão Fechar da mensagem final foi acionado, mas a janela não fechou.');

    await abortableSleep(Math.max(500, stepDelayMs), signal);
    onStatus('SOOMAR — fechando lançamento concluído...');
    const closed = await performConfirmedClick(source, {
      label: 'Soomar — fechar lançamento',
      findTarget: findSoomarEntryWindowCloseButton,
      isSuccess: (currentDoc) => !findSoomarEntryWindowCloseButton(currentDoc) && !!findSoomarDepartmentApprovalOption(currentDoc),
      triggerTarget: trustedThenFallback,
      onStatus, onLog, signal, stepDelayMs,
      maxAttempts: 2, retryDelayMs: stepDelayMs, effectTimeoutMs: 10000, effectPollMs: 150
    });
    if (!closed) throw new Error('Soomar: não foi possível fechar o lançamento e retornar às rotinas de Viagem/Despesas.');

    return runSoomarApprovalSelection(source, rowsExpected, opts);
  }

  async function runSoomarApprovalSelection(doc, expenses, options) {
    const source = doc || document;
    const rowsExpected = Array.isArray(expenses) ? expenses : [];
    const opts = options || {};
    const signal = opts.signal;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const onTrustedClick = typeof opts.onTrustedClick === 'function' ? opts.onTrustedClick : null;
    const onTrustedDoubleClick = typeof opts.onTrustedDoubleClick === 'function' ? opts.onTrustedDoubleClick : null;
    const stepDelayMs = normalizeSoomarStepDelayMs(opts.stepDelayMs);

    const trustedThenFallback = async function (target) {
      throwIfAborted(signal);
      await applySoomarStepDelay(stepDelayMs, signal);
      if (onTrustedClick) {
        let trusted = false;
        try { trusted = !!(await Promise.resolve(onTrustedClick(target))); } catch (_) { trusted = false; }
        if (trusted) return true;
      }
      return dispatchWaButtonGesture(target) || clickElement(target);
    };

    const trustedDoubleThenFallback = async function (target, item) {
      throwIfAborted(signal);
      await applySoomarStepDelay(stepDelayMs, signal);
      let trusted = false;
      if (onTrustedDoubleClick) {
        try { trusted = !!(await Promise.resolve(onTrustedDoubleClick(target))); } catch (_) { trusted = false; }
      }
      emitDiagnostic(onLog, 'SOOMAR_APPROVAL_DOUBLE_CLICK', 'Duplo clique enviado à seleção da despesa na aprovação.', {
        item: item || '',
        trusted,
        target: describeActionTarget(target)
      });
      if (trusted) return true;
      return dispatchSoomarGridCellEditGesture(target);
    };

    if (!rowsExpected.length) throw new Error('Soomar: não há despesas para localizar na etapa de aprovação.');

    let context = getSoomarApprovalContext(source);
    emitDiagnostic(onLog, 'SOOMAR_APPROVAL_CONTEXT', 'Estado inicial da etapa de aprovação identificado.', context);

    if (context.stage === 'unknown') {
      const updatesButton = findSoomarUpdatesButton(source);
      if (updatesButton) {
        onStatus('SOOMAR — abrindo Atualizações para localizar a etapa de aprovação...');
        const updatesOpened = await performConfirmedClick(source, {
          label: 'Soomar — Atualizações para aprovação',
          findTarget: findSoomarUpdatesButton,
          isSuccess: (currentDoc) => !!findSoomarDepartmentApprovalOption(currentDoc),
          triggerTarget: trustedThenFallback,
          onStatus, onLog, signal, stepDelayMs,
          maxAttempts: 2, retryDelayMs: stepDelayMs, effectTimeoutMs: 5000, effectPollMs: 120
        });
        if (!updatesOpened) throw new Error('Soomar: não foi possível revelar Aprov. Depto Prest. Contas no menu Atualizações.');
      } else {
        await waitForCondition(() => {
          const latest = getSoomarApprovalContext(source);
          return latest.stage !== 'unknown';
        }, 2500, Math.max(100, stepDelayMs), signal);
      }
      context = getSoomarApprovalContext(source);
      emitDiagnostic(onLog, 'SOOMAR_APPROVAL_CONTEXT', 'Estado da etapa de aprovação reavaliado após navegação.', context);
    }

    if (context.stage === 'menu') {
      const approvalOption = findSoomarDepartmentApprovalOption(source);
      emitDiagnostic(onLog, 'SOOMAR_APPROVAL_TARGET', 'Rotina Aprov. Depto Prest. Contas localizada semanticamente.', {
        target: describeActionTarget(approvalOption), semanticLabels: getSoomarSemanticLabels(approvalOption)
      });
      if (!approvalOption) throw new Error('Soomar: a rotina Aprov. Depto Prest. Contas não foi localizada.');

      onStatus('SOOMAR — abrindo Aprov. Depto Prest. Contas...');
      const approvalOpened = await performConfirmedClick(source, {
        label: 'Soomar — Aprov. Depto Prest. Contas',
        findTarget: findSoomarDepartmentApprovalOption,
        isSuccess: (currentDoc) => !!findSoomarApprovalBottomButton(currentDoc) && !!findSoomarApprovalAnalyzeButton(currentDoc),
        triggerTarget: trustedThenFallback,
        onStatus, onLog, signal, stepDelayMs,
        maxAttempts: 2, retryDelayMs: stepDelayMs, effectTimeoutMs: 12000, effectPollMs: 180
      });
      if (!approvalOpened) throw new Error('Soomar: a rotina de aprovação abriu, mas os controles do browse não ficaram disponíveis.');
      context = getSoomarApprovalContext(source);
    }

    if(opts.manualApprovalRecord&&context.stage==='dialog')throw Error('Reembolso: existe uma aprovação aberta antes de localizar o registro.');
    if (context.stage === 'browse') {
      if(opts.manualApprovalRecord){await selectManualApprovalRecord(source,opts.manualApprovalRecord,opts);}
      else {
      onStatus('SOOMAR — posicionando no registro mais recente...');
      const bottom = findSoomarApprovalBottomButton(source);
      if (!bottom || !await trustedThenFallback(bottom)) throw new Error('Soomar: não foi possível acionar o botão de ir ao final da lista.');
      await abortableSleep(1000, signal);
      }

      onStatus('SOOMAR — abrindo análise das despesas...');
      const analyzed = await performConfirmedClick(source, {
        label: 'Soomar — Analisar prestação de contas',
        findTarget: opts.manualApprovalRecord ? currentDoc => manualApprovalSelectionReady(currentDoc,opts.manualApprovalRecord)?manualApprovalBrowse(currentDoc).analyze:null : findSoomarApprovalAnalyzeButton,
        isSuccess: (currentDoc) => !!findSoomarApprovalDialog(currentDoc) && !!findSoomarApprovalBrowse(currentDoc),
        triggerTarget: opts.manualApprovalRecord ? async target=>{opts.checkEnvironment?.();if(!manualApprovalSelectionReady(source,opts.manualApprovalRecord))throw Error('Registro da aprovação mudou.');return invoiceOrderGuardedClick(target,()=>{opts.checkEnvironment?.();if(!manualApprovalSelectionReady(source,opts.manualApprovalRecord)||manualApprovalBrowse(source)?.analyze!==target)throw Error('Registro mudou.');},opts);} : trustedThenFallback,
        onStatus, onLog, signal, stepDelayMs,
        maxAttempts: opts.manualApprovalRecord?1:2, retryDelayMs: stepDelayMs, effectTimeoutMs: 12000, effectPollMs: 150
      });
      if (!analyzed) throw new Error('Soomar: Analisar foi acionado, mas a janela Aprovação Despesas não abriu.');
      context = getSoomarApprovalContext(source);
    }

    if (context.stage !== 'dialog') {
      context = getSoomarApprovalContext(source);
      if (context.stage !== 'dialog') {
        throw new Error('Soomar: não foi possível chegar à janela Aprovação Despesas a partir do estado atual.');
      }
    }

    onStatus('SOOMAR — aguardando carregar as despesas para aprovação...');
    let approvalRows = await waitForSoomarApprovalRows(
      () => getSoomarApprovalRows(source),
      rowsExpected.length,
      { timeoutMs: 8000, pollMs: Math.max(100, stepDelayMs), signal }
    );
    emitDiagnostic(onLog, 'SOOMAR_APPROVAL_ROWS_READY', 'Grade da aprovação carregada para conferência.', {
      actual: approvalRows.length,
      expected: rowsExpected.length,
      items: approvalRows.map((row) => row.item)
    });
    const validation = validateSoomarApprovalRows(approvalRows, rowsExpected);
    emitDiagnostic(onLog, 'SOOMAR_APPROVAL_ROWS_VALIDATED', 'Linhas da janela de aprovação comparadas com as despesas enviadas.', validation);
    if (!validation.ok) {
      throw new Error('Soomar: as despesas exibidas para aprovação não correspondem exatamente às despesas enviadas (' + String(validation.reason || 'divergência') + ').');
    }

    for (let index = 0; index < approvalRows.length; index++) {
      throwIfAborted(signal);
      approvalRows = getSoomarApprovalRows(source);
      if(opts.manualApprovalRecord){opts.checkEnvironment?.();if(!validateSoomarApprovalRows(approvalRows,rowsExpected).ok)throw Error('Reembolso: dados da aprovação mudaram antes da marcação.');}
      const current = approvalRows[index];
      const item = formatSoomarGridItem(index);
      if (!current) throw new Error('Soomar: a despesa ' + item + ' desapareceu da janela de aprovação.');
      if ((opts.manualApprovalRecord?manualApprovalChecked(current):isSoomarApprovalCheckboxChecked(current))) continue;
      if(opts.manualApprovalRecord){
        emitDiagnostic(onLog,'SOOMAR_APPROVAL_MARK_BEFORE','Conferência de status e valor aprovado.',{item,status:current.status,valueCents:current.valueCents,approvedCents:current.approvedCents,checkboxBackground:current.checkboxBackground.slice(0,200)});
        if(!manualApprovalUnchecked(current))throw Error('Reembolso: estado do marcador de aprovação desconhecido.');
      }

      const previousBackground = String(current.checkboxBackground || '');
      onStatus('SOOMAR — marcando despesa ' + item + ' para aprovação...');
      if (!current.checkboxTarget || !(opts.manualApprovalRecord?await invoiceOrderGuardedClick(current.checkboxTarget,()=>{opts.checkEnvironment?.();const rows=getSoomarApprovalRows(source);if(!validateSoomarApprovalRows(rows,rowsExpected).ok||rows[index]?.checkboxTarget!==current.checkboxTarget||!manualApprovalUnchecked(rows[index]))throw Error('Marcador mudou.');},opts,true):await trustedDoubleThenFallback(current.checkboxTarget, item))) {
        throw new Error('Soomar: não foi possível aplicar o duplo clique na despesa ' + item + ' para aprovação.');
      }

      const checked = await waitForCondition(() => {
        const latestRows = getSoomarApprovalRows(source);
        const latest = latestRows[index];
        return !!latest && (opts.manualApprovalRecord?(validateSoomarApprovalRows(latestRows,rowsExpected).ok&&manualApprovalChecked(latest)):didSoomarApprovalCheckboxToggle(previousBackground, latest));
      }, 5000, Math.max(100, stepDelayMs), signal);
      if(opts.manualApprovalRecord){const after=getSoomarApprovalRows(source)[index];emitDiagnostic(onLog,'SOOMAR_APPROVAL_MARK_AFTER','Validação após duplo clique por status e valor.',{item,checked,status:after?.status,approvedCents:after?.approvedCents,valueCents:after?.valueCents});}
      if (!checked) throw new Error('Soomar: a checkbox da despesa ' + item + ' não confirmou a marcação após o duplo clique.');
    }

    const finalRows = getSoomarApprovalRows(source);
    if(opts.manualApprovalRecord&&!validateSoomarApprovalRows(finalRows,rowsExpected).ok)throw Error('Reembolso: dados da aprovação mudaram após a marcação.');
    if (!finalRows.length || finalRows.some((row) => !(opts.manualApprovalRecord?manualApprovalChecked(row):isSoomarApprovalCheckboxChecked(row)))) {
      throw new Error('Soomar: nem todas as despesas permaneceram marcadas para aprovação.');
    }

    if(opts.manualApprovalRecord&&manualApprovalTotal(finalRows,rowsExpected)===null)throw Error('Reembolso: total aprovado divergente.');
    emitDiagnostic(onLog, 'SOOMAR_APPROVAL_SELECTION_READY', 'Todas as despesas foram marcadas para aprovação; botão Ok não foi acionado.', {
      total: finalRows.length, items: finalRows.map((row) => row.item)
    });
    onStatus('SOOMAR — ' + finalRows.length + ' despesa(s) marcada(s) para aprovação.');
    return { ok: true, total: finalRows.length, items: finalRows.map((row) => row.item) };
  }


  function collectRoots(root, visited) {
    visited = visited || new Set();
    if (!root || visited.has(root)) return [];
    visited.add(root);

    const roots = [root];
    let nodes = [];
    try { nodes = Array.from(root.querySelectorAll('*')); } catch (_) {}

    for (const el of nodes) {
      try {
        if (el.shadowRoot) roots.push(...collectRoots(el.shadowRoot, visited));
      } catch (_) {}
      try {
        if (el.tagName === 'IFRAME' && el.contentDocument) {
          roots.push(...collectRoots(el.contentDocument, visited));
        }
      } catch (_) {}
    }
    return roots;
  }

  function getElementTextData(el) {
    if (!el) return {};
    let title = '';
    let caption = '';
    let text = '';
    let value = '';
    let ariaLabel = '';

    try { title = el.getAttribute('title') || ''; } catch (_) {}
    try { caption = el.getAttribute('caption') || ''; } catch (_) {}
    try { ariaLabel = el.getAttribute('aria-label') || ''; } catch (_) {}
    try { value = el.getAttribute('value') || el.value || ''; } catch (_) {}
    try { text = el.innerText || el.textContent || ''; } catch (_) {}

    return { title, caption, text, value, ariaLabel };
  }

  function isVisible(el) {
    if (!el) return false;
    try {
      if (el.hidden || el.getAttribute('hidden') !== null) return false;
    } catch (_) {}

    if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return true;
    }

    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch (_) {
      return true;
    }
  }

  function parseProtheusNumber(value) {
    const text = String(value == null ? '' : value).trim();
    if (!text) return 0;
    const normalized = text.replace(/\./g, '').replace(',', '.').replace(/[^0-9+\-.]/g, '');
    const number = Number.parseFloat(normalized);
    return Number.isFinite(number) ? number : 0;
  }

  function parseProtheusMoneyToCents(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return 0;

    const negative = /^\s*-/.test(raw) || /^\s*\(.*\)\s*$/.test(raw);
    const cleaned = raw.replace(/[^0-9,]/g, '');
    if (!cleaned) return 0;

    const commaIndex = cleaned.lastIndexOf(',');
    let integerPart = commaIndex >= 0 ? cleaned.slice(0, commaIndex) : cleaned;
    let decimalPart = commaIndex >= 0 ? cleaned.slice(commaIndex + 1) : '';
    integerPart = integerPart.replace(/\D/g, '') || '0';
    decimalPart = (decimalPart.replace(/\D/g, '') + '00').slice(0, 2);

    const cents = (Number.parseInt(integerPart, 10) * 100) + Number.parseInt(decimalPart, 10);
    if (!Number.isSafeInteger(cents)) return 0;
    return negative ? -cents : cents;
  }

  function getTableHeaderMap(table) {
    if (!table) return null;
    let headers = [];
    try { headers = Array.from(table.querySelectorAll('thead th')); } catch (_) {}
    if (!headers.length) return null;

    const texts = headers.map((header) => normalizeText(getNodeText(header)));
    const indexOf = function (aliases) {
      const wanted = (aliases || []).map(normalizeText);
      return texts.findIndex((text) => wanted.includes(text));
    };

    return { headers, texts, indexOf };
  }

  function findCommissionMainTables(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const candidates = [];
    const seen = new Set();

    for (const root of roots) {
      let tables = [];
      try { tables = Array.from(root.querySelectorAll('table')); } catch (_) {}
      for (const table of tables) {
        if (!table || seen.has(table)) continue;
        seen.add(table);
        const map = getTableHeaderMap(table);
        if (!map) continue;
        const idGroupIndex = map.indexOf(['id grupo']);
        const quantityIndex = map.indexOf(['qt.lotes']);
        const openIndex = map.indexOf(['vl.aberto']);
        const approvedIndex = map.indexOf(['vl.aprovado']);
        const sentPaymentIndex = map.indexOf(['vl.env.pagto']);
        if ([idGroupIndex, quantityIndex, openIndex, approvedIndex, sentPaymentIndex].some((index) => index < 0)) continue;
        if (!isElementStateActive(table)) continue;
        candidates.push({ table, map, idGroupIndex, quantityIndex, openIndex, approvedIndex, sentPaymentIndex });
      }
    }

    return candidates;
  }

  function findCommissionMainTable(doc) {
    const candidates = findCommissionMainTables(doc || document);
    return candidates.length ? candidates[0] : null;
  }

  function isTableRowSelected(row) {
    if (!row) return false;
    try { if (row.classList && row.classList.contains('selected-row')) return true; } catch (_) {}
    try { if (/(^|\s)selected-row(\s|$)/.test(String(row.getAttribute('class') || row.className || ''))) return true; } catch (_) {}
    try { if (row.querySelector && row.querySelector('td.selected-cell')) return true; } catch (_) {}
    return false;
  }

  function getBrowseSelectionActionTarget(cell) {
    if (!cell) return null;
    try {
      const label = cell.querySelector && cell.querySelector('label');
      if (label && isElementActive(label)) return label;
    } catch (_) {}
    try {
      const nested = cell.querySelector && cell.querySelector('div,span');
      if (nested && isElementActive(nested)) return nested;
    } catch (_) {}
    return cell;
  }

  function dispatchBrowseSelectionGesture(cell) {
    if (!cell || !isElementActive(cell)) return false;
    const target = getBrowseSelectionActionTarget(cell);
    if (!target) return false;

    try {
      if (typeof cell.scrollIntoView === 'function') {
        cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    } catch (_) {}

    let rect = null;
    try { rect = target.getBoundingClientRect && target.getBoundingClientRect(); } catch (_) {}
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      try { rect = cell.getBoundingClientRect && cell.getBoundingClientRect(); } catch (_) {}
    }

    const clientX = rect && Number.isFinite(rect.left) && Number.isFinite(rect.width) ? rect.left + (rect.width / 2) : 0;
    const clientY = rect && Number.isFinite(rect.top) && Number.isFinite(rect.height) ? rect.top + (rect.height / 2) : 0;
    const view = getElementView(target);
    const MouseCtor = view && view.MouseEvent ? view.MouseEvent : (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
    const PointerCtor = view && view.PointerEvent ? view.PointerEvent : (typeof PointerEvent !== 'undefined' ? PointerEvent : null);
    if (!MouseCtor && !PointerCtor) return false;

    try { if (typeof target.focus === 'function') target.focus({ preventScroll: true }); } catch (_) {
      try { if (typeof target.focus === 'function') target.focus(); } catch (_) {}
    }

    const mouseInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: view || null,
      detail: 1,
      button: 0,
      buttons: 1,
      clientX,
      clientY
    };
    const upInit = Object.assign({}, mouseInit, { buttons: 0 });

    try {
      if (PointerCtor) target.dispatchEvent(new PointerCtor('pointerdown', Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, mouseInit)));
      if (MouseCtor) target.dispatchEvent(new MouseCtor('mousedown', mouseInit));
      if (PointerCtor) target.dispatchEvent(new PointerCtor('pointerup', Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, upInit)));
      if (MouseCtor) target.dispatchEvent(new MouseCtor('mouseup', upInit));
      if (MouseCtor) target.dispatchEvent(new MouseCtor('click', upInit));
      return true;
    } catch (_) {
      return false;
    }
  }

  function getCommissionApprovalRowInfo(doc, groupValue) {
    const tables = findCommissionMainTables(doc || document);
    if (!tables.length) return null;
    const wanted = normalizeText(groupValue);

    for (const tableInfo of tables) {
      let rows = [];
      try { rows = Array.from(tableInfo.table.querySelectorAll('tbody tr')); } catch (_) {}

      for (const row of rows) {
        let cells = [];
        try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
        const maxIndex = Math.max(
          tableInfo.idGroupIndex,
          tableInfo.quantityIndex,
          tableInfo.openIndex,
          tableInfo.approvedIndex,
          tableInfo.sentPaymentIndex
        );
        if (cells.length <= maxIndex) continue;
        const group = normalizeText(getNodeText(cells[tableInfo.idGroupIndex]));
        if (group !== wanted) continue;

        return {
          found: true,
          group: String(groupValue),
          quantity: Math.max(0, parseProtheusNumber(getNodeText(cells[tableInfo.quantityIndex]))),
          openCents: parseProtheusMoneyToCents(getNodeText(cells[tableInfo.openIndex])),
          approvedCents: parseProtheusMoneyToCents(getNodeText(cells[tableInfo.approvedIndex])),
          sentPaymentCents: parseProtheusMoneyToCents(getNodeText(cells[tableInfo.sentPaymentIndex])),
          selected: isTableRowSelected(row),
          row,
          // O browse do Protheus registra a selecao a partir da celula clicada.
          // Usamos Vl.Aberto como alvo preferencial porque e uma celula de dados
          // visivel e evita a coluna de indicador/icone.
          selectCell: cells[tableInfo.openIndex] || cells[tableInfo.idGroupIndex] || row
        };
      }
    }

    return { found: false, group: String(groupValue) };
  }

  function getPendingCommissionApprovalGroups(doc, groupValues) {
    const groups = Array.from(groupValues || []);
    const pending = [];
    for (const group of groups) {
      const info = getCommissionApprovalRowInfo(doc || document, group);
      if (info && info.found && info.openCents > 0) pending.push(info);
    }
    return pending;
  }

  function findUniqueActiveWaButton(doc, predicate) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let buttons = [];
      try { buttons = Array.from(root.querySelectorAll('wa-button')); } catch (_) {}
      for (const button of buttons) {
        if (!button || seen.has(button)) continue;
        seen.add(button);
        if (!isElementStateActive(button) || isControlLocked(button)) continue;
        let ok = false;
        try { ok = !!predicate(button); } catch (_) {}
        if (ok) matches.push(button);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findCommissionApproveButton(doc) {
    return findUniqueActiveWaButton(doc || document, (button) => {
      const caption = normalizeText(button.getAttribute && button.getAttribute('caption'));
      const title = normalizeText(button.getAttribute && button.getAttribute('title'));
      const advpl = normalizeText(button.getAttribute && button.getAttribute('data-advpl'));
      return caption === 'aprovar' && title === 'aprova cálculo de comissão' && advpl === 'tbutton';
    });
  }

  function findApprovalLotTable(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    for (const root of roots) {
      let tables = [];
      try { tables = Array.from(root.querySelectorAll('table')); } catch (_) {}
      for (const table of tables) {
        const map = getTableHeaderMap(table);
        if (!map) continue;
        if (map.indexOf(['selecione lote']) < 0) continue;
        if (!isElementStateActive(table)) continue;
        matches.push(table);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function getApprovalLotRows(doc) {
    const table = findApprovalLotTable(doc || document);
    if (!table) return [];
    try { return Array.from(table.querySelectorAll('tbody tr')); } catch (_) { return []; }
  }

  function getUncheckedApprovalLotCheckboxes(doc) {
    const rows = getApprovalLotRows(doc || document);
    const unchecked = [];
    for (const row of rows) {
      let cells = [];
      try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
      if (!cells.length) continue;
      let imageCell = null;
      try { imageCell = cells[0].querySelector('.image-cell'); } catch (_) {}
      if (!imageCell) continue;
      let styleText = '';
      try { styleText = String(imageCell.getAttribute('style') || ''); } catch (_) {}
      try { styleText += ' ' + String((imageCell.style && imageCell.style.backgroundImage) || ''); } catch (_) {}
      if (normalizeText(styleText).includes('lbno_mdi.png')) unchecked.push(imageCell);
    }
    return unchecked;
  }

  function findApprovalMarkAllButton(doc) {
    return findUniqueActiveWaButton(doc || document, (button) => {
      const caption = normalizeText(button.getAttribute && button.getAttribute('caption'));
      return caption === 'marca todos - <f4>' || caption === 'marca todos' || caption.startsWith('marca todos -');
    });
  }

  async function markAllApprovalLots(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const signal = opts.signal;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const pollMs = Math.max(25, Number(opts.pollMs) || ACTION_EFFECT_POLL_MS);
    const timeoutMs = Math.max(100, Number(opts.timeoutMs) || ACTION_EFFECT_TIMEOUT_MS);
    const rows = getApprovalLotRows(source);
    const total = rows.length;
    if (total <= 0) throw new Error('A janela de aprovação não apresentou nenhum lote para selecionar.');

    throwIfAborted(signal);
    const uncheckedBefore = getUncheckedApprovalLotCheckboxes(source).length;
    if (uncheckedBefore === 0) return { total, selected: total };

    const markAllButton = findApprovalMarkAllButton(source);
    if (!markAllButton) {
      throw new Error('O botão nativo Marca Todos da janela de aprovação não foi encontrado de forma segura.');
    }

    emitDiagnostic(onLog, 'APPROVAL_MARK_ALL', 'Acionando o comando nativo Marca Todos do Protheus.', {
      total,
      uncheckedBefore,
      selectedBefore: Math.max(0, total - uncheckedBefore),
      target: describeActionTarget(markAllButton)
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
      throwIfAborted(signal);
      emitDiagnostic(onLog, 'APPROVAL_MARK_ALL_GESTURE', 'Enviando gesto completo ao botão Marca Todos do Protheus.', {
        attempt,
        target: describeActionTarget(markAllButton)
      });

      if (!dispatchWaButtonGesture(markAllButton)) {
        if (attempt >= 3) throw new Error('Não foi possível acionar o botão Marca Todos da janela de aprovação.');
        await abortableSleep(250, signal);
        continue;
      }

      const allSelected = await waitForCondition(
        () => getUncheckedApprovalLotCheckboxes(source).length === 0,
        timeoutMs,
        pollMs,
        signal
      );

      if (allSelected) {
        emitDiagnostic(onLog, 'APPROVAL_MARK_ALL_CONFIRMED', 'Todos os lotes ficaram marcados pelo comando nativo do Protheus.', {
          total,
          selected: total,
          attempt
        });
        return { total, selected: total };
      }

      const uncheckedAfter = getUncheckedApprovalLotCheckboxes(source).length;
      emitDiagnostic(onLog, attempt < 3 ? 'APPROVAL_MARK_ALL_RETRY' : 'APPROVAL_MARK_ALL_FAIL', attempt < 3
        ? 'O primeiro gesto não marcou todos os lotes; repetindo o mesmo comando idempotente.'
        : 'O comando Marca Todos foi acionado, mas ainda existem lotes desmarcados.', {
        total,
        uncheckedBefore,
        uncheckedAfter,
        selectedAfter: Math.max(0, total - uncheckedAfter),
        attempt
      });

      if (attempt < 3) await abortableSleep(250, signal);
    }

    throw new Error('O Protheus não confirmou a seleção de todos os lotes após o comando Marca Todos.');
  }

  function findApprovalConfirmButton(doc) {
    return findUniqueActiveWaButton(doc || document, (button) => {
      const caption = normalizeText(button.getAttribute && button.getAttribute('caption'));
      const advpl = normalizeText(button.getAttribute && button.getAttribute('data-advpl'));
      return caption === 'confirmar' && advpl === 'tbrowsebutton';
    });
  }

  function findApprovalProcessingDialog(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    const wantedTitle = 'processamento de lotes de comissão - encerramento';

    for (const root of roots) {
      let dialogs = [];
      try { dialogs = Array.from(root.querySelectorAll('wa-dialog')); } catch (_) {}
      for (const dialog of dialogs) {
        if (!dialog || seen.has(dialog)) continue;
        seen.add(dialog);
        const title = normalizeText(dialog.getAttribute && dialog.getAttribute('title'));
        let opened = false;
        try {
          opened = typeof dialog.hasAttribute === 'function'
            ? dialog.hasAttribute('opened')
            : dialog.getAttribute('opened') !== null;
        } catch (_) {}
        if (title !== wantedTitle || !opened || !isElementStateActive(dialog)) continue;
        matches.push(dialog);
      }
    }

    return matches.length === 1 ? matches[0] : null;
  }

  function findApprovalProcessingConfirmButton(doc) {
    const dialog = findApprovalProcessingDialog(doc || document);
    if (!dialog) return null;

    const roots = collectRoots(dialog);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let buttons = [];
      try { buttons = Array.from(root.querySelectorAll('wa-button')); } catch (_) {}
      for (const button of buttons) {
        if (!button || seen.has(button)) continue;
        seen.add(button);
        if (!isElementStateActive(button) || isControlLocked(button)) continue;
        const caption = normalizeText(button.getAttribute && button.getAttribute('caption'));
        const advpl = normalizeText(button.getAttribute && button.getAttribute('data-advpl'));
        if (caption === 'confirmar' && advpl === 'tbrowsebutton') matches.push(button);
      }
    }

    if (matches.length === 1) return matches[0];
    const exact = matches.filter((button) => String(button.id || '') === 'COMP7507');
    return exact.length === 1 ? exact[0] : null;
  }

  function isCommissionApprovalTransitionComplete(before, after) {
    if (!before || !after || !after.found) return false;
    if (before.openCents <= 0) return after.openCents === 0;
    return after.openCents === 0 &&
      after.approvedCents === before.approvedCents + before.openCents &&
      after.sentPaymentCents === before.sentPaymentCents + before.openCents;
  }

  async function waitForApprovalFinancialUpdate(doc, groupValue, beforeInfo, options) {
    const source = doc || document;
    const opts = options || {};
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const signal = opts.signal;
    const timeoutMs = Math.max(100, Number(opts.timeoutMs) || APPROVAL_UPDATE_TIMEOUT_MS);
    const pollMs = Math.max(25, Number(opts.pollMs) || 500);
    const readGroup = typeof opts.readGroup === 'function'
      ? opts.readGroup
      : (value) => getCommissionApprovalRowInfo(source, value);

    let processingConfirmed = false;
    let afterInfo = null;
    let deadlineAt = Date.now() + timeoutMs;

    for (;;) {
      throwIfAborted(signal);

      if (!processingConfirmed) {
        const processingDialog = findApprovalProcessingDialog(source);
        if (processingDialog) {
          const confirmButton = findApprovalProcessingConfirmButton(source);
          if (!confirmButton) {
            throw new Error('Grupo ' + groupValue + ': a janela de processamento foi exibida, mas o botão Confirmar não foi encontrado de forma segura.');
          }

          onStatus('APROVAÇÃO — Grupo ' + groupValue + ': processamento concluído; confirmando resultado dos lotes...');
          emitDiagnostic(onLog, 'APPROVAL_PROCESSING_DIALOG', 'Janela adicional de processamento detectada após a aprovação.', {
            group: groupValue,
            dialogId: String(processingDialog.id || ''),
            target: describeActionTarget(confirmButton)
          });
          emitDiagnostic(onLog, 'APPROVAL_PROCESSING_CONFIRM', 'Confirmando a janela de processamento dos lotes.', {
            group: groupValue,
            target: describeActionTarget(confirmButton)
          });

          if (!dispatchWaButtonGesture(confirmButton)) {
            throw new Error('Grupo ' + groupValue + ': não foi possível acionar o Confirmar da janela de processamento.');
          }

          const closed = await waitForCondition(
            () => !findApprovalProcessingDialog(source),
            15000,
            250,
            signal
          );
          if (!closed) {
            throw new Error('Grupo ' + groupValue + ': o Protheus não fechou a janela de processamento após Confirmar.');
          }

          processingConfirmed = true;
          deadlineAt = Date.now() + timeoutMs;
          emitDiagnostic(onLog, 'APPROVAL_PROCESSING_CONFIRM_CONFIRMED', 'Janela adicional de processamento confirmada e fechada.', {
            group: groupValue
          });
          onStatus('APROVAÇÃO — Grupo ' + groupValue + ': aguardando atualização dos valores...');
        }
      }

      afterInfo = await Promise.resolve(readGroup(groupValue));
      if (isCommissionApprovalTransitionComplete(beforeInfo, afterInfo)) {
        return { updated: true, afterInfo, processingConfirmed };
      }

      const now = Date.now();
      if (now >= deadlineAt) {
        return { updated: false, afterInfo, processingConfirmed };
      }

      await abortableSleep(Math.min(pollMs, Math.max(25, deadlineAt - now)), signal);
    }
  }

  async function processCommissionApprovalSequence(groupValues, options) {
    const groups = Array.from(groupValues || []);
    const opts = options || {};
    const readGroup = typeof opts.readGroup === 'function' ? opts.readGroup : async function () { return null; };
    const approveGroup = typeof opts.approveGroup === 'function' ? opts.approveGroup : async function () { return { ok: true }; };
    const onSkip = typeof opts.onSkip === 'function' ? opts.onSkip : function () {};
    const onGroupStart = typeof opts.onGroupStart === 'function' ? opts.onGroupStart : function () {};
    const results = [];

    for (let index = 0; index < groups.length; index++) {
      const group = String(groups[index]);
      const total = groups.length;
      await onGroupStart(group, index, total);
      const info = await readGroup(group, index, total);
      if (!info || !info.found) {
        const missingInfo = info || { group, found: false, openCents: 0 };
        await onSkip(group, missingInfo, index, total);
        results.push({ group, skipped: true, approved: false, openCents: 0, reason: 'missing' });
        continue;
      }
      if (info.openCents < 0) throw new Error('Grupo ' + group + ': Vl.Aberto negativo não será aprovado automaticamente.');

      if (info.openCents === 0) {
        await onSkip(group, info, index, total);
        results.push({ group, skipped: true, approved: false, openCents: 0, reason: 'zero-open' });
        continue;
      }

      const result = await approveGroup(group, info, index, total);
      results.push(Object.assign({ group, skipped: false, approved: true, openCents: info.openCents }, result || {}));
    }

    return results;
  }

  function getNodeText(node) {
    if (!node) return '';
    try { if (node.innerText != null) return String(node.innerText); } catch (_) {}
    try { if (node.textContent != null) return String(node.textContent); } catch (_) {}
    return '';
  }

  function getExistingCommissionLotInfo(doc, groupValue) {
    const source = doc || document;
    const wantedGroup = normalizeText(groupValue);
    const roots = collectRoots(source);
    let sawCompatibleTable = false;
    let fallback = null;

    for (const root of roots) {
      let tables = [];
      try { tables = Array.from(root.querySelectorAll('table')); } catch (_) {}

      for (const table of tables) {
        let headers = [];
        try { headers = Array.from(table.querySelectorAll('thead th')); } catch (_) {}
        if (!headers.length) continue;

        const headerTexts = headers.map((header) => normalizeText(getNodeText(header)));
        const idGroupIndex = headerTexts.findIndex((text) => text === 'id grupo');
        const groupNameIndex = headerTexts.findIndex((text) => text === 'grupo comissão' || text === 'grupo comissao');
        const quantityIndex = headerTexts.findIndex((text) => text === 'qt.lotes');
        if (idGroupIndex < 0 || groupNameIndex < 0 || quantityIndex < 0) continue;
        if (!isElementStateActive(table)) continue;

        sawCompatibleTable = true;
        let rows = [];
        try { rows = Array.from(table.querySelectorAll('tbody tr')); } catch (_) {}

        let found = false;
        let quantity = 0;
        for (const row of rows) {
          let cells = [];
          try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
          if (cells.length <= Math.max(idGroupIndex, quantityIndex)) continue;

          const groupId = normalizeText(getNodeText(cells[idGroupIndex]));
          if (groupId !== wantedGroup) continue;
          found = true;
          quantity += Math.max(0, parseProtheusNumber(getNodeText(cells[quantityIndex])));
        }

        const current = {
          found,
          quantity,
          alreadyGenerated: found && quantity > 0
        };
        if (current.alreadyGenerated) return current;
        if (current.found || !fallback) fallback = current;
      }
    }

    return sawCompatibleTable ? (fallback || { found: false, quantity: 0, alreadyGenerated: false }) : null;
  }


  async function processCommissionGroupSequence(groupValues, options) {
    const groups = Array.from(groupValues || []);
    const opts = options || {};
    const checkGroup = typeof opts.checkGroup === 'function' ? opts.checkGroup : async function () { return { found: false, quantity: 0, alreadyGenerated: false }; };
    const generateGroup = typeof opts.generateGroup === 'function' ? opts.generateGroup : async function () { return { ok: true }; };
    const onSkip = typeof opts.onSkip === 'function' ? opts.onSkip : function () {};
    const onGroupStart = typeof opts.onGroupStart === 'function' ? opts.onGroupStart : function () {};
    const results = [];

    for (let index = 0; index < groups.length; index++) {
      const group = String(groups[index]);
      const total = groups.length;
      await onGroupStart(group, index, total);
      const existingLot = await checkGroup(group, index, total);

      if (existingLot && existingLot.alreadyGenerated) {
        await onSkip(group, existingLot, index, total);
        results.push({
          group,
          skipped: true,
          quantity: Math.max(0, Number(existingLot.quantity) || 0),
          alreadyGenerated: true
        });
        continue;
      }

      const generated = await generateGroup(group, index, total);
      results.push(Object.assign({
        group,
        skipped: false,
        alreadyGenerated: false
      }, generated || {}));
    }

    return results;
  }

  function findElementByText(doc, needles, selector) {
    const roots = collectRoots(doc || document);
    const query = selector || 'wa-button,button,input,a,wa-text-view,wa-text-input,[title],[caption],[aria-label],[value]';

    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(query)); } catch (_) {}

      for (const el of nodes) {
        if (!isElementActive(el)) continue;
        if (matchesAnyText(getElementTextData(el), needles)) return el;
      }
    }

    return null;
  }

  function findPainelComissoesPagar(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const wanted = normalizeText(TARGET_PANEL);
    const matches = [];
    const seen = new Set();

    for (const root of roots) {
      let nodes = [];
      try {
        nodes = Array.from(root.querySelectorAll('wa-text-view[data-advpl="tsay"],wa-text-view[title],wa-text-view[caption]'));
      } catch (_) {}

      for (const el of nodes) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (!isElementActive(el)) continue;

        let tag = '';
        let advpl = '';
        let title = '';
        let caption = '';
        try { tag = String(el.tagName || '').toUpperCase(); } catch (_) {}
        try { advpl = normalizeText(el.getAttribute && el.getAttribute('data-advpl')); } catch (_) {}
        try { title = normalizeText(el.getAttribute && el.getAttribute('title')); } catch (_) {}
        try { caption = normalizeText(el.getAttribute && el.getAttribute('caption')).replace(/^[•·\-\s]+/, '').trim(); } catch (_) {}

        if (tag !== 'WA-TEXT-VIEW') continue;
        if (advpl && advpl !== 'tsay') continue;
        if (title === wanted || caption === wanted) matches.push(el);
      }
    }

    if (matches.length > 1) {
      const exact = matches.filter((el) => {
        try {
          return normalizeText(el.getAttribute('title')) === wanted &&
            normalizeText(el.getAttribute('caption')).replace(/^[•·\-\s]+/, '').trim() === wanted;
        } catch (_) {
          return false;
        }
      });
      if (exact.length === 1) return exact[0];
      return null;
    }

    return matches[0] || null;
  }

  function normalizeActionCaption(value) {
    return normalizeText(value).replace(/[<>]+/g, '').replace(/\s+/g, ' ').trim();
  }

  function findProtheusButtonByCaption(doc, label) {
    const source = doc || document;
    const roots = collectRoots(source);
    const wanted = normalizeActionCaption(label);
    const matches = [];
    const seen = new Set();

    for (const root of roots) {
      let nodes = [];
      // Primeiro identificamos o componente Protheus pelo caption do host.
      // O <button> interno será resolvido apenas no momento do clique, evitando
      // contar host + Shadow DOM como dois controles diferentes.
      try { nodes = Array.from(root.querySelectorAll('wa-button[caption]')); } catch (_) {}
      for (const el of nodes) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (!isElementActive(el)) continue;
        if (isControlLocked(el)) continue;

        let caption = '';
        let text = '';
        let value = '';
        try { caption = el.getAttribute ? el.getAttribute('caption') || '' : ''; } catch (_) {}
        try { text = el.innerText || el.textContent || ''; } catch (_) {}
        try { value = el.getAttribute ? el.getAttribute('value') || '' : (el.value || ''); } catch (_) {}

        const candidates = [caption, text, value].map(normalizeActionCaption).filter(Boolean);
        if (candidates.some((candidate) => candidate === wanted || candidate.includes(wanted))) matches.push(el);
      }
    }

    return matches.length === 1 ? matches[0] : null;
  }

  function findLoteManualButton(doc) {
    return findProtheusButtonByCaption(doc || document, TARGET_LOTE_MANUAL) ||
      findElementByText(doc || document, [TARGET_LOTE_MANUAL], 'wa-button,button,input,[title],[caption],[value]');
  }

  function isCommissionPanelReady(currentDoc) {
    const source = currentDoc || document;
    try {
      if (getExistingCommissionLotInfo(source, COMMISSION_GROUP_VALUES[0]) !== null) return true;
    } catch (_) {}
    return !!findLoteManualButton(source);
  }

  function findAvancarButton(doc) {
    return findProtheusButtonByCaption(doc || document, TARGET_AVANCAR) ||
      findElementByText(doc || document, [TARGET_AVANCAR], 'wa-button,button,input,[title],[caption],[value]');
  }

  function getRenderedText(el) {
    if (!el) return '';
    try {
      if ('innerText' in el) return el.innerText || '';
    } catch (_) {}
    try { return el.textContent || ''; } catch (_) {}
    return '';
  }

  function getElementView(el) {
    try {
      if (el && el.ownerDocument && el.ownerDocument.defaultView) return el.ownerDocument.defaultView;
    } catch (_) {}
    try { if (typeof window !== 'undefined') return window; } catch (_) {}
    return null;
  }

  function getComposedParentForState(node) {
    if (!node) return null;
    try { if (node.parentElement) return node.parentElement; } catch (_) {}
    try {
      const root = node.getRootNode && node.getRootNode();
      if (root && root.host) return root.host;
    } catch (_) {}
    return null;
  }

  // "Ativo" para controles de automacao significa montado e renderizado pelo
  // Protheus. Nao exige estar dentro da viewport: o WebApp usa areas rolaveis e
  // muitos controles validos ficam fora da parte atualmente visivel da tela.
  // Tambem nao depende de foco, document.hidden ou aplicativo em primeiro plano.
  function isElementActive(el) {
    if (!el) return false;
    try { if (typeof el.isConnected === 'boolean' && !el.isConnected) return false; } catch (_) {}
    const view = getElementView(el);

    let current = el;
    for (let depth = 0; current && depth < 40; depth++) {
      try {
        if (current.hidden === true) return false;
        if (current.getAttribute) {
          if (current.getAttribute('hidden') !== null) return false;
          if (normalizeText(current.getAttribute('aria-hidden')) === 'true') return false;
          if (current.getAttribute('inert') !== null) return false;
        }
      } catch (_) {}

      let style = null;
      try {
        if (view && typeof view.getComputedStyle === 'function') style = view.getComputedStyle(current);
      } catch (_) {}
      if (!style) {
        try { style = current.style || null; } catch (_) {}
      }

      if (style) {
        try {
          const display = normalizeText(style.display);
          const visibility = normalizeText(style.visibility);
          const contentVisibility = normalizeText(style.contentVisibility || style['content-visibility']);
          const opacity = Number.parseFloat(style.opacity);
          if (display === 'none') return false;
          if (visibility === 'hidden' || visibility === 'collapse') return false;
          if (contentVisibility === 'hidden') return false;
          if (Number.isFinite(opacity) && opacity <= 0.001) return false;
        } catch (_) {}
      }

      current = getComposedParentForState(current);
    }

    try {
      if (typeof el.getBoundingClientRect === 'function') {
        const rect = el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
      }
    } catch (_) {}

    return true;
  }

  // Marcadores de estado transitório (Gerando composição, Log, Atualizando
  // Listagem) precisam de uma regra mais restrita. O Protheus pode manter
  // janelas antigas montadas fora da área visível; para esses marcadores, fora
  // da viewport significa estado INATIVO. Essa regra NAO e usada para botoes,
  // campos ou itens de menu.
  function isElementStateActive(el) {
    if (!isElementActive(el)) return false;
    const view = getElementView(el);
    try {
      if (typeof el.getBoundingClientRect === 'function') {
        const rect = el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        if (view) {
          const width = Number(view.innerWidth);
          const height = Number(view.innerHeight);
          if (Number.isFinite(width) && width > 0 && (rect.right <= 0 || rect.left >= width)) return false;
          if (Number.isFinite(height) && height > 0 && (rect.bottom <= 0 || rect.top >= height)) return false;
        }
      }
    } catch (_) {}
    return true;
  }

  function findTextMarkerInternal(doc, needle, options) {
    const source = doc || document;
    const opts = options || {};
    const requireActive = opts.requireActive === true;
    const preferLeaf = opts.preferLeaf === true;
    const useRenderedText = opts.useRenderedText !== false;
    const roots = collectRoots(source);
    const query = 'wa-text-view,label,span,div,[title],[caption]';
    const wanted = normalizeText(needle);
    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(query)); } catch (_) {}

      const matches = [];
      for (const el of nodes) {
        const data = getElementTextData(el);
        let text = '';
        if (useRenderedText) {
          text = getRenderedText(el);
        } else {
          try { text = el.textContent || el.innerText || ''; } catch (_) {}
        }

        const candidates = [
          { value: data.title, weight: -1000 },
          { value: data.caption, weight: -900 },
          { value: text, weight: 0 }
        ];

        let score = Number.POSITIVE_INFINITY;
        for (const candidate of candidates) {
          const normalized = normalizeText(candidate.value);
          if (!normalized || !normalized.includes(wanted)) continue;
          score = Math.min(score, candidate.weight + normalized.length);
        }
        if (!Number.isFinite(score)) continue;
        matches.push({ el, score, active: isElementStateActive(el) });
      }

      let inheritedAncestors = null;
      if (preferLeaf && matches.length > 1) {
        const matchedElements = new Set(matches.map((item) => item.el));
        inheritedAncestors = new Set();
        for (const item of matches) {
          let current = getComposedParentForState(item.el);
          for (let depth = 0; current && depth < 30; depth++) {
            if (matchedElements.has(current)) inheritedAncestors.add(current);
            current = getComposedParentForState(current);
          }
        }
      }

      for (const item of matches) {
        if (requireActive && !item.active) continue;
        // Evita falso positivo em ancestrais visiveis cujo texto vem apenas
        // de um marcador filho que ja esta oculto. Isso era o que deixava
        // "Atualizando Listagem" preso em ATIVO depois do popup sumir.
        if (inheritedAncestors && inheritedAncestors.has(item.el)) continue;
        if (item.score < bestScore) {
          best = item.el;
          bestScore = item.score;
        }
      }
    }

    return best;
  }

  function findActiveTextMarker(doc, needle, options) {
    const opts = Object.assign({}, options || {}, { requireActive: true, useRenderedText: true });
    return findTextMarkerInternal(doc || document, needle, opts);
  }

  function findTextMarkerAnyState(doc, needle, options) {
    const opts = Object.assign({}, options || {}, { requireActive: false, useRenderedText: false });
    return findTextMarkerInternal(doc || document, needle, opts);
  }

  function findBestTextMarker(doc, needle) {
    return findActiveTextMarker(doc || document, needle);
  }

  function findProcessingWindowMarker(doc) {
    return findActiveTextMarker(doc || document, PROCESSING_WINDOW_TEXT);
  }

  function findCommissionLogMarker(doc) {
    return findActiveTextMarker(doc || document, LOG_WINDOW_TEXT);
  }

  function findUpdatingListMarker(doc) {
    return findActiveTextMarker(doc || document, UPDATING_WINDOW_TEXT, { preferLeaf: true });
  }

  function nodeContainsText(node, needle) {
    if (!node) return false;
    const wanted = normalizeText(needle);
    if (!wanted) return false;

    let text = '';
    let title = '';
    let caption = '';
    try { text = node.textContent || node.innerText || ''; } catch (_) {}
    try { title = node.getAttribute ? node.getAttribute('title') || '' : ''; } catch (_) {}
    try { caption = node.getAttribute ? node.getAttribute('caption') || '' : ''; } catch (_) {}

    return [text, title, caption].some((value) => normalizeText(value).includes(wanted));
  }

  function nodeContainsRenderedText(node, needle) {
    if (!node) return false;
    const wanted = normalizeText(needle);
    if (!wanted) return false;

    let el = node;
    try {
      if (node.nodeType === 3 && node.parentElement) el = node.parentElement;
    } catch (_) {}

    try {
      if (el && el.getAttribute && !isElementStateActive(el)) return false;
    } catch (_) {}

    let title = '';
    let caption = '';
    try { title = el && el.getAttribute ? el.getAttribute('title') || '' : ''; } catch (_) {}
    try { caption = el && el.getAttribute ? el.getAttribute('caption') || '' : ''; } catch (_) {}
    const rendered = getRenderedText(el);

    return [rendered, title, caption].some((value) => normalizeText(value).includes(wanted));
  }

  function getComposedParent(node) {
    if (!node) return null;
    try { if (node.parentElement) return node.parentElement; } catch (_) {}
    try {
      const root = node.getRootNode && node.getRootNode();
      if (root && root.host) return root.host;
    } catch (_) {}
    return null;
  }

  function findScopedButtonByText(marker, label) {
    if (!marker) return null;
    const selector = 'wa-button,button,input,[title],[caption],[value]';
    let container = getComposedParent(marker) || marker;

    for (let depth = 0; container && depth < 14; depth++) {
      let nodes = [];
      try { nodes = Array.from(container.querySelectorAll(selector)); } catch (_) {}
      const matches = nodes.filter((el) => isElementActive(el) && matchesAnyText(getElementTextData(el), [label]));
      if (matches.length === 1) return matches[0];
      container = getComposedParent(container);
    }

    return null;
  }

  // O Cancelar do Log e um TBrowseButton do Protheus. Ele pode estar em um
  // ramo diferente do marcador textual do Log, portanto nao dependemos da
  // arvore de ancestrais do titulo para encontra-lo.
  function findLogCancelButton(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();

    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('wa-button[data-advpl="tbrowsebutton"]')); } catch (_) {}

      for (const el of nodes) {
        if (!el || seen.has(el)) continue;
        seen.add(el);

        let caption = '';
        let advpl = '';
        let className = '';
        try {
          caption = normalizeText(el.getAttribute('caption') || '');
          advpl = normalizeText(el.getAttribute('data-advpl') || '');
          className = normalizeText(el.getAttribute('class') || '');
        } catch (_) {}

        if (caption !== 'cancelar') continue;
        if (advpl !== 'tbrowsebutton') continue;
        if (className && !className.split(/\s+/).includes('dict-tbrowsebutton')) continue;
        if (!isElementActive(el)) continue;
        if (isControlLocked(el)) continue;
        matches.push(el);
      }
    }

    // Segurança: nunca adivinhar entre dois botoes Cancelar ativos.
    return matches.length === 1 ? matches[0] : null;
  }

  function isNodeConnected(node) {
    if (!node) return false;
    try {
      if (typeof node.isConnected === 'boolean') return node.isConnected;
    } catch (_) {}
    return true;
  }

  function getObserverCtor(source) {
    try {
      if (source && source.defaultView && source.defaultView.MutationObserver) return source.defaultView.MutationObserver;
    } catch (_) {}
    try { if (typeof MutationObserver !== 'undefined') return MutationObserver; } catch (_) {}
    return null;
  }

  // Watcher direcionado: depois de localizar o marcador, observa apenas o
  // proprio elemento e seus ancestrais. Isso evita observar o DOM inteiro do
  // Protheus e previne a degradacao progressiva de desempenho.
  function createElementStateWatcher(doc, needle, options) {
    const source = doc || document;
    const opts = options || {};
    const fallbackMs = Math.max(500, Number(opts.fallbackMs) || STATE_WATCH_FALLBACK_MS);
    const missingRescanMs = Math.max(500, Number(opts.missingRescanMs) || MARKER_MISSING_RESCAN_MS);
    const inactiveRescanMs = Math.max(1000, Number(opts.inactiveRescanMs) || MARKER_INACTIVE_RESCAN_MS);
    const ObserverCtor = getObserverCtor(source);
    const preferLeaf = opts.preferLeaf === true;

    let marker = null;
    let active = false;
    let initialized = false;
    let stopped = false;
    let lastSearchAt = 0;
    let timer = null;
    let observer = null;
    const transitions = [];
    const waiters = new Set();

    const notifyWaiters = () => {
      for (const waiter of Array.from(waiters)) {
        if (waiter.wanted !== active) continue;
        waiters.delete(waiter);
        try { waiter.cleanup(); } catch (_) {}
        waiter.resolve(marker || true);
      }
    };

    const recordState = (next) => {
      next = !!next;
      if (!initialized || next !== active) {
        active = next;
        initialized = true;
        transitions.push({ active: next, at: Date.now() });
        if (transitions.length > 40) transitions.splice(0, transitions.length - 40);
      }
      notifyWaiters();
    };

    const disconnectObserver = () => {
      if (!observer) return;
      try { observer.disconnect(); } catch (_) {}
      observer = null;
    };

    const attachTargetedObserver = () => {
      disconnectObserver();
      if (!ObserverCtor || !marker) return;
      try {
        observer = new ObserverCtor(() => {
          if (stopped) return;
          if (!isNodeConnected(marker)) {
            marker = null;
            recordState(false);
            return;
          }
          recordState(isElementStateActive(marker));
        });

        const targets = [];
        let current = marker;
        for (let depth = 0; current && depth < 18; depth++) {
          targets.push(current);
          current = getComposedParentForState(current);
        }

        for (const target of targets) {
          try {
            observer.observe(target, {
              attributes: true,
              attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'inert']
            });
          } catch (_) {}
        }

        // Texto/filhos somente no proprio marcador: escopo pequeno e barato.
        try {
          observer.observe(marker, { childList: true, subtree: true, characterData: true });
        } catch (_) {}
      } catch (_) {
        observer = null;
      }
    };

    const switchMarker = (nextMarker) => {
      if (nextMarker === marker) return;
      marker = nextMarker || null;
      attachTargetedObserver();
      recordState(marker ? isElementStateActive(marker) : false);
    };

    const searchMarker = (preferActive) => {
      lastSearchAt = Date.now();
      let found = null;
      if (preferActive) found = findActiveTextMarker(source, needle, { preferLeaf });
      if (!found) found = findTextMarkerAnyState(source, needle, { preferLeaf });
      if (found) switchMarker(found);
      else if (!marker || !isNodeConnected(marker)) switchMarker(null);
    };

    const evaluate = () => {
      if (stopped) return active;
      const now = Date.now();

      if (marker && !isNodeConnected(marker)) {
        switchMarker(null);
      }

      if (!marker) {
        if (now - lastSearchAt >= missingRescanMs) searchMarker(true);
      } else {
        recordState(isElementStateActive(marker));
        // Rescan raro apenas para trocar um clone antigo por um novo marcador ativo.
        if (!active && now - lastSearchAt >= inactiveRescanMs) {
          const activeCandidate = findActiveTextMarker(source, needle, { preferLeaf });
          lastSearchAt = now;
          if (activeCandidate && activeCandidate !== marker) switchMarker(activeCandidate);
        }
      }

      return active;
    };

    searchMarker(true);
    timer = setInterval(evaluate, fallbackMs);

    return {
      getMarker() {
        return marker;
      },
      isActive() {
        return active;
      },
      resetTransitions() {
        transitions.length = 0;
      },
      getTransitions() {
        return transitions.slice();
      },
      waitForState(wanted, signal) {
        wanted = !!wanted;
        throwIfAborted(signal);
        if (active === wanted) return Promise.resolve(marker || true);

        return new Promise((resolve, reject) => {
          const waiter = {
            wanted,
            resolve,
            reject,
            cleanup: function () {}
          };

          const onAbort = () => {
            waiters.delete(waiter);
            reject(makeAbortError());
          };
          waiter.cleanup = () => {
            if (signal && typeof signal.removeEventListener === 'function') {
              try { signal.removeEventListener('abort', onAbort); } catch (_) {}
            }
          };

          if (signal && typeof signal.addEventListener === 'function') {
            signal.addEventListener('abort', onAbort, { once: true });
          }
          waiters.add(waiter);
        });
      },
      disconnect() {
        stopped = true;
        if (timer) clearInterval(timer);
        disconnectObserver();
        for (const waiter of Array.from(waiters)) {
          waiters.delete(waiter);
          try { waiter.cleanup(); } catch (_) {}
          waiter.reject(makeAbortError('Watcher encerrado.'));
        }
      }
    };
  }

  function findCompletedActiveCycle(transitions, armedAt, gateAt) {
    let startAt = null;
    for (const transition of transitions || []) {
      if (transition.at < armedAt) continue;
      if (transition.active) {
        if (startAt == null) startAt = transition.at;
      } else if (startAt != null) {
        const endAt = transition.at;
        if (endAt >= gateAt) return { startAt, endAt };
        startAt = null;
      }
    }
    return null;
  }

  function findOpenActiveCycle(transitions, armedAt, gateAt) {
    let startAt = null;
    for (const transition of transitions || []) {
      if (transition.at < armedAt) continue;
      if (transition.active) startAt = transition.at;
      else startAt = null;
    }
    if (startAt != null && Date.now() >= gateAt) return { startAt };
    return null;
  }

  async function monitorCommissionProcessing(doc, options) {
    const source = doc || document;
    const onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    const onLog = options && typeof options.onLog === 'function' ? options.onLog : function () {};
    const signal = options && options.signal;

    // Criados imediatamente apos Finalizar para capturar transicoes rapidas,
    // mas Atualizando Listagem so passa a valer depois que o calculo iniciou.
    const processing = createElementStateWatcher(source, PROCESSING_WINDOW_TEXT, { inactiveRescanMs: 2000 });
    const log = createElementStateWatcher(source, LOG_WINDOW_TEXT, { inactiveRescanMs: 2000 });
    const updating = createElementStateWatcher(source, UPDATING_WINDOW_TEXT, { inactiveRescanMs: 5000, preferLeaf: true });

    try {
      throwIfAborted(signal);
      onStatus('FASE 1/5 — ignorando Atualizando Listagem inicial; aguardando Gerando composição ATIVO...');
      await processing.waitForState(true, signal);
      const processingStartedAt = Date.now();

      // Se uma Atualizando Listagem antiga ainda estiver ATIVA neste instante,
      // exigimos primeiro que ela fique INATIVA. Somente o proximo ciclo conta.
      updating.resetTransitions();
      let updateArmed = !updating.isActive();
      let updateArmedAt = updateArmed ? processingStartedAt : 0;

      onStatus('FASE 2/5 — Gerando composição ATIVO. Monitorando cálculo e Log...');

      let logCancelAt = 0;
      let cancelAttempts = 0;
      let lastCancelAttemptAt = 0;
      let processingEndedAt = 0;

      while (!processingEndedAt) {
        throwIfAborted(signal);

        if (!updateArmed && !updating.isActive()) {
          updateArmed = true;
          updateArmedAt = Date.now();
          updating.resetTransitions();
          onStatus('FASE 2/5 — atualização inicial INATIVA; monitorando cálculo e Log...');
        }

        if (log.isActive()) {
          const now = Date.now();
          if (cancelAttempts === 0 || (cancelAttempts < 3 && now - lastCancelAttemptAt >= 1500)) {
            onStatus('FASE 3/5 — Log ATIVO. Procurando TBrowseButton Cancelar...');
            const cancel = findLogCancelButton(source);
            if (cancel) {
              onStatus('FASE 3/5 — Cancelar do Log encontrado. Acionando com confirmação...');
              throwIfAborted(signal);
              lastCancelAttemptAt = now;
              cancelAttempts++;
              const cancelConfirmed = await performConfirmedClick(source, {
                label: 'Cancelar do Log',
                findTarget: findLogCancelButton,
                isSuccess: (currentDoc) => !findCommissionLogMarker(currentDoc),
                maxAttempts: 1,
                effectTimeoutMs: 1800,
                effectPollMs: 200,
                retryDelayMs: 0,
                onStatus, onLog, signal
              });
              if (cancelConfirmed) {
                if (!logCancelAt) logCancelAt = Date.now();
                onStatus('FASE 3/5 — Cancelar confirmado. Aguardando fechamento do cálculo...');
              } else {
                onStatus('FASE 3/5 — Cancelar não foi confirmado. Nova tentativa será feita...');
              }
            } else {
              onStatus('FASE 3/5 — Log ATIVO, mas Cancelar ainda não foi localizado...');
            }
          }
        }

        if (!processing.isActive()) {
          // Usa o timestamp real registrado pelo watcher, nao o momento em que
          // este loop percebeu a mudanca. Assim ciclos muito rapidos de
          // Atualizando Listagem que ocorram entre dois polls nao sao descartados.
          const processingTransitions = processing.getTransitions();
          const lastInactive = processingTransitions.slice().reverse().find((transition) =>
            transition.active === false && transition.at >= processingStartedAt
          );
          processingEndedAt = lastInactive ? lastInactive.at : Date.now();
          break;
        }

        await abortableSleep(INTENSIVE_POLL_INTERVAL_MS, signal);
      }

      const gateAt = processingEndedAt;
      const configuredSafetyTimeout = options && Number(options.postProcessingSafetyTimeoutMs);
      const safetyTimeoutMs = Number.isFinite(configuredSafetyTimeout) && configuredSafetyTimeout >= 0
        ? configuredSafetyTimeout
        : POST_PROCESSING_SAFETY_TIMEOUT_MS;
      const safetyStartedAt = Date.now();
      const safetyDeadlineAt = safetyStartedAt + safetyTimeoutMs;
      onStatus('FASE 4/5 — Gerando composição INATIVO. Janela de segurança de 10 segundos iniciada...');

      let finalUpdateSeen = false;
      for (;;) {
        throwIfAborted(signal);
        const now = Date.now();

        // A atualizacao anterior ao calculo nao vale. Quando ela finalmente
        // ficar INATIVA, armamos o watcher para aceitar somente o proximo ciclo.
        if (!updateArmed && !updating.isActive()) {
          updateArmed = true;
          updateArmedAt = now;
          updating.resetTransitions();
          onStatus('FASE 5/5 — Atualizando Listagem anterior ficou INATIVO. Aguardando ciclo final...');
        }

        if (updateArmed) {
          const transitions = updating.getTransitions();
          const completed = findCompletedActiveCycle(transitions, updateArmedAt, gateAt);
          if (completed) finalUpdateSeen = true;

          const open = findOpenActiveCycle(transitions, updateArmedAt, gateAt);
          if (open || (now >= gateAt && updating.isActive())) finalUpdateSeen = true;

          // Se o ciclo final foi observado e ja esta INATIVO, encerramos cedo.
          // Nao precisamos capturar o exato milissegundo da transicao.
          if (finalUpdateSeen && !updating.isActive()) {
            onStatus('FASE 5/5 — Atualizando Listagem final concluiu. Aguardando 1 segundo...');
            await abortableSleep(POST_UPDATE_DELAY_MS, signal);
            return true;
          }
        }

        // O Atualizando Listagem e um sinal auxiliar. Nunca pode prender a
        // rotina indefinidamente: apos 10 segundos do fim do calculo, seguimos.
        if (now >= safetyDeadlineAt) {
          onStatus('FASE 5/5 — timeout de segurança de 10 segundos atingido. Seguindo a rotina...');
          return true;
        }

        if (finalUpdateSeen) {
          onStatus('FASE 5/5 — Atualizando Listagem final ATIVO registrado. Aguardando INATIVO ou timeout de segurança...');
        } else if (updateArmed) {
          onStatus('FASE 5/5 — aguardando Atualizando Listagem final ou timeout de segurança...');
        } else {
          onStatus('FASE 5/5 — aguardando atualização anterior ficar INATIVA ou timeout de segurança...');
        }

        await abortableSleep(INTENSIVE_POLL_INTERVAL_MS, signal);
      }
    } finally {
      processing.disconnect();
      log.disconnect();
      updating.disconnect();
    }
  }

  function findCalculateNowMarker(doc) {
    return findElementByText(
      doc || document,
      [TARGET_CALCULAR_AGORA],
      'wa-text-view,label,span,div,[title],[caption]'
    );
  }

  function findFinalizarButton(doc) {
    return findProtheusButtonByCaption(doc || document, TARGET_FINALIZAR) ||
      findElementByText(
        doc || document,
        [TARGET_FINALIZAR],
        'wa-button,button,input,[title],[caption],[value]'
      );
  }

  function getNativeActionTarget(el) {
    if (!el) return null;
    let tag = '';
    try { tag = String(el.tagName || '').toUpperCase(); } catch (_) {}

    if (tag === 'WA-BUTTON' || tag === 'WA-TAB-BUTTON') {
      try {
        if (el.shadowRoot) {
          const inner = el.shadowRoot.querySelector('button:not([disabled]),input[type="button"]:not([disabled]),input[type="submit"]:not([disabled])');
          if (inner) return inner;
        }
      } catch (_) {}
    }

    // Itens de menu e textos clicáveis do Protheus recebem a interação no
    // elemento interno do Shadow DOM. Disparar mouse/pointer apenas no host
    // pode não acionar o handler ADVPL, mesmo que o elemento seja encontrado.
    if (tag === 'WA-MENU-ITEM' || tag === 'WA-MENU-POPUP-ITEM') {
      try {
        if (el.shadowRoot) {
          const inner = el.shadowRoot.querySelector('span.caption,[class~="caption"],span[tabindex]');
          if (inner) return inner;
        }
      } catch (_) {}
    }

    if (tag === 'WA-TEXT-VIEW') {
      try {
        if (el.shadowRoot) {
          const inner = el.shadowRoot.querySelector('label,[role="button"],[tabindex]');
          if (inner) return inner;
        }
      } catch (_) {}
    }

    if (tag === 'WA-CHECKBOX') {
      try {
        if (el.shadowRoot) {
          const label = el.shadowRoot.querySelector('label');
          if (label) return label;
          const inner = el.shadowRoot.querySelector('input[type="checkbox"]:not([disabled])');
          if (inner) return inner;
        }
      } catch (_) {}
    }

    if (tag === 'WA-TEXT-INPUT') {
      try {
        if (el.shadowRoot) {
          const inner = el.shadowRoot.querySelector('input:not([disabled]):not([readonly]),textarea:not([disabled]):not([readonly])');
          if (inner) return inner;
        }
      } catch (_) {}
    }

    return el;
  }

  function clickElement(el) {
    if (!el || isControlLocked(el)) return false;
    const target = getNativeActionTarget(el);
    if (!target || isControlLocked(target)) return false;

    // Não usamos foco da janela, coordenadas ou eventos de mouse reais. Para
    // wa-button o clique vai direto ao <button> nativo do Shadow DOM, cuja
    // mensagem click atravessa o Shadow DOM e chega ao componente Protheus.
    try {
      if (typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (_) {} }
      }
      if (typeof target.click === 'function') {
        target.click();
        return true;
      }
    } catch (_) {}

    try {
      const view = getElementView(target);
      const MouseCtor = view && view.MouseEvent ? view.MouseEvent : (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
      if (MouseCtor && typeof target.dispatchEvent === 'function') {
        target.dispatchEvent(new MouseCtor('click', { bubbles: true, cancelable: true, composed: true, button: 0 }));
        return true;
      }
    } catch (_) {}

    return false;
  }

  function dispatchWaButtonGesture(el) {
    if (!el || isControlLocked(el)) return false;
    const target = getNativeActionTarget(el);
    if (!target || isControlLocked(target)) return false;

    try {
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    } catch (_) {}

    let rect = null;
    try { rect = target.getBoundingClientRect && target.getBoundingClientRect(); } catch (_) {}
    const clientX = rect && Number.isFinite(rect.left) && Number.isFinite(rect.width) ? rect.left + (rect.width / 2) : 0;
    const clientY = rect && Number.isFinite(rect.top) && Number.isFinite(rect.height) ? rect.top + (rect.height / 2) : 0;
    const view = getElementView(target);
    const MouseCtor = view && view.MouseEvent ? view.MouseEvent : (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
    const PointerCtor = view && view.PointerEvent ? view.PointerEvent : (typeof PointerEvent !== 'undefined' ? PointerEvent : null);
    if (!MouseCtor && !PointerCtor) return false;

    try {
      if (typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (_) {} }
      }
    } catch (_) {}

    const downInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: view || null,
      detail: 1,
      button: 0,
      buttons: 1,
      clientX,
      clientY
    };
    const upInit = Object.assign({}, downInit, { buttons: 0 });

    try {
      if (PointerCtor) target.dispatchEvent(new PointerCtor('pointerdown', Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, downInit)));
      if (MouseCtor) target.dispatchEvent(new MouseCtor('mousedown', downInit));
      if (PointerCtor) target.dispatchEvent(new PointerCtor('pointerup', Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, upInit)));
      if (MouseCtor) target.dispatchEvent(new MouseCtor('mouseup', upInit));
      if (MouseCtor) target.dispatchEvent(new MouseCtor('click', upInit));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function waitForCondition(predicate, timeoutMs, pollMs, signal) {
    const timeout = Math.max(0, Number(timeoutMs) || 0);
    const poll = Math.max(25, Number(pollMs) || ACTION_EFFECT_POLL_MS);
    const startedAt = Date.now();

    for (;;) {
      throwIfAborted(signal);
      try { if (predicate()) return true; } catch (_) {}
      if (Date.now() - startedAt >= timeout) return false;
      await abortableSleep(Math.min(poll, Math.max(25, timeout - (Date.now() - startedAt))), signal);
    }
  }

  async function waitForStableCondition(predicate, timeoutMs, pollMs, stabilityMs, signal, onUnstable) {
    const timeout = Math.max(0, Number(timeoutMs) || 0);
    const poll = Math.max(25, Number(pollMs) || ACTION_EFFECT_POLL_MS);
    const stability = Math.max(0, Number(stabilityMs) || 0);
    const startedAt = Date.now();
    let stableSince = null;

    for (;;) {
      throwIfAborted(signal);
      let matched = false;
      try { matched = !!predicate(); } catch (_) {}
      const now = Date.now();

      if (matched) {
        if (stableSince == null) stableSince = now;
        if (stability === 0 || now - stableSince >= stability) return true;
      } else if (stableSince != null) {
        if (typeof onUnstable === 'function') {
          try { onUnstable({ stableForMs: now - stableSince }); } catch (_) {}
        }
        stableSince = null;
      }

      if (now - startedAt >= timeout) return false;
      const remaining = timeout - (now - startedAt);
      await abortableSleep(Math.min(poll, Math.max(25, remaining)), signal);
    }
  }

  async function waitForConditionWithStateWatchdog(predicate, timeoutMs, pollMs, signal, options) {
    const opts = options || {};
    const timeout = Math.max(0, Number(timeoutMs) || 0);
    const poll = Math.max(25, Number(pollMs) || ACTION_EFFECT_POLL_MS);
    const stallMs = Math.max(25, Number(opts.stallMs) || STATE_WATCHDOG_STALL_MS);
    const recheckMs = Math.max(25, Number(opts.recheckMs) || STATE_WATCHDOG_RECHECK_MS);
    const maxRecoveries = Math.max(0, Number.isFinite(Number(opts.maxRecoveries)) ? Number(opts.maxRecoveries) : STATE_WATCHDOG_MAX_RECOVERIES);
    const inspect = typeof opts.inspect === 'function' ? opts.inspect : null;
    const recover = typeof opts.recover === 'function' ? opts.recover : null;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const label = String(opts.label || 'Etapa');
    const startedAt = Date.now();
    let nextInspectionAt = startedAt + stallMs;
    let inspections = 0;
    let recoveries = 0;

    for (;;) {
      throwIfAborted(signal);
      try {
        if (predicate()) return { matched: true, inspections, recoveries, elapsedMs: Date.now() - startedAt };
      } catch (_) {}

      const now = Date.now();
      if (now - startedAt >= timeout) {
        return { matched: false, inspections, recoveries, elapsedMs: now - startedAt };
      }

      if (inspect && now >= nextInspectionAt) {
        inspections += 1;
        let report = null;
        try { report = await Promise.resolve(inspect({ inspections, recoveries, elapsedMs: now - startedAt })); } catch (error) {
          emitDiagnostic(onLog, 'STATE_WATCHDOG_INSPECT_ERROR', label + ': falha ao inspecionar o estado.', { message: String(error && error.message || error) });
          report = { action: 'ambiguous', reason: 'inspection-error' };
        }
        const action = normalizeText(report && report.action) || 'ambiguous';
        emitDiagnostic(onLog, 'STATE_WATCHDOG_CHECK', label + ': reconciliando estado após espera acima do normal.', {
          inspections, recoveries, action, reason: report && report.reason ? String(report.reason) : ''
        });

        if (action === 'fail') {
          const message = report && report.message ? String(report.message) : (label + ': estado inconsistente detectado pelo watchdog.');
          throw new Error(message);
        }

        if (action === 'recover') {
          if (!recover || recoveries >= maxRecoveries) {
            emitDiagnostic(onLog, 'STATE_WATCHDOG_RECOVERY_BLOCKED', label + ': recuperação automática bloqueada pelo limite de segurança.', { inspections, recoveries, maxRecoveries });
          } else {
            recoveries += 1;
            emitDiagnostic(onLog, 'STATE_WATCHDOG_RECOVER', label + ': estado anterior confirmado; executando uma recuperação segura.', {
              inspections, recoveries, reason: report && report.reason ? String(report.reason) : ''
            });
            const recovered = await Promise.resolve(recover(report, { inspections, recoveries }));
            if (!recovered) {
              emitDiagnostic(onLog, 'STATE_WATCHDOG_RECOVER_NO_EFFECT', label + ': a recuperação não confirmou efeito imediato; observação continuará.', { inspections, recoveries });
            }
            nextInspectionAt = Date.now() + stallMs;
            continue;
          }
        } else if (action === 'ambiguous') {
          emitDiagnostic(onLog, 'STATE_WATCHDOG_AMBIGUOUS', label + ': estado ambíguo; nenhuma ação automática será executada.', {
            inspections, recoveries, reason: report && report.reason ? String(report.reason) : ''
          });
        }

        const requestedNextCheckMs = report && Number(report.nextCheckMs);
        nextInspectionAt = Date.now() + (Number.isFinite(requestedNextCheckMs) && requestedNextCheckMs >= 25 ? requestedNextCheckMs : recheckMs);
      }

      await abortableSleep(Math.min(poll, Math.max(25, timeout - (Date.now() - startedAt))), signal);
    }
  }

  function normalizeVerifiedActionState(report) {
    const raw = typeof report === 'string' ? report : (report && report.state);
    const state = normalizeText(raw || 'ambiguous');
    if (state === 'success' || state === 'previous' || state === 'processing' || state === 'ambiguous' || state === 'failed') {
      return state;
    }
    return 'ambiguous';
  }

  async function performVerifiedAction(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const label = String(opts.label || 'Ação');
    const findTarget = typeof opts.findTarget === 'function' ? opts.findTarget : function () { return null; };
    const execute = typeof opts.execute === 'function' ? opts.execute : clickElement;
    const isSuccess = typeof opts.isSuccess === 'function' ? opts.isSuccess : function () { return false; };
    const inspectRetryState = typeof opts.inspectRetryState === 'function' ? opts.inspectRetryState : null;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const started=Date.now(),rawLog=typeof opts.onLog==='function'?opts.onLog:()=>{};
    const onLog=(category,message,data)=>rawLog(category,message,{...data,actionElapsedMs:Date.now()-started,findTarget:findTarget.name||'predicado local',expectedEffect:isSuccess.name||label});
    const signal = opts.signal;
    const requestedPolicy = String(opts.retryPolicy || VERIFIED_ACTION_RETRY_POLICIES.SAFE);
    const retryPolicy = Object.values(VERIFIED_ACTION_RETRY_POLICIES).includes(requestedPolicy)
      ? requestedPolicy
      : VERIFIED_ACTION_RETRY_POLICIES.SAFE;
    const requestedAttempts = Math.max(1, Math.trunc(Number(opts.maxAttempts) || ACTION_MAX_ATTEMPTS));
    const maxAttempts = retryPolicy===VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY ? requestedAttempts : Math.max(ACTION_MAX_ATTEMPTS,requestedAttempts);
    const effectTimeoutMs = Math.max(10, Number(opts.effectTimeoutMs) || ACTION_EFFECT_TIMEOUT_MS);
    const effectPollMs = Math.max(5, Number(opts.effectPollMs) || ACTION_EFFECT_POLL_MS);
    const retryDelayMs = Math.max(ACTION_RETRY_DELAY_MS,Number(opts.retryDelayMs)||0);
    const processingTimeoutMs = Math.max(0, Number.isFinite(Number(opts.processingTimeoutMs)) ? Number(opts.processingTimeoutMs) : effectTimeoutMs);
    const stepDelayMs = Math.max(0, Number(opts.stepDelayMs) || 0);
    const successStabilityMs = Math.max(0, Number(opts.successStabilityMs) || 0);

    const successNow = async () => {
      let matched = false;
      try { matched = !!isSuccess(source); } catch (_) {}
      if (!matched) return false;
      if (successStabilityMs <= 0) return true;
      return waitForStableCondition(
        () => isSuccess(source),
        Math.max(successStabilityMs + effectPollMs, effectPollMs),
        effectPollMs,
        successStabilityMs,
        signal
      );
    };
    const waitSuccess = async (timeoutMs) => {
      if (successStabilityMs > 0) {
        return waitForStableCondition(
          () => isSuccess(source),
          Math.max(successStabilityMs, Number(timeoutMs) || 0),
          effectPollMs,
          successStabilityMs,
          signal
        );
      }
      return waitForCondition(() => isSuccess(source), Math.max(0, Number(timeoutMs) || 0), effectPollMs, signal);
    };
    const inspect = async (context) => {
      if (!inspectRetryState) return { state: 'ambiguous', reason: 'no-inspector' };
      try {
        const report = await Promise.resolve(inspectRetryState(source, context || {}));
        const normalized = (report && typeof report === 'object') ? Object.assign({}, report) : { state: report };
        normalized.state = normalizeVerifiedActionState(normalized);
        return normalized;
      } catch (error) {
        return { state: 'failed', reason: 'inspection-error', message: String(error && error.message || error) };
      }
    };

    throwIfAborted(signal);
    if (await successNow()) {
      emitDiagnostic(onLog, 'VERIFIED_ACTION_SUCCESS', label + ': efeito já estava confirmado antes da ação.', { label, retryPolicy, phase: 'preexisting' });
      return true;
    }

    emitDiagnostic(onLog, 'VERIFIED_ACTION_START', label + ': iniciando ação verificada.', { label, retryPolicy, maxAttempts, effectTimeoutMs });

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const attemptStartedAt=Date.now();
      // A espera pelo efeito já conta no intervalo: nunca somar 2 s a uma
      // observação de 2 s nem acelerar para 250 ms após recusa imediata.
      const waitBeforeRetry=async()=>{
        const remaining=Math.max(0,retryDelayMs-(Date.now()-attemptStartedAt));
        if(remaining>0)await abortableSleep(remaining,signal);
      };
      throwIfAborted(signal);
      if (await successNow()) {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_SUCCESS', label + ': efeito confirmado antes da tentativa.', { label, retryPolicy, attempt, phase: 'before-attempt' });
        return true;
      }

      let target = null;
      // Até três leituras do alvo; nunca confundir uma releitura com novo clique.
      for(let readAttempt=1;readAttempt<=3;readAttempt++){
        throwIfAborted(signal);
        if(readAttempt>1&&await successNow())return true;
        target=findTarget(source);
        emitDiagnostic(onLog,'VERIFIED_ACTION_LOOKUP',label+': leitura do alvo.',{attempt,readAttempt,found:!!target});
        if(target)break;
        if(readAttempt<3)await abortableSleep(350,signal);
      }
      if (!target) {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_BLOCKED', label + ': alvo semântico não está disponível.', { label, retryPolicy, attempt, reason: 'target-missing' });
        if (attempt < maxAttempts) {
          await waitBeforeRetry();
          continue;
        }
        emitDiagnostic(onLog, 'VERIFIED_ACTION_FAIL', label + ': alvo não pôde ser adquirido.', { label, retryPolicy, maxAttempts });
        return false;
      }

      emitDiagnostic(onLog, 'VERIFIED_ACTION_TARGET', label + ': alvo semântico adquirido.', {
        label, retryPolicy, attempt, target: describeActionTarget(target)
      });
      onStatus(label + ': executando (tentativa ' + attempt + '/' + maxAttempts + ')...');
      if (stepDelayMs > 0) await abortableSleep(stepDelayMs, signal);

      throwIfAborted(signal);
      const executed = !!(await Promise.resolve(execute(target, { attempt, label, retryPolicy, source })));
      throwIfAborted(signal);
      emitDiagnostic(onLog, 'VERIFIED_ACTION_EXECUTE', label + ': acionador executado.', { label, retryPolicy, attempt, executed });
      if (!executed) {
        if (attempt < maxAttempts) {
          emitDiagnostic(onLog, 'VERIFIED_ACTION_RETRY', label + ': execução não foi disparada; readquirindo o alvo.', {
            label, retryPolicy, attempt, reason: 'execute-returned-false'
          });
          await waitBeforeRetry();
          continue;
        }
        emitDiagnostic(onLog, 'VERIFIED_ACTION_FAIL', label + ': o acionador falhou em todas as tentativas.', { label, retryPolicy, maxAttempts });
        return false;
      }

      onStatus(label + ': ação enviada. Aguardando confirmação do Protheus...');
      emitDiagnostic(onLog, 'VERIFIED_ACTION_WAIT', label + ': aguardando efeito esperado.', { label, retryPolicy, attempt, timeoutMs: effectTimeoutMs });
      if (await waitSuccess(effectTimeoutMs)) {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_SUCCESS', label + ': efeito confirmado pelo Protheus.', { label, retryPolicy, attempt, phase: 'effect' });
        return true;
      }

      let report = await inspect({ attempt, target, phase: 'effect-timeout' });
      emitDiagnostic(onLog, 'VERIFIED_ACTION_STATE', label + ': estado reconciliado após demora.', {
        label, retryPolicy, attempt, state: report.state, reason: String(report.reason || '')
      });

      if (report.state === 'success' || await successNow()) {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_SUCCESS', label + ': efeito confirmado durante a reconciliação.', { label, retryPolicy, attempt, phase: 'inspection' });
        return true;
      }
      if (report.state === 'failed') {
        const message = report.message ? String(report.message) : (label + ': inspeção detectou estado inconsistente.');
        emitDiagnostic(onLog, 'VERIFIED_ACTION_FAIL', message, { label, retryPolicy, attempt, reason: String(report.reason || '') });
        throw new Error(message);
      }

      if (report.state === 'processing') {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_WAIT', label + ': transição em andamento; nenhuma repetição será enviada.', {
          label, retryPolicy, attempt, timeoutMs: processingTimeoutMs, phase: 'processing'
        });
        if (processingTimeoutMs > 0 && await waitSuccess(processingTimeoutMs)) {
          emitDiagnostic(onLog, 'VERIFIED_ACTION_SUCCESS', label + ': efeito confirmado durante processamento.', { label, retryPolicy, attempt, phase: 'processing' });
          return true;
        }
        report = await inspect({ attempt, target, phase: 'processing-timeout' });
        emitDiagnostic(onLog, 'VERIFIED_ACTION_STATE', label + ': estado reconciliado após processamento prolongado.', {
          label, retryPolicy, attempt, state: report.state, reason: String(report.reason || '')
        });
        if (report.state === 'success' || await successNow()) {
          emitDiagnostic(onLog, 'VERIFIED_ACTION_SUCCESS', label + ': efeito confirmado após processamento prolongado.', { label, retryPolicy, attempt, phase: 'processing-inspection' });
          return true;
        }
        if (report.state === 'failed') {
          const message = report.message ? String(report.message) : (label + ': inspeção detectou falha após processamento.');
          emitDiagnostic(onLog, 'VERIFIED_ACTION_FAIL', message, { label, retryPolicy, attempt, reason: String(report.reason || '') });
          throw new Error(message);
        }
      }

      if (retryPolicy === VERIFIED_ACTION_RETRY_POLICIES.NEVER_BLIND_RETRY) {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_BLOCKED', label + ': retry bloqueado pela política never-blind-retry.', {
          label, retryPolicy, attempt, state: report.state, reason: String(report.reason || '')
        });
        return false;
      }

      let mayRetry = false;
      if (retryPolicy === VERIFIED_ACTION_RETRY_POLICIES.SAFE) {
        mayRetry = report.state !== 'failed';
      } else if (retryPolicy === VERIFIED_ACTION_RETRY_POLICIES.VERIFY_BEFORE_RETRY) {
        mayRetry = report.state === 'previous';
      }

      if (!mayRetry) {
        emitDiagnostic(onLog, 'VERIFIED_ACTION_BLOCKED', label + ': estado não autoriza uma nova tentativa.', {
          label, retryPolicy, attempt, state: report.state, reason: String(report.reason || '')
        });
        return false;
      }

      if (attempt >= maxAttempts) break;
      emitDiagnostic(onLog, 'VERIFIED_ACTION_RETRY', label + ': estado anterior confirmado; readquirindo alvo para retry seguro.', {
        label, retryPolicy, attempt, state: report.state, reason: String(report.reason || '')
      });
      await waitBeforeRetry();
    }

    emitDiagnostic(onLog, 'VERIFIED_ACTION_FAIL', label + ': tentativas esgotadas sem confirmação do efeito.', { label, retryPolicy, maxAttempts });
    return false;
  }

  async function performConfirmedClick(doc, options) {
    const source = doc || document;
    const opts = options || {};
    const label = String(opts.label || 'Ação');
    const findTarget = typeof opts.findTarget === 'function' ? opts.findTarget : function () { return null; };
    const isSuccess = typeof opts.isSuccess === 'function' ? opts.isSuccess : function () { return false; };
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const signal = opts.signal;
    const maxAttempts = Math.max(1, Number(opts.maxAttempts) || ACTION_MAX_ATTEMPTS);
    const effectTimeoutMs = Math.max(100, Number(opts.effectTimeoutMs) || ACTION_EFFECT_TIMEOUT_MS);
    const effectPollMs = Math.max(25, Number(opts.effectPollMs) || ACTION_EFFECT_POLL_MS);
    const retryDelayMs = Math.max(0, Number(opts.retryDelayMs) || ACTION_RETRY_DELAY_MS);
    const stepDelayMs = Number.isFinite(Number(opts.stepDelayMs)) ? normalizeSoomarStepDelayMs(opts.stepDelayMs) : 0;
    const successStabilityMs = Math.max(0, Number.isFinite(Number(opts.successStabilityMs)) ? Number(opts.successStabilityMs) : ACTION_SUCCESS_STABILITY_MS);
    const triggerTarget = typeof opts.triggerTarget === 'function' ? opts.triggerTarget : clickElement;
    const unstableReporter = (data) => emitDiagnostic(onLog, 'STATE_TRANSITION_UNSTABLE', label + ': o estado de sucesso apareceu apenas de forma transitória; confirmação ignorada.', data);
    const successIsStableNow = async () => {
      let current = false;
      try { current = !!isSuccess(source); } catch (_) {}
      if (!current) return false;
      return waitForStableCondition(
        () => isSuccess(source),
        Math.max(successStabilityMs + 100, 100),
        Math.min(effectPollMs, 75),
        successStabilityMs,
        signal,
        unstableReporter
      );
    };
    const waitForSuccess = async (timeoutForSuccess) => waitForStableCondition(
      () => isSuccess(source),
      Math.max(successStabilityMs, Number(timeoutForSuccess) || 0),
      Math.min(effectPollMs, 75),
      successStabilityMs,
      signal,
      unstableReporter
    );

    throwIfAborted(signal);
    try {
      if (await successIsStableNow()) {
        emitDiagnostic(onLog, 'CONFIRM', label + ': efeito já estava confirmado antes do clique.');
        return true;
      }
    } catch (_) {}

    emitDiagnostic(onLog, 'ACTION', label + ': iniciando ação confirmada.', { maxAttempts, effectTimeoutMs, effectPollMs });

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      throwIfAborted(signal);
      try {
        if (await successIsStableNow()) {
          emitDiagnostic(onLog, 'CONFIRM', label + ': efeito confirmado antes da tentativa.', { attempt });
          return true;
        }
      } catch (_) {}

      let target = null;
      try { target = findTarget(source); } catch (error) { throw error; }
      if (!target) {
        onStatus(label + ': controle anterior indisponível. Verificando se o efeito já aconteceu...');
        emitDiagnostic(onLog, 'REACQUIRE_WAIT', label + ': alvo indisponível; observando efeito esperado e possível retorno do controle.', {
          attempt,
          timeoutMs: effectTimeoutMs
        });

        const reacquireStartedAt = Date.now();
        let nextTargetCheckAt = 0;
        for (;;) {
          throwIfAborted(signal);

          try {
            if (await successIsStableNow()) {
              const elapsedMs = Date.now() - reacquireStartedAt;
              onStatus(label + ': ação confirmada pelo Protheus.');
              emitDiagnostic(onLog, 'CONFIRM', label + ': efeito confirmado enquanto o controle anterior estava indisponível.', { attempt, elapsedMs });
              return true;
            }
          } catch (_) {}

          const now = Date.now();
          if (now >= nextTargetCheckAt) {
            try { target = findTarget(source); } catch (error) { throw error; }
            if (target) {
              emitDiagnostic(onLog, 'REACQUIRE', label + ': controle voltou a ficar disponível.', { attempt, target: describeActionTarget(target) });
              break;
            }
            nextTargetCheckAt = now + POLL_INTERVAL_MS;
          }

          if (now - reacquireStartedAt >= effectTimeoutMs) {
            emitDiagnostic(onLog, 'REACQUIRE_TIMEOUT', label + ': nem o efeito nem o controle foram encontrados no período de recuperação.', { attempt, timeoutMs: effectTimeoutMs });
            break;
          }

          await abortableSleep(Math.max(25, Math.min(effectPollMs, 250)), signal);
        }
      }

      if (!target) {
        if (attempt < maxAttempts && retryDelayMs > 0) {
          emitDiagnostic(onLog, 'RETRY', label + ': aguardando antes de nova tentativa sem alvo.', { attempt, delayMs: retryDelayMs });
          await abortableSleep(retryDelayMs, signal);
        }
        continue;
      }

      emitDiagnostic(onLog, 'FIND', label + ': controle encontrado.', { attempt, target: describeActionTarget(target) });
      onStatus(label + ': acionando (tentativa ' + attempt + '/' + maxAttempts + ')...');
      if (stepDelayMs > 0) await abortableSleep(stepDelayMs, signal);
      emitDiagnostic(onLog, 'CLICK', label + ': enviando clique.', { attempt, target: describeActionTarget(target), stepDelayMs });
      const triggerSucceeded = await Promise.resolve(triggerTarget(target));
      if (!triggerSucceeded) {
        onStatus(label + ': não foi possível acionar o controle. Nova tentativa...');
        emitDiagnostic(onLog, 'CLICK_FAIL', label + ': o acionador configurado retornou false.', { attempt, target: describeActionTarget(target) });
      } else {
        const confirmationStartedAt = Date.now();
        onStatus(label + ': clique enviado. Aguardando confirmação do Protheus...');
        emitDiagnostic(onLog, 'CONFIRM_WAIT', label + ': aguardando efeito do clique.', { attempt, timeoutMs: effectTimeoutMs, stepDelayMs });
        if (stepDelayMs > 0) await abortableSleep(stepDelayMs, signal);
        if (await waitForSuccess(effectTimeoutMs)) {
          const elapsedMs = Date.now() - confirmationStartedAt;
          onStatus(label + ': ação confirmada pelo Protheus.');
          emitDiagnostic(onLog, 'CONFIRM', label + ': ação confirmada pelo Protheus.', { attempt, elapsedMs });
          return true;
        }
        const elapsedMs = Date.now() - confirmationStartedAt;
        onStatus(label + ': o Protheus não confirmou o efeito. Preparando nova tentativa...');
        emitDiagnostic(onLog, 'CONFIRM_TIMEOUT', label + ': efeito não confirmado dentro do prazo.', { attempt, elapsedMs, timeoutMs: effectTimeoutMs });
      }

      if (attempt < maxAttempts && retryDelayMs > 0) {
        emitDiagnostic(onLog, 'RETRY', label + ': aguardando antes de nova tentativa.', { attempt, delayMs: retryDelayMs });
        await abortableSleep(retryDelayMs, signal);
      }
    }

    emitDiagnostic(onLog, 'ACTION_FAIL', label + ': tentativas esgotadas.', { maxAttempts });
    return false;
  }

  function waitForElement(doc, finder, intervalMs, signal) {
    const every = intervalMs || POLL_INTERVAL_MS;
    return new Promise((resolve, reject) => {
      let timer = null;
      let settled = false;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (signal && typeof signal.removeEventListener === 'function') {
          try { signal.removeEventListener('abort', onAbort); } catch (_) {}
        }
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(makeAbortError());
      };
      const attempt = () => {
        if (settled) return;
        try { throwIfAborted(signal); } catch (error) {
          settled = true;
          cleanup();
          reject(error);
          return;
        }

        let found = null;
        try {
          found = finder(doc || document);
        } catch (error) {
          settled = true;
          cleanup();
          reject(error);
          return;
        }
        if (found) {
          settled = true;
          cleanup();
          resolve(found);
          return;
        }
        timer = setTimeout(attempt, every);
      };

      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      attempt();
    });
  }

  function isControlLocked(control) {
    if (!control) return true;

    try {
      if (control.disabled === true || control.readOnly === true) return true;
    } catch (_) {}

    try {
      if (control.hasAttribute && (control.hasAttribute('disabled') || control.hasAttribute('readonly'))) return true;
    } catch (_) {}

    return false;
  }

  function isExactGrpComissaoControl(control) {
    if (!control) return false;

    let tag = '';
    let name = '';
    let title = '';
    let maxlength = '';

    try { tag = String(control.tagName || '').toUpperCase(); } catch (_) {}
    try { name = control.getAttribute('name') || ''; } catch (_) {}
    try { title = control.getAttribute('title') || ''; } catch (_) {}
    try { maxlength = control.getAttribute('maxlength') || ''; } catch (_) {}

    return tag === 'WA-TEXT-INPUT' &&
      name === GRP_COMISSAO_NAME &&
      normalizeText(title) === normalizeText(GRP_COMISSAO_TITLE) &&
      String(maxlength) === GRP_COMISSAO_MAXLENGTH &&
      !isControlLocked(control);
  }

  function findGrpComissaoControl(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const unique = new Set();
    const matches = [];
    const selector = 'wa-text-input[name="M->PKA_GRPCMS"]';

    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(selector)); } catch (_) {}

      for (const control of nodes) {
        if (unique.has(control)) continue;
        unique.add(control);
        if (!isVisible(control)) continue;
        if (!isExactGrpComissaoControl(control)) continue;
        matches.push(control);
      }
    }

    if (matches.length > 1) {
      throw new Error('Seguranca: encontrei mais de um campo M->PKA_GRPCMS. Nenhum campo foi alterado.');
    }

    return matches[0] || null;
  }

  function getInnerEditable(control) {
    if (!control) return null;
    try {
      if (control.shadowRoot) {
        return control.shadowRoot.querySelector('input:not([disabled]):not([readonly]),textarea:not([disabled]):not([readonly]),[contenteditable="true"]');
      }
    } catch (_) {}
    return null;
  }

  function isAllowedCommissionDateName(name) {
    return Object.values(COMMISSION_DATE_FIELDS).includes(String(name || ''));
  }

  function isExactCommissionDateControl(control, expectedName) {
    if (!control || !isAllowedCommissionDateName(expectedName)) return false;

    let tag = '';
    let name = '';
    let type = '';
    let picture = '';
    let maxlength = '';

    try { tag = String(control.tagName || '').toUpperCase(); } catch (_) {}
    try { name = control.getAttribute('name') || ''; } catch (_) {}
    try { type = control.getAttribute('type') || ''; } catch (_) {}
    try { picture = control.getAttribute('picture') || ''; } catch (_) {}
    try { maxlength = control.getAttribute('maxlength') || ''; } catch (_) {}

    return tag === 'WA-TEXT-INPUT' &&
      name === expectedName &&
      String(type).toLowerCase() === 'date' &&
      String(maxlength) === '10' &&
      String(picture).includes('99/99/9999') &&
      !FORBIDDEN_DATE_FIELDS.includes(name) &&
      !isControlLocked(control);
  }

  function findCommissionDateControl(doc, expectedName) {
    if (!isAllowedCommissionDateName(expectedName)) {
      throw new Error('Seguranca: campo de data nao autorizado para esta rotina: ' + String(expectedName || ''));
    }

    const source = doc || document;
    const roots = collectRoots(source);
    const unique = new Set();
    const matches = [];
    const selector = 'wa-text-input[name="' + expectedName + '"]';

    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(selector)); } catch (_) {}

      for (const control of nodes) {
        if (unique.has(control)) continue;
        unique.add(control);
        if (!isVisible(control)) continue;
        if (!isExactCommissionDateControl(control, expectedName)) continue;
        matches.push(control);
      }
    }

    if (matches.length > 1) {
      throw new Error('Seguranca: encontrei mais de um campo ' + expectedName + '. Nenhum campo foi alterado.');
    }

    return matches[0] || null;
  }

  function dateParts(date) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate()
    };
  }

  function calculateCommissionDates(referenceDate) {
    const reference = referenceDate instanceof Date ? referenceDate : new Date();
    if (Number.isNaN(reference.getTime())) throw new Error('Data de referencia invalida.');

    const year = reference.getFullYear();
    const monthIndex = reference.getMonth();

    return {
      baixaDe: dateParts(new Date(year, monthIndex - 1, 1, 12, 0, 0)),
      baixaAte: dateParts(new Date(year, monthIndex, 0, 12, 0, 0)),
      dataPagto: dateParts(new Date(year, monthIndex, 10, 12, 0, 0))
    };
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function formatDateBR(parts) {
    return pad2(parts.day) + '/' + pad2(parts.month) + '/' + String(parts.year);
  }

  function formatDateISO(parts) {
    return String(parts.year) + '-' + pad2(parts.month) + '-' + pad2(parts.day);
  }

  function makeAbortError(message) {
    const error = new Error(message || 'Rotina cancelada pelo usuário.');
    error.name = 'AbortError';
    return error;
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) throw makeAbortError();
  }

  function abortableSleep(ms, signal) {
    throwIfAborted(signal);
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      }, ms);

      const onAbort = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        reject(makeAbortError());
      };
      const cleanup = () => {
        if (signal && typeof signal.removeEventListener === 'function') {
          try { signal.removeEventListener('abort', onAbort); } catch (_) {}
        }
      };

      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  function sleep(ms) {
    return abortableSleep(ms, null);
  }

  function dispatchSyntheticEvent(target, type, options) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    const opts = Object.assign({ bubbles: true, composed: true, cancelable: true }, options || {});

    try {
      if ((type === 'beforeinput' || type === 'input') && typeof InputEvent !== 'undefined') {
        target.dispatchEvent(new InputEvent(type, opts));
        return;
      }
      if ((type === 'keydown' || type === 'keyup') && typeof KeyboardEvent !== 'undefined') {
        target.dispatchEvent(new KeyboardEvent(type, opts));
        return;
      }
      if (typeof Event !== 'undefined') {
        target.dispatchEvent(new Event(type, opts));
        return;
      }
    } catch (_) {}

    try { target.dispatchEvent({ type }); } catch (_) {}
  }

  function setNativeEditableValue(input, value) {
    if (!input) return false;
    const text = String(value);

    // Usa o setter nativo do input quando existe. Isso evita setters/proxies
    // do web component alterarem ou descartarem o valor.
    try {
      let proto = input;
      while (proto) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (descriptor && typeof descriptor.set === 'function') {
          descriptor.set.call(input, text);
          return String(input.value) === text;
        }
        proto = Object.getPrototypeOf(proto);
      }
    } catch (_) {}

    try {
      input.value = text;
      return String(input.value) === text;
    } catch (_) {
      return false;
    }
  }

  function readControlValue(control) {
    const inner = getInnerEditable(control);
    if (!inner) return '';
    try { return String(inner.value == null ? '' : inner.value); } catch (_) { return ''; }
  }

  function setControlValue(control, value) {
    // Trava critica: esta funcao NUNCA escreve em outro campo.
    if (!isExactGrpComissaoControl(control)) return false;

    const inner = getInnerEditable(control);
    if (!inner || isControlLocked(inner)) return false;

    const text = String(value);

    try { if (typeof inner.focus === 'function') inner.focus(); } catch (_) {}
    try { if (typeof inner.select === 'function') inner.select(); } catch (_) {}

    // Limpa apenas o INPUT interno e simula digitacao caractere a caractere.
    if (!setNativeEditableValue(inner, '')) return false;

    let current = '';
    for (const char of text) {
      dispatchSyntheticEvent(inner, 'keydown', { key: char, code: 'Digit' + char, data: char });
      dispatchSyntheticEvent(inner, 'beforeinput', { data: char, inputType: 'insertText' });

      current += char;
      if (!setNativeEditableValue(inner, current)) return false;

      dispatchSyntheticEvent(inner, 'input', { data: char, inputType: 'insertText' });
      dispatchSyntheticEvent(inner, 'keyup', { key: char, code: 'Digit' + char, data: char });
    }

    dispatchSyntheticEvent(inner, 'change');
    try { if (typeof inner.blur === 'function') inner.blur(); } catch (_) {}

    return readControlValue(control) === text;
  }

  async function fillGrpComissaoReliably(doc, value, signal) {
    const source = doc || document;
    const text = String(value);

    // A tela pode exibir o host antes de o INPUT interno estar totalmente pronto.
    await abortableSleep(700, signal);

    for (let attempt = 1; attempt <= 6; attempt++) {
      throwIfAborted(signal);
      const control = findGrpComissaoControl(source);
      if (control && setControlValue(control, text)) {
        await abortableSleep(250, signal);
        const verifiedControl = findGrpComissaoControl(source);
        if (verifiedControl && readControlValue(verifiedControl) === text) {
          return true;
        }
      }

      await abortableSleep(500, signal);
    }

    return false;
  }

  function expectedDateInputValue(inner, parts) {
    let inputType = '';
    try { inputType = String(inner.type || inner.getAttribute?.('type') || '').toLowerCase(); } catch (_) {}
    return inputType === 'date' ? formatDateISO(parts) : formatDateBR(parts);
  }

  function readCommissionDateControlValue(control, parts) {
    const inner = getInnerEditable(control);
    if (!inner) return '';
    try { return String(inner.value == null ? '' : inner.value); } catch (_) { return ''; }
  }

  function setCommissionDateControlValue(control, expectedName, parts) {
    // Trava critica: somente os tres names explicitamente autorizados podem receber datas.
    if (!isExactCommissionDateControl(control, expectedName)) return false;

    const inner = getInnerEditable(control);
    if (!inner || isControlLocked(inner)) return false;

    const text = expectedDateInputValue(inner, parts);
    let inputType = '';
    try { inputType = String(inner.type || inner.getAttribute?.('type') || '').toLowerCase(); } catch (_) {}

    try { if (typeof inner.focus === 'function') inner.focus(); } catch (_) {}
    try { if (typeof inner.select === 'function') inner.select(); } catch (_) {}

    if (inputType === 'date') {
      if (!setNativeEditableValue(inner, text)) return false;
      dispatchSyntheticEvent(inner, 'input', { data: text, inputType: 'insertText' });
    } else {
      // Os WA-TEXT-INPUT do Protheus costumam persistir melhor quando recebem
      // a mesma sequencia de eventos de uma digitacao humana.
      if (!setNativeEditableValue(inner, '')) return false;
      let current = '';
      for (const char of text) {
        dispatchSyntheticEvent(inner, 'keydown', { key: char, data: char });
        dispatchSyntheticEvent(inner, 'beforeinput', { data: char, inputType: 'insertText' });
        current += char;
        if (!setNativeEditableValue(inner, current)) return false;
        dispatchSyntheticEvent(inner, 'input', { data: char, inputType: 'insertText' });
        dispatchSyntheticEvent(inner, 'keyup', { key: char, data: char });
      }
    }

    // Mantem o campo focado aqui. O Protheus consolida alguns campos de data
    // apenas quando recebe Enter; o blur acontece somente depois desse commit.
    dispatchSyntheticEvent(inner, 'change');
    return readCommissionDateControlValue(control, parts) === text;
  }

  async function fillCommissionDateReliably(doc, expectedName, parts, signal, onTrustedKey, onLog) {
    const source = doc || document;
    await abortableSleep(350, signal);

    for (let attempt = 1; attempt <= 6; attempt++) {
      throwIfAborted(signal);
      const control = findCommissionDateControl(source, expectedName);
      if (control && setCommissionDateControlValue(control, expectedName, parts)) {
        await abortableSleep(180, signal);
        let verifiedControl = findCommissionDateControl(source, expectedName);
        let inner = getInnerEditable(verifiedControl);
        const expected = inner ? expectedDateInputValue(inner, parts) : '';
        if (verifiedControl && inner && readCommissionDateControlValue(verifiedControl, parts) === expected) {
          // O valor visivel sozinho nao garante que o AdvPL registrou a data.
          // Confirma com Enter real quando disponivel, igual ao fluxo manual.
          try { if (typeof inner.focus === 'function') inner.focus(); } catch (_) {}
          await abortableSleep(80, signal);

          let enterCommitted = false;
          if (typeof onTrustedKey === 'function') {
            try { enterCommitted = !!(await Promise.resolve(onTrustedKey('Enter', verifiedControl))); } catch (_) {}
          }
          if (!enterCommitted) {
            dispatchSyntheticEvent(inner, 'keydown', { key: 'Enter', code: 'Enter' });
            dispatchSyntheticEvent(inner, 'keyup', { key: 'Enter', code: 'Enter' });
          }
          dispatchSyntheticEvent(inner, 'change');
          try { if (typeof inner.blur === 'function') inner.blur(); } catch (_) {}

          await abortableSleep(220, signal);
          verifiedControl = findCommissionDateControl(source, expectedName);
          inner = getInnerEditable(verifiedControl);
          if (verifiedControl && inner && readCommissionDateControlValue(verifiedControl, parts) === expectedDateInputValue(inner, parts)) {
            emitDiagnostic(onLog, 'DATE_FIELD_COMMIT', 'Data confirmada no Protheus com Enter antes de continuar.', {
              name: expectedName,
              value: formatDateBR(parts),
              attempt,
              trustedEnter: enterCommitted
            });
            return true;
          }
        }
      }

      await abortableSleep(500, signal);
    }

    return false;
  }

  function runFirstStep(doc) {
    const el = findPainelComissoesPagar(doc || document);
    if (!el) return { ok: false, detail: 'Painel Comissões a Pagar não encontrado nesta tela.' };
    const ok = clickElement(el);
    return {
      ok,
      detail: ok ? 'Rotina iniciada.' : 'O elemento foi encontrado, mas o clique falhou.'
    };
  }

  async function generateCommissionGroup(source, groupValue, dates, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    const onTrustedKey = context.onTrustedKey;

    onStatus('Grupo ' + groupValue + ': abrindo Lote Manual...');
    if (!await performConfirmedClick(source, {
      label: 'Lote Manual — grupo ' + groupValue,
      findTarget: findLoteManualButton,
      isSuccess: (currentDoc) => !!findAvancarButton(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Grupo ' + groupValue + ': Lote Manual foi acionado, mas o assistente não abriu após as tentativas de segurança.');

    onStatus('Grupo ' + groupValue + ': avançando para os parâmetros do lote...');
    if (!await performConfirmedClick(source, {
      label: 'Avançar — abertura dos parâmetros — grupo ' + groupValue,
      findTarget: findAvancarButton,
      isSuccess: (currentDoc) => !!findGrpComissaoControl(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Grupo ' + groupValue + ': Avançar foi acionado, mas os parâmetros do lote não apareceram.');

    onStatus('Grupo ' + groupValue + ': procurando Grp Comissao...');
    await waitForElement(source, findGrpComissaoControl, POLL_INTERVAL_MS, signal);
    onStatus('Grupo ' + groupValue + ': preenchendo Grp Comissao com ' + groupValue + '...');
    emitDiagnostic(onLog, 'FIELD', 'Preenchendo Grp Comissao.', { group: groupValue, name: GRP_COMISSAO_NAME, value: groupValue });
    if (!await fillGrpComissaoReliably(source, groupValue, signal)) throw new Error('Grupo ' + groupValue + ': o valor não permaneceu no campo Grp Comissao.');
    emitDiagnostic(onLog, 'FIELD_CONFIRM', 'Grp Comissao confirmado.', { group: groupValue, name: GRP_COMISSAO_NAME, value: groupValue });

    onStatus('Grupo ' + groupValue + ': preenchendo Dt Baixa De...');
    await waitForElement(source, (currentDoc) => findCommissionDateControl(currentDoc, COMMISSION_DATE_FIELDS.baixaDe), POLL_INTERVAL_MS, signal);
    if (!await fillCommissionDateReliably(source, COMMISSION_DATE_FIELDS.baixaDe, dates.baixaDe, signal, onTrustedKey, onLog)) {
      throw new Error('Grupo ' + groupValue + ': Dt Baixa De não manteve a data ' + formatDateBR(dates.baixaDe) + '.');
    }

    onStatus('Grupo ' + groupValue + ': preenchendo Dt Baixa Ate...');
    await waitForElement(source, (currentDoc) => findCommissionDateControl(currentDoc, COMMISSION_DATE_FIELDS.baixaAte), POLL_INTERVAL_MS, signal);
    if (!await fillCommissionDateReliably(source, COMMISSION_DATE_FIELDS.baixaAte, dates.baixaAte, signal, onTrustedKey, onLog)) {
      throw new Error('Grupo ' + groupValue + ': Dt Baixa Ate não manteve a data ' + formatDateBR(dates.baixaAte) + '.');
    }

    onStatus('Grupo ' + groupValue + ': preenchendo Data Pagto...');
    await waitForElement(source, (currentDoc) => findCommissionDateControl(currentDoc, COMMISSION_DATE_FIELDS.dataPagto), POLL_INTERVAL_MS, signal);
    if (!await fillCommissionDateReliably(source, COMMISSION_DATE_FIELDS.dataPagto, dates.dataPagto, signal, onTrustedKey, onLog)) {
      throw new Error('Grupo ' + groupValue + ': Data Pagto não manteve a data ' + formatDateBR(dates.dataPagto) + '.');
    }

    onStatus('Grupo ' + groupValue + ': aguardando 1 segundo antes de Avançar...');
    await abortableSleep(POLL_INTERVAL_MS, signal);
    if (!await performConfirmedClick(source, {
      label: 'Avançar — finalização — grupo ' + groupValue,
      findTarget: findAvancarButton,
      isSuccess: (currentDoc) => !!findCalculateNowMarker(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Grupo ' + groupValue + ': a tela Final da Inclusão não apareceu.');

    onStatus('Grupo ' + groupValue + ': Final da Inclusão confirmada. Finalizando...');
    if (!await performConfirmedClick(source, {
      label: 'Finalizar — grupo ' + groupValue,
      findTarget: findFinalizarButton,
      isSuccess: (currentDoc) => !findCalculateNowMarker(currentDoc) || !!findProcessingWindowMarker(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Grupo ' + groupValue + ': o Protheus não confirmou o início do processamento.');

    emitDiagnostic(onLog, 'PROCESS', 'Monitoramento do processamento iniciado.', { group: groupValue });
    await monitorCommissionProcessing(source, { onStatus, onLog, signal });
    emitDiagnostic(onLog, 'PROCESS', 'Monitoramento do processamento concluído.', { group: groupValue });

    onStatus('Grupo ' + groupValue + ': aguardando retorno à lista de comissões...');
    await waitForElement(
      source,
      (currentDoc) => isCommissionPanelReady(currentDoc) ? true : null,
      POLL_INTERVAL_MS,
      signal
    );

    return { ok: true, generated: true };
  }

  function formatCentsBR(cents) {
    const value = Number(cents) || 0;
    const negative = value < 0;
    const absolute = Math.abs(Math.trunc(value));
    const integer = String(Math.floor(absolute / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const decimal = String(absolute % 100).padStart(2, '0');
    return (negative ? '-' : '') + integer + ',' + decimal;
  }

  async function waitForGeneratedCommissionLot(source, groupValue, context) {
    const onStatus = context && typeof context.onStatus === 'function' ? context.onStatus : function () {};
    const onLog = context && typeof context.onLog === 'function' ? context.onLog : function () {};
    const signal = context && context.signal;
    const timeoutMs = context && Number.isFinite(Number(context.timeoutMs)) ? Math.max(0, Number(context.timeoutMs)) : POST_GENERATION_VERIFY_TIMEOUT_MS;
    const pollMs = context && Number.isFinite(Number(context.pollMs)) ? Math.max(1, Number(context.pollMs)) : 500;
    onStatus('Grupo ' + groupValue + ': validando o lote na tabela antes de continuar...');

    let finalInfo = null;
    const confirmed = await waitForCondition(() => {
      finalInfo = getExistingCommissionLotInfo(source, groupValue);
      return !!(finalInfo && finalInfo.alreadyGenerated && finalInfo.quantity > 0);
    }, timeoutMs, pollMs, signal);

    if (!confirmed) {
      emitDiagnostic(onLog, 'GROUP_VERIFY_MISS', 'Nenhum lote apareceu para o grupo após o processamento; seguindo sem bloquear a rotina.', { group: groupValue, timeoutMs });
      onStatus('Grupo ' + groupValue + ': nenhum lote apareceu após o processamento. Seguindo...');
      return null;
    }

    emitDiagnostic(onLog, 'GROUP_VERIFY', 'Lote confirmado na tabela após a geração.', {
      group: groupValue,
      quantity: finalInfo.quantity
    });
    return finalInfo;
  }

  function shouldSkipLotGeneration(options) {
    return !!(options && options.skipLotGeneration === true);
  }

  function shouldSkipLotApproval(options) {
    return !!(options && options.skipLotApproval === true);
  }

  function shouldSkipPayments(options) {
    return !!(options && options.skipPayments === true);
  }

  function requiresCommissionPanel(options) {
    return !shouldSkipLotGeneration(options) || !shouldSkipLotApproval(options);
  }

  function findActiveElementByExactId(doc, id, expectedTag, predicate) {
    const source = doc || document;
    const wantedId = String(id || '');
    const wantedTag = String(expectedTag || '').toUpperCase();
    if (!wantedId) return null;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    for (const root of roots) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll('*')); } catch (_) {}
      for (const node of nodes) {
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (String(node.id || '') !== wantedId) continue;
        if (wantedTag && String(node.tagName || '').toUpperCase() !== wantedTag) continue;
        if (!isElementStateActive(node) || isControlLocked(node)) continue;
        if (typeof predicate === 'function') {
          let ok = false;
          try { ok = !!predicate(node); } catch (_) {}
          if (!ok) continue;
        }
        matches.push(node);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findCommissionCalculationTab(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const matches = [];
    const seen = new Set();
    const wanted = normalizeText('Calendário/Cálculo de Comissão');

    for (const root of roots) {
      let tabs = [];
      try { tabs = Array.from(root.querySelectorAll('wa-tab-button')); } catch (_) {}
      for (const tab of tabs) {
        if (!tab || seen.has(tab)) continue;
        seen.add(tab);
        if (!isElementStateActive(tab) || isControlLocked(tab)) continue;
        const data = getElementTextData(tab);
        const candidates = [data.text, data.caption, data.title, data.ariaLabel].map(normalizeText).filter(Boolean);
        if (candidates.some((value) => value === wanted)) matches.push(tab);
      }
    }

    return matches.length === 1 ? matches[0] : null;
  }

  function findResumoPorVendedorTab(doc) {
    return findActiveElementByExactId(doc || document, 'BUTTON-COMP6010', 'WA-TAB-BUTTON');
  }

  function findVendorSummaryTables(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const candidates = [];
    const seen = new Set();
    for (const root of roots) {
      let tables = [];
      try { tables = Array.from(root.querySelectorAll('table')); } catch (_) {}
      for (const table of tables) {
        if (!table || seen.has(table)) continue;
        seen.add(table);
        const map = getTableHeaderMap(table);
        if (!map) continue;
        const codeIndex = map.indexOf(['código', 'codigo']);
        const nameIndex = map.indexOf(['nome']);
        const groupIndex = map.indexOf(['grupo comissão', 'grupo comissao']);
        const commissionIndex = map.indexOf(['vl.comissão', 'vl.comissao']);
        const approvedIndex = map.indexOf(['vl.aprovado']);
        const sentPaymentIndex = map.indexOf(['vl.env.pagto']);
        const paidIndex = map.indexOf(['vl.pago']);
        const groupIdIndex = map.indexOf(['id grp comissão', 'id grp comissao']);
        if ([codeIndex, nameIndex, groupIndex, sentPaymentIndex, paidIndex].some((index) => index < 0)) continue;
        if (!isElementStateActive(table)) continue;
        candidates.push({ table, map, codeIndex, nameIndex, groupIndex, commissionIndex, approvedIndex, sentPaymentIndex, paidIndex, groupIdIndex });
      }
    }
    return candidates;
  }

  function findVendorSummaryTable(doc) {
    const tables = findVendorSummaryTables(doc || document);
    return tables.length ? tables[0] : null;
  }

  function makeVendorPaymentIdentity(info) {
    if (!info) return null;
    return {
      code: String(info.code || ''),
      name: String(info.name || ''),
      group: String(info.group || ''),
      groupId: String(info.groupId || '')
    };
  }

  function getVendorPaymentRows(doc) {
    const tables = findVendorSummaryTables(doc || document);
    const rowsOut = [];
    for (const tableInfo of tables) {
      let rows = [];
      try { rows = Array.from(tableInfo.table.querySelectorAll('tbody tr')); } catch (_) {}
      for (const row of rows) {
        let cells = [];
        try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
        const maxIndex = Math.max(tableInfo.codeIndex, tableInfo.nameIndex, tableInfo.groupIndex, tableInfo.sentPaymentIndex, tableInfo.paidIndex, Math.max(0, tableInfo.groupIdIndex), Math.max(0, tableInfo.commissionIndex), Math.max(0, tableInfo.approvedIndex));
        if (cells.length <= maxIndex) continue;
        const info = {
          found: true,
          code: String(getNodeText(cells[tableInfo.codeIndex]) || '').trim(),
          name: String(getNodeText(cells[tableInfo.nameIndex]) || '').trim(),
          group: String(getNodeText(cells[tableInfo.groupIndex]) || '').trim(),
          groupId: tableInfo.groupIdIndex >= 0 ? String(getNodeText(cells[tableInfo.groupIdIndex]) || '').trim() : '',
          commissionCents: tableInfo.commissionIndex >= 0 ? parseProtheusMoneyToCents(getNodeText(cells[tableInfo.commissionIndex])) : 0,
          approvedCents: tableInfo.approvedIndex >= 0 ? parseProtheusMoneyToCents(getNodeText(cells[tableInfo.approvedIndex])) : 0,
          sentPaymentCents: parseProtheusMoneyToCents(getNodeText(cells[tableInfo.sentPaymentIndex])),
          paidCents: parseProtheusMoneyToCents(getNodeText(cells[tableInfo.paidIndex])),
          selected: isTableRowSelected(row),
          row,
          selectCell: cells[tableInfo.groupIndex] || cells[tableInfo.sentPaymentIndex] || row
        };
        rowsOut.push(info);
      }
    }
    return rowsOut;
  }

  function isEligibleVendorPaymentGroup(groupName) {
    const normalized = normalizeText(groupName);
    return TARGET_VENDOR_PAYMENT_GROUPS.some((group) => normalizeText(group) === normalized);
  }

  function getPendingExternalCommissionPaymentRows(doc) {
    return getVendorPaymentRows(doc || document).filter((info) => isEligibleVendorPaymentGroup(info.group) && info.sentPaymentCents > 0);
  }

  function getVendorPaymentRowInfo(doc, identity) {
    if (!identity) return null;
    const code = normalizeText(identity.code);
    const name = normalizeText(identity.name);
    const group = normalizeText(identity.group);
    const groupId = normalizeText(identity.groupId);
    const rows = getVendorPaymentRows(doc || document);
    const match = rows.find((info) =>
      normalizeText(info.code) === code &&
      normalizeText(info.name) === name &&
      normalizeText(info.group) === group &&
      (!groupId || normalizeText(info.groupId) === groupId)
    );
    return match || { found: false, code: identity.code, name: identity.name, group: identity.group, groupId: identity.groupId };
  }

  function classifyInternalCommissionExportGroup(groupName) {
    const normalized = normalizeText(groupName);
    for (const column of ['primary', 'sdr', 'additional', 'additional2']) {
      const groups = INTERNAL_COMMISSION_EXPORT_GROUPS[column] || [];
      if (groups.some((group) => normalizeText(group) === normalized)) return column;
    }
    return null;
  }

  function applyInternalCommissionExcelReplications(rows) {
    const list = Array.isArray(rows) ? rows : [];
    for (const rule of INTERNAL_COMMISSION_EXCEL_REPLICATIONS) {
      const source = list.find((row) => normalizeText(row && row.name) === normalizeText(rule.sourceName));
      const target = list.find((row) => normalizeText(row && row.name) === normalizeText(rule.targetName));
      if (!source || !target) continue;
      const sourceValue = Number(source[rule.field] || 0);
      if (!Number.isFinite(sourceValue) || sourceValue === 0) continue;
      const targetValue = Number(target[rule.field] || 0);
      target[rule.field] = (Number.isFinite(targetValue) ? targetValue : 0) + sourceValue;
    }
    return list;
  }

  function getInternalCommissionExportData(doc, referenceDate) {
    const current = referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime()) ? referenceDate : new Date();
    const date15 = new Date(current.getFullYear(), current.getMonth(), 15);
    const sourceRows = getVendorPaymentRows(doc || document);
    const aggregated = new Map();

    for (const info of sourceRows) {
      const column = classifyInternalCommissionExportGroup(info.group);
      if (!column) continue;
      const name = String(info.name || '').trim();
      if (!name) continue;
      const cents = Number.isFinite(Number(info.approvedCents)) && Number(info.approvedCents) !== 0
        ? Number(info.approvedCents)
        : Number(info.sentPaymentCents || 0);
      if (!Number.isFinite(cents) || cents === 0) continue;

      const key = normalizeText(name);
      let entry = aggregated.get(key);
      if (!entry) {
        entry = {
          name,
          codes: [],
          primaryCents: 0,
          sdrCents: 0,
          additionalCents: 0,
          additional2Cents: 0,
          sourceGroups: []
        };
        aggregated.set(key, entry);
      }
      if (info.code && !entry.codes.includes(String(info.code))) entry.codes.push(String(info.code));
      if (info.group && !entry.sourceGroups.includes(String(info.group))) entry.sourceGroups.push(String(info.group));
      if (column === 'primary') entry.primaryCents += cents;
      else if (column === 'sdr') entry.sdrCents += cents;
      else if (column === 'additional') entry.additionalCents += cents;
      else if (column === 'additional2') entry.additional2Cents += cents;
    }

    const rows = Array.from(aggregated.values()).map((entry) => {
      const hasPrimary = entry.primaryCents !== 0;
      if (!hasPrimary && entry.sdrCents !== 0) {
        entry.primaryCents = entry.sdrCents;
      } else if (hasPrimary && entry.sdrCents !== 0) {
        entry.additionalCents += entry.sdrCents;
      }
      delete entry.sdrCents;
      return entry;
    }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    applyInternalCommissionExcelReplications(rows);
    return {
      date: formatDateBR({ day: 15, month: current.getMonth() + 1, year: current.getFullYear() }),
      rows,
      mapping: {
        primary: INTERNAL_COMMISSION_EXPORT_GROUPS.primary.concat(INTERNAL_COMMISSION_EXPORT_GROUPS.sdr),
        additional: INTERNAL_COMMISSION_EXPORT_GROUPS.sdr.concat(INTERNAL_COMMISSION_EXPORT_GROUPS.additional),
        additional2: INTERNAL_COMMISSION_EXPORT_GROUPS.additional2.slice()
      }
    };
  }

  async function runInternalCommissionExcelExport(source, options) {
    const onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    const onLog = options && typeof options.onLog === 'function' ? options.onLog : function () {};
    const signal = options && options.signal;
    const onExport = options && typeof options.onExport === 'function' ? options.onExport : null;
    throwIfAborted(signal);

    onStatus('EXCEL — abrindo Resumo por Vendedor...');
    if (!findVendorSummaryTable(source)) {
      const tab = findResumoPorVendedorTab(source);
      if (!tab) throw new Error('A aba Resumo por Vendedor não foi encontrada para gerar o Excel.');
      emitDiagnostic(onLog, 'EXCEL_TAB', 'Abrindo Resumo por Vendedor para extrair as comissões internas.', { target: describeActionTarget(tab) });
      if (!dispatchWaButtonGesture(tab)) throw new Error('Não foi possível abrir Resumo por Vendedor para gerar o Excel.');
    }

    const tableReady = await waitForCondition(() => !!findVendorSummaryTable(source), 15000, 250, signal);
    if (!tableReady) throw new Error('A tabela Resumo por Vendedor não ficou disponível para gerar o Excel.');

    const data = getInternalCommissionExportData(source, new Date());
    if (!data.rows.length) throw new Error('Nenhuma comissão interna elegível foi encontrada no Resumo por Vendedor.');
    emitDiagnostic(onLog, 'EXCEL_EXTRACT', 'Dados de comissões internas extraídos do Protheus.', {
      date: data.date,
      collaborators: data.rows.length,
      rows: data.rows.map((row) => ({ name: row.name, primaryCents: row.primaryCents, additionalCents: row.additionalCents, additional2Cents: row.additional2Cents }))
    });

    if (!onExport) return { ok: true, data };
    onStatus('EXCEL — atualizando arquivo de comissões internas...');
    const response = await onExport(data);
    throwIfAborted(signal); // não interrompe o Excel no meio de um Save; cancela assim que a operação nativa termina com segurança.
    if (!response || response.ok !== true) throw new Error((response && response.error) || 'O helper do Excel não confirmou a atualização.');
    emitDiagnostic(onLog, 'EXCEL_SYNC_COMPLETE', 'Excel de comissões internas atualizado.', response);
    return {
      ok: true,
      data,
      response,
      detail: 'Excel atualizado: ' + Number(response.updated || 0) + ' colaborador(es).'
    };
  }


  function findPaymentsTab(doc) {
    return findActiveElementByExactId(doc || document, 'BUTTON-COMP6011', 'WA-TAB-BUTTON');
  }

  function isPaymentExtractEmailEmpty(value) {
    const compact = String(value == null ? '' : value).replace(/\s+/g, '').trim();
    if (!compact) return true;
    return /^[\/_\.\-]*$/.test(compact);
  }

  function findPaymentEmailTables(doc) {
    const source = doc || document;
    const roots = collectRoots(source);
    const candidates = [];
    const seen = new Set();

    for (const root of roots) {
      let tables = [];
      try { tables = Array.from(root.querySelectorAll('table')); } catch (_) {}
      for (const table of tables) {
        if (!table || seen.has(table)) continue;
        seen.add(table);
        const map = getTableHeaderMap(table);
        if (!map) continue;
        const codeIndex = map.indexOf(['código', 'codigo']);
        const nameIndex = map.indexOf(['nome']);
        const dueDateIndex = map.indexOf(['vencimento']);
        const amountIndex = map.indexOf(['valor']);
        const extractCodeIndex = map.indexOf(['cod.extrato', 'cod extrato']);
        const extractEmailIndex = map.indexOf(['extrato e-mail', 'extrato email']);
        const recipientIndex = map.indexOf(['e-mail destinatario', 'e-mail destinatário', 'email destinatario', 'email destinatário']);
        if ([codeIndex, nameIndex, dueDateIndex, extractCodeIndex, extractEmailIndex].some((index) => index < 0)) continue;
        if (!isElementStateActive(table)) continue;
        candidates.push({ table, map, codeIndex, nameIndex, dueDateIndex, amountIndex, extractCodeIndex, extractEmailIndex, recipientIndex });
      }
    }
    return candidates;
  }

  function findPaymentEmailTable(doc) {
    const tables = findPaymentEmailTables(doc || document);
    return tables.length ? tables[0] : null;
  }

  function getPaymentEmailRows(doc) {
    const tables = findPaymentEmailTables(doc || document);
    const out = [];
    for (const tableInfo of tables) {
      let rows = [];
      try { rows = Array.from(tableInfo.table.querySelectorAll('tbody tr')); } catch (_) {}
      for (const row of rows) {
        let cells = [];
        try { cells = Array.from(row.querySelectorAll('td')); } catch (_) {}
        const maxIndex = Math.max(
          tableInfo.codeIndex,
          tableInfo.nameIndex,
          tableInfo.dueDateIndex,
          tableInfo.extractCodeIndex,
          tableInfo.extractEmailIndex,
          Math.max(0, tableInfo.amountIndex),
          Math.max(0, tableInfo.recipientIndex)
        );
        if (cells.length <= maxIndex) continue;
        out.push({
          found: true,
          code: String(getNodeText(cells[tableInfo.codeIndex]) || '').trim(),
          name: String(getNodeText(cells[tableInfo.nameIndex]) || '').trim(),
          dueDate: String(getNodeText(cells[tableInfo.dueDateIndex]) || '').trim(),
          amountCents: tableInfo.amountIndex >= 0 ? parseProtheusMoneyToCents(getNodeText(cells[tableInfo.amountIndex])) : 0,
          extractCode: String(getNodeText(cells[tableInfo.extractCodeIndex]) || '').trim(),
          extractEmail: String(getNodeText(cells[tableInfo.extractEmailIndex]) || '').trim(),
          recipient: tableInfo.recipientIndex >= 0 ? String(getNodeText(cells[tableInfo.recipientIndex]) || '').trim() : '',
          selected: isTableRowSelected(row),
          row,
          selectCell: cells[tableInfo.nameIndex] || cells[tableInfo.extractCodeIndex] || row
        });
      }
    }
    return out;
  }

  function makePaymentEmailIdentity(info) {
    if (!info) return null;
    return {
      code: String(info.code || ''),
      name: String(info.name || ''),
      dueDate: String(info.dueDate || ''),
      extractCode: String(info.extractCode || ''),
      recipient: String(info.recipient || '')
    };
  }

  function paymentEmailIdentityMatches(info, identity) {
    if (!info || !identity) return false;
    const fields = ['code', 'name', 'dueDate', 'extractCode', 'recipient'];
    for (const field of fields) {
      const expected = normalizeText(identity[field]);
      if (!expected) continue;
      if (normalizeText(info[field]) !== expected) return false;
    }
    return true;
  }

  function getPaymentEmailRowInfo(doc, identity) {
    const rows = getPaymentEmailRows(doc || document);
    const match = rows.find((info) => paymentEmailIdentityMatches(info, identity));
    return match || Object.assign({ found: false }, identity || {});
  }

  function getPendingPaymentEmailRows(doc) {
    return getPaymentEmailRows(doc || document).filter((info) =>
      !!normalizeText(info.code) &&
      !!normalizeText(info.name) &&
      !!normalizeText(info.extractCode) &&
      isPaymentExtractEmailEmpty(info.extractEmail)
    );
  }

  function findPaymentEmailMenuButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP6123', '');
  }

  function findPositionedExtractMenuItem(doc) {
    return findActiveElementByExactId(doc || document, 'COMP6108', '');
  }

  function findPaymentEmailOkButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP7507', '');
  }

  function findPaymentEmailCloseButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP7512', '');
  }

  async function selectPaymentEmailRow(source, beforeInfo, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    const identity = makePaymentEmailIdentity(beforeInfo);
    const existing = getPaymentEmailRowInfo(source, identity);
    if (existing && existing.found && existing.selected) return existing;

    for (let attempt = 1; attempt <= 3; attempt++) {
      throwIfAborted(signal);
      const info = getPaymentEmailRowInfo(source, identity);
      if (!info || !info.found || !info.selectCell) throw new Error('Extrato ' + (beforeInfo.extractCode || beforeInfo.code) + ': a linha deixou de estar disponível durante a seleção.');
      onStatus('E-MAIL — ' + beforeInfo.code + ': selecionando ' + beforeInfo.name + '...');
      emitDiagnostic(onLog, 'EMAIL_ROW_GESTURE', 'Selecionando linha na aba Pagamentos.', {
        code: beforeInfo.code,
        name: beforeInfo.name,
        extractCode: beforeInfo.extractCode,
        attempt,
        target: describeActionTarget(info.selectCell)
      });
      const originalRow = info.row;
      if (dispatchBrowseSelectionGesture(info.selectCell)) {
        const confirmed = await waitForCondition(() => {
          if (originalRow && isTableRowSelected(originalRow)) return true;
          const current = getPaymentEmailRowInfo(source, identity);
          return !!(current && current.found && current.selected);
        }, 1500, 50, signal);
        if (confirmed) return getPaymentEmailRowInfo(source, identity);
      }
      await abortableSleep(250, signal);
    }
    throw new Error('Extrato ' + (beforeInfo.extractCode || beforeInfo.code) + ': não foi possível selecionar a linha com segurança.');
  }

  async function sendPaymentExtractEmail(source, beforeInfo, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    const onTrustedClick = context && typeof context.onTrustedClick === 'function' ? context.onTrustedClick : null;
    const identity = makePaymentEmailIdentity(beforeInfo);
    throwIfAborted(signal);

    const currentBefore = getPaymentEmailRowInfo(source, identity);
    if (currentBefore && currentBefore.found && !isPaymentExtractEmailEmpty(currentBefore.extractEmail)) {
      emitDiagnostic(onLog, 'EMAIL_ALREADY_SENT', 'A linha já recebeu data de Extrato E-mail antes da ação; envio ignorado.', {
        code: currentBefore.code,
        extractCode: currentBefore.extractCode,
        extractEmail: currentBefore.extractEmail
      });
      return { ok: true, skipped: true, before: beforeInfo, after: currentBefore };
    }

    await selectPaymentEmailRow(source, beforeInfo, { onStatus, onLog, signal });
    emitDiagnostic(onLog, 'EMAIL_ROW_SELECTED', 'Linha selecionada para envio do extrato.', {
      code: beforeInfo.code,
      name: beforeInfo.name,
      extractCode: beforeInfo.extractCode,
      recipient: beforeInfo.recipient
    });

    onStatus('E-MAIL — ' + beforeInfo.code + ': abrindo menu E-mail...');
    if (!await performConfirmedClick(source, {
      label: 'E-mail — extrato ' + beforeInfo.extractCode,
      findTarget: findPaymentEmailMenuButton,
      isSuccess: (currentDoc) => !!findPositionedExtractMenuItem(currentDoc),
      triggerTarget: (target) => dispatchWaButtonGesture(target) || clickElement(target),
      onStatus, onLog, signal
    })) throw new Error('Extrato ' + beforeInfo.extractCode + ': o menu E-mail não abriu Extrato (Posicionado).');

    if (!await performConfirmedClick(source, {
      label: 'Extrato (Posicionado) — ' + beforeInfo.extractCode,
      findTarget: findPositionedExtractMenuItem,
      isSuccess: (currentDoc) => !!findPaymentEmailOkButton(currentDoc),
      triggerTarget: (target) => dispatchWaButtonGesture(target) || clickElement(target),
      onStatus, onLog, signal
    })) throw new Error('Extrato ' + beforeInfo.extractCode + ': Extrato (Posicionado) não abriu a confirmação.');

    const okButton = findPaymentEmailOkButton(source);
    if (!okButton) throw new Error('Extrato ' + beforeInfo.extractCode + ': o botão OK da geração do extrato não foi encontrado.');
    onStatus('E-MAIL — ' + beforeInfo.code + ': enviando extrato e aguardando confirmação...');
    emitDiagnostic(onLog, 'EMAIL_SEND_CONFIRM', 'Confirmando o envio do extrato no botão OK.', {
      code: beforeInfo.code,
      name: beforeInfo.name,
      extractCode: beforeInfo.extractCode,
      recipient: beforeInfo.recipient,
      target: describeActionTarget(okButton)
    });

    const triggerEmailOk = async (button, reason) => {
      if (!button) return false;
      if (onTrustedClick) {
        const trusted = await Promise.resolve(onTrustedClick(button));
        emitDiagnostic(onLog, 'EMAIL_SEND_TRUSTED_CLICK', 'OK do envio acionado via Edge/CDP.', {
          code: beforeInfo.code,
          extractCode: beforeInfo.extractCode,
          reason: reason || 'initial',
          trusted: !!trusted,
          target: describeActionTarget(button)
        });
        if (trusted) return true;
      }
      const fallback = dispatchWaButtonGesture(button) || clickElement(button);
      emitDiagnostic(onLog, 'EMAIL_SEND_FALLBACK_CLICK', 'Fallback DOM usado para o OK do envio.', {
        code: beforeInfo.code,
        extractCode: beforeInfo.extractCode,
        reason: reason || 'initial',
        fallback: !!fallback
      });
      return !!fallback;
    };

    // O OK é uma ação com side effect. O clique inicial usa CDP confiável quando
    // disponível. Só permitimos UMA recuperação e apenas quando a MESMA janela
    // de parâmetros continua visível depois do stall, prova de que o Protheus
    // não consumiu o clique anterior.
    if (!await triggerEmailOk(okButton, 'initial')) {
      throw new Error('Extrato ' + beforeInfo.extractCode + ': não foi possível acionar o OK do envio.');
    }

    const resultReady = await waitForConditionWithStateWatchdog(
      () => !!findPaymentEmailCloseButton(source),
      PAYMENT_EMAIL_SEND_TIMEOUT_MS,
      250,
      signal,
      {
        label: 'Envio do extrato ' + beforeInfo.extractCode,
        onLog,
        maxRecoveries: 1,
        inspect: () => {
          if (findPaymentEmailCloseButton(source)) return { action: 'ambiguous', reason: 'resultado-ja-visivel', nextCheckMs: 250 };
          const stillOpen = findPaymentEmailOkButton(source);
          if (stillOpen) return { action: 'recover', reason: 'janela-de-parametros-ainda-visivel', nextCheckMs: 1000 };
          return { action: 'ambiguous', reason: 'processamento-do-email-em-andamento', nextCheckMs: 2000 };
        },
        recover: async () => {
          const currentOk = findPaymentEmailOkButton(source);
          if (!currentOk || findPaymentEmailCloseButton(source)) return false;
          emitDiagnostic(onLog, 'EMAIL_SEND_RECOVERY', 'Janela de parâmetros permaneceu aberta; repetindo o OK uma única vez via clique confiável.', {
            code: beforeInfo.code,
            name: beforeInfo.name,
            extractCode: beforeInfo.extractCode,
            recipient: beforeInfo.recipient,
            target: describeActionTarget(currentOk)
          });
          return await triggerEmailOk(currentOk, 'watchdog-recovery');
        }
      }
    );
    if (!resultReady.matched) throw new Error('Extrato ' + beforeInfo.extractCode + ': o Protheus não exibiu a confirmação Extrato de Comissão dentro do prazo.');

    emitDiagnostic(onLog, 'EMAIL_SEND_RESULT_READY', 'Mensagem Extrato de Comissão disponível para fechamento.', {
      code: beforeInfo.code,
      extractCode: beforeInfo.extractCode
    });

    if (!await performConfirmedClick(source, {
      label: 'Fechar Extrato de Comissão — ' + beforeInfo.extractCode,
      findTarget: findPaymentEmailCloseButton,
      isSuccess: (currentDoc) => !findPaymentEmailCloseButton(currentDoc),
      triggerTarget: (target) => dispatchWaButtonGesture(target) || clickElement(target),
      onStatus, onLog, signal,
      maxAttempts: 3,
      effectTimeoutMs: 5000,
      effectPollMs: 100
    })) throw new Error('Extrato ' + beforeInfo.extractCode + ': a mensagem Extrato de Comissão não fechou.');

    onStatus('E-MAIL — ' + beforeInfo.code + ': aguardando a listagem confirmar o envio...');
    const updated = await waitForConditionWithStateWatchdog(
      () => {
        const info = getPaymentEmailRowInfo(source, identity);
        return !!(info && info.found && !isPaymentExtractEmailEmpty(info.extractEmail));
      },
      PAYMENT_EMAIL_UPDATE_TIMEOUT_MS,
      250,
      signal,
      {
        label: 'Atualização de Extrato E-mail ' + beforeInfo.extractCode,
        onLog,
        maxRecoveries: 0,
        inspect: () => {
          const info = getPaymentEmailRowInfo(source, identity);
          if (!info || !info.found) return { action: 'ambiguous', reason: 'listagem-atualizando-ou-linha-ainda-ausente', nextCheckMs: 1000 };
          if (isPaymentExtractEmailEmpty(info.extractEmail)) return { action: 'ambiguous', reason: 'linha-reapareceu-mas-extrato-email-ainda-vazio', nextCheckMs: 1000 };
          return { action: 'ambiguous', reason: 'data-ja-preenchida', nextCheckMs: 250 };
        }
      }
    );
    if (!updated.matched) throw new Error('Extrato ' + beforeInfo.extractCode + ': o envio terminou, mas Extrato E-mail continuou vazio na listagem.');

    await abortableSleep(PAYMENT_EMAIL_POST_REFRESH_DELAY_MS, signal);
    const afterInfo = getPaymentEmailRowInfo(source, identity);
    if (!afterInfo || !afterInfo.found || isPaymentExtractEmailEmpty(afterInfo.extractEmail)) {
      throw new Error('Extrato ' + beforeInfo.extractCode + ': a dupla verificação não confirmou a data de Extrato E-mail.');
    }

    emitDiagnostic(onLog, 'EMAIL_SEND_COMPLETE', 'Envio confirmado pela data de Extrato E-mail na mesma linha.', {
      code: afterInfo.code,
      name: afterInfo.name,
      extractCode: afterInfo.extractCode,
      extractEmail: afterInfo.extractEmail,
      recipient: afterInfo.recipient
    });
    return { ok: true, skipped: false, before: beforeInfo, after: afterInfo };
  }

  async function runPaymentExtractEmails(source, options) {
    const onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    const onLog = options && typeof options.onLog === 'function' ? options.onLog : function () {};
    const signal = options && options.signal;
    const onTrustedClick = options && typeof options.onTrustedClick === 'function' ? options.onTrustedClick : null;
    throwIfAborted(signal);

    onStatus('E-MAILS — abrindo Pagamentos...');
    if (!findPaymentEmailTable(source)) {
      const tab = findPaymentsTab(source);
      if (!tab) throw new Error('A aba Pagamentos não foi encontrada.');
      emitDiagnostic(onLog, 'EMAIL_TAB', 'Abrindo a aba Pagamentos.', { target: describeActionTarget(tab) });
      if (!dispatchWaButtonGesture(tab)) throw new Error('Não foi possível acionar a aba Pagamentos.');
    } else {
      emitDiagnostic(onLog, 'EMAIL_TAB_READY', 'A aba Pagamentos já estava ativa; navegação desnecessária.');
    }

    const tableReady = await waitForCondition(() => !!findPaymentEmailTable(source), 15000, 250, signal);
    if (!tableReady) throw new Error('A tabela da aba Pagamentos não ficou disponível.');

    const initialPending = getPendingPaymentEmailRows(source);
    emitDiagnostic(onLog, 'EMAIL_SCAN', 'Linhas sem data em Extrato E-mail encontradas.', {
      total: initialPending.length,
      pending: initialPending.map((item) => ({
        code: item.code,
        name: item.name,
        extractCode: item.extractCode,
        recipient: item.recipient,
        extractEmail: item.extractEmail
      }))
    });

    const results = [];
    const total = initialPending.length;
    let index = 0;
    while (true) {
      throwIfAborted(signal);
      const pending = getPendingPaymentEmailRows(source);
      if (!pending.length) break;
      const info = pending[0];
      index += 1;
      onStatus('E-MAIL — ' + index + '/' + total + ': ' + info.code + ' - ' + info.name + '...');
      emitDiagnostic(onLog, 'EMAIL_CANDIDATE', 'Linha elegível para envio do Extrato (Posicionado).', {
        index,
        total,
        code: info.code,
        name: info.name,
        extractCode: info.extractCode,
        recipient: info.recipient
      });
      results.push(await sendPaymentExtractEmail(source, info, { onStatus, onLog, signal, onTrustedClick }));
      if (index > Math.max(2000, total + 50)) throw new Error('A sequência de envio de extratos excedeu o limite de segurança.');
    }

    const remaining = getPendingPaymentEmailRows(source);
    if (remaining.length) throw new Error('O envio de extratos terminou com ' + remaining.length + ' linha(s) ainda sem Extrato E-mail.');
    const sent = results.filter((item) => item && !item.skipped).length;
    emitDiagnostic(onLog, 'EMAIL_SEQUENCE_COMPLETE', 'Envio dos extratos por e-mail concluído.', { sent, total: results.length });
    onStatus('E-MAILS — ' + sent + ' extrato(s) enviado(s) e confirmado(s).');
    return { results, sent };
  }

  function findGeneratePaymentButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP6085', 'WA-BUTTON', (button) => {
      const caption = normalizeText(button.getAttribute && button.getAttribute('caption'));
      return !caption || caption === 'gera pagto';
    });
  }

  function findPaymentDateControl(doc) {
    return findActiveElementByExactId(doc || document, 'COMP7503', 'WA-TEXT-INPUT', (control) => {
      const name = String(control.getAttribute && control.getAttribute('name') || '').toUpperCase();
      const type = normalizeText(control.getAttribute && control.getAttribute('type'));
      return name === 'MV_PAR01' && type === 'date';
    });
  }

  function findPaymentFirstOkButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP7505', 'WA-BUTTON', (button) => {
      return normalizeText(button.getAttribute && button.getAttribute('data-advpl')) === 'sbutton' && normalizeText(button.getAttribute && button.getAttribute('caption')) === 'ok';
    });
  }

  function findPaymentSecondOkButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP7507', 'WA-BUTTON', (button) => {
      return normalizeText(button.getAttribute && button.getAttribute('data-advpl')) === 'sbutton' && normalizeText(button.getAttribute && button.getAttribute('caption')) === 'ok';
    });
  }

  function findPaymentYesButton(doc) {
    return findActiveElementByExactId(doc || document, 'COMP9012', 'WA-BUTTON', (button) => {
      return normalizeText(button.getAttribute && button.getAttribute('data-advpl')) === 'tbrowsebutton';
    });
  }

  function findPaymentProcessingMarker(doc) {
    const source = doc || document;
    const markers = [
      findActiveTextMarker(source, 'processando...', { preferLeaf: true }),
      findActiveTextMarker(source, 'aguarde...', { preferLeaf: true })
    ].filter(Boolean);
    for (const marker of markers) {
      let current = marker;
      let isExtensionUi = false;
      for (let depth = 0; current && depth < 20; depth++) {
        try {
          const id = String(current.id || '');
          if (id.indexOf('positiva-protheus-') === 0) { isExtensionUi = true; break; }
        } catch (_) {}
        current = getComposedParentForState(current);
      }
      if (!isExtensionUi) return marker;
    }
    return null;
  }

  function classifyVendorPaymentStage(signals) {
    const state = signals || {};
    if (state.complete) return 'complete';
    if (state.processingVisible) return 'processing';
    if (state.yesVisible) return 'yes';
    if (state.secondOkVisible) return 'second-confirmation';
    if (state.dateVisible) return 'date';
    if (state.summaryVisible) return 'summary';
    return 'unknown';
  }

  function detectVendorPaymentStage(doc, beforeInfo) {
    const source = doc || document;
    const identity = makeVendorPaymentIdentity(beforeInfo);
    const afterInfo = identity ? getVendorPaymentRowInfo(source, identity) : null;
    return {
      stage: classifyVendorPaymentStage({
        complete: !!(beforeInfo && isVendorPaymentTransitionComplete(beforeInfo, afterInfo)),
        processingVisible: !!findPaymentProcessingMarker(source),
        yesVisible: !!findPaymentYesButton(source),
        secondOkVisible: !!findPaymentSecondOkButton(source),
        dateVisible: !!findPaymentDateControl(source),
        summaryVisible: !!findVendorSummaryTable(source)
      }),
      afterInfo
    };
  }

  function setPaymentDateControlValue(control, parts) {
    if (!control || String(control.id || '') !== 'COMP7503') return false;
    const name = String(control.getAttribute && control.getAttribute('name') || '').toUpperCase();
    if (name !== 'MV_PAR01') return false;
    const inner = getInnerEditable(control);
    if (!inner || isControlLocked(inner)) return false;
    const text = expectedDateInputValue(inner, parts);
    let inputType = '';
    try { inputType = String(inner.type || inner.getAttribute?.('type') || '').toLowerCase(); } catch (_) {}
    try { if (typeof inner.focus === 'function') inner.focus(); } catch (_) {}
    try { if (typeof inner.select === 'function') inner.select(); } catch (_) {}

    if (inputType === 'date') {
      if (!setNativeEditableValue(inner, text)) return false;
      dispatchSyntheticEvent(inner, 'input', { data: text, inputType: 'insertText' });
    } else {
      if (!setNativeEditableValue(inner, '')) return false;
      let current = '';
      for (const char of text) {
        dispatchSyntheticEvent(inner, 'keydown', { key: char, data: char });
        dispatchSyntheticEvent(inner, 'beforeinput', { data: char, inputType: 'insertText' });
        current += char;
        if (!setNativeEditableValue(inner, current)) return false;
        dispatchSyntheticEvent(inner, 'input', { data: char, inputType: 'insertText' });
        dispatchSyntheticEvent(inner, 'keyup', { key: char, data: char });
      }
    }

    dispatchSyntheticEvent(inner, 'change');
    try { if (typeof inner.blur === 'function') inner.blur(); } catch (_) {}
    return String(inner.value == null ? '' : inner.value) === text;
  }

  async function fillPaymentDateReliably(doc, parts, signal) {
    const source = doc || document;
    for (let attempt = 1; attempt <= 5; attempt++) {
      throwIfAborted(signal);
      const control = findPaymentDateControl(source);
      if (control && setPaymentDateControlValue(control, parts)) {
        await abortableSleep(200, signal);
        const verify = findPaymentDateControl(source);
        const inner = getInnerEditable(verify);
        if (verify && inner && String(inner.value == null ? '' : inner.value) === expectedDateInputValue(inner, parts)) return true;
      }
      await abortableSleep(300, signal);
    }
    return false;
  }

  function isVendorPaymentTransitionComplete(before, after) {
    if (!before || !after || !after.found) return false;
    if (before.sentPaymentCents <= 0) return after.sentPaymentCents === 0;
    return after.sentPaymentCents === 0 && after.paidCents === before.paidCents + before.sentPaymentCents;
  }

  async function selectVendorPaymentRow(source, beforeInfo, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    const identity = makeVendorPaymentIdentity(beforeInfo);
    const current = getVendorPaymentRowInfo(source, identity);
    if (current && current.found && current.selected) return current;

    for (let attempt = 1; attempt <= 3; attempt++) {
      throwIfAborted(signal);
      const info = getVendorPaymentRowInfo(source, identity);
      if (!info || !info.found || !info.selectCell) throw new Error('Vendedor ' + beforeInfo.code + ': a linha deixou de estar disponível para geração do pagamento.');
      onStatus('PAGAMENTO — ' + beforeInfo.code + ': selecionando ' + beforeInfo.name + '...');
      emitDiagnostic(onLog, 'PAYMENT_ROW_GESTURE', 'Selecionando comissão externa no Resumo por Vendedor.', {
        code: beforeInfo.code,
        name: beforeInfo.name,
        attempt,
        target: describeActionTarget(info.selectCell)
      });
      const originalRow = info.row;
      if (dispatchBrowseSelectionGesture(info.selectCell)) {
        const confirmed = await waitForCondition(() => {
          if (originalRow && isTableRowSelected(originalRow)) return true;
          const refreshed = getVendorPaymentRowInfo(source, identity);
          return !!(refreshed && refreshed.found && refreshed.selected);
        }, 1800, 60, signal);
        if (confirmed) return getVendorPaymentRowInfo(source, identity) || info;
      }
      if (attempt < 3) await abortableSleep(250, signal);
    }
    throw new Error('Vendedor ' + beforeInfo.code + ': o Protheus não confirmou a seleção da linha para pagamento.');
  }

  async function recoverVendorPaymentFromStage(source, beforeInfo, stage, context) {
    const opts = context || {};
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const signal = opts.signal;
    const code = beforeInfo && beforeInfo.code ? String(beforeInfo.code) : '';
    let currentStage = String(stage || 'unknown');

    for (let hop = 0; hop < 4; hop++) {
      throwIfAborted(signal);
      if (currentStage === 'complete' || currentStage === 'processing') return true;

      if (currentStage === 'date') {
        const paymentDate = calculateCommissionDates(new Date()).dataPagto;
        onStatus('WATCHDOG — ' + code + ': a janela de data ainda está aberta; reconciliando esta etapa...');
        if (!await fillPaymentDateReliably(source, paymentDate, signal)) return false;
        if (!await performConfirmedClick(source, {
          label: 'Watchdog — OK da data — vendedor ' + code,
          findTarget: findPaymentFirstOkButton,
          isSuccess: (currentDoc) => !!findPaymentSecondOkButton(currentDoc) || !!findPaymentYesButton(currentDoc),
          onStatus, onLog, signal,
          maxAttempts: 1,
          successStabilityMs: 250
        })) return false;
      } else if (currentStage === 'second-confirmation') {
        onStatus('WATCHDOG — ' + code + ': a confirmação anterior ainda está aberta; reconciliando esta etapa...');
        if (!await performConfirmedClick(source, {
          label: 'Watchdog — OK da confirmação — vendedor ' + code,
          findTarget: findPaymentSecondOkButton,
          isSuccess: (currentDoc) => !!findPaymentYesButton(currentDoc),
          onStatus, onLog, signal,
          maxAttempts: 1,
          successStabilityMs: 250
        })) return false;
      } else if (currentStage === 'yes') {
        const identity = makeVendorPaymentIdentity(beforeInfo);
        const currentInfo = getVendorPaymentRowInfo(source, identity);
        if (!currentInfo || !currentInfo.found || currentInfo.sentPaymentCents !== beforeInfo.sentPaymentCents || currentInfo.paidCents !== beforeInfo.paidCents) {
          emitDiagnostic(onLog, 'STATE_WATCHDOG_FINANCIAL_RETRY_BLOCKED', 'O estado financeiro mudou durante a reconciliação; o botão Sim não será repetido.', { code });
          return false;
        }
        if (findPaymentProcessingMarker(source)) {
          emitDiagnostic(onLog, 'STATE_WATCHDOG_FINANCIAL_RETRY_BLOCKED', 'Processamento já visível; o botão Sim não será repetido.', { code });
          return true;
        }
        const yesStable = await waitForStableCondition(() => !!findPaymentYesButton(source), 700, 75, 450, signal);
        if (!yesStable) {
          emitDiagnostic(onLog, 'STATE_WATCHDOG_FINANCIAL_RETRY_BLOCKED', 'A confirmação Sim não permaneceu estável o bastante para uma repetição segura.', { code });
          return false;
        }
        onStatus('WATCHDOG — ' + code + ': a confirmação Sim continua aberta; realizando uma única recuperação segura...');
        return confirmVendorPaymentYes(source, beforeInfo, { onStatus, onLog, signal, maxAttempts: 1, successStabilityMs: 500 });
      } else {
        return false;
      }

      const detected = detectVendorPaymentStage(source, beforeInfo);
      currentStage = detected && detected.stage ? detected.stage : 'unknown';
    }

    return false;
  }

  async function waitForVendorPaymentUpdateWithWatchdog(source, beforeInfo, context) {
    const opts = context || {};
    const signal = opts.signal;
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const timeoutMs = Math.max(100, Number(opts.timeoutMs) || VENDOR_PAYMENT_UPDATE_TIMEOUT_MS);
    const pollMs = Math.max(25, Number(opts.pollMs) || 500);
    const watchdogStallMs = Math.max(25, Number(opts.watchdogStallMs) || STATE_WATCHDOG_STALL_MS);
    const watchdogRecheckMs = Math.max(25, Number(opts.watchdogRecheckMs) || STATE_WATCHDOG_RECHECK_MS);
    const identity = makeVendorPaymentIdentity(beforeInfo);
    const readAfter = typeof opts.readAfter === 'function' ? opts.readAfter : () => getVendorPaymentRowInfo(source, identity);
    const detectStage = typeof opts.detectStage === 'function' ? opts.detectStage : () => detectVendorPaymentStage(source, beforeInfo);
    const recoverStage = typeof opts.recoverStage === 'function'
      ? opts.recoverStage
      : (stage) => recoverVendorPaymentFromStage(source, beforeInfo, stage, opts);
    let afterInfo = null;

    const watched = await waitForConditionWithStateWatchdog(() => {
      afterInfo = readAfter();
      return isVendorPaymentTransitionComplete(beforeInfo, afterInfo);
    }, timeoutMs, pollMs, signal, {
      label: 'Pagamento ' + String(beforeInfo && beforeInfo.code || ''),
      stallMs: watchdogStallMs,
      recheckMs: watchdogRecheckMs,
      maxRecoveries: 1,
      onLog,
      inspect: async () => {
        const detected = await Promise.resolve(detectStage());
        const stage = typeof detected === 'string' ? detected : String(detected && detected.stage || 'unknown');
        if (stage === 'complete') return { action: 'continue', reason: stage, stage, nextCheckMs: 2000 };
        if (stage === 'processing') return { action: 'continue', reason: stage, stage, nextCheckMs: 5000 };
        if (stage === 'date' || stage === 'second-confirmation' || stage === 'yes') {
          return { action: 'recover', reason: 'previous-stage-still-active', stage };
        }
        return { action: 'ambiguous', reason: stage || 'unknown', stage };
      },
      recover: async (report) => recoverStage(report && report.stage ? report.stage : 'unknown')
    });

    afterInfo = readAfter();
    return { updated: !!watched.matched && isVendorPaymentTransitionComplete(beforeInfo, afterInfo), afterInfo, watchdog: watched };
  }

  async function waitForVendorPaymentUpdate(source, beforeInfo, context) {
    return waitForVendorPaymentUpdateWithWatchdog(source, beforeInfo, context || {});
  }

  async function confirmVendorPaymentYes(source, beforeInfo, context) {
    const opts = context || {};
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const onLog = typeof opts.onLog === 'function' ? opts.onLog : function () {};
    const signal = opts.signal;
    const effectTimeoutMs = Math.max(100, Number(opts.effectTimeoutMs) || 5000);
    const effectPollMs = Math.max(25, Number(opts.effectPollMs) || 100);
    const successStabilityMs = Math.max(100, Number(opts.successStabilityMs) || 500);
    const maxAttempts = Math.max(1, Number(opts.maxAttempts) || 3);
    const code = beforeInfo && beforeInfo.code ? String(beforeInfo.code) : '';

    const confirmed = await performConfirmedClick(source, {
      label: 'Sim da confirmação final — vendedor ' + code,
      findTarget: findPaymentYesButton,
      isSuccess: (currentDoc) => !findPaymentYesButton(currentDoc),
      triggerTarget: (target) => dispatchWaButtonGesture(target) || clickElement(target),
      onStatus,
      onLog,
      signal,
      maxAttempts,
      effectTimeoutMs,
      effectPollMs,
      successStabilityMs,
      retryDelayMs: 300
    });

    if (confirmed) {
      emitDiagnostic(onLog, 'PAYMENT_CONFIRM_YES_CONFIRMED', 'O Protheus confirmou o clique no botão Sim com transição estável.', {
        code,
        name: beforeInfo && beforeInfo.name ? beforeInfo.name : '',
        sentPaymentCents: beforeInfo && Number(beforeInfo.sentPaymentCents) || 0,
        stabilityMs: successStabilityMs
      });
    }
    return confirmed;
  }

  async function payExternalCommissionVendor(source, beforeInfo, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    throwIfAborted(signal);
    await selectVendorPaymentRow(source, beforeInfo, { onStatus, onLog, signal });
    emitDiagnostic(onLog, 'PAYMENT_ROW_SELECTED', 'Linha selecionada para geração de pagamento.', {
      code: beforeInfo.code,
      name: beforeInfo.name,
      sentPaymentCents: beforeInfo.sentPaymentCents
    });

    onStatus('PAGAMENTO — ' + beforeInfo.code + ': abrindo Gera Pagto...');
    if (!await performConfirmedClick(source, {
      label: 'Gera Pagto — vendedor ' + beforeInfo.code,
      findTarget: findGeneratePaymentButton,
      isSuccess: (currentDoc) => !!findPaymentDateControl(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Vendedor ' + beforeInfo.code + ': o botão Gera Pagto foi acionado, mas a janela da data não abriu.');

    const paymentDate = calculateCommissionDates(new Date()).dataPagto;
    onStatus('PAGAMENTO — ' + beforeInfo.code + ': preenchendo Data de Pagamento ' + formatDateBR(paymentDate) + '...');
    if (!await fillPaymentDateReliably(source, paymentDate, signal)) throw new Error('Vendedor ' + beforeInfo.code + ': a Data de Pagamento não permaneceu em ' + formatDateBR(paymentDate) + '.');
    emitDiagnostic(onLog, 'PAYMENT_DATE', 'Data de pagamento preenchida.', { code: beforeInfo.code, date: formatDateBR(paymentDate) });

    if (!await performConfirmedClick(source, {
      label: 'OK da data — vendedor ' + beforeInfo.code,
      findTarget: findPaymentFirstOkButton,
      isSuccess: (currentDoc) => !!findPaymentSecondOkButton(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Vendedor ' + beforeInfo.code + ': o primeiro OK não abriu a confirmação do pagamento.');

    if (!await performConfirmedClick(source, {
      label: 'OK da confirmação — vendedor ' + beforeInfo.code,
      findTarget: findPaymentSecondOkButton,
      isSuccess: (currentDoc) => !!findPaymentYesButton(currentDoc),
      onStatus, onLog, signal
    })) throw new Error('Vendedor ' + beforeInfo.code + ': o segundo OK não abriu a confirmação de valor.');

    const yesButton = findPaymentYesButton(source);
    if (!yesButton) throw new Error('Vendedor ' + beforeInfo.code + ': o botão Sim da confirmação final não foi encontrado.');
    onStatus('PAGAMENTO — ' + beforeInfo.code + ': confirmando valor...');
    emitDiagnostic(onLog, 'PAYMENT_CONFIRM_YES', 'Confirmando geração do pagamento no botão Sim.', {
      code: beforeInfo.code,
      name: beforeInfo.name,
      sentPaymentCents: beforeInfo.sentPaymentCents,
      target: describeActionTarget(yesButton)
    });
    if (!await confirmVendorPaymentYes(source, beforeInfo, { onStatus, onLog, signal })) {
      throw new Error('Vendedor ' + beforeInfo.code + ': o botão Sim foi acionado, mas a confirmação de valor permaneceu aberta.');
    }

    onStatus('PAGAMENTO — ' + beforeInfo.code + ': aguardando o processamento e a atualização dos valores...');
    const result = await waitForVendorPaymentUpdate(source, beforeInfo, { onStatus, onLog, signal });
    if (!result.updated) {
      emitDiagnostic(onLog, 'PAYMENT_VALIDATION_ERROR', 'O valor não migrou de Vl.Env.Pagto para Vl.Pago no prazo esperado.', {
        code: beforeInfo.code,
        name: beforeInfo.name,
        observed: result.afterInfo && result.afterInfo.found ? { sentPaymentCents: result.afterInfo.sentPaymentCents, paidCents: result.afterInfo.paidCents } : null
      });
      throw new Error('Vendedor ' + beforeInfo.code + ': o pagamento foi confirmado, mas Vl.Env.Pagto/Vl.Pago não atualizaram como esperado.');
    }

    emitDiagnostic(onLog, 'PAYMENT_COMPLETE', 'Pagamento confirmado pelos valores do Resumo por Vendedor.', {
      code: beforeInfo.code,
      name: beforeInfo.name,
      beforeSentPaymentCents: beforeInfo.sentPaymentCents,
      afterSentPaymentCents: result.afterInfo.sentPaymentCents,
      paidCents: result.afterInfo.paidCents
    });
    return { ok: true, before: beforeInfo, after: result.afterInfo };
  }

  async function runExternalCommissionPayments(source, options) {
    const onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    const onLog = options && typeof options.onLog === 'function' ? options.onLog : function () {};
    const signal = options && options.signal;
    throwIfAborted(signal);

    onStatus('PAGAMENTOS — abrindo Resumo por Vendedor...');
    if (!findVendorSummaryTable(source)) {
      const tab = findResumoPorVendedorTab(source);
      if (!tab) throw new Error('A aba Resumo por Vendedor não foi encontrada.');
      emitDiagnostic(onLog, 'PAYMENT_TAB', 'Abrindo a aba Resumo por Vendedor.', { target: describeActionTarget(tab) });
      if (!dispatchWaButtonGesture(tab)) throw new Error('Não foi possível acionar a aba Resumo por Vendedor.');
    }

    const tableReady = await waitForCondition(() => !!findVendorSummaryTable(source), 15000, 250, signal);
    if (!tableReady) throw new Error('A tabela Resumo por Vendedor não ficou disponível.');

    const initialPending = getPendingExternalCommissionPaymentRows(source);
    emitDiagnostic(onLog, 'PAYMENT_SCAN', 'Comissões elegíveis com Vl.Env.Pagto pendente encontradas.', {
      total: initialPending.length,
      pending: initialPending.map((item) => ({ code: item.code, name: item.name, sentPaymentCents: item.sentPaymentCents }))
    });

    const results = [];
    const total = initialPending.length;
    let index = 0;
    while (true) {
      throwIfAborted(signal);
      const pending = getPendingExternalCommissionPaymentRows(source);
      if (!pending.length) break;
      const info = pending[0];
      index += 1;
      onStatus('PAGAMENTO — ' + index + '/' + total + ': ' + info.code + ' - ' + info.name + ' (R$ ' + formatCentsBR(info.sentPaymentCents) + ')...');
      emitDiagnostic(onLog, 'PAYMENT_CANDIDATE', 'Comissão elegível para geração de pagamento.', {
        index,
        total,
        code: info.code,
        name: info.name,
        group: info.group,
        sentPaymentCents: info.sentPaymentCents
      });
      results.push(await payExternalCommissionVendor(source, info, { onStatus, onLog, signal }));
      if (index > Math.max(1000, total + 20)) throw new Error('A sequência de pagamentos excedeu o limite de segurança.');
    }

    const remaining = getPendingExternalCommissionPaymentRows(source);
    if (remaining.length) throw new Error('A geração de pagamentos terminou com ' + remaining.length + ' comissão(ões) elegível(is) ainda em Vl.Env.Pagto.');
    emitDiagnostic(onLog, 'PAYMENT_SEQUENCE_COMPLETE', 'Geração de pagamentos elegíveis concluída.', { processed: results.length });
    onStatus('PAGAMENTOS — ' + results.length + ' pagamento(s) elegível(is) processado(s).');
    return { results, processed: results.length };
  }

  async function waitForApprovalGroupInfo(source, groupValue, signal) {
    let info = null;
    const available = await waitForCondition(() => {
      info = getCommissionApprovalRowInfo(source, groupValue);
      return !!info;
    }, 10000, 250, signal);
    if (!available || !info) throw new Error('Grupo ' + groupValue + ': a tabela principal não ficou disponível para aprovação.');
    return info;
  }

  async function selectCommissionGroupForApproval(source, groupValue, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    const existing = getCommissionApprovalRowInfo(source, groupValue);
    if (existing && existing.found && existing.selected) return existing;

    for (let attempt = 1; attempt <= 3; attempt++) {
      throwIfAborted(signal);
      const info = getCommissionApprovalRowInfo(source, groupValue);
      if (!info || !info.found || !info.selectCell) {
        throw new Error('Grupo ' + groupValue + ': a linha deixou de estar disponível durante a seleção.');
      }

      onStatus('Selecionar grupo ' + groupValue + ' para aprovação: acionando (tentativa ' + attempt + '/3)...');
      emitDiagnostic(onLog, 'APPROVAL_ROW_GESTURE', 'Enviando gesto completo de seleção ao browse do Protheus.', {
        group: groupValue,
        attempt,
        target: describeActionTarget(info.selectCell)
      });

      const originalRow = info.row;
      if (!dispatchBrowseSelectionGesture(info.selectCell)) {
        emitDiagnostic(onLog, 'APPROVAL_ROW_GESTURE_FAIL', 'Não foi possível enviar o gesto de seleção ao browse.', { group: groupValue, attempt });
      } else {
        const confirmed = await waitForCondition(() => {
          if (originalRow && isTableRowSelected(originalRow)) return true;
          const current = getCommissionApprovalRowInfo(source, groupValue);
          return !!(current && current.found && current.selected);
        }, 1500, 50, signal);

        if (confirmed) {
          const selectedInfo = getCommissionApprovalRowInfo(source, groupValue);
          emitDiagnostic(onLog, 'APPROVAL_ROW_SELECTION_CONFIRMED', 'Seleção da linha confirmada pelo estado do browse.', {
            group: groupValue,
            attempt,
            rowClass: selectedInfo && selectedInfo.row ? String(selectedInfo.row.getAttribute && selectedInfo.row.getAttribute('class') || selectedInfo.row.className || '') : ''
          });
          return selectedInfo || info;
        }
      }

      emitDiagnostic(onLog, 'APPROVAL_ROW_SELECTION_RETRY', 'O browse não marcou a linha como selecionada; preparando nova tentativa.', { group: groupValue, attempt });
      if (attempt < 3) await abortableSleep(250, signal);
    }

    throw new Error('Grupo ' + groupValue + ': o browse do Protheus não marcou a linha como selecionada após o gesto de mouse.');
  }

  async function approveCommissionGroup(source, groupValue, beforeInfo, context) {
    const onStatus = context.onStatus;
    const onLog = context.onLog;
    const signal = context.signal;
    throwIfAborted(signal);

    if (findApprovalLotTable(source)) {
      throw new Error('Grupo ' + groupValue + ': já existe uma janela de Encerramento de lotes aberta antes da seleção.');
    }

    onStatus('APROVAÇÃO — Grupo ' + groupValue + ': selecionando R$ ' + formatCentsBR(beforeInfo.openCents) + ' em aberto...');
    await selectCommissionGroupForApproval(source, groupValue, { onStatus, onLog, signal });
    emitDiagnostic(onLog, 'APPROVAL_ROW_SELECTED', 'Linha do grupo selecionada para aprovação.', {
      group: groupValue,
      openCents: beforeInfo.openCents
    });

    onStatus('APROVAÇÃO — Grupo ' + groupValue + ': abrindo Encerramento de lotes...');
    if (!await performConfirmedClick(source, {
      label: 'Aprovar — grupo ' + groupValue,
      findTarget: findCommissionApproveButton,
      isSuccess: (currentDoc) => !!findApprovalLotTable(currentDoc),
      onStatus,
      onLog,
      signal
    })) throw new Error('Grupo ' + groupValue + ': o botão Aprovar foi acionado, mas a janela de Encerramento de lotes não abriu.');

    const lotRows = getApprovalLotRows(source);
    if (!lotRows.length) throw new Error('Grupo ' + groupValue + ': nenhum lote apareceu na janela de aprovação.');
    emitDiagnostic(onLog, 'APPROVAL_LOTS_FOUND', 'Lotes encontrados na janela de aprovação.', {
      group: groupValue,
      lots: lotRows.length,
      expectedQuantity: beforeInfo.quantity
    });

    onStatus('APROVAÇÃO — Grupo ' + groupValue + ': marcando todos os ' + lotRows.length + ' lote(s)...');
    const selection = await markAllApprovalLots(source, { onLog, signal, pollMs: 100, timeoutMs: 3000 });
    const uncheckedAfter = getUncheckedApprovalLotCheckboxes(source);
    if (uncheckedAfter.length) throw new Error('Grupo ' + groupValue + ': ainda existem ' + uncheckedAfter.length + ' lote(s) desmarcado(s).');
    emitDiagnostic(onLog, 'APPROVAL_SELECTION_CONFIRMED', 'Todos os lotes ficaram marcados.', {
      group: groupValue,
      total: selection.total,
      selected: selection.selected
    });

    onStatus('APROVAÇÃO — Grupo ' + groupValue + ': confirmando ' + selection.total + ' lote(s)...');
    if (!await performConfirmedClick(source, {
      label: 'Confirmar aprovação — grupo ' + groupValue,
      findTarget: findApprovalConfirmButton,
      isSuccess: (currentDoc) => !findApprovalLotTable(currentDoc),
      maxAttempts: 1,
      effectTimeoutMs: 15000,
      effectPollMs: 250,
      retryDelayMs: 0,
      onStatus,
      onLog,
      signal
    })) throw new Error('Grupo ' + groupValue + ': o Protheus não confirmou o fechamento da janela após Confirmar.');

    emitDiagnostic(onLog, 'APPROVAL_CONFIRM', 'Confirmação de aprovação enviada; aguardando reflexo financeiro.', {
      group: groupValue,
      before: {
        openCents: beforeInfo.openCents,
        approvedCents: beforeInfo.approvedCents,
        sentPaymentCents: beforeInfo.sentPaymentCents
      }
    });

    onStatus('APROVAÇÃO — Grupo ' + groupValue + ': aguardando atualização dos valores...');
    const financialResult = await waitForApprovalFinancialUpdate(source, groupValue, beforeInfo, {
      onStatus,
      onLog,
      signal,
      timeoutMs: APPROVAL_UPDATE_TIMEOUT_MS,
      pollMs: 500
    });
    const afterInfo = financialResult.afterInfo;

    if (!financialResult.updated) {
      const observed = afterInfo && afterInfo.found ? {
        openCents: afterInfo.openCents,
        approvedCents: afterInfo.approvedCents,
        sentPaymentCents: afterInfo.sentPaymentCents
      } : null;
      emitDiagnostic(onLog, 'APPROVAL_VALIDATION_ERROR', 'Os valores não refletiram a aprovação esperada.', {
        group: groupValue,
        observed
      });
      throw new Error('Grupo ' + groupValue + ': a aprovação foi confirmada, mas Vl.Aberto/Vl.Aprovado/Vl.Env.Pagto não atualizaram como esperado.');
    }

    emitDiagnostic(onLog, 'APPROVAL_COMPLETE', 'Aprovação do grupo confirmada pelos valores da tabela.', {
      group: groupValue,
      beforeOpenCents: beforeInfo.openCents,
      afterOpenCents: afterInfo.openCents,
      approvedCents: afterInfo.approvedCents,
      sentPaymentCents: afterInfo.sentPaymentCents
    });
    onStatus('APROVAÇÃO — Grupo ' + groupValue + ': concluído.');
    return { ok: true, after: afterInfo, lots: selection.total };
  }

  async function runCommissionApprovals(source, options) {
    const onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    const onLog = options && typeof options.onLog === 'function' ? options.onLog : function () {};
    const signal = options && options.signal;

    onStatus('APROVAÇÃO — analisando valores em aberto...');
    const tableReady = await waitForCondition(() => !!findCommissionMainTable(source), 10000, 250, signal);
    if (!tableReady) throw new Error('A tabela de comissões não ficou disponível para iniciar as aprovações.');

    const initialPending = getPendingCommissionApprovalGroups(source, COMMISSION_GROUP_VALUES);
    emitDiagnostic(onLog, 'APPROVAL_SCAN', 'Varredura inicial de grupos com Vl.Aberto.', {
      pending: initialPending.map((item) => ({ group: item.group, openCents: item.openCents }))
    });

    const results = await processCommissionApprovalSequence(COMMISSION_GROUP_VALUES, {
      onGroupStart: async (groupValue, index, total) => {
        throwIfAborted(signal);
        onStatus('APROVAÇÃO — Grupo ' + groupValue + ' (' + (index + 1) + '/' + total + '): verificando Vl.Aberto...');
      },
      readGroup: async (groupValue) => waitForApprovalGroupInfo(source, groupValue, signal),
      onSkip: async (groupValue, info) => {
        const found = !!(info && info.found);
        emitDiagnostic(onLog, 'APPROVAL_SKIP', found ? 'Grupo sem valor em aberto; aprovação ignorada.' : 'Grupo não possui linha/lote na tabela; aprovação ignorada.', {
          group: groupValue,
          found,
          openCents: info && Number.isFinite(Number(info.openCents)) ? Number(info.openCents) : 0
        });
      },
      approveGroup: async (groupValue, info) => {
        emitDiagnostic(onLog, 'APPROVAL_CANDIDATE', 'Grupo elegível para aprovação.', {
          group: groupValue,
          openCents: info.openCents,
          quantity: info.quantity
        });
        return approveCommissionGroup(source, groupValue, info, { onStatus, onLog, signal });
      }
    });

    const finalPending = getPendingCommissionApprovalGroups(source, COMMISSION_GROUP_VALUES);
    if (finalPending.length) {
      emitDiagnostic(onLog, 'APPROVAL_FINAL_CHECK_FAIL', 'Ainda existem grupos com Vl.Aberto após a sequência.', {
        pending: finalPending.map((item) => ({ group: item.group, openCents: item.openCents }))
      });
      throw new Error('A aprovação terminou com ' + finalPending.length + ' grupo(s) ainda possuindo Vl.Aberto.');
    }

    const approved = results.filter((item) => item.approved).length;
    const skipped = results.filter((item) => item.skipped).length;
    emitDiagnostic(onLog, 'APPROVAL_SEQUENCE_COMPLETE', 'Sequência de aprovação concluída.', { approved, skipped });
    return { results, approved, skipped };
  }

  async function runEmissaoComissoes(doc, options) {
    options = options || {};
    const source = doc || document;
    const onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    const onLog = options && typeof options.onLog === 'function' ? options.onLog : function () {};
    const signal = options && options.signal;
    throwIfAborted(signal);

    if (options && typeof options.ensureBackgroundProtection === 'function') {
      onStatus('Preparando execução segura em segundo plano...');
      emitDiagnostic(onLog, 'BACKGROUND', 'Solicitando proteção de segundo plano antes da primeira ação.');
      await options.ensureBackgroundProtection();
      emitDiagnostic(onLog, 'BACKGROUND', 'Proteção de segundo plano confirmada antes da primeira ação.');
    }

    const skipLotGeneration = shouldSkipLotGeneration(options);
    const skipLotApproval = shouldSkipLotApproval(options);
    const skipPayments = shouldSkipPayments(options);

    if (requiresCommissionPanel(options)) {
      onStatus('Preparando a etapa de lotes no Painel Comissões a Pagar...');

      if (!isCommissionPanelReady(source)) {
        const calculationTab = findCommissionCalculationTab(source);
        if (calculationTab) {
          emitDiagnostic(onLog, 'SMART_PHASE_NAVIGATION', 'A rotina estava em outra aba; retornando para Calendário/Cálculo de Comissão.', {
            target: describeActionTarget(calculationTab)
          });
          dispatchWaButtonGesture(calculationTab);
          await waitForCondition(() => isCommissionPanelReady(source), 5000, 150, signal);
        }
      }

      if (!isCommissionPanelReady(source)) {
        if (!await performConfirmedClick(source, {
          label: 'Painel Comissões a Pagar',
          findTarget: findPainelComissoesPagar,
          isSuccess: isCommissionPanelReady,
          onStatus, onLog, signal
        })) throw new Error('Painel Comissões a Pagar foi acionado, mas o Protheus não confirmou a abertura da tela.');
      } else {
        emitDiagnostic(onLog, 'SMART_PHASE_READY', 'Painel de comissões já está pronto para a etapa necessária.');
      }
    } else {
      emitDiagnostic(onLog, 'SMART_PHASE_ENTRY', 'Geração e aprovação foram puladas; a rotina não exigirá o Painel Comissões a Pagar antes dos pagamentos.');
    }

    let results = [];
    let generatedCount = 0;
    let skippedCount = 0;

    if (skipLotGeneration) {
      onStatus(skipLotApproval
        ? (skipPayments
          ? 'Geração e aprovação puladas. Gera Pagto e Excel serão ignorados; envio de extratos seguirá no final...'
          : 'Geração e aprovação puladas. Indo direto para os pagamentos...')
        : 'Geração de lotes pulada. Indo direto para a aprovação...');
      emitDiagnostic(onLog, 'GENERATION_SKIP_REQUESTED', 'Usuário optou por pular a geração de lotes e iniciar diretamente a aprovação.');
    } else {
      const dates = calculateCommissionDates(new Date());
      emitDiagnostic(onLog, 'DATES', 'Datas calculadas para toda a sequência.', {
        baixaDe: formatDateBR(dates.baixaDe),
        baixaAte: formatDateBR(dates.baixaAte),
        dataPagto: formatDateBR(dates.dataPagto),
        groups: COMMISSION_GROUP_VALUES.slice()
      });

      results = await processCommissionGroupSequence(COMMISSION_GROUP_VALUES, {
        onGroupStart: async (groupValue, index, total) => {
          throwIfAborted(signal);
          onStatus('Grupo ' + groupValue + ' (' + (index + 1) + '/' + total + '): verificando se já possui lote gerado...');
          emitDiagnostic(onLog, 'GROUP_START', 'Iniciando verificação do grupo.', { group: groupValue, index: index + 1, total });
        },
        checkGroup: async (groupValue, index, total) => {
          emitDiagnostic(onLog, 'CHECK', 'Verificando lote pré-existente.', { group: groupValue, index: index + 1, total });
          const existingLot = await waitForElement(
            source,
            (currentDoc) => getExistingCommissionLotInfo(currentDoc, groupValue),
            POLL_INTERVAL_MS,
            signal
          );
          emitDiagnostic(onLog, 'CHECK_RESULT', 'Resultado da verificação de lote pré-existente.', Object.assign({ group: groupValue, index: index + 1, total }, existingLot));
          return existingLot;
        },
        onSkip: async (groupValue, existingLot, index, total) => {
          onStatus('Grupo ' + groupValue + ' (' + (index + 1) + '/' + total + '): já possui ' + existingLot.quantity + ' lote(s). Pulando...');
          emitDiagnostic(onLog, 'GROUP_SKIP', 'Grupo já possui lote. Geração ignorada.', { group: groupValue, quantity: existingLot.quantity, index: index + 1, total });
        },
        generateGroup: async (groupValue, index, total) => {
          onStatus('Grupo ' + groupValue + ' (' + (index + 1) + '/' + total + '): sem lote. Iniciando geração...');
          emitDiagnostic(onLog, 'GROUP_GENERATE', 'Grupo sem lote. Iniciando geração.', { group: groupValue, index: index + 1, total });
          const result = await generateCommissionGroup(source, groupValue, dates, { onStatus, onLog, signal, onTrustedKey: options.onTrustedKey });
          const verifiedLot = await waitForGeneratedCommissionLot(source, groupValue, { onStatus, onLog, signal });
          if (verifiedLot) {
            emitDiagnostic(onLog, 'GROUP_COMPLETE', 'Geração do grupo concluída e confirmada na tabela.', {
              group: groupValue,
              quantity: verifiedLot.quantity,
              index: index + 1,
              total
            });
          } else {
            emitDiagnostic(onLog, 'GROUP_COMPLETE_NO_LOT', 'Processamento do grupo terminou sem linha de lote visível; rotina continuará.', {
              group: groupValue,
              index: index + 1,
              total
            });
          }
          return Object.assign({}, result || {}, {
            verifiedQuantity: verifiedLot ? verifiedLot.quantity : 0,
            noLotAfterProcessing: !verifiedLot
          });
        }
      });

      generatedCount = results.filter((item) => !item.skipped).length;
      skippedCount = results.filter((item) => item.skipped).length;
      onStatus('Sequência concluída: ' + generatedCount + ' grupo(s) processado(s) e ' + skippedCount + ' já existente(s).');
      emitDiagnostic(onLog, 'SEQUENCE_COMPLETE', 'Sequência de grupos concluída.', {
        total: results.length,
        generated: generatedCount,
        skipped: skippedCount,
        groups: results
      });
    }

    let approval = { results: [], approved: 0, skipped: 0 };
    if (skipLotApproval) {
      onStatus(skipPayments
        ? 'Aprovação de lotes pulada. Gera Pagto e Excel serão ignorados; envio de extratos seguirá no final...'
        : 'Aprovação de lotes pulada. Indo direto para os pagamentos...');
      emitDiagnostic(onLog, 'APPROVAL_SKIP_REQUESTED', 'Usuário optou por pular a aprovação dos lotes e iniciar a etapa de pagamentos.');
    } else {
      approval = await runCommissionApprovals(source, { onStatus, onLog, signal });
    }

    let payments = { results: [], processed: 0 };
    let excelSync = null;
    let emailDispatch = { results: [], sent: 0 };
    let finalDetail = CONTINUATION_MESSAGE;

    if (skipPayments) {
      onStatus('Gera Pagto e atualização do Excel pulados. Indo direto ao envio dos extratos por e-mail...');
      emitDiagnostic(onLog, 'PAYMENT_SKIP_REQUESTED', 'Usuário optou por pular Gera Pagto; a atualização do Excel também será ignorada, mas o envio de extratos continuará como etapa separada.');
      finalDetail = 'Rotina concluída. Gera Pagto e atualização do Excel foram pulados; o envio de extratos por e-mail foi executado separadamente.';
    } else {
      payments = await runExternalCommissionPayments(source, { onStatus, onLog, signal });
      try {
        excelSync = await runInternalCommissionExcelExport(source, {
          onStatus,
          onLog,
          signal,
          onExport: options.onExcelSync
        });
      } catch (error) {
        const message = error && error.message ? error.message : 'falha desconhecida';
        emitDiagnostic(onLog, 'EXCEL_SYNC_FAIL', 'Pagamentos concluídos, mas a atualização do Excel falhou.', { message });
        throw new Error('Pagamentos concluídos, mas a atualização do Excel falhou: ' + message);
      }
    }

    try {
      emailDispatch = await runPaymentExtractEmails(source, { onStatus, onLog, signal, onTrustedClick: options.onTrustedClick });
    } catch (error) {
      const message = error && error.message ? error.message : 'falha desconhecida';
      emitDiagnostic(onLog, 'EMAIL_SEQUENCE_FAIL', skipPayments ? 'Gera Pagto/Excel foram pulados, mas o envio dos extratos por e-mail falhou.' : 'Excel atualizado, mas o envio dos extratos por e-mail falhou.', { message });
      throw new Error((skipPayments ? 'Gera Pagto e Excel foram pulados, mas o envio dos extratos por e-mail falhou: ' : 'Excel atualizado, mas o envio dos extratos por e-mail falhou: ') + message);
    }

    onStatus(skipPayments
      ? 'Rotina concluída: envio de extratos por e-mail processado (Gera Pagto e Excel pulados).'
      : 'Rotina concluída: pagamentos, Excel e extratos por e-mail processados.');

    if (options && typeof options.onContinuePoint === 'function') {
      options.onContinuePoint(finalDetail);
    }

    return {
      ok: true,
      detail: finalDetail,
      groups: results,
      generated: generatedCount,
      skipped: skippedCount,
      approvals: approval.results,
      approved: approval.approved,
      approvalSkipped: approval.skipped,
      generationSkipped: skipLotGeneration,
      lotApprovalSkipped: skipLotApproval,
      paymentSkipped: skipPayments,
      excelSkipped: skipPayments,
      paymentEmailSkipped: false,
      payments: payments.results,
      paymentsProcessed: payments.processed,
      excelSync,
      paymentEmails: emailDispatch.results,
      paymentEmailsSent: emailDispatch.sent
    };
  }

  return {
    POLL_INTERVAL_MS,
    INTENSIVE_POLL_INTERVAL_MS,
    STATE_WATCH_FALLBACK_MS,
    POST_UPDATE_DELAY_MS,
    POST_PROCESSING_SAFETY_TIMEOUT_MS,
    ACTION_EFFECT_TIMEOUT_MS,
    ACTION_EFFECT_POLL_MS,
    ACTION_RETRY_DELAY_MS,
    ACTION_MAX_ATTEMPTS,
    POST_GENERATION_VERIFY_TIMEOUT_MS,
    APPROVAL_UPDATE_TIMEOUT_MS,
    VENDOR_PAYMENT_UPDATE_TIMEOUT_MS,
    PAYMENT_EMAIL_SEND_TIMEOUT_MS,
    PAYMENT_EMAIL_UPDATE_TIMEOUT_MS,
    PAYMENT_EMAIL_POST_REFRESH_DELAY_MS,
    STATE_WATCHDOG_STALL_MS,
    STATE_WATCHDOG_RECHECK_MS,
    STATE_WATCHDOG_MAX_RECOVERIES,
    ACTION_SUCCESS_STABILITY_MS,
    SOOMAR_STEP_DELAY_DEFAULT_MS,
    SOOMAR_STEP_DELAY_MIN_MS,
    SOOMAR_STEP_DELAY_MAX_MS,
    TARGET_VENDOR_PAYMENT_GROUPS,
    TARGET_EXTERNAL_VENDOR_COMMISSION,
    INTERNAL_COMMISSION_EXPORT_GROUPS,
    INTERNAL_COMMISSION_EXCEL_REPLICATIONS,
    CONTINUATION_MESSAGE,
    PROCESSING_WINDOW_TEXT,
    LOG_WINDOW_TEXT,
    UPDATING_WINDOW_TEXT,
    COMMISSION_GROUP_VALUES,
    normalizeText,
    normalizeSoomarStepDelayMs,
    matchesAnyText,
    getMenuDefinition,
    resolveProtheusEnvironment,
    getRoutineDefinitions,
    getMonthlyStatementPreviousPeriod,
    findMonthlyStatementModuleToggle,
    findMonthlyStatementSearchControl,
    getMonthlyStatementSearchButton,
    findMonthlyStatementModuleItem,
    findMonthlyStatementReportOption,
    findMonthlyStatementReportActions,
    findMonthlyStatementParametersMenuItem,
    findMonthlyStatementParametersDialog,
    getMonthlyStatementParametersFields,
    findMonthlyStatementParametersOkButton,
    findMonthlyStatementPrintButton,
    makeMonthlyStatementSpoolName,
    findMonthlyStatementSpoolControl,
    setMonthlyStatementSpoolName,
    findMonthlyStatementPrintConfirmationYes,
    findMonthlyStatementOutputPrintButton,
    isMonthlyStatementPdfPrinter,
    findMonthlyStatementPrinterSelect,
    selectMonthlyStatementPdfPrinter,
    finalizeMonthlyStatementPrintDialog,
    prepareMonthlyBankStatementParameters,
    confirmAndPrintMonthlyBankStatement,
    clickMonthlyStatementStep,
    classifyInvoicePdf,
    invoiceNeedsVisual,
    invoiceGrossAmount,
    invoicePartyHeadingOnly,
    mergeInvoiceVisual,
    validateSantanderCorReport,
    validateSantanderAdmReport,
    planSantanderCorSettlementBatch,
    planSantanderCorManualSettlementBatch,
    getSantanderBankDefaultModels,
    getSantanderAdmDefaultModels,
    normalizeSantanderBankHistory,
    validateSantanderBankModels,
    validateSantanderBankStatement,
    correlateSantanderBankStatement,
    getSantanderCorCommissionRows,
    formatSantanderCorCommissionsForTeams,
    getSantanderReceivablesMutuoDefaultModel,
    validateSantanderReceivablesMutuoModel,
    planSantanderReceivablesMutuoDraft,
    inspectSantanderReceivablesIncludeForm,
    findSantanderReceivablesIncludeDialog,
    findSantanderReceivablesMutuoField,
    getSantanderReceivablesMutuoDraftDifferences,
    prepareSantanderReceivablesMutuoDraft,
    saveSantanderReceivablesMutuoDraft,
    closeSantanderReceivablesInclude,
    findSantanderReceivablesMutuoExactMatches,
    settleSantanderReceivablesMutuo,
    extractSantanderCorMutuoReceipts,
    findSantanderReceivablesOption,
    findSantanderReceivablesBrowseButton,
    findSantanderReceivablesGrid,
    isSantanderReceivablesBrowseEmpty,
    getSantanderReceivablesNavigationReadiness,
    isSantanderReceivablesEmptyFilterState,
    isSantanderReceivablesFilterApplied,
    findSantanderReceivablesFilterButton,
    getSantanderReceivablesFilterRules,
    readSantanderReceivablesGridPage,
    collectSantanderReceivablesGridRecords,
    correlateSantanderCorMutuoReceipts,
    canFinalizeSantanderReceivablesWithoutDtBaixa,
    runSantanderReceivablesNavigation,
    runSantanderPayablesReturnHome,
    openSantanderReceivablesInclude,
    runSantanderReceivablesReturnHome,
    normalizeSantanderCorName,
    scoreSantanderCorName,
    correlateSantanderCorPayments,
    normalizeSoomarHistory,
    getSoomarPeriodInfo,
    extractJorgeReimbursementFromPdfBase64,
    buildJorgeReimbursementPreview,
    extractIssGuideNumberFromText,
    getIssCorretoraCompetenceFromFileName,
    getIssCorretoraConferenceFields,
    getIssCorretoraCsvFilePeriod,
    getIssCorretoraCsvFileNames,
    parseIssCorretoraCsvRecords,
    analyzeIssCorretoraCsvSources,
    extractIssGuideNumberFromDamspBarcode,
    extractIssGuideTotalCentsFromDamspBarcode,
    extractIssGuideTotalCentsFromText,
    extractIssGuideFromPdfBase64,
    findSoomarExpenseMapping,
    buildSoomarExpensePreview,
    findSoomarEntryOpenButton,
    findSoomarParametersDialog,
    findSoomarParameterCodeControl,
    findSoomarParameterConfirmButton,
    getSoomarParameterEditable,
    readSoomarParameterCode,
    setSoomarParameterCode,
    fillSoomarParameterCodeReliably,
    runSoomarEntryPreparation,
    findIssCorretoraAccountsPayableOption,
    findSantanderBankMovementOption,
    getSantanderBankMovementReadiness,
    runSantanderBankMovementNavigation,
    runSantanderBankReturnHome,
    parseSantanderProtheusBaseDate,
    findSantanderProtheusBaseDateButton,
    readSantanderProtheusBaseDate,
    findSantanderProtheusBaseDateDialog,
    findSantanderProtheusBaseDateField,
    findSantanderProtheusBaseDateConfirm,
    ensureSantanderProtheusBaseDate,
    findSantanderBankGrid,
    findSantanderBankFilterButton,
    isSantanderBankBrowseEmpty,
    isSantanderBankEmptyFilterState,
    isSantanderBankFilterApplied,
    getSantanderBankFilterRules,
    readSantanderBankGridPage,
    collectSantanderBankGridRecords,
    correlateSantanderBankWithProtheus,
    getSantanderBankFeePlan,
    findSantanderBankPayForm,
    findSantanderBankPayField,
    findSantanderBankPayLauncher,
    readSantanderBankPayForm,
    getSantanderBankPayMismatches,
    isSantanderBankPayEmpty,
    openSantanderBankPayForm,
    saveSantanderBankFee,
    finishSantanderBankFees,
    getSantanderBankFirstDraftPlan,
    verifySantanderBankFirstDraft,
    findSantanderBankTransferDialog,
    findSantanderBankTransferMenuItem,
    findSantanderBankOtherActionsButton,
    findSantanderBankDraftField,
    getSantanderBankDraftValues,
    prepareSantanderBankFirstDraft,
    isSantanderBankDocumentDateConsistent,
    getSantanderBankDraftMismatches,
    findSantanderBankTransferOkButton,
    findSantanderBankTransferCancelButton,
    hasSantanderBankBlockingAlert,
    isSantanderBankTransferFormEmpty,
    finishSantanderBankMovement,
    confirmSantanderBankFirstDraft,
    findIssCorretoraUpdatesButton,
    runInvoicePurchaseOrderNavigation,
    scanInvoicePurchaseOrders,
    invoicePurchaseRecentMatches,
    prepareInvoicePurchaseOrder,
    invoiceDraftVerify,
    saveInvoicePurchaseOrder,
    closeInvoicePurchaseOrderBrowse,
    openInvoiceEntryDocument,
    invoiceHomeReady,
    invoiceEntryReady,
    invoiceRecentRules,
    invoiceEntryFilterApplied,
    scanInvoiceEntryDocuments,
    resolveInvoiceEntryDuplicate,
    invoiceEntryHistoricalNumber,
    invoiceEntryExistNFDialog,
    recoverInvoiceEntryHistoricalNumber,
    beginInvoiceEntryDocument,
    fillInvoiceEntryHeader,
    completeInvoiceEntryDraft,
    saveInvoiceEntryDocument,
    attachInvoiceEntryPdf,
    invoiceAttachmentScanReusable,
    invoiceAttachmentUploadState,
    invoicePurchaseBlankDraft,
    invoiceEntryBlankDraft,
    closeInvoiceEntryBatchBrowse,
    invoiceEntryBrowseExposed,
    waitInvoiceBatchBrowse,
    waitInvoicePurchaseBatchDate,
    invoicePaymentLineValid,
    invoiceEntryF6State,
    prepareInvoicePurchaseGroup,
    invoiceDraftVerifyGroup,
    invoiceFindNewPurchaseGroup,
    invoicePurchaseOrderReady,
    invoicePurchaseOrderFilterApplied,
    runIssCorretoraAccountsPayableNavigation,
    findIssCorretoraAccountsPayableMarker,
    findIssCorretoraAccountsPayableGrid,
    findIssCorretoraFilterButton,
    getIssCorretoraAccountsPayableReadiness,
    waitForIssCorretoraAccountsPayableReady,
    findIssCorretoraRemoveAppliedFiltersButton,
    findIssFilterNameControl,
    normalizeIssFilterTextValue,
    isIssFilterTokenSequenceValid,
    armIssClickValidation,
    armIssInputEventGuard,
    dispatchIssFilterTextControl,
    confirmIssSettlementBank,
    assertIssSettlementForm,
    dispatchIssFilterDateControl,
    findIssFilterFieldControl,
    findIssFilterOperatorControl,
    findIssFilterExpressionControl,
    setIssFilterComboboxByText,
    readIssFilterComboboxText,
    formatIssDayTenOfCurrentMonth,
    formatIssFilterConditionCaption,
    activateIssFilterManagerCreateButton,
    shouldProceedAfterIssFilterSelectionClick,
    activateIssSavedFilterCheckbox,
    getIssTrustedClickAnchor,
    findIssFilterLogicalConnectorButton,
    countIssFilterButtonsByCaption,
    parseIssProtheusCurrencyCents,
    parseIssProtheusGridMatrix,
    getIssProtheusPageFingerprint,
    armIssGridPageClickValidation,
    buildIssProtheusRecordsSummary,
    buildIssProtheusSummarySections,
    findBestIssSubset,
    reconcileIssMunicipalWithProtheus,
    applyIssSubsetSelection,
    getIssRunDisplayOptions,
    chooseIssReadyControl,
    isIssSettlementMenuItemSelected,
    openSantanderReceivablesSettlementMenu,
    openIssSettlementMenu,
    assertIssPreappliedFilter,
    chooseFirstIssSettlementRecord,
    planIssSettlementBatch,
    runIssSettlementBatch,
    isIssSettlementConfirmed,
    isIssSettlementGridReady,
    readIssSettlementFieldValue,
    getIssSettlementIdentityDifferences,
    getSantanderCorSettlementAdjustment,
    verifySantanderCorSettlementAdjustment,
    parseSantanderSettlementFieldCents,
    runIssSingleSettlement,
    settleFirstIssRecordInProtheus: settleIssRecordInProtheus,
    settleIssRecordInProtheus,
    selectAdmSettlementTitle,
    findIssProtheusGrid,
    readIssProtheusGridPage,
    findIssGridNavigationButton,
    assertIssGridUnblocked,
    collectIssProtheusGridRecords,
    findIssFilterBanner,
    isIssGridFilteredByRules,
    getSantanderCorFilterRules,
    runIssCorretoraDynamicFilter,
    findSoomarUpdatesButton,
    findSoomarUpdatesOption,
    isSoomarUpdatesMenuReady,
    findSoomarExpenseEntryOption,
    findSoomarCollaboratorCodeControl,
    getSoomarCollaboratorEditable,
    readSoomarCollaboratorCode,
    setSoomarCollaboratorCode,
    fillSoomarCollaboratorCodeReliably,
    runSoomarPostParameterNavigation,
    formatSoomarExpenseMoneyInput,
    buildSoomarFirstExpenseCellPlan,
    normalizeReimbursementCollaborators, getReimbursementDefaultCollaborators, normalizeReimbursementExpenseTypes, getReimbursementDefaultExpenseTypes, buildManualReimbursementBatch, reimbursementReceiptFromDate, parseManualReimbursementMoney, buildManualReimbursementPreview,
    formatSoomarGridItem,
    getSoomarGridRowItem,
    isSoomarExpectedGridRow,
    findSoomarExpenseGrid,
    findSoomarGridCell,
    getSoomarGridCellText,
    findSoomarNamedGridControl,
    shouldUseSoomarCodeKeyboardFallback,
    typeSoomarCodeWithTrustedKeys,
    findSoomarGridCellEditor,
    getSoomarGridEditorInputValue,
    waitForSoomarGridCellEditor,
    dispatchSoomarGridCellEditGesture,
    setSoomarGridEditableValue,
    isSoomarGridCellCommitted,
    fillSoomarGridCell,
    runSoomarFirstExpenseRow,
    runSoomarExpenseRows,
    validateManualReimbursementGrid, readManualReimbursementGrid, runManualReimbursementSave, openManualReimbursementNext, readManualReimbursementBrowse, manualReimbursementSelectionValid, captureManualReimbursementBrowse, findManualReimbursementAnexos, openManualReimbursementAttachments, openManualReimbursementFromBrowse, closeManualReimbursementBrowse, manualApprovalBrowse, manualApprovalRecordMatches, manualApprovalSelectionReady,
    normalizeSoomarApprovalDate,
    classifySoomarApprovalContext,
    getSoomarApprovalContext,
    findSoomarFinalConfirmButton,
    findSoomarFinalYesButton,
    findSoomarPostSubmitCloseButton,
    findSoomarEntryWindowCloseButton,
    findSoomarDepartmentApprovalOption,
    findSoomarApprovalBottomButton,
    findSoomarApprovalAnalyzeButton,
    findSoomarApprovalDialog,
    findSoomarApprovalBrowse,
    getSoomarApprovalRowInfo,
    getSoomarApprovalRowsFromBrowse,
    getSoomarApprovalRows,
    waitForSoomarApprovalRows,
    isSoomarApprovalCheckboxChecked,
    didSoomarApprovalCheckboxToggle,
    validateSoomarApprovalRows,
    runSoomarApprovalSelection, finalizeManualSoomarApproval,
    runSoomarSubmissionAndApprovalSelection,
    collectRoots,
    getElementTextData,
    findElementByText,
    parseProtheusNumber,
    parseProtheusMoneyToCents,
    getCommissionApprovalRowInfo,
    getPendingCommissionApprovalGroups,
    getBrowseSelectionActionTarget,
    dispatchBrowseSelectionGesture,
    findCommissionApproveButton,
    findApprovalLotTable,
    getUncheckedApprovalLotCheckboxes,
    findApprovalMarkAllButton,
    markAllApprovalLots,
    findApprovalConfirmButton,
    findApprovalProcessingDialog,
    findApprovalProcessingConfirmButton,
    waitForApprovalFinancialUpdate,
    isCommissionApprovalTransitionComplete,
    processCommissionApprovalSequence,
    getExistingCommissionLotInfo,
    processCommissionGroupSequence,
    findPainelComissoesPagar,
    findProtheusButtonByCaption,
    describeActionTarget,
    findLoteManualButton,
    isCommissionPanelReady,
    findAvancarButton,
    getRenderedText,
    isElementActive,
    isElementStateActive,
    findActiveTextMarker,
    findTextMarkerAnyState,
    findBestTextMarker,
    findProcessingWindowMarker,
    findCommissionLogMarker,
    findUpdatingListMarker,
    nodeContainsText,
    nodeContainsRenderedText,
    findScopedButtonByText,
    findLogCancelButton,
    createElementStateWatcher,
    findCompletedActiveCycle,
    monitorCommissionProcessing,
    findCalculateNowMarker,
    findFinalizarButton,
    findGrpComissaoControl,
    isExactGrpComissaoControl,
    isControlLocked,
    isExactCommissionDateControl,
    findCommissionDateControl,
    calculateCommissionDates,
    formatDateBR,
    formatDateISO,
    setCommissionDateControlValue,
    readCommissionDateControlValue,
    fillCommissionDateReliably,
    getNativeActionTarget,
    clickElement,
    dispatchWaButtonGesture,
    waitForCondition,
    waitForStableCondition,
    waitForConditionWithStateWatchdog,
    VERIFIED_ACTION_RETRY_POLICIES,
    performVerifiedAction,
    performConfirmedClick,
    makeAbortError,
    throwIfAborted,
    abortableSleep,
    waitForElement,
    setControlValue,
    readControlValue,
    fillGrpComissaoReliably,
    runFirstStep,
    generateCommissionGroup,
    waitForGeneratedCommissionLot,
    shouldSkipLotGeneration,
    shouldSkipLotApproval,
    shouldSkipPayments,
    requiresCommissionPanel,
    findCommissionCalculationTab,
    findResumoPorVendedorTab,
    findPaymentsTab,
    findVendorSummaryTable,
    getVendorPaymentRows,
    classifyInternalCommissionExportGroup,
    applyInternalCommissionExcelReplications,
    getInternalCommissionExportData,
    isEligibleVendorPaymentGroup,
    getPendingExternalCommissionPaymentRows,
    getVendorPaymentRowInfo,
    findGeneratePaymentButton,
    findPaymentDateControl,
    findPaymentFirstOkButton,
    findPaymentSecondOkButton,
    findPaymentYesButton,
    findPaymentProcessingMarker,
    classifyVendorPaymentStage,
    detectVendorPaymentStage,
    setPaymentDateControlValue,
    fillPaymentDateReliably,
    isVendorPaymentTransitionComplete,
    selectVendorPaymentRow,
    recoverVendorPaymentFromStage,
    waitForVendorPaymentUpdateWithWatchdog,
    waitForVendorPaymentUpdate,
    confirmVendorPaymentYes,
    payExternalCommissionVendor,
    runExternalCommissionPayments,
    runInternalCommissionExcelExport,
    isPaymentExtractEmailEmpty,
    findPaymentEmailTable,
    getPaymentEmailRows,
    makePaymentEmailIdentity,
    getPaymentEmailRowInfo,
    getPendingPaymentEmailRows,
    findPaymentEmailMenuButton,
    findPositionedExtractMenuItem,
    findPaymentEmailOkButton,
    findPaymentEmailCloseButton,
    selectPaymentEmailRow,
    sendPaymentExtractEmail,
    runPaymentExtractEmails,
    selectCommissionGroupForApproval,
    approveCommissionGroup,
    runCommissionApprovals,
    runEmissaoComissoes
  };
});
