(() => {
  if (window.top !== window) return;

  const EXTENSION_VERSION = '5.20.12';
  const existingRuntime = window.__PosProtheusContentRuntime;
  const sameVersion = !!(existingRuntime && existingRuntime.initialized === true && existingRuntime.version === EXTENSION_VERSION);
  if (sameVersion) return; // same-version reinjection

  if (existingRuntime && typeof existingRuntime.cleanup === 'function') {
    try { existingRuntime.cleanup('runtime-replaced'); } catch (_) {}
  } else {
    try { if (typeof window.__PosProtheusUiCleanup === 'function') window.__PosProtheusUiCleanup('runtime-replaced'); } catch (_) {}
  }

  const api = window.PosProtheusAutomation;
  const diagnosticApi = window.PosProtheusDiagnostic || {
    EXPECTED_DIRECTORY: 'C:\\Users\\Alexandre Mallorca\\Documents\\Projetos TI\\ProtheusAutomations\\Logs',
    describeEventTarget: () => ({ tag: 'unknown' }),
    sanitizeKeyboardEvent: () => ({ key: '[unknown]', editable: false, ctrl: false, alt: false, shift: false, meta: false }),
    createDiagnosticLogger: () => ({
      init: async () => ({ supported: false, permission: 'unavailable', directoryVerified: false, pendingLines: 0 }),
      authorizeDirectory: async () => { throw new Error('Diagnóstico de arquivo indisponível.'); },
      startRun: async () => null,
      stopRun: async () => null,
      log: () => {},
      flush: async () => false,
      getState: () => ({ supported: false, permission: 'unavailable', directoryVerified: false, pendingLines: 0 }),
      isActive: () => false
    })
  };
  if (!api || !document.body) return;


  const menu = api.getMenuDefinition();
  const environmentProbeText = (() => {
    try { return String(document.body.innerText || document.body.textContent || ''); } catch (_) { return ''; }
  })();
  const protheusEnvironment = api.resolveProtheusEnvironment(window.location.hostname, environmentProbeText);
  const routines = api.getRoutineDefinitions(protheusEnvironment);

  const DEBUG_PANEL_ID = 'positiva-protheus-debug-panel';
  const DEBUG_STATUS_ID = 'positiva-protheus-debug-status';
  const DEBUG_ELAPSED_ID = 'positiva-protheus-debug-elapsed';
  const DEBUG_UPDATED_ID = 'positiva-protheus-debug-updated';
  const DEBUG_CANCEL_ID = 'positiva-protheus-debug-cancel';
  const DEBUG_LOG_STATUS_ID = 'positiva-protheus-debug-log-status';
  const DEBUG_LOG_AUTH_ID = 'positiva-protheus-debug-log-authorize';
  const DEBUG_RECORDER_ID = 'positiva-protheus-general-recorder';
  const RECORDER_MAX_EVENTS = 2000;
  const RECORDER_MAX_MUTATION_BATCHES = 1000;
  const RECORDER_MAX_CHECKPOINTS = 250;
  const RECORDER_MAX_SCREENSHOTS = 120;
  const UI_MOTION_STYLE_ID = 'positiva-protheus-ui-motion-styles';
  const RUN_OPTIONS_ID = 'positiva-protheus-run-options';
  const LAUNCHER_FINAL_LEFT_PX = 16;
  const LAUNCHER_SIZE_PX = 44;
  const LAUNCHER_BOTTOM_PX = 16;
  const LAUNCHER_PROXIMITY_PX = 60;

  let runningController = null;
  let debugTimer = null;
  let debugStepStartedAt = Date.now();
  let debugCurrentStatus = 'Aguardando início da rotina.';
  let debugLogStatus = null;
  let debugLogAuthorize = null;
  let loggerState = null;
  let driftTimer = null;
  let lastDriftTickAt = 0;
  let backgroundProtectionActive = false;
  let debugBackgroundStatus = null;
  let runningAbortOrigin = 'none';
  let generalRecorderActive = false;
  let recorderStartedAt = '';
  let recorderStartSnapshot = null;
  let recorderEvents = [];
  let recorderMutations = [];
  let recorderCheckpoints = [];
  let recorderScreenshots = [];
  let recorderObservers = [];
  let recorderObservedRoots = new WeakSet();
  let recorderMutationBuffer = [];
  let recorderMutationTimer = null;
  let recorderScreenshotTimer = null;
  let recorderPendingScreenshot = null;
  let recorderElementStates = new WeakMap();
  let recorderNextEventId = 0;
  let recorderTruncated = { events: false, mutations: false, checkpoints: false, screenshots: false, network: false };
  let recorderLimitLogged = new Set();
  let debugRecorderButton = null;
  let debugRecorderStatus = null;
  let menuRecorderButton = null;

  document.getElementById(UI_MOTION_STYLE_ID)?.remove();
  const motionStyle = document.createElement('style');
  motionStyle.id = UI_MOTION_STYLE_ID;
  motionStyle.textContent = `
    #${DEBUG_PANEL_ID} {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translate3d(0, 12px, 0) scale(.985);
      transform-origin: right bottom;
      transition:
        opacity 220ms ease,
        transform 300ms cubic-bezier(.16, 1, .3, 1),
        visibility 0s linear 300ms;
      will-change: opacity, transform;
    }

    #${DEBUG_PANEL_ID}.pos-ui-debug-visible {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transform: translate3d(0, 0, 0) scale(1);
      transition-delay: 0s;
    }

    .pos-ui-menu-panel {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translate3d(0, 9px, 0) scale(.965);
      transform-origin: left bottom;
      transition:
        opacity 170ms ease,
        transform 220ms cubic-bezier(.4, 0, .2, 1),
        visibility 0s linear 220ms;
      will-change: opacity, transform;
    }

    .pos-ui-menu-panel.pos-ui-panel-open {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transform: translate3d(0, 0, 0) scale(1);
      animation: posMenuOpen 310ms cubic-bezier(.16, 1, .3, 1) both;
      transition-delay: 0s;
    }

    @keyframes posMenuOpen {
      0% { opacity: 0; transform: translate3d(0, 10px, 0) scale(.955); }
      72% { opacity: 1; transform: translate3d(0, -1px, 0) scale(1.008); }
      100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    }

    .pos-ui-launcher {
      transform: translateX(-80%);
      scale: 1;
      transition:
        transform 260ms cubic-bezier(.4, 0, .2, 1),
        scale 110ms ease,
        box-shadow 180ms ease,
        border-color 180ms ease;
      will-change: transform, scale;
    }

    .pos-ui-launcher:hover {
      border-color: #94acba !important;
      box-shadow: 0 7px 20px rgba(0, 0, 0, .23) !important;
      scale: 1.025;
    }

    .pos-ui-launcher.pos-ui-launcher-expanded {
      transform: translateX(16px);
      animation: posLauncherReveal 390ms cubic-bezier(.16, 1, .3, 1) both;
      border-color: #94acba !important;
      box-shadow: 0 7px 20px rgba(0, 0, 0, .23) !important;
    }

    .pos-ui-launcher:active {
      scale: .93;
    }

    @keyframes posLauncherReveal {
      0% { transform: translateX(-80%); }
      72% { transform: translateX(19px); }
      100% { transform: translateX(16px); }
    }

    .pos-ui-routine {
      position: relative;
      transition:
        background-color 160ms ease,
        color 160ms ease,
        transform 180ms cubic-bezier(.16, 1, .3, 1),
        box-shadow 180ms ease;
      transform: translateX(0) scale(1);
    }

    .pos-ui-routine:hover:not(:disabled) {
      background: #eef6fb !important;
      transform: translateX(3px) scale(1);
      box-shadow: inset 3px 0 0 rgba(0, 121, 184, .42);
    }

    .pos-ui-routine:active:not(:disabled) {
      transform: translateX(2px) scale(.985);
      background: #e5f2f9 !important;
    }

    .pos-ui-routine:focus-visible {
      outline: 2px solid rgba(0, 121, 184, .42);
      outline-offset: -2px;
    }

    .pos-ui-routine:disabled {
      transform: none;
      box-shadow: none;
    }

    .pos-ui-run-options-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      box-sizing: border-box;
      background: rgba(5, 31, 49, .20);
      backdrop-filter: blur(2px);
      opacity: 0;
      transition: opacity 150ms ease;
    }

    .pos-ui-run-options-backdrop.pos-ui-run-options-visible {
      opacity: 1;
    }

    .pos-ui-run-options-card {
      width: min(390px, calc(100vw - 40px));
      box-sizing: border-box;
      padding: 18px;
      border: 1px solid #d3dce2;
      border-radius: 14px;
      background: #fff;
      box-shadow: 0 18px 55px rgba(0,0,0,.24);
      transform: translateY(9px) scale(.97);
      transition: transform 220ms cubic-bezier(.16, 1, .3, 1);
    }

    .pos-ui-run-options-visible .pos-ui-run-options-card {
      transform: translateY(0) scale(1);
    }

    @media (prefers-reduced-motion: reduce) {
      #${DEBUG_PANEL_ID},
      .pos-ui-menu-panel,
      .pos-ui-launcher,
      .pos-ui-routine,
      .pos-ui-run-options-backdrop,
      .pos-ui-run-options-card {
        animation: none !important;
        transition-duration: 0.01ms !important;
        transition-delay: 0ms !important;
      }

      .pos-ui-launcher.pos-ui-launcher-expanded {
        transform: translateX(16px);
      }
    }
  `;
  (document.head || document.documentElement || document.body).appendChild(motionStyle);

  function isPointerWithinLauncherRange(clientX, clientY, viewportHeight) {
    const x = Number(clientX);
    const y = Number(clientY);
    const height = Number(viewportHeight);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(height) || height <= 0 || x < 0 || y < 0 || y > height) {
      return false;
    }

    const finalRight = LAUNCHER_FINAL_LEFT_PX + LAUNCHER_SIZE_PX;
    const finalBottom = height - LAUNCHER_BOTTOM_PX;
    const finalTop = finalBottom - LAUNCHER_SIZE_PX;

    return x <= finalRight + LAUNCHER_PROXIMITY_PX
      && y >= Math.max(0, finalTop - LAUNCHER_PROXIMITY_PX)
      && y <= Math.min(height, finalBottom + LAUNCHER_PROXIMITY_PX);
  }

  const runtimeHandle = { version: EXTENSION_VERSION, initialized: true, cleanup: null };
  window.__PosProtheusContentRuntime = runtimeHandle;

  function renderBackgroundProtection(state) {
    if (!debugBackgroundStatus) return;
    const current = state || {};
    if (current.active && current.ok !== false) {
      debugBackgroundStatus.textContent = 'Segundo plano: protegido via Edge/CDP';
      debugBackgroundStatus.style.color = '#227a40';
      return;
    }
    if (current.error) {
      debugBackgroundStatus.textContent = 'Segundo plano: ' + String(current.error);
      debugBackgroundStatus.style.color = '#a12622';
      return;
    }
    debugBackgroundStatus.textContent = 'Segundo plano: proteção inativa';
    debugBackgroundStatus.style.color = '#53616a';
  }

  function sendBackgroundProtection(action) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
          resolve({ ok: false, active: false, error: 'API da extensão do Edge indisponível nesta tela.' });
          return;
        }
        chrome.runtime.sendMessage({
          type: 'pos-protheus-background-protection',
          action
        }, (response) => {
          const runtimeError = chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, active: false, error: runtimeError.message || 'Falha na comunicação com o service worker.' });
            return;
          }
          resolve(response || { ok: false, active: false, error: 'O service worker não retornou resposta.' });
        });
      } catch (error) {
        resolve({ ok: false, active: false, error: error && error.message ? String(error.message) : 'Falha ao acionar proteção de segundo plano.' });
      }
    });
  }


  function markIssTrustedTarget(element, protectInput, options) {
    const native = api.getNativeActionTarget(element);
    if (!native || !native.isConnected || typeof native.getRootNode !== 'function') throw new Error('ISS: alvo desconectado.');
    // A lupa do menu principal é um <button> no light DOM de cGet.
    // Para esse único caso, proteger o filho direto do wa-text-input.
    const monthlyLightLookup = String(native.tagName || '').toUpperCase() === 'BUTTON'
      && String(native.getAttribute('class') || '').split(/\s+/).includes('button-image')
      && /fwskin_icon_lookup/i.test(String(native.getAttribute('style') || ''))
      && String(native.parentElement?.tagName || '').toUpperCase() === 'WA-TEXT-INPUT'
      && native.parentElement?.getAttribute('name') === 'cGet'
      && String(native.parentElement?.shadowRoot?.querySelector('input')?.value || '').trim() === 'Extrato Bancario';
    const host = monthlyLightLookup ? native.parentElement : native.getRootNode().host;
    if (!host) throw new Error('ISS: controle nativo sem host identificado.');
    const attr = 'data-pos-protheus-target';
    const previous = native.getAttribute(attr);
    const token = 'iss-' + crypto.randomUUID();
    const gridNavigation = options?.gridNavigation === true;
    if (gridNavigation && (!protectInput || !options.settlementGridRow ||
        String(host.tagName).toUpperCase() !== 'WA-TGRID' ||
        !native.matches('.horizontal-scroll[tabindex]')))
      throw new Error('Santander ADM: alvo de navegação inválido.');
    let events = null;
    if (gridNavigation) {
      let blocked = false;
      const capture = event => {
        if (event.composedPath()[0] === native && native.isConnected &&
            native.getRootNode().activeElement === native && ['ArrowUp','ArrowDown'].includes(event.key)) return;
        blocked = true;
        event.preventDefault(); event.stopImmediatePropagation();
      };
      native.ownerDocument.addEventListener('keydown', capture, true);
      events = { blocked: () => blocked, release: () => native.ownerDocument.removeEventListener('keydown', capture, true) };
    } else if (protectInput) events = api.armIssInputEventGuard(element);
    native.setAttribute(attr, token);
    return {
      blocked: () => !!events && events.blocked(),
      expectedTarget: {
        token,
        hostId: host.getAttribute('id'),
        hostType: host.getAttribute('type') || '',
        hostPicture: host.getAttribute('picture') || '',
        hostName: host.getAttribute('name') || '',
        ensureChecked: !protectInput && String(host.tagName || '').toUpperCase() === 'WA-CHECKBOX',
        value: String(native.value),
        selectionStart: native.selectionStart,
        selectionEnd: native.selectionEnd,
        ensureVisible: !(options && options.noScroll),
        monthlyLightLookup: monthlyLightLookup,
        settlementGridRow: options?.settlementGridRow || null,
        gridNavigation
      },
      release() {
        if (events) events.release();
        if (native.getAttribute(attr) !== token) return;
        if (previous === null) native.removeAttribute(attr);
        else native.setAttribute(attr, previous);
      }
    };
  }

  async function sendTrustedClick(element, options) {
    let guard = null;
    try {
      if (!element) return false;
      const nativeTarget = api && typeof api.getNativeActionTarget === 'function' ? api.getNativeActionTarget(element) : element;
      if (!nativeTarget || typeof nativeTarget.getBoundingClientRect !== 'function') return false;
      const anchor = options && options.issGuard ? api.getIssTrustedClickAnchor(element) : nativeTarget;
      if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return false;
      try {
        if (!(options && options.noScroll) && typeof anchor.scrollIntoView === 'function') anchor.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (_) {}
      try {
        if (!(options && options.issGuard) && typeof nativeTarget.focus === 'function') {
          try { nativeTarget.focus({ preventScroll: true }); } catch (_) { try { nativeTarget.focus(); } catch (_) {} }
        }
      } catch (_) {}
      const rect = anchor.getBoundingClientRect();
      const x = Number(rect && rect.left) + (Number(rect && rect.width) / 2);
      const y = Number(rect && rect.top) + (Number(rect && rect.height) / 2);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      if (options && options.issGuard) guard = markIssTrustedTarget(element, false, options);

      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'pos-protheus-trusted-click', x, y, expectedTarget: guard && guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha no clique confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_CLICK', 'Resultado do clique confiável via Edge/CDP.', response);
      return !!(response && response.ok === true);
    } catch (error) {
      diagnosticLogger.log('TRUSTED_CLICK_FAIL', 'Falha ao executar clique confiável via Edge/CDP.', { message: String(error && error.message || error) });
      return false;
    } finally {
      if (guard) guard.release();
    }
  }

  async function sendTrustedHover(element) {
    let guard = null;
    try {
      if (!element) return false;
      const anchor = api.getIssTrustedClickAnchor(element);
      if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return false;
      guard = markIssTrustedTarget(element);
      const rect = anchor.getBoundingClientRect();
      const x = Number(rect && rect.left) + (Number(rect && rect.width) / 2);
      const y = Number(rect && rect.top) + (Number(rect && rect.height) / 2);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'pos-protheus-trusted-hover', x, y, expectedTarget: guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          resolve(runtimeError ? { ok: false, error: runtimeError.message || 'Falha no hover confiável.' } :
            (result || { ok: false, error: 'Sem resposta do service worker.' }));
        });
      });
      diagnosticLogger.log('TRUSTED_HOVER', 'Resultado do hover confiável via Edge/CDP.', response);
      return !!(response && response.ok === true);
    } catch (error) {
      diagnosticLogger.log('TRUSTED_HOVER_FAIL', 'Falha ao executar hover confiável via Edge/CDP.', { message: String(error && error.message || error) });
      return false;
    } finally {
      if (guard) guard.release();
    }
  }


  async function sendTrustedDoubleClick(element) {
    try {
      if (!element) return false;
      const nativeTarget = api && typeof api.getNativeActionTarget === 'function' ? api.getNativeActionTarget(element) : element;
      if (!nativeTarget || typeof nativeTarget.getBoundingClientRect !== 'function') return false;
      try {
        if (typeof nativeTarget.scrollIntoView === 'function') nativeTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (_) {}
      const rect = nativeTarget.getBoundingClientRect();
      const x = Number(rect && rect.left) + (Number(rect && rect.width) / 2);
      const y = Number(rect && rect.top) + (Number(rect && rect.height) / 2);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'pos-protheus-trusted-double-click', x, y }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha no duplo clique confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_DOUBLE_CLICK', 'Resultado do duplo clique confiável via Edge/CDP.', response);
      return !!(response && response.ok === true);
    } catch (error) {
      diagnosticLogger.log('TRUSTED_DOUBLE_CLICK_FAIL', 'Falha ao executar duplo clique confiável via Edge/CDP.', { message: String(error && error.message || error) });
      return false;
    }
  }

  async function sendTrustedKey(key, expectedControl, options) {
    let guard = null;
    try {
      if (expectedControl) guard = markIssTrustedTarget(expectedControl, true, options);
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'pos-protheus-trusted-key', key: String(key || ''), expectedTarget: guard && guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha na tecla confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_KEY', 'Resultado da tecla confiável via Edge/CDP.', response);
      if (guard && guard.blocked()) diagnosticLogger.log('ISS_INPUT_GUARD_BLOCKED', 'Evento de tecla bloqueado antes de atingir outro campo.');
      return !!(response && response.ok === true) && !(guard && guard.blocked());
    } catch (error) {
      diagnosticLogger.log('TRUSTED_KEY_FAIL', 'Falha ao executar tecla confiável via Edge/CDP.', { message: String(error && error.message || error), key: String(key || '') });
      return false;
    } finally {
      if (guard) guard.release();
    }
  }

  async function sendTrustedText(text, expectedControl) {
    let guard = null;
    try {
      if (expectedControl) guard = markIssTrustedTarget(expectedControl, true);
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'pos-protheus-trusted-text', text: String(text == null ? '' : text), expectedTarget: guard && guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha na digitação confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_TEXT', 'Resultado da digitação confiável via Edge/CDP.', response);
      if (guard && guard.blocked()) diagnosticLogger.log('ISS_INPUT_GUARD_BLOCKED', 'Evento de texto bloqueado antes de atingir outro campo.');
      return !!(response && response.ok === true) && !(guard && guard.blocked());
    } catch (error) {
      diagnosticLogger.log('TRUSTED_TEXT_FAIL', 'Falha ao executar digitação confiável via Edge/CDP.', { message: String(error && error.message || error) });
      return false;
    } finally {
      if (guard) guard.release();
    }
  }

  async function startBackgroundProtection() {
    setDebugStatus('Ativando proteção de segundo plano do Edge...');
    const result = await sendBackgroundProtection('start');
    renderBackgroundProtection(result);
    diagnosticLogger.log('BACKGROUND', 'Resultado ao ativar proteção de segundo plano.', result);
    if (!result || result.ok !== true || result.active !== true) {
      throw new Error('Proteção de segundo plano não pôde ser ativada: ' + String(result && result.error || 'sem confirmação do Edge'));
    }
    backgroundProtectionActive = true;
    return result;
  }

  async function stopBackgroundProtection() {
    if (!backgroundProtectionActive) return { ok: true, active: false };
    const result = await sendBackgroundProtection('stop');
    diagnosticLogger.log('BACKGROUND', 'Resultado ao desativar proteção de segundo plano.', result);
    backgroundProtectionActive = false;
    renderBackgroundProtection(result);
    return result;
  }

  function renderLoggerState(state) {
    loggerState = state || loggerState || {};
    if (!debugLogStatus || !debugLogAuthorize) return;
    const current = loggerState || {};
    if (!current.supported) {
      debugLogStatus.textContent = 'Logs: memória apenas (seletor de pasta indisponível)';
      debugLogAuthorize.style.display = 'none';
      return;
    }
    if (current.permission === 'granted' && current.directoryVerified) {
      debugLogStatus.textContent = 'Logs: autorizado' + (current.runId ? ' · RUN ' + current.runId : '') + (current.pendingLines ? ' · fila ' + current.pendingLines : '') + (current.clipboardStatus ? ' · ' + current.clipboardStatus : '') + (current.retentionError ? ' · limpeza pendente' : '');
      debugLogAuthorize.textContent = 'Trocar pasta';
      debugLogAuthorize.style.display = 'inline-block';
      debugLogAuthorize.disabled = false;
      return;
    }
    debugLogStatus.textContent = current.lastError
      ? 'Logs: ' + current.lastError
      : 'Logs: pasta ainda não autorizada';
    debugLogAuthorize.textContent = 'Autorizar pasta de logs';
    debugLogAuthorize.style.display = 'inline-block';
    debugLogAuthorize.disabled = false;
  }

  const diagnosticLogger = diagnosticApi.createDiagnosticLogger({
    window,
    indexedDB: window.indexedDB,
    onStateChange: renderLoggerState,
    onCopyErrorLog: (fileName) => new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({type:'pos-protheus-copy-error-log',fileName},(result)=>{
          const error=chrome.runtime.lastError;
          resolve(error?{ok:false,error:error.message}:result||{ok:false});
        });
      } catch(error){resolve({ok:false,error:String(error)});}
    })
  });

  function runtimeState() {
    let focus = false;
    try { focus = document.hasFocus(); } catch (_) {}
    return {
      visibility: String(document.visibilityState || 'unknown'),
      focus,
      href: String((window.location && window.location.href) || (typeof location !== 'undefined' && location.href) || '')
    };
  }

  function formatClock(date) {
    const pad = (value) => String(value).padStart(2, '0');
    return pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
  }

  function formatElapsed(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = (value) => String(value).padStart(2, '0');
    return hours > 0
      ? pad(hours) + ':' + pad(minutes) + ':' + pad(seconds)
      : pad(minutes) + ':' + pad(seconds);
  }

  function isRecorderElementVisible(element) {
    if (!element || element.hidden) return false;
    try {
      const style = window.getComputedStyle(element);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch (_) {
      return false;
    }
  }

  function compactRecorderText(value, maxLength) {
    const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    const limit = Math.max(40, Number(maxLength) || 500);
    return text.length > limit ? text.slice(0, limit) + '…' : text;
  }

  function isRecorderSensitiveHint(value) {
    return /password|passwd|senha|token|secret|authorization|cookie|credential|credencial|api[-_]?key|session[-_]?key/i.test(String(value || ''));
  }

  function isRecorderSensitiveElement(element) {
    if (!element || element.nodeType !== 1) return false;
    try {
      const type = String(element.getAttribute('type') || element.type || '').toLowerCase();
      if (type === 'password') return true;
      const hint = [
        element.getAttribute('name'), element.getAttribute('id'), element.getAttribute('autocomplete'),
        element.getAttribute('aria-label'), element.getAttribute('placeholder'), element.getAttribute('caption'),
        element.getAttribute('title')
      ].filter(Boolean).join(' ');
      return isRecorderSensitiveHint(hint);
    } catch (_) {
      return false;
    }
  }

  function sanitizeRecorderValue(value, elementOrHint) {
    const sensitive = elementOrHint && elementOrHint.nodeType === 1
      ? isRecorderSensitiveElement(elementOrHint)
      : isRecorderSensitiveHint(elementOrHint);
    if (sensitive) return '[REDACTED]';
    return compactRecorderText(value, 6000);
  }

  function getRecorderAttributes(element) {
    const attributes = {};
    if (!element || !element.attributes) return attributes;
    try {
      const elementSensitive = isRecorderSensitiveElement(element);
      for (const attr of Array.from(element.attributes)) {
        const name = String(attr.name || '');
        let value = String(attr.value == null ? '' : attr.value);
        if (isRecorderSensitiveHint(name) || (elementSensitive && /^(value|data-value)$/i.test(name))) value = '[REDACTED]';
        else value = compactRecorderText(value, 5000);
        attributes[name] = value;
      }
    } catch (_) {}
    return attributes;
  }

  function sanitizeRecorderHtml(element) {
    if (!element || element.nodeType !== 1) return '';
    try {
      const clone = element.cloneNode(true);
      const nodes = [clone].concat(Array.from(clone.querySelectorAll ? clone.querySelectorAll('*') : []));
      for (const node of nodes) {
        if (!node || node.nodeType !== 1) continue;
        const sensitive = isRecorderSensitiveElement(node);
        for (const attr of Array.from(node.attributes || [])) {
          const name = String(attr.name || '');
          if (isRecorderSensitiveHint(name) || (sensitive && /^(value|data-value)$/i.test(name))) {
            try { node.setAttribute(name, '[REDACTED]'); } catch (_) {}
          }
        }
        if (sensitive && 'value' in node) {
          try { node.value = '[REDACTED]'; } catch (_) {}
        }
      }
      return compactRecorderText(clone.outerHTML || '', 16000);
    } catch (_) {
      try {
        let html = String(element.outerHTML || '');
        if (isRecorderSensitiveElement(element)) html = html.replace(/\svalue=(['"])[\s\S]*?\1/gi, ' value="[REDACTED]"');
        return compactRecorderText(html, 16000);
      } catch (_) { return ''; }
    }
  }

  function getRecorderPrimaryNative(element) {
    if (!element || !element.shadowRoot) return null;
    try {
      return element.shadowRoot.querySelector('input, textarea, select, button, [role="button"], [role="checkbox"], [role="combobox"]');
    } catch (_) { return null; }
  }

  function readRecorderElementState(element) {
    if (!element || element.nodeType !== 1) return null;
    const native = getRecorderPrimaryNative(element);
    const source = native || element;
    let value = '';
    let checked = null;
    let selectedIndex = null;
    let selectedText = '';
    try {
      value = source.value == null ? '' : String(source.value);
      checked = typeof source.checked === 'boolean' ? source.checked : null;
      selectedIndex = Number.isInteger(source.selectedIndex) ? source.selectedIndex : null;
      if (selectedIndex != null && selectedIndex >= 0 && source.options && source.options[selectedIndex]) {
        selectedText = String(source.options[selectedIndex].textContent || source.options[selectedIndex].label || '');
      }
    } catch (_) {}
    return {
      value: sanitizeRecorderValue(value, source),
      checked,
      selectedIndex,
      selectedText: sanitizeRecorderValue(selectedText, source),
      disabled: source.disabled === true || element.disabled === true,
      readOnly: source.readOnly === true || element.readOnly === true
    };
  }

  function recorderNodeLabel(node) {
    if (!node || node.nodeType !== 1) return '';
    const tag = String(node.tagName || '').toLowerCase();
    const id = String(node.id || '');
    const name = String(node.getAttribute && node.getAttribute('name') || '');
    const caption = compactRecorderText(node.getAttribute && node.getAttribute('caption') || '', 80);
    const title = compactRecorderText(node.getAttribute && node.getAttribute('title') || '', 80);
    let part = tag || 'element';
    if (id) part += '#' + id;
    if (name) part += '[name="' + name + '"]';
    else if (caption) part += '[caption="' + caption + '"]';
    else if (title) part += '[title="' + title + '"]';
    return part;
  }

  function buildRecorderDomPath(element) {
    const parts = [];
    let current = element;
    let guard = 0;
    while (current && guard++ < 24) {
      if (current.nodeType === 1) parts.unshift(recorderNodeLabel(current));
      let parent = current.parentElement || null;
      if (!parent && current.getRootNode) {
        const root = current.getRootNode();
        if (root && root.host) {
          parts.unshift('::shadow');
          parent = root.host;
        }
      }
      current = parent;
    }
    return parts.filter(Boolean).join(' > ');
  }

  function captureRecorderAncestors(element) {
    const result = [];
    let current = element;
    let guard = 0;
    while (current && guard++ < 16) {
      let parent = current.parentElement || null;
      if (!parent && current.getRootNode) {
        const root = current.getRootNode();
        if (root && root.host) parent = root.host;
      }
      current = parent;
      if (!current || current.nodeType !== 1) continue;
      const tag = String(current.tagName || '').toLowerCase();
      if (/^(wa-dialog|wa-tgrid|wa-tcbrowse|wa-panel|form|main|section|article)$/i.test(tag) || result.length < 5) {
        result.push({
          tag,
          attributes: getRecorderAttributes(current),
          text: compactRecorderText(current.innerText || current.textContent || '', 500)
        });
      }
      if (result.length >= 10) break;
    }
    return result;
  }

  function captureRecorderNearbyLabels(element) {
    const labels = [];
    const add = (node) => {
      if (!node || labels.length >= 10) return;
      const text = compactRecorderText(node.innerText || node.textContent || node.getAttribute && (node.getAttribute('caption') || node.getAttribute('title')) || '', 500);
      if (text && !labels.some((item) => item.text === text)) labels.push({ tag: String(node.tagName || '').toLowerCase(), text });
    };
    try {
      if (element.labels) for (const label of Array.from(element.labels)) add(label);
      const id = String(element.id || '');
      if (id && document.querySelectorAll) {
        for (const label of Array.from(document.querySelectorAll('label[for="' + CSS.escape(id) + '"]'))) add(label);
      }
      const parent = element.parentElement;
      if (parent) {
        for (const node of Array.from(parent.children || [])) {
          if (node !== element && /^(label|span|wa-text-view|wa-label)$/i.test(String(node.tagName || ''))) add(node);
        }
      }
      let previous = element.previousElementSibling;
      let count = 0;
      while (previous && count++ < 3) { add(previous); previous = previous.previousElementSibling; }
    } catch (_) {}
    return labels;
  }

  function captureRecorderShadowTree(root, depth, budget) {
    const remaining = budget || { value: 100 };
    if (!root || depth > 4 || remaining.value <= 0) return [];
    const result = [];
    let children = [];
    try { children = Array.from(root.children || root.querySelectorAll(':scope > *') || []); } catch (_) {}
    for (const node of children) {
      if (!node || node.nodeType !== 1 || remaining.value-- <= 0) break;
      const state = readRecorderElementState(node) || {};
      const item = {
        tag: String(node.tagName || '').toLowerCase(),
        attributes: getRecorderAttributes(node),
        outerHTML: sanitizeRecorderHtml(node),
        text: compactRecorderText(node.innerText || node.textContent || '', 800),
        value: state.value,
        checked: state.checked
      };
      const childTree = captureRecorderShadowTree(node, depth + 1, remaining);
      if (childTree.length) item.children = childTree;
      if (node.shadowRoot) item.shadow = captureRecorderShadowTree(node.shadowRoot, depth + 1, remaining);
      result.push(item);
    }
    return result;
  }

  function captureRecorderElementSummary(element) {
    if (!element || element.nodeType !== 1) return null;
    const state = readRecorderElementState(element) || {};
    let rect = null;
    try {
      const r = element.getBoundingClientRect();
      rect = { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
    } catch (_) {}
    const id = String(element.id || '');
    return {
      tag: String(element.tagName || '').toLowerCase(),
      id,
      unsafeDynamicId: /^COMP\d+$/i.test(id),
      advpl: String(element.getAttribute && element.getAttribute('data-advpl') || ''),
      name: String(element.getAttribute && element.getAttribute('name') || ''),
      caption: compactRecorderText(element.getAttribute && element.getAttribute('caption') || '', 600),
      title: compactRecorderText(element.getAttribute && element.getAttribute('title') || '', 600),
      text: compactRecorderText(element.innerText || element.textContent || '', 1000),
      value: state.value,
      checked: state.checked,
      selectedIndex: state.selectedIndex,
      selectedText: state.selectedText,
      disabled: state.disabled,
      readOnly: state.readOnly,
      visible: isRecorderElementVisible(element),
      rect
    };
  }

  function captureRecorderElementDna(element, event) {
    if (!element || element.nodeType !== 1) return null;
    const summary = captureRecorderElementSummary(element);
    const native = getRecorderPrimaryNative(element);
    const nativeSummary = native ? Object.assign(captureRecorderElementSummary(native) || {}, {
      attributes: getRecorderAttributes(native),
      outerHTML: sanitizeRecorderHtml(native)
    }) : null;
    let componentHost = null;
    try {
      const root = element.getRootNode && element.getRootNode();
      if (root && root.host && root.host.nodeType === 1) {
        componentHost = Object.assign(captureRecorderElementSummary(root.host) || {}, {
          attributes: getRecorderAttributes(root.host),
          outerHTML: sanitizeRecorderHtml(root.host)
        });
      }
    } catch (_) {}
    let composedPath = [];
    try {
      composedPath = event && typeof event.composedPath === 'function'
        ? event.composedPath().filter((node) => node && node.nodeType === 1).slice(0, 20).map(recorderNodeLabel)
        : [];
    } catch (_) {}
    return Object.assign({}, summary, {
      attributes: getRecorderAttributes(element),
      outerHTML: sanitizeRecorderHtml(element),
      focused: document.activeElement === element || document.activeElement === native,
      domPath: buildRecorderDomPath(element),
      composedPath,
      ancestors: captureRecorderAncestors(element),
      nearbyLabels: captureRecorderNearbyLabels(element),
      componentHost,
      native: nativeSummary,
      shadow: element.shadowRoot ? captureRecorderShadowTree(element.shadowRoot, 0, { value: 100 }) : []
    });
  }

  function collectDeepRecorderElements(root, selector, result, seen) {
    const out = result || [];
    const visited = seen || new Set();
    if (!root || visited.has(root)) return out;
    visited.add(root);
    try {
      for (const node of root.querySelectorAll(selector)) if (!out.includes(node)) out.push(node);
      for (const node of root.querySelectorAll('*')) if (node.shadowRoot) collectDeepRecorderElements(node.shadowRoot, selector, out, visited);
    } catch (_) {}
    return out;
  }

  function captureBrowseDiagnosticSnapshot() {
    const grids = [];
    const hosts = Array.from(document.querySelectorAll('wa-tgrid')).filter(isRecorderElementVisible);
    for (const host of hosts) {
      try {
        const root = host.shadowRoot;
        const table = root && root.querySelector('table');
        if (!table) continue;
        const headers = Array.from(table.querySelectorAll('thead th')).map((th) => compactRecorderText(th.innerText || th.textContent || '', 250));
        const rows = Array.from(table.querySelectorAll('tbody tr')).slice(0, 40).map((tr) => ({
          id: String(tr.id || ''),
          className: String(tr.className || ''),
          cells: Array.from(tr.querySelectorAll('td')).slice(0, 80).map((td) => ({ text: compactRecorderText(td.innerText || td.textContent || '', 800) }))
        }));
        grids.push({ host: captureRecorderElementSummary(host), headers, rowCountRendered: rows.length, rows });
      } catch (_) {}
    }
    return { at: new Date().toISOString(), grids };
  }

  function captureRecorderContextSnapshot(reason) {
    const selector = 'wa-dialog, wa-tgrid, wa-tcbrowse, wa-button, wa-text-input, wa-number-input, wa-date-input, wa-combo-box, wa-combobox, wa-select, wa-radio, wa-checkbox, wa-text-view, input, textarea, select, button';
    const elements = [];
    try {
      for (const element of collectDeepRecorderElements(document, selector)) {
        if (elements.length >= 180) break;
        if (!isRecorderElementVisible(element)) continue;
        if (debugPanel && (element === debugPanel || debugPanel.contains(element))) continue;
        const info = captureRecorderElementSummary(element);
        if (info) elements.push(info);
      }
    } catch (_) {}
    return {
      at: new Date().toISOString(),
      reason: String(reason || 'snapshot'),
      page: { href: String(window.location.href || ''), title: String(document.title || '') },
      activeElement: captureRecorderElementSummary(document.activeElement),
      elements,
      browse: captureBrowseDiagnosticSnapshot()
    };
  }

  // Compatibilidade diagnóstica antiga: o gravador geral cobre o antigo "Capturar filtro" / "Parar captura".
  // Mensagens legadas aceitas pelo background: pos-protheus-filter-capture-start / pos-protheus-filter-capture-stop.
  const LEGACY_FILTER_CAPTURE_ID = 'positiva-protheus-filter-capture';
  const LEGACY_FILTER_DIAGNOSTIC_FILENAME = 'Protheus_Filtro_Diagnostico_';
  function captureVisibleFilterUi() { return captureRecorderContextSnapshot('legacy-filter-ui'); }

  function recorderLimit(category) {
    recorderTruncated[category] = true;
    if (!recorderLimitLogged.has(category)) {
      recorderLimitLogged.add(category);
      diagnosticLogger.log('RECORDER_LIMIT', 'Limite do gravador atingido.', { category });
    }
  }

  function nextRecorderEventId(prefix) {
    recorderNextEventId += 1;
    return String(prefix || 'evt') + '-' + String(recorderNextEventId).padStart(6, '0');
  }

  function getRecorderEventTarget(event) {
    let target = event && event.target;
    try {
      const path = event && typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (path && path[0] && path[0].nodeType === 1) target = path[0];
    } catch (_) {}
    return target && target.nodeType === 1 ? target : null;
  }

  function isRecorderOwnUi(element) {
    if (!element || element.nodeType !== 1) return false;
    try {
      let current = element;
      let guard = 0;
      while (current && guard++ < 20) {
        const id = String(current.id || '');
        if (id === DEBUG_PANEL_ID || id === String(menu.panelId || '') || id === String(menu.launcherId || '') || id === RUN_OPTIONS_ID) return true;
        if (current.getAttribute && current.getAttribute('data-recorder-action')) return true;
        let parent = current.parentElement || null;
        if (!parent && current.getRootNode) {
          const root = current.getRootNode();
          if (root && root.host && root.host.nodeType === 1) parent = root.host;
        }
        current = parent;
      }
    } catch (_) {}
    return false;
  }

  function recorderEventKey(event, target) {
    if (!event || !/^key/.test(String(event.type || ''))) return null;
    const key = String(event.key || '');
    if (isRecorderSensitiveElement(target) && key.length === 1) return '[CHAR]';
    return key.length === 1 ? '[CHAR:' + key + ']' : key;
  }

  function scheduleRecorderPostState(item, target) {
    if (!item || !target || target.nodeType !== 1) return;
    window.setTimeout(() => {
      if (!generalRecorderActive) return;
      try {
        const after = readRecorderElementState(target);
        item.after = after;
        item.afterTarget = captureRecorderElementSummary(target);
        recorderElementStates.set(target, after);
      } catch (_) {}
    }, 0);
  }

  function recordGeneralRecorderEvent(type, event) {
    if (!generalRecorderActive || recorderEvents.length >= RECORDER_MAX_EVENTS) {
      if (generalRecorderActive && recorderEvents.length >= RECORDER_MAX_EVENTS) recorderLimit('events');
      return;
    }
    if (!event || event.isTrusted !== true) return;
    const target = getRecorderEventTarget(event);
    if (!target || isRecorderOwnUi(target)) return;
    const currentState = readRecorderElementState(target);
    const previous = recorderElementStates.get(target) || null;
    const now = Date.now();
    const path = buildRecorderDomPath(target);
    const normalizedType = String(type || event.type || 'event');
    const capturesBeforeDefault = /^(click|dblclick|keydown)$/.test(normalizedType);
    const before = capturesBeforeDefault ? currentState : (previous || currentState);
    const after = currentState;

    if (normalizedType === 'input') {
      const last = recorderEvents[recorderEvents.length - 1];
      if (last && last.type === 'input' && last.target && last.target.domPath === path && now - Number(last.epochMs || 0) < 140) {
        last.at = new Date().toISOString();
        last.epochMs = now;
        last.after = after;
        last.target = captureRecorderElementDna(target, event);
        last.inputCount = Number(last.inputCount || 1) + 1;
        recorderElementStates.set(target, after);
        renderRecorderStatus();
        return;
      }
    }

    const item = {
      eventId: nextRecorderEventId('evt'),
      at: new Date().toISOString(),
      epochMs: now,
      type: normalizedType,
      key: recorderEventKey(event, target),
      before: before,
      after: after,
      target: captureRecorderElementDna(target, event),
      afterTarget: null
    };
    recorderEvents.push(item);
    recorderElementStates.set(target, after);
    if (capturesBeforeDefault) scheduleRecorderPostState(item, target);
    diagnosticLogger.log('RECORDER_EVENT', 'Evento capturado pelo gravador geral.', { eventId: item.eventId, type: item.type, target: item.target && { tag: item.target.tag, name: item.target.name, title: item.target.title, caption: item.target.caption, unsafeDynamicId: item.target.unsafeDynamicId } });
    if (/^(click|dblclick|change|focusout)$/.test(normalizedType)) scheduleRecorderScreenshot(item.eventId, normalizedType);
    renderRecorderStatus();
  }

  function sanitizeRecorderInlineSecrets(value, maxLength) {
    let text = compactRecorderText(value, maxLength || 1500);
    try {
      text = text
        .replace(/((?:password|passwd|senha|token|secret|authorization|api[-_]?key|session[-_]?key)\s*[=:]\s*)([^&\s,;}]+)/gi, '$1[REDACTED]')
        .replace(/(["'](?:password|passwd|senha|token|secret|authorization|api[-_]?key|session[-_]?key)["']\s*:\s*["'])([^"']*)(["'])/gi, '$1[REDACTED]$3');
    } catch (_) {}
    return text;
  }

  function sanitizeRecorderMutationValue(value, target, attributeName) {
    if (isRecorderSensitiveHint(attributeName) || isRecorderSensitiveElement(target)) return '[REDACTED]';
    return sanitizeRecorderInlineSecrets(value, 1500);
  }

  function summarizeRecorderMutation(record) {
    const rawTarget = record && record.target;
    const target = rawTarget && rawTarget.nodeType === 1 ? rawTarget : (rawTarget && rawTarget.parentElement ? rawTarget.parentElement : null);
    const attributeName = String(record && record.attributeName || '');
    const added = [];
    const removed = [];
    try {
      for (const node of Array.from(record.addedNodes || []).slice(0, 12)) if (node.nodeType === 1) added.push(captureRecorderElementSummary(node));
      for (const node of Array.from(record.removedNodes || []).slice(0, 12)) if (node.nodeType === 1) {
        const removedText = sanitizeRecorderValue(node.textContent || '', node);
        removed.push({ tag: String(node.tagName || '').toLowerCase(), text: sanitizeRecorderInlineSecrets(removedText, 300) });
      }
    } catch (_) {}
    return {
      type: String(record && record.type || ''),
      attributeName,
      oldValue: sanitizeRecorderMutationValue(record && record.oldValue || '', target, attributeName),
      target: target ? captureRecorderElementSummary(target) : null,
      added,
      removed
    };
  }

  function queueRecorderMutations(records, rootLabel) {
    if (!generalRecorderActive) return;
    for (const record of Array.from(records || [])) {
      if (recorderMutationBuffer.length >= 250) break;
      const target = record && record.target;
      if (target && target.nodeType === 1 && isRecorderOwnUi(target)) continue;
      recorderMutationBuffer.push({ root: String(rootLabel || 'document'), mutation: summarizeRecorderMutation(record) });
      try {
        for (const node of Array.from(record.addedNodes || [])) if (node && node.nodeType === 1) discoverRecorderShadowRoots(node);
      } catch (_) {}
    }
    if (recorderMutationTimer) window.clearTimeout(recorderMutationTimer);
    recorderMutationTimer = window.setTimeout(flushRecorderMutations, 140);
  }

  function flushRecorderMutations() {
    if (!recorderMutationBuffer.length) return;
    const records = recorderMutationBuffer.splice(0, recorderMutationBuffer.length);
    if (recorderMutations.length >= RECORDER_MAX_MUTATION_BATCHES) {
      recorderLimit('mutations');
      return;
    }
    const batch = { mutationId: nextRecorderEventId('mut'), at: new Date().toISOString(), records };
    recorderMutations.push(batch);
    const structural = records.some((item) => item.mutation && item.mutation.type === 'childList' && ((item.mutation.added && item.mutation.added.length) || (item.mutation.removed && item.mutation.removed.length)));
    if (structural && recorderCheckpoints.length < RECORDER_MAX_CHECKPOINTS) {
      recorderCheckpoints.push({ checkpointId: nextRecorderEventId('chk'), trigger: batch.mutationId, snapshot: captureRecorderContextSnapshot('dom-change') });
      scheduleRecorderScreenshot(batch.mutationId, 'dom-change');
    } else if (structural && recorderCheckpoints.length >= RECORDER_MAX_CHECKPOINTS) recorderLimit('checkpoints');
    renderRecorderStatus();
  }

  function observeRecorderRoot(root, label) {
    if (!root || recorderObservedRoots.has(root)) return;
    recorderObservedRoots.add(root);
    try {
      const observer = new MutationObserver((records) => queueRecorderMutations(records, label));
      observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true, attributeOldValue: true, characterDataOldValue: true });
      recorderObservers.push(observer);
    } catch (_) {}
    discoverRecorderShadowRoots(root);
  }

  function discoverRecorderShadowRoots(root) {
    if (!root) return;
    try {
      const nodes = root.querySelectorAll ? Array.from(root.querySelectorAll('*')) : [];
      if (root.nodeType === 1) nodes.unshift(root);
      for (const node of nodes) {
        if (node && node.shadowRoot) observeRecorderRoot(node.shadowRoot, 'shadow:' + recorderNodeLabel(node));
      }
    } catch (_) {}
  }

  function startGeneralRecorderObservers() {
    stopGeneralRecorderObservers();
    recorderObservedRoots = new WeakSet();
    observeRecorderRoot(document.documentElement, 'document');
  }

  function stopGeneralRecorderObservers() {
    for (const observer of recorderObservers.splice(0, recorderObservers.length)) { try { observer.disconnect(); } catch (_) {} }
    if (recorderMutationTimer) { try { window.clearTimeout(recorderMutationTimer); } catch (_) {} }
    recorderMutationTimer = null;
    recorderMutationBuffer = [];
  }

  function sendRecorderMessage(type, extra) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(Object.assign({ type }, extra || {}), (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) { reject(new Error(lastError.message || 'Falha ao comunicar com o gravador geral.')); return; }
          if (!response || response.ok !== true) { reject(new Error(response && response.error || 'O gravador geral não confirmou a operação.')); return; }
          resolve(response);
        });
      } catch (error) { reject(error); }
    });
  }

  function hasVisibleRecorderSensitiveInput() {
    try {
      const selector = 'input, textarea, select, wa-text-input, wa-number-input, wa-date-input, wa-combobox, wa-select';
      const candidates = collectDeepRecorderElements(document, selector);
      for (const element of candidates) {
        if (!isRecorderElementVisible(element)) continue;
        const native = getRecorderPrimaryNative(element);
        if (isRecorderSensitiveElement(element) || isRecorderSensitiveElement(native)) return true;
      }
    } catch (_) {}
    return false;
  }

  async function captureRecorderScreenshot(eventId, reason) {
    if (!generalRecorderActive || recorderScreenshots.length >= RECORDER_MAX_SCREENSHOTS) {
      if (generalRecorderActive && recorderScreenshots.length >= RECORDER_MAX_SCREENSHOTS) recorderLimit('screenshots');
      return null;
    }
    if (hasVisibleRecorderSensitiveInput()) {
      diagnosticLogger.log('RECORDER_SCREENSHOT_SKIPPED_SENSITIVE', 'Screenshot não capturado porque há campo sensível visível na tela.', { eventId: String(eventId || ''), reason: String(reason || '') });
      return null;
    }
    try {
      const response = await sendRecorderMessage('pos-protheus-recorder-screenshot', { eventId: String(eventId || ''), reason: String(reason || '') });
      if (response && response.data) {
        const shot = {
          screenshotId: nextRecorderEventId('shot'),
          eventId: String(eventId || ''),
          reason: String(reason || ''),
          at: String(response.at || new Date().toISOString()),
          format: String(response.format || 'jpeg'),
          dataUrl: 'data:image/jpeg;base64,' + String(response.data || '')
        };
        recorderScreenshots.push(shot);
        renderRecorderStatus();
        return shot;
      }
    } catch (error) {
      diagnosticLogger.log('RECORDER_ERROR', 'Falha ao capturar screenshot.', { message: String(error && error.message || error), eventId, reason });
    }
    return null;
  }

  function scheduleRecorderScreenshot(eventId, reason) {
    if (!generalRecorderActive || recorderScreenshots.length >= RECORDER_MAX_SCREENSHOTS) return;
    recorderPendingScreenshot = { eventId: String(eventId || ''), reason: String(reason || '') };
    if (recorderScreenshotTimer) return;
    recorderScreenshotTimer = window.setTimeout(async () => {
      recorderScreenshotTimer = null;
      const pending = recorderPendingScreenshot;
      recorderPendingScreenshot = null;
      if (pending) await captureRecorderScreenshot(pending.eventId, pending.reason);
    }, 220);
  }

  function renderRecorderStatus() {
    if (!debugRecorderStatus) return;
    if (!generalRecorderActive) {
      debugRecorderStatus.textContent = 'Gravador: inativo';
      return;
    }
    const elapsed = recorderStartedAt ? formatElapsed(Date.now() - Date.parse(recorderStartedAt)) : '00:00';
    debugRecorderStatus.textContent = 'REC ' + elapsed + ' · ' + recorderEvents.length + ' eventos · ' + recorderScreenshots.length + ' imagens';
  }

  async function startGeneralRecorder() {
    const response = await sendRecorderMessage('pos-protheus-recorder-start');
    generalRecorderActive = true;
    recorderStartedAt = String(response.startedAt || new Date().toISOString());
    recorderNextEventId = 0;
    recorderEvents = [];
    recorderMutations = [];
    recorderCheckpoints = [];
    recorderScreenshots = [];
    recorderMutationBuffer = [];
    recorderElementStates = new WeakMap();
    recorderTruncated = { events: false, mutations: false, checkpoints: false, screenshots: false, network: false };
    recorderLimitLogged = new Set();
    recorderStartSnapshot = captureRecorderContextSnapshot('recording-start');
    startGeneralRecorderObservers();
    diagnosticLogger.log('RECORDER_START', 'Gravador geral iniciado.', { startedAt: recorderStartedAt, page: String(window.location.href || '') });
    await captureRecorderScreenshot('recording-start', 'start');
    renderRecorderStatus();
    return response;
  }

  async function stopGeneralRecorder() {
    if (recorderScreenshotTimer) {
      try { window.clearTimeout(recorderScreenshotTimer); } catch (_) {}
      recorderScreenshotTimer = null;
      recorderPendingScreenshot = null;
    }
    flushRecorderMutations();
    const endSnapshot = captureRecorderContextSnapshot('recording-stop');
    await captureRecorderScreenshot('recording-stop', 'stop');
    stopGeneralRecorderObservers();
    const response = await sendRecorderMessage('pos-protheus-recorder-stop', { keepProtection: backgroundProtectionActive === true });
    generalRecorderActive = false;
    recorderTruncated.network = response.truncated === true;
    const stoppedAt = String(response.stoppedAt || new Date().toISOString());
    const payload = {
      kind: 'positiva-protheus-general-recording',
      schemaVersion: 1,
      extensionVersion: EXTENSION_VERSION,
      page: { href: String(window.location.href || ''), title: String(document.title || ''), environment: protheusEnvironment },
      startedAt: recorderStartedAt,
      stoppedAt,
      debug: diagnosticLogger.getState(),
      startSnapshot: recorderStartSnapshot,
      events: recorderEvents,
      mutations: recorderMutations,
      checkpoints: recorderCheckpoints,
      screenshots: recorderScreenshots,
      network: {
        eventCount: Number(response.eventCount || 0),
        truncated: response.truncated === true,
        events: Array.isArray(response.events) ? response.events : []
      },
      endSnapshot,
      limits: {
        maxEvents: RECORDER_MAX_EVENTS,
        maxMutationBatches: RECORDER_MAX_MUTATION_BATCHES,
        maxCheckpoints: RECORDER_MAX_CHECKPOINTS,
        maxScreenshots: RECORDER_MAX_SCREENSHOTS,
        truncated: Object.assign({}, recorderTruncated)
      }
    };
    diagnosticLogger.log('RECORDER_STOP', 'Gravador geral finalizado.', { stoppedAt, events: recorderEvents.length, mutations: recorderMutations.length, screenshots: recorderScreenshots.length, network: payload.network.eventCount });
    renderRecorderStatus();
    return payload;
  }

  function downloadGeneralRecording(payload) {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '_' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    const filename = 'Protheus_Gravacao_' + stamp + '.json';
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return filename;
  }


  document.getElementById(DEBUG_PANEL_ID)?.remove();

  const debugPanel = document.createElement('div');
  debugPanel.id = DEBUG_PANEL_ID;
  Object.assign(debugPanel.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: '340px',
    boxSizing: 'border-box',
    padding: '10px 12px 11px',
    border: '1px solid #c6d0d7',
    borderRadius: '9px',
    background: 'rgba(255,255,255,.97)',
    color: '#263238',
    boxShadow: '0 5px 18px rgba(0,0,0,.20)',
    fontFamily: 'Arial, sans-serif',
    fontSize: '12px',
    lineHeight: '1.35'
  });

  const debugHeader = document.createElement('div');
  Object.assign(debugHeader.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '6px'
  });

  const debugTitle = document.createElement('div');
  debugTitle.textContent = 'Automação Protheus · ' + EXTENSION_VERSION;
  Object.assign(debugTitle.style, { fontWeight: '700', color: '#0079b8' });

  const debugCancel = document.createElement('button');
  debugCancel.id = DEBUG_CANCEL_ID;
  debugCancel.type = 'button';
  debugCancel.textContent = '×';
  debugCancel.title = 'Cancelar rotina';
  debugCancel.setAttribute('aria-label', 'Cancelar rotina em execução');
  debugCancel.disabled = false;
  Object.assign(debugCancel.style, {
    width: '24px',
    height: '24px',
    padding: '0',
    border: '0',
    borderRadius: '5px',
    background: 'transparent',
    color: '#69767d',
    fontSize: '20px',
    lineHeight: '20px',
    cursor: 'default'
  });

  const debugStatus = document.createElement('div');
  debugStatus.id = DEBUG_STATUS_ID;
  debugStatus.textContent = debugCurrentStatus;
  Object.assign(debugStatus.style, { fontWeight: '600', marginBottom: '5px', overflowWrap: 'anywhere' });

  const debugElapsed = document.createElement('div');
  debugElapsed.id = DEBUG_ELAPSED_ID;
  debugElapsed.textContent = 'Tempo nesta etapa: 00:00';
  Object.assign(debugElapsed.style, { color: '#53616a' });

  const debugUpdated = document.createElement('div');
  debugUpdated.id = DEBUG_UPDATED_ID;
  debugUpdated.textContent = 'Última atualização: ' + formatClock(new Date());
  Object.assign(debugUpdated.style, { color: '#53616a' });

  debugBackgroundStatus = document.createElement('div');
  debugBackgroundStatus.textContent = 'Segundo plano: proteção inativa';
  Object.assign(debugBackgroundStatus.style, { color: '#53616a', marginTop: '3px', fontSize: '11px' });

  const debugLogRow = document.createElement('div');
  Object.assign(debugLogRow.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginTop: '7px',
    paddingTop: '7px',
    borderTop: '1px solid #e1e7eb'
  });

  debugLogStatus = document.createElement('div');
  debugLogStatus.id = DEBUG_LOG_STATUS_ID;
  debugLogStatus.textContent = 'Logs: verificando autorização...';
  debugLogStatus.title = diagnosticApi.EXPECTED_DIRECTORY;
  Object.assign(debugLogStatus.style, { color: '#53616a', fontSize: '11px', minWidth: '0', flex: '1 1 auto', overflowWrap: 'anywhere' });

  debugLogAuthorize = document.createElement('button');
  debugLogAuthorize.id = DEBUG_LOG_AUTH_ID;
  debugLogAuthorize.type = 'button';
  debugLogAuthorize.textContent = 'Autorizar pasta de logs';
  debugLogAuthorize.title = 'Selecione exatamente: ' + diagnosticApi.EXPECTED_DIRECTORY;
  Object.assign(debugLogAuthorize.style, {
    flex: '0 0 auto',
    padding: '4px 7px',
    border: '1px solid #9eb5c3',
    borderRadius: '5px',
    background: '#f7fbfd',
    color: '#00659a',
    fontFamily: 'Arial, sans-serif',
    fontSize: '10px',
    cursor: 'pointer'
  });

  debugLogRow.appendChild(debugLogStatus);
  debugLogRow.appendChild(debugLogAuthorize);

  const debugRecorderRow = document.createElement('div');
  Object.assign(debugRecorderRow.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '8px', paddingTop: '7px', borderTop: '1px solid #e1e7eb' });

  debugRecorderStatus = document.createElement('div');
  debugRecorderStatus.textContent = 'Gravador: inativo';
  Object.assign(debugRecorderStatus.style, { color: '#53616a', fontSize: '11px', minWidth: '0', flex: '1 1 auto', overflowWrap: 'anywhere' });

  debugRecorderButton = document.createElement('button');
  debugRecorderButton.id = DEBUG_RECORDER_ID;
  debugRecorderButton.type = 'button';
  debugRecorderButton.textContent = '● Gravar';
  debugRecorderButton.title = 'Grava ações, elementos HTML/Shadow DOM, mudanças, screenshots e comunicação do Protheus.';
  Object.assign(debugRecorderButton.style, {
    flex: '0 0 auto', padding: '4px 8px', border: '1px solid #0079b8', borderRadius: '5px',
    background: '#f7fbfd', color: '#0079b8', fontFamily: 'Arial, sans-serif', fontSize: '10px', cursor: 'pointer', fontWeight: '700'
  });
  debugRecorderRow.appendChild(debugRecorderStatus);
  debugRecorderRow.appendChild(debugRecorderButton);

  debugHeader.appendChild(debugTitle);
  debugHeader.appendChild(debugCancel);
  debugPanel.appendChild(debugHeader);
  debugPanel.appendChild(debugStatus);
  debugPanel.appendChild(debugElapsed);
  debugPanel.appendChild(debugUpdated);
  debugPanel.appendChild(debugBackgroundStatus);
  debugPanel.appendChild(debugLogRow);
  debugPanel.appendChild(debugRecorderRow);
  document.body.appendChild(debugPanel);

  function showDebugPanel() {
    debugPanel.classList.add('pos-ui-debug-visible');
  }

  function hideDebugPanel(force) {
    if (generalRecorderActive && force !== true) return;
    debugPanel.classList.remove('pos-ui-debug-visible');
  }

  function setDebugStatus(message) {
    const next = String(message || '').trim() || 'Aguardando...';
    const now = new Date();
    if (next !== debugCurrentStatus) {
      debugCurrentStatus = next;
      debugStepStartedAt = Date.now();
      debugStatus.textContent = next;
      debugElapsed.textContent = 'Tempo nesta etapa: 00:00';
    }
    debugUpdated.textContent = 'Última atualização: ' + formatClock(now);
  }

  function setCancelEnabled(enabled) {
    debugCancel.disabled = false;
    debugCancel.style.cursor = 'pointer';
    debugCancel.style.color = enabled ? '#a12622' : '#69767d';
    debugCancel.style.background = enabled ? '#fff1f0' : 'transparent';
    debugCancel.title = enabled ? 'Cancelar rotina em execução' : 'Fechar painel de debug';
    debugCancel.setAttribute('aria-label', debugCancel.title);
  }

  setCancelEnabled(false);

  debugTimer = window.setInterval(() => {
    debugElapsed.textContent = 'Tempo nesta etapa: ' + formatElapsed(Date.now() - debugStepStartedAt);
    if (generalRecorderActive) renderRecorderStatus();
  }, 1000);

  function showContinuationToast(message) {
    const id = 'positiva-protheus-continuation-toast';
    document.getElementById(id)?.remove();

    const toast = document.createElement('div');
    toast.id = id;
    toast.textContent = message || api.CONTINUATION_MESSAGE;
    Object.assign(toast.style, {
      position: 'fixed',
      right: '18px',
      bottom: '146px',
      zIndex: '2147483647',
      maxWidth: '360px',
      padding: '13px 16px',
      borderRadius: '8px',
      background: '#263238',
      color: '#ffffff',
      boxShadow: '0 6px 22px rgba(0,0,0,.28)',
      fontFamily: 'Arial, sans-serif',
      fontSize: '13px',
      lineHeight: '1.35'
    });

    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 6000);
  }

  function requestEmergencyStop(origin) {
    const activeController = runningController;
    if (activeController && !activeController.signal.aborted) {
      runningAbortOrigin = origin === 'user-f11' ? 'user-f11' : 'user-debug-x';
      const byF11 = runningAbortOrigin === 'user-f11';
      setDebugStatus(byF11 ? 'EMERGÊNCIA F11 — cancelando rotina imediatamente...' : 'Cancelando rotina...');
      diagnosticLogger.log(
        byF11 ? 'EMERGENCY_ABORT' : 'RUN_ABORT',
        byF11 ? 'F11 acionado; cancelamento imediato solicitado.' : 'Cancelamento solicitado pelo X do painel de debug.',
        { origin: runningAbortOrigin, state: runtimeState() }
      );
      try { activeController.abort(); } catch (_) {}
      setCancelEnabled(false);
      return true;
    }

    // Sem rotina ativa, o X/F11 continua tendo efeito útil: fecha o painel.
    // O Gravador Geral, se estiver ativo, continua rodando e pode ser parado pelo botão próprio.
    hideDebugPanel(true);
    diagnosticLogger.log('DEBUG_PANEL_CLOSE', 'Painel de debug fechado sem rotina ativa.', { origin: String(origin || '') });
    return false;
  }

  const onDebugCancel = (event) => {
    try { event.stopPropagation(); } catch (_) {}
    requestEmergencyStop('user-debug-x');
  };
  debugCancel.addEventListener('click', onDebugCancel);

  const onEmergencyF11 = (event) => {
    if (!event || !(event.key === 'F11' || event.code === 'F11')) return;
    try { event.preventDefault(); } catch (_) {}
    try { event.stopPropagation(); } catch (_) {}
    try { event.stopImmediatePropagation(); } catch (_) {}
    requestEmergencyStop('user-f11');
  };

  const onAuthorizeLogs = async (event) => {
    event.stopPropagation();
    if (!debugLogAuthorize || debugLogAuthorize.disabled) return;
    debugLogAuthorize.disabled = true;
    debugLogStatus.textContent = 'Logs: selecione a pasta Logs...';
    try {
      await diagnosticLogger.authorizeDirectory();
      diagnosticLogger.log('LOG', 'Pasta de logs autorizada.', { directory: diagnosticApi.EXPECTED_DIRECTORY });
    } catch (error) {
      const message = error && error.message ? String(error.message) : 'Falha ao autorizar pasta de logs.';
      debugLogStatus.textContent = 'Logs: ' + message;
    } finally {
      debugLogAuthorize.disabled = false;
      renderLoggerState(diagnosticLogger.getState());
    }
  };
  debugLogAuthorize.addEventListener('click', onAuthorizeLogs);

  const setRecorderButtonInactive = () => {
    if (debugRecorderButton) {
      debugRecorderButton.textContent = '● Gravar';
      debugRecorderButton.style.background = '#f7fbfd';
      debugRecorderButton.style.color = '#0079b8';
      debugRecorderButton.style.borderColor = '#0079b8';
    }
    if (menuRecorderButton) {
      menuRecorderButton.textContent = '● Gravador Geral';
      menuRecorderButton.style.color = '#00659a';
      menuRecorderButton.style.background = '#f3f9fc';
    }
    renderRecorderStatus();
  };

  const setRecorderButtonActive = () => {
    if (debugRecorderButton) {
      debugRecorderButton.textContent = '■ Parar e baixar';
      debugRecorderButton.style.background = '#fff1f0';
      debugRecorderButton.style.color = '#a12622';
      debugRecorderButton.style.borderColor = '#d87a72';
    }
    if (menuRecorderButton) {
      menuRecorderButton.textContent = '■ Gravando — abrir Debug';
      menuRecorderButton.style.color = '#a12622';
      menuRecorderButton.style.background = '#fff1f0';
    }
    renderRecorderStatus();
  };

  const onGeneralRecorderButton = async (event) => {
    event.stopPropagation();
    if (!debugRecorderButton || debugRecorderButton.disabled) return;
    debugRecorderButton.disabled = true;
    try {
      if (!generalRecorderActive) {
        showDebugPanel();
        setDebugStatus('Iniciando Gravador Geral...');
        await startGeneralRecorder();
        setRecorderButtonActive();
        setDebugStatus('GRAVAÇÃO ATIVA — execute o fluxo manualmente; ao terminar clique em “Parar e baixar”.');
        return;
      }

      setDebugStatus('Finalizando gravação e montando diagnóstico...');
      const payload = await stopGeneralRecorder();
      const filename = downloadGeneralRecording(payload);
      setRecorderButtonInactive();
      setDebugStatus('Gravação salva: ' + filename);
    } catch (error) {
      generalRecorderActive = false;
      stopGeneralRecorderObservers();
      setRecorderButtonInactive();
      diagnosticLogger.log('RECORDER_ERROR', 'Falha no Gravador Geral.', { message: String(error && error.message || error) });
      setDebugStatus('ERRO no gravador: ' + String(error && error.message || error));
    } finally {
      debugRecorderButton.disabled = false;
    }
  };
  debugRecorderButton.addEventListener('click', onGeneralRecorderButton);

  diagnosticLogger.init().catch(() => renderLoggerState(diagnosticLogger.getState()));

  const onUserClickDiagnostic = (event) => {
    if (!event || event.isTrusted !== true || !diagnosticLogger.isActive()) return;
    diagnosticLogger.log('BROWSER_CLICK', 'Clique observado no Protheus (pode ser manual ou enviado via CDP).', {
      target: diagnosticApi.describeEventTarget(event),
      state: runtimeState()
    });
  };

  const onUserKeyDiagnostic = (event) => {
    if (!event || event.isTrusted !== true || !diagnosticLogger.isActive()) return;
    diagnosticLogger.log('BROWSER_KEY', 'Tecla observada no Protheus (pode ser manual ou enviada via CDP).', Object.assign(
      { target: diagnosticApi.describeEventTarget(event), state: runtimeState() },
      diagnosticApi.sanitizeKeyboardEvent(event)
    ));
  };

  const onVisibilityDiagnostic = () => {
    // Apenas registra a mudança. Reaplicar CDP aqui criava realimentação:
    // visibilitychange -> CDP -> novo visibilitychange -> CDP...
    // O background já mantém a sessão ativa e faz uma reaplicação periódica
    // de baixa frequência, portanto não precisamos reagir a cada evento.
    if (diagnosticLogger.isActive()) diagnosticLogger.log('STATE', 'visibilitychange.', runtimeState());
  };
  const onWindowFocusDiagnostic = () => {
    if (diagnosticLogger.isActive()) diagnosticLogger.log('STATE', 'window focus.', runtimeState());
  };
  const onWindowBlurDiagnostic = () => {
    if (diagnosticLogger.isActive()) diagnosticLogger.log('STATE', 'window blur.', runtimeState());
  };
  const onWindowErrorDiagnostic = (event) => {
    if (!diagnosticLogger.isActive()) return;
    diagnosticLogger.log('JS_ERROR', 'Erro JavaScript capturado.', {
      message: String(event && event.message || 'Erro sem mensagem'),
      filename: String(event && event.filename || ''),
      line: Number(event && event.lineno || 0),
      column: Number(event && event.colno || 0),
      stack: event && event.error && event.error.stack ? String(event.error.stack).slice(0, 3000) : ''
    });
  };
  const onUnhandledRejectionDiagnostic = (event) => {
    if (!diagnosticLogger.isActive()) return;
    const reason = event && event.reason;
    diagnosticLogger.log('PROMISE_ERROR', 'Promise rejeitada sem tratamento.', {
      message: reason && reason.message ? String(reason.message) : String(reason || ''),
      stack: reason && reason.stack ? String(reason.stack).slice(0, 3000) : ''
    });
  };

  const onRecorderClick = (event) => recordGeneralRecorderEvent('click', event);
  const onRecorderDoubleClick = (event) => recordGeneralRecorderEvent('dblclick', event);
  const onRecorderInput = (event) => recordGeneralRecorderEvent('input', event);
  const onRecorderChange = (event) => recordGeneralRecorderEvent('change', event);
  const onRecorderKeyDown = (event) => recordGeneralRecorderEvent('keydown', event);
  const onRecorderKeyUp = (event) => recordGeneralRecorderEvent('keyup', event);
  const onRecorderFocusIn = (event) => recordGeneralRecorderEvent('focusin', event);
  const onRecorderFocusOut = (event) => recordGeneralRecorderEvent('focusout', event);

  document.addEventListener('click', onUserClickDiagnostic, true);
  document.addEventListener('click', onRecorderClick, true);
  document.addEventListener('dblclick', onRecorderDoubleClick, true);
  document.addEventListener('input', onRecorderInput, true);
  document.addEventListener('change', onRecorderChange, true);
  document.addEventListener('focusin', onRecorderFocusIn, true);
  document.addEventListener('focusout', onRecorderFocusOut, true);
  window.addEventListener('keydown', onEmergencyF11, true);
  document.addEventListener('keydown', onEmergencyF11, true);
  document.addEventListener('keydown', onUserKeyDiagnostic, true);
  document.addEventListener('keydown', onRecorderKeyDown, true);
  document.addEventListener('keyup', onRecorderKeyUp, true);
  document.addEventListener('visibilitychange', onVisibilityDiagnostic);
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('focus', onWindowFocusDiagnostic);
    window.addEventListener('blur', onWindowBlurDiagnostic);
    window.addEventListener('error', onWindowErrorDiagnostic);
    window.addEventListener('unhandledrejection', onUnhandledRejectionDiagnostic);
  }

  lastDriftTickAt = (window.performance && typeof window.performance.now === 'function') ? window.performance.now() : Date.now();
  driftTimer = typeof window.setInterval === 'function' ? window.setInterval(() => {
    const now = (window.performance && typeof window.performance.now === 'function') ? window.performance.now() : Date.now();
    const actualMs = now - lastDriftTickAt;
    lastDriftTickAt = now;
    const driftMs = actualMs - 1000;
    if (diagnosticLogger.isActive() && driftMs >= 300) {
      diagnosticLogger.log('TIMER', 'Atraso do event loop/timer detectado.', {
        expectedMs: 1000,
        actualMs: Math.round(actualMs),
        driftMs: Math.round(driftMs),
        state: runtimeState()
      });
    }
  }, 1000) : null;

  document.getElementById('positiva-protheus-start')?.remove();
  document.getElementById(menu.launcherId)?.remove();
  document.getElementById(menu.panelId)?.remove();

  const panel = document.createElement('div');
  panel.id = menu.panelId;
  panel.setAttribute('data-pos-ext-version', EXTENSION_VERSION);
  panel.classList.add('pos-ui-menu-panel');

  Object.assign(panel.style, {
    position: menu.position,
    left: '16px',
    bottom: '70px',
    zIndex: '2147483646',
    width: '240px',
    background: '#ffffff',
    border: '1px solid #d4dbe0',
    borderRadius: '10px',
    boxShadow: '0 8px 26px rgba(0,0,0,.24)',
    overflow: 'hidden',
    fontFamily: 'Arial, sans-serif'
  });

  const header = document.createElement('div');
  header.textContent = 'Rotinas';
  Object.assign(header.style, {
    padding: '11px 14px',
    background: '#0079b8',
    color: '#ffffff',
    fontSize: '13px',
    fontWeight: '700'
  });
  panel.appendChild(header);

  const list = document.createElement('div');
  Object.assign(list.style, { padding: '7px' });

  function showCommissionRunOptions() {
    document.getElementById(RUN_OPTIONS_ID)?.remove();

    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.id = RUN_OPTIONS_ID;
      backdrop.className = 'pos-ui-run-options-backdrop';

      const card = document.createElement('div');
      card.className = 'pos-ui-run-options-card';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'Opções da Emissão de Comissões');
      card.addEventListener('click', (event) => event.stopPropagation());

      const title = document.createElement('div');
      title.textContent = 'Emissão de Comissões';
      Object.assign(title.style, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '16px',
        fontWeight: '700',
        color: '#17313f',
        marginBottom: '5px'
      });

      const subtitle = document.createElement('div');
      subtitle.textContent = 'Escolha como a rotina deve iniciar.';
      Object.assign(subtitle.style, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '12px',
        color: '#667782',
        marginBottom: '15px'
      });

      const optionsWrap = document.createElement('div');
      Object.assign(optionsWrap.style, { display: 'grid', gap: '8px' });

      const makeOption = (text) => {
        const option = document.createElement('label');
        Object.assign(option.style, {
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '12px',
          border: '1px solid #d8e1e6',
          borderRadius: '10px',
          background: '#f8fbfd',
          cursor: 'pointer',
          fontFamily: 'Arial, sans-serif',
          fontSize: '13px',
          color: '#203844',
          userSelect: 'none'
        });
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.style.width = '17px';
        checkbox.style.height = '17px';
        checkbox.style.accentColor = '#0079b8';
        const optionText = document.createElement('span');
        optionText.textContent = text;
        option.appendChild(checkbox);
        option.appendChild(optionText);
        return { option, checkbox };
      };

      const skipGenerationOption = makeOption('Pular geração de lotes');
      const skipApprovalOption = makeOption('Pular aprovação dos lotes');
      const skipPaymentsOption = makeOption('Pular Gera Pagto + atualização do Excel');
      optionsWrap.appendChild(skipGenerationOption.option);
      optionsWrap.appendChild(skipApprovalOption.option);
      optionsWrap.appendChild(skipPaymentsOption.option);

      const actions = document.createElement('div');
      Object.assign(actions.style, {
        display: 'flex',
        justifyContent: 'flex-end',
        gap: '8px',
        marginTop: '16px'
      });

      const makeButton = (text, primary) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        Object.assign(button.style, {
          minWidth: '86px',
          height: '36px',
          padding: '0 14px',
          border: primary ? '1px solid #0079b8' : '1px solid #cbd6dc',
          borderRadius: '8px',
          background: primary ? '#0079b8' : '#ffffff',
          color: primary ? '#ffffff' : '#304650',
          fontFamily: 'Arial, sans-serif',
          fontSize: '12px',
          fontWeight: primary ? '700' : '600',
          cursor: 'pointer',
          transition: 'transform 120ms ease, background-color 150ms ease'
        });
        button.addEventListener('mousedown', () => { button.style.transform = 'scale(.97)'; });
        button.addEventListener('mouseup', () => { button.style.transform = 'scale(1)'; });
        button.addEventListener('mouseleave', () => { button.style.transform = 'scale(1)'; });
        return button;
      };

      const cancel = makeButton('Cancelar', false);
      const start = makeButton('Iniciar', true);
      actions.appendChild(cancel);
      actions.appendChild(start);

      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(optionsWrap);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      const finish = (value) => {
        if (!backdrop.isConnected) return;
        backdrop.classList.remove('pos-ui-run-options-visible');
        window.setTimeout(() => backdrop.remove(), 160);
        resolve(value);
      };

      cancel.addEventListener('click', () => finish(null));
      start.addEventListener('click', () => finish({
        skipLotGeneration: skipGenerationOption.checkbox.checked === true,
        skipLotApproval: skipApprovalOption.checkbox.checked === true,
        skipPayments: skipPaymentsOption.checkbox.checked === true
      }));
      backdrop.addEventListener('click', () => finish(null));
      window.requestAnimationFrame(() => {
        backdrop.classList.add('pos-ui-run-options-visible');
        try { start.focus(); } catch (_) {}
      });
    });
  }

  async function sendExcelSync(data) {
    return await new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({
          type: 'pos-protheus-excel-sync',
          payload: {
            action: 'syncInternalCommissions',
            date: data && data.date || '',
            rows: data && Array.isArray(data.rows) ? data.rows : [],
            mapping: data && data.mapping || null
          }
        }, (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Falha ao comunicar com o helper do Excel.'));
            return;
          }
          if (!response || response.ok !== true) {
            const phase = response && response.phase ? ` [etapa Excel: ${response.phase}]` : '';
            reject(new Error(((response && response.error) || 'O helper do Excel não confirmou a atualização.') + phase));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function readSoomarWorkbook(period) {
    return await new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({
          type: 'pos-protheus-soomar-read',
          payload: { action: 'readSoomarExpenses', period: String(period || '') }
        }, (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Falha ao comunicar com o helper do Soomar.'));
            return;
          }
          if (!response || response.ok !== true) {
            reject(new Error((response && response.error) || 'O helper não confirmou a leitura do arquivo Soomar.'));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function readJorgePdf(period) {
    return await new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({
          type: 'pos-protheus-jorge-read',
          payload: { action: 'readJorgeReimbursementPdf', period: String(period || '') }
        }, (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Falha ao comunicar com o helper do Reembolso Plano Jorge.'));
            return;
          }
          if (!response || response.ok !== true) {
            reject(new Error((response && response.error) || 'O helper não confirmou a leitura do PDF do Reembolso Plano Jorge.'));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function readIssCorretoraPdf(period) {
    return await new Promise((resolve, reject) => {
      try {
        const payload = { action: 'readIssCorretoraPdf' };
        if (period) payload.period = String(period);
        chrome.runtime.sendMessage({
          type: 'pos-protheus-iss-corretora-read',
          payload
        }, (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Falha ao comunicar com o helper do ISS Corretora.'));
            return;
          }
          if (!response || response.ok !== true) {
            reject(new Error((response && response.error) || 'O helper não confirmou a leitura do PDF do ISS Corretora.'));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function readIssCorretoraCsvSources(period) {
    return await new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({
          type: 'pos-protheus-iss-corretora-csv-read',
          payload: { action: 'readIssCorretoraCsvSources', period: String(period || '') }
        }, (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Falha ao comunicar com o helper dos CSVs do ISS Corretora.'));
            return;
          }
          if (!response || response.ok !== true) {
            reject(new Error((response && response.error) || 'O helper não confirmou a leitura dos CSVs do ISS Corretora.'));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function readSantanderCorPayments(referenceDate) {
    return await new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: 'pos-protheus-santander-cor-read', date: referenceDate }, (response) => {
          const lastError = chrome.runtime && chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Falha na comunicação com o leitor Santander COR.'));
            return;
          }
          if (!response || response.ok !== true) {
            reject(new Error((response && response.error) || 'Falha na leitura do Excel Santander COR.'));
            return;
          }
          resolve(response);
        });
      } catch (error) { reject(error); }
    });
  }

  async function readSantanderAdmPayments(referenceDate) {
    return await new Promise((resolve,reject)=>{
      chrome.runtime.sendMessage({type:'pos-protheus-santander-adm-payments-read',date:referenceDate},response=>{
        const lastError=chrome.runtime&&chrome.runtime.lastError;
        if(lastError){reject(new Error(lastError.message||'Falha na comunicação com o leitor Santander ADM.'));return;}
        if(!response||response.ok!==true){reject(new Error(response?.error||'Falha na leitura dos Pagamentos ADM.'));return;}
        resolve(response);
      });
    });
  }

  const SOOMAR_STEP_DELAY_STORAGE_KEY = 'soomarStepDelayMs';

  function loadSoomarStepDelayPreference() {
    return new Promise((resolve) => {
      const fallback = 200;
      try {
        if (!chrome || !chrome.storage || !chrome.storage.local) { resolve(fallback); return; }
        chrome.storage.local.get([SOOMAR_STEP_DELAY_STORAGE_KEY], (result) => {
          try {
            if (chrome.runtime && chrome.runtime.lastError) { resolve(fallback); return; }
          } catch (_) {}
          const stored = result && result[SOOMAR_STEP_DELAY_STORAGE_KEY];
          resolve(api.normalizeSoomarStepDelayMs(stored == null ? fallback : stored));
        });
      } catch (_) { resolve(fallback); }
    });
  }

  function saveSoomarStepDelayPreference(value) {
    const normalized = api.normalizeSoomarStepDelayMs(value);
    return new Promise((resolve) => {
      try {
        if (!chrome || !chrome.storage || !chrome.storage.local) { resolve(false); return; }
        chrome.storage.local.set({ [SOOMAR_STEP_DELAY_STORAGE_KEY]: normalized }, () => resolve(true));
      } catch (_) { resolve(false); }
    });
  }

  async function showSoomarRunOptions(titleText) {
    const initialDelayMs = await loadSoomarStepDelayPreference();
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-soomar-run-options');
      if (existing) existing.remove();

      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-soomar-run-options';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647',
        background: 'rgba(15, 27, 34, .48)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px', boxSizing: 'border-box'
      });

      const card = document.createElement('div');
      Object.assign(card.style, {
        width: 'min(430px, 92vw)', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif'
      });

      const title = document.createElement('div');
      title.textContent = String(titleText || 'Soomar – Despesas');
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847', marginBottom: '6px' });

      const subtitle = document.createElement('div');
      subtitle.textContent = 'Escolha as opções desta execução.';
      Object.assign(subtitle.style, { fontSize: '12px', color: '#526b76', marginBottom: '14px' });

      const option = document.createElement('label');
      Object.assign(option.style, {
        display: 'flex', alignItems: 'center', gap: '10px', padding: '12px',
        border: '1px solid #d8e1e6', borderRadius: '10px', background: '#f8fbfd',
        cursor: 'pointer', fontSize: '13px', color: '#203844', userSelect: 'none'
      });
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = false;
      checkbox.style.width = '17px';
      checkbox.style.height = '17px';
      checkbox.style.accentColor = '#0079b8';
      const optionText = document.createElement('span');
      optionText.textContent = 'Mostrar validador de dados';
      option.appendChild(checkbox);
      option.appendChild(optionText);

      const approvalOption = document.createElement('label');
      Object.assign(approvalOption.style, {
        display: 'flex', alignItems: 'center', gap: '10px', padding: '12px',
        marginTop: '10px', border: '1px solid #d8e1e6', borderRadius: '10px', background: '#f8fbfd',
        cursor: 'pointer', fontSize: '13px', color: '#203844', userSelect: 'none'
      });
      const approvalCheckbox = document.createElement('input');
      approvalCheckbox.type = 'checkbox';
      approvalCheckbox.checked = false;
      approvalCheckbox.style.width = '17px';
      approvalCheckbox.style.height = '17px';
      approvalCheckbox.style.accentColor = '#0079b8';
      const approvalOptionText = document.createElement('span');
      approvalOptionText.textContent = 'Iniciar na etapa de aprovação';
      approvalOption.appendChild(approvalCheckbox);
      approvalOption.appendChild(approvalOptionText);

      const delayBox = document.createElement('div');
      Object.assign(delayBox.style, {
        marginTop: '12px', padding: '12px', border: '1px solid #d8e1e6', borderRadius: '10px',
        background: '#f8fbfd'
      });
      const delayHeader = document.createElement('div');
      Object.assign(delayHeader.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '9px' });
      const delayLabel = document.createElement('span');
      delayLabel.textContent = 'Delay entre ações';
      Object.assign(delayLabel.style, { fontSize: '13px', color: '#203844', fontWeight: '700' });
      const delayValue = document.createElement('span');
      delayValue.textContent = initialDelayMs >= 1000 ? '1 s' : (initialDelayMs + ' ms');
      Object.assign(delayValue.style, { fontSize: '12px', color: '#0079b8', fontWeight: '700', minWidth: '58px', textAlign: 'right' });
      delayHeader.appendChild(delayLabel);
      delayHeader.appendChild(delayValue);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '100';
      slider.max = '1000';
      slider.step = '100';
      slider.value = String(initialDelayMs);
      slider.style.width = '100%';
      slider.style.accentColor = '#0079b8';
      slider.setAttribute('aria-label', 'Delay entre ações');

      const delayScale = document.createElement('div');
      Object.assign(delayScale.style, { display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontSize: '10px', color: '#71838c' });
      const fast = document.createElement('span');
      fast.textContent = '100 ms';
      const slow = document.createElement('span');
      slow.textContent = '1 s';
      delayScale.appendChild(fast);
      delayScale.appendChild(slow);
      delayBox.appendChild(delayHeader);
      delayBox.appendChild(slider);
      delayBox.appendChild(delayScale);
      slider.addEventListener('input', () => {
        const value = Math.max(100, Math.min(1000, Number(slider.value) || 200));
        delayValue.textContent = value >= 1000 ? '1 s' : (value + ' ms');
      });

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' });
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = 'Cancelar';
      const start = document.createElement('button');
      start.type = 'button';
      start.textContent = 'Iniciar';
      for (const button of [cancel, start]) {
        Object.assign(button.style, {
          minWidth: '86px', height: '36px', padding: '0 14px', borderRadius: '8px',
          fontFamily: 'Arial, sans-serif', fontSize: '12px', fontWeight: '700', cursor: 'pointer'
        });
      }
      Object.assign(cancel.style, { border: '1px solid #cbd6dc', background: '#fff', color: '#304650' });
      Object.assign(start.style, { border: '1px solid #0079b8', background: '#0079b8', color: '#fff' });
      actions.appendChild(cancel);
      actions.appendChild(start);

      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(option);
      card.appendChild(approvalOption);
      card.appendChild(delayBox);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      const finish = (value) => {
        if (backdrop.isConnected) backdrop.remove();
        resolve(value);
      };
      cancel.addEventListener('click', () => finish(null));
      start.addEventListener('click', async () => { const selectedDelayMs = Math.max(100, Math.min(1000, Number(slider.value) || 200)); await saveSoomarStepDelayPreference(selectedDelayMs); finish({ showDataValidator: checkbox.checked === true, startAtApproval: approvalCheckbox.checked === true, stepDelayMs: selectedDelayMs }); });
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(null); });
      try { start.focus(); } catch (_) {}
    });
  }

  function formatSoomarMoney(cents) {
    const numeric = Number(cents || 0) / 100;
    try {
      return numeric.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    } catch (_) {
      return 'R$ ' + numeric.toFixed(2).replace('.', ',');
    }
  }

  function buildSoomarPreviewText(preview, source, headingText) {
    const lines = [];
    lines.push(String(headingText || 'SOOMAR') + ' - CONFERÊNCIA DE DESPESAS');
    lines.push('Arquivo: ' + String(source && source.workbookName || ''));
    lines.push('Período: ' + String(preview && preview.period || ''));
    lines.push('Itens com valor: ' + String(preview && preview.rows ? preview.rows.length : 0));
    const unmapped = (preview && preview.rows ? preview.rows : []).filter((row) => !row.mappingFound).length;
    if (unmapped) lines.push('ATENÇÃO: ' + unmapped + ' item(ns) sem mapeamento de Tipo/Descrição.');
    lines.push('');

    (preview && preview.rows ? preview.rows : []).forEach((row, index) => {
      lines.push(String(index + 1).padStart(2, '0') + '. ' + row.observation);
      lines.push('Data Despesa : ' + row.dateText);
      lines.push('Tipo Despesa : ' + (row.typeCode || 'SEM MAPEAMENTO'));
      lines.push('Descrição    : ' + row.description);
      lines.push('Qtd. KM      : ' + row.quantityKm);
      lines.push('Valor KM     : ' + formatSoomarMoney(row.valueKmCents));
      lines.push('Vlr. Despesa : ' + formatSoomarMoney(row.valueCents));
      lines.push('Num. Recibo  : ' + row.receiptNumber);
      lines.push('Observação   : ' + row.observation);
      lines.push('');
    });
    return lines.join('\n');
  }

  function showSoomarPreview(preview, source, signal, titleText) {
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-soomar-preview-modal');
      if (existing) existing.remove();

      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-soomar-preview-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647',
        background: 'rgba(15, 27, 34, .48)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px', boxSizing: 'border-box'
      });

      const card = document.createElement('div');
      Object.assign(card.style, {
        width: 'min(960px, 94vw)', maxHeight: '88vh', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px'
      });

      const title = document.createElement('div');
      title.textContent = String(titleText || 'Soomar') + ' – Conferência de despesas';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });

      const subtitle = document.createElement('div');
      const unmapped = (preview.rows || []).filter((row) => !row.mappingFound).length;
      subtitle.textContent = (preview.rows || []).length + ' item(ns) com valor encontrados' + (unmapped ? ' • ' + unmapped + ' sem mapeamento' : ' • todos mapeados');
      Object.assign(subtitle.style, { fontSize: '12px', color: unmapped ? '#a12622' : '#526b76' });

      const textarea = document.createElement('textarea');
      textarea.readOnly = true;
      textarea.value = buildSoomarPreviewText(preview, source, titleText);
      Object.assign(textarea.style, {
        width: '100%', minHeight: '470px', maxHeight: '65vh', resize: 'vertical', boxSizing: 'border-box',
        border: '1px solid #cfdbe1', borderRadius: '8px', padding: '12px', background: '#f8fbfd',
        color: '#16262d', fontFamily: 'Consolas, "Courier New", monospace', fontSize: '12px', lineHeight: '1.45'
      });

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end' });
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Continuar';
      Object.assign(close.style, {
        minWidth: '92px', height: '36px', border: '1px solid #0079b8', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });
      actions.appendChild(close);
      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(textarea);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      const finish = () => {
        if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', finish);
        if (backdrop.isConnected) backdrop.remove();
        resolve();
      };
      close.addEventListener('click', finish);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(); });
      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) finish();
        else signal.addEventListener('abort', finish, { once: true });
      }
      try { textarea.focus(); textarea.setSelectionRange(0, 0); } catch (_) {}
    });
  }

  async function runSoomarRoutine(item, routine, runOptions) {
    runOptions = runOptions || {};
    const stepDelayMs = api.normalizeSoomarStepDelayMs(runOptions.stepDelayMs);
    const original = routine.label;
    const periodInfo = api.getSoomarPeriodInfo(new Date());

    await diagnosticLogger.startRun({
      version: EXTENSION_VERSION,
      visibility: document.visibilityState,
      focus: (() => { try { return document.hasFocus(); } catch (_) { return false; } })(),
      userAgent: String((window.navigator && window.navigator.userAgent) || ''),
      extra: { href: String((window.location && window.location.href) || ''), trigger: 'menu', routine: 'soomar-despesas', period: periodInfo.period, showDataValidator: runOptions.showDataValidator === true, startAtApproval: runOptions.startAtApproval === true, stepDelayMs }
    });

    diagnosticLogger.log('SOOMAR_DELAY_CONFIG', 'Delay entre ações configurado para esta execução.', { stepDelayMs });

    runningAbortOrigin = 'none';
    runningController = new AbortController();
    let soomarOwnBackgroundProtection = false;
    showDebugPanel();
    setCancelEnabled(true);
    item.disabled = true;
    item.style.cursor = 'default';
    item.style.background = '#eef6fb';

    try {
      const status = 'SOOMAR — procurando PNB_Despesas_Soomar_' + periodInfo.period + '.xlsx...';
      item.textContent = status;
      setDebugStatus(status);
      diagnosticLogger.log('STATUS', status, runtimeState());

      const source = await readSoomarWorkbook(periodInfo.period);
      if (runningController.signal.aborted) throw api.makeAbortError();
      diagnosticLogger.log('SOOMAR_SOURCE_READY', 'Arquivo mensal do Soomar lido diretamente do XLSX.', {
        workbookName: source.workbookName || '', workbookPath: source.workbookPath || '', rows: Array.isArray(source.rows) ? source.rows.length : 0
      });

      const preview = api.buildSoomarExpensePreview(source.rows || [], new Date());
      const unknown = preview.rows.filter((row) => !row.mappingFound);
      diagnosticLogger.log('SOOMAR_PREVIEW_READY', 'Prévia de despesas montada.', {
        total: preview.rows.length,
        mapped: preview.rows.length - unknown.length,
        unmapped: unknown.map((row) => row.observation)
      });

      if (runOptions.showDataValidator) {
        const previewStatus = 'SOOMAR — ' + preview.rows.length + ' despesa(s) encontrada(s). Conferindo...';
        item.textContent = previewStatus;
        setDebugStatus(previewStatus);
        await showSoomarPreview(preview, source, runningController.signal);
        if (runningController.signal.aborted) throw api.makeAbortError();
      } else {
        diagnosticLogger.log('SOOMAR_PREVIEW_SKIPPED', 'Validador de dados desabilitado nesta execução; os dados estruturados permanecem disponíveis para o lançamento.', {
          total: preview.rows.length
        });
      }

      const onSoomarStatus = (message) => {
        const text = String(message || '');
        item.textContent = text;
        setDebugStatus(text);
        diagnosticLogger.log('STATUS', text, runtimeState());
      };
      const ensureSoomarBackgroundProtection = async () => {
        if (!backgroundProtectionActive) {
          await startBackgroundProtection();
          soomarOwnBackgroundProtection = true;
        } else {
          const protection = await sendBackgroundProtection('refresh');
          renderBackgroundProtection(protection);
          diagnosticLogger.log('BACKGROUND', 'Proteção Edge/CDP atualizada antes da navegação Soomar.', protection);
        }
      };

      if (!preview.rows.length) throw new Error('Soomar: não há despesa com valor para processar.');

      if (runOptions.startAtApproval === true) {
        diagnosticLogger.log('SOOMAR_APPROVAL_ONLY', 'Execução iniciada diretamente na etapa de aprovação.', { total: preview.rows.length });
        await ensureSoomarBackgroundProtection();
        await api.runSoomarApprovalSelection(document, preview.rows, {
          signal: runningController.signal,
          onStatus: onSoomarStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedClick: sendTrustedClick,
          onTrustedDoubleClick: sendTrustedDoubleClick,
          stepDelayMs
        });
      } else {
        await api.runSoomarEntryPreparation(document, {
          signal: runningController.signal,
          onStatus: onSoomarStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          stepDelayMs
        });
        if (runningController.signal.aborted) throw api.makeAbortError();

        await ensureSoomarBackgroundProtection();

        await api.runSoomarPostParameterNavigation(document, {
          signal: runningController.signal,
          onStatus: onSoomarStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedClick: sendTrustedClick,
          stepDelayMs
        });
        if (runningController.signal.aborted) throw api.makeAbortError();

        await api.runSoomarExpenseRows(document, preview.rows, {
          signal: runningController.signal,
          onStatus: onSoomarStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedDoubleClick: sendTrustedDoubleClick,
          onTrustedKey: sendTrustedKey,
          onTrustedText: sendTrustedText,
          stepDelayMs
        });
        if (runningController.signal.aborted) throw api.makeAbortError();

        await api.runSoomarSubmissionAndApprovalSelection(document, preview.rows, {
          signal: runningController.signal,
          onStatus: onSoomarStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedClick: sendTrustedClick,
          onTrustedDoubleClick: sendTrustedDoubleClick,
          stepDelayMs
        });
      }
      if (runningController.signal.aborted) throw api.makeAbortError();

      const detail = runOptions.startAtApproval === true
        ? ('Soomar: ' + preview.rows.length + ' despesa(s) localizada(s) e marcada(s) para aprovação; confirmação da aprovação ainda não executada.')
        : ('Soomar: ' + preview.rows.length + ' despesa(s) enviadas e marcada(s) para aprovação; confirmação da aprovação ainda não executada.');
      await diagnosticLogger.stopRun('concluída', { detail, period: periodInfo.period });
      item.textContent = detail;
      setDebugStatus(detail);
      window.setTimeout(() => {
        item.textContent = original;
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
        closeMenu();
      }, 1800);
    } catch (error) {
      if (error && error.name === 'AbortError') {
        setDebugStatus('Rotina Soomar cancelada pelo usuário.');
        await diagnosticLogger.stopRun('cancelada pelo usuário', { origin: runningAbortOrigin });
      } else {
        const message = String(error && error.message || 'Falha na rotina Soomar');
        item.textContent = message;
        setDebugStatus('ERRO: ' + message);
        diagnosticLogger.log('ERROR', 'Falha na rotina Soomar.', { message, stack: error && error.stack ? String(error.stack).slice(0, 4000) : '' });
        await diagnosticLogger.stopRun('erro', { message });
        item.style.color = '#a12622';
      }
      window.setTimeout(() => {
        item.textContent = original;
        item.style.color = '#1a1a1a';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
      }, 3000);
    } finally {
      if (soomarOwnBackgroundProtection) {
        try { await stopBackgroundProtection(); } catch (_) {}
      }
      runningController = null;
      runningAbortOrigin = 'none';
      setCancelEnabled(false);
      hideDebugPanel();
    }
  }

  async function runJorgeReimbursementRoutine(item, routine, runOptions) {
    runOptions = runOptions || {};
    const stepDelayMs = api.normalizeSoomarStepDelayMs(runOptions.stepDelayMs);
    const original = routine.label;
    const periodInfo = api.getSoomarPeriodInfo(new Date());

    await diagnosticLogger.startRun({
      version: EXTENSION_VERSION,
      visibility: document.visibilityState,
      focus: (() => { try { return document.hasFocus(); } catch (_) { return false; } })(),
      userAgent: String((window.navigator && window.navigator.userAgent) || ''),
      extra: { href: String((window.location && window.location.href) || ''), trigger: 'menu', routine: 'reembolso-plano-jorge', period: periodInfo.period, showDataValidator: runOptions.showDataValidator === true, startAtApproval: runOptions.startAtApproval === true, stepDelayMs }
    });

    diagnosticLogger.log('JORGE_DELAY_CONFIG', 'Delay entre ações configurado para esta execução.', { stepDelayMs });

    runningAbortOrigin = 'none';
    runningController = new AbortController();
    let ownBackgroundProtection = false;
    showDebugPanel();
    setCancelEnabled(true);
    item.disabled = true;
    item.style.cursor = 'default';
    item.style.background = '#eef6fb';

    try {
      const month = String(periodInfo.month).padStart(2, '0');
      const status = 'PLANO JORGE — procurando ' + month + '.pdf...';
      item.textContent = status;
      setDebugStatus(status);
      diagnosticLogger.log('STATUS', status, runtimeState());

      const rawSource = await readJorgePdf(periodInfo.period);
      if (runningController.signal.aborted) throw api.makeAbortError();
      diagnosticLogger.log('JORGE_SOURCE_READY', 'PDF mensal do Reembolso Plano Jorge lido diretamente do arquivo.', {
        pdfName: rawSource.pdfName || '', pdfPath: rawSource.pdfPath || '', bytesBase64: String(rawSource.pdfBase64 || '').length
      });

      const extracted = api.extractJorgeReimbursementFromPdfBase64(rawSource.pdfBase64 || '', periodInfo.period);
      const preview = api.buildJorgeReimbursementPreview(extracted, new Date());
      const source = {
        workbookName: rawSource.pdfName || (month + '.pdf'),
        workbookPath: rawSource.pdfPath || '',
        pdfName: rawSource.pdfName || (month + '.pdf'),
        pdfPath: rawSource.pdfPath || ''
      };
      diagnosticLogger.log('JORGE_PREVIEW_READY', 'Dados do pagamento extraídos do PDF e preparados para lançamento.', {
        paymentDate: extracted.paymentDate,
        valueCents: extracted.valueCents,
        typeCode: preview.rows[0] && preview.rows[0].typeCode,
        collaboratorCode: '000007',
        observation: preview.rows[0] && preview.rows[0].observation
      });

      if (runOptions.showDataValidator) {
        const previewStatus = 'PLANO JORGE — dados encontrados. Conferindo...';
        item.textContent = previewStatus;
        setDebugStatus(previewStatus);
        await showSoomarPreview(preview, source, runningController.signal, 'Reembolso Plano Jorge');
        if (runningController.signal.aborted) throw api.makeAbortError();
      } else {
        diagnosticLogger.log('JORGE_PREVIEW_SKIPPED', 'Validador de dados desabilitado; dados estruturados permanecem disponíveis para lançamento.', { total: preview.rows.length });
      }

      const onStatus = (message) => {
        const text = String(message || '').replace(/^SOOMAR\s*—/i, 'PLANO JORGE —');
        item.textContent = text;
        setDebugStatus(text);
        diagnosticLogger.log('STATUS', text, runtimeState());
      };
      const ensureBackgroundProtection = async () => {
        if (!backgroundProtectionActive) {
          await startBackgroundProtection();
          ownBackgroundProtection = true;
        } else {
          const protection = await sendBackgroundProtection('refresh');
          renderBackgroundProtection(protection);
          diagnosticLogger.log('BACKGROUND', 'Proteção Edge/CDP atualizada antes da navegação do Reembolso Plano Jorge.', protection);
        }
      };

      if (runOptions.startAtApproval === true) {
        diagnosticLogger.log('JORGE_APPROVAL_ONLY', 'Execução iniciada diretamente na etapa de aprovação.', { total: preview.rows.length });
        await ensureBackgroundProtection();
        await api.runSoomarApprovalSelection(document, preview.rows, {
          signal: runningController.signal,
          onStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedClick: sendTrustedClick,
          onTrustedDoubleClick: sendTrustedDoubleClick,
          stepDelayMs
        });
      } else {
        await api.runSoomarEntryPreparation(document, {
          signal: runningController.signal,
          onStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          stepDelayMs
        });
        if (runningController.signal.aborted) throw api.makeAbortError();

        await ensureBackgroundProtection();
        await api.runSoomarPostParameterNavigation(document, {
          signal: runningController.signal,
          onStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedClick: sendTrustedClick,
          collaboratorCode: '000007',
          stepDelayMs
        });
        if (runningController.signal.aborted) throw api.makeAbortError();

        await api.runSoomarExpenseRows(document, preview.rows, {
          signal: runningController.signal,
          onStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedDoubleClick: sendTrustedDoubleClick,
          onTrustedKey: sendTrustedKey,
          onTrustedText: sendTrustedText,
          stepDelayMs
        });
        if (runningController.signal.aborted) throw api.makeAbortError();

        await api.runSoomarSubmissionAndApprovalSelection(document, preview.rows, {
          signal: runningController.signal,
          onStatus,
          onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
          onTrustedClick: sendTrustedClick,
          onTrustedDoubleClick: sendTrustedDoubleClick,
          stepDelayMs
        });
      }
      if (runningController.signal.aborted) throw api.makeAbortError();

      const detail = runOptions.startAtApproval === true
        ? 'Reembolso Plano Jorge localizado e marcado para aprovação; confirmação da aprovação ainda não executada.'
        : 'Reembolso Plano Jorge enviado e marcado para aprovação; confirmação da aprovação ainda não executada.';
      await diagnosticLogger.stopRun('concluída', { detail, period: periodInfo.period, paymentDate: extracted.paymentDate, valueCents: extracted.valueCents });
      item.textContent = detail;
      setDebugStatus(detail);
      window.setTimeout(() => {
        item.textContent = original;
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
        closeMenu();
      }, 1800);
    } catch (error) {
      if (error && error.name === 'AbortError') {
        setDebugStatus('Rotina Reembolso Plano Jorge cancelada pelo usuário.');
        await diagnosticLogger.stopRun('cancelada pelo usuário', { origin: runningAbortOrigin });
      } else {
        const message = String(error && error.message || 'Falha na rotina Reembolso Plano Jorge');
        item.textContent = message;
        setDebugStatus('ERRO: ' + message);
        diagnosticLogger.log('ERROR', 'Falha na rotina Reembolso Plano Jorge.', { message, stack: error && error.stack ? String(error.stack).slice(0, 4000) : '' });
        await diagnosticLogger.stopRun('erro', { message });
        item.style.color = '#a12622';
      }
      window.setTimeout(() => {
        item.textContent = original;
        item.style.color = '#1a1a1a';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
      }, 3000);
    } finally {
      if (ownBackgroundProtection) {
        try { await stopBackgroundProtection(); } catch (_) {}
      }
      runningController = null;
      runningAbortOrigin = 'none';
      setCancelEnabled(false);
      hideDebugPanel();
    }
  }

  const SANTANDER_BANK_MODELS_KEY = 'santanderCorBankMovementModelsV1';
  const SANTANDER_ADM_BANK_MODELS_KEY = 'santanderAdmBankMovementModelsV1';

  function loadSantanderBankModels(isAdmin=false) {
    const storageKey=isAdmin?SANTANDER_ADM_BANK_MODELS_KEY:SANTANDER_BANK_MODELS_KEY;
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.get([storageKey], (values) => {
          const err = chrome.runtime.lastError;
          if (err) { reject(new Error(err.message)); return; }
          try {
            const saved = values && values[storageKey];
            resolve(api.validateSantanderBankModels(saved === undefined ? (isAdmin?api.getSantanderAdmDefaultModels():api.getSantanderBankDefaultModels()) : saved));
          } catch (error) { reject(error); }
        });
      } catch (error) { reject(error); }
    });
  }

  function saveSantanderBankModels(models,isAdmin=false) {
    const storageKey=isAdmin?SANTANDER_ADM_BANK_MODELS_KEY:SANTANDER_BANK_MODELS_KEY;
    const checked = api.validateSantanderBankModels(models);
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.set({ [storageKey]: checked }, () => {
          const err = chrome.runtime.lastError;
          if (err) reject(new Error(err.message)); else resolve();
        });
      } catch (error) { reject(error); }
    });
  }

  const SANTANDER_RECEIVABLES_MUTUO_MODEL_KEY='santanderCorReceivablesMutuoModelV1';
  function loadSantanderReceivablesMutuoModel() {
    return new Promise((resolve,reject)=>{
      try { chrome.storage.local.get([SANTANDER_RECEIVABLES_MUTUO_MODEL_KEY],(data)=>{
        const error=chrome.runtime.lastError;
        if(error){reject(new Error(error.message));return;}
        try{resolve(api.validateSantanderReceivablesMutuoModel(
          data&&data[SANTANDER_RECEIVABLES_MUTUO_MODEL_KEY]!==undefined
            ?data[SANTANDER_RECEIVABLES_MUTUO_MODEL_KEY]
            :api.getSantanderReceivablesMutuoDefaultModel()));}
        catch(err){reject(err);}
      });}catch(err){reject(err);}
    });
  }
  function saveSantanderReceivablesMutuoModel(model) {
    const value=api.validateSantanderReceivablesMutuoModel(model);
    return new Promise((resolve,reject)=>{
      chrome.storage.local.set({[SANTANDER_RECEIVABLES_MUTUO_MODEL_KEY]:value},()=>{
        const error=chrome.runtime.lastError;
        if(error)reject(new Error(error.message));else resolve(value);
      });
    });
  }

  // Cadastro persistente: a planilha antiga é apenas referência inicial.
  async function showSantanderBankModels(isAdmin=false) {
    let models,receivableModel;
    try { [models,receivableModel] = await Promise.all([
      loadSantanderBankModels(isAdmin),isAdmin?Promise.resolve(null):loadSantanderReceivablesMutuoModel()]); }
    catch (error) { setDebugStatus('Modelos: ' + error.message); return; }
    document.getElementById('positiva-santander-bank-models-modal')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'positiva-santander-bank-models-modal';
    Object.assign(overlay.style, { position:'fixed', inset:'0', zIndex:'2147483647',
      background:'rgba(10,26,36,.58)', display:'flex', justifyContent:'center', alignItems:'center',
      padding:'18px', boxSizing:'border-box', fontFamily:'Arial,sans-serif' });
    const card = document.createElement('div');
    card.setAttribute('role','dialog'); card.setAttribute('aria-modal','true');
    card.setAttribute('aria-label','Modelos de Movimento Bancário');
    Object.assign(card.style, { width:'min(1080px,97vw)', height:'min(760px,92vh)',
      background:'#fff', borderRadius:'13px', boxShadow:'0 18px 60px rgba(0,0,0,.32)',
      padding:'18px', boxSizing:'border-box', display:'flex', flexDirection:'column', gap:'10px', overflow:'hidden' });
    const title = document.createElement('h2');
    title.textContent = 'Modelos · Movimento Bancário '+(isAdmin?'ADM':'COR');
    Object.assign(title.style, { fontSize:'18px', margin:'0', color:'#173847' });
    const description = document.createElement('div');
    description.textContent = 'Cadastre as regras pelo histórico do Santander. As contas A–D são origem; E–H são destino. Todas as alterações ficam salvas neste navegador.';
    Object.assign(description.style, { fontSize:'12px', color:'#617580', lineHeight:'1.5' });
    const note = document.createElement('div');
    Object.assign(note.style, { minHeight:'16px', fontSize:'12px', color:'#246b45' });
    const listWrap = document.createElement('div');
    Object.assign(listWrap.style, { flex:'1 1 auto', overflow:'auto', border:'1px solid #d8e1e6', borderRadius:'8px', minHeight:'120px' });
    const table = document.createElement('table');
    Object.assign(table.style, { width:'100%', borderCollapse:'collapse', fontSize:'12px', color:'#1f3c48' });
    const thead = document.createElement('thead');
    const head = document.createElement('tr');
    for (const name of ['Histórico Santander','Tipo','Origem (A–D)','Destino (E–H)','Apelido','Leitura','Ação']) {
      const th = document.createElement('th'); th.textContent = name;
      Object.assign(th.style, { textAlign:'left', padding:'9px', background:'#eaf3f7', position:'sticky', top:'0', whiteSpace:'nowrap' });
      head.appendChild(th);
    }
    thead.appendChild(head);
    const tbody = document.createElement('tbody'); table.append(thead,tbody); listWrap.appendChild(table);
    const form = document.createElement('form');
    Object.assign(form.style, { border:'1px solid #d8e1e6', borderRadius:'9px', padding:'10px',
      display:'grid', gridTemplateColumns:'repeat(4,minmax(0,1fr))', gap:'8px',
      overflowY:'auto', flexShrink:'1' });
    const fields = {};
    const makeInput = (name,key,span=1,choices) => {
      const label = document.createElement('label');
      Object.assign(label.style, { fontSize:'11px', color:'#4a606d', gridColumn:'span '+span, display:'flex', flexDirection:'column', gap:'4px' });
      label.textContent = name;
      const input = choices ? document.createElement('select') : document.createElement('input');
      if (choices) for (const [value,text] of choices) {
        const option = document.createElement('option'); option.value=value; option.textContent=text; input.appendChild(option);
      } else input.type = 'text';
      Object.assign(input.style, { width:'100%', minWidth:'0', height:'30px', boxSizing:'border-box', border:'1px solid #cbd6dc',
        background:'#fff', borderRadius:'6px', padding:'5px', color:'#173847', fontSize:'12px' });
      label.appendChild(input); form.appendChild(label); fields[key] = input;
    };
    makeInput('Histórico Santander (* no final = início fixo)','history',2);
    makeInput('Nome/Apelido no conciliador','alias',2);
    makeInput('Categoria','category',1,isAdmin?[['movimento','Movimento'],['tarifa','Tarifa']]:[['movimento','Movimento'],['tarifa','Tarifa'],['comissao','Comissão (separada)']]);
    makeInput('Ocorrências','matchMode',1,[['todos','Todas'],['primeiro','Só primeira (VBA antigo)'],['somar','Somar CDB/RDB (ADM)'],['prefixo','Histórico começa com...']]);
    const codes = [
      ['Origem · Banco','sourceBank'],['Origem · Agência','sourceAgency'],['Origem · Conta','sourceAccount'],['Origem · Natureza','sourceNature'],
      ['Destino · Banco','targetBank'],['Destino · Agência','targetAgency'],['Destino · Conta','targetAccount'],['Destino · Natureza','targetNature']
    ];
    for (const [name,key] of codes) makeInput(name,key);
    const formActions = document.createElement('div');
    Object.assign(formActions.style, { gridColumn:'span 4', display:'flex', gap:'8px', justifyContent:'flex-end' });
    const makeButton = (label,primary=false) => {
      const button=document.createElement('button'); button.type='button';button.textContent=label;
      Object.assign(button.style, { fontSize:'12px', padding:'9px 13px', border:'1px solid '+(primary?'#0079b8':'#bccbd3'),
        borderRadius:'7px', cursor:'pointer', background:primary?'#0079b8':'#fff', color:primary?'#fff':'#173847', fontWeight:'700' });
      return button;
    };
    const reset = makeButton('Novo modelo'); const save = makeButton('Salvar modelo',true);
    const close = makeButton('Fechar'); const defaults = makeButton('Restaurar modelos padrão');
    formActions.append(reset, save); form.appendChild(formActions);
    // Mesmo botão Modelos: regras independentes de Contas a Receber.
    const recWrap=document.createElement('section');
    Object.assign(recWrap.style,{border:'1px solid #d5e4ed',background:'#f5fafc',
      borderRadius:'9px',padding:'10px',display:'flex',flexDirection:'column',gap:'8px'});
    const recHeading=document.createElement('div');
    recHeading.textContent='Contas a Receber · Mútuo ADM → COR';
    Object.assign(recHeading.style,{color:'#17455b',fontWeight:'700',fontSize:'13px'});
    const recForm=document.createElement('div');
    Object.assign(recForm.style,{display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:'8px'});
    const receivableFields={};
    for(const [key,label] of [['prefix','Prefixo'],['type','Tipo'],['nature','Natureza'],
      ['customer','Cliente'],['history','Histórico']]){
      const wrap=document.createElement('label');
      Object.assign(wrap.style,{fontSize:'11px',color:'#4a606d',display:'flex',flexDirection:'column',gap:'3px'});
      wrap.textContent=label;
      const input=document.createElement('input');input.type='text';
      input.setAttribute('aria-label','Mútuo COR - '+label);
      Object.assign(input.style,{width:'100%',minWidth:'0',height:'30px',boxSizing:'border-box',
        border:'1px solid #cbd6dc',borderRadius:'6px',padding:'5px',fontSize:'12px'});
      wrap.append(input);recForm.append(wrap);receivableFields[key]=input;
    }
    const recActions=document.createElement('div');
    Object.assign(recActions.style,{display:'flex',justifyContent:'flex-end',gap:'8px'});
    const recReset=document.createElement('button');recReset.type='button';recReset.textContent='Restaurar mútuo padrão';
    const recSave=document.createElement('button');recSave.type='button';recSave.textContent='Salvar regra de mútuo';
    for(const button of [recReset,recSave])Object.assign(button.style,{padding:'7px 11px',borderRadius:'6px',
      border:'1px solid #b8cdda',cursor:'pointer',background:'#fff',color:'#1b536d',fontWeight:'700'});
    Object.assign(recSave.style,{background:'#0079b8',color:'#fff',borderColor:'#0079b8'});
    const recNote=document.createElement('span');
    Object.assign(recNote.style,{fontSize:'11px',color:'#33754c',alignSelf:'center',marginRight:'auto'});
    recActions.append(recNote,recReset,recSave);
    recWrap.append(recHeading,recForm,recActions);
    const refreshReceivables=()=>{for(const key of Object.keys(receivableFields))
      receivableFields[key].value=receivableModel[key]||'';};
    recSave.addEventListener('click',async()=>{
      const next={};for(const key of Object.keys(receivableFields))next[key]=receivableFields[key].value.trim();
      try {receivableModel=await saveSantanderReceivablesMutuoModel(next);
        recNote.textContent='Regra salva.';recNote.style.color='#33754c';refreshReceivables();}
      catch(err){recNote.textContent=err.message;recNote.style.color='#b34138';}
    });
    recReset.addEventListener('click',async()=>{
      if(!window.confirm('Restaurar os valores padrão do mútuo ADM → COR?'))return;
      try{receivableModel=await saveSantanderReceivablesMutuoModel(api.getSantanderReceivablesMutuoDefaultModel());
        refreshReceivables();recNote.textContent='Padrão restaurado.';recNote.style.color='#33754c';}
      catch(err){recNote.textContent=err.message;recNote.style.color='#b34138';}
    });
    if(!isAdmin) refreshReceivables();
    if(isAdmin) recWrap.style.display='none';
    const footer = document.createElement('div');
    Object.assign(footer.style,{ display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px' });
    footer.append(defaults,close);
    let editingId = null;
    const clearForm = () => {
      editingId = null;
      for (const field of Object.values(fields)) field.value = '';
      fields.category.value='movimento'; fields.matchMode.value='todos';
      save.textContent = 'Adicionar modelo';
      fields.history.focus();
    };
    const loadForm = (model) => {
      editingId = model.id;
      for (const key of Object.keys(fields)) fields[key].value = model[key] || '';
      save.textContent='Salvar alterações';
      fields.history.focus();
    };
    const render = () => {
      tbody.replaceChildren();
      for (const model of models) {
        const tr=document.createElement('tr');
        const account=(side)=>['Bank','Agency','Account','Nature'].map((key)=>model[side+key]||'—').join(' / ');
        const values=[model.history,model.category,account('source'),account('target'),model.alias,model.matchMode];
        for (const value of values) {
          const td=document.createElement('td');td.textContent=value;
          Object.assign(td.style,{ padding:'8px',borderBottom:'1px solid #e4eaed',whiteSpace:'nowrap' });tr.appendChild(td);
        }
        const td=document.createElement('td');td.style.whiteSpace='nowrap';
        const edit=makeButton('Editar');edit.style.padding='5px 8px';
        const remove=makeButton('Excluir');remove.style.padding='5px 8px';remove.style.marginLeft='5px';
        edit.addEventListener('click',()=>loadForm(model));
        remove.addEventListener('click',async()=>{
          if (!window.confirm('Excluir o modelo: '+model.history+'?')) return;
          const next=models.filter(row=>row.id!==model.id);
          try { await saveSantanderBankModels(next,isAdmin);models=next;note.textContent='Modelo excluído.';render();clearForm(); }
          catch(error) {note.textContent='Erro ao excluir: '+error.message;}
        });
        td.append(edit,remove);tr.appendChild(td);tbody.appendChild(tr);
      }
    };
    save.addEventListener('click',async()=>{
      const id = editingId || 'personalizado-'+Date.now().toString(36);
      const item=editingId?{...models.find(r=>r.id===editingId),id}:{id};
      for(const key of Object.keys(fields)) item[key]=fields[key].value.trim();
      const next=editingId?models.map(row=>row.id===editingId?item:row):[...models,item];
      try {
        const checked=api.validateSantanderBankModels(next);
        // Mesmo histórico em dois modelos não pode gerar lançamentos de destino ambíguo.
        const clashes=checked.filter(row=>api.normalizeSantanderBankHistory(row.history)===api.normalizeSantanderBankHistory(item.history));
        if(clashes.length>1) throw new Error('Já existe um modelo para esse histórico. Edite o modelo existente.');
        if(isAdmin && checked.some(r=>r.category==='comissao'))throw new Error('Comissões não são usadas na ADM.');
        await saveSantanderBankModels(checked,isAdmin);models=checked;note.textContent='Modelo salvo com sucesso.';render();clearForm();
      } catch(error) { note.textContent='Erro: '+error.message;note.style.color='#ae342d'; }
    });
    reset.addEventListener('click',clearForm);
    defaults.addEventListener('click',async()=>{
      if(!window.confirm('Restaurar os modelos iniciais? Os modelos personalizados serão substituídos.')) return;
      try { const initial=isAdmin?api.getSantanderAdmDefaultModels():api.getSantanderBankDefaultModels();await saveSantanderBankModels(initial,isAdmin);
        models=api.validateSantanderBankModels(initial);render();clearForm();note.textContent='Modelos padrão restaurados.';
      } catch(error){ note.textContent='Erro: '+error.message; }
    });
    close.addEventListener('click',()=>overlay.remove());
    overlay.addEventListener('click',(event)=>{if(event.target===overlay)overlay.remove();});
    card.append(title,description,note,listWrap,form,recWrap,footer);overlay.appendChild(card);document.body.appendChild(overlay);
    render();
    clearForm();
  }

  async function readSantanderBankStatement(referenceDate) {
    return new Promise((resolve,reject)=>{
      chrome.runtime.sendMessage({type:'pos-protheus-santander-cor-bank-read',date:referenceDate},(reply)=>{
        const error=chrome.runtime.lastError;
        if(error || !reply || reply.ok!==true) {
          reject(new Error(error && error.message || reply && reply.error || 'Falha na leitura do extrato de conta COR.'));
          return;
        }
        resolve(reply);
      });
    });
  }

  async function readSantanderAdmBankStatement(referenceDate){
    return new Promise((resolve,reject)=>{
      chrome.runtime.sendMessage({type:'pos-protheus-santander-adm-bank-read',date:referenceDate},reply=>{
        const error=chrome.runtime.lastError;
        if(error||!reply||reply.ok!==true){
          reject(new Error(error?.message||reply?.error||'Falha ao ler Extrato ADM.'));return;
        }
        resolve(reply);
      });
    });
  }

  const SANTANDER_COR_DELAY_KEY = 'santanderCorStepDelayMs';

  function loadSantanderCorDelay() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([SANTANDER_COR_DELAY_KEY], (values) => {
          const previous = values && values[SANTANDER_COR_DELAY_KEY];
          resolve(api.normalizeSoomarStepDelayMs(previous == null ? 200 : previous));
        });
      } catch (_) { resolve(200); }
    });
  }

  function saveSantanderCorDelay(value) {
    return new Promise((resolve) => {
      try { chrome.storage.local.set({ [SANTANDER_COR_DELAY_KEY]: api.normalizeSoomarStepDelayMs(value) }, () => resolve()); }
      catch (_) { resolve(); }
    });
  }

  function makeSantanderCorActions(stepDelayMs, signal) {
    const gap = api.normalizeSoomarStepDelayMs(stepDelayMs);
    let lastCompleted = 0;
    const run = async (action) => {
      if (signal.aborted) throw api.makeAbortError();
      const remaining = gap - (Date.now() - lastCompleted);
      if (remaining > 0) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { signal.removeEventListener('abort', interrupted); resolve(); }, remaining);
          function interrupted() { clearTimeout(timer); signal.removeEventListener('abort', interrupted); reject(api.makeAbortError()); }
          signal.addEventListener('abort', interrupted, { once: true });
          if (signal.aborted) interrupted();
        });
      }
      if (signal.aborted) throw api.makeAbortError();
      try { return await action(); }
      finally { lastCompleted = Date.now(); }
    };
    return {
      click: (target, options) => run(() => sendTrustedClick(target, { issGuard: true, noScroll: options?.noScroll === true, settlementGridRow: options?.settlementGridRow })),
      hover: (target) => run(() => sendTrustedHover(target)),
      text: (value, control) => run(() => sendTrustedText(value, control)),
      key: (key, control, options) => run(() => sendTrustedKey(key, control, options))
    };
  }

  // Sempre o último dia de segunda a sexta anterior à data local; não presume feriados.
  function getSantanderPreviousBusinessDayIso(today) {
    const date = new Date((today || new Date()).getTime());
    date.setHours(12, 0, 0, 0);
    do { date.setDate(date.getDate() - 1); }
    while (date.getDay() === 0 || date.getDay() === 6);
    const two = (number) => String(number).padStart(2, '0');
    return date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
  }

  function santanderDateFromIso(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const date = new Date(year, month - 1, day, 12);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return '';
    return match[3] + '/' + match[2] + '/' + match[1];
  }

  async function showSantanderCorRunOptions(isAdmin=false) {
    const initialDelayMs = await loadSantanderCorDelay();
    return new Promise((resolve) => {
      document.getElementById(isAdmin?'positiva-santander-adm-options':'positiva-santander-cor-options-modal')?.remove();
      const backdrop = document.createElement('div');
      backdrop.id = isAdmin?'positiva-santander-adm-options':'positiva-santander-cor-options-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647', background: 'rgba(15, 27, 34, .48)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', boxSizing: 'border-box'
      });
      const card = document.createElement('div');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'Opções da Conciliação Santander – '+(isAdmin?'Administradora':'Corretora'));
      Object.assign(card.style, {
        width: 'min(500px, 94vw)', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif'
      });
      const title = document.createElement('div');
      title.textContent = 'Conciliação Santander – '+(isAdmin?'Administradora':'Corretora');
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });
      const subtitle = document.createElement('div');
      subtitle.textContent = isAdmin
        ? 'Conciliação completa: movimentos, tarifas/IOF e Contas a Pagar. ADM não processa comissões.'
        : 'Prévia geral: comissões para Teams, movimento bancário, Contas a Pagar e Contas a Receber. Selecione o que deseja pular.';
      Object.assign(subtitle.style, { marginTop: '5px', marginBottom: '14px', fontSize: '12px', color: '#617580', lineHeight: '1.5' });
      const dateBox = document.createElement('label');
      Object.assign(dateBox.style, { display:'flex', alignItems:'center', justifyContent:'space-between',
        gap:'14px', padding:'12px', marginBottom:'12px', background:'#edf7fc',
        border:'1px solid #b8dbe9', borderRadius:'9px', fontSize:'13px',fontWeight:'700', color:'#173847' });
      const dateTitle = document.createElement('span');
      dateTitle.textContent = 'Data da conciliação';
      const dateInput = document.createElement('input');
      dateInput.type = 'date';
      dateInput.value = getSantanderPreviousBusinessDayIso();
      dateInput.setAttribute('aria-label', 'Data da conciliação Santander '+(isAdmin?'ADM':'COR'));
      Object.assign(dateInput.style, {fontSize:'13px',padding:'8px',border:'1px solid #a7c7d6',
        borderRadius:'6px',color:'#173847',background:'#fff',fontFamily:'Arial,sans-serif'});
      dateBox.append(dateTitle,dateInput);
      const dateError = document.createElement('div');
      Object.assign(dateError.style,{minHeight:'14px',fontSize:'11px',color:'#aa2a22',marginTop:'-8px',marginBottom:'8px'});
      const label = document.createElement('label');
      Object.assign(label.style, {
        display: 'flex', alignItems: 'center', gap: '9px', padding: '11px 12px', marginBottom: '8px',
        border: '1px solid #d8e1e6', borderRadius: '9px', background: '#f8fbfd',
        color: '#203844', fontSize: '13px', cursor: 'pointer', userSelect: 'none'
      });
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      Object.assign(checkbox.style, { width: '17px', height: '17px', accentColor: '#0079b8' });
      const description = document.createElement('span');
      description.textContent = isAdmin
        ? 'Mostrar conferência dos pagamentos efetivados (Santander ADM)'
        : 'Mostrar conferência dos pagamentos efetivados (Santander COR)';
      label.appendChild(checkbox);
      label.appendChild(description);
      const titlesLabel = label.cloneNode(false);
      titlesLabel.style.marginBottom = '12px';
      const titlesCheckbox = document.createElement('input');
      titlesCheckbox.type = 'checkbox';
      titlesCheckbox.checked = true;
      Object.assign(titlesCheckbox.style, { width: '17px', height: '17px', accentColor: '#0079b8' });
      const titlesText = document.createElement('span');
      titlesText.textContent = isAdmin
        ? 'Mostrar títulos encontrados no Protheus · ADM'
        : 'Mostrar títulos encontrados no Protheus';
      titlesLabel.append(titlesCheckbox, titlesText);
      const bankStepLabel = label.cloneNode(false);
      bankStepLabel.style.background = '#eaf4f9';
      const bankStepCheckbox = document.createElement('input');
      bankStepCheckbox.type='checkbox'; bankStepCheckbox.checked=false;
      Object.assign(bankStepCheckbox.style,{width:'17px',height:'17px',accentColor:'#0079b8'});
      const bankStepText = document.createElement('span');
      bankStepText.textContent = 'Pular Contas a Pagar';
      bankStepLabel.append(bankStepCheckbox,bankStepText);
      const updateBankStep = () => {
        if(bankStepCheckbox.checked) {
          checkbox.checked=false; titlesCheckbox.checked=false;
        } else {
          checkbox.checked=true; titlesCheckbox.checked=true;
        }
        checkbox.disabled=bankStepCheckbox.checked;
        titlesCheckbox.disabled=bankStepCheckbox.checked;
        label.style.opacity=bankStepCheckbox.checked?'0.45':'1';
        titlesLabel.style.opacity=bankStepCheckbox.checked?'0.45':'1';
      };
      const skipBankLabel=label.cloneNode(false);
      const skipBankCheckbox=document.createElement('input');skipBankCheckbox.type='checkbox';skipBankCheckbox.checked=false;
      Object.assign(skipBankCheckbox.style,{width:'17px',height:'17px',accentColor:'#0079b8'});
      const skipBankText=document.createElement('span');skipBankText.textContent='Pular Movimento Bancário';
      skipBankLabel.append(skipBankCheckbox,skipBankText);
      const skipCommissionsLabel=label.cloneNode(false);
      const skipCommissionsCheckbox=document.createElement('input');
      skipCommissionsCheckbox.type='checkbox';skipCommissionsCheckbox.checked=false;
      Object.assign(skipCommissionsCheckbox.style,{width:'17px',height:'17px',accentColor:'#0079b8'});
      const skipCommissionsText=document.createElement('span');
      skipCommissionsText.textContent='Pular comissões (não mostrar nem copiar para Teams)';
      skipCommissionsLabel.append(skipCommissionsCheckbox,skipCommissionsText);
      const previewLabel=label.cloneNode(false);
      const previewCheckbox=document.createElement('input');previewCheckbox.type='checkbox';previewCheckbox.checked=false;
      Object.assign(previewCheckbox.style,{width:'17px',height:'17px',accentColor:'#0079b8'});
      const previewText=document.createElement('span');
      previewText.textContent=isAdmin
        ? 'Pular visão geral inicial (movimentos, tarifas/IOF e pagamentos)'
        :'Pular visão geral inicial (inclui comissões e lançamentos)';
      previewLabel.append(previewCheckbox,previewText);
      // A prévia consolidada aparece mesmo quando o Movimento Bancário é pulado.
      // Ela também é a ferramenta de copiar comissões e visualizar os mútuos.
      bankStepCheckbox.addEventListener('change',updateBankStep);
      updateBankStep();
      const modelsRow = document.createElement('div');
      Object.assign(modelsRow.style,{display:'flex',justifyContent:'space-between',alignItems:'center',
        margin:'8px 0 12px',gap:'8px'});
      const modelsHint=document.createElement('span');
      modelsHint.textContent='Regras dos históricos e contas de origem/destino.';
      Object.assign(modelsHint.style,{fontSize:'12px',color:'#617580'});
      const modelsButton=document.createElement('button');
      modelsButton.type='button';modelsButton.textContent='⚙ Modelos';
      Object.assign(modelsButton.style,{background:'#fff',border:'1px solid #0079b8',borderRadius:'7px',
        color:'#0079b8',fontWeight:'700',fontSize:'12px',padding:'9px 16px',cursor:'pointer'});
      modelsButton.addEventListener('click',()=>showSantanderBankModels(isAdmin));
      modelsRow.append(modelsHint,modelsButton);

      const delayBox = document.createElement('div');
      Object.assign(delayBox.style, { padding: '12px', background: '#f8fbfd', border: '1px solid #d8e1e6', borderRadius: '9px' });
      const delayHeading = document.createElement('div');
      Object.assign(delayHeading.style, { display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: '700', color: '#203844', marginBottom: '9px' });
      const delayTitle = document.createElement('span');
      delayTitle.textContent = 'Delay entre ações';
      const delayNumber = document.createElement('span');
      delayNumber.style.color = '#0079b8';
      const delaySlider = document.createElement('input');
      delaySlider.type = 'range'; delaySlider.min = '100'; delaySlider.max = '1000'; delaySlider.step = '100';
      delaySlider.value = String(initialDelayMs);
      delaySlider.setAttribute('aria-label', 'Delay entre ações Santander');
      Object.assign(delaySlider.style, { width: '100%', accentColor: '#0079b8' });
      const formatDelay = () => { delayNumber.textContent = Number(delaySlider.value) >= 1000 ? '1 s' : delaySlider.value + ' ms'; };
      delaySlider.addEventListener('input', formatDelay);
      formatDelay();
      delayHeading.append(delayTitle, delayNumber);
      delayBox.append(delayHeading, delaySlider);
      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' });
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.textContent = 'Cancelar';
      const start = document.createElement('button');
      start.type = 'button'; start.textContent = 'Iniciar';
      for (const button of [cancel, start]) Object.assign(button.style, {
        minWidth: '86px', height: '36px', padding: '0 14px', borderRadius: '8px',
        fontFamily: 'Arial, sans-serif', fontSize: '12px', fontWeight: '700', cursor: 'pointer'
      });
      Object.assign(cancel.style, { border: '1px solid #cbd6dc', background: '#fff', color: '#304650' });
      Object.assign(start.style, { border: '1px solid #0079b8', background: '#0079b8', color: '#fff' });
      actions.append(cancel, start);
      card.append(title, subtitle, dateBox, dateError, skipBankLabel, bankStepLabel);
      if(!isAdmin)card.append(skipCommissionsLabel);
      card.append(label, titlesLabel, previewLabel, modelsRow, delayBox, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      let finished = false;
      const finish = (value) => {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown',escOptions,true);
        backdrop.remove();
        resolve(value);
      };
      const escOptions=(event)=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(null);}};
      document.addEventListener('keydown',escOptions,true);
      cancel.addEventListener('click', () => finish(null));
      start.addEventListener('click', async () => {
        const referenceDate = santanderDateFromIso(dateInput.value);
        if (!referenceDate) { dateError.textContent='Selecione uma data válida.'; return; }
        dateError.textContent='';
        const stepDelayMs = api.normalizeSoomarStepDelayMs(delaySlider.value);
        await saveSantanderCorDelay(stepDelayMs);
        finish({ environment:isAdmin?'ADM':'COR',referenceDate, showConference: checkbox.checked === true,
          showProtheusRecords: titlesCheckbox.checked === true,
          bankMovementOnly: bankStepCheckbox.checked === true,
          skipBankMovements: skipBankCheckbox.checked === true,
          skipCommissions: isAdmin||skipCommissionsCheckbox.checked === true,
          showBankPreview: previewCheckbox.checked !== true, stepDelayMs });
      });
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(null); });
      try { start.focus(); } catch (_) {}
    });
  }

  function formatSantanderMoney(cents) {
    const amount = Math.trunc(Number(cents) || 0);
    const whole = String(Math.floor(Math.abs(amount) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (amount < 0 ? '-R$ ' : 'R$ ') + whole + ',' + String(Math.abs(amount) % 100).padStart(2, '0');
  }

  function showSantanderCorConference(data, signal) {
    return new Promise((resolve) => {
      document.getElementById('positiva-santander-cor-conference-modal')?.remove();
      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-santander-cor-conference-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647',
        background: 'rgba(15, 27, 34, .48)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px', boxSizing: 'border-box'
      });
      const card = document.createElement('div');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'Santander '+data.environment+' – Pagamentos efetivados');
      Object.assign(card.style, {
        width: 'min(1500px, 97vw)', maxHeight: '92vh', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });
      const title = document.createElement('div');
      title.textContent = 'Conciliação Santander – '+(data.environment==='ADM'?'Administradora':'Corretora')+' | Pagamentos efetivados';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });
      const fields = [
        ['Ambiente', data.environment], ['Data', data.paymentDate], ['Efetivados', String(data.effectiveCount)],
        ['Total efetivado', formatSantanderMoney(data.totalCents)], ['Não efetivados', String(data.ignoredCount)]
      ];
      const fieldsRow = document.createElement('div');
      Object.assign(fieldsRow.style, {
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', width: '100%', minWidth: '0'
      });
      fields.forEach(([labelText, valueText]) => {
        const box = document.createElement('div');
        Object.assign(box.style, {
          minWidth: '0', display: 'flex', alignItems: 'baseline', gap: '6px', padding: '9px 10px',
          border: '1px solid #d8e1e6', borderRadius: '9px', background: '#f8fbfd', overflow: 'hidden'
        });
        const label = document.createElement('span');
        label.textContent = labelText + ':';
        Object.assign(label.style, { flex: '0 0 auto', fontSize: '11px', fontWeight: '700', color: '#617580' });
        const value = document.createElement('span');
        value.textContent = valueText;
        Object.assign(value.style, {
          minWidth: '0', fontSize: '13px', fontWeight: '600', color: '#17313f',
          overflowWrap: 'anywhere', userSelect: 'text'
        });
        box.append(label, value);
        fieldsRow.appendChild(box);
      });
      const file = document.createElement('div');
      file.textContent = 'Arquivo identificado: ' + data.fileName;
      file.title = data.filePath || '';
      Object.assign(file.style, { fontSize: '12px', color: '#617580', overflowWrap: 'anywhere' });
      const details = document.createElement('details');
      details.open = true;
      Object.assign(details.style, { border: '1px solid #d8e1e6', borderRadius: '9px', background: '#fbfdfe', overflow: 'hidden' });
      const summary = document.createElement('summary');
      summary.textContent = 'Pagamentos com situação Efetivado (' + data.rows.length + ')';
      Object.assign(summary.style, {
        padding: '10px 12px', cursor: 'pointer', fontSize: '13px', fontWeight: '700', color: '#244654'
      });
      details.appendChild(summary);
      if (data.rows.length) {
        const scroll = document.createElement('div');
        Object.assign(scroll.style, { maxHeight: '430px', overflow: 'auto', borderTop: '1px solid #e3eaee' });
        const table = document.createElement('table');
        Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: '#17313f' });
        const head = document.createElement('thead');
        const headerRow = document.createElement('tr');
        const headers = ['Data', 'Favorecido', 'Nº documento', 'Nº pagamento', 'Nº cliente', 'Valor', 'Tipo', 'Situação', 'Canal'];
        headers.forEach((heading, index) => {
          const th = document.createElement('th');
          th.textContent = heading;
          Object.assign(th.style, {
            position: 'sticky', top: '0', zIndex: '1', background: '#edf4f7', padding: '9px 10px',
            borderBottom: '1px solid #d8e1e6', textAlign: index === 5 ? 'right' : 'left',
            fontWeight: '700', whiteSpace: 'nowrap', userSelect: 'text'
          });
          headerRow.appendChild(th);
        });
        head.appendChild(headerRow);
        table.appendChild(head);
        const body = document.createElement('tbody');
        data.rows.forEach((row, index) => {
          const tr = document.createElement('tr');
          if (index % 2) tr.style.background = '#f8fbfd';
          [row.paymentDate, row.beneficiary, row.documentNumber, row.paymentNumber, row.clientNumber,
            formatSantanderMoney(row.valueCents), row.paymentType, row.situation, row.channel].forEach((entry, index) => {
            const td = document.createElement('td');
            td.textContent = String(entry == null ? '' : entry);
            Object.assign(td.style, {
              padding: '8px 10px', borderBottom: '1px solid #edf1f3', whiteSpace: 'nowrap',
              textAlign: index === 5 ? 'right' : 'left', userSelect: 'text', cursor: 'text'
            });
            tr.appendChild(td);
          });
          body.appendChild(tr);
        });
        table.appendChild(body);
        scroll.appendChild(table);
        details.appendChild(scroll);
      }
      const note = document.createElement('div');
      note.textContent = 'Após Continuar, a rotina abrirá Contas a Pagar e pesquisará os títulos. Nenhuma baixa será efetuada nesta etapa.';
      Object.assign(note.style, { fontSize: '12px', color: '#617580' });
      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end' });
      const close = document.createElement('button');
      close.type = 'button'; close.textContent = 'Continuar';
      Object.assign(close.style, {
        minWidth: '92px', height: '36px', border: '1px solid #0079b8', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });
      actions.appendChild(close);
      card.append(title, fieldsRow, file, details, note, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', finish);
        backdrop.remove();
        resolve();
      };
      close.addEventListener('click', finish);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(); });
      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) finish();
        else signal.addEventListener('abort', finish, { once: true });
      }
      try { close.focus(); } catch (_) {}
    });
  }

  function showSantanderCorProtheusResults(report, correlation, plan, signal) {
    return new Promise((resolve) => {
      document.getElementById('positiva-santander-cor-protheus-modal')?.remove();
      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-santander-cor-protheus-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647', background: 'rgba(15,27,34,.48)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', boxSizing: 'border-box'
      });
      const card = document.createElement('div');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'Santander '+report.environment+' – Correlação de pagamentos e títulos');
      Object.assign(card.style, {
        width: 'min(1550px, 98vw)', maxHeight: '94vh', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });
      const title = document.createElement('div');
      title.textContent = 'Conciliação Santander – '+(report.environment==='ADM'?'Administradora':'Corretora')+' | Correlação dos títulos';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });
      const description = document.createElement('div');
      description.textContent = 'Clique em SIM ou NÃO para alternar a baixa. ' +
        'DT Baixa anterior exige confirmação; títulos já baixados no próprio dia ficam travados em NÃO.';
      Object.assign(description.style, { fontSize: '12px', color: '#617580', lineHeight: '1.45' });
      const money = formatSantanderMoney;
      const parseInputCents = (raw) => {
        const text = String(raw == null ? '' : raw).trim();
        if (!text) return 0;
        const valid = /^\d+(?:[.,]\d{1,2})?$/.test(text) ||
          /^\d{1,3}(?:\.\d{3})+,(?:\d{1,2})$/.test(text);
        if (!valid) return null;
        const normalized = text.replace(/\./g, text.includes(',') ? '' : '.').replace(',', '.');
        const number = Number(normalized);
        const cents = Math.round(number * 100);
        return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
      };
      const s = correlation.summary;
      const summary = document.createElement('div');
      Object.assign(summary.style, { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(155px,1fr))', gap: '8px' });
      const cards = [
        ['Pagamentos Santander', s.bankCount + ' · ' + money(s.bankTotalCents)],
        ['Previstos para baixa', s.pendingCount + ' · ' + money(s.pendingCents)],
        ['Já baixados', s.alreadyPaidCount + ' · ' + money(s.alreadyPaidCents)],
        ['Banco para conferir', s.reviewBankCount + ' · ' + money(s.reviewBankCents)],
        ['Banco sem título', s.bankNotFoundCount + ' · ' + money(s.bankNotFoundCents)],
        ['Títulos Protheus', String(s.protheusCount)]
      ];
      cards.splice(2, 0, ['Adicionados manualmente', '0 · ' + money(0)]);
      const summaryValues = new Map();
      for (const [label, value] of cards) {
        const box = document.createElement('div');
        Object.assign(box.style, { padding: '9px 11px', background: '#f8fbfd', border: '1px solid #d8e1e6', borderRadius: '9px' });
        const k = document.createElement('div'); k.textContent = label;
        Object.assign(k.style, { color: '#617580', fontWeight: '700', fontSize: '11px' });
        const v = document.createElement('div'); v.textContent = value;
        Object.assign(v.style, { color: '#173847', fontWeight: '700', fontSize: '15px', marginTop: '3px' });
        box.append(k, v); summary.appendChild(box); summaryValues.set(label, v);
      }
      const filterBar = document.createElement('div');
      Object.assign(filterBar.style, { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' });
      const filterLabel = document.createElement('span');
      filterLabel.textContent = 'Visualizar:';
      Object.assign(filterLabel.style, { fontSize: '12px', fontWeight: '700', color: '#244654' });
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Filtrar títulos Santander por correlação');
      Object.assign(select.style, { padding: '7px 9px', border: '1px solid #cbdbe4', borderRadius: '7px', color: '#203844', background: '#fff' });
      for (const [value, label] of [
        ['ALL', 'Todos os títulos'], ['MATCH', 'Baixar (SIM)'], ['MANUAL', 'SIM manual'],
        ['EXCLUDED', 'NÃO manual'], ['ALREADY_PAID', 'Já baixados'],
        ['REVIEW', 'Conferir valores repetidos'], ['NO_MATCH', 'Sem pagamento correspondente']
      ]) {
        const option = document.createElement('option'); option.value = value; option.textContent = label; select.appendChild(option);
      }
      const counter = document.createElement('span');
      Object.assign(counter.style, { fontSize: '12px', color: '#617580' });
      filterBar.append(filterLabel, select, counter);
      const wrapper = document.createElement('div');
      Object.assign(wrapper.style, { overflow: 'auto', minHeight: '190px', border: '1px solid #d8e1e6', borderRadius: '9px', flex: '1 1 auto' });
      const table = document.createElement('table');
      Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', color: '#17313f', fontSize: '12px' });
      const columns = [
        ['Baixar?', 'status'], ['Prefixo', 'prefix'], ['Nº título', 'title'], ['Tipo', 'type'],
        ['Fornecedor Protheus', 'supplierName'], ['Valor título', 'titleValueCents'],
        ['+ Multa', 'fineCents'], ['- Desconto', 'discountCents'],
        ['Favorecido Santander', 'bankBeneficiary'], ['Valor Santander', 'bankValue'],
        ['Linha Excel', 'bankRow'], ['DT Baixa', 'settlementDate'], ['Vínculo', 'method']
      ];
      const head = document.createElement('thead'); const headRow = document.createElement('tr');
      for (const [label, key] of columns) {
        const th = document.createElement('th'); th.textContent = label;
        Object.assign(th.style, { position: 'sticky', top: '0', zIndex: '1', background: '#edf4f7',
          padding: '9px 10px', borderBottom: '1px solid #d8e1e6', textAlign: key === 'titleValueCents' || key === 'bankValue' ? 'right' : 'left', whiteSpace: 'nowrap' });
        headRow.appendChild(th);
      }
      head.appendChild(headRow); table.appendChild(head);
      const body = document.createElement('tbody');
      const resultRows = [];
      const manualOverrides = Object.create(null);
      const manualAdjustments = Object.create(null);
      const rowBindings = [];
      const methodCellIndex = columns.findIndex(([, key]) => key === 'method');
      let currentPlan = plan;
      const wasPaidOnReconciledDate = (record) =>
        String(record && record.settlementDate || '').trim() === report.paymentDate;
      for (const [index, result] of correlation.titleResults.entries()) {
        const record = result.title;
        const tr = document.createElement('tr');
        tr.dataset.status = result.status;
        tr.style.background = result.status === 'MATCH' ? '#e8f6ed' :
          result.status === 'ALREADY_PAID' ? '#eef1f4' :
          result.status === 'REVIEW' ? '#fff2d8' : (index % 2 ? '#f8fbfd' : '#fff');
        const status = result.status === 'MATCH' ? 'SIM' : result.status === 'ALREADY_PAID' ?
          'JÁ BAIXADO' : result.status === 'REVIEW' ? 'CONFERIR' : 'NÃO';
        const values = {
          status, prefix: record.prefix, title: record.title, type: record.type,
          supplierName: record.supplierName, titleValueCents: money(record.titleValueCents),
          fineCents: '', discountCents: '',
          bankBeneficiary: result.payment ? result.payment.beneficiary : '—',
          bankValue: result.payment ? money(result.payment.valueCents) : '—',
          bankRow: result.payment ? result.payment.rowNumber : '—',
          settlementDate: record.settlementDate || '—',
          method: result.status === 'REVIEW' ? 'Mesmo valor: fornecedor não distingue' :
            (result.method || 'Não encontrado no Santander')
        };
        for (const [, key] of columns) {
          const td = document.createElement('td'); td.textContent = String(values[key] ?? '—');
          Object.assign(td.style, { padding: '8px 10px', borderBottom: '1px solid #edf1f3',
            whiteSpace: 'nowrap', textAlign: key === 'titleValueCents' || key === 'bankValue' ? 'right' : 'left', userSelect: 'text' });
          if (key === 'status') {
            td.textContent = '';
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.setAttribute('aria-label', 'Alternar baixa do título ' + record.prefix + ' ' + record.title);
            toggle.setAttribute('aria-pressed', 'false');
            const locked = wasPaidOnReconciledDate(record);
            toggle.disabled = locked;
            toggle.title = locked ? 'NÃO fixo: título já possui DT Baixa na data conciliada' :
              record.settlementDate ? 'Clique para incluir ou excluir; DT Baixa anterior exige confirmação' :
              'Clique para alternar entre SIM e NÃO';
            Object.assign(toggle.style, {
              border: '0', borderRadius: '4px', background: 'transparent',
              padding: '5px 6px', minWidth: '44px', textAlign: 'left',
              fontFamily: 'Arial, sans-serif', fontSize: '12px', fontWeight: '700',
              lineHeight: '1.2', cursor: locked ? 'not-allowed' : 'pointer'
            });
            if (!locked) toggle.addEventListener('click', () => {
              const identity = record.identity;
              const original = result.status === 'MATCH';
              const current = Object.prototype.hasOwnProperty.call(manualOverrides, identity) ?
                manualOverrides[identity] : original;
              const next = !current;
              if (next) manualOverrides[identity] = true;
              else {
                if (original) manualOverrides[identity] = false;
                else delete manualOverrides[identity];
                delete manualAdjustments[identity];
                const binding = rowBindings.find((entry) => entry.result.title.identity === identity);
                if (binding) for (const input of Object.values(binding.inputs)) input.value = '';
              }
              refreshSelection();
            });
            td.appendChild(toggle);
          }
          if (key === 'fineCents' || key === 'discountCents') {
            td.textContent = '';
            const input = document.createElement('input');
            input.type = 'text'; input.inputMode = 'decimal'; input.placeholder = '0,00';
            input.setAttribute('aria-label', (key === 'fineCents' ? 'Multa' : 'Desconto') +
              ' do título ' + record.prefix + ' ' + record.title);
            input.title = 'Valor em reais. Exemplo: 12,50';
            Object.assign(input.style, { width: '78px', boxSizing: 'border-box', padding: '5px',
              border: '1px solid #b4cbd7', borderRadius: '5px', fontSize: '12px',
              background: '#fff', color: '#153846', display: 'none' });
            input.addEventListener('input', () => refreshSelection());
            td.appendChild(input);
          }
          tr.appendChild(td);
        }
        body.appendChild(tr); resultRows.push(tr);
        rowBindings.push({ result, tr, values, cells: Array.from(tr.children), index,
          toggle: tr.children[0].firstElementChild, locked: wasPaidOnReconciledDate(record),
          inputs: { fineCents: tr.children[6].firstElementChild,
            discountCents: tr.children[7].firstElementChild } });
      }
      table.appendChild(body); wrapper.appendChild(table);
      function updateFilter() {
        let visible = 0;
        resultRows.forEach((tr) => {
          const show = select.value === 'ALL' || tr.dataset.status === select.value;
          tr.style.display = show ? '' : 'none'; if (show) visible++;
        });
        counter.textContent = visible + ' de ' + resultRows.length + ' título(s)';
      }
      select.addEventListener('change', updateFilter);
      const pendingBank = correlation.bankResults.filter((item) => item.status === 'REVIEW' || item.status === 'NOT_FOUND');
      let unmatched = null;
      if (pendingBank.length) {
        unmatched = document.createElement('details');
        Object.assign(unmatched.style, { border: '1px solid #e2d6b8', borderRadius: '9px', background: '#fff9e9', flex: '0 0 auto' });
        const heading = document.createElement('summary');
        heading.textContent = 'Pagamentos Santander sem vínculo definido (' + pendingBank.length + ')';
        Object.assign(heading.style, { padding: '9px 12px', cursor: 'pointer', color: '#77540e', fontSize: '12px', fontWeight: '700' });
        unmatched.appendChild(heading);
        const list = document.createElement('div');
        Object.assign(list.style, { maxHeight: '130px', overflow: 'auto', padding: '4px 12px 10px', fontSize: '12px', color: '#594c36' });
        for (const item of pendingBank) {
          const div = document.createElement('div');
          div.style.padding = '3px 0';
          div.textContent = 'Linha ' + item.payment.rowNumber + ' · ' + money(item.payment.valueCents) +
            ' · ' + item.payment.beneficiary + ' — ' + (item.status === 'REVIEW' ? 'CONFERIR' : 'SEM TÍTULO');
          list.appendChild(div);
        }
        unmatched.appendChild(list);
      }
      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center' });
      const note = document.createElement('span');
      note.textContent = '';
      Object.assign(note.style, { fontSize: '12px', color: '#617580', lineHeight: '1.4', flex: '1 1 auto' });
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancelar';
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Baixar títulos';
      for (const control of [cancel, button]) Object.assign(control.style, {
        minWidth: '110px', height: '36px', padding: '0 12px', borderRadius: '8px',
        fontWeight: '700', cursor: 'pointer', whiteSpace: 'nowrap', flex: '0 0 auto'
      });
      Object.assign(cancel.style, { border: '1px solid #cbd6dc', background: '#fff', color: '#304650' });
      Object.assign(button.style, { border: '1px solid #0079b8', background: '#0079b8', color: '#fff' });
      button.disabled = !plan.pending.length;
      function refreshSelection() {
        try {
          // Campos só aparecem após a alteração manual de NÃO para SIM.
          for (const entry of rowBindings) {
            const identity = entry.result.title.identity;
            const manualOn = !entry.locked && manualOverrides[identity] === true;
            for (const control of Object.values(entry.inputs)) control.style.display = manualOn ? '' : 'none';
            if (!manualOn) { delete manualAdjustments[identity]; continue; }
            const fineCents = parseInputCents(entry.inputs.fineCents.value);
            const discountCents = parseInputCents(entry.inputs.discountCents.value);
            if (fineCents === null || discountCents === null)
              throw new Error('Multa/Desconto inválido no título ' + entry.result.title.title + '. Use 0,00 ou 12,50.');
            if (fineCents || discountCents) manualAdjustments[identity] = { fineCents, discountCents };
            else delete manualAdjustments[identity];
          }
          currentPlan = api.planSantanderCorManualSettlementBatch(report, correlation, manualOverrides, manualAdjustments);
          for (const entry of rowBindings) {
            const { result, tr, cells, toggle, locked } = entry;
            const identity = result.title.identity;
            const edited = !locked && Object.prototype.hasOwnProperty.call(manualOverrides, identity);
            const enabled = !locked && (edited ? manualOverrides[identity] : result.status === 'MATCH');
            // Mesma DT Baixa do extrato: apenas NÃO fixo, sem botão alternável.
            toggle.textContent = enabled ? 'SIM' : 'NÃO';
            toggle.setAttribute('aria-pressed', enabled ? 'true' : 'false');
            toggle.style.color = locked ? '#798995' : enabled ? '#19743b' : '#7a4d17';
            toggle.style.background = 'transparent';
            toggle.style.textDecoration = locked ? 'none' : 'underline dotted transparent';
            let status = result.status;
            if (edited && enabled && (result.status !== 'MATCH' || !!manualAdjustments[identity])) status = 'MANUAL';
            else if (edited && !enabled && result.status === 'MATCH') status = 'EXCLUDED';
            tr.dataset.status = status;
            tr.style.background = status === 'MANUAL' ? '#e9efff' :
              status === 'MATCH' ? '#e8f6ed' : status === 'ALREADY_PAID' ? '#eef1f4' :
              status === 'REVIEW' ? '#fff2d8' : status === 'EXCLUDED' ? '#ffecef' :
              (entry.index % 2 ? '#f8fbfd' : '#fff');
            // O nome e a linha Santander só aparecem quando existe vínculo automático.
            // A seleção manual é destacada, jamais simulada como correspondência do banco.
            if (status === 'MANUAL') {
              cells[methodCellIndex].textContent = result.title.settlementDate ?
                'Baixa complementar manual · DT anterior: ' + result.title.settlementDate :
                'Incluído manualmente · sem vínculo automático';
              cells[methodCellIndex].style.color = '#344fa7';
            } else if (status === 'EXCLUDED') {
              cells[methodCellIndex].textContent = 'Excluído manualmente';
              cells[methodCellIndex].style.color = '#a53c4e';
            } else {
              cells[methodCellIndex].textContent = String(entry.values.method);
              cells[methodCellIndex].style.color = '#17313f';
            }
          }
          summaryValues.get('Previstos para baixa').textContent = currentPlan.pending.length + ' · ' + money(currentPlan.totalCents);
          summaryValues.get('Adicionados manualmente').textContent = currentPlan.manualCount + ' · ' + money(currentPlan.manualCents);
          summaryValues.get('Já baixados').textContent = currentPlan.alreadyPaid.length + ' · ' +
            money(currentPlan.alreadyPaid.reduce((total, item) => total + item.titleValueCents, 0));
          note.textContent = 'Serão baixados ' + currentPlan.pending.length + ' título(s) · ' + money(currentPlan.totalCents) +
            ' · ' + currentPlan.manualCount + ' inclusão(ões) manual(is) sem vínculo automático · ' +
            currentPlan.excludedCount + ' exclusão(ões) · Data: ' + currentPlan.paymentDate +
            ' · Banco 033 · DÉBITO CC.' + (currentPlan.manualCount ?
              ' ATENÇÃO: títulos manuais podem não corresponder ao Santander; confira antes de clicar.' : '');
          if (currentPlan.priorSettlements.length) note.textContent +=
            ' ⚠ ' + currentPlan.priorSettlements.length + ' título(s) têm DT Baixa anterior. ' +
            'O total previsto usa o valor ORIGINAL: o Valor Pago restante será confirmado na janela de baixa.';
          if (currentPlan.totalFineCents || currentPlan.totalDiscountCents) note.textContent +=
            ' Ajustes manuais: + ' + money(currentPlan.totalFineCents) + ' multa, - ' +
            money(currentPlan.totalDiscountCents) + ' desconto. Valor final será validado antes de Salvar.';
          note.style.color = currentPlan.manualCount ? '#a14d18' : '#617580';
          button.disabled = !currentPlan.pending.length;
        } catch (error) {
          currentPlan = null;
          note.textContent = 'Seleção inválida: ' + String(error && error.message || error);
          note.style.color = '#a12622';
          button.disabled = true;
        }
        button.style.opacity = button.disabled ? '.5' : '1';
        button.style.cursor = button.disabled ? 'not-allowed' : 'pointer';
        updateFilter();
      }
      refreshSelection();
      actions.append(note, cancel, button);
      card.append(title, description, summary, filterBar, wrapper);
      if (unmatched) card.appendChild(unmatched);
      card.appendChild(actions);
      backdrop.appendChild(card); document.body.appendChild(backdrop);
      let finished = false;
      let approvedPrior = [];
      const finish = (decision) => {
        if (finished) return;
        finished = true;
        if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', interrupted);
        backdrop.remove(); resolve(decision === 'settle' ?
          { action: 'settle', overrides: { ...manualOverrides },
            adjustments: { ...manualAdjustments }, approvedPrior } :
          { action: 'cancel', overrides: {}, adjustments: {}, approvedPrior: [] });
      };
      const interrupted = () => finish('cancel');
      function confirmPriorSettlements(entries) {
        // Alerta SOMENTE após Baixar títulos. NÃO mantém a conferência aberta.
        const cover = document.createElement('div');
        Object.assign(cover.style, { position: 'absolute', inset: '0', background: 'rgba(15,27,34,.68)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', boxSizing: 'border-box' });
        const box = document.createElement('div');
        box.setAttribute('role', 'alertdialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-label', 'Confirmar baixa complementar com DT Baixa anterior');
        Object.assign(box.style, { width: 'min(600px,94vw)', maxHeight: '85vh', overflow: 'auto',
          background: '#fff', borderRadius: '12px', padding: '22px', boxSizing: 'border-box',
          boxShadow: '0 16px 54px rgba(0,0,0,.4)', fontFamily: 'Arial,sans-serif' });
        const heading = document.createElement('div');
        heading.textContent = '⚠ Confirmar baixa complementar';
        Object.assign(heading.style, { fontSize: '18px', fontWeight: '700', color: '#9a5400' });
        const intro = document.createElement('p');
        intro.textContent = 'Os títulos abaixo foram marcados manualmente como SIM, mas já possuem DT Baixa. ' +
          'Uma nova baixa será tentada. Confira os valores antes de continuar:';
        Object.assign(intro.style, { fontSize: '13px', lineHeight: '1.55', color: '#344b58' });
        const list = document.createElement('div');
        Object.assign(list.style, { maxHeight: '240px', overflow: 'auto', border: '1px solid #e4d7bc',
          borderRadius: '8px', padding: '9px 12px', background: '#fffaf0' });
        for (const item of entries) {
          const line = document.createElement('div');
          line.textContent = (item.prefix || '—') + ' / ' + item.title + ' · ' +
            (item.supplierName || item.supplier || '—') + ' · ' + money(item.titleValueCents) +
            ' · DT Baixa anterior: ' + item.previousSettlementDate;
          Object.assign(line.style, { padding: '6px 0', borderBottom: '1px solid #f0e7d5',
            fontSize: '12px', color: '#33404a' });
          list.appendChild(line);
        }
        const question = document.createElement('p');
        question.textContent = 'Baixar esses títulos mesmo com data de baixa já estabelecida?';
        Object.assign(question.style, { fontSize: '13px', fontWeight: '700', color: '#263e4b' });
        const buttons = document.createElement('div');
        Object.assign(buttons.style, { display: 'flex', justifyContent: 'flex-end', gap: '10px' });
        const no = document.createElement('button'); no.type = 'button'; no.textContent = 'Não';
        const yes = document.createElement('button'); yes.type = 'button'; yes.textContent = 'Sim, baixar';
        for (const el of [no, yes]) Object.assign(el.style, { padding: '9px 20px', borderRadius: '7px',
          fontWeight: '700', cursor: 'pointer' });
        Object.assign(no.style, { background: '#fff', color: '#314651', border: '1px solid #cbd6dc' });
        Object.assign(yes.style, { background: '#b55d1e', color: '#fff', border: '1px solid #b55d1e' });
        no.addEventListener('click', () => { cover.remove(); button.focus(); });
        yes.addEventListener('click', () => {
          approvedPrior = entries.map((item) => ({ identity: item.identity,
            previousSettlementDate: item.previousSettlementDate }));
          cover.remove(); finish('settle');
        });
        buttons.append(no, yes); box.append(heading, intro, list, question, buttons);
        cover.appendChild(box); backdrop.appendChild(cover);
        try { no.focus(); } catch (_) {}
      }
      cancel.addEventListener('click', () => finish('cancel'));
      button.addEventListener('click', () => {
        if (button.disabled || !currentPlan) return;
        if (currentPlan.priorSettlements.length) {
          confirmPriorSettlements(currentPlan.priorSettlements);
          return;
        }
        approvedPrior = [];
        finish('settle');
      });
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish('cancel'); });
      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) interrupted(); else signal.addEventListener('abort', interrupted, { once: true });
      }
      try { (button.disabled ? cancel : button).focus(); } catch (_) {}
    });
  }

  // Baixa complementar: o valor original da grade não é necessariamente o
  // Valor Pago no formulário. A confirmação extra exibe o valor líquido REAL
  // antes de Salvar, sem fabricar vínculo com um pagamento Santander.
  function confirmSantanderCorPartialPayment(record, form, signal) {
    return new Promise((resolve) => {
      const original = record.titleValueCents;
      const amount = form.paymentValueCents;
      const overlay = document.createElement('div');
      Object.assign(overlay.style, { position: 'fixed', inset: '0', zIndex: '2147483647',
        background: 'rgba(14,28,38,.78)', display: 'flex', alignItems: 'center',
        justifyContent: 'center', padding: '18px', boxSizing: 'border-box' });
      const box = document.createElement('div');
      box.setAttribute('role','alertdialog'); box.setAttribute('aria-modal','true');
      box.setAttribute('aria-label', record.manualAdjustment ? 'Confirmar multa ou desconto' : 'Confirmar valor de baixa complementar');
      Object.assign(box.style, { width: 'min(530px,96vw)', background: '#fff',
        color: '#173847', borderRadius: '12px', padding: '22px', boxSizing: 'border-box',
        boxShadow: '0 18px 60px rgba(0,0,0,.45)', fontFamily: 'Arial,sans-serif' });
      const title = document.createElement('h3');
      title.textContent = record.manualAdjustment ? 'Confirmar multa/desconto antes de Salvar' :
        'Confirmar valor da baixa complementar';
      Object.assign(title.style, { margin: '0 0 12px', fontSize: '17px' });
      const info = document.createElement('p');
      const extra = record.manualAdjustment;
      info.textContent = 'Título ' + record.prefix + '/' + record.title +
        (record.previousSettlementDate ? ' · DT Baixa anterior ' + record.previousSettlementDate : '') +
        '. Valor original: ' + formatSantanderMoney(original) +
        (record.settlementBasePaymentValueCents ?
          '. Saldo antes dos ajustes: ' + formatSantanderMoney(record.settlementBasePaymentValueCents) : '') +
        (extra ? '. + Multa: ' + formatSantanderMoney(form.fineCents) +
          '. - Desconto: ' + formatSantanderMoney(form.discountCents) : '') +
        '. Valor Pago exibido pelo Protheus: ' + formatSantanderMoney(amount) +
        (!extra ? '. Diferença: ' + formatSantanderMoney(original - amount) : '') +
        (!extra && amount === original && record.previousSettlementDate ?
          '. ATENÇÃO: o Protheus apresenta o valor integral apesar da baixa anterior. ' : '. ') +
        'Confirme somente se o valor final corresponde ao pagamento que deseja registrar.';
      Object.assign(info.style, { fontSize: '13px', lineHeight: '1.6', margin: '0 0 18px' });
      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end', gap: '10px' });
      const no = document.createElement('button'); no.type = 'button'; no.textContent = 'Cancelar';
      const yes = document.createElement('button'); yes.type = 'button';
      yes.textContent = 'Confirmar ' + formatSantanderMoney(amount);
      Object.assign(no.style, { padding: '9px 14px', border: '1px solid #becbd3',
        borderRadius: '7px', background: '#fff', color: '#173847', cursor: 'pointer' });
      Object.assign(yes.style, { padding: '9px 14px', border: '1px solid #217245',
        borderRadius: '7px', background: '#217245', color: '#fff', cursor: 'pointer', fontWeight: '700' });
      let finished = false;
      const finish = (accepted) => {
        if (finished) return;
        finished = true;
        if (signal && signal.removeEventListener) signal.removeEventListener('abort', interrupted);
        overlay.remove(); resolve(accepted);
      };
      const interrupted = () => finish(false);
      no.addEventListener('click', () => finish(false));
      yes.addEventListener('click', () => finish(true));
      actions.append(no,yes); box.append(title,info,actions);
      overlay.appendChild(box); document.body.appendChild(overlay);
      if (signal && signal.addEventListener) {
        if (signal.aborted) interrupted(); else signal.addEventListener('abort', interrupted, { once: true });
      }
      try { no.focus(); } catch (_) {}
    });
  }

  // Lê os dois extratos ANTES de qualquer lançamento para montar a prévia geral.
  // Os dados desta tela são apenas do Santander, sujeitos às conferências no ERP.
  async function readSantanderCorInitialOverview(referenceDate, runOptions, signal) {
    if(signal && signal.aborted)throw api.makeAbortError();
    const isAdmin=runOptions?.environment==='ADM';
    const [source,models] = await Promise.all([
      isAdmin?readSantanderAdmBankStatement(referenceDate):readSantanderBankStatement(referenceDate),
      loadSantanderBankModels(isAdmin)
    ]);
    const bankReport=api.correlateSantanderBankStatement(source,models);
    if(bankReport.statementDate!==referenceDate)
      throw new Error('Santander '+(isAdmin?'ADM':'COR')+': a prévia bancária é de outra data.');
    const receivables=isAdmin?[]:api.extractSantanderCorMutuoReceipts(source);
    const mutuoModel=isAdmin?null:await loadSantanderReceivablesMutuoModel();
    const payablesSkipped=runOptions.bankMovementOnly===true;
    let payables=null;
    if(!payablesSkipped){
      const paymentSource=isAdmin?await readSantanderAdmPayments(referenceDate):await readSantanderCorPayments(referenceDate);
      if(paymentSource.available!==false){
        payables=isAdmin?api.validateSantanderAdmReport(paymentSource):api.validateSantanderCorReport(paymentSource);
        if(payables.paymentDate!==referenceDate)
          throw new Error('Santander '+(isAdmin?'ADM':'COR')+': a prévia de Pagamentos é de outra data.');
      }
    }
    if(signal && signal.aborted)throw api.makeAbortError();
    diagnosticLogger.log(isAdmin?'SANTANDER_ADM_INITIAL_OVERVIEW_READY':'SANTANDER_COR_INITIAL_OVERVIEW_READY',
      'Prévia consolidada de fontes bancárias preparada sem consultar/alterar títulos no Protheus.',{
        referenceDate,movements:bankReport.identified.length,
        commissions:isAdmin?0:api.getSantanderCorCommissionRows(bankReport).length,
        payments:payables?payables.rows.length:0,payablesAvailable:!!payables,
        receivables:receivables.length,
        skippedMovements:runOptions.skipBankMovements===true,
        skippedPayments:payablesSkipped,
        skippedCommissions:runOptions.skipCommissions===true
      });
    return {bankReport,payables,receivables,mutuoModel,
      skipBankMovements:runOptions.skipBankMovements===true,
      skipPayables:payablesSkipped,skipCommissions:runOptions.skipCommissions===true};
  }

  function copySantanderCommissionsToClipboard(text, fallbackInput) {
    if(!text)return Promise.resolve(false);
    const fallback=()=>{
      try{
        if(!fallbackInput)return false;
        fallbackInput.focus();fallbackInput.select();
        return document.execCommand('copy')===true;
      }catch(_){return false;}
    };
    if(navigator.clipboard && typeof navigator.clipboard.writeText==='function'){
      return navigator.clipboard.writeText(text).then(()=>true,()=>fallback());
    }
    return Promise.resolve(fallback());
  }

  function showSantanderBankPreview(report, signal, overview) {
    const isAdmin=report?.environment==='ADM';
    return new Promise((resolve) => {
      document.getElementById('positiva-santander-bank-preview-modal')?.remove();
      const backdrop=document.createElement('div');
      backdrop.id='positiva-santander-bank-preview-modal';
      Object.assign(backdrop.style,{position:'fixed',inset:'0',zIndex:'2147483647',
        background:'rgba(15,27,34,.57)',display:'flex',alignItems:'center',justifyContent:'center',
        padding:'14px',boxSizing:'border-box',fontFamily:'Arial,sans-serif'});
      const card=document.createElement('div');
      card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');
      card.setAttribute('aria-label','Santander '+(isAdmin?'ADM':'COR')+' — prévia consolidada da conciliação');
      Object.assign(card.style,{width:'min(1650px,99vw)',height:'min(840px,93vh)',background:'#fff',
        boxShadow:'0 23px 60px rgba(0,0,0,.36)',borderRadius:'12px',boxSizing:'border-box',
        padding:'17px',display:'flex',flexDirection:'column',gap:'12px'});
      const title=document.createElement('div');
      title.textContent='Conciliação Santander · '+(isAdmin?'ADM':'COR')+' | Visão geral do dia';
      Object.assign(title.style,{fontWeight:'700',fontSize:'18px',color:'#173847'});
      const subtitle=document.createElement('div');
      subtitle.textContent=report.fileName+'  ·  '+report.statementDate+'  ·  '+(isAdmin
        ?'Movimento Bancário / Tarifas e IOF / Contas a Pagar'
        :'Comissões / Movimento Bancário / Contas a Pagar / Contas a Receber');
      Object.assign(subtitle.style,{fontSize:'12px',color:'#637e89',marginTop:'-6px'});
      const stats=document.createElement('div');
      Object.assign(stats.style,{display:'flex',gap:'9px',flexWrap:'wrap'});
      const s=report.summary;
      const statItems=[['Movimentos',s.movimentos],['Tarifas/IOF',s.tarifas],
        ...(!isAdmin?[['Comissões separadas',s.comissoes]]:[]),['Sem modelo',s.semModelo],['Históricos repetidos',s.repeticoes],['Conflitos',s.conflitos],
        ['Entradas identificadas',formatSantanderMoney(s.totalEntradasCents)],
        ['Saídas identificadas',formatSantanderMoney(s.totalSaidasCents)]];
      for(const [caption,value] of statItems) {
        const box=document.createElement('div');
        Object.assign(box.style,{padding:'8px 12px',borderRadius:'8px',background:'#edf4f7',
          border:'1px solid #dce7ed',minWidth:'105px'});
        const small=document.createElement('div');small.textContent=caption;
        Object.assign(small.style,{fontSize:'11px',color:'#5c7380'});
        const number=document.createElement('div');number.textContent=String(value);
        Object.assign(number.style,{fontSize:'14px',fontWeight:'700',color:'#173847',marginTop:'5px'});
        box.append(small,number);stats.appendChild(box);
      }
      const selector=document.createElement('div');
      Object.assign(selector.style,{display:'flex',alignItems:'center',gap:'9px',fontSize:'12px',color:'#526e79'});
      const filter=document.createElement('select');
      filter.setAttribute('aria-label','Filtrar movimentos da prévia');
      for(const [value,label] of [['geral','Visão geral · todas as etapas'],['identificado','Identificados para movimento bancário'],['todos','Todas as linhas analisadas'],
        ['sem-modelo','Sem modelo'],...(!isAdmin?[['comissao','Comissões (separadas)']]:[]),['conflito','Conflitos'],['repeticao','Repetições ignoradas']]) {
        const option=document.createElement('option');option.value=value;option.textContent=label;filter.append(option);
      }
      Object.assign(filter.style,{minWidth:'260px',padding:'8px',borderRadius:'7px',
        border:'1px solid #c9d8e0',background:'#fff',color:'#173847'});
      const count=document.createElement('span');selector.append(filter,count);
      const gridWrap=document.createElement('div');
      Object.assign(gridWrap.style,{flex:'1 1 auto',minHeight:'140px',overflow:'auto',
        border:'1px solid #d8e1e6',borderRadius:'8px'});
      const table=document.createElement('table');
      Object.assign(table.style,{width:'max-content',minWidth:'100%',borderCollapse:'collapse',fontSize:'12px',color:'#193b48'});
      const head=document.createElement('thead');
      const groups=document.createElement('tr');
      const group=(name,columns,color)=>{
        const th=document.createElement('th');th.textContent=name;th.colSpan=columns;
        Object.assign(th.style,{background:color,color:'#fff',padding:'6px 9px',textAlign:'center',
          fontWeight:'700',position:'sticky',top:'0',zIndex:'2',whiteSpace:'nowrap'});
        groups.append(th);
      };
      group('Origem · Banco',4,'#246e9c');group('Destino · Banco',4,'#245a80');
      group('Conciliação Santander',7,'#173847');
      const header=document.createElement('tr');
      const columns=['Banco','Agência','Conta','Natureza','Banco','Agência','Conta','Natureza',
        'Documento','Valor','Histórico / Apelido','Histórico Santander','Tipo','Linha Excel','Situação'];
      for(const column of columns) {
        const th=document.createElement('th');th.textContent=column;
        Object.assign(th.style,{position:'sticky',top:'28px',zIndex:'2',background:'#eaf3f7',
          padding:'10px 9px',textAlign:'left',whiteSpace:'nowrap',borderBottom:'1px solid #c9dce7'});
        header.append(th);
      }
      head.append(groups,header);
      const tbody=document.createElement('tbody');table.append(head,tbody);gridWrap.append(table);
      const note=document.createElement('div');
      Object.assign(note.style,{fontSize:'12px',lineHeight:'1.5',color:'#627985'});
      note.textContent='Prévia bancária (ainda não conferida no Protheus). Nenhum lançamento é realizado nesta tela.';
      const overviewWrap=document.createElement('div');
      overviewWrap.id='positiva-santander-cor-overview';
      Object.assign(overviewWrap.style,{flex:'1 1 auto',minHeight:'140px',overflowY:'auto',
        border:'1px solid #d8e1e6',borderRadius:'8px',padding:'12px',background:'#f9fcfe',
        display:'flex',flexDirection:'column',gap:'12px'});
      const ov=overview||{bankReport:report,payables:null,receivables:[],
        mutuoModel:api.getSantanderReceivablesMutuoDefaultModel(),
        skipBankMovements:false,skipPayables:false,skipCommissions:false};
      const commissions=isAdmin?[]:api.getSantanderCorCommissionRows(report);
      const teamsText=isAdmin?'':api.formatSantanderCorCommissionsForTeams(report);
      const cardSection=(caption,details)=>{
        const section=document.createElement('section');
        Object.assign(section.style,{border:'1px solid #dae7ec',borderRadius:'10px',background:'#fff',
          padding:'10px 12px',flexShrink:'0',minWidth:'0'});
        const h=document.createElement('div');
        Object.assign(h.style,{display:'flex',justifyContent:'space-between',gap:'12px',
          alignItems:'center',marginBottom:'7px',flexWrap:'wrap'});
        const heading=document.createElement('strong');heading.textContent=caption;
        Object.assign(heading.style,{fontSize:'13px',color:'#173847'});
        const badge=document.createElement('span');badge.textContent=details;
        Object.assign(badge.style,{fontSize:'11px',color:'#536e7b'});
        h.append(heading,badge);section.append(h);overviewWrap.append(section);
        return {section,heading:h,badge};
      };
      const smallTable=(target,headings,items)=>{
        const wrap=document.createElement('div');
        Object.assign(wrap.style,{maxHeight:'178px',overflow:'auto',border:'1px solid #e2eaee',borderRadius:'7px'});
        const t=document.createElement('table');
        Object.assign(t.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px',color:'#183b4b'});
        const thd=document.createElement('thead');const trh=document.createElement('tr');
        for(const heading of headings){const th=document.createElement('th');th.textContent=heading;
          Object.assign(th.style,{position:'sticky',top:'0',background:'#ebf4f8',fontSize:'11px',
            padding:'7px',textAlign:'left',borderBottom:'1px solid #d3e2ea'});trh.append(th);}
        thd.append(trh);t.append(thd);
        const body=document.createElement('tbody');
        for(const item of items){const tr=document.createElement('tr');
          for(const value of item){const td=document.createElement('td');td.textContent=String(value??'');
            Object.assign(td.style,{padding:'6px 7px',borderBottom:'1px solid #eef2f4',whiteSpace:'nowrap'});
            tr.append(td);}body.append(tr);}
        t.append(body);wrap.append(t);target.append(wrap);
      };
      const captionNote=(section,message)=>{const p=document.createElement('div');p.textContent=message;
        Object.assign(p.style,{fontSize:'12px',color:'#5c7180',lineHeight:'1.45'});section.append(p);};

      // 1. Comissões podem ser copiadas antes de entrar no Protheus.
      const commissionBox=isAdmin?null:cardSection('💬 Comissões · copiar para Teams',
        (ov.skipCommissions?'Etapa pulada · ': '')+commissions.length+' ocorrência(s)');
      if(isAdmin){ /* A Administradora não possui etapa de comissões. */ }
      else if(ov.skipCommissions){captionNote(commissionBox.section,'Comissões ignoradas nas opções iniciais.');}
      else if(!commissions.length){captionNote(commissionBox.section,'Nenhuma comissão reconhecida nas regras do histórico.');}
      else {
        const copyRow=document.createElement('div');
        Object.assign(copyRow.style,{display:'flex',gap:'10px',alignItems:'start',flexWrap:'wrap'});
        const commissionText=document.createElement('textarea');
        commissionText.value=teamsText;commissionText.readOnly=true;
        commissionText.setAttribute('aria-label','Texto de comissões para Teams');
        Object.assign(commissionText.style,{flex:'1 1 520px',resize:'vertical',minHeight:'56px',
          maxHeight:'170px',height:Math.min(155,32+commissions.length*22)+'px',
          border:'1px solid #c5d6dd',background:'#f8fbfc',borderRadius:'7px',padding:'8px',
          fontFamily:'Consolas,monospace',fontSize:'12px',color:'#173847'});
        const button=document.createElement('button');button.type='button';
        button.textContent='Copiar para Teams';
        Object.assign(button.style,{background:'#17754b',color:'#fff',border:'0',borderRadius:'7px',
          padding:'10px 16px',fontWeight:'700',fontSize:'12px',cursor:'pointer'});
        const tip=document.createElement('span');tip.textContent='';
        Object.assign(tip.style,{fontSize:'11px',color:'#28754b'});
        button.addEventListener('click',async()=>{
          const copied=await copySantanderCommissionsToClipboard(teamsText,commissionText);
          if(copied){button.textContent='✓ Copiado!';tip.textContent='Pronto para colar no Teams.';}
          else {button.textContent='Selecionar texto';
            tip.textContent='Permissão de cópia negada. Texto selecionado: pressione Ctrl+C.';
            commissionText.focus();commissionText.select();}
        });
        const right=document.createElement('div');
        Object.assign(right.style,{display:'flex',flexDirection:'column',gap:'7px'});
        right.append(button,tip);copyRow.append(commissionText,right);commissionBox.section.append(copyRow);
      }

      // 2. ADM e COR usam os mesmos cartões e tabela detalhada; ADM separa tarifas.
      const bankRows=report.identified||[];
      const drawBankRows=(caption,rows,skipped)=>{
        const total=rows.reduce((sum,r)=>sum+Math.abs(r.valueCents),0);
        const box=cardSection(caption,skipped?'Pulado ('+rows.length+' identificado(s))':
          rows.length+' identificado(s) · '+formatSantanderMoney(total));
        if(skipped)captionNote(box.section,'Etapa desativada nas opções iniciais.');
        else if(!rows.length)captionNote(box.section,'Nenhum lançamento identificado neste grupo.');
        else smallTable(box.section,['Excel','Tipo','Histórico / apelido','Valor','Origem → Destino'],rows.map(r=>[
          r.sourceRows?.join(', ')||r.rowNumber,r.category==='tarifa'?'Tarifa/IOF':'Movimento',
          r.model?.alias||r.history,formatSantanderMoney(r.valueCents),
          (r.model?.sourceBank||'—')+' / '+(r.model?.sourceAccount||'—')+
          ' → '+(r.model?.targetBank||'—')+' / '+(r.model?.targetAccount||'—')]));
        return box;
      };
      const bankBox=drawBankRows('🏦 Movimento Bancário'+(isAdmin?' · ADM':' + Tarifas'),
        isAdmin?bankRows.filter(r=>r.category==='movimento'):bankRows,ov.skipBankMovements);
      if(isAdmin)drawBankRows('🧾 Tarifas e IOF · +Pagar',
        bankRows.filter(r=>r.category==='tarifa'),ov.skipBankMovements);
      if(report.summary.semModelo||report.summary.conflitos)
        captionNote(bankBox.section,report.summary.semModelo+' sem modelo · '+report.summary.conflitos+
          ' conflito(s). Consulte o seletor de detalhes para ver as linhas.');

      {
        // 3. Contas a Pagar: prévia baseada no arquivo de pagamentos da própria empresa.
        const payableRows=ov.payables?.rows||[];
        const payableBox=cardSection('📄 Contas a Pagar · Pagamentos efetivados',
          ov.skipPayables?'Etapa pulada':ov.payables?payableRows.length+' título(s) · '+
            formatSantanderMoney(ov.payables.totalCents):'Arquivo de Pagamentos não encontrado');
        if(ov.skipPayables)captionNote(payableBox.section,'Contas a Pagar desativado nas opções iniciais.');
        else if(!ov.payables)captionNote(payableBox.section,'Sem arquivo de Pagamentos para a data selecionada.');
        else if(!payableRows.length)captionNote(payableBox.section,'Nenhum pagamento efetivado.');
        else smallTable(payableBox.section,['Excel','Beneficiário','Data','Valor'],payableRows.map(r=>[
          r.rowNumber,r.beneficiary,r.paymentDate,formatSantanderMoney(r.valueCents)]));
      }
      if(!isAdmin){
        const recRows=ov.receivables||[];
        const recBox=cardSection('↘ Contas a Receber · Mútuos ADM → COR',recRows.length+' candidato(s)');
        if(!recRows.length)captionNote(recBox.section,'Nenhum mútuo identificado pelo CNPJ monitorado.');
        else smallTable(recBox.section,['Excel','Prefixo / Nº título','Tipo','Data','Valor','Histórico'],
          recRows.map(r=>{
            const draft=api.planSantanderReceivablesMutuoDraft(r,report.statementDate,ov.mutuoModel);
            return [r.rowNumber,draft.model.prefix+' / '+draft.number,draft.model.type,
              draft.date,formatSantanderMoney(r.valueCents),draft.model.history];
          }));
      } else {
        const other=cardSection('📋 Contas a Receber · ADM','Sem regra de mútuos ADM configurada');
        captionNote(other.section,'Contas a Receber ADM não cria títulos automaticamente: '+
          'não há regra de recebimentos definida para esta empresa. A etapa de pagamentos está ativa.');
      }

      const footer=document.createElement('div');
      Object.assign(footer.style,{display:'flex',justifyContent:'space-between',alignItems:'center'});
      const legend=document.createElement('span');
      legend.textContent='A–H: contas e naturezas do modelo · I: documento · J: valor · K: histórico/apelido';
      Object.assign(legend.style,{fontSize:'11px',color:'#607782'});
      const controls=document.createElement('div');
      Object.assign(controls.style,{display:'flex',gap:'9px',alignItems:'center'});
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
      Object.assign(cancel.style,{border:'1px solid #b6c8d3',color:'#285268',background:'#fff',
        borderRadius:'8px',fontWeight:'700',padding:'10px 22px',cursor:'pointer'});
      const launch=document.createElement('button');launch.type='button';launch.textContent='Conferir no Protheus';
      launch.disabled=false;
      launch.title='Aplica filtro no Movimento Bancário antes de liberar lançamentos';
      Object.assign(launch.style,{border:'1px solid #0079b8',color:'#fff',
        background:launch.disabled?'#91a5af':'#0079b8',
        borderRadius:'8px',fontWeight:'700',padding:'10px 22px',
        cursor:launch.disabled?'not-allowed':'pointer'});
      controls.append(cancel,launch);footer.append(legend,controls);
      const formatStatus=(row)=>({identificado:'Identificado','sem-modelo':'Sem modelo',
        comissao:'Comissão · separado',conflito:'Conflito de modelos',repeticao:'Repetição (VBA)'}[row.status]||row.status);
      const render=()=>{
        const general=filter.value==='geral';
        overviewWrap.style.display=general?'flex':'none';
        gridWrap.style.display=general?'none':'block';
        if(general){count.textContent='4 seções · visualização completa';return;}
        tbody.replaceChildren();
        const visible=filter.value==='todos' ? report.entries : report.entries.filter(row=>row.status===filter.value);
        count.textContent=visible.length+' lançamento(s)';
        for(const row of visible) {
          const tr=document.createElement('tr');
          tr.style.background=row.status==='identificado'?'#f4f9fc':'#fff';
          const m=row.model||{};
          const values=[m.sourceBank,m.sourceAgency,m.sourceAccount,m.sourceNature,
            m.targetBank,m.targetAgency,m.targetAccount,m.targetNature,row.documentNumber,
            formatSantanderMoney(row.valueCents),m.alias,row.history,
            row.category==='tarifa'?'Tarifa':row.category==='movimento'?'Movimento':row.category==='comissao'?'Comissão':'—',
            String(row.rowNumber),formatStatus(row)];
          values.forEach((value,index)=>{
            const td=document.createElement('td');td.textContent=String(value==null||value===''?'—':value);
            Object.assign(td.style,{padding:'9px',whiteSpace:'nowrap',borderBottom:'1px solid #e8eef1',
              background:index===14?(row.status==='identificado'?'#d9f2e4':row.status==='conflito'?'#fff0db':'#f3f5f6'):'transparent',
              color:index===14?(row.status==='identificado'?'#155c3a':'#5b6770'):'#173847',
              fontWeight:index===9||index===14?'700':'400'});
            if(index===9)td.style.color=row.valueCents<0?'#b12d31':'#1a7749';
            tr.append(td);
          });
          tbody.append(tr);
        }
      };
      filter.addEventListener('change',render);
      let completed=false;
      const finish=(decision)=>{if(completed)return;completed=true;
        if(signal)signal.removeEventListener('abort',interrupted);
        document.removeEventListener('keydown',escPreview,true);
        backdrop.remove();resolve(decision);};
      const escPreview=event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish('cancel');}};
      document.addEventListener('keydown',escPreview,true);
      const interrupted=()=>finish('cancel');
      cancel.addEventListener('click',()=>finish('cancel'));
      launch.addEventListener('click',()=>finish('continue'));
      card.append(title,subtitle,stats,selector,overviewWrap,gridWrap,note,footer);
      backdrop.append(card);document.body.append(backdrop);render();
      if(signal){if(signal.aborted)interrupted();else signal.addEventListener('abort',interrupted,{once:true});}
      try{cancel.focus();}catch(_){}
    });
  }


  function showSantanderBankComparison(report, correlation, signal) {
    return new Promise(resolve=>{
      document.getElementById('positiva-santander-bank-comparison')?.remove();
      const overlay=document.createElement('div');overlay.id='positiva-santander-bank-comparison';
      Object.assign(overlay.style,{position:'fixed',inset:'0',zIndex:'2147483647',background:'rgba(15,27,34,.55)',
        display:'flex',alignItems:'center',justifyContent:'center',padding:'16px',boxSizing:'border-box',fontFamily:'Arial,sans-serif'});
      const box=document.createElement('div');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
      box.setAttribute('aria-label','Movimento Bancário '+(report.environment==='ADM'?'ADM':'COR')+' — Conferência Protheus');
      Object.assign(box.style,{width:'min(1600px,98vw)',height:'min(780px,92vh)',background:'#fff',borderRadius:'12px',
        boxShadow:'0 25px 65px rgba(0,0,0,.36)',padding:'18px',display:'flex',flexDirection:'column',gap:'12px'});
      const title=document.createElement('div');title.textContent='Movimento Bancário · '+(report.environment==='ADM'?'ADM':'COR')+' | Santander × Protheus';
      Object.assign(title.style,{fontSize:'18px',fontWeight:'700',color:'#183b4b'});
      const sub=document.createElement('div');sub.textContent=`${report.statementDate} · ${correlation.gridCount} registro(s) na grade · `+
        `${correlation.already.length} já lançado(s) · ${correlation.pending.length} pendente(s) · ${correlation.review.length} a conferir`;
      Object.assign(sub.style,{fontSize:'13px',color:'#52717d'});
      const area=document.createElement('div');Object.assign(area.style,{flex:'1',overflow:'auto',border:'1px solid #d8e5eb',borderRadius:'9px'});
      const table=document.createElement('table');Object.assign(table.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px',color:'#173847'});
      const header=document.createElement('thead');const hr=document.createElement('tr');
      for(const h of ['Situação','Origem (Banco / Ag. / Conta / Natureza)','Destino (Banco / Ag. / Conta / Natureza)',
        'Tipo','Documento','Valor','Histórico / Apelido','Linha Excel']){
        const th=document.createElement('th');th.textContent=h;
        Object.assign(th.style,{padding:'10px 9px',textAlign:'left',whiteSpace:'nowrap',background:'#e9f3f8',
          position:'sticky',top:0,borderBottom:'1px solid #c8dce7'});hr.append(th);
      }
      header.append(hr);table.append(header);const body=document.createElement('tbody');
      for(const entry of correlation.entries){
        const tr=document.createElement('tr');const model=entry.model;
        const values=[entry.bankStatus==='JA_LANCADO'?'JÁ LANÇADO':entry.bankStatus==='CONFERIR'?'CONFERIR':'PENDENTE',
          [model.sourceBank,model.sourceAgency,model.sourceAccount,model.sourceNature].join(' / '),
          [model.targetBank,model.targetAgency,model.targetAccount,model.targetNature].join(' / '),
          entry.category==='tarifa'?'M1':'TB',entry.documentNumber,formatSantanderMoney(entry.valueCents),model.alias,String(entry.rowNumber)];
        for(let i=0;i<values.length;i++){const td=document.createElement('td');td.textContent=String(values[i]);
          Object.assign(td.style,{padding:'10px 9px',borderBottom:'1px solid #e7eef2',whiteSpace:'nowrap',
            background:i===0?(entry.bankStatus==='JA_LANCADO'?'#def4e7':entry.bankStatus==='CONFERIR'?'#fff0d5':'#f1f6f8'):'transparent',
            color:i===0?(entry.bankStatus==='JA_LANCADO'?'#156139':entry.bankStatus==='CONFERIR'?'#935d00':'#315364'):'#183b4b',
            fontWeight:i===0||i===5?'700':'400'});tr.append(td);}body.append(tr);
      }
      table.append(body);area.append(table);
      const note=document.createElement('div');note.textContent=correlation.pending.length===0
        ? 'Nenhum movimento pendente. Cancelar encerra esta conferência bancária; se houver arquivo de Pagamentos, a rotina continua em Contas a Pagar.'
        : 'Somente pendências confirmadas podem ser lançadas. Primeiro as transferências, depois as tarifas via +Pagar. Cancelar encerra sem novos lançamentos.';
      Object.assign(note.style,{fontSize:'12px',color:'#607782'});
      const controls=document.createElement('div');Object.assign(controls.style,{display:'flex',justifyContent:'flex-end',gap:'9px'});
      const cancel=document.createElement('button');cancel.textContent='Cancelar';cancel.type='button';
      const launch=document.createElement('button');launch.textContent='Lançar movimentos e tarifas';launch.type='button';
      launch.disabled=correlation.pending.length===0;
      if(launch.disabled)launch.title='Nenhum movimento pendente: tudo já lançado ou bloqueado para conferência';
      for(const btn of [cancel,launch])Object.assign(btn.style,{padding:'10px 20px',borderRadius:'8px',
        fontSize:'12px',fontWeight:'700',cursor:btn.disabled?'not-allowed':'pointer'});
      Object.assign(cancel.style,{border:'1px solid #b5c8d1',background:'#fff',color:'#2b4d5d'});
      Object.assign(launch.style,{border:'1px solid #0079b8',background:launch.disabled?'#a3b4bc':'#0079b8',color:'#fff'});
      controls.append(cancel,launch);box.append(title,sub,area,note,controls);overlay.append(box);document.body.append(overlay);
      let finished=false;const finish=(answer)=>{if(finished)return;finished=true;
        if(signal)signal.removeEventListener('abort',onAbort);overlay.remove();resolve(answer);};
      // Distingue cancelamento deliberado de uma conferência já conciliada.
      // Sem pendências, a próxima etapa (Contas a Pagar) ainda precisa ser avaliada.
      const onAbort=()=>finish('cancel');
      cancel.addEventListener('click',()=>finish(correlation.pending.length===0?'complete':'cancel'));
      launch.addEventListener('click',()=>{if(!launch.disabled)finish('launch');});
      if(signal){if(signal.aborted)onAbort();else signal.addEventListener('abort',onAbort,{once:true});}
    });
  }

  // Conferência da 3ª etapa. Não realiza qualquer inclusão sem autorização.
  function showSantanderCorReceivablesComparison(receipts, comparison, date, signal) {
    return new Promise((resolve) => {
      document.getElementById('positiva-santander-cor-receivables')?.remove();
      const overlay=document.createElement('div');overlay.id='positiva-santander-cor-receivables';
      Object.assign(overlay.style,{position:'fixed',inset:'0',zIndex:'2147483647',background:'rgba(15,27,34,.55)',
        display:'flex',justifyContent:'center',alignItems:'center',padding:'16px',boxSizing:'border-box',fontFamily:'Arial,sans-serif'});
      const box=document.createElement('div');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
      box.setAttribute('aria-label','Contas a Receber COR — Conferência de mútuos');
      Object.assign(box.style,{width:'min(1400px,98vw)',height:'min(750px,90vh)',background:'#fff',
        padding:'18px',borderRadius:'12px',display:'flex',flexDirection:'column',gap:'12px',
        boxShadow:'0 25px 65px rgba(0,0,0,.36)'});
      const heading=document.createElement('div');heading.textContent='Contas a Receber · COR | Possíveis mútuos';
      Object.assign(heading.style,{fontSize:'18px',fontWeight:'700',color:'#183b4b'});
      const subtitle=document.createElement('div');subtitle.textContent=date+' · '+receipts.length+' recebimento(s) · '+
        comparison.already.length+' já lançado(s) · '+comparison.pending.length+' pendente(s) · '+
        comparison.review.length+' a conferir · '+comparison.pendingSettlement.length+' aguardando baixa';
      Object.assign(subtitle.style,{fontSize:'13px',color:'#52717d'});
      const scroller=document.createElement('div');Object.assign(scroller.style,{flex:'1',overflow:'auto',
        border:'1px solid #d8e5eb',borderRadius:'9px'});
      const table=document.createElement('table');Object.assign(table.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px'});
      const thead=document.createElement('thead'),trHead=document.createElement('tr');
      for(const title of ['Situação','Data','Histórico Santander','CNPJ','Valor','Título Protheus','Vínculo','Linha Excel']){
        const th=document.createElement('th');th.textContent=title;
        Object.assign(th.style,{padding:'10px',background:'#e9f3f8',color:'#183b4b',textAlign:'left',
          whiteSpace:'nowrap',borderBottom:'1px solid #c8dce7',position:'sticky',top:'0'});trHead.append(th);
      }
      thead.append(trHead);table.append(thead);const tbody=document.createElement('tbody');
      for(const entry of comparison.entries){
        const tr=document.createElement('tr');
        const label=entry.status==='JA_LANCADO'?'JÁ BAIXADO':entry.status==='PENDENTE_BAIXA'?'PENDENTE BAIXA':entry.status==='CONFERIR'?'CONFERIR':'PENDENTE';
        const texts=[label,entry.date,entry.history,entry.cnpj,formatSantanderMoney(entry.valueCents),
          entry.existing?.title || '—',entry.evidence || '—',String(entry.rowNumber)];
        texts.forEach((value,index)=>{const td=document.createElement('td');td.textContent=String(value);
          Object.assign(td.style,{padding:'10px',borderBottom:'1px solid #e7eef2',whiteSpace:'nowrap',
            color:index===0?(entry.status==='JA_LANCADO'?'#16633f':entry.status==='CONFERIR'?'#935d00':'#315364'):'#173847',
            fontWeight:index===0||index===4?'700':'400',
            background:index===0?(entry.status==='JA_LANCADO'?'#def4e7':entry.status==='CONFERIR'?'#fff0d5':'#f1f6f8'):'transparent'});
          tr.append(td);});tbody.append(tr);
      }
      table.append(tbody);scroller.append(table);
      const note=document.createElement('div');note.textContent=comparison.review.length
        ? 'Valores iguais sem identificação segura ficam em CONFERIR, para impedir duplicidade.'
        : 'Lançar recebimentos cria os títulos pendentes, confirma os dados, realiza baixa NORMAL no banco 033 e encerra a etapa.';
      Object.assign(note.style,{fontSize:'12px',color:'#617580'});
      const actions=document.createElement('div');Object.assign(actions.style,{display:'flex',justifyContent:'flex-end',gap:'9px'});
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
      const launch=document.createElement('button');launch.type='button';launch.textContent='Lançar recebimentos';
      launch.disabled=comparison.pending.length+comparison.pendingSettlement.length===0;
      if(launch.disabled)launch.title='Nenhum recebimento ou baixa pendente';
      for(const button of [cancel,launch])Object.assign(button.style,{borderRadius:'8px',padding:'10px 20px',
        cursor:button.disabled?'not-allowed':'pointer',fontWeight:'700',fontSize:'12px'});
      Object.assign(cancel.style,{border:'1px solid #b5c8d1',background:'#fff',color:'#2b4d5d'});
      Object.assign(launch.style,{border:'1px solid #0079b8',background:launch.disabled?'#a3b4bc':'#0079b8',color:'#fff'});
      actions.append(cancel,launch);box.append(heading,subtitle,scroller,note,actions);overlay.append(box);document.body.append(overlay);
      let finished=false;
      const finish=(result)=>{if(finished)return;finished=true;
        if(signal)signal.removeEventListener('abort',abort);overlay.remove();resolve(result);};
      const abort=()=>finish('cancel');
      cancel.addEventListener('click',()=>finish('cancel'));
      launch.addEventListener('click',()=>{if(!launch.disabled)finish('launch');});
      if(signal){if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});}
    });
  }

  async function performSantanderCorReceivablesPhase(signal,stepDelayMs,setStatus,runOptions) {
    const date=String(runOptions.referenceDate||'');
    const source=await readSantanderBankStatement(date);
    if(String(source.statementDate||'')!==date)
      throw new Error('Santander COR: extrato de Recebimentos não corresponde à data selecionada.');
    const candidates=api.extractSantanderCorMutuoReceipts(source);
    diagnosticLogger.log('SANTANDER_RECEIVABLES_SOURCE',
      '3ª etapa: candidatos positivos detectados por histórico e CNPJ, sem considerar cor do Excel.',
      {date,candidates:candidates.length,excelRows:candidates.map((x)=>x.rowNumber),
        cents:candidates.reduce((sum,x)=>sum+x.valueCents,0)});
    let protectedHere=false;
    const actions=makeSantanderCorActions(stepDelayMs,signal);
    if(!candidates.length){
      // Não entrar no Ctas a Receber à toa. Apenas encerra a rotina anterior.
      try {
        if(!backgroundProtectionActive){await startBackgroundProtection();protectedHere=true;}
        await api.runSantanderPayablesReturnHome(document,{
          signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
          onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
        });
      } finally {if(protectedHere)await stopBackgroundProtection();}
      return {status:'none',detail:'Contas a Receber: nenhum mútuo do CNPJ monitorado no dia.'};
    }
    try {
      if(!backgroundProtectionActive){await startBackgroundProtection();protectedHere=true;}
      setStatus('SANTANDER COR — identificados '+candidates.length+' possível(is) mútuo(s); entrando em Ctas a Receber...');
      await api.runSantanderReceivablesNavigation(document,{
        signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data),onStatus:setStatus
      });
      const rules=api.getSantanderReceivablesFilterRules(date);
      const filter=await api.runIssCorretoraDynamicFilter(document,{
        signal,receivables:true,rules,stepDelayMs,
        filterName:'AUTO SANT REC COR '+date.replace(/\D/g,'')+' '+String(Date.now()).slice(-5),
        onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
        onStatus:setStatus,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      diagnosticLogger.log('SANTANDER_RECEIVABLES_FILTER_READY','Filtro de recebíveis validado antes de incluir.',filter);
      const records=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
      if(!records.every((row)=>row.date===date&&String(row.type).trim().toUpperCase()!=='DP'))
        throw new Error('Santander COR: grade de Receber contém dados fora do filtro; inclusão bloqueada.');
      const recModel=await loadSantanderReceivablesMutuoModel();
      const compare=api.correlateSantanderCorMutuoReceipts(candidates,records,date,recModel);
      diagnosticLogger.log('SANTANDER_RECEIVABLES_COMPARE_READY','Conferência mútuos Santander × Ctas a Receber.',
        {already:compare.already.length,pending:compare.pending.length,
          pendingSettlement:compare.pendingSettlement.length,review:compare.review.length,protheusRows:compare.gridCount});
      if(protectedHere){await stopBackgroundProtection();protectedHere=false;}
      const decision=await showSantanderCorReceivablesComparison(candidates,compare,date,signal);
      if(signal.aborted)throw api.makeAbortError();
      if(decision!=='launch'){
        if(!backgroundProtectionActive){await startBackgroundProtection();protectedHere=true;}
        // Depois de Cancelar a 3ª etapa deve terminar sem abrir inclusão.
        // Esc com foco na grade de recebimentos, como na rotina bancária.
        await api.runSantanderReceivablesReturnHome(document,{
          signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
          onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
        });
        return {status:'cancelled',detail:'Contas a Receber: conferência encerrada; nenhuma inclusão realizada.'};
      }
      if(!compare.pending.length&&!compare.pendingSettlement.length)
        throw new Error('Santander COR: Lançar recebimentos bloqueado porque não há pendentes.');
      if(!backgroundProtectionActive){await startBackgroundProtection();protectedHere=true;}
      if(api.readSantanderProtheusBaseDate(document)!==date)
        throw new Error('Santander COR: data-base do Protheus mudou durante a conferência; Incluir bloqueado.');
      // Antes de abrir Incluir, confira de novo a grade para impedir dados desatualizados.
      const fresh=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
      const freshComparison=api.correlateSantanderCorMutuoReceipts(candidates,fresh,date,recModel);
      const signature=(arr)=>arr.map((x)=>x.identity+'|'+x.status).sort().join('::');
      if(signature(freshComparison.entries)!==signature(compare.entries))
        throw new Error('Santander COR: recebíveis mudaram após conferência; reinicie antes de incluir.');
      const candidatesToSettle=[...freshComparison.pending,...freshComparison.pendingSettlement];
      if(candidatesToSettle.length!==compare.pending.length+compare.pendingSettlement.length)
        throw new Error('Santander COR: lista de mútuos mudou após conferência; operação bloqueada.');
      // O número do título foi definido como AAAAMMDD: múltiplos mútuos
      // na mesma data exigiriam números distintos. Nunca duplicar por tentativa.
      if(candidatesToSettle.length>1)
        throw new Error('Santander COR: mais de um mútuo na mesma data usa o mesmo Nº Título; defina números exclusivos antes de lançar.');
      const first=candidatesToSettle[0];
      if(!first)throw new Error('Santander COR: mútuo pendente não identificado.');
      const log=(category,message,data)=>diagnosticLogger.log(category,message,data);
      let includeResult=null,saveResult=null,closedResult=null;
      if(first.status==='PENDENTE'){
        setStatus('CONTAS A RECEBER COR — abrindo Incluir para o mútuo '+first.rowNumber+'...');
        includeResult=await api.openSantanderReceivablesInclude(document,{
          signal,onTrustedClick:actions.click,onStatus:setStatus,onLog:log
        });
        await api.prepareSantanderReceivablesMutuoDraft(document,first,date,recModel,{
          signal,onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
          onStatus:setStatus,onLog:log
        });
        setStatus('CONTAS A RECEBER COR — conferindo e salvando mútuo...');
        saveResult=await api.saveSantanderReceivablesMutuoDraft(document,first,date,recModel,{
          signal,onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
          onStatus:setStatus,onLog:log
        });
        setStatus('CONTAS A RECEBER COR — ficha zerada, fechando Incluir...');
        closedResult=await api.closeSantanderReceivablesInclude(document,{
          signal,onTrustedClick:actions.click,onStatus:setStatus,onLog:log
        });
      }
      // A confirmação de ficha limpa não basta: o título precisa existir
      // na grade com a identidade, tipo e valor exatos ANTES de tentar baixá-lo.
      const planned=api.planSantanderReceivablesMutuoDraft(first,date,recModel);
      let recorded=null;
      for(let check=1;check<=12;check++){
        if(signal.aborted)throw api.makeAbortError();
        try{
          // Se o título recém-salvo já está na página visível, lê sem
          // percorrer as páginas (evita vários segundos de cliques inúteis).
          const visible=api.readSantanderReceivablesGridPage(document);
          const quick=api.findSantanderReceivablesMutuoExactMatches(visible,planned);
          if(quick.length>1)throw new Error('Santander COR: duplicidade de título após inclusão; baixa bloqueada.');
          if(quick.length===1){
            recorded=quick[0];
            log('SANTANDER_RECEIVABLES_TITLE_VISIBLE',
              'Título encontrado diretamente na grade após Cancelar; sem paginação.',
              {check,number:planned.number,valueCents:planned.valueCents});
            break;
          }
          const rows=await api.collectSantanderReceivablesGridRecords(document,{
            signal,onTrustedClick:actions.click
          });
          const found=api.findSantanderReceivablesMutuoExactMatches(rows,planned);
          if(found.length>1)throw new Error('Santander COR: duplicidade de título após inclusão; baixa bloqueada.');
          if(found.length===1){recorded=found[0];break;}
        }catch(error){
          if(/duplicidade/.test(String(error&&error.message||'')))throw error;
          log('SANTANDER_RECEIVABLES_AFTER_SAVE_READ',
            'Aguardando a grade carregar depois de Cancelar.',{check,error:String(error&&error.message||error)});
        }
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},2000);
          function abort(){clearTimeout(timer);signal.removeEventListener('abort',abort);reject(api.makeAbortError());}
          signal.addEventListener('abort',abort,{once:true});
          if(signal.aborted)abort();
        });
      }
      if(!recorded)
        throw new Error('Santander COR: título não apareceu na grade após Salvar; confira manualmente antes de repetir.');
      log('SANTANDER_RECEIVABLES_TITLE_CONFIRMED',
        'Título novo encontrado e confirmado por número, tipo, valor e vencimento antes da baixa.',
        {number:planned.number,date,valueCents:planned.valueCents});
      let settled=null;
      if(recorded.settlementDate===date){
        settled={ok:true,alreadySettled:true};
      }else{
        setStatus('CONTAS A RECEBER COR — realizando baixa NORMAL no banco 033...');
        settled=await api.settleSantanderReceivablesMutuo(document,first,date,recModel,{
          signal,onTrustedClick:actions.click,onTrustedHover:actions.hover,
          onTrustedText:actions.text,onTrustedKey:actions.key,onStatus:setStatus,onLog:log
        });
      }
      // Não encerrar enquanto existir qualquer pendência, erro ou ficha aberta.
      if(!settled||!settled.ok)
        throw new Error('Santander COR: baixa não confirmada; ESC bloqueado por segurança.');
      const recheck=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
      const final=api.correlateSantanderCorMutuoReceipts(candidates,recheck,date,recModel);
      // A grade de Receber pode omitir DT Baixa. Aceitar fechamento SEM essa
      // coluna somente para o ÚNICO título que acabamos de salvar, após 5 s,
      // com a identidade preservada e nenhum outro recebimento pendente.
      const savedWithoutDate=api.canFinalizeSantanderReceivablesWithoutDtBaixa(
        settled,final,first,api.findSantanderReceivablesMutuoExactMatches(recheck,planned).length);
      if(final.pending.length||final.review.length||
          (final.pendingSettlement.length&&!savedWithoutDate))
        throw new Error('Santander COR: ainda existem recebimentos a lançar ou conferir; rotina não encerrada.');
      if(savedWithoutDate)
        log('SANTANDER_RECEIVABLES_FINAL_WITHOUT_DATE',
          'Encerramento autorizado após Salvar e 5 s: único título registrado, sem coluna DT Baixa.',
          {number:planned.number,valueCents:planned.valueCents,date,unverified:true});
      setStatus(savedWithoutDate?
        'CONTAS A RECEBER COR — Salvar enviado; DT Baixa não exibida. Saindo com ESC...':
        'CONTAS A RECEBER COR — tudo registrado e baixado; saindo com ESC...');
      await api.runSantanderReceivablesReturnHome(document,{
        signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,onLog:log
      });
      return {status:'completed',detail:savedWithoutDate?
        'Contas a Receber: mútuo registrado e Salvar baixa enviado; sem DT Baixa na grade (conferência manual recomendada).':
        'Contas a Receber: mútuo incluído, baixado em NORMAL e rotina encerrada.',
        includeResult,saveResult,closedResult,settled};
    } finally {if(protectedHere)await stopBackgroundProtection();}
  }

  async function performSantanderCorBankPhase(item, signal, stepDelayMs, setStatus, runOptions) {
    const actions=makeSantanderCorActions(stepDelayMs,signal);
    const opts=runOptions||{};
    const isAdmin=opts.environment==='ADM';
    const label=isAdmin?'ADM':'COR';
    // Primeira janela: apenas EXTRATO, ainda fora da rotina bancária.
    let homeProtection=false;
    try {
      if(!backgroundProtectionActive){await startBackgroundProtection();homeProtection=true;}
      setStatus('MOVIMENTO BANCÁRIO '+label+' — preparando conferência do extrato na página inicial...');
      await api.runSantanderBankReturnHome(document,{
        signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
        onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      await api.runSantanderBankMovementNavigation(document,{
        signal,stepDelayMs,stopBeforeBank:true,onTrustedClick:actions.click,onTrustedKey:actions.key,
        onStatus:setStatus,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      const operationalDate = await api.ensureSantanderProtheusBaseDate(document,opts.referenceDate,{
        signal,onTrustedClick:actions.click,onTrustedKey:actions.key,
        onStatus:setStatus,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      diagnosticLogger.log('SANTANDER_COR_BASE_DATE_READY',
        'Data-base operacional conferida antes de acessar extratos ou rotinas.',operationalDate);
    } finally {if(homeProtection)await stopBackgroundProtection();}
    if(signal.aborted)throw api.makeAbortError();
    const referenceDate = String(opts.referenceDate || '');
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(referenceDate))
      throw new Error('Santander '+label+': data da conciliação não informada.');
    const standaloneOverview=(!isAdmin&&opts.showBankPreview!==false)
      ?await readSantanderCorInitialOverview(referenceDate,opts,signal):null;
    const result=opts.previewBankReport || (standaloneOverview&&standaloneOverview.bankReport) ||
      api.correlateSantanderBankStatement(
        isAdmin?await readSantanderAdmBankStatement(referenceDate):await readSantanderBankStatement(referenceDate),
        await loadSantanderBankModels(isAdmin));
    if (result.statementDate !== referenceDate)
      throw new Error('Santander '+label+': data do movimento bancário divergente do seletor.');
    diagnosticLogger.log('SANTANDER_BANK_SOURCE_READY','Extrato identificado ANTES de entrar no Movimento Bancário.',{
      fileName:result.fileName,date:result.statementDate,totalRows:result.totalRows});
    if(opts.showBankPreview!==false){
      const preview=await showSantanderBankPreview(result,signal,standaloneOverview);
      if(preview!=='continue')return 'Movimento Bancário '+label+': prévia cancelada; nenhum lançamento executado.';
    } else diagnosticLogger.log('SANTANDER_BANK_PREVIEW_SKIPPED','Prévia inicial dispensada pelo usuário.');
    if(signal.aborted)throw api.makeAbortError();
    let protectedByUs=false;
    try {
      if(!backgroundProtectionActive){await startBackgroundProtection();protectedByUs=true;}
      setStatus('MOVIMENTO BANCÁRIO '+label+' — acessando rotina para criar filtro...');
      const navigation=await api.runSantanderBankMovementNavigation(document,{
        signal,stepDelayMs,onTrustedClick:actions.click,onTrustedKey:actions.key,
        onStatus:setStatus,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      diagnosticLogger.log('SANTANDER_BANK_NAV_CONFIRMED','Navegação bancária confirmada.',navigation);
      const rules=api.getSantanderBankFilterRules(result.statementDate);
      setStatus('MOVIMENTO BANCÁRIO '+label+' — criando filtro: DT Movimen e Numerario diferente de 01...');
      const filter=await api.runIssCorretoraDynamicFilter(document,{
        signal,bankMovement:true,rules,stepDelayMs,
        filterName:'AUTO SANT MOV '+label+' '+result.statementDate.replace(/\D/g,'')+' '+String(Date.now()).slice(-5),
        onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
        onStatus:setStatus,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      diagnosticLogger.log('SANTANDER_BANK_FILTER_READY','Filtro criado e validado antes da comparação e do lançamento.',filter);
      setStatus('MOVIMENTO BANCÁRIO '+label+' — lendo movimentos já lançados...');
      const registered=await api.collectSantanderBankGridRecords(document,{
        signal,onTrustedClick:actions.click
      });
      const compare=api.correlateSantanderBankWithProtheus(result,registered);
      diagnosticLogger.log('SANTANDER_BANK_COMPARE_READY','Movimentos existentes comparados antes de liberar o botão.',{
        gridCount:compare.gridCount,already:compare.already.length,pending:compare.pending.length,
        review:compare.review.length});
      if(protectedByUs){await stopBackgroundProtection();protectedByUs=false;}
      setStatus('MOVIMENTO BANCÁRIO '+label+' — confira os movimentos e escolha Cancelar ou Lançar movimentos.');
      const decision=await showSantanderBankComparison(result,compare,signal);
      if(signal.aborted)throw api.makeAbortError();
      if(!backgroundProtectionActive){await startBackgroundProtection();protectedByUs=true;}
      if(decision!=='launch') {
        // A comparação sempre fecha e volta à tela inicial, mesmo sem pendências.
        await api.runSantanderBankReturnHome(document,{
          signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
          onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
        });
        if(decision==='complete' && compare.pending.length===0){
          const reviewOnly=compare.review.length>0;
          diagnosticLogger.log(reviewOnly?'SANTANDER_BANK_REVIEW_ONLY':'SANTANDER_BANK_ALL_RECONCILED',
            'Nenhum lançamento bancário automático pendente. Próximo passo: verificar Pagamentos.',{
              already:compare.already.length,pending:0,review:compare.review.length,
              date:result.statementDate
            });
          return reviewOnly
            ? 'Movimento Bancário '+label+': sem lançamentos pendentes; '+compare.review.length+' a conferir.'
            : 'Movimento Bancário '+label+': sem pendências; conferência concluída.';
        }
        diagnosticLogger.log('SANTANDER_BANK_USER_CANCELLED',
          'Usuário cancelou a conferência com movimentos pendentes; rotina encerrada.',{
            pending:compare.pending.length
          });
        return 'Movimento Bancário '+label+': conferência cancelada; nenhum novo lançamento.';
      }
      if(!compare.pending.length)throw new Error('Movimento Bancário '+label+': não há pendentes; botão de lançamento deve permanecer desativado.');
      // O lançamento é feito em DUAS etapas, na sequência vista pelo usuário:
      // 1) transferências normais; 2) tarifas pelo botão +Pagar.
      const regular=compare.pending.filter(row=>row.category==='movimento');
      const fees=compare.pending.filter(row=>row.category==='tarifa');
      const unexpected=compare.pending.filter(row=>!['movimento','tarifa'].includes(row.category));
      if(unexpected.length)throw new Error('Movimento Bancário '+label+': tipo de pendência não reconhecido.');
      let successful=0;
      for(const record of regular){
        if(signal.aborted)throw api.makeAbortError();
        const single={...result,identified:[record]};
        setStatus('MOVIMENTO BANCÁRIO '+label+' — transferência '+(successful+1)+'/'+regular.length+' (Excel '+record.rowNumber+')...');
        try {
          const draft=await api.prepareSantanderBankFirstDraft(document,single,{
            signal,onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
            onLog:(category,message,data)=>diagnosticLogger.log(category,message,data),onStatus:setStatus
          });
          diagnosticLogger.log('SANTANDER_BANK_DRAFT_DONE','Movimento pendente preenchido.',draft);
          const committed=await api.confirmSantanderBankFirstDraft(document,single,{
            signal,onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
            onLog:(category,message,data)=>diagnosticLogger.log(category,message,data),onStatus:setStatus
          });
          successful++;
          diagnosticLogger.log('SANTANDER_BANK_MOVEMENT_COMMITTED','Transferência confirmada pelo reset.',{
            ...committed,index:successful,total:regular.length
          });
        }catch(error){
          diagnosticLogger.log('SANTANDER_BANK_BATCH_STOPPED','Falha; não prosseguir com lançamentos ou tarifas.',{
            confirmed:successful,rowNumber:record.rowNumber,error:String(error?.message||error)});
          throw new Error('Movimento Bancário '+label+': '+successful+' transferência(s) confirmada(s), erro na linha '+record.rowNumber+'. '+String(error?.message||error));
        }
      }
      let savedFees=0;
      if(fees.length){
        diagnosticLogger.log('SANTANDER_BANK_FEES_STAGE','Transferências encerradas; tarifas pendentes separadas para +Pagar.',{
          transfersConfirmed:successful,fees:fees.length,excelRows:fees.map(x=>x.rowNumber)});
        setStatus('MOVIMENTO BANCÁRIO '+label+' — abrindo +Pagar para '+fees.length+' tarifa(s)...');
        for(const fee of fees){
          if(signal.aborted)throw api.makeAbortError();
          const single={...result,identified:[fee]};
          try{
            const committed=await api.saveSantanderBankFee(document,single,{
              signal,onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
              onLog:(category,message,data)=>diagnosticLogger.log(category,message,data),onStatus:setStatus
            });
            savedFees++;
            diagnosticLogger.log('SANTANDER_BANK_FEE_COMMITTED','Tarifa salva via +Pagar, formulário vazio confirmado.',{
              ...committed,index:savedFees,total:fees.length
            });
          }catch(error){
            diagnosticLogger.log('SANTANDER_BANK_FEE_BATCH_STOPPED','Tarifa interrompida, sem repetir Salvar.',{
              confirmed:savedFees,rowNumber:fee.rowNumber,error:String(error?.message||error)});
            throw new Error('Tarifas '+label+': '+savedFees+' confirmada(s), erro na linha '+fee.rowNumber+'. '+String(error?.message||error));
          }
        }
        await api.finishSantanderBankFees(document,result.statementDate,{
          signal,onTrustedClick:actions.click,onTrustedKey:actions.key,
          onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
        });
      }
      setStatus('MOVIMENTO BANCÁRIO '+label+' — todos os movimentos lançados; fechando formulário zerado...');
      await api.finishSantanderBankMovement(document,result.statementDate,{
        signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
        onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      return 'Movimento Bancário '+label+': '+successful+' transferência(s) e '+savedFees+' tarifa(s) confirmada(s); tela inicial restaurada.';
    } finally {if(protectedByUs)await stopBackgroundProtection();}
  }


  // ADM reutiliza integralmente a interface visual e os controles da COR.
  // Diferenças: regras/contas ADM, nenhuma comissão, títulos ADM não configurados.
  async function showSantanderAdmRunOptions(){
    return showSantanderCorRunOptions(true);
  }
  function showSantanderAdmPreview(report,signal){
    return showSantanderBankPreview(report,signal,{
      bankReport:report,payables:null,receivables:[],skipBankMovements:false,
      skipPayables:true,skipCommissions:true
    });
  }

  // ADM e COR seguem a mesma sequência auditada: banco → títulos a pagar.
  // A seleção da empresa é explícita e verificada novamente pelo runner.
  async function runSantanderAdmRoutine(item,routine,options){
    return runSantanderCorRoutine(item,routine,{...options,environment:'ADM',skipCommissions:true});
  }

  async function runSantanderCorBankStep(item,routine,runOptions) {
    const original=routine.label;
    item.disabled=true;item.style.cursor='default';item.style.background='#eef6fb';
    showDebugPanel();runningAbortOrigin='none';runningController=new AbortController();setCancelEnabled(true);
    const signal=runningController.signal;
    try {
      await diagnosticLogger.startRun({version:EXTENSION_VERSION,visibility:document.visibilityState,
        focus:document.hasFocus(),userAgent:String(navigator.userAgent||''),
        extra:{href:String(window.location.href||''),trigger:'menu',routine:'santander-cor',stage:'bank-movement-filter-before-commit',mode:'confirmed-single'}});
      const setStatus=(message)=>{item.textContent=message;setDebugStatus(message);
        diagnosticLogger.log('STATUS',message,runtimeState());};
      const detail=await performSantanderCorBankPhase(item,signal,
        api.normalizeSoomarStepDelayMs(runOptions && runOptions.stepDelayMs),setStatus,runOptions);
      await diagnosticLogger.stopRun('concluída',{detail});
      item.textContent=detail;setDebugStatus(detail);
    } catch(error) {
      if(error && error.name==='AbortError') {
        await diagnosticLogger.stopRun('cancelada pelo usuário',{origin:runningAbortOrigin});
        setDebugStatus('Movimento Bancário COR cancelado.');
      } else {
        const message=String(error && error.message||'Falha no Movimento Bancário COR');
        diagnosticLogger.log('ERROR','Movimento Bancário COR: navegação/leitura interrompida.',{message,stack:String(error && error.stack||'').slice(0,2500)});
        await diagnosticLogger.stopRun('erro',{message});setDebugStatus('ERRO: '+message);
        item.textContent=message;
      }
    } finally {
      runningController=null;runningAbortOrigin='none';setCancelEnabled(false);
      window.setTimeout(()=>{item.textContent=original;item.disabled=false;item.style.cursor='pointer';item.style.background='transparent';},1800);
    }
  }

  async function runSantanderCorRoutine(item, routine, runOptions) {
    const isAdmin=runOptions?.environment==='ADM';
    const company=isAdmin?'ADM':'COR';
    const original = routine.label;
    item.disabled = true;
    item.style.cursor = 'default';
    item.style.background = '#eef6fb';
    showDebugPanel();
    runningAbortOrigin = 'none';
    runningController = new AbortController();
    setCancelEnabled(true);
    const signal = runningController.signal;
    const stepDelayMs = api.normalizeSoomarStepDelayMs(runOptions.stepDelayMs);
    await diagnosticLogger.startRun({
      version: EXTENSION_VERSION,
      visibility: document.visibilityState,
      focus: (() => { try { return document.hasFocus(); } catch (_) { return false; } })(),
      userAgent: String((window.navigator && window.navigator.userAgent) || ''),
      extra: { href: String((window.location && window.location.href) || ''), trigger: 'menu',
        routine: isAdmin?'santander-adm':'santander-cor', stage: 'settlement-after-confirmation',
        showConference: runOptions.showConference === true, showProtheusRecords: runOptions.showProtheusRecords === true,
        referenceDate: runOptions.referenceDate, bankMovementFirst: true, environment:company,skipBankMovements:runOptions.skipBankMovements === true,
        skipCommissions:runOptions.skipCommissions===true,showBankPreview:runOptions.showBankPreview!==false,stepDelayMs }
    });
    let ownProtection = false;
    let completedWithoutError = false;
    try {
      const validEnvironment=isAdmin
        ? protheusEnvironment==='administradora'&&window.location.hostname==='erp.positiva.com.br'
        : protheusEnvironment==='corretora'&&window.location.hostname==='erp-corretora.positiva.com.br';
      if(!validEnvironment)throw new Error('Santander '+company+': ambiente ERP divergente; nenhuma baixa autorizada.');
      const setStatus = (status) => {
        const message = String(status || '').replace(/^ISS CORRETORA/i, 'SANTANDER '+company)
          .replace(/\bCOR\b/g,company);
        item.textContent = message;
        setDebugStatus(message);
        diagnosticLogger.log('STATUS', message, runtimeState());
      };
      const referenceDate = String(runOptions.referenceDate || '');
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(referenceDate))
        throw new Error('Santander COR: selecione uma data válida antes de iniciar.');
      const performReceivables = async () => {
        if(isAdmin){
          // Na ADM não há mútuos a receber configurados. Encerra Ctas a Pagar
          // pelo mesmo ESC seguro da Corretora, sem abrir outra rotina.
          let protectedForReturn=false;
          if(!backgroundProtectionActive){await startBackgroundProtection();protectedForReturn=true;}
          try{
            const actions=makeSantanderCorActions(stepDelayMs,signal);
            const home=await api.runSantanderPayablesReturnHome(document,{
              signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
              onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
            });
            diagnosticLogger.log('SANTANDER_ADM_PAYABLES_RETURN_HOME',
              'Contas a Pagar encerrado por ESC seguro depois da conferência ADM.',home);
          } finally {if(protectedForReturn)await stopBackgroundProtection();}
          diagnosticLogger.log('SANTANDER_ADM_RECEIVABLES_NOT_CONFIGURED',
            'ADM sem modelo de inclusão/baixa a receber: nenhum lançamento será criado.');
          return {status:'not-configured',detail:'Contas a Pagar finalizado; Contas a Receber ADM sem regra própria.'};
        }
        const rec=await performSantanderCorReceivablesPhase(signal,stepDelayMs,setStatus,runOptions);
        diagnosticLogger.log('SANTANDER_RECEIVABLES_RESULT','Terceira etapa de recebimentos concluída.',rec);
        return rec;
      };
      diagnosticLogger.log(isAdmin?'SANTANDER_ADM_PHASE_ORDER':'SANTANDER_COR_PHASE_ORDER',
        isAdmin?'Etapas ADM: Movimento Bancário, Tarifas e Contas a Pagar. Receber sem modelo.':
          'Data definida pelo usuário: Movimento Bancário, Contas a Pagar, Contas a Receber.',
        {referenceDate,bankMovementOnly:runOptions.bankMovementOnly === true,skipBankMovements:runOptions.skipBankMovements===true});
      if(runOptions.skipBankMovements===true){
        const initActions=makeSantanderCorActions(stepDelayMs,signal);
        await startBackgroundProtection();ownProtection=true;
        try {
          await api.ensureSantanderProtheusBaseDate(document,referenceDate,{
            signal,onTrustedClick:initActions.click,onTrustedKey:initActions.key,onStatus:setStatus,
            onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
          });
        } finally {await stopBackgroundProtection();ownProtection=false;}
      }
      let bankPhaseOptions=runOptions;
      if(runOptions.showBankPreview!==false){
        setStatus(isAdmin?'SANTANDER ADM — preparando visão geral sem comissões (sem lançar)...':'SANTANDER COR — preparando visão geral e comissões (sem lançar)...');
        const initial=await readSantanderCorInitialOverview(referenceDate,runOptions,signal);
        const decision=await showSantanderBankPreview(initial.bankReport,signal,initial);
        if(signal.aborted)throw api.makeAbortError();
        if(decision!=='continue'){
          await diagnosticLogger.stopRun('cancelada pelo usuário',{
            referenceDate,phase:'preflight',noSettlement:true});
          setStatus('Conciliação Santander COR: prévia cancelada; nenhum lançamento executado.');
          completedWithoutError=true;
          return null;
        }
        // Prévia única. Reutilizar extrato já validado na etapa de Movimento.
        bankPhaseOptions={...runOptions,showBankPreview:false,previewBankReport:initial.bankReport};
      }
      let bankDetail = runOptions.skipBankMovements===true?'Movimento Bancário: etapa pulada.':
        await performSantanderCorBankPhase(item,signal,stepDelayMs,setStatus,bankPhaseOptions);
      if (signal.aborted) throw api.makeAbortError();
      if (/prévia cancelada|conferência cancelada/.test(bankDetail)) {
        await diagnosticLogger.stopRun('cancelada pelo usuário',{referenceDate,bankDetail});
        setStatus(bankDetail);
        completedWithoutError = true;
        return null;
      }
      if (runOptions.bankMovementOnly === true) {
        const receiptDetail=await performReceivables();
        await diagnosticLogger.stopRun('concluída',{referenceDate,bankDetail,skippedPayments:true,receiptDetail});
        setStatus(bankDetail + ' | Contas a Pagar dispensado. ' + receiptDetail.detail);
        completedWithoutError = true;
        return null;
      }
      setStatus('SANTANDER COR — buscando Pagamentos de ' + referenceDate + '...');
      const source = isAdmin?await readSantanderAdmPayments(referenceDate):await readSantanderCorPayments(referenceDate);
      if (signal.aborted) throw api.makeAbortError();
      if (source.available === false) {
        diagnosticLogger.log('SANTANDER_COR_PAYMENTS_ABSENT',
          'Arquivo de Pagamentos ausente para a data selecionada; etapa bancária concluída normalmente.',
          {referenceDate,expectedFileName:source.expectedFileName,bankDetail});
        const receiptDetail=await performReceivables();
        await diagnosticLogger.stopRun('concluída',{referenceDate,bankDetail,skippedPayments:true,reason:'no-payments-file',receiptDetail});
        setStatus('Conciliação Santander COR: sem Pagamentos para '+referenceDate+'. '+receiptDetail.detail);
        completedWithoutError = true;
        return null;
      }
      const report = isAdmin?api.validateSantanderAdmReport(source):api.validateSantanderCorReport(source);
      if (report.paymentDate !== referenceDate)
        throw new Error('Santander COR: data dos Pagamentos diferente da data selecionada.');
      if (!report.effectiveCount) {
        diagnosticLogger.log('SANTANDER_COR_NO_EFFECTIVE',
          'Arquivo de Pagamentos não contém linhas Efetivado; encerrando sem Contas a Pagar.',{referenceDate,bankDetail});
        const receiptDetail=await performReceivables();
        await diagnosticLogger.stopRun('concluída',{referenceDate,bankDetail,skippedPayments:true,reason:'no-effective-payments',receiptDetail});
        setStatus('Conciliação Santander COR: nenhum pagamento efetivado. '+receiptDetail.detail);
        completedWithoutError = true;
        return null;
      }
      // A prévia de Contas a Pagar também deve ocorrer na página inicial.
      const homeActions=makeSantanderCorActions(stepDelayMs,signal);
      if(!backgroundProtectionActive){await startBackgroundProtection();ownProtection=true;}
      await api.runSantanderBankReturnHome(document,{
        signal,onTrustedClick:homeActions.click,onTrustedKey:homeActions.key,onStatus:setStatus,
        onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      if(ownProtection){await stopBackgroundProtection();ownProtection=false;}
      diagnosticLogger.log(isAdmin?'SANTANDER_ADM_SOURCE_READY':'SANTANDER_COR_SOURCE_READY',
        'Extrato Santander '+(isAdmin?'da Administradora':'da Corretora')+' identificado e validado.', {
        fileName: report.fileName, filePath: report.filePath, date: report.paymentDate,
        environment: report.environment, totalRows: report.totalRows, reader: report.reader
      });
      diagnosticLogger.log('SANTANDER_COR_EFFECTIVE_READY', 'Pagamentos Efetivado da coluna H identificados, sem baixa no ERP.', {
        effectiveCount: report.effectiveCount, ignoredCount: report.ignoredCount, totalCents: report.totalCents
      });
      if (runOptions.showConference) {
        setStatus('SANTANDER COR — ' + report.effectiveCount + ' pagamento(s) efetivado(s).');
        await showSantanderCorConference(report, signal);
        if (signal.aborted) throw api.makeAbortError();
      } else {
        diagnosticLogger.log('SANTANDER_COR_CONFERENCE_SKIPPED', 'Conferência visual desativada pelo usuário.', {});
      }

      const rules = api.getSantanderCorFilterRules(report);
      const actions = makeSantanderCorActions(stepDelayMs, signal);
      diagnosticLogger.log('SANTANDER_COR_FILTER_PLAN', 'Filtro por data do Santander, excluindo natureza ISS 20505.', {
        date: report.paymentDate, rules, stepDelayMs
      });
      if (!backgroundProtectionActive) {
        await startBackgroundProtection();
        ownProtection = true;
      }
      setStatus('SANTANDER COR — abrindo Contas a Pagar...');
      const navigation = await api.runIssCorretoraAccountsPayableNavigation(document, {
        signal, stepDelayMs,
        onTrustedClick: actions.click,
        onStatus: setStatus,
        onLog: (category, message, data) => diagnosticLogger.log(category, message, data)
      });
      diagnosticLogger.log('SANTANDER_COR_NAV_READY', 'Contas a Pagar confirmado pela navegação.', navigation);

      setStatus('SANTANDER COR — criando filtro Natureza e Vencto Real...');
      const filterResult = await api.runIssCorretoraDynamicFilter(document, {
        signal, stepDelayMs,
        filterName: 'AUTO SANT COR ' + report.paymentDate.replace(/\D/g, '') + ' ' + String(Date.now()).slice(-6),
        rules,
        onTrustedClick: actions.click,
        onTrustedText: actions.text,
        onTrustedKey: actions.key,
        onStatus: setStatus,
        onLog: (category, message, data) => diagnosticLogger.log(category, message, data)
      });
      diagnosticLogger.log('SANTANDER_COR_FILTER_READY', 'Filtro aplicado e conferido pela grade.', { ...filterResult, rules });

      setStatus('SANTANDER COR — coletando títulos do Protheus...');
      const records = await api.collectIssProtheusGridRecords(document, { signal, onTrustedClick: actions.click });
      if (!records.every((record) => record.actualDueDate === report.paymentDate && record.nature !== '20505')) {
        throw new Error('Santander COR: grade contém título de outra data ou natureza ISS. Consulta interrompida.');
      }
      const summary = api.buildIssProtheusRecordsSummary(records);
      diagnosticLogger.log('SANTANDER_COR_PROTHEUS_RECORDS_READY', 'Títulos filtrados do Protheus foram coletados sem baixar.', {
        count: records.length, totalCents: summary.totalTitleValueCents,
        dueDate: summary.actualDueDate, nature: summary.nature,
        alreadyPaidCount: records.filter((record) => /^\d{2}\/\d{2}\/\d{4}$/.test(String(record.settlementDate || ''))).length
      });
      const correlation = api.correlateSantanderCorPayments(report, records);
      diagnosticLogger.log('SANTANDER_COR_CORRELATION_READY',
        'Correspondência um-para-um por valor exato; nomes usados só para desempatar valores repetidos.', {
          ...correlation.summary, rule: 'exact-value-first-name-only-for-equal-value-ties'
        });
      // Antes de mostrar Baixar títulos: checar vínculo único, data do banco,
      // natureza, valores e status do título. REVIEW/NÃO nunca entram no lote.
      const settlementPlan = api.planSantanderCorSettlementBatch(report, correlation);
      diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_PLAN', 'Lote Santander COR preparado, sem executar baixas.', {
        pendingCount: settlementPlan.pending.length, pendingCents: settlementPlan.totalCents,
        alreadyPaidCount: settlementPlan.alreadyPaid.length, paymentDate: settlementPlan.paymentDate,
        notFoundCount: settlementPlan.bankNotFoundCount, reviewCount: settlementPlan.bankReviewCount
      });
      if (ownProtection) { await stopBackgroundProtection(); ownProtection = false; }
      let decision = { action: 'cancel', overrides: {} };
      if (runOptions.showProtheusRecords) {
        setStatus('SANTANDER COR — confira os títulos e escolha Cancelar ou Baixar títulos.');
        decision = await showSantanderCorProtheusResults(report, correlation, settlementPlan, signal);
        if (signal.aborted) throw api.makeAbortError();
      } else {
        diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_PREVIEW_DISABLED',
          'Janela de títulos desativada: nenhuma baixa será iniciada sem clique explícito em Baixar títulos.');
      }
      const settledRecords = [];
      let authorizedPlan = settlementPlan;
      if (decision.action === 'settle') {
        authorizedPlan = api.planSantanderCorManualSettlementBatch(report, correlation, decision.overrides, decision.adjustments);
        if (!authorizedPlan.pending.length) throw new Error('Santander COR: nenhum título pendente foi autorizado.');
        const priorSignature = (list) => (Array.isArray(list) ? list : []).map((entry) =>
          String(entry.identity || '') + '|' + String(entry.previousSettlementDate || '')).sort().join('::');
        if (priorSignature(authorizedPlan.priorSettlements) !== priorSignature(decision.approvedPrior))
          throw new Error('Santander COR: confirmação das baixas complementares ausente ou divergente.');
        diagnosticLogger.log('SANTANDER_COR_MANUAL_SELECTION', 'Seleção final confirmada pelo usuário (alterações SIM/NÃO).', {
          manualCount: authorizedPlan.manualCount, manualCents: authorizedPlan.manualCents,
          excludedCount: authorizedPlan.excludedCount, excludedCents: authorizedPlan.excludedCents,
          pendingCount: authorizedPlan.pending.length, pendingCents: authorizedPlan.totalCents,
          priorSettlementCount: authorizedPlan.priorSettlements.length,
          priorSettlementIds: authorizedPlan.priorSettlements.map((item) => item.identity),
          overrides: decision.overrides, adjustments: decision.adjustments
        });
        if (!api.findIssProtheusGrid(document)) throw new Error('Santander COR: grade não localizada após confirmação; lote bloqueado.');
        // Releia as linhas antes do primeiro Salvar. A associação precisa continuar
        // válida, sem qualquer alteração desde a prévia exibida ao usuário.
        const fresh = await api.collectIssProtheusGridRecords(document, {
          signal, onTrustedClick: actions.click
        });
        const originalSignature = (list) => list.map((row) =>
          [row.identity, row.titleValueCents, row.actualDueDate, row.nature,
            String(row.settlementDate || '').trim()].join('|')).sort().join('::');
        if (originalSignature(fresh) !== originalSignature(records))
          throw new Error('Santander COR: a grade mudou durante a conferência. Reinicie antes de baixar.');
        const refreshed = api.correlateSantanderCorPayments(report, fresh);
        const freshPlan = api.planSantanderCorManualSettlementBatch(report, refreshed, decision.overrides, decision.adjustments);
        const identitySignature = (plan) => plan.pending.map((entry) =>
          entry.identity + '|' + (entry.santanderPayment ? entry.santanderPayment.rowNumber : 'MANUAL') +
          '|' + entry.titleValueCents + '|' +
          (entry.manualAdjustment ? entry.manualAdjustment.fineCents + ':' + entry.manualAdjustment.discountCents : '-')).sort().join('::');
        if (identitySignature(freshPlan) !== identitySignature(authorizedPlan) ||
            freshPlan.totalCents !== authorizedPlan.totalCents ||
            freshPlan.manualCount !== authorizedPlan.manualCount ||
            freshPlan.totalFineCents !== authorizedPlan.totalFineCents ||
            freshPlan.totalDiscountCents !== authorizedPlan.totalDiscountCents ||
            freshPlan.alreadyPaid.length !== authorizedPlan.alreadyPaid.length ||
            priorSignature(freshPlan.priorSettlements) !== priorSignature(decision.approvedPrior))
          throw new Error('Santander COR: títulos mudaram depois da conferência. Reinicie para evitar baixa incorreta.');
        diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_START', 'Usuário autorizou baixas e vínculo foi reconfirmado na grade.', {
          count: freshPlan.pending.length, totalCents: freshPlan.totalCents, paymentDate: report.paymentDate,
          manualCount: freshPlan.manualCount, manualCents: freshPlan.manualCents,
          priorSettlementCount: freshPlan.priorSettlements.length,
          totalFineCents: freshPlan.totalFineCents,
          totalDiscountCents: freshPlan.totalDiscountCents,
          bank: '033', reason: 'DEBITO CC'
        });
        if (!backgroundProtectionActive) { await startBackgroundProtection(); ownProtection = true; }
        try {
          const result = await api.runIssSettlementBatch(freshPlan.pending, {
            signal, confirm: () => true, allowPreviouslySettled: true,
            expectedPaymentDate: report.paymentDate,
            onProgress: (record, done, total) => {
              setStatus('SANTANDER COR — baixando título ' + (done + 1) + '/' + total + ': ' + record.title + '...');
              diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_ITEM_START', 'Iniciando baixa após conciliação Santander.', {
                identity: record.identity, bankRow: record.santanderPayment ? record.santanderPayment.rowNumber : null, manualOverride: record.manualOverride === true,
                previousSettlementDate: record.previousSettlementDate || null,
                adjustment: record.manualAdjustment || null,
                valueCents: record.titleValueCents, paymentDate: report.paymentDate, done, total
              });
            },
            settle: async (record) => {
              const done = await api.settleIssRecordInProtheus(document, record, {
                signal, expectedPaymentDate: report.paymentDate,
                admGridSelection: isAdmin,
                allowPreviouslySettled: true,
                allowSettlementAdjustments: true,
                onTrustedClick: actions.click,
                onTrustedHover: actions.hover,
                onTrustedText: actions.text,
                onTrustedKey: actions.key,
                onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
                onStatus: setStatus,
                onApprove: async (_selected, form) => {
                  const adjustment = record.manualAdjustment;
                  if (record.manualOverride !== true ||
                      (record.allowPriorSettlement !== true && !adjustment)) return true;
                  diagnosticLogger.log(adjustment ? 'SANTANDER_COR_ADJUSTMENT_REVIEW' : 'SANTANDER_COR_PARTIAL_PAYMENT_REVIEW',
                    'Baixa manual com saldo, multa ou desconto: aguardando confirmação explícita antes de Salvar.', {
                      identity: record.identity, originalCents: record.titleValueCents,
                      paymentValueCents: form.paymentValueCents,
                      differenceCents: record.titleValueCents - form.paymentValueCents,
                      fineCents: form.fineCents, discountCents: form.discountCents,
                      previousSettlementDate: record.previousSettlementDate,
                      bankRow: record.santanderPayment ? record.santanderPayment.rowNumber : null
                    });
                  const accepted = await confirmSantanderCorPartialPayment(record, form, signal);
                  diagnosticLogger.log(adjustment ? 'SANTANDER_COR_ADJUSTMENT_DECISION' : 'SANTANDER_COR_PARTIAL_PAYMENT_DECISION',
                    'Resposta à confirmação adicional do Valor Pago antes de Salvar.', {
                      identity: record.identity, paymentValueCents: form.paymentValueCents,
                      fineCents: form.fineCents, discountCents: form.discountCents, accepted
                    });
                  return accepted;
                }
              });
              if (done) {
                settledRecords.push(record);
                diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_ITEM_CONFIRMED',
                  'Baixa confirmada pela data do título no Protheus.', {
                    identity: record.identity, bankRow: record.santanderPayment ? record.santanderPayment.rowNumber : null, manualOverride: record.manualOverride === true,
                    valueCents: record.settledPaymentValueCents,
                    originalTitleCents: record.titleValueCents,
                    fineCents: record.settledFineCents || 0,
                    discountCents: record.settledDiscountCents || 0,
                    paymentDate: report.paymentDate
                  });
              }
              return done;
            }
          });
          diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_RESULT', 'Baixas individuais Santander concluídas e confirmadas.', {
            settledCount: result.settled.length,
            settledCents: settledRecords.reduce((acc, record) => acc + record.settledPaymentValueCents, 0),
            originalTitleCents: settledRecords.reduce((acc, record) => acc + record.titleValueCents, 0),
            alreadyPaidCount: authorizedPlan.alreadyPaid.length,
            manualCount: authorizedPlan.manualCount, manualCents: authorizedPlan.manualCents,
            paymentDate: report.paymentDate
          });
        } catch (error) {
          diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_INTERRUPTED',
            'Lote interrompido. Não repita sem verificar as baixas já efetuadas.', {
              confirmedCount: settledRecords.length,
              confirmedCents: settledRecords.reduce((acc, record) => acc + record.settledPaymentValueCents, 0),
              reason: String(error && error.message || error)
            });
          throw new Error('Santander COR: ' + settledRecords.length + ' baixa(s) confirmada(s). ' +
            'Interrompido: ' + String(error && error.message || error) +
            ' Confira os registros antes de executar novamente.');
        } finally {
          if (ownProtection) { await stopBackgroundProtection(); ownProtection = false; }
        }
      } else {
        diagnosticLogger.log('SANTANDER_COR_SETTLEMENT_CANCELLED',
          'Usuário cancelou ou ocultou a conferência; nenhuma baixa efetuada.');
      }
      const settledCents = settledRecords.reduce((acc, record) => acc + record.settledPaymentValueCents, 0);
      const detail = 'Santander '+company+' — ' + report.paymentDate + ': ' + settledRecords.length +
        ' baixa(s) confirmada(s) (' + formatSantanderMoney(settledCents) + '), ' +
        authorizedPlan.alreadyPaid.length + ' já baixado(s), ' + authorizedPlan.bankReviewCount +
        ' a conferir, ' + authorizedPlan.bankNotFoundCount + ' sem título.';
      // A etapa de recebimentos vem sempre após o Contas a Pagar.
      if (ownProtection) { await stopBackgroundProtection(); ownProtection=false; }
      const receiptDetail=await performReceivables();
      await diagnosticLogger.stopRun('concluída', {
        detail, bankDetail, receiptDetail, fileName: report.fileName, effectiveCount: report.effectiveCount,
        totalCents: report.totalCents, protheusRecordCount: records.length,
        settledCount: settledRecords.length, settledCents,
        manualCount: authorizedPlan.manualCount, manualCents: authorizedPlan.manualCents,
        protheusTotalCents: summary.totalTitleValueCents, correlation: correlation.summary, stepDelayMs
      });
      setStatus(detail + ' | ' + bankDetail + ' | ' + receiptDetail.detail);
      completedWithoutError = true;
      window.setTimeout(() => {
        item.textContent = original;
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
        closeMenu();
      }, 1800);
    } catch (error) {
      if (error && error.name === 'AbortError') {
        setDebugStatus('Conciliação Santander '+company+' cancelada pelo usuário.');
        await diagnosticLogger.stopRun('cancelada pelo usuário', { origin: runningAbortOrigin });
      } else {
        const message = String(error && error.message || 'Falha na Conciliação Santander '+company)
          .replace(/\bCOR\b/g,company).replace(/\bCorretora\b/g,isAdmin?'Administradora':'Corretora');
        item.textContent = message;
        setDebugStatus('ERRO: ' + message);
        diagnosticLogger.log('ERROR', 'Falha na Conciliação Santander '+company+'.', {
          message, stack: error && error.stack ? String(error.stack).slice(0, 4000) : ''
        });
        await diagnosticLogger.stopRun('erro', { message });
        item.style.color = '#a12622';
      }
      window.setTimeout(() => {
        item.textContent = original;
        item.style.color = '#1a1a1a';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
      }, 3000);
    } finally {
      if (ownProtection) try { await stopBackgroundProtection(); } catch (_) {}
      runningController = null;
      runningAbortOrigin = 'none';
      setCancelEnabled(false);
      // Retira o painel ao encerrar de verdade. Erros permanecem visíveis para debug.
      if (completedWithoutError) hideDebugPanel();
      // Cobre também os encerramentos normais sem arquivo de Pagamentos.
      window.setTimeout(() => {
        item.textContent=original; item.disabled=false;item.style.cursor='pointer';
        item.style.background='transparent';item.style.color='#1a1a1a';
        closeMenu();
      },2000);
    }
    return null;
  }

  function showIssCorretoraRunOptions() {
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-iss-corretora-options-modal');
      if (existing) existing.remove();

      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-iss-corretora-options-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647', background: 'rgba(15, 27, 34, .48)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', boxSizing: 'border-box'
      });

      const card = document.createElement('div');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'Opções do ISS Corretora');
      Object.assign(card.style, {
        width: 'min(500px, 94vw)', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif'
      });

      const title = document.createElement('div');
      title.textContent = 'Opções do ISS Corretora';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });
      const subtitle = document.createElement('div');
      subtitle.textContent = 'Escolha as tabelas e, se desejar, execute a baixa dos títulos pendentes.';
      Object.assign(subtitle.style, { marginTop: '5px', marginBottom: '14px', fontSize: '12px', color: '#617580' });

      const createOption = (text) => {
        const label = document.createElement('label');
        Object.assign(label.style, {
          display: 'flex', alignItems: 'center', gap: '9px', padding: '11px 12px', marginBottom: '8px',
          border: '1px solid #d8e1e6', borderRadius: '9px', background: '#f8fbfd',
          color: '#203844', fontSize: '13px', cursor: 'pointer', userSelect: 'none'
        });
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = false;
        checkbox.style.width = '17px';
        checkbox.style.height = '17px';
        checkbox.style.accentColor = '#0079b8';
        const optionText = document.createElement('span');
        optionText.textContent = text;
        label.appendChild(checkbox);
        label.appendChild(optionText);
        return { label, checkbox };
      };

      const guideOption = createOption('Mostrar conferência da guia ISS');
      guideOption.checkbox.checked = true;
      const protheusOption = createOption('Mostrar registros encontrados no Protheus');
      const settlementOption = createOption('Baixar em sequência todos os títulos SIM ainda pendentes (banco 033, motivo DÉBITO CC)');
      const pauseDateOption = createOption('Pausar no Vencto Real para eu informar a data manualmente');
      const afterFilterOption = createOption('Começar após aplicação do filtro (filtro já aplicado no Protheus)');

      const syncPauseDateAvailability = () => {
        const disabled = afterFilterOption.checkbox.checked === true;
        pauseDateOption.checkbox.disabled = disabled;
        if (disabled) pauseDateOption.checkbox.checked = false;
        pauseDateOption.label.style.opacity = disabled ? '.55' : '1';
        pauseDateOption.label.style.cursor = disabled ? 'default' : 'pointer';
      };
      afterFilterOption.checkbox.addEventListener('change', syncPauseDateAvailability);
      syncPauseDateAvailability();

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' });
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = 'Cancelar';
      const start = document.createElement('button');
      start.type = 'button';
      start.textContent = 'Iniciar';
      for (const button of [cancel, start]) {
        Object.assign(button.style, {
          minWidth: '86px', height: '36px', padding: '0 14px', borderRadius: '8px',
          fontFamily: 'Arial, sans-serif', fontSize: '12px', fontWeight: '700', cursor: 'pointer'
        });
      }
      Object.assign(cancel.style, { border: '1px solid #cbd6dc', background: '#fff', color: '#304650' });
      Object.assign(start.style, { border: '1px solid #0079b8', background: '#0079b8', color: '#fff' });
      actions.appendChild(cancel);
      actions.appendChild(start);

      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(guideOption.label);
      card.appendChild(protheusOption.label);
      card.appendChild(settlementOption.label);
      card.appendChild(pauseDateOption.label);
      card.appendChild(afterFilterOption.label);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      let finished = false;
      const finish = (value) => {
        if (finished) return;
        finished = true;
        if (backdrop.isConnected) backdrop.remove();
        resolve(value);
      };
      cancel.addEventListener('click', () => finish(null));
      start.addEventListener('click', () => finish({
        showGuideConference: guideOption.checkbox.checked === true,
        showProtheusRecords: protheusOption.checkbox.checked === true,
        settleAllRecords: settlementOption.checkbox.checked === true,
        pauseAtDueDate: pauseDateOption.checkbox.checked === true,
        startAfterFilter: afterFilterOption.checkbox.checked === true
      }));
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(null); });
      try { start.focus(); } catch (_) {}
    });
  }

  function showIssCorretoraManualDatePause(data, signal) {
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-iss-corretora-date-pause');
      if (existing) existing.remove();

      const panel = document.createElement('div');
      panel.id = 'positiva-iss-corretora-date-pause';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'ISS Corretora – Pausa no Vencto Real');
      Object.assign(panel.style, {
        position: 'fixed', right: '24px', top: '86px', zIndex: '2147483647',
        width: 'min(350px, calc(100vw - 48px))', padding: '15px 16px', boxSizing: 'border-box',
        background: '#fff', border: '1px solid #cbd8df', borderRadius: '12px',
        boxShadow: '0 16px 48px rgba(0,0,0,.28)', fontFamily: 'Arial, sans-serif', color: '#203844'
      });

      const title = document.createElement('div');
      title.textContent = 'Rotina pausada no Vencto Real';
      Object.assign(title.style, { fontSize: '15px', fontWeight: '700', color: '#173847' });

      const text = document.createElement('div');
      text.textContent = 'Digite a data desejada diretamente no campo Vencto Real do Protheus e depois clique em Continuar.';
      Object.assign(text.style, { marginTop: '7px', fontSize: '12px', lineHeight: '1.45', color: '#536b77' });

      const suggested = document.createElement('div');
      suggested.textContent = 'Data automática seria: ' + String(data && data.suggestedValue || '');
      Object.assign(suggested.style, { marginTop: '8px', fontSize: '11px', color: '#7a8d96' });

      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Continuar';
      Object.assign(button.style, {
        display: 'block', marginLeft: 'auto', marginTop: '13px', minWidth: '100px', height: '36px',
        padding: '0 16px', border: '1px solid #0079b8', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });

      panel.appendChild(title);
      panel.appendChild(text);
      panel.appendChild(suggested);
      panel.appendChild(button);
      document.body.appendChild(panel);

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', finish);
        if (panel.isConnected) panel.remove();
        resolve();
      };
      button.addEventListener('click', finish);
      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) finish();
        else signal.addEventListener('abort', finish, { once: true });
      }
    });
  }

  function showIssCorretoraConference(data, signal) {
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-iss-corretora-conference-modal');
      if (existing) existing.remove();

      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-iss-corretora-conference-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647',
        background: 'rgba(15, 27, 34, .48)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px', boxSizing: 'border-box'
      });

      const card = document.createElement('div');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'ISS Corretora – Conferência da guia');
      Object.assign(card.style, {
        width: 'min(1320px, 96vw)', maxHeight: '90vh', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });

      const title = document.createElement('div');
      title.textContent = 'ISS Corretora – Conferência da guia';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });

      const fieldsRow = document.createElement('div');
      Object.assign(fieldsRow.style, {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: '8px', width: '100%', minWidth: '0'
      });

      const fields = api.getIssCorretoraConferenceFields(data);
      fields.forEach((field) => {
        const fieldBox = document.createElement('div');
        Object.assign(fieldBox.style, {
          minWidth: '0', display: 'flex', alignItems: 'baseline', gap: '6px',
          padding: '9px 10px', border: '1px solid #d8e1e6', borderRadius: '9px',
          background: '#f8fbfd', boxSizing: 'border-box', whiteSpace: 'normal', overflow: 'hidden'
        });

        const label = document.createElement('span');
        label.textContent = field.label + ':';
        Object.assign(label.style, {
          flex: '0 0 auto', fontSize: '11px', fontWeight: '700', color: '#617580', userSelect: 'text'
        });

        const value = document.createElement('span');
        value.textContent = field.value;
        value.title = field.value;
        Object.assign(value.style, {
          minWidth: '0', fontSize: '13px', fontWeight: '600', color: '#17313f', userSelect: 'text', cursor: 'text',
          overflowWrap: 'anywhere', lineHeight: '1.25'
        });

        fieldBox.appendChild(label);
        fieldBox.appendChild(value);
        fieldsRow.appendChild(fieldBox);
      });

      const records = data && data.csvAnalysis && Array.isArray(data.csvAnalysis.records) ? data.csvAnalysis.records : [];
      const details = document.createElement('details');
      details.open = true;
      Object.assign(details.style, {
        border: '1px solid #d8e1e6', borderRadius: '9px', background: '#fbfdfe', overflow: 'hidden'
      });

      const summary = document.createElement('summary');
      summary.textContent = 'Registros encontrados (' + String(records.length) + ')';
      Object.assign(summary.style, {
        padding: '10px 12px', cursor: 'pointer', fontSize: '13px', fontWeight: '700', color: '#244654', userSelect: 'none'
      });
      details.appendChild(summary);

      if (records.length > 0) {
        const tableWrap = document.createElement('div');
        Object.assign(tableWrap.style, { maxHeight: '380px', overflow: 'auto', borderTop: '1px solid #e3eaee' });
        const table = document.createElement('table');
        Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: '#17313f' });

        const thead = document.createElement('thead');
        const headerRow = document.createElement('tr');
        ['Origem', 'NFS-e', 'Nº da guia', 'Código serviço', 'ISS devido'].forEach((text) => {
          const th = document.createElement('th');
          th.textContent = text;
          Object.assign(th.style, {
            position: 'sticky', top: '0', zIndex: '1', background: '#edf4f7', padding: '8px 10px',
            borderBottom: '1px solid #d8e1e6', textAlign: text === 'ISS devido' ? 'right' : 'left',
            fontWeight: '700', whiteSpace: 'nowrap', userSelect: 'text'
          });
          headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        const formatCents = (cents) => {
          const value = Math.max(0, Math.trunc(Number(cents) || 0));
          const integer = String(Math.floor(value / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          return 'R$ ' + integer + ',' + String(value % 100).padStart(2, '0');
        };
        records.forEach((record, index) => {
          const tr = document.createElement('tr');
          if (index % 2 === 1) tr.style.background = '#f8fbfd';
          const values = [record.sourceType, record.nfseNumber, record.guideNumber, record.serviceCode, formatCents(record.issDueCents)];
          values.forEach((text, columnIndex) => {
            const td = document.createElement('td');
            td.textContent = String(text == null ? '' : text);
            Object.assign(td.style, {
              padding: '7px 10px', borderBottom: '1px solid #edf1f3', whiteSpace: 'nowrap',
              textAlign: columnIndex === 4 ? 'right' : 'left', userSelect: 'text', cursor: 'text'
            });
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        tableWrap.appendChild(table);
        details.appendChild(tableWrap);
      }

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end' });
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Continuar';
      Object.assign(close.style, {
        minWidth: '92px', height: '36px', border: '1px solid #0079b8', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });

      actions.appendChild(close);
      card.appendChild(title);
      card.appendChild(fieldsRow);
      card.appendChild(details);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', finish);
        if (backdrop.isConnected) backdrop.remove();
        resolve();
      };
      close.addEventListener('click', finish);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(); });
      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) finish();
        else signal.addEventListener('abort', finish, { once: true });
      }
      try { close.focus(); } catch (_) {}
    });
  }

  function showIssProtheusResults(data, signal) {
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-iss-protheus-results-modal');
      if (existing) existing.remove();

      const records = data && Array.isArray(data.records) ? data.records : [];
      const summaryData = data && data.summary ? data.summary : api.buildIssProtheusRecordsSummary(records);
      const reconciliation = data && data.reconciliation && data.reconciliation.summary
        ? data.reconciliation.summary
        : {
            matchedCount: 0, matchedValueCents: 0, exactMatchedCount: 0, oneCentMatchedCount: 0,
            notFoundCount: 0, notFoundValueCents: 0, unmatchedMunicipalCount: 0, unmatchedMunicipalValueCents: 0,
            guideTotalCents: 0, directSettlementValueCents: 0, subsetTargetCents: 0,
            subsetSelectedCount: 0, subsetSelectedValueCents: 0, subsetResidualCents: 0
          };
      const money = (cents) => {
        const value = Math.trunc(Number(cents) || 0);
        const absolute = Math.abs(value);
        const integer = String(Math.floor(absolute / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return (value < 0 ? '-R$ ' : 'R$ ') + integer + ',' + String(absolute % 100).padStart(2, '0');
      };

      const backdrop = document.createElement('div');
      backdrop.id = 'positiva-iss-protheus-results-modal';
      Object.assign(backdrop.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647', background: 'rgba(15, 27, 34, .48)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', boxSizing: 'border-box'
      });

      const card = document.createElement('div');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'ISS Corretora – Registros encontrados no Protheus');
      Object.assign(card.style, {
        width: 'min(1500px, 97vw)', maxHeight: '92vh', background: '#fff', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });

      const title = document.createElement('div');
      title.textContent = 'ISS Corretora – Registros encontrados no Protheus';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: '#173847' });

      const subtitle = document.createElement('div');
      subtitle.textContent = 'Filtro aplicado e grade carregada. Confira o resumo e os títulos antes de continuar.';
      Object.assign(subtitle.style, { fontSize: '12px', color: '#617580', marginTop: '-5px' });

      const fieldsRow = document.createElement('div');
      Object.assign(fieldsRow.style, {
        display: 'flex', flexDirection: 'column', gap: '8px', width: '100%'
      });
      const summarySections = api.buildIssProtheusSummarySections(summaryData, reconciliation);
      const settlementTones = {
        blue: ['#eef7ff', '#1681c4'], green: ['#eef9f2', '#24854d'], amber: ['#fff8e8', '#c88612'],
        purple: ['#f5efff', '#7b4bc4'], slate: ['#f2f6f8', '#627985']
      };
      summarySections.forEach((sectionData) => {
        const section = document.createElement('section');
        section.setAttribute('data-summary-section', sectionData.id);
        Object.assign(section.style, {
          border: '1px solid #d8e1e6', borderRadius: '9px', background: '#f8fbfd', padding: '8px 10px', boxSizing: 'border-box'
        });
        const sectionTitle = document.createElement('div');
        sectionTitle.textContent = sectionData.title;
        Object.assign(sectionTitle.style, {
          color: '#506975', fontSize: '10px', fontWeight: '700', letterSpacing: '.35px',
          textTransform: 'uppercase', marginBottom: '6px'
        });
        const sectionGrid = document.createElement('div');
        const minimumWidth = sectionData.id === 'settlement' ? '170px' : (sectionData.id === 'conference' ? '190px' : '130px');
        Object.assign(sectionGrid.style, {
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(' + minimumWidth + ', 1fr))', gap: '6px'
        });
        sectionData.items.forEach((item) => {
          const box = document.createElement('div');
          const tone = settlementTones[item.tone] || ['transparent', '#c7d4da'];
          Object.assign(box.style, {
            minWidth: '0', padding: sectionData.id === 'settlement' ? '7px 10px' : '5px 9px',
            borderLeft: (sectionData.id === 'settlement' ? '4px' : '1px') + ' solid ' + tone[1],
            borderRadius: '6px', background: sectionData.id === 'settlement' ? tone[0] : 'transparent', boxSizing: 'border-box'
          });
          const label = document.createElement('div');
          label.textContent = String(item.label);
          Object.assign(label.style, { fontSize: '10.5px', fontWeight: '700', color: '#617580', marginBottom: '3px' });
          const value = document.createElement('div');
          const hasCents = Object.prototype.hasOwnProperty.call(item, 'valueCents');
          value.textContent = hasCents ? money(item.valueCents) : String(item.value == null ? '—' : item.value);
          Object.assign(value.style, {
            fontSize: sectionData.id === 'settlement' ? '16px' : '14px', fontWeight: '700', color: '#17313f',
            whiteSpace: 'normal', overflowWrap: 'break-word', lineHeight: '1.2'
          });
          box.appendChild(label);
          box.appendChild(value);
          if (item.detail || Object.prototype.hasOwnProperty.call(item, 'detailCents')) {
            const detail = document.createElement('div');
            detail.textContent = item.detail || money(item.detailCents);
            Object.assign(detail.style, { fontSize: '11px', color: '#617580', marginTop: '3px', whiteSpace: 'normal' });
            box.appendChild(detail);
          }
          sectionGrid.appendChild(box);
        });
        section.appendChild(sectionTitle);
        section.appendChild(sectionGrid);
        fieldsRow.appendChild(section);
      });

      const tableWrap = document.createElement('div');
      Object.assign(tableWrap.style, {
        minHeight: '180px', maxHeight: '520px', overflow: 'auto', border: '1px solid #d8e1e6', borderRadius: '9px'
      });
      const table = document.createElement('table');
      Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: '#17313f' });
      const columns = [
        ['Prefixo', 'prefix'], ['No. Título', 'title'], ['Parcela', 'installment'], ['Tipo', 'type'],
        ['Fornecedor', 'supplier'], ['Loja', 'store'], ['Nome fornecedor', 'supplierName'], ['Natureza', 'nature'],
        ['DT Emissão', 'issueDate'], ['Vencto real', 'actualDueDate'], ['Vlr. título', 'titleValueCents'],
        ['Valor Prefeitura', 'municipalIssDueCents'], ['Diferença', 'municipalDifferenceCents'],
        ['NFS-e Prefeitura', 'municipalNfseNumber'],
        ['Situação Prefeitura', 'municipalMatchStatus'], ['Dar baixa', 'shouldSettle']
      ];
      const thead = document.createElement('thead');
      const headerRow = document.createElement('tr');
      columns.forEach(([labelText], index) => {
        const th = document.createElement('th');
        th.textContent = labelText;
        Object.assign(th.style, {
          position: 'sticky', top: '0', zIndex: '1', background: '#edf4f7', padding: '8px 10px',
          borderBottom: '1px solid #d8e1e6', textAlign: index === columns.length - 1 ? 'right' : 'left',
          fontWeight: '700', whiteSpace: 'nowrap', userSelect: 'text'
        });
        headerRow.appendChild(th);
      });
      thead.appendChild(headerRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      const matchStatusText = (record) => {
        if (record.settlementSource === 'subset') return 'Selecionado por subconjunto';
        if (record.municipalMatchKind === 'one-cent') return 'Encontrado (diferença de 1 centavo)';
        if (record.municipalMatchKind === 'exact') return 'Encontrado (exato)';
        if (record.municipalMatchStatus === 'not-found') return 'Não encontrado';
        return 'Não se aplica';
      };
      records.forEach((record, rowIndex) => {
        const tr = document.createElement('tr');
        if (record.settlementSource === 'subset') tr.style.background = '#f3e8ff';
        else if (record.municipalMatchKind === 'one-cent') tr.style.background = '#eaf4ff';
        else if (record.municipalMatchStatus === 'matched') tr.style.background = '#eaf7ee';
        else if (record.municipalMatchStatus === 'not-found') tr.style.background = '#fff5e8';
        else if (rowIndex % 2 === 1) tr.style.background = '#f8fbfd';
        columns.forEach(([, key], columnIndex) => {
          const td = document.createElement('td');
          if (key === 'titleValueCents') td.textContent = money(record[key]);
          else if (key === 'municipalIssDueCents') td.textContent = record.municipalMatchStatus === 'matched' ? money(record[key]) : '—';
          else if (key === 'municipalDifferenceCents') td.textContent = record.municipalMatchStatus === 'matched' ? money(record[key]) : '—';
          else if (key === 'municipalMatchStatus') td.textContent = matchStatusText(record);
          else if (key === 'shouldSettle') td.textContent = record.municipalMatchStatus === 'not-applicable' ? '—' :
            (record[key] === true ? (/^\d{2}\/\d{2}\/\d{4}$/.test(String(record.settlementDate || '').trim()) ? 'JÁ BAIXADO' : 'SIM') : 'NÃO');
          else td.textContent = String(record[key] == null || record[key] === '' ? '—' : record[key]);
          Object.assign(td.style, {
            padding: '7px 10px', borderBottom: '1px solid #edf1f3', whiteSpace: 'nowrap',
            textAlign: key === 'titleValueCents' || key === 'municipalIssDueCents' || key === 'municipalDifferenceCents' ? 'right' : 'left',
            userSelect: 'text', cursor: 'text'
          });
          if (key === 'shouldSettle') {
            td.style.fontWeight = '700';
            td.style.color = record.municipalMatchStatus === 'not-applicable' ? '#617580' : (record[key] === true ? '#19743b' : '#7a4d17');
          }
          if (key === 'municipalDifferenceCents' && record.municipalMatchKind === 'one-cent') {
            td.style.fontWeight = '700';
            td.style.color = '#005f9e';
          }
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tableWrap.appendChild(table);

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end' });
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Continuar';
      Object.assign(close.style, {
        minWidth: '92px', height: '36px', border: '1px solid #0079b8', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });
      actions.appendChild(close);
      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(fieldsRow);
      card.appendChild(tableWrap);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', finish);
        if (backdrop.isConnected) backdrop.remove();
        resolve();
      };
      close.addEventListener('click', finish);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(); });
      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) finish();
        else signal.addEventListener('abort', finish, { once: true });
      }
      try { close.focus(); } catch (_) {}
    });
  }

  async function callMonthlyStatementNative(action,environment,month,printer) {
    return new Promise((resolve,reject)=>{
      try{
        chrome.runtime.sendMessage({type:'pos-protheus-monthly-extract-native',
          action,environment,month,printer},result=>{
          const e=chrome.runtime.lastError;
          if(e){reject(new Error('Extrato mensal: helper nativo indisponivel: '+e.message));return;}
          if(!result||result.ok!==true){reject(new Error(String(result&&result.error||'Falha no helper de extratos.')));return;}
          resolve(result);
        });
      }catch(error){reject(error);}
    });
  }

  async function runMonthlyBankStatementRoutine(item,routine) {
    if(runningController){setDebugStatus('Outra rotina esta em execucao.');return;}
    try {
      if(chrome.runtime.getManifest().version!==EXTENSION_VERSION)throw new Error('Versao divergente');
    } catch (_) {
      setDebugStatus('Recarregue a extensao em edge://extensions e abra o Protheus novamente.');showDebugPanel();return;
    }
    const original=routine.label;
    const env=protheusEnvironment;
    const expectedHost=env==='corretora'?'erp-corretora.positiva.com.br':'erp.positiva.com.br';
    if(!['corretora','administradora'].includes(env)||window.location.hostname!==expectedHost){
      setDebugStatus('Extrato mensal: ambiente ADM/COR nao confirmado.');showDebugPanel();return;
    }
    const reference=new Date();
    const expected=api.getMonthlyStatementPreviousPeriod(reference,env);
    runningAbortOrigin='none';runningController=new AbortController();setCancelEnabled(true);
    item.disabled=true;item.style.cursor='default';item.style.background='#eef6fb';
    showDebugPanel();
    let ownProtection=false,completed=false;
    await diagnosticLogger.startRun({
      version:EXTENSION_VERSION,visibility:document.visibilityState,focus:document.hasFocus(),
      userAgent:String(navigator.userAgent||''),extra:{href:String(window.location.href||''),
        routine:'extrato-bancario-mensal',environment:env,stage:'prepare-confirm-print-and-save',
        competence:expected.month,from:expected.from,to:expected.to,printRequested:true}
    });
    const status=(message)=>{item.textContent=message;setDebugStatus(message);
      diagnosticLogger.log('STATUS',message,runtimeState());};
    try{
      status('EXTRATO MENSAL — '+expected.month+' | conferindo pasta de destino...');
      const target=await callMonthlyStatementNative('prepare',env,expected.month);
      diagnosticLogger.log('EXTRATO_MENSAL_PASTA','Pasta do periodo preparada.',{directory:target.directory,fileName:target.fileName});
      await startBackgroundProtection();ownProtection=true;
      const actions=makeSantanderCorActions(220,runningController.signal);
      const result=await api.prepareMonthlyBankStatementParameters(document,env,{
        signal:runningController.signal,referenceDate:reference,
        onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,
        onStatus:status,onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      const printed=await api.confirmAndPrintMonthlyBankStatement(document,env,{
        signal:runningController.signal,referenceDate:reference,prepared:result,
        onTrustedClick:actions.click,onTrustedText:actions.text,onTrustedKey:actions.key,onStatus:status,
        onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
      });
      let nativeSaveTask=null,saved=null;
      // O painel de debug fica sobre a regiao inferior direita (Imprimir).
      // Ocultar apenas durante a etapa final, sem relaxar o hit-test do CDP.
      const previousDebugDisplay=debugPanel.style.display;
      debugPanel.style.display='none';
      try {
      await api.finalizeMonthlyStatementPrintDialog(document,env,{
        signal:runningController.signal,printed,onTrustedClick:actions.click,onStatus:status,
        onLog:(category,message,data)=>diagnosticLogger.log(category,message,data),
        onBeforeFinalPrint:async(printer)=>{
          status('EXTRATO MENSAL — preparando salvamento automático...');
          // O helper monitora o dialogo de PDF do Windows ou Edge.
          nativeSaveTask=callMonthlyStatementNative('save',env,expected.month,printer)
            .then(result=>({ok:true,result}),error=>({ok:false,error}));
          // Dar ao observador a oportunidade de iniciar antes de abrir o dialogo.
          const early=await Promise.race([nativeSaveTask,new Promise(resolve=>setTimeout(()=>resolve(null),650))]);
          if(early)throw early.ok?new Error('Extrato mensal: salvamento inesperado antes do clique.'):early.error;
        }
      });
      if(!nativeSaveTask)throw new Error('Extrato mensal: salvamento nativo nao foi iniciado.');
      status('EXTRATO MENSAL — salvando PDF em '+target.fileName+'...');
      const completion=await nativeSaveTask;
      if(!completion.ok)throw completion.error;
      saved=completion.result;
      } finally { debugPanel.style.display=previousDebugDisplay; }
      diagnosticLogger.log('EXTRATO_MENSAL_PDF','PDF salvo e validado.',{path:saved.path,size:saved.size});
      await diagnosticLogger.stopRun('concluida',{...printed,path:saved.path,size:saved.size});
      status('PDF salvo: '+saved.path);
      completed=true;
    }catch(error){
      if(runningController.signal.aborted){
        status('Extrato mensal: rotina interrompida.');
        await diagnosticLogger.stopRun('interrompida',{reason:runningAbortOrigin});
      }else{
        const message=String(error&&error.message||error);
        status('ERRO: '+message);
        diagnosticLogger.log('ERROR','Falha ao preparar o extrato mensal.',{message,stack:String(error&&error.stack||'').slice(0,3500)});
        await diagnosticLogger.stopRun('erro',{message});
      }
    }finally{
      if(ownProtection)try{await stopBackgroundProtection();}catch(_){}
      runningController=null;runningAbortOrigin='none';setCancelEnabled(false);
      item.textContent=original;item.disabled=false;item.style.cursor='pointer';
      item.style.background='transparent';
      closeMenu();
      // Manter debug apenas se erro; no sucesso o comando de impressao ja foi enviado.
      if(completed)hideDebugPanel();
    }
  }

  async function runIssCorretoraRoutine(item, routine, runOptions) {
    const displayOptions = api.getIssRunDisplayOptions(runOptions);
    const original = routine.label;
    let keepDebugOpenForRecorder = false;
    item.disabled = true;
    item.style.cursor = 'default';
    item.style.background = '#eef6fb';
    showDebugPanel();
    runningAbortOrigin = 'none';
    runningController = new AbortController();
    setCancelEnabled(true);

    await diagnosticLogger.startRun({
      version: EXTENSION_VERSION,
      visibility: document.visibilityState,
      focus: (() => { try { return document.hasFocus(); } catch (_) { return false; } })(),
      userAgent: String((window.navigator && window.navigator.userAgent) || ''),
      extra: {
        href: String((window.location && window.location.href) || ''), trigger: 'menu', routine: 'iss-corretora',
        stage: 'pdf-identification', showGuideConference: displayOptions.showGuideConference,
        showProtheusRecords: displayOptions.showProtheusRecords,
        startAfterFilter: displayOptions.startAfterFilter,
        settleAllRecords: displayOptions.settleAllRecords,
        pauseAtDueDate: displayOptions.pauseAtDueDate
      }
    });

    try {
      const searching = 'ISS CORRETORA — procurando guia DAMSP...';
      item.textContent = searching;
      setDebugStatus(searching);
      diagnosticLogger.log('STATUS', searching, runtimeState());

      const rawSource = await readIssCorretoraPdf('');
      if (runningController.signal.aborted) throw api.makeAbortError();
      const competence = api.getIssCorretoraCompetenceFromFileName(rawSource.pdfName || '');
      if (rawSource.period && String(rawSource.period) !== competence.period) {
        throw new Error('ISS Corretora: a competência retornada pelo helper diverge do nome do PDF.');
      }

      const extracted = await api.extractIssGuideFromPdfBase64(rawSource.pdfBase64 || '');
      if (runningController.signal.aborted) throw api.makeAbortError();
      diagnosticLogger.log('ISS_CORRETORA_PDF_READY', 'PDF do ISS Corretora identificado; número e total pago da guia extraídos.', {
        pdfName: rawSource.pdfName || '',
        pdfPath: rawSource.pdfPath || '',
        period: competence.period,
        competence: competence.competenceText,
        guideNumber: extracted.guideNumber,
        guideTotalCents: extracted.guideTotalCents,
        extractionMethod: extracted.method || '',
        barcodeDigits: extracted.barcodeDigits || ''
      });

      const csvSourceResponse = await readIssCorretoraCsvSources(competence.period);
      if (runningController.signal.aborted) throw api.makeAbortError();
      if (csvSourceResponse.period && String(csvSourceResponse.period) !== competence.period) {
        throw new Error('ISS Corretora: a competência retornada para os CSVs diverge do PDF.');
      }
      const csvSources = Array.isArray(csvSourceResponse.csvSources) ? csvSourceResponse.csvSources : [];
      if (csvSources.length !== 2) throw new Error('ISS Corretora: o helper deve retornar exatamente os dois CSVs da competência.');
      csvSources.forEach((source) => {
        const fileName = String(source && source.fileName || '');
        if (api.getIssCorretoraCsvFilePeriod(fileName) !== competence.period) {
          throw new Error('ISS Corretora: o CSV ' + fileName + ' não pertence à competência ' + competence.period + '.');
        }
      });
      const csvAnalysis = api.analyzeIssCorretoraCsvSources(csvSources, extracted.guideNumber);
      const detail = 'ISS Corretora — Competência: ' + competence.competenceText + ' — Nº da guia: ' + extracted.guideNumber +
        ' — Total pago: R$ ' + (extracted.guideTotalCents / 100).toFixed(2).replace('.', ',') + ' — Registros CSV: ' + csvAnalysis.records.length;
      diagnosticLogger.log('ISS_CORRETORA_CSV_READY', 'CSVs do ISS Corretora analisados e filtrados pela guia.', {
        period: competence.period,
        guideNumber: extracted.guideNumber,
        recordCount: csvAnalysis.records.length,
        totalIssDueCents: csvAnalysis.totalIssDueCents,
        sources: csvAnalysis.sources
      });

      if (displayOptions.showGuideConference) {
        item.textContent = 'ISS CORRETORA — conferência da guia pronta';
        setDebugStatus(detail);
        await showIssCorretoraConference({
          competenceText: competence.competenceText,
          guideNumber: extracted.guideNumber,
          guideTotalCents: extracted.guideTotalCents,
          pdfName: rawSource.pdfName || '',
          csvAnalysis
        }, runningController.signal);
        if (runningController.signal.aborted) throw api.makeAbortError();
      } else {
        diagnosticLogger.log('ISS_CORRETORA_GUIDE_CONFERENCE_SKIPPED', 'Tabela de conferência da guia não exibida por opção do usuário.', {});
      }

      let ownBackgroundProtection = false;
      let protheusResult = null;
      try {
        if (displayOptions.startAfterFilter) api.assertIssGridUnblocked(document);
        if (!backgroundProtectionActive) {
          await startBackgroundProtection();
          ownBackgroundProtection = true;
        }

        const currentMonthDayTen = api.formatIssDayTenOfCurrentMonth(new Date());
        const filterRules = [
          { field: 'Natureza', operator: 'Igual a', value: '20505' },
          { field: 'Vencto Real', operator: 'Igual a', value: currentMonthDayTen, valueType: 'date' }
        ];
        if (displayOptions.startAfterFilter) {
          if (!api.getIssCorretoraAccountsPayableReadiness(document).ready ||
              !api.findIssFilterBanner(document) || !api.isIssGridFilteredByRules(document, filterRules)) {
            throw new Error('ISS Corretora: abra Contas a Pagar e aplique antes o filtro Natureza 20505 e Vencto Real ' + currentMonthDayTen + '.');
          }
          diagnosticLogger.log('ISS_CORRETORA_PREAPPLIED_FILTER_READY', 'Filtro já aplicado: banner e linhas visíveis conferidos; Prefeitura já foi analisada.', {
            rules: filterRules
          });
        } else {
          const navigation = await api.runIssCorretoraAccountsPayableNavigation(document, {
            signal: runningController.signal,
            stepDelayMs: 200,
            onTrustedClick: (target) => sendTrustedClick(target, { issGuard: true }),
            onStatus: (status) => {
              item.textContent = status;
              setDebugStatus(status);
              diagnosticLogger.log('STATUS', status, runtimeState());
            },
            onLog: (category, message, data) => diagnosticLogger.log(category, message, data)
          });
          diagnosticLogger.log('ISS_CORRETORA_NAV_CLICKED', 'Clique de navegação em Funcoes Ctas a Pag concluído; a prontidão da tela será validada em seguida.', navigation);

          const dynamicFilter = await api.runIssCorretoraDynamicFilter(document, {
            signal: runningController.signal,
            filterName: 'AUTO ISS ' + competence.period + ' ' + String(Date.now()).slice(-6),
            rules: filterRules,
            onTrustedClick: (target) => sendTrustedClick(target, { issGuard: true }),
            onTrustedText: sendTrustedText,
            onTrustedKey: sendTrustedKey,
            onManualDatePause: displayOptions.pauseAtDueDate
              ? (data) => showIssCorretoraManualDatePause(data, runningController.signal)
              : null,
            onStatus: (status) => {
              item.textContent = status;
              setDebugStatus(status);
              diagnosticLogger.log('STATUS', status, runtimeState());
            },
            onLog: (category, message, data) => diagnosticLogger.log(category, message, data)
          });
          diagnosticLogger.log('ISS_CORRETORA_DYNAMIC_FILTER_READY', 'Filtro do ISS Corretora foi criado do zero pelo código e aplicado.', dynamicFilter);
        }

        const collecting = 'ISS CORRETORA — coletando registros encontrados no Protheus...';
        item.textContent = collecting;
        setDebugStatus(collecting);
        diagnosticLogger.log('STATUS', collecting, runtimeState());
        const protheusRecords = await api.collectIssProtheusGridRecords(document, {
          signal: runningController.signal,
          onTrustedClick: (target) => sendTrustedClick(target, { issGuard: true })
        });
        if (displayOptions.startAfterFilter) api.assertIssPreappliedFilter(protheusRecords, filterRules);
        const protheusSummary = api.buildIssProtheusRecordsSummary(protheusRecords);
        const directReconciliation = api.reconcileIssMunicipalWithProtheus(csvAnalysis.records, protheusRecords);
        const subsetStatus = 'ISS CORRETORA — calculando a melhor combinação dos títulos restantes...';
        item.textContent = subsetStatus;
        setDebugStatus(subsetStatus);
        diagnosticLogger.log('STATUS', subsetStatus, runtimeState());
        const reconciliation = await api.applyIssSubsetSelection(
          directReconciliation,
          extracted.guideTotalCents,
          { signal: runningController.signal }
        );
        protheusResult = { records: reconciliation.records, summary: protheusSummary, reconciliation };
        diagnosticLogger.log('ISS_CORRETORA_PROTHEUS_RECORDS_READY', 'Registros filtrados do Protheus foram coletados e resumidos.', {
          recordCount: protheusSummary.recordCount,
          totalTitleValueCents: protheusSummary.totalTitleValueCents,
          issCount: protheusSummary.issCount,
          txCount: protheusSummary.txCount,
          actualDueDate: protheusSummary.actualDueDate,
          nature: protheusSummary.nature
        });
        diagnosticLogger.log('ISS_CORRETORA_RECONCILIATION_READY', 'ISS da Prefeitura e títulos do Protheus comparados primeiro pelo valor exato e depois com tolerância máxima de um centavo.', {
          matchRule: 'exact-first-then-one-cent-one-to-one',
          matchedCount: reconciliation.summary.matchedCount,
          matchedValueCents: reconciliation.summary.matchedValueCents,
          exactMatchedCount: reconciliation.summary.exactMatchedCount,
          oneCentMatchedCount: reconciliation.summary.oneCentMatchedCount,
          notFoundCount: reconciliation.summary.notFoundCount,
          notFoundValueCents: reconciliation.summary.notFoundValueCents,
          notApplicableCount: reconciliation.summary.notApplicableCount,
          unmatchedMunicipalCount: reconciliation.summary.unmatchedMunicipalCount,
          unmatchedMunicipalValueCents: reconciliation.summary.unmatchedMunicipalValueCents
        });
        diagnosticLogger.log('ISS_CORRETORA_SUBSET_READY', 'Melhor combinação dos títulos restantes calculada sem ultrapassar o valor faltante da guia.', {
          guideTotalCents: reconciliation.summary.guideTotalCents,
          directSettlementValueCents: reconciliation.summary.directSettlementValueCents,
          alreadyPaidUnmatchedValueCents: reconciliation.summary.alreadyPaidUnmatchedValueCents,
          subsetTargetCents: reconciliation.summary.subsetTargetCents,
          subsetCandidateCount: reconciliation.summary.subsetCandidateCount,
          subsetSelectedCount: reconciliation.summary.subsetSelectedCount,
          subsetSelectedValueCents: reconciliation.summary.subsetSelectedValueCents,
          subsetResidualCents: reconciliation.summary.subsetResidualCents,
          totalSettlementValueCents: reconciliation.summary.totalSettlementValueCents
        });
        keepDebugOpenForRecorder = true;
        setDebugStatus('Filtro aplicado: ' + reconciliation.summary.matchedCount + ' correspondência(s) direta(s) e ' + reconciliation.summary.subsetSelectedCount + ' título(s) por subconjunto para baixa.');
      } finally {
        if (ownBackgroundProtection) {
          try { await stopBackgroundProtection(); } catch (_) {}
        }
      }

      if (!protheusResult) throw new Error('ISS Corretora: a conferência dos registros do Protheus não foi concluída.');
      if (displayOptions.showProtheusRecords) {
        item.textContent = 'ISS CORRETORA — registros do Protheus prontos';
        await showIssProtheusResults(protheusResult, runningController.signal);
      } else {
        diagnosticLogger.log('ISS_CORRETORA_PROTHEUS_RESULTS_SKIPPED', 'Tabela de registros do Protheus não exibida por opção do usuário.', {
          recordCount: protheusResult.summary.recordCount,
          totalTitleValueCents: protheusResult.summary.totalTitleValueCents
        });
      }
      api.throwIfAborted(runningController.signal);

      let batchResult = null;
      if (displayOptions.settleAllRecords) {
        const grid = api.findIssProtheusGrid(document);
        const headers = grid && grid.shadowRoot && Array.from(grid.shadowRoot.querySelectorAll('thead th'));
        if (!headers || !headers.some((th) => String(th.innerText || th.textContent || '').trim().toLowerCase() === 'dt baixa'))
          throw new Error('ISS Corretora: coluna DT Baixa não disponível para identificar títulos já baixados; lote bloqueado.');
        const plan = api.planIssSettlementBatch(protheusResult.records);
        diagnosticLogger.log('ISS_SETTLEMENT_BATCH_PLAN', 'Títulos SIM planejados; os já baixados foram separados antes de Salvar.', {
          pendingCount: plan.pending.length, alreadyPaidCount: plan.alreadyPaid.length, totalCents: plan.totalCents
        });
        item.textContent = 'ISS CORRETORA — conferindo e baixando títulos pendentes...';
        await startBackgroundProtection();
        try {
          batchResult = await api.runIssSettlementBatch(protheusResult.records, {
            signal: runningController.signal,
            confirm: (selection) => window.confirm(
              'CONFIRMAR BAIXA EM SEQUÊNCIA NO PROTHEUS?\n\n' +
              'Pendentes: ' + selection.pending.length + ' título(s) SIM\n' +
              'Já baixados (serão pulados): ' + selection.alreadyPaid.length + '\n' +
              'Total pendente: R$ ' + (selection.totalCents / 100).toFixed(2).replace('.', ',') + '\n' +
              'Banco: 033 | Motivo: DÉBITO CC\n\n' +
              'Cada título será conferido e salvo uma vez. A rotina parará se alguma baixa não for confirmada.'
            ),
            onProgress: (record, done, total) => {
              const status = 'ISS CORRETORA — baixando título ' + (done + 1) + '/' + total + ': ' + record.title + '...';
              item.textContent = status;
              setDebugStatus(status);
              diagnosticLogger.log('ISS_SETTLEMENT_ITEM_START', status, { identity: record.identity, done, total });
            },
            settle: async (record) => {
              const settled = await api.settleIssRecordInProtheus(document, record, {
                signal: runningController.signal,
                onTrustedClick: (target) => sendTrustedClick(target, { issGuard: true }),
                onTrustedHover: sendTrustedHover,
                onTrustedText: sendTrustedText,
                onTrustedKey: sendTrustedKey,
                onLog: (category, message, data) => diagnosticLogger.log(category, message, data),
                onStatus: (message) => setDebugStatus(message),
                onApprove: () => true
              });
              if (settled) diagnosticLogger.log('ISS_SETTLEMENT_ITEM_CONFIRMED', 'Baixa confirmada pela data do título na grade.', {
                identity: record.identity
              });
              return settled;
            }
          });
        } finally {
          await stopBackgroundProtection();
        }
        diagnosticLogger.log('ISS_SETTLEMENT_BATCH_RESULT', batchResult.cancelled ? 'Lote cancelado antes de Salvar.' : 'Baixas do lote confirmadas na grade.', {
          settledCount: batchResult.settled.length, alreadyPaidCount: batchResult.alreadyPaid.length, cancelled: batchResult.cancelled
        });
      }

      await diagnosticLogger.stopRun('concluída', {
        detail,
        period: competence.period,
        guideNumber: extracted.guideNumber,
        extractionMethod: extracted.method || '',
        recordCount: csvAnalysis.records.length,
        totalIssDueCents: csvAnalysis.totalIssDueCents,
        guideTotalCents: extracted.guideTotalCents,
        protheusRecordCount: protheusResult.summary.recordCount,
        protheusTotalTitleValueCents: protheusResult.summary.totalTitleValueCents,
        protheusIssCount: protheusResult.summary.issCount,
        protheusTxCount: protheusResult.summary.txCount,
        protheusMatchedIssCount: protheusResult.reconciliation.summary.matchedCount,
        protheusMatchedIssValueCents: protheusResult.reconciliation.summary.matchedValueCents,
        protheusExactMatchedIssCount: protheusResult.reconciliation.summary.exactMatchedCount,
        protheusOneCentMatchedIssCount: protheusResult.reconciliation.summary.oneCentMatchedCount,
        protheusSubsetTargetCents: protheusResult.reconciliation.summary.subsetTargetCents,
        protheusAlreadyPaidUnmatchedValueCents: protheusResult.reconciliation.summary.alreadyPaidUnmatchedValueCents,
        protheusSubsetSelectedCount: protheusResult.reconciliation.summary.subsetSelectedCount,
        protheusSubsetSelectedValueCents: protheusResult.reconciliation.summary.subsetSelectedValueCents,
        protheusSubsetResidualCents: protheusResult.reconciliation.summary.subsetResidualCents,
        protheusTotalSettlementValueCents: protheusResult.reconciliation.summary.totalSettlementValueCents,
        protheusUnmatchedIssCount: protheusResult.reconciliation.summary.notFoundCount,
        municipalUnmatchedCount: protheusResult.reconciliation.summary.unmatchedMunicipalCount,
        settlementConfirmedCount: batchResult ? batchResult.settled.length : 0,
        settlementAlreadyPaidCount: batchResult ? batchResult.alreadyPaid.length : 0,
        settlementBatchCancelled: !!(batchResult && batchResult.cancelled)
      });
      item.textContent = original;
      item.disabled = false;
      item.style.cursor = 'pointer';
      item.style.background = 'transparent';
      closeMenu();
    } catch (error) {
      if (error && error.name === 'AbortError') {
        item.textContent = original;
        item.style.color = '#1a1a1a';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
        const userCancelled = runningAbortOrigin === 'user-debug-x' || runningAbortOrigin === 'user-f11';
        if (userCancelled) {
          setDebugStatus('Rotina ISS Corretora cancelada pelo usuário.');
          await diagnosticLogger.stopRun('cancelada pelo usuário', { origin: runningAbortOrigin });
        } else {
          const internalReason = runningAbortOrigin === 'none' ? 'origem desconhecida' : runningAbortOrigin;
          setDebugStatus('Rotina ISS Corretora interrompida internamente: ' + internalReason + '.');
          diagnosticLogger.log('RUN_ABORT', 'ISS Corretora interrompida internamente.', { origin: internalReason });
          await diagnosticLogger.stopRun('interrompida internamente', { origin: internalReason });
        }
      } else {
        const message = String(error && error.message || 'Falha na rotina ISS Corretora');
        item.textContent = message;
        item.style.color = '#a12622';
        setDebugStatus('ERRO: ' + message);
        diagnosticLogger.log('ERROR', 'Falha na rotina ISS Corretora.', {
          message,
          stack: error && error.stack ? String(error.stack).slice(0, 4000) : ''
        });
        await diagnosticLogger.stopRun('erro', { message });
        window.setTimeout(() => {
          item.textContent = original;
          item.style.color = '#1a1a1a';
          item.disabled = false;
          item.style.cursor = 'pointer';
          item.style.background = 'transparent';
        }, 4500);
      }
    } finally {
      runningController = null;
      runningAbortOrigin = 'none';
      setCancelEnabled(false);
      if (!keepDebugOpenForRecorder) hideDebugPanel();
    }
  }

  menuRecorderButton = document.createElement('button');
  menuRecorderButton.type = 'button';
  menuRecorderButton.setAttribute('data-recorder-action', 'general-recorder');
  menuRecorderButton.textContent = '● Gravador Geral';
  menuRecorderButton.title = 'Grava um fluxo manual do Protheus para ajudar a criar automações futuras.';
  menuRecorderButton.classList.add('pos-ui-routine');
  Object.assign(menuRecorderButton.style, {
    display: 'block', width: '100%', padding: '10px 11px', marginBottom: '5px', border: '1px solid #c7dce8',
    borderRadius: '7px', background: '#f3f9fc', color: '#00659a', textAlign: 'left',
    fontFamily: 'Arial, sans-serif', fontSize: '13px', fontWeight: '700', cursor: 'pointer'
  });
  menuRecorderButton.addEventListener('click', (event) => {
    event.stopPropagation();
    showDebugPanel();
    if (!generalRecorderActive) debugRecorderButton.click();
    else setDebugStatus('GRAVAÇÃO ATIVA — use “Parar e baixar” no painel Debug quando terminar.');
  });
  list.appendChild(menuRecorderButton);

  for (const routine of routines) {
    const item = document.createElement('button');
    item.type = 'button';
    item.dataset.routineId = routine.id;
    item.textContent = routine.label;
    item.classList.add('pos-ui-routine');

    Object.assign(item.style, {
      display: 'block',
      width: '100%',
      padding: '10px 11px',
      border: '0',
      borderRadius: '7px',
      background: 'transparent',
      color: '#1a1a1a',
      textAlign: 'left',
      fontFamily: 'Arial, sans-serif',
      fontSize: '13px',
      cursor: 'pointer'
    });

    item.addEventListener('click', async () => {
      if (item.disabled) return;
      if (routine.id === 'soomar-despesas') {
        const runOptions = await showSoomarRunOptions('Soomar – Despesas');
        if (!runOptions) return;
        await runSoomarRoutine(item, routine, runOptions);
        return;
      }
      if (routine.id === 'reembolso-plano-jorge') {
        const runOptions = await showSoomarRunOptions('Reembolso Plano Jorge');
        if (!runOptions) return;
        await runJorgeReimbursementRoutine(item, routine, runOptions);
        return;
      }
      if (routine.id === 'extrato-bancario-mensal') {
        await runMonthlyBankStatementRoutine(item,routine);
        return;
      }
      if (routine.id === 'santander-adm') {
        const options=await showSantanderAdmRunOptions();
        if(options)await runSantanderAdmRoutine(item,routine,options);
        return;
      }
      if (routine.id === 'santander-cor') {
        const runOptions = await showSantanderCorRunOptions();
        if (!runOptions) return;
        await runSantanderCorRoutine(item, routine, runOptions);
        return;
      }
      if (routine.id === 'iss-corretora') {
        const runOptions = await showIssCorretoraRunOptions();
        if (!runOptions) return;
        await runIssCorretoraRoutine(item, routine, runOptions);
        return;
      }
      if (routine.id !== 'emissao-comissoes') return;

      const runOptions = await showCommissionRunOptions();
      if (!runOptions) return;
      const skipLotGeneration = runOptions.skipLotGeneration === true;
      const skipLotApproval = runOptions.skipLotApproval === true;
      const skipPayments = runOptions.skipPayments === true;

      await diagnosticLogger.startRun({
        version: EXTENSION_VERSION,
        visibility: document.visibilityState,
        focus: (() => { try { return document.hasFocus(); } catch (_) { return false; } })(),
        userAgent: String((window.navigator && window.navigator.userAgent) || (typeof navigator !== 'undefined' && navigator.userAgent) || ''),
        extra: { href: String((window.location && window.location.href) || (typeof location !== 'undefined' && location.href) || ''), trigger: 'menu', skipLotGeneration, skipLotApproval, skipPayments }
      });
      diagnosticLogger.log('STATE', 'Estado inicial da página.', runtimeState());

      runningAbortOrigin = 'none';
      runningController = new AbortController();
      showDebugPanel();
      setCancelEnabled(true);
      item.disabled = true;
      item.style.cursor = 'default';
      item.style.background = '#eef6fb';
      const original = routine.label;

      try {
        const ensureBackgroundProtection = async () => {
          if (backgroundProtectionActive) {
            const current = await sendBackgroundProtection('refresh');
            renderBackgroundProtection(current);
            return current;
          }

          const protection = await startBackgroundProtection();
          diagnosticLogger.log('BACKGROUND', 'Proteção Edge/CDP confirmada após abertura inicial do Painel.', {
            rendererState: protection.rendererState || null,
            lifecycleState: protection.lifecycleState || '',
            focusEmulation: protection.focusEmulation === true
          });
          return protection;
        };

        const result = await api.runEmissaoComissoes(document, {
          signal: runningController.signal,
          skipLotGeneration,
          skipLotApproval,
          skipPayments,
          onExcelSync: sendExcelSync,
          onTrustedClick: sendTrustedClick,
          onTrustedKey: sendTrustedKey,
          ensureBackgroundProtection,
          onStatus: (message) => {
            item.textContent = message;
            setDebugStatus(message);
            diagnosticLogger.log('STATUS', String(message || ''), runtimeState());
          },
          onLog: (category, message, data) => {
            diagnosticLogger.log(category, message, data);
          },
          onContinuePoint: (message) => {
            setDebugStatus('Rotina pronta para continuar.');
            diagnosticLogger.log('CONTINUE', 'Ponto de continuação alcançado.', { message: String(message || '') });
            showContinuationToast(message);
          }
        });

        await stopBackgroundProtection();
        await diagnosticLogger.stopRun('concluída', { detail: String(result && result.detail || '') });
        item.textContent = result.detail;
        setDebugStatus(result.detail || 'Rotina concluída.');
        window.setTimeout(() => {
          item.textContent = original;
          item.disabled = false;
          item.style.cursor = 'pointer';
          item.style.background = 'transparent';
          closeMenu();
        }, 1800);
      } catch (error) {
        if (error && error.name === 'AbortError') {
          item.textContent = original;
          item.style.color = '#1a1a1a';
          item.disabled = false;
          item.style.cursor = 'pointer';
          item.style.background = 'transparent';
          const userCancelled = runningAbortOrigin === 'user-debug-x' || runningAbortOrigin === 'user-f11';
          if (userCancelled) {
            setDebugStatus('Rotina cancelada pelo usuário.');
            await stopBackgroundProtection();
            await diagnosticLogger.stopRun('cancelada pelo usuário', { origin: runningAbortOrigin });
          } else {
            const internalReason = runningAbortOrigin === 'none' ? 'origem desconhecida' : runningAbortOrigin;
            setDebugStatus('Rotina interrompida internamente: ' + internalReason + '.');
            diagnosticLogger.log('RUN_ABORT', 'Rotina interrompida internamente.', { origin: internalReason });
            await stopBackgroundProtection();
            await diagnosticLogger.stopRun('interrompida internamente', { origin: internalReason });
          }
        } else {
          item.textContent = error && error.message ? error.message : 'Falha na rotina';
          setDebugStatus('ERRO: ' + item.textContent);
          diagnosticLogger.log('ERROR', 'Falha na rotina.', {
            message: String(error && error.message || 'Falha na rotina'),
            stack: error && error.stack ? String(error.stack).slice(0, 4000) : ''
          });
          await stopBackgroundProtection();
          await diagnosticLogger.stopRun('erro', { message: String(error && error.message || 'Falha na rotina') });
          item.style.color = '#a12622';
          window.setTimeout(() => {
            item.textContent = original;
            item.style.color = '#1a1a1a';
            item.disabled = false;
            item.style.cursor = 'pointer';
            item.style.background = 'transparent';
          }, 3000);
        }
      } finally {
        if (backgroundProtectionActive) {
          try { await stopBackgroundProtection(); } catch (_) {}
        }
        runningController = null;
        runningAbortOrigin = 'none';
        setCancelEnabled(false);
        hideDebugPanel();
      }
    });

    list.appendChild(item);
  }

  panel.appendChild(list);

  const launcher = document.createElement('button');
  launcher.id = menu.launcherId;
  launcher.type = 'button';
  launcher.title = 'Rotinas automatizadas';
  launcher.setAttribute('aria-label', 'Abrir menu de rotinas');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.classList.add('pos-ui-launcher');

  Object.assign(launcher.style, {
    position: menu.position,
    left: '0',
    bottom: LAUNCHER_BOTTOM_PX + 'px',
    zIndex: '2147483647',
    width: LAUNCHER_SIZE_PX + 'px',
    height: LAUNCHER_SIZE_PX + 'px',
    padding: '9px',
    border: '1px solid #b9c3ca',
    borderRadius: '7px',
    background: '#ffffff',
    cursor: 'pointer',
    boxShadow: '0 4px 14px rgba(0,0,0,.20)'
  });

  for (let i = 0; i < 3; i++) {
    const line = document.createElement('span');
    Object.assign(line.style, {
      display: 'block',
      width: '100%',
      height: '4px',
      margin: i === 1 ? '5px 0' : '0',
      borderRadius: '2px',
      background: '#263238',
      pointerEvents: 'none'
    });
    launcher.appendChild(line);
  }

  const isMenuOpen = () => panel.classList.contains('pos-ui-panel-open');
  let launcherPointerNearby = false;

  function syncLauncherExpandedState() {
    launcher.classList.toggle('pos-ui-launcher-expanded', isMenuOpen() || launcherPointerNearby);
  }

  function onLauncherPointerMove(event) {
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    const nextNearby = isPointerWithinLauncherRange(event.clientX, event.clientY, viewportHeight);
    if (nextNearby === launcherPointerNearby) return;
    launcherPointerNearby = nextNearby;
    syncLauncherExpandedState();
  }

  function onLauncherPointerLeaveViewport() {
    if (!launcherPointerNearby) return;
    launcherPointerNearby = false;
    syncLauncherExpandedState();
  }

  function openMenu() {
    panel.classList.add('pos-ui-panel-open');
    launcher.setAttribute('aria-expanded', 'true');
    syncLauncherExpandedState();
  }

  function closeMenu() {
    panel.classList.remove('pos-ui-panel-open');
    launcher.setAttribute('aria-expanded', 'false');
    syncLauncherExpandedState();
  }

  const onLauncherClick = (event) => {
    event.stopPropagation();
    if (isMenuOpen()) closeMenu();
    else openMenu();
  };
  const onPanelClick = (event) => event.stopPropagation();
  const onDocumentClick = () => closeMenu();

  launcher.addEventListener('click', onLauncherClick);
  panel.addEventListener('click', onPanelClick);
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('pointermove', onLauncherPointerMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLauncherPointerLeaveViewport);

  document.body.appendChild(panel);
  document.body.appendChild(launcher);

  window.__PosProtheusUiCleanup = (origin) => {
    try { if (generalRecorderActive) chrome.runtime.sendMessage({ type: 'pos-protheus-recorder-stop', keepProtection: backgroundProtectionActive === true }); } catch (_) {}
    generalRecorderActive = false;
    try { stopGeneralRecorderObservers(); } catch (_) {}
    try { if (recorderScreenshotTimer) window.clearTimeout(recorderScreenshotTimer); } catch (_) {}
    recorderScreenshotTimer = null;
    recorderPendingScreenshot = null;
    try { if (backgroundProtectionActive) sendBackgroundProtection('stop'); } catch (_) {}
    backgroundProtectionActive = false;
    try {
      if (runningController && !runningController.signal.aborted) {
        runningAbortOrigin = origin === 'user-debug-x' ? 'user-debug-x' : 'runtime-replaced';
        diagnosticLogger.log('RUN_ABORT', 'Abort solicitado pelo cleanup da extensão.', { origin: runningAbortOrigin });
        runningController.abort();
      }
    } catch (_) {}
    try { if (debugTimer) window.clearInterval(debugTimer); } catch (_) {}
    try { if (driftTimer) window.clearInterval(driftTimer); } catch (_) {}
    try { diagnosticLogger.flush(); } catch (_) {}
    try { document.removeEventListener('click', onDocumentClick); } catch (_) {}
    try { document.removeEventListener('pointermove', onLauncherPointerMove); } catch (_) {}
    try { document.documentElement.removeEventListener('mouseleave', onLauncherPointerLeaveViewport); } catch (_) {}
    try { document.removeEventListener('click', onUserClickDiagnostic, true); } catch (_) {}
    try { document.removeEventListener('click', onRecorderClick, true); } catch (_) {}
    try { document.removeEventListener('dblclick', onRecorderDoubleClick, true); } catch (_) {}
    try { document.removeEventListener('input', onRecorderInput, true); } catch (_) {}
    try { document.removeEventListener('change', onRecorderChange, true); } catch (_) {}
    try { document.removeEventListener('focusin', onRecorderFocusIn, true); } catch (_) {}
    try { document.removeEventListener('focusout', onRecorderFocusOut, true); } catch (_) {}
    try { document.removeEventListener('keydown', onRecorderKeyDown, true); } catch (_) {}
    try { document.removeEventListener('keyup', onRecorderKeyUp, true); } catch (_) {}
    try { window.removeEventListener('keydown', onEmergencyF11, true); } catch (_) {}
    try { document.removeEventListener('keydown', onEmergencyF11, true); } catch (_) {}
    try { document.removeEventListener('keydown', onUserKeyDiagnostic, true); } catch (_) {}
    try { document.removeEventListener('visibilitychange', onVisibilityDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('focus', onWindowFocusDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('blur', onWindowBlurDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('error', onWindowErrorDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('unhandledrejection', onUnhandledRejectionDiagnostic); } catch (_) {}
    try { launcher.removeEventListener('click', onLauncherClick); } catch (_) {}
    try { panel.removeEventListener('click', onPanelClick); } catch (_) {}
    try { debugCancel.removeEventListener('click', onDebugCancel); } catch (_) {}
    try { debugLogAuthorize.removeEventListener('click', onAuthorizeLogs); } catch (_) {}
    try { debugRecorderButton.removeEventListener('click', onGeneralRecorderButton); } catch (_) {}
    try { stopGeneralRecorderObservers(); } catch (_) {}
    try { document.getElementById(RUN_OPTIONS_ID)?.remove(); } catch (_) {}
    try { panel.remove(); } catch (_) {}
    try { launcher.remove(); } catch (_) {}
    try { debugPanel.remove(); } catch (_) {}
    try { motionStyle.remove(); } catch (_) {}
    runtimeHandle.initialized = false;
    if (window.__PosProtheusContentRuntime === runtimeHandle) window.__PosProtheusContentRuntime = null;
  };
  runtimeHandle.cleanup = window.__PosProtheusUiCleanup;
})();
