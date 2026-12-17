const PROTHEUS_URLS = Object.freeze(['https://erp.positiva.com.br/*', 'https://erp-corretora.positiva.com.br/*']);
const DEBUGGER_VERSION = '1.3';
const CONTENT_VERSION = '7.3.1';
const REASSERT_INTERVAL_MS = 10000;
const protectionSessions = new Map();
let issFilePickerBusy=false;
async function handleIssFilesMessage(message,sender){
  if(sender?.frameId!==0||!sender.tab?.id||!String(sender.url||'').startsWith('https://erp-corretora.positiva.com.br/'))throw Error('Origem invalida para preparar arquivos do ISS Corretora.');
  const selecting=message.type==='pos-protheus-iss-files-select';
  const period=String(message.period||'');
  if(period&&!/^\d{4}(0[1-9]|1[0-2])$/.test(period))throw Error('Competencia invalida.');
  if(issFilePickerBusy)throw Error('Uma selecao de arquivos do ISS ja esta em andamento.');
  if(selecting){
    const tab=await chrome.tabs.get(sender.tab.id),win=await chrome.windows.get(tab.windowId);
    if(!tab.active||!win.focused)throw Error('Mantenha o Protheus em primeiro plano para selecionar os arquivos.');
    if(issFilePickerBusy)throw Error('Uma selecao de arquivos do ISS ja esta em andamento.');
    issFilePickerBusy=true;
  }
  try{
    return await new Promise(resolve=>chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',
      {action:selecting?'selectIssCorretoraFiles':'getIssCorretoraPreparation',environment:'COR',period},result=>{
        const error=chrome.runtime.lastError;
        resolve(error?{ok:false,error:error.message}:result||{ok:false,error:'Helper sem resposta.'});
      }));
  }finally{if(selecting)issFilePickerBusy=false;}
}

// Seleção e importação somente no frame principal da Corretora.
let jorgeFileBusy=false;
async function handleJorgeFileMessage(message,sender){
  if(sender?.frameId!==0||!sender.tab?.id||!String(sender.url||'').startsWith('https://erp-corretora.positiva.com.br/'))throw Error('Origem inválida para preparar o Plano Jorge.');
  const period=String(message.period||'');
  if(!/^\d{4}(0[1-9]|1[0-2])$/.test(period))throw Error('Competência inválida.');
  const selecting=message.type==='pos-protheus-jorge-file-select';
  if(jorgeFileBusy||issFilePickerBusy)throw Error('Já existe uma seleção de arquivo em andamento.');
  jorgeFileBusy=true;
  try{
    const tab=await chrome.tabs.get(sender.tab.id),win=await chrome.windows.get(tab.windowId);
    if(!tab.active||!win.focused)throw Error('Mantenha o Protheus em primeiro plano.');
    const payload={action:selecting?'selectJorgeReimbursementPdf':'importJorgeReimbursementPdf',environment:'COR',period};
    if(!selecting){if(typeof message.pdfBase64!=='string'||message.pdfBase64.length>960000||!message.pdfBase64)throw Error('PDF inválido ou acima do limite de 700 KB.');payload.pdfBase64=message.pdfBase64;}
    return await new Promise(resolve=>chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',payload,response=>{const error=chrome.runtime.lastError;resolve(error?{ok:false,error:error.message}:response||{ok:false,error:'Helper sem resposta.'});}));
  }finally{jorgeFileBusy=false;}
}

const cancelledRoutineTokens=new Map(),routineWork=new Map();
function validRoutineToken(token){return typeof token==='string'&&/^[a-f0-9-]{36}$/i.test(token);}
function assertRoutineLive(tabId,token){if(token!=null&&(!validRoutineToken(token)||cancelledRoutineTokens.get(tabId)?.has(token)))throw Error('ROTINA_CANCELADA: nenhuma nova acao enviada.');}
function withRoutineWork(tabId,token,action){
  assertRoutineLive(tabId,token);
  if(!token)return action();
  let pending=routineWork.get(tabId);if(!pending){pending=new Map();routineWork.set(tabId,pending);}
  let jobs=pending.get(token);if(!jobs){jobs=new Set();pending.set(token,jobs);}
  const work=Promise.resolve().then(()=>{assertRoutineLive(tabId,token);return action();});jobs.add(work);
  return work.finally(()=>{jobs.delete(work);if(!jobs.size)pending.delete(token);if(!pending.size&&routineWork.get(tabId)===pending)routineWork.delete(tabId);});
}
async function cancelRoutineWork(tabId,token){
  if(!Number.isInteger(tabId)||!validRoutineToken(token))throw Error('Cancelamento invalido.');
  let stopped=cancelledRoutineTokens.get(tabId);if(!stopped){stopped=new Set();cancelledRoutineTokens.set(tabId,stopped);}
  stopped.add(token);
  const jobs=[...(routineWork.get(tabId)?.get(token)||[])];
  await Promise.allSettled(jobs);
  const protection=await stopProtection(tabId);
  return {ok:true,drained:jobs.length,protection};
}
const recorderSessions = new Map();
// Alias mantido apenas para compatibilidade de diagnóstico/testes antigos; a UI agora usa o Gravador Geral.
const filterCaptureSessions = recorderSessions;
const RECORDER_MAX_NETWORK_EVENTS = 4000;
const RECORDER_MAX_TEXT = 30000;

function truncateCaptureText(value, maxLength) {
  const text = String(value == null ? '' : value);
  const limit = Math.max(100, Number(maxLength) || RECORDER_MAX_TEXT);
  return text.length > limit ? text.slice(0, limit) + `\n...[TRUNCATED ${text.length - limit} chars]` : text;
}

function sanitizeCaptureHeaders(headers) {
  const source = headers && typeof headers === 'object' ? headers : {};
  const result = {};
  const sensitive = /^(authorization|proxy-authorization|cookie|set-cookie|x-csrf-token|x-xsrf-token|x-auth-token|sec-websocket-protocol)$/i;
  for (const [name, value] of Object.entries(source)) {
    result[name] = sensitive.test(String(name || '')) ? '[REDACTED]' : truncateCaptureText(value, 2000);
  }
  return result;
}

function sanitizeCapturePayloadText(value) {
  let text = truncateCaptureText(value, RECORDER_MAX_TEXT);
  try {
    text = text
      .replace(/((?:password|passwd|senha|token|secret|authorization|api[_-]?key|session[_-]?key)\s*[=:]\s*)([^&\s,;}]+)/gi, '$1[REDACTED]')
      .replace(/(["'](?:password|passwd|senha|token|secret|authorization|api[_-]?key|session[_-]?key)["']\s*:\s*["'])([^"']*)(["'])/gi, '$1[REDACTED]$3');
  } catch (_) {}
  return text;
}

function sanitizeCaptureUrl(value) {
  const text = truncateCaptureText(value, 12000);
  try {
    const url = new URL(text);
    for (const name of Array.from(url.searchParams.keys())) {
      if (/password|passwd|senha|token|secret|authorization|api[_-]?key|session[_-]?key/i.test(name)) url.searchParams.set(name, '[REDACTED]');
    }
    return url.toString();
  } catch (_) {
    return sanitizeCapturePayloadText(text);
  }
}

function pushRecorderNetworkEvent(tabId, method, params) {
  const session = recorderSessions.get(tabId);
  if (!session || session.events.length >= RECORDER_MAX_NETWORK_EVENTS) {
    if (session && session.events.length >= RECORDER_MAX_NETWORK_EVENTS) session.truncated = true;
    return;
  }
  const p = params || {};
  let data = null;

  if (method === 'Network.requestWillBeSent') {
    const request = p.request || {};
    data = {
      requestId: String(p.requestId || ''),
      resourceType: String(p.type || ''),
      url: sanitizeCaptureUrl(request.url || ''),
      method: String(request.method || ''),
      headers: sanitizeCaptureHeaders(request.headers),
      postData: sanitizeCapturePayloadText(request.postData || ''),
      hasPostData: request.hasPostData === true,
      initiatorType: String(p.initiator && p.initiator.type || ''),
      cdpTimestamp: Number(p.timestamp || 0)
    };
  } else if (method === 'Network.responseReceived') {
    const response = p.response || {};
    data = {
      requestId: String(p.requestId || ''),
      resourceType: String(p.type || ''),
      url: sanitizeCaptureUrl(response.url || ''),
      status: Number(response.status || 0),
      statusText: String(response.statusText || ''),
      mimeType: String(response.mimeType || ''),
      cdpTimestamp: Number(p.timestamp || 0)
    };
  } else if (method === 'Network.webSocketCreated') {
    data = { requestId: String(p.requestId || ''), url: sanitizeCaptureUrl(p.url || '') };
  } else if (method === 'Network.webSocketFrameSent' || method === 'Network.webSocketFrameReceived') {
    const response = p.response || {};
    data = {
      requestId: String(p.requestId || ''),
      opcode: Number(response.opcode || 0),
      mask: response.mask === true,
      payloadData: sanitizeCapturePayloadText(response.payloadData || ''),
      cdpTimestamp: Number(p.timestamp || 0)
    };
  } else if (method === 'Network.webSocketClosed') {
    data = { requestId: String(p.requestId || ''), cdpTimestamp: Number(p.timestamp || 0) };
  } else if (method === 'Network.loadingFailed') {
    data = {
      requestId: String(p.requestId || ''),
      resourceType: String(p.type || ''),
      errorText: String(p.errorText || ''),
      canceled: p.canceled === true,
      cdpTimestamp: Number(p.timestamp || 0)
    };
  }

  if (!data) return;
  session.events.push({ at: new Date().toISOString(), method, data });
}

async function startRecorder(tabId) {
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  if (recorderSessions.has(tabId)) {
    const current = recorderSessions.get(tabId);
    return { ok: true, active: true, startedAt: current.startedAt, eventCount: current.events.length };
  }

  const hadProtection = protectionSessions.has(tabId);
  if (!hadProtection) await startProtection(tabId);
  else await reassertProtection(tabId);

  try {
    await sendCdp(tabId, 'Network.enable', { maxPostDataSize: RECORDER_MAX_TEXT });
  } catch (error) {
    if (!hadProtection) { try { await stopProtection(tabId); } catch (_) {} }
    throw error;
  }

  const session = {
    tabId,
    startedAt: new Date().toISOString(),
    startedProtectionForRecorder: !hadProtection,
    events: [],
    truncated: false
  };
  recorderSessions.set(tabId, session);
  return { ok: true, active: true, startedAt: session.startedAt, eventCount: 0 };
}

async function captureRecorderScreenshot(tabId, eventId, reason) {
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  if (!recorderSessions.has(tabId)) throw new Error('O Gravador Geral não está ativo nesta aba.');
  if (!protectionSessions.has(tabId)) await startProtection(tabId);
  else await reassertProtection(tabId);
  const result = await sendCdp(tabId, 'Page.captureScreenshot', {
    format: 'jpeg',
    quality: 68,
    fromSurface: true,
    captureBeyondViewport: false
  });
  return {
    ok: true,
    at: new Date().toISOString(),
    eventId: String(eventId || ''),
    reason: String(reason || ''),
    format: 'jpeg',
    data: String(result && result.data || '')
  };
}

async function stopRecorder(tabId, options) {
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  const session = recorderSessions.get(tabId);
  if (!session) return { ok: false, active: false, error: 'Nenhuma gravação geral está ativa.' };
  recorderSessions.delete(tabId);

  try { await sendCdp(tabId, 'Network.disable', {}); } catch (_) {}
  const keepProtection = !!(options && options.keepProtection);
  if (!keepProtection && protectionSessions.has(tabId)) {
    try { await stopProtection(tabId); } catch (_) {}
  }

  return {
    ok: true,
    active: false,
    startedAt: session.startedAt,
    stoppedAt: new Date().toISOString(),
    eventCount: session.events.length,
    truncated: session.truncated === true || session.events.length >= RECORDER_MAX_NETWORK_EVENTS,
    events: session.events
  };
}

// Compatibilidade com o antigo capturador de filtro.
async function startFilterCapture(tabId) { return startRecorder(tabId); }
async function stopFilterCapture(tabId) { return stopRecorder(tabId, {}); }


async function isCurrentContentVersionLoaded(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (version) => {
        try {
          return !!(window.__PosProtheusContentRuntime &&
            window.__PosProtheusContentRuntime.initialized === true &&
            window.__PosProtheusContentRuntime.version === version);
        } catch (_) {
          return false;
        }
      },
      args: [CONTENT_VERSION]
    });
    return !!(results && results[0] && results[0].result === true);
  } catch (_) {
    return false;
  }
}

async function injectIntoOpenProtheus() {
  let tabs = [];

  try {
    tabs = await chrome.tabs.query({ url: PROTHEUS_URLS });
  } catch (_) {
    return;
  }

  for (const tab of tabs) {
    if (!tab.id) continue;

    try {
      const alreadyLoaded = await isCurrentContentVersionLoaded(tab.id);
      if (alreadyLoaded) continue;
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['diagnostic.js', 'automation.js', 'content.js']
      });
    } catch (_) {
      // Algumas telas internas do PWA podem nao aceitar injecao durante transicoes.
    }
  }
}

function getTarget(tabId) {
  return { tabId };
}

function normalizeError(error) {
  const message = error && error.message ? String(error.message) : String(error || 'Erro desconhecido');
  if (/another debugger|already attached|devtools/i.test(message)) {
    return 'O Edge não permitiu anexar a proteção porque outro depurador/DevTools já está ligado ao Protheus. Feche o DevTools dessa tela e tente novamente.';
  }
  return message;
}

async function sendCdp(tabId, method, params) {
  return chrome.debugger.sendCommand(getTarget(tabId), method, params || {});
}

// Executado no renderer imediatamente antes do input, após os awaits de CDP.
// O token identifica a instância DOM, não um ID COMP que pode ser reutilizado.
function inspectTrustedTargetInPage(expected, mode, skipValue) {
  if (!expected || !/^[a-zA-Z0-9-]+$/.test(expected.token || '')) return { ok: false, reason: 'invalid-target-token' };
  const matches = [];
  const visited = new Set();
  function visit(root) {
    if (!root || visited.has(root)) return;
    visited.add(root);
    for (const node of root.querySelectorAll('[data-pos-protheus-target="' + expected.token + '"]')) matches.push(node);
    for (const node of root.querySelectorAll('*')) if (node.shadowRoot) visit(node.shadowRoot);
  }
  visit(document);
  if (matches.length !== 1) return { ok: false, reason: 'target-missing-or-ambiguous' };
  const target = matches[0];
  if (!target.isConnected || target.disabled || target.readOnly) return { ok: false, reason: 'target-unavailable' };
  const parent = (node) => node.parentElement || (node.getRootNode && node.getRootNode().host);
  let node = target;
  let dialogMarkedBlocked = false;
  for (let depth = 0; node && depth < 60; depth++, node = parent(node)) {
    if (node.hasAttribute && (node.hasAttribute('hidden') || node.hasAttribute('inert'))) return { ok: false, reason: 'target-hidden' };
    if (String(node.tagName).toUpperCase() === 'WA-DIALOG') {
      // O Protheus conserva "blocked" em diálogos ainda utilizáveis.
      // Não confundir esse atributo com uma sobreposição real de tela.
      dialogMarkedBlocked = node.hasAttribute('blocked');
      break;
    }
  }
  function isActuallyExposed(anchor, expectedHitTarget) {
    if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return null;
    const rect = anchor.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (x < 0 || y < 0 || x >= document.documentElement.clientWidth || y >= document.documentElement.clientHeight) return null;
    let hit = document.elementFromPoint(x, y);
    while (hit && hit.shadowRoot && typeof hit.shadowRoot.elementFromPoint === 'function') {
      const child = hit.shadowRoot.elementFromPoint(x, y);
      if (!child || child === hit) break;
      hit = child;
    }
    const accepted = expectedHitTarget || anchor;
    while (hit && hit !== accepted) hit = parent(hit);
    return hit === accepted ? { x, y } : null;
  }
  // Botão Pesquisar do menu: light DOM, não shadowRoot.
  // Validar pai + estilo + valor para nunca clicar em uma lupa de outro campo.
  const isMonthlyLightLookup = expected.monthlyLightLookup === true;
  const host = isMonthlyLightLookup ? target.parentElement : target.getRootNode().host;
  if (isMonthlyLightLookup && !(
      String(target.tagName || '').toUpperCase() === 'BUTTON'
      && String(target.getAttribute('class') || '').split(/\s+/).includes('button-image')
      && /fwskin_icon_lookup/i.test(String(target.getAttribute('style') || ''))
      && String(host?.tagName || '').toUpperCase() === 'WA-TEXT-INPUT'
      && host?.getAttribute('name') === 'cGet'
      && String(host?.shadowRoot?.querySelector('input')?.value || '').trim() === 'Extrato Bancario'
    )) return { ok: false, reason: 'monthly-search-lookup-changed' };
  if (!host || host.getAttribute('id') !== expected.hostId ||
      (host.getAttribute('type') || '') !== expected.hostType ||
      (host.getAttribute('picture') || '') !== expected.hostPicture ||
      (host.getAttribute('name') || '') !== expected.hostName) return { ok: false, reason: 'control-changed' };
  // Santander ADM: confirmar a identidade da linha marcada no DOM mesmo
  // se o Lit reutilizar o elemento entre a escolha e o evento CDP.
  if (expected.settlementGridRow) {
    if (String(host.tagName).toUpperCase() !== 'WA-TGRID' || host.getAttribute('selection-mode') !== 'row')
      return { ok: false, reason: 'settlement-grid-changed' };
    const root = host.shadowRoot;
    const clean = value => String(value || '').trim();
    const norm = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const headers = Array.from(root.querySelectorAll('thead th')).map(h => norm(h.innerText || h.textContent));
    const labels = ['prefixo','no. titulo','parcela','tipo','fornecedor','loja','vlr.titulo','dt baixa'];
    if (labels.some(label => headers.filter(h => h === label).length !== 1))
      return { ok: false, reason: 'settlement-grid-headers-changed' };
    const rows = Array.from(root.querySelectorAll('tbody tr'));
    const read = row => {
      const cells = Array.from(row.querySelectorAll('td'));
      const values = labels.map(label => {
        const cell = cells[headers.indexOf(label)];
        return cell ? clean(cell.innerText || cell.textContent) : null;
      });
      return values.includes(null) ? null : { identity: values.slice(0,6).join('|'), value: values[6], settlementDate: values[7] };
    };
    const matches = rows.filter(row => {
      const item = read(row);
      return item && item.identity === expected.settlementGridRow.identity;
    });
    if (matches.length !== 1) return { ok: false, reason: 'settlement-grid-row-ambiguous' };
    const row = matches[0], item = read(row);
    if (item.value !== expected.settlementGridRow.value || item.settlementDate !== expected.settlementGridRow.settlementDate)
      return { ok: false, reason: 'settlement-grid-row-changed' };
    if (expected.gridNavigation) {
      const selected = rows.filter(r => r.classList.contains('selected-row'));
      if (mode !== 'key' || !target.matches('.horizontal-scroll[tabindex]') || !target.contains(row) ||
          selected.length !== 1 || selected[0] !== row || !isActuallyExposed(target))
        return { ok: false, reason: 'settlement-grid-navigation-changed' };
    } else if (mode !== 'click' || target.closest('tr') !== row) {
      return { ok: false, reason: 'settlement-grid-click-row-changed' };
    }
  }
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
  if(expected.invoiceEntryF6||expected.invoicePurchaseAppend){if(mode!=='key')return {ok:false,reason:'invoice-grid-key-mode'};const state=invoiceEntryF6State(target,expected.invoicePurchaseAppend||null);return state.ok?{ok:true,focusMode:state.mode}:{ok:false,reason:'invoice-entry-f6-'+state.reason};}
  if (mode === 'click') {
    if (expected.ensureVisible) {
      try { if (typeof host.scrollIntoView === 'function') host.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (_) {}
      try { if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (_) {}
    }
    let anchor = target;
    if (String(host.tagName || '').toUpperCase() === 'WA-CHECKBOX') {
      anchor = host.shadowRoot && host.shadowRoot.querySelector('input[type="checkbox"]');
      if (!anchor || !anchor.isConnected || anchor.disabled) return { ok: false, reason: 'checkbox-input-unavailable' };
      if (expected.ensureChecked && anchor.checked === true) return { ok: true, alreadyChecked: true };
    }
    // Proteção física: só envia o clique se o ponto realmente atingir o
    // controle esperado, inclusive quando houver wa-dialog[blocked] antigo.
    let point = isActuallyExposed(anchor, target);
    // Exclusivo para Duplicatas: o slot do botão pode retargetar o hit para
    // o próprio wa-tab-button. Nunca aceitar outro controle ou uma sobreposição.
    if (!point && !expected.ensureVisible && host.tagName === 'WA-TAB-BUTTON' &&
        host.textContent.trim().toLowerCase() === 'duplicatas' && target.tagName === 'BUTTON' &&
        host.shadowRoot?.querySelector('button') === target) {
      let dialog=host;while(dialog && dialog.tagName!=='WA-DIALOG')dialog=parent(dialog);
      if(dialog && /documento\s+de\s+entrada\s*-\s*incluir/i.test(dialog.getAttribute('title')||'')) {
        const rect=host.getBoundingClientRect();
        const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
        if(rect.width>0&&rect.height>0&&x>=0&&y>=0&&x<document.documentElement.clientWidth&&y<document.documentElement.clientHeight){
          let hit=document.elementFromPoint(x,y);
          while(hit?.shadowRoot&&typeof hit.shadowRoot.elementFromPoint==='function'){const next=hit.shadowRoot.elementFromPoint(x,y);if(!next||next===hit)break;hit=next;}
          // Só o host exato, o botão interno ou conteúdo distribuído no seu slot.
          for(let i=0;hit&&i<60;i++,hit=hit.assignedSlot||parent(hit)){if(hit===host||hit===target){point={x,y};break;}if(hit.tagName==='WA-DIALOG')break;}
        }
      }
    }
    if (!point) return { ok: false, reason: 'target-occluded' };
    // Em checkboxes o alvo real é o input; nos outros controles é o próprio target.
    // A função de hit-test percorre os elementos internos do Shadow DOM.
    return { ok: true, x: point.x, y: point.y };
  }
  let active = document.activeElement;
  while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
  if (active !== target) return { ok: false, reason: 'focus-mismatch' };
  // Quando o atributo blocked estiver desatualizado, só liberar a digitação
  // se o input focado também estiver realmente exposto na tela.
  if (dialogMarkedBlocked && !isActuallyExposed(target)) return { ok: false, reason: 'target-occluded' };
  if (!skipValue && (String(target.value) !== expected.value ||
      target.selectionStart !== expected.selectionStart || target.selectionEnd !== expected.selectionEnd)) {
    return { ok: false, reason: 'value-or-caret-changed' };
  }
  return { ok: true };
}

async function verifyTrustedTarget(tabId, expected, mode, skipValue) {
  if (!expected) return { ok: true };
  const response = await sendCdp(tabId, 'Runtime.evaluate', {
    expression: '(' + inspectTrustedTargetInPage.toString() + ')(' + JSON.stringify(expected) + ',' + JSON.stringify(mode) + ',' + !!skipValue + ')',
    returnByValue: true
  });
  const result = response && response.result && response.result.value;
  if (!result || result.ok !== true) throw new Error('ISS_INPUT_GUARD: ' + (result && result.reason || 'target-check-failed'));
  return result;
}

async function dispatchTrustedClick(tabId, x, y, expectedTarget, runToken) {
  assertRoutineLive(tabId,runToken);
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  let clientX = Number(x);
  let clientY = Number(y);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    throw new Error('Coordenadas inválidas para o clique confiável.');
  }

  if (!protectionSessions.has(tabId)) await startProtection(tabId);
  else await reassertProtection(tabId);

  if (expectedTarget) {
    const point = await verifyTrustedTarget(tabId, expectedTarget, 'click');
    if (point.alreadyChecked) return { ok: true, trusted: true, alreadyChecked: true, clickDispatched: false };
    clientX = point.x;
    clientY = point.y;
  }

  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: clientX,
    y: clientY,
    button: 'none',
    buttons: 0
  });
  const rendererSettled = await yieldRendererInputTurn(tabId);
  if (expectedTarget) {
    const point = await verifyTrustedTarget(tabId, expectedTarget, 'click');
    if (point.alreadyChecked) return { ok: true, trusted: true, alreadyChecked: true, clickDispatched: false };
    if (Math.abs(point.x - clientX) > 1 || Math.abs(point.y - clientY) > 1) throw new Error('ISS_INPUT_GUARD: target-moved');
  }
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: clientX,
    y: clientY,
    button: 'left',
    buttons: 1,
    clickCount: 1
  });
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: clientX,
    y: clientY,
    button: 'left',
    buttons: 0,
    clickCount: 1
  });

  return { ok: true, trusted: true, rendererSettled, x: clientX, y: clientY };
}

async function dispatchTrustedHover(tabId, x, y, expectedTarget, runToken) {
  assertRoutineLive(tabId,runToken);
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  let clientX = Number(x);
  let clientY = Number(y);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) throw new Error('Coordenadas inválidas para o hover confiável.');
  if (!protectionSessions.has(tabId)) await startProtection(tabId);
  else await reassertProtection(tabId);
  if (expectedTarget) {
    const point = await verifyTrustedTarget(tabId, expectedTarget, 'click');
    clientX = point.x;
    clientY = point.y;
  }
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: clientX, y: clientY, button: 'none', buttons: 0
  });
  const rendererSettled = await yieldRendererInputTurn(tabId);
  if (expectedTarget) await verifyTrustedTarget(tabId, expectedTarget, 'click');
  return { ok: true, trusted: true, rendererSettled, x: clientX, y: clientY };
}


async function dispatchTrustedDoubleClick(tabId, x, y, expectedTarget, runToken) {
  assertRoutineLive(tabId,runToken);
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  let clientX = Number(x);
  let clientY = Number(y);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    throw new Error('Coordenadas inválidas para o duplo clique confiável.');
  }

  if (!protectionSessions.has(tabId)) await startProtection(tabId);
  else await reassertProtection(tabId);

  if (expectedTarget) {const point=await verifyTrustedTarget(tabId,expectedTarget,'click');clientX=point.x;clientY=point.y;}
  const recheck=async()=>{if(!expectedTarget)return;const point=await verifyTrustedTarget(tabId,expectedTarget,'click');if(Math.abs(point.x-clientX)>1||Math.abs(point.y-clientY)>1)throw Error('ISS_INPUT_GUARD: target-moved');};
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: clientX, y: clientY, button: 'none', buttons: 0
  });
  const rendererSettled = await yieldRendererInputTurn(tabId);
  await recheck();
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mousePressed', x: clientX, y: clientY, button: 'left', buttons: 1, clickCount: 1
  });
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: clientX, y: clientY, button: 'left', buttons: 0, clickCount: 1
  });
  await recheck();
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mousePressed', x: clientX, y: clientY, button: 'left', buttons: 1, clickCount: 2
  });
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: clientX, y: clientY, button: 'left', buttons: 0, clickCount: 2
  });

  return { ok: true, trusted: true, rendererSettled, doubleClick: true, x: clientX, y: clientY };
}

async function yieldRendererInputTurn(tabId) {
  try {
    await sendCdp(tabId, 'Runtime.evaluate', {
      expression: 'new Promise(resolve => setTimeout(resolve, 0))',
      awaitPromise: true,
      returnByValue: true
    });
    return true;
  } catch (_) {
    return false;
  }
}

async function dispatchTrustedKey(tabId, key, expectedTarget, runToken) {
  assertRoutineLive(tabId,runToken);
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  const normalized = String(key || '').trim();
  if (normalized === 'F6' && !expectedTarget?.invoiceEntryF6) throw new Error('F6 exige grade de Documento de Entrada confirmada.');
  if(expectedTarget?.invoicePurchaseAppend&&normalized!=='ArrowDown')throw Error('Pedido de Compra: somente seta para baixo autorizada.');
  let keyInfo = normalized === 'F6'
    ? { key: 'F6', code: 'F6', windowsVirtualKeyCode: 117, nativeVirtualKeyCode: 117 }
    : normalized === 'F2'
    ? { key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, nativeVirtualKeyCode: 113 }
    : normalized === 'Escape'
      ? { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }
    : normalized === 'Enter'
      ? { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
      : normalized === 'Tab'
        ? { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 }
        : normalized === 'ArrowDown'
          ? { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 }
          : normalized === 'ArrowUp'
            ? { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 }
            : null;
  const printable = normalized.length === 1;
  if (!keyInfo && printable) {
    const ch = normalized;
    const upper = ch.toUpperCase();
    const isDigit = /^[0-9]$/.test(ch);
    const isLetter = /^[A-Z]$/.test(upper);
    const vk = isDigit ? ch.charCodeAt(0) : (isLetter ? upper.charCodeAt(0) : ch.charCodeAt(0));
    keyInfo = {
      key: ch,
      code: isDigit ? ('Digit' + ch) : (isLetter ? ('Key' + upper) : ''),
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk
    };
  }
  if (!keyInfo) throw new Error('Tecla confiável não suportada: ' + normalized);

  if (!protectionSessions.has(tabId)) await startProtection(tabId);
  else await reassertProtection(tabId);

  await verifyTrustedTarget(tabId, expectedTarget, 'key');
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, keyInfo));
  try {
    if (printable) {
      // keyDown pode trocar o foco antes do evento char. Não escreva no novo alvo.
      await verifyTrustedTarget(tabId, expectedTarget, 'key', true);
      assertRoutineLive(tabId,runToken);
      await sendCdp(tabId, 'Input.dispatchKeyEvent', Object.assign({ type: 'char', text: normalized, unmodifiedText: normalized }, keyInfo));
    }
  } finally {
    await sendCdp(tabId, 'Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, keyInfo));
  }
  return { ok: true, trusted: true, key: normalized };
}

async function dispatchTrustedText(tabId, text, expectedTarget, runToken) {
  assertRoutineLive(tabId,runToken);
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');
  const value = String(text == null ? '' : text);

  if (!protectionSessions.has(tabId)) await startProtection(tabId);
  else await reassertProtection(tabId);

  await verifyTrustedTarget(tabId, expectedTarget, 'text');
  assertRoutineLive(tabId,runToken);
  await sendCdp(tabId, 'Input.insertText', { text: value });
  return { ok: true, trusted: true, textLength: value.length };
}

async function readRendererState(tabId) {
  try {
    const response = await sendCdp(tabId, 'Runtime.evaluate', {
      expression: '(() => ({ visibility: document.visibilityState, focus: document.hasFocus(), hidden: document.hidden, now: Date.now() }))()',
      returnByValue: true,
      awaitPromise: false
    });
    const value = response && response.result && response.result.value;
    return value && typeof value === 'object' ? value : null;
  } catch (_) {
    return null;
  }
}

async function reassertProtection(tabId) {
  const session = protectionSessions.get(tabId);
  if (!session) return { ok: false, active: false, error: 'Sessão de proteção não encontrada.' };

  try {
    // Primeiro lemos o estado real. Enquanto o Protheus estiver visível, NÃO
    // emulamos foco: isso preserva a interação normal da tela. A emulação só
    // entra quando o Edge realmente marcar a página como hidden.
    const beforeState = await readRendererState(tabId);
    const shouldEmulateFocus = !!(beforeState && (beforeState.visibility === 'hidden' || beforeState.hidden === true));

    // Não usamos comandos que tragam a janela do Edge para frente. O lifecycle
    // permanece ativo e o foco é emulado
    // apenas quando necessário para a execução em segundo plano.
    // Ler visibilidade a cada ação; reaplicar comandos apenas se necessário.
    const refresh=!beforeState||session.lastError||session.focusEmulation!==shouldEmulateFocus||
      !session.lastAppliedAt||Date.now()-session.lastAppliedAt>=1000;
    if(refresh){
      await sendCdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: shouldEmulateFocus });
      await sendCdp(tabId, 'Page.setWebLifecycleState', { state: 'active' });
      session.lastAppliedAt=Date.now();
    }

    session.lastError = '';
    session.focusEmulation = shouldEmulateFocus;
    session.rendererState = refresh ? (await readRendererState(tabId) || beforeState) : beforeState;

    return {
      ok: true,
      active: true,
      attached: true,
      focusEmulation: shouldEmulateFocus,
      lifecycleState: 'active',
      rendererState: session.rendererState,
      lastAppliedAt: session.lastAppliedAt
    };
  } catch (error) {
    session.lastError = normalizeError(error);
    return {
      ok: false,
      active: true,
      attached: true,
      error: session.lastError,
      rendererState: session.rendererState || null
    };
  }
}

async function startProtection(tabId) {
  if (!Number.isInteger(tabId)) throw new Error('A aba do Protheus não pôde ser identificada.');

  const existing = protectionSessions.get(tabId);
  if (existing) {
    const status = await reassertProtection(tabId);
    if (!status.ok) throw new Error(status.error || 'Falha ao reativar a proteção de segundo plano.');
    return status;
  }

  const target = getTarget(tabId);
  try {
    await chrome.debugger.attach(target, DEBUGGER_VERSION);
  } catch (error) {
    throw new Error(normalizeError(error));
  }

  const session = {
    tabId,
    attachedAt: Date.now(),
    lastAppliedAt: 0,
    lastError: '',
    rendererState: null,
    timer: null
  };
  protectionSessions.set(tabId, session);

  try {
    const status = await reassertProtection(tabId);
    if (!status.ok) throw new Error(status.error || 'O Edge não confirmou a proteção de segundo plano.');

    // Uma sessão chrome.debugger ativa mantém o service worker vivo no Chromium moderno.
    // Reaplicamos o estado em baixa frequência para sobreviver a transições internas do PWA.
    session.timer = setInterval(() => reassertProtection(tabId), REASSERT_INTERVAL_MS);
    return status;
  } catch (error) {
    protectionSessions.delete(tabId);
    try { await chrome.debugger.detach(target); } catch (_) {}
    throw error;
  }
}

async function stopProtection(tabId) {
  const session = protectionSessions.get(tabId);
  if (!session) return { ok: true, active: false, detached: true };
  if (recorderSessions.has(tabId)) {
    return { ok: true, active: true, attached: true, detached: false, keptForRecorder: true };
  }

  protectionSessions.delete(tabId);
  if (session.timer) {
    try { clearInterval(session.timer); } catch (_) {}
  }

  const target = getTarget(tabId);
  try { await sendCdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }); } catch (_) {}
  try { await chrome.debugger.detach(target); } catch (_) {}
  return { ok: true, active: false, detached: true };
}

function getProtectionStatus(tabId) {
  const session = protectionSessions.get(tabId);
  if (!session) return { ok: true, active: false, attached: false };
  return {
    ok: !session.lastError,
    active: true,
    attached: true,
    lastAppliedAt: session.lastAppliedAt,
    error: session.lastError || '',
    rendererState: session.rendererState || null
  };
}

// 7.1.7 — only files selected by the native picker, on a new file-manager tab
// associated with the freshly saved COR reimbursement. Never reuse a URL/key.
const reimbursementUploadLeases=new Map();
const reimbursementPickerKey=id=>'reimbursementPicker_'+id;
const reimbursementArmKey=id=>'reimbursementArm_'+id;
const reimbursementFileName=path=>String(path||'').split(/[\\/]/).pop();
const reimbursementValidExtension=name=>/\.(?:png|jpe?g|gif|pdf|csv|pptx?|xlsx?|docx?)$/i.test(name);
function reimbursementFileManagerUrl(raw){
  try{const u=new URL(raw);return u.origin==='https://filemanager.positiva.com.br'&&u.pathname==='/index.php'&&/^[a-f0-9]{20,128}$/i.test(u.searchParams.get('key')||'');}catch(_){return false;}
}
function validateReimbursementFiles(files,selected){
  if(!Array.isArray(files)||!Array.isArray(selected))throw Error('Seleção de comprovantes inválida.');
  const names=new Set();
  for(const f of files){
    if(typeof f?.path!=='string'||typeof f.fileName!=='string'||f.fileName!==reimbursementFileName(f.path)||!selected.some(p=>p.path===f.path&&p.fileName===f.fileName))throw Error('Selecione novamente os comprovantes nesta sessão.');
    if(!reimbursementValidExtension(f.fileName))throw Error('Formato de comprovante não aceito pelo File Manager: '+f.fileName);
    const name=f.fileName.toLowerCase();if(names.has(name))throw Error('Comprovantes com nomes repetidos no mesmo reembolso: '+f.fileName);names.add(name);
  }
  return files.map(f=>({path:f.path,fileName:f.fileName}));
}
// Runs in MAIN world, no network calls other than the page's own Adicionar button.
// The current document is validated again for every operation.
function reimbursementFileManagerPage(command,expected,nonce,names){
  const out=(ok,reason,extra={})=>({ok,reason,...extra});
  const norm=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim().toUpperCase();
  const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).display!=='none'&&getComputedStyle(n).visibility!=='hidden';
  const unique=s=>{const nodes=document.querySelectorAll(s);return nodes.length===1?nodes[0]:null;};
  const value=s=>unique(s)?.value||'';
  const u=new URL(location.href);
  if(u.origin!=='https://filemanager.positiva.com.br'||u.pathname!=='/index.php'||!/^[a-f0-9]{20,128}$/i.test(u.searchParams.get('key')||''))return out(false,'url');
  const root=unique('#myDrop.dropzone'),button=unique('#add_file'),locale=unique('.filemanager .locale'),listing=unique('.filemanager ul.data');
  const folder=value('#folder_ini'),current=value('#cur_folder'),zip=value('#nome_zip');
  const expectedZip='02__'+expected.code;
  if(!root||!button||!locale||!listing||!folder||!current||!zip)return out(false,'aguardando-html');
  if(zip!==expectedZip||folder!==current||!new RegExp('^files/[^/]+/PV6/'+expectedZip+'/[a-f0-9]+$','i').test(folder))return out(false,'pasta-divergente');
  const match=norm(locale.textContent).match(/^ENTIDADE:\s*REEMBOLSO\/PRESTAÇÃO DE CONTAS\s*-\s*DESCRIÇÃO:\s*(\d{6})\s*-\s*(.+)$/u);
  if(!match||match[1]!==expected.code||match[2]!==norm(expected.name))return out(false,'identidade-divergente');
  const dz=root.dropzone;
  if(!dz||typeof dz.on!=='function'||typeof dz.getQueuedFiles!=='function'||dz.options?.autoProcessQueue!==false||dz.options?.uploadMultiple!==true||!Array.isArray(dz.files))return out(false,'aguardando-dropzone');
  // File Manager listing: require each exact filename in a distinct displayed list item.
  const items=Array.from(listing.querySelectorAll('li')).filter(visible);
  const listNames=items.map(li=>Array.from(new Set([li.textContent.trim(),...Array.from(li.querySelectorAll('.name,[title],a[download]')).flatMap(n=>[n.textContent.trim(),n.getAttribute('title'),n.getAttribute('download')])].filter(Boolean))));
  const listed=name=>listNames.filter(values=>values.includes(name)).length===1;
  const empty=unique('.filemanager .nothingfound');
  const ready=document.readyState==='complete'&&(!window.jQuery||window.jQuery.active===0)&&(items.length>0||(visible(empty)&&norm(empty.textContent).includes('PASTA VAZIA')));
  const state=window.__positivaReimbursementUpload;
  const data={code:expected.code,queue:dz.files.map(f=>({name:f.name,size:f.size,status:f.status,accepted:f.accepted===true})),listed:names.filter(listed),listReady:ready,buttonVisible:visible(button)};
  if(command==='inspect')return out(ready,'listagem',{...data});
  if(command==='prepare'){
    if(!ready||dz.files.length||names.some(listed)||state?.submitted&&!state?.finished)return out(false,'fila-ou-arquivo-preexistente',data);
    const inputs=Array.from(document.querySelectorAll('input[type="file"][multiple]'));
    if(inputs.length!==1||inputs[0]!==dz.hiddenFileInput)return out(false,'input-nao-identificado',data);
    if(state?.handlers)for(const [event,handler] of Object.entries(state.handlers))dz.off(event,handler);
    const next={nonce,submitted:false,finished:false,success:[],errors:[],handlers:{}};
    next.handlers.success=(file)=>{if(next.submitted&&names.includes(file.name)&&!next.success.includes(file.name))next.success.push(file.name);};
    next.handlers.error=(file)=>{if(names.includes(file.name))next.errors.push(file.name);};
    for(const [event,handler] of Object.entries(next.handlers))dz.on(event,handler);
    window.__positivaReimbursementUpload=next;
    return out(true,'input-confirmado',data);
  }
  if(!state||state.nonce!==nonce)return out(false,'sessao-divergente',data);
  const queueOK=dz.files.length===names.length&&names.every(name=>dz.files.filter(f=>f.name===name&&f.accepted===true&&f.status==='queued'&&f.size>0&&f.size<=20*1024*1024).length===1);
  const msg=unique('#msg');const failure=state.errors.length>0||!!msg?.querySelector('.alert-danger,.alert-error');
  if(command==='queued')return out(queueOK&&!failure,'fila',{...data,errors:state.errors});
  if(command==='submit'){
    if(state.submitted||!queueOK||failure||!visible(button)||button.disabled||names.some(listed))return out(false,'envio-bloqueado',data);
    state.submitted=true;button.click();return out(true,'adicionar-acionado',data);
  }
  if(command==='result'){
    const complete=ready&&state.submitted&&!failure&&state.success.length===names.length&&names.every(listed)&&dz.files.length===0;
    if(complete)state.finished=true;
    return out(complete,failure?'erro-upload':'aguardando-confirmacao',{...data,success:state.success,errors:state.errors,failed:failure});
  }
  return out(false,'acao-invalida');
}
async function reimbursementPageCall(tabId,documentId,command,expected,nonce,names){
  const target=documentId?{tabId,documentIds:[documentId]}:{tabId,frameIds:[0]};
  const results=await chrome.scripting.executeScript({target,world:'MAIN',func:reimbursementFileManagerPage,args:[command,expected,nonce,names]});
  if(results.length!==1||!results[0].result)throw Error('File Manager: documento principal não confirmado.');
  return {documentId:results[0].documentId,result:results[0].result};
}
async function processReimbursementUpload(sender,message){
  const source=sender.tab.id,token=message.runToken,armKey=reimbursementArmKey(source);
  let sourceGone=false;const assert=()=>{if(sourceGone)throw Error('A aba original do Protheus foi fechada.');assertRoutineLive(source,token);};
  const wait=async(ms)=>{assert();await new Promise(r=>setTimeout(r,ms));assert();};
  if(!validRoutineToken(token))throw Error('Rotina de reembolso não autorizada.');
  assert();
  const picked=(await chrome.storage.session.get(reimbursementPickerKey(source)))[reimbursementPickerKey(source)];
  const selected=picked?.documentId===(sender.documentId||null)?picked.files:[];
  if(message.action==='validate'){
    if(!Array.isArray(message.groups))throw Error('Lote inválido.');
    message.groups.forEach(files=>validateReimbursementFiles(files,selected));return {ok:true};
  }
  if(message.action==='arm'){
    const expected=message.expected;
    if(!/^\d{6}$/.test(expected?.code||'')||typeof expected.name!=='string'||!expected.name.trim())throw Error('Identidade do reembolso inválida.');
    const files=validateReimbursementFiles(message.files,selected);
    const existing=(await chrome.tabs.query({})).map(t=>t.id);assert();
    await chrome.storage.session.set({[armKey]:{token,documentId:sender.documentId||null,expected,files,existing,created:Date.now()}});
    return {ok:true};
  }
  if(message.action!=='upload')throw Error('Ação de comprovantes inválida.');
  const arm=(await chrome.storage.session.get(armKey))[armKey];
  if(!arm||arm.token!==token||arm.documentId!==(sender.documentId||null)||Date.now()-arm.created>60000)throw Error('Abertura de Anexos não autorizada ou expirada.');
  // Consume before acting. No repeat upload or reuse of an earlier page.
  await chrome.storage.session.remove(armKey);assert();
  const events=[];let tabId=null,documentId=null,attached=false,managerUrl='',lease=null;
  const sourceRemoved=id=>{if(id===source)sourceGone=true;};
  chrome.tabs.onRemoved.addListener(sourceRemoved);
  const sourceCheck=async()=>{assert();const t=await chrome.tabs.get(source);if(!String(t.url||'').startsWith('https://erp-corretora.positiva.com.br/'))throw Error('A aba original deixou o ambiente COR.');assert();return t;};
  const log=(stage,data)=>events.push({stage,...data});
  try{
    const deadline=Date.now()+30000;let stablePage='',lastDiscovery='',lastInspection='';
    const names=arm.files.map(f=>f.fileName);
    log('busca-pagina',{sourceTabId:source,expectedCode:arm.expected.code,existingCount:arm.existing.length,timeoutMs:30000,pollMs:300});
    while(Date.now()<deadline){
      assert();const tabs=await chrome.tabs.query({});assert();
      const candidates=tabs.filter(t=>Number.isInteger(t.id)&&t.id!==source&&!arm.existing.includes(t.id)&&reimbursementFileManagerUrl(t.url));
      const discovery=candidates.map(t=>({tabId:t.id,openerTabId:t.openerTabId??null,windowId:t.windowId,active:!!t.active}));
      const discoveryKey=JSON.stringify(discovery);
      if(discoveryKey!==lastDiscovery){lastDiscovery=discoveryKey;log('candidatos-pagina',{sourceTabId:source,candidates:discovery});}
      if(candidates.length>1)throw Error('Mais de uma nova página de Anexos; não é seguro escolher.');
      const tab=candidates[0];
      if(!tab){stablePage='';await wait(300);continue;}
      if(reimbursementUploadLeases.has(tab.id))throw Error('A página de Anexos já está vinculada a outra rotina.');
      // Edge can report an opener different from the ERP tab. The opener is diagnostic,
      // not proof of identity: only a unique NEW page, exact reimbursement code/name,
      // matching PV6 folder, stable document and the original armed routine may proceed.
      tabId=tab.id;
      let page;try{page=await reimbursementPageCall(tabId,null,'inspect',arm.expected,'',names);}catch(error){
        stablePage='';const reason=normalizeError(error).replace(/([?&]key=)[^&\s]+/gi,'$1[REDACTED]');
        const inspectionKey=JSON.stringify([tabId,'leitura',reason]);if(inspectionKey!==lastInspection){lastInspection=inspectionKey;log('leitura-pagina',{tabId,ok:false,reason});}
        await wait(300);continue;
      }
      assert();
      const inspectionKey=JSON.stringify([tabId,page.documentId,page.result.ok,page.result.reason]);
      if(inspectionKey!==lastInspection){lastInspection=inspectionKey;log('leitura-pagina',{tabId,documentId:page.documentId||null,ok:page.result.ok,reason:page.result.reason,expectedCode:arm.expected.code,foundCode:page.result.code||null});}
      if(['pasta-divergente','identidade-divergente','url'].includes(page.result.reason))throw Error('File Manager: '+page.result.reason+'.');
      if(page.result.ok&&page.documentId&&page.result.code===arm.expected.code){
        const signature=JSON.stringify([tab.id,page.documentId,tab.url]);
        if(stablePage!==signature){stablePage=signature;await wait(300);continue;}
        // Recheck immediately before taking ownership; no await between test and set.
        if(reimbursementUploadLeases.has(tabId))throw Error('A página de Anexos já está vinculada a outra rotina.');
        documentId=page.documentId;managerUrl=tab.url;lease={source,token,documentId};reimbursementUploadLeases.set(tabId,lease);
        log('pagina-confirmada',{tabId,sourceTabId:source,openerTabId:tab.openerTabId??null,openerConfirmed:tab.openerTabId===source,validation:tab.openerTabId===source?'nova-aba-e-identidade':'nova-aba-e-identidade-exata-sem-vinculo-opener',code:arm.expected.code,documentId,selector:'#myDrop, #nome_zip, #folder_ini, #cur_folder, .locale'});break;
      }
      stablePage='';await wait(300);
    }
    if(!documentId||!lease)throw Error('Nova página de Anexos não identificada dentro do prazo.');
    await sourceCheck();
    // Forward emergency key from the attachment page to the original ERP tab.
    await chrome.scripting.executeScript({target:{tabId,documentIds:[documentId]},func:()=>{if(window.__positivaReimbursementCancel)window.removeEventListener('keydown',window.__positivaReimbursementCancel,true);window.__positivaReimbursementCancel=e=>{if(e.key==='F11'||(e.ctrlKey&&e.shiftKey&&e.code==='Digit9')){e.preventDefault();e.stopImmediatePropagation();chrome.runtime.sendMessage({type:'pos-protheus-reimbursement-upload-cancel'}).catch(()=>{});}};window.addEventListener('keydown',window.__positivaReimbursementCancel,true);}});
    const call=async(command,nonce,names)=>{assert();if(reimbursementUploadLeases.get(tabId)!==lease)throw Error('Vínculo da página de Anexos perdido.');const current=await chrome.tabs.get(tabId);assert();if(current.url!==managerUrl)throw Error('A página de Anexos mudou.');const r=await reimbursementPageCall(tabId,documentId,command,arm.expected,nonce,names);assert();if(r.documentId!==documentId)throw Error('Documento de Anexos mudou.');return r.result;};
    if(arm.files.length){
      const first=await call('inspect','',arm.files.map(f=>f.fileName));
      if(!first.ok||first.listed.length||first.queue.length)throw Error('Anexos já presentes ou fila não vazia. Confira manualmente.');
      await chrome.debugger.attach(getTarget(tabId),'1.3');attached=true;assert();
      for(let offset=0;offset<arm.files.length;offset+=50){
        const files=arm.files.slice(offset,offset+50),names=files.map(f=>f.fileName),nonce=crypto.randomUUID();
        const prep=await call('prepare',nonce,names);log('preparacao-fila',{ok:prep.ok,reason:prep.reason,names,selector:'input[type="file"][multiple]'});
        if(!prep.ok)throw Error('File Manager: '+prep.reason+'.');
        const dom=await sendCdp(tabId,'DOM.getDocument',{depth:0});assert();
        const input=await sendCdp(tabId,'DOM.querySelectorAll',{nodeId:dom.root.nodeId,selector:'input[type="file"][multiple]'});assert();
        if(input.nodeIds.length!==1)throw Error('Seletor de arquivos não identificado unicamente.');
        await sendCdp(tabId,'DOM.setFileInputFiles',{nodeId:input.nodeIds[0],files:files.map(f=>f.path)});assert();
        let queue;for(let i=0;i<15;i++){queue=await call('queued',nonce,names);if(queue.ok||queue.errors?.length)break;await wait(200);}
        log('fila-validada',{ok:queue?.ok,queue:queue?.queue,errors:queue?.errors});
        if(!queue?.ok)throw Error('Arquivo inválido, acima de 20 MB ou não incluído na fila. Nenhum novo envio iniciado.');
        await sourceCheck();const submitted=await call('submit',nonce,names);log('adicionar',{ok:submitted.ok,reason:submitted.reason,selector:'#add_file'});
        if(!submitted.ok)throw Error('Adicionar não confirmado. Não repetir o envio.');
        let result,stable=0;const until=Date.now()+120000;
        while(Date.now()<until){result=await call('result',nonce,names);if(result.failed)break;if(result.ok){if(++stable>=2)break;}else stable=0;await wait(500);}
        log('resultado-upload',{ok:result?.ok&&stable>=2,reason:result?.reason,success:result?.success,listed:result?.listed,errors:result?.errors});
        if(!result?.ok||stable<2)throw Error('Upload ou listagem final não confirmados. Página mantida; não repetir o reembolso.');
      }
      await chrome.debugger.detach(getTarget(tabId));attached=false;assert();
    }
    const final=await call('inspect','',arm.files.map(f=>f.fileName));
    if(!final.ok||final.queue.length||final.listed.length!==arm.files.length)throw Error('Conferência final dos anexos não confirmada.');
    const erp=await sourceCheck();const manager=await chrome.tabs.get(tabId);assert();
    if(manager.url!==managerUrl)throw Error('A página de Anexos mudou antes do fechamento.');
    const last=await call('inspect','',arm.files.map(f=>f.fileName));if(!last.ok||last.queue.length||last.listed.length!==arm.files.length)throw Error('A página mudou antes do fechamento.');
    assert();await chrome.tabs.remove(tabId);assert();
    await chrome.tabs.update(source,{active:true});assert();
    if(erp.windowId!==manager.windowId&&manager.active)await chrome.windows.update(erp.windowId,{focused:true});
    log('pagina-fechada',{tabId,count:arm.files.length});
    return {ok:true,count:arm.files.length,events};
  }catch(error){return {ok:false,error:normalizeError(error).replace(/([?&]key=)[^&\s]+/gi,'$1[REDACTED]'),events};}
  finally{chrome.tabs.onRemoved.removeListener(sourceRemoved);if(attached)try{await chrome.debugger.detach(getTarget(tabId));}catch(_){}if(tabId!=null&&lease&&reimbursementUploadLeases.get(tabId)===lease){reimbursementUploadLeases.delete(tabId);if(documentId)try{await chrome.scripting.executeScript({target:{tabId,documentIds:[documentId]},func:()=>{if(window.__positivaReimbursementCancel){window.removeEventListener('keydown',window.__positivaReimbursementCancel,true);delete window.__positivaReimbursementCancel;}}});}catch(_){}}}
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if(message?.type==='pos-protheus-reimbursement-upload'){
    if(sender.frameId!==0||!Number.isInteger(sender.tab?.id)||!String(sender.url||'').startsWith('https://erp-corretora.positiva.com.br/')||!validRoutineToken(message.runToken)){sendResponse({ok:false,error:'Origem ou rotina inválida.'});return false;}
    Promise.resolve().then(()=>withRoutineWork(sender.tab.id,message.runToken,()=>processReimbursementUpload(sender,message))).then(sendResponse,e=>sendResponse({ok:false,error:normalizeError(e)}));return true;
  }
  if(message?.type==='pos-protheus-reimbursement-upload-cancel'){
    const lease=reimbursementUploadLeases.get(sender.tab?.id);
    if(!lease||sender.frameId!==0||sender.documentId!==lease.documentId||!reimbursementFileManagerUrl(sender.url)){sendResponse({ok:false});return false;}
    let stopped=cancelledRoutineTokens.get(lease.source);if(!stopped){stopped=new Set();cancelledRoutineTokens.set(lease.source,stopped);}stopped.add(lease.token);
    chrome.tabs.sendMessage(lease.source,{type:'pos-protheus-emergency-command'}).then(()=>sendResponse({ok:true}),()=>sendResponse({ok:false}));return true;
  }

  if(message?.type==='pos-protheus-reimbursement-pick'){
    const env=String(message.environment||'');
    const origin=env==='corretora'?'https://erp-corretora.positiva.com.br/':env==='administradora'?'https://erp.positiva.com.br/':'';
    if(!origin||sender.frameId!==0||!sender.tab?.id||!String(sender.url||'').startsWith(origin)){sendResponse({ok:false,error:'Origem inválida.'});return false;}
    (async()=>{const tab=await chrome.tabs.get(sender.tab.id);const win=await chrome.windows.get(tab.windowId);if(!tab.active||!win.focused)throw Error('Mantenha o Protheus em primeiro plano para selecionar os comprovantes.');const result=await new Promise(resolve=>chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',{action:'selectReimbursementFiles',environment:env},result=>{const error=chrome.runtime.lastError;resolve(error?{ok:false,error:error.message}:result||{ok:false,error:'Helper sem resposta.'});}));if(result.ok&&!result.cancelled&&Array.isArray(result.files)){const key=reimbursementPickerKey(sender.tab.id),previous=(await chrome.storage.session.get(key))[key],files=previous?.documentId===(sender.documentId||null)?previous.files.slice():[];for(const f of result.files)if(!files.some(p=>p.path===f.path))files.push({path:f.path,fileName:f.fileName});await chrome.storage.session.set({[key]:{documentId:sender.documentId||null,files}});}return result;})().then(sendResponse,e=>sendResponse({ok:false,error:normalizeError(e)}));return true;
  }

  if(message?.type==='pos-protheus-cancel-run'){
    if(!/^https:\/\/erp(?:-corretora)?\.positiva\.com\.br\//i.test(String(sender?.url||''))||sender.frameId!==0){sendResponse({ok:false,error:'Origem invalida.'});return false;}
    cancelRoutineWork(sender.tab?.id,message.runToken).then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));return true;
  }
  if(message?.type==='pos-protheus-copy-error-log'){
    const url=String(sender?.url||'');
    const fileName=String(message.fileName||'');
    if(!/^https:\/\/erp(?:-corretora)?\.positiva\.com\.br\//i.test(url)||
      !/^Protheus_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-F0-9]{4}\.log$/i.test(fileName)){
      sendResponse({ok:false,error:'LOG invalido ou origem nao autorizada.'});return false;
    }
    try{
      chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',{action:'copyErrorLogFile',fileName},response=>{
        const error=chrome.runtime.lastError;
        sendResponse(error?{ok:false,error:error.message}:response||{ok:false,error:'Helper sem resposta.'});
      });
    }catch(error){sendResponse({ok:false,error:normalizeError(error)});}
    return true;
  }
  if (message && message.type === 'pos-protheus-trusted-hover') {
    const tabId = sender && sender.tab && sender.tab.id;
    (async () => {
      try { return await withRoutineWork(tabId,message.runToken,()=>dispatchTrustedHover(tabId, message.x, message.y, message.expectedTarget,message.runToken)); }
      catch (error) { return { ok: false, trusted: false, error: normalizeError(error) }; }
    })().then(sendResponse, (error) => sendResponse({ ok: false, trusted: false, error: normalizeError(error) }));
    return true;
  }
  if (message && message.type === 'pos-protheus-trusted-click') {
    const tabId = sender && sender.tab && sender.tab.id;
    (async () => {
      try {
        return await withRoutineWork(tabId,message.runToken,()=>dispatchTrustedClick(tabId, message.x, message.y, message.expectedTarget,message.runToken));
      } catch (error) {
        return { ok: false, trusted: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, trusted: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-trusted-double-click') {
    const tabId = sender && sender.tab && sender.tab.id;
    (async () => {
      try {
        return await withRoutineWork(tabId,message.runToken,()=>dispatchTrustedDoubleClick(tabId, message.x, message.y, message.expectedTarget,message.runToken));
      } catch (error) {
        return { ok: false, trusted: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, trusted: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-trusted-key') {
    const tabId = sender && sender.tab && sender.tab.id;
    (async () => {
      try {
        return await withRoutineWork(tabId,message.runToken,()=>dispatchTrustedKey(tabId, message.key, message.expectedTarget,message.runToken));
      } catch (error) {
        return { ok: false, trusted: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, trusted: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-trusted-text') {
    const tabId = sender && sender.tab && sender.tab.id;
    (async () => {
      try {
        return await withRoutineWork(tabId,message.runToken,()=>dispatchTrustedText(tabId, message.text, message.expectedTarget,message.runToken));
      } catch (error) {
        return { ok: false, trusted: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, trusted: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-recorder-start') {
    const tabId = sender && sender.tab && sender.tab.id;
    startRecorder(tabId).then(sendResponse, (error) => sendResponse({ ok: false, active: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-recorder-screenshot') {
    const tabId = sender && sender.tab && sender.tab.id;
    captureRecorderScreenshot(tabId, message.eventId, message.reason).then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-recorder-stop') {
    const tabId = sender && sender.tab && sender.tab.id;
    stopRecorder(tabId, { keepProtection: message.keepProtection === true }).then(sendResponse, (error) => sendResponse({ ok: false, active: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-filter-capture-start') {
    const tabId = sender && sender.tab && sender.tab.id;
    startFilterCapture(tabId).then(sendResponse, (error) => sendResponse({ ok: false, active: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-filter-capture-stop') {
    const tabId = sender && sender.tab && sender.tab.id;
    stopFilterCapture(tabId).then(sendResponse, (error) => sendResponse({ ok: false, active: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-invoice-cor') {
    (async()=>{
      const url=new URL(String(sender&&sender.url||'https://invalid.local/'));
      const env=url.origin==='https://erp-corretora.positiva.com.br'?'corretora':url.origin==='https://erp.positiva.com.br'?'administradora':'';
      if(!env||message.environment!==env||sender.frameId!==0||!Number.isInteger(sender?.tab?.id))return {ok:false,error:'Ambiente ADM/COR incorreto.'};
      if(message.action!=='finish')assertRoutineLive(sender.tab.id,message.runToken);
      const key='invoiceSelected_'+env+'_'+sender.tab.id, visualPrefix=key+'_visual_', visualKey=visualPrefix+encodeURIComponent(String(message.path||''));
      const clear=async()=>{const all=await chrome.storage.session.get(null);await chrome.storage.session.remove(Object.keys(all).filter(k=>k===key||k.startsWith(visualPrefix)));};
      const invoke=payload=>new Promise(resolve=>{assertRoutineLive(sender.tab.id,message.runToken);chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',payload,res=>{
        const err=chrome.runtime.lastError;resolve(err?{ok:false,error:err.message}:res||{ok:false,error:'Helper sem resposta.'});
      });});
      if(message.action==='select'){
        await clear();
        const result=await invoke({action:'selectInvoicePdf',environment:env});
        if(result.ok&&result.path&&!result.cancelled){const files=Array.isArray(result.files)?result.files:[result];await chrome.storage.session.set({[key]:{paths:files.map(f=>f.path),documentId:sender.documentId||null}});}
        return result;
      }
      if(message.action==='analyze'){
        const saved=await chrome.storage.session.get(key);
        const selection=saved[key];if(typeof message.path!=='string'||!message.path||selection?.documentId!==(sender.documentId||null)||!selection.paths?.includes(message.path))return {ok:false,error:'Selecione novamente o PDF antes de iniciar.'};
        await chrome.storage.session.set({[key]:{...selection,paths:selection.paths.filter(p=>p!==message.path)}});
        const result=await invoke({action:'analyzeInvoicePdf',environment:env,path:message.path});
        assertRoutineLive(sender.tab.id,message.runToken);
        if(result.ok&&/^[a-f0-9]{64}$/.test(result.fingerprint||''))await chrome.storage.session.set({[visualKey]:{path:message.path,fingerprint:result.fingerprint,pages:result.pages.length,documentId:sender.documentId||null,visualUsed:false,expires:Date.now()+1800000,attachmentExpires:Date.now()+43200000}});
        return result;
      }
      if(message.action==='visual'){
        const saved=(await chrome.storage.session.get(visualKey))[visualKey];
        if(!saved||saved.visualUsed||saved.path!==message.path||saved.fingerprint!==message.fingerprint||saved.documentId!==(sender.documentId||null)||Date.now()>saved.expires)return {ok:false,error:'Seleção visual expirada ou divergente.'};
        await chrome.storage.session.set({[visualKey]:{...saved,visualUsed:true}});
        return await invoke({action:'analyzeInvoicePdf',environment:env,path:saved.path,visual:'true',fingerprint:saved.fingerprint});
      }
      if(message.action==='preview'){
        const saved=(await chrome.storage.session.get(visualKey))[visualKey],index=message.pageIndex;
        if(!saved||saved.path!==message.path||saved.fingerprint!==message.fingerprint||saved.documentId!==(sender.documentId||null)||Date.now()>saved.expires||!Number.isInteger(index)||index<0||index>=saved.pages)return {ok:false,error:'Visualização expirada ou página inválida. Selecione novamente o PDF.'};
        return await invoke({action:'previewInvoicePdf',environment:env,path:saved.path,fingerprint:saved.fingerprint,pageIndex:String(index)});
      }
      if(message.action==='prepareAttachment'||message.action==='selectAttachment'){
        const saved=(await chrome.storage.session.get(visualKey))[visualKey];
        if(!saved||saved.path!==message.path||saved.fingerprint!==message.fingerprint||saved.documentId!==(sender.documentId||null)||Date.now()>saved.attachmentExpires||saved.attachmentUsed)return {ok:false,error:'PDF original não confirmado para anexar.'};
        const tab=await chrome.tabs.get(sender.tab.id);const win=await chrome.windows.get(tab.windowId);
        if(!tab.active||(message.action==='prepareAttachment'&&!win.focused))return {ok:false,error:'Mantenha a janela do Protheus em primeiro plano para anexar o PDF.'};
        if(message.action==='prepareAttachment'){
          const result=await invoke({action:'prepareInvoiceAttachment',environment:env,path:saved.path,fingerprint:saved.fingerprint});
          assertRoutineLive(sender.tab.id,message.runToken);
          if(result.ok&&result.owner)await chrome.storage.session.set({[visualKey]:{...saved,attachmentOwner:result.owner,attachmentPreparedAt:Date.now()}});
          return result;
        }
        if(!saved.attachmentOwner||Date.now()-saved.attachmentPreparedAt>60000)return {ok:false,error:'Seletor de arquivo não autorizado ou expirado.'};
        await chrome.storage.session.set({[visualKey]:{...saved,attachmentUsed:true}});
        return await invoke({action:'selectInvoiceAttachment',environment:env,path:saved.path,fingerprint:saved.fingerprint,owner:saved.attachmentOwner});
      }
      if(message.action==='finish'){await clear();return {ok:true};}
      return {ok:false,error:'Ação de nota inválida.'};
    })().then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));
    return true;
  }

  if (message && message.type === 'pos-protheus-monthly-extract-native') {
    (async()=>{
      const host=String(sender&&sender.url||'');
      const env=host.startsWith('https://erp-corretora.positiva.com.br/')?'corretora':
        host.startsWith('https://erp.positiva.com.br/')?'administradora':'';
      if(!env||message.environment!==env)return {ok:false,error:'Ambiente ADM/COR incorreto.'};
      if(!/^\d{2}\/\d{4}$/.test(String(message.month||'')))
        return {ok:false,error:'Competencia mensal invalida.'};
      const action=message.action==='prepare'?'prepareMonthlyStatementDestination':
        message.action==='save'?'saveMonthlyStatementPrintPreview':'';
      if(!action)return {ok:false,error:'Acao mensal invalida.'};
      const payload={action,environment:env,month:message.month};
      if(message.action==='save'){
        const printer=String(message.printer||'').trim();
        if(!/^(Microsoft (Print to PDF|Imprimir em PDF|Impress[aã]o em PDF)|Salvar como PDF|Save as PDF)$/i.test(printer))
          return {ok:false,error:'Impressora PDF nao confirmada.'};
        payload.printer=printer;
      }
      return await new Promise(resolve=>chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',payload,res=>{
        const error=chrome.runtime.lastError;
        resolve(error?{ok:false,error:error.message}:res&&typeof res==='object'?res:
          {ok:false,error:'Helper mensal nao retornou resposta.'});
      }));
    })().then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));
    return true;
  }

  if (message && message.type === 'pos-protheus-excel-sync') {
    (async () => {
      try {
        const payload = Object.assign({ action: 'syncInternalCommissions' }, message.payload || {});
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao iniciar o helper nativo do Excel.' });
              return;
            }
            resolve(response && typeof response === 'object' ? response : { ok: false, error: 'O helper nativo do Excel não retornou uma resposta válida.' });
          });
        });
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-jorge-read') {
    (async () => {
      try {
        const payload = Object.assign({ action: 'readJorgeReimbursementPdf' }, message.payload || {});
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao iniciar o helper nativo para leitura do PDF do Jorge.' });
              return;
            }
            resolve(response && typeof response === 'object' ? response : { ok: false, error: 'O helper nativo não retornou uma resposta válida para o PDF do Jorge.' });
          });
        });
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if(message?.type==='pos-protheus-jorge-file-select'||message?.type==='pos-protheus-jorge-file-import'){
    handleJorgeFileMessage(message,sender).then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));return true;
  }

  if(message?.type==='pos-protheus-iss-files-select'||message?.type==='pos-protheus-iss-files-status'){
    handleIssFilesMessage(message,sender).then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));return true;
  }

  if (message && message.type === 'pos-protheus-iss-corretora-read') {
    (async () => {
      try {
        const payload = Object.assign({ action: 'readIssCorretoraPdf' }, message.payload || {});
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao iniciar o helper nativo para leitura do PDF do ISS Corretora.' });
              return;
            }
            resolve(response && typeof response === 'object' ? response : { ok: false, error: 'O helper nativo não retornou uma resposta válida para o PDF do ISS Corretora.' });
          });
        });
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-iss-corretora-csv-read') {
    (async () => {
      try {
        const payload = Object.assign({ action: 'readIssCorretoraCsvSources' }, message.payload || {});
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao iniciar o helper nativo para leitura dos CSVs do ISS Corretora.' });
              return;
            }
            resolve(response && typeof response === 'object' ? response : { ok: false, error: 'O helper nativo não retornou uma resposta válida para os CSVs do ISS Corretora.' });
          });
        });
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-santander-cor-read') {
    (async () => {
      try {
        // O helper limita esta etapa a COR e à leitura do XLSX local, sem alterar o ERP.
        const payload = { action: 'readSantanderPayments', environment: 'COR', date: message && message.date };
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao ler o Excel Santander COR pelo helper.' });
              return;
            }
            resolve(response && typeof response === 'object'
              ? response : { ok: false, error: 'O helper não retornou dados válidos do Santander COR.' });
          });
        });
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-santander-adm-payments-read') {
    (async () => {
      const senderUrl=String(sender && sender.url || '');
      if(!/^https:\/\/erp\.positiva\.com\.br\//i.test(senderUrl))
        return {ok:false,error:'Santander ADM: leitura permitida somente no ERP Administradora.'};
      const payload={action:'readSantanderPayments',environment:'ADM',date:message && message.date};
      return await new Promise(resolve=>{
        chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',payload,(response)=>{
          const err=chrome.runtime.lastError;
          resolve(err?{ok:false,error:err.message||'Falha ao ler Pagamentos ADM.'}:
            response&&typeof response==='object'?response:{ok:false,error:'Leitor ADM não retornou dados de pagamentos.'});
        });
      });
    })().then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));
    return true;
  }

  if (message && message.type === 'pos-protheus-santander-adm-bank-read') {
    (async () => {
      // ADM e COR permanecem isoladas por dominio e pasta/arquivo.
      const senderUrl=String(sender && sender.url || '');
      if(!/^https:\/\/erp\.positiva\.com\.br\//i.test(senderUrl))
        return {ok:false,error:'ADM: rotina autorizada somente no ERP Administradora.'};
      const payload={action:'readSantanderBankStatement',environment:'ADM',date:message && message.date};
      return await new Promise(resolve=>{
        chrome.runtime.sendNativeMessage('com.positiva.protheus_excel',payload,(response)=>{
          const err=chrome.runtime.lastError;
          resolve(err?{ok:false,error:err.message||'Falha ao ler Extrato ADM.'}:
            response&&typeof response==='object'?response:{ok:false,error:'Helper ADM não retornou dados.'});
        });
      });
    })().then(sendResponse,error=>sendResponse({ok:false,error:normalizeError(error)}));
    return true;
  }

  if (message && message.type === 'pos-protheus-santander-cor-bank-read') {
    (async () => {
      try {
        const payload = { action: 'readSantanderBankStatement', environment: 'COR', date: message && message.date };
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao ler o extrato de conta COR.' });
              return;
            }
            resolve(response && typeof response === 'object'
              ? response : { ok: false, error: 'O leitor não retornou dados válidos do extrato de conta.' });
          });
        });
      } catch (error) { return { ok: false, error: normalizeError(error) }; }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (message && message.type === 'pos-protheus-soomar-read') {
    (async () => {
      try {
        const payload = Object.assign({ action: 'readSoomarExpenses' }, message.payload || {});
        return await new Promise((resolve) => {
          chrome.runtime.sendNativeMessage('com.positiva.protheus_excel', payload, (response) => {
            const lastError = chrome.runtime.lastError;
            if (lastError) {
              resolve({ ok: false, error: lastError.message || 'Falha ao iniciar o helper nativo para leitura do Soomar.' });
              return;
            }
            resolve(response && typeof response === 'object' ? response : { ok: false, error: 'O helper nativo não retornou uma resposta válida para o Soomar.' });
          });
        });
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    })().then(sendResponse, (error) => sendResponse({ ok: false, error: normalizeError(error) }));
    return true;
  }

  if (!message || message.type !== 'pos-protheus-background-protection') return false;
  const tabId = sender && sender.tab && sender.tab.id;

  (async () => {
    try {
      if (message.action === 'start') return await withRoutineWork(tabId,message.runToken,()=>startProtection(tabId));
      if (message.action === 'refresh') return await withRoutineWork(tabId,message.runToken,()=>reassertProtection(tabId));
      if (message.action === 'stop') return await stopProtection(tabId);
      if (message.action === 'status') return getProtectionStatus(tabId);
      throw new Error('Ação de proteção desconhecida.');
    } catch (error) {
      return { ok: false, active: false, error: normalizeError(error) };
    }
  })().then(sendResponse, (error) => sendResponse({ ok: false, active: false, error: normalizeError(error) }));

  return true;
});

chrome.debugger.onEvent.addListener((source, method, params) => {
  const tabId = source && source.tabId;
  if (!Number.isInteger(tabId) || !recorderSessions.has(tabId)) return;
  if (method === 'Network.requestWillBeSent' ||
      method === 'Network.responseReceived' ||
      method === 'Network.webSocketCreated' ||
      method === 'Network.webSocketFrameSent' ||
      method === 'Network.webSocketFrameReceived' ||
      method === 'Network.webSocketClosed' ||
      method === 'Network.loadingFailed') {
    pushRecorderNetworkEvent(tabId, method, params);
  }
});

chrome.debugger.onDetach.addListener((source, reason) => {
  const tabId = source && source.tabId;
  if (!Number.isInteger(tabId)) return;
  const session = protectionSessions.get(tabId);
  if (session && session.timer) {
    try { clearInterval(session.timer); } catch (_) {}
  }
  protectionSessions.delete(tabId);
  recorderSessions.delete(tabId);
});

function invoiceSessionKeysForTab(keys,tabId){
  const prefixes=['corretora','administradora'].map(env=>'invoiceSelected_'+env+'_'+tabId);
  return keys.filter(k=>k==='invoiceCorSelected_'+tabId||k==='invoiceCorSelected_'+tabId+'_visual'||
    prefixes.some(p=>k===p||k.startsWith(p+'_visual_')));
}
chrome.tabs.onRemoved.addListener((tabId) => {
  cancelledRoutineTokens.delete(tabId);routineWork.delete(tabId);
  chrome.storage.session.remove([reimbursementPickerKey(tabId),reimbursementArmKey(tabId)]).catch(()=>{});
  chrome.storage.session.get(null).then(all=>chrome.storage.session.remove(invoiceSessionKeysForTab(Object.keys(all),tabId))).catch(()=>{});
  const session = protectionSessions.get(tabId);
  if (session && session.timer) {
    try { clearInterval(session.timer); } catch (_) {}
  }
  protectionSessions.delete(tabId);
  recorderSessions.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!protectionSessions.has(tabId)) return;
  if (changeInfo && changeInfo.status === 'complete') reassertProtection(tabId);
});

chrome.runtime.onInstalled.addListener(() => {
  injectIntoOpenProtheus();
});

chrome.runtime.onStartup.addListener(() => {
  injectIntoOpenProtheus();
});

// Também executa quando o service worker nasce após "Recarregar" em edge://extensions.
injectIntoOpenProtheus();

// Export interno apenas para testes Node; não interfere no service worker do Edge.
if (typeof globalThis !== 'undefined') {
  globalThis.__PosProtheusBackground = {
    startProtection,
    stopProtection,
    reassertProtection,
    getProtectionStatus,
    startRecorder,
    stopRecorder,
    captureRecorderScreenshot,
    startFilterCapture,
    stopFilterCapture,
    sanitizeCaptureHeaders,
    sanitizeCapturePayloadText
  };
}

// Alternativa ao F11, reservado pelo navegador em algumas instalações.
chrome.commands?.onCommand.addListener(async(command,tab)=>{
  if(command!=='cancel-protheus')return;
  try{const target=tab|| (await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0];const lease=reimbursementUploadLeases.get(target?.id);if(lease){let stopped=cancelledRoutineTokens.get(lease.source);if(!stopped){stopped=new Set();cancelledRoutineTokens.set(lease.source,stopped);}stopped.add(lease.token);await chrome.tabs.sendMessage(lease.source,{type:'pos-protheus-emergency-command'});}else if(Number.isInteger(target?.id)&&/^https:\/\/erp(?:-corretora)?\.positiva\.com\.br\//i.test(target.url||''))await chrome.tabs.sendMessage(target.id,{type:'pos-protheus-emergency-command'});}catch(_){}
});
