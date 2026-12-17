(() => {
  if (window.top !== window) return;

  const EXTENSION_VERSION = '7.3.1';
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
      border-color: var(--pos-ui-border-94acba, #94acba) !important;
      box-shadow: 0 7px 20px rgba(0, 0, 0, .23) !important;
      scale: 1.025;
    }

    .pos-ui-launcher.pos-ui-launcher-expanded {
      transform: translateX(16px);
      animation: posLauncherReveal 390ms cubic-bezier(.16, 1, .3, 1) both;
      border-color: var(--pos-ui-border-94acba, #94acba) !important;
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
      background: var(--pos-ui-bg-eef6fb, #eef6fb) !important;
      transform: translateX(3px) scale(1);
      box-shadow: inset 3px 0 0 rgba(0, 121, 184, .42);
    }

    .pos-ui-routine:active:not(:disabled) {
      transform: translateX(2px) scale(.985);
      background: var(--pos-ui-bg-e5f2f9, #e5f2f9) !important;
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
      border: 1px solid var(--pos-ui-border-d3dce2, #d3dce2);
      border-radius: 14px;
      background: var(--pos-ui-bg-fff, #fff);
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

    html[data-pos-protheus-theme="dark"] {
      --pos-ui-accent-0079b8: #329bdb;
      --pos-ui-bg-263238-icon: #dce8ef;
      --pos-ui-bg-a3b4bc: #465865;
      --pos-ui-bg-d9f2e4: #203d30;
      --pos-ui-bg-dce7ec: #293b49;
      --pos-ui-bg-def4e7: #203d30;
      --pos-ui-bg-e5f2f9: #263641;
      --pos-ui-bg-e8f1f5: #263641;
      --pos-ui-bg-e8f6ed: #203d30;
      --pos-ui-bg-e9efff: #263641;
      --pos-ui-bg-e9f3f8: #263641;
      --pos-ui-bg-eaf3f7: #263641;
      --pos-ui-bg-eaf4f9: #263641;
      --pos-ui-bg-eaf4ff: #263641;
      --pos-ui-bg-eaf5fb: #263641;
      --pos-ui-bg-eaf7ee: #203d30;
      --pos-ui-bg-ebf4f8: #263641;
      --pos-ui-bg-edf4f7: #263641;
      --pos-ui-bg-edf7fc: #263641;
      --pos-ui-bg-eef1f4: #263641;
      --pos-ui-bg-eef6fb: #263641;
      --pos-ui-bg-eef7ff: #263641;
      --pos-ui-bg-eef9f2: #203d30;
      --pos-ui-bg-f1f4f6: #263641;
      --pos-ui-bg-f1f5f7: #263641;
      --pos-ui-bg-f1f6f8: #263641;
      --pos-ui-bg-f2f6f8: #263641;
      --pos-ui-bg-f3e8ff: #382c4c;
      --pos-ui-bg-f3f5f6: #2b3742;
      --pos-ui-bg-f3f9fc: #263641;
      --pos-ui-bg-f4f8fa: #263641;
      --pos-ui-bg-f4f9fc: #263641;
      --pos-ui-bg-f5efff: #382c4c;
      --pos-ui-bg-f5f9fb: #263641;
      --pos-ui-bg-f5fafc: #263641;
      --pos-ui-bg-f7fbfd: #263641;
      --pos-ui-bg-f8fbfc: #263641;
      --pos-ui-bg-f8fbfd: #263641;
      --pos-ui-bg-f9fcfe: #263641;
      --pos-ui-bg-fbfdfe: #263641;
      --pos-ui-bg-ffecef: #442b30;
      --pos-ui-bg-fff: #202a34;
      --pos-ui-bg-fff0d5: #44371f;
      --pos-ui-bg-fff0db: #44371f;
      --pos-ui-bg-fff1dd: #44371f;
      --pos-ui-bg-fff1f0: #442b30;
      --pos-ui-bg-fff2d8: #44371f;
      --pos-ui-bg-fff4df: #44371f;
      --pos-ui-bg-fff5e8: #44371f;
      --pos-ui-bg-fff8e8: #44371f;
      --pos-ui-bg-fff9dd: #44371f;
      --pos-ui-bg-fff9e9: #44371f;
      --pos-ui-bg-fff9ee: #44371f;
      --pos-ui-bg-fffaf0: #44371f;
      --pos-ui-bg-ffffff: #202a34;
      --pos-ui-border-0079b8: #4a9acc;
      --pos-ui-border-1681c4: #4a9acc;
      --pos-ui-border-217245: #489970;
      --pos-ui-border-24854d: #489970;
      --pos-ui-border-627985: #4a9acc;
      --pos-ui-border-7b4bc4: #927bc0;
      --pos-ui-border-89b6d0: #617887;
      --pos-ui-border-94acba: #617887;
      --pos-ui-border-9eb5c3: #617887;
      --pos-ui-border-a7c7d6: #617887;
      --pos-ui-border-b4cbd7: #617887;
      --pos-ui-border-b55d1e: #bb9850;
      --pos-ui-border-b5c8d1: #617887;
      --pos-ui-border-b6c8d3: #617887;
      --pos-ui-border-b8cdda: #617887;
      --pos-ui-border-b8dbe9: #617887;
      --pos-ui-border-b9c3ca: #617887;
      --pos-ui-border-bccbd3: #617887;
      --pos-ui-border-becbd3: #617887;
      --pos-ui-border-bfcfd7: #617887;
      --pos-ui-border-c5d6dd: #617887;
      --pos-ui-border-c6d0d7: #617887;
      --pos-ui-border-c7d4da: #617887;
      --pos-ui-border-c7dce8: #465968;
      --pos-ui-border-c88612: #bb9850;
      --pos-ui-border-c8dce7: #465968;
      --pos-ui-border-c9d8e0: #617887;
      --pos-ui-border-c9dce7: #465968;
      --pos-ui-border-cbd6dc: #617887;
      --pos-ui-border-cbd8df: #617887;
      --pos-ui-border-cbdbe4: #465968;
      --pos-ui-border-cfdbe1: #465968;
      --pos-ui-border-d3dce2: #465968;
      --pos-ui-border-d3e2ea: #465968;
      --pos-ui-border-d4dbe0: #465968;
      --pos-ui-border-d5b64d: #bb9850;
      --pos-ui-border-d5e0e5: #465968;
      --pos-ui-border-d5e4ed: #465968;
      --pos-ui-border-d87a72: #87545a;
      --pos-ui-border-d8a54f: #bb9850;
      --pos-ui-border-d8e1e6: #465968;
      --pos-ui-border-d8e4eb: #465968;
      --pos-ui-border-d8e5eb: #465968;
      --pos-ui-border-dae7ec: #465968;
      --pos-ui-border-dce7ed: #465968;
      --pos-ui-border-e1e7eb: #465968;
      --pos-ui-border-e2d6b8: #7f673c;
      --pos-ui-border-e2eaee: #465968;
      --pos-ui-border-e3eaee: #465968;
      --pos-ui-border-e4d7bc: #7f673c;
      --pos-ui-border-e4eaed: #465968;
      --pos-ui-border-e4eaee: #465968;
      --pos-ui-border-e5ebef: #465968;
      --pos-ui-border-e6edf0: #465968;
      --pos-ui-border-e7eef2: #465968;
      --pos-ui-border-e8eef1: #465968;
      --pos-ui-border-edf1f3: #465968;
      --pos-ui-border-eef2f4: #465968;
      --pos-ui-border-f0e7d5: #7f673c;
      --pos-ui-border-fff: #202a34;
      --pos-ui-shadow-43515a: rgba(0,0,0,.42);
      --pos-ui-shadow-aab7bd: rgba(0,0,0,.42);
      --pos-ui-surface-debug: rgba(30,39,49,.97);
      --pos-ui-text-005f9e: #86cdf3;
      --pos-ui-text-00659a: #86cdf3;
      --pos-ui-text-0079b8: #86cdf3;
      --pos-ui-text-153846: #86cdf3;
      --pos-ui-text-155c3a: #91dfaf;
      --pos-ui-text-156139: #91dfaf;
      --pos-ui-text-16262d: #e2eaf0;
      --pos-ui-text-16633f: #91dfaf;
      --pos-ui-text-17313f: #86cdf3;
      --pos-ui-text-173847: #86cdf3;
      --pos-ui-text-17455b: #86cdf3;
      --pos-ui-text-183b4b: #86cdf3;
      --pos-ui-text-193b48: #86cdf3;
      --pos-ui-text-19743b: #91dfaf;
      --pos-ui-text-1a1a1a: #e2eaf0;
      --pos-ui-text-1a7749: #91dfaf;
      --pos-ui-text-1b536d: #86cdf3;
      --pos-ui-text-1f3c48: #e2eaf0;
      --pos-ui-text-203844: #e2eaf0;
      --pos-ui-text-21834a: #91dfaf;
      --pos-ui-text-227a40: #91dfaf;
      --pos-ui-text-236247: #91dfaf;
      --pos-ui-text-244654: #e2eaf0;
      --pos-ui-text-246b45: #91dfaf;
      --pos-ui-text-263238: #e2eaf0;
      --pos-ui-text-263e4b: #e2eaf0;
      --pos-ui-text-285268: #86cdf3;
      --pos-ui-text-28754b: #91dfaf;
      --pos-ui-text-2b4d5d: #e2eaf0;
      --pos-ui-text-304650: #e2eaf0;
      --pos-ui-text-314651: #e2eaf0;
      --pos-ui-text-315364: #e2eaf0;
      --pos-ui-text-33404a: #e2eaf0;
      --pos-ui-text-33754c: #91dfaf;
      --pos-ui-text-344b58: #e2eaf0;
      --pos-ui-text-344fa7: #86cdf3;
      --pos-ui-text-36815a: #91dfaf;
      --pos-ui-text-4a606d: #aebfcb;
      --pos-ui-text-506975: #aebfcb;
      --pos-ui-text-526b76: #aebfcb;
      --pos-ui-text-526e79: #aebfcb;
      --pos-ui-text-52717d: #aebfcb;
      --pos-ui-text-53616a: #aebfcb;
      --pos-ui-text-536b77: #aebfcb;
      --pos-ui-text-536e7b: #aebfcb;
      --pos-ui-text-594c36: #f2c77e;
      --pos-ui-text-5b6770: #aebfcb;
      --pos-ui-text-5c7180: #aebfcb;
      --pos-ui-text-5c7380: #aebfcb;
      --pos-ui-text-607782: #aebfcb;
      --pos-ui-text-617580: #aebfcb;
      --pos-ui-text-627985: #aebfcb;
      --pos-ui-text-637e89: #aebfcb;
      --pos-ui-text-667782: #aebfcb;
      --pos-ui-text-69767d: #aebfcb;
      --pos-ui-text-71838c: #aebfcb;
      --pos-ui-text-77540e: #f2c77e;
      --pos-ui-text-798995: #aebfcb;
      --pos-ui-text-7a4d17: #f2c77e;
      --pos-ui-text-7a8d96: #aebfcb;
      --pos-ui-text-80510b: #f2c77e;
      --pos-ui-text-855100: #f2c77e;
      --pos-ui-text-886a12: #f2c77e;
      --pos-ui-text-89969c: #aebfcb;
      --pos-ui-text-935d00: #f2c77e;
      --pos-ui-text-954900: #f2c77e;
      --pos-ui-text-986014: #f2c77e;
      --pos-ui-text-9a5400: #f2c77e;
      --pos-ui-text-a12622: #ffaaa7;
      --pos-ui-text-a14d18: #f2c77e;
      --pos-ui-text-a53c4e: #ffaaa7;
      --pos-ui-text-aa2a22: #ffaaa7;
      --pos-ui-text-ae342d: #ffaaa7;
      --pos-ui-text-b12d31: #ffaaa7;
      --pos-ui-text-b32929: #ffaaa7;
      --pos-ui-text-b34138: #ffaaa7;
    }
    html[data-pos-protheus-theme="dark"] [data-pos-ui-theme-root] {
      color-scheme: dark;
      color: #e2eaf0;
    }
    html[data-pos-protheus-theme="dark"] [data-pos-ui-theme-root] input::placeholder { color: #aebfcb; }
  `;
  (document.head || document.documentElement || document.body).appendChild(motionStyle);


  // Tema do próprio ERP, não a preferência de cores do Windows/Edge.
  function protheusThemeRgb(value) {
    const text = String(value || '').trim().toLowerCase();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
    if (hex) {
      const raw = hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1];
      return [0, 2, 4].map(i => parseInt(raw.slice(i, i + 2), 16));
    }
    const rgb = /^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(text);
    if (!rgb || (rgb[4] !== undefined && Number(rgb[4]) < .95)) return null;
    const values = rgb.slice(1, 4).map(Number);
    return values.every(n => n >= 0 && n <= 255) ? values : null;
  }
  function detectProtheusUiTheme() {
    const samples = [];
    // Painéis transparentes/ocultos e pequenos elementos de realce não decidem o tema.
    for (const panel of document.querySelectorAll('wa-panel')) {
      if (samples.length >= 120) break;
      const rect = panel.getBoundingClientRect();
      if (rect.width < 30 || rect.height < 18 || rect.bottom <= 0 || rect.right <= 0 || rect.top >= window.innerHeight || rect.left >= window.innerWidth) continue;
      const style = window.getComputedStyle(panel);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const bg = protheusThemeRgb(style.getPropertyValue('--wa-panel-background-color'));
      const fg = protheusThemeRgb(style.getPropertyValue('--wa-panel-color'));
      if (!bg || !fg) continue;
      const white = bg.every(n => n === 251) && fg.every(n => n === 0);
      const neutral = Math.max(...bg) - Math.min(...bg) <= 75;
      const area = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
      const height = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
      samples.push({ white, neutral, weight: Math.min(8, Math.max(1, Math.sqrt(area * height) / 100)) });
    }
    if (!samples.length) return null;
    const neutral = samples.filter(x => x.neutral);
    const selected = neutral.length ? neutral : samples;
    const lightWeight = selected.reduce((sum, x) => sum + (x.white ? x.weight : 0), 0);
    const total = selected.reduce((sum, x) => sum + x.weight, 0);
    return lightWeight >= total / 2 ? 'light' : 'dark';
  }
  const themeRoot = document.documentElement;
  let uiThemeProbeTimer = null;
  function refreshProtheusUiTheme() {
    let detected = null;
    try { detected = detectProtheusUiTheme(); } catch (_) {}
    if (detected) themeRoot.setAttribute('data-pos-protheus-theme', detected);
    else if (!themeRoot.hasAttribute('data-pos-protheus-theme')) themeRoot.setAttribute('data-pos-protheus-theme', 'light');
    return detected;
  }
  // document_idle pode chegar antes de os painéis do ERP serem renderizados.
  if (!refreshProtheusUiTheme()) {
    let attempts = 0;
    uiThemeProbeTimer = window.setInterval(() => {
      if (refreshProtheusUiTheme() || ++attempts >= 40) {
        window.clearInterval(uiThemeProbeTimer); uiThemeProbeTimer = null;
      }
    }, 500);
  }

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
      debugBackgroundStatus.style.color = 'var(--pos-ui-text-227a40, #227a40)';
      return;
    }
    if (current.error) {
      debugBackgroundStatus.textContent = 'Segundo plano: ' + String(current.error);
      debugBackgroundStatus.style.color = 'var(--pos-ui-text-a12622, #a12622)';
      return;
    }
    debugBackgroundStatus.textContent = 'Segundo plano: proteção inativa';
    debugBackgroundStatus.style.color = 'var(--pos-ui-text-53616a, #53616a)';
  }

  const routineTokens=new WeakMap(), emergencyStops=new WeakMap();
  function routineToken(controller=runningController){if(!controller)return null;if(!routineTokens.has(controller))routineTokens.set(controller,crypto.randomUUID());return routineTokens.get(controller);}
  function requestWorkerStop(controller){
    if(emergencyStops.has(controller))return emergencyStops.get(controller);
    const work=new Promise(resolve=>{try{chrome.runtime.sendMessage({type:'pos-protheus-cancel-run',runToken:routineToken(controller)},result=>{const error=chrome.runtime.lastError;resolve(error?{ok:false,error:error.message}:result||{ok:false,error:'Sem resposta do Edge'});});}catch(e){resolve({ok:false,error:String(e.message||e)});}}).then(result=>{if(runningController===controller){diagnosticLogger.log('RUN_CANCEL_EDGE','Bloqueio de novas ações e encerramento da sessão CDP.',result);if(result.ok)backgroundProtectionActive=false;renderBackgroundProtection(result.protection||result);}return result;});
    emergencyStops.set(controller,work);return work;
  }
  async function waitEmergencyStop(controller){if(controller&&emergencyStops.has(controller)){const result=await emergencyStops.get(controller);if(!result.ok){setDebugStatus('Cancelamento solicitado; Edge não confirmou encerramento. Não repita a gravação.');}return result;}}
  function assertRunInput(){if(runningController?.signal.aborted)throw api.makeAbortError();}
  function sendRoutineMessage(message,callback){assertRunInput();chrome.runtime.sendMessage({...message,runToken:routineToken()},callback);}
  function actionHtmlTarget(element){try{return {host:diagnosticApi.describeElement(element),native:diagnosticApi.describeElement(api.getNativeActionTarget(element))};}catch(_){return {host:{tag:'unknown'}};}}
  function actionHtmlStart(kind,element,details){const started=Date.now();if(diagnosticLogger.isActive())diagnosticLogger.log('ACTION_HTML_START','Tentativa de interação: '+kind,{action:kind,...actionHtmlTarget(element),...details});return started;}
  function actionHtmlEnd(kind,started,result){if(diagnosticLogger.isActive())diagnosticLogger.log('ACTION_HTML_RESULT','Resultado da interação: '+kind,{action:kind,durationMs:Date.now()-started,...result});}
  function sendBackgroundProtection(action) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
          resolve({ ok: false, active: false, error: 'API da extensão do Edge indisponível nesta tela.' });
          return;
        }
        if(action!=='stop'&&action!=='status')assertRunInput();
        chrome.runtime.sendMessage({
          type: 'pos-protheus-background-protection',
          action,runToken:routineToken()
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
    } else if (options?.invoiceEntryF6 === true||options?.invoicePurchaseAppend) {
      const purchaseItem=options?.invoicePurchaseAppend||null,key=purchaseItem?'ArrowDown':'F6';
      const initial=api.invoiceEntryF6State(native,purchaseItem);
      if(!protectInput||!initial.ok)throw Error('NF: alvo F6 inválido: '+initial.reason);
      let blocked=false;const capture=e=>{if(e.key!==key)return;const state=api.invoiceEntryF6State(native,purchaseItem);if(state.ok&&state.active===e.composedPath()[0])return;blocked=true;e.preventDefault();e.stopImmediatePropagation();};native.ownerDocument.addEventListener('keydown',capture,true);events={blocked:()=>blocked,release:()=>native.ownerDocument.removeEventListener('keydown',capture,true)};
    } else if (protectInput) events = api.armIssInputEventGuard(element);
    native.setAttribute(attr, token);
    const signal=runningController?.signal;
    const revoke=()=>{if(native.getAttribute(attr)===token)native.removeAttribute(attr);};
    signal?.addEventListener('abort',revoke,{once:true});if(signal?.aborted)revoke();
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
        gridNavigation, invoiceEntryF6: options?.invoiceEntryF6 === true, invoicePurchaseAppend:options?.invoicePurchaseAppend||null
      },
      release() {
        signal?.removeEventListener('abort',revoke);
        if (events) events.release();
        if (native.getAttribute(attr) !== token) return;
        if (previous === null) native.removeAttribute(attr);
        else native.setAttribute(attr, previous);
      }
    };
  }

  async function sendTrustedClick(element, options) {
    let guard = null;
    const started=actionHtmlStart('click',element,{guarded:!!options?.issGuard,noScroll:options?.noScroll===true});
    try {
      assertRunInput();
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
        sendRoutineMessage({ type: 'pos-protheus-trusted-click', x, y, expectedTarget: guard && guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha no clique confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_CLICK', 'Resultado do clique confiável via Edge/CDP.', {...response,requestedPoint:{x,y},noScroll:options?.noScroll===true,targetAfter:actionHtmlTarget(element),guardBlocked:!!guard?.blocked()});
      actionHtmlEnd('click',started,{ok:response?.ok===true,error:response?.error||null,guardBlocked:!!guard?.blocked(),cancelled:!!runningController?.signal.aborted});
      assertRunInput();
      // target-moved ocorre antes de mousePressed no worker. Outros erros podem ter entregue o clique.
      if(response?.ok===false&&response.error==='ISS_INPUT_GUARD: target-moved')options?.onPreDispatchBlocked?.();
      return !!(response && response.ok === true);
    } catch (error) {
      diagnosticLogger.log('TRUSTED_CLICK_FAIL', 'Falha ao executar clique confiável via Edge/CDP.', { message: String(error && error.message || error) });
      actionHtmlEnd('click',started,{ok:false,error:String(error?.message||error),cancelled:!!runningController?.signal.aborted});
      if(runningController?.signal.aborted)throw api.makeAbortError();
      return false;
    } finally {
      if (guard) guard.release();
    }
  }

  async function sendTrustedHover(element) {
    let guard = null;
    const started=actionHtmlStart('hover',element,{});
    try {
      assertRunInput();
      if (!element) return false;
      const anchor = api.getIssTrustedClickAnchor(element);
      if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return false;
      guard = markIssTrustedTarget(element);
      const rect = anchor.getBoundingClientRect();
      const x = Number(rect && rect.left) + (Number(rect && rect.width) / 2);
      const y = Number(rect && rect.top) + (Number(rect && rect.height) / 2);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      const response = await new Promise((resolve) => {
        sendRoutineMessage({ type: 'pos-protheus-trusted-hover', x, y, expectedTarget: guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          resolve(runtimeError ? { ok: false, error: runtimeError.message || 'Falha no hover confiável.' } :
            (result || { ok: false, error: 'Sem resposta do service worker.' }));
        });
      });
      diagnosticLogger.log('TRUSTED_HOVER', 'Resultado do hover confiável via Edge/CDP.', response);
      actionHtmlEnd('hover',started,{ok:response?.ok===true,error:response?.error||null,guardBlocked:!!guard?.blocked(),cancelled:!!runningController?.signal.aborted});
      assertRunInput();
      return !!(response && response.ok === true);
    } catch (error) {
      diagnosticLogger.log('TRUSTED_HOVER_FAIL', 'Falha ao executar hover confiável via Edge/CDP.', { message: String(error && error.message || error) });
      actionHtmlEnd('hover',started,{ok:false,error:String(error?.message||error),cancelled:!!runningController?.signal.aborted});
      if(runningController?.signal.aborted)throw api.makeAbortError();
      return false;
    } finally {
      if (guard) guard.release();
    }
  }


  async function sendTrustedDoubleClick(element, options) {
    let guard=null;
    const started=actionHtmlStart('double-click',element,{guarded:!!options?.issGuard});
    try {
      assertRunInput();
      if (!element) return false;
      const nativeTarget = api && typeof api.getNativeActionTarget === 'function' ? api.getNativeActionTarget(element) : element;
      if (!nativeTarget || typeof nativeTarget.getBoundingClientRect !== 'function') return false;
      try {
        if (!options?.noScroll && typeof nativeTarget.scrollIntoView === 'function') nativeTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (_) {}
      const rect = nativeTarget.getBoundingClientRect();
      const x = Number(rect && rect.left) + (Number(rect && rect.width) / 2);
      const y = Number(rect && rect.top) + (Number(rect && rect.height) / 2);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

      if(options?.issGuard)guard=markIssTrustedTarget(element,false,{noScroll:true});
      const response = await new Promise((resolve) => {
        sendRoutineMessage({ type: 'pos-protheus-trusted-double-click', x, y, expectedTarget:guard&&guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha no duplo clique confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_DOUBLE_CLICK', 'Resultado do duplo clique confiável via Edge/CDP.', response);
      actionHtmlEnd('double-click',started,{ok:response?.ok===true,error:response?.error||null,guardBlocked:!!guard?.blocked(),cancelled:!!runningController?.signal.aborted});
      assertRunInput();
      return !!(response && response.ok === true);
    } catch (error) {
      diagnosticLogger.log('TRUSTED_DOUBLE_CLICK_FAIL', 'Falha ao executar duplo clique confiável via Edge/CDP.', { message: String(error && error.message || error) });
      actionHtmlEnd('double-click',started,{ok:false,error:String(error?.message||error),cancelled:!!runningController?.signal.aborted});
      if(runningController?.signal.aborted)throw api.makeAbortError();
      return false;
    } finally { if(guard)guard.release(); }
  }

  async function sendTrustedKey(key, expectedControl, options) {
    let guard = null;
    const started=actionHtmlStart('key',expectedControl,{key:String(key||'').length===1?'[printable]':String(key||'')});
    try {
      assertRunInput();
      if (expectedControl) guard = markIssTrustedTarget(expectedControl, true, options);
      const response = await new Promise((resolve) => {
        sendRoutineMessage({ type: 'pos-protheus-trusted-key', key: String(key || ''), expectedTarget: guard && guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha na tecla confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_KEY', 'Resultado da tecla confiável via Edge/CDP.', response);
      actionHtmlEnd('key',started,{ok:response?.ok===true,error:response?.error||null,guardBlocked:!!guard?.blocked(),cancelled:!!runningController?.signal.aborted});
      assertRunInput();
      if (guard && guard.blocked()) diagnosticLogger.log('ISS_INPUT_GUARD_BLOCKED', 'Evento de tecla bloqueado antes de atingir outro campo.');
      return !!(response && response.ok === true) && !(guard && guard.blocked());
    } catch (error) {
      diagnosticLogger.log('TRUSTED_KEY_FAIL', 'Falha ao executar tecla confiável via Edge/CDP.', { message: String(error && error.message || error), key: String(key || '') });
      actionHtmlEnd('key',started,{ok:false,error:String(error?.message||error),cancelled:!!runningController?.signal.aborted});
      if(runningController?.signal.aborted)throw api.makeAbortError();
      return false;
    } finally {
      if (guard) guard.release();
    }
  }

  async function sendTrustedText(text, expectedControl) {
    let guard = null;
    const started=actionHtmlStart('text',expectedControl,{textLength:String(text??'').length});
    try {
      assertRunInput();
      if (expectedControl) guard = markIssTrustedTarget(expectedControl, true);
      const response = await new Promise((resolve) => {
        sendRoutineMessage({ type: 'pos-protheus-trusted-text', text: String(text == null ? '' : text), expectedTarget: guard && guard.expectedTarget }, (result) => {
          const runtimeError = chrome.runtime && chrome.runtime.lastError;
          if (runtimeError) {
            resolve({ ok: false, error: runtimeError.message || 'Falha na digitação confiável.' });
            return;
          }
          resolve(result || { ok: false, error: 'Sem resposta do service worker.' });
        });
      });
      diagnosticLogger.log('TRUSTED_TEXT', 'Resultado da digitação confiável via Edge/CDP.', response);
      actionHtmlEnd('text',started,{ok:response?.ok===true,error:response?.error||null,guardBlocked:!!guard?.blocked(),cancelled:!!runningController?.signal.aborted});
      assertRunInput();
      if (guard && guard.blocked()) diagnosticLogger.log('ISS_INPUT_GUARD_BLOCKED', 'Evento de texto bloqueado antes de atingir outro campo.');
      return !!(response && response.ok === true) && !(guard && guard.blocked());
    } catch (error) {
      diagnosticLogger.log('TRUSTED_TEXT_FAIL', 'Falha ao executar digitação confiável via Edge/CDP.', { message: String(error && error.message || error) });
      actionHtmlEnd('text',started,{ok:false,error:String(error?.message||error),cancelled:!!runningController?.signal.aborted});
      if(runningController?.signal.aborted)throw api.makeAbortError();
      return false;
    } finally {
      if (guard) guard.release();
    }
  }

  async function startBackgroundProtection() {
    setDebugStatus('Ativando proteção de segundo plano do Edge...');
    const result = await sendBackgroundProtection('start');
    assertRunInput();
    renderBackgroundProtection(result);
    diagnosticLogger.log('BACKGROUND', 'Resultado ao ativar proteção de segundo plano.', result);
    if (!result || result.ok !== true || result.active !== true) {
      throw new Error('Proteção de segundo plano não pôde ser ativada: ' + String(result && result.error || 'sem confirmação do Edge'));
    }
    backgroundProtectionActive = true;
    return result;
  }

  async function stopBackgroundProtection() {
    if(emergencyStops.has(runningController)){const stopped=await waitEmergencyStop(runningController);if(stopped?.ok)return stopped.protection||{ok:true,active:false};}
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
    beforeStop: async()=>{if(runningController?.signal.aborted)await waitEmergencyStop(runningController);},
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
    border: '1px solid var(--pos-ui-border-c6d0d7, #c6d0d7)',
    borderRadius: '9px',
    background: 'var(--pos-ui-surface-debug, rgba(255,255,255,.97))',
    color: 'var(--pos-ui-text-263238, #263238)',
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
  Object.assign(debugTitle.style, { fontWeight: '700', color: 'var(--pos-ui-text-0079b8, #0079b8)' });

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
    color: 'var(--pos-ui-text-69767d, #69767d)',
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
  Object.assign(debugElapsed.style, { color: 'var(--pos-ui-text-53616a, #53616a)' });

  const debugUpdated = document.createElement('div');
  debugUpdated.id = DEBUG_UPDATED_ID;
  debugUpdated.textContent = 'Última atualização: ' + formatClock(new Date());
  Object.assign(debugUpdated.style, { color: 'var(--pos-ui-text-53616a, #53616a)' });

  debugBackgroundStatus = document.createElement('div');
  debugBackgroundStatus.textContent = 'Segundo plano: proteção inativa';
  Object.assign(debugBackgroundStatus.style, { color: 'var(--pos-ui-text-53616a, #53616a)', marginTop: '3px', fontSize: '11px' });

  const debugLogRow = document.createElement('div');
  Object.assign(debugLogRow.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginTop: '7px',
    paddingTop: '7px',
    borderTop: '1px solid var(--pos-ui-border-e1e7eb, #e1e7eb)'
  });

  debugLogStatus = document.createElement('div');
  debugLogStatus.id = DEBUG_LOG_STATUS_ID;
  debugLogStatus.textContent = 'Logs: verificando autorização...';
  debugLogStatus.title = diagnosticApi.EXPECTED_DIRECTORY;
  Object.assign(debugLogStatus.style, { color: 'var(--pos-ui-text-53616a, #53616a)', fontSize: '11px', minWidth: '0', flex: '1 1 auto', overflowWrap: 'anywhere' });

  debugLogAuthorize = document.createElement('button');
  debugLogAuthorize.id = DEBUG_LOG_AUTH_ID;
  debugLogAuthorize.type = 'button';
  debugLogAuthorize.textContent = 'Autorizar pasta de logs';
  debugLogAuthorize.title = 'Selecione exatamente: ' + diagnosticApi.EXPECTED_DIRECTORY;
  Object.assign(debugLogAuthorize.style, {
    flex: '0 0 auto',
    padding: '4px 7px',
    border: '1px solid var(--pos-ui-border-9eb5c3, #9eb5c3)',
    borderRadius: '5px',
    background: 'var(--pos-ui-bg-f7fbfd, #f7fbfd)',
    color: 'var(--pos-ui-text-00659a, #00659a)',
    fontFamily: 'Arial, sans-serif',
    fontSize: '10px',
    cursor: 'pointer'
  });

  debugLogRow.appendChild(debugLogStatus);
  debugLogRow.appendChild(debugLogAuthorize);

  const debugRecorderRow = document.createElement('div');
  Object.assign(debugRecorderRow.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '8px', paddingTop: '7px', borderTop: '1px solid var(--pos-ui-border-e1e7eb, #e1e7eb)' });

  debugRecorderStatus = document.createElement('div');
  debugRecorderStatus.textContent = 'Gravador: inativo';
  Object.assign(debugRecorderStatus.style, { color: 'var(--pos-ui-text-53616a, #53616a)', fontSize: '11px', minWidth: '0', flex: '1 1 auto', overflowWrap: 'anywhere' });

  debugRecorderButton = document.createElement('button');
  debugRecorderButton.id = DEBUG_RECORDER_ID;
  debugRecorderButton.type = 'button';
  debugRecorderButton.textContent = '● Gravar';
  debugRecorderButton.title = 'Grava ações, elementos HTML/Shadow DOM, mudanças, screenshots e comunicação do Protheus.';
  Object.assign(debugRecorderButton.style, {
    flex: '0 0 auto', padding: '4px 8px', border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', borderRadius: '5px',
    background: 'var(--pos-ui-bg-f7fbfd, #f7fbfd)', color: 'var(--pos-ui-text-0079b8, #0079b8)', fontFamily: 'Arial, sans-serif', fontSize: '10px', cursor: 'pointer', fontWeight: '700'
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
  (debugPanel.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(debugPanel));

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
    debugCancel.style.color = enabled ? 'var(--pos-ui-text-a12622, #a12622)' : 'var(--pos-ui-text-69767d, #69767d)';
    debugCancel.style.background = enabled ? 'var(--pos-ui-bg-fff1f0, #fff1f0)' : 'transparent';
    debugCancel.title = enabled ? 'Cancelar rotina em execução' : 'Fechar painel de debug';
    debugCancel.setAttribute('aria-label', debugCancel.title);
  }

  setCancelEnabled(false);

  debugTimer = window.setInterval(() => {
    if(runningController&&!runningController.signal.aborted)debugElapsed.textContent = 'Tempo nesta etapa: ' + formatElapsed(Date.now() - debugStepStartedAt);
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

    (toast.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(toast));
    window.setTimeout(() => toast.remove(), 6000);
  }

  function requestEmergencyStop(origin) {
    const activeController = runningController;
    if (activeController?.signal.aborted) return true;
    if (activeController && !activeController.signal.aborted) {
      runningAbortOrigin = origin === 'user-f11' ? 'user-f11' : origin==='user-shortcut'?'user-shortcut':'user-debug-x';
      const byF11 = runningAbortOrigin === 'user-f11';
      setDebugStatus(byF11 ? 'EMERGÊNCIA F11 — cancelando rotina imediatamente...' : 'Cancelando rotina...');
      diagnosticLogger.log(
        byF11 ? 'EMERGENCY_ABORT' : 'RUN_ABORT',
        byF11 ? 'F11 acionado; cancelamento imediato solicitado.' : runningAbortOrigin==='user-shortcut'?'Cancelamento solicitado pelo atalho alternativo.':'Cancelamento solicitado pelo X do painel de debug.',
        { origin: runningAbortOrigin, state: runtimeState() }
      );
      requestWorkerStop(activeController);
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
  const onDebugCancelDown=event=>{if(runningController&&event.button===0){event.preventDefault();event.stopPropagation();requestEmergencyStop('user-debug-x');}};
  debugCancel.addEventListener('pointerdown',onDebugCancelDown);

  const onEmergencyF11 = (event) => {
    if(!event||(event.type==='keyup'&&(!runningController||runningController.signal.aborted)))return;
    const alternate=event.ctrlKey&&event.shiftKey&&!event.altKey&&!event.metaKey&&event.code==='Digit9';
    if(!(event.key==='F11'||event.code==='F11'||alternate))return;
    if(alternate&&!runningController)return;
    try { event.preventDefault(); } catch (_) {}
    try { event.stopPropagation(); } catch (_) {}
    try { event.stopImmediatePropagation(); } catch (_) {}
    requestEmergencyStop(alternate?'user-shortcut':'user-f11');
  };
  const onEmergencyCommand=(message,sender,respond)=>{if(message?.type==='pos-protheus-emergency-command'&&sender.id===chrome.runtime.id){if(runningController)requestEmergencyStop('user-shortcut');respond({ok:true});}};
  chrome.runtime.onMessage.addListener(onEmergencyCommand);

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
      debugRecorderButton.style.background = 'var(--pos-ui-bg-f7fbfd, #f7fbfd)';
      debugRecorderButton.style.color = 'var(--pos-ui-text-0079b8, #0079b8)';
      debugRecorderButton.style.borderColor = 'var(--pos-ui-border-0079b8, #0079b8)';
    }
    if (menuRecorderButton) {
      menuRecorderButton.textContent = '● Gravador Geral';
      menuRecorderButton.style.color = 'var(--pos-ui-text-00659a, #00659a)';
      menuRecorderButton.style.background = 'var(--pos-ui-bg-f3f9fc, #f3f9fc)';
    }
    renderRecorderStatus();
  };

  const setRecorderButtonActive = () => {
    if (debugRecorderButton) {
      debugRecorderButton.textContent = '■ Parar e baixar';
      debugRecorderButton.style.background = 'var(--pos-ui-bg-fff1f0, #fff1f0)';
      debugRecorderButton.style.color = 'var(--pos-ui-text-a12622, #a12622)';
      debugRecorderButton.style.borderColor = 'var(--pos-ui-border-d87a72, #d87a72)';
    }
    if (menuRecorderButton) {
      menuRecorderButton.textContent = '■ Gravando — abrir Debug';
      menuRecorderButton.style.color = 'var(--pos-ui-text-a12622, #a12622)';
      menuRecorderButton.style.background = 'var(--pos-ui-bg-fff1f0, #fff1f0)';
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
      event:{x:event.clientX,y:event.clientY,button:event.button,detail:event.detail,defaultPrevented:event.defaultPrevented,timeStamp:event.timeStamp},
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
  window.addEventListener('keyup',onEmergencyF11,true);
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
    background: 'var(--pos-ui-bg-ffffff, #ffffff)',
    border: '1px solid var(--pos-ui-border-d4dbe0, #d4dbe0)',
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
        color: 'var(--pos-ui-text-17313f, #17313f)',
        marginBottom: '5px'
      });

      const subtitle = document.createElement('div');
      subtitle.textContent = 'Escolha como a rotina deve iniciar.';
      Object.assign(subtitle.style, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '12px',
        color: 'var(--pos-ui-text-667782, #667782)',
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
          border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',
          borderRadius: '10px',
          background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)',
          cursor: 'pointer',
          fontFamily: 'Arial, sans-serif',
          fontSize: '13px',
          color: 'var(--pos-ui-text-203844, #203844)',
          userSelect: 'none'
        });
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.style.width = '17px';
        checkbox.style.height = '17px';
        checkbox.style.accentColor = 'var(--pos-ui-accent-0079b8, #0079b8)';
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
          border: primary ? '1px solid var(--pos-ui-border-0079b8, #0079b8)' : '1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',
          borderRadius: '8px',
          background: primary ? '#0079b8' : 'var(--pos-ui-bg-ffffff, #ffffff)',
          color: primary ? '#ffffff' : 'var(--pos-ui-text-304650, #304650)',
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
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));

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

  // O PDF selecionado é validado antes de substituir o arquivo mensal.
  async function jorgeFileRequest(type, period, pdfBase64) {
    return new Promise((resolve,reject)=>{
      chrome.runtime.sendMessage({type,period,...(pdfBase64?{pdfBase64}:{})},response=>{
        const err=chrome.runtime.lastError;
        if(err||!response?.ok)reject(Error(err?.message||response?.error||'Helper do Plano Jorge indisponível.'));
        else resolve(response);
      });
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

  function renderLegacyReimbursementOptions(container, state, initialDelayMs, onDelay) {
      const option = document.createElement('label');
      Object.assign(option.style, {
        display: 'flex', alignItems: 'center', gap: '10px', padding: '12px',
        border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '10px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)',
        cursor: 'pointer', fontSize: '13px', color: 'var(--pos-ui-text-203844, #203844)', userSelect: 'none'
      });
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = state.showDataValidator === true;
      checkbox.style.width = '17px';
      checkbox.style.height = '17px';
      checkbox.style.accentColor = 'var(--pos-ui-accent-0079b8, #0079b8)';
      const optionText = document.createElement('span');
      optionText.textContent = 'Mostrar validador de dados';
      option.appendChild(checkbox);
      option.appendChild(optionText);

      const approvalOption = document.createElement('label');
      Object.assign(approvalOption.style, {
        display: 'flex', alignItems: 'center', gap: '10px', padding: '12px',
        marginTop: '10px', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '10px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)',
        cursor: 'pointer', fontSize: '13px', color: 'var(--pos-ui-text-203844, #203844)', userSelect: 'none'
      });
      const approvalCheckbox = document.createElement('input');
      approvalCheckbox.type = 'checkbox';
      approvalCheckbox.checked = state.startAtApproval === true;
      approvalCheckbox.style.width = '17px';
      approvalCheckbox.style.height = '17px';
      approvalCheckbox.style.accentColor = 'var(--pos-ui-accent-0079b8, #0079b8)';
      const approvalOptionText = document.createElement('span');
      approvalOptionText.textContent = 'Iniciar na etapa de aprovação';
      approvalOption.appendChild(approvalCheckbox);
      approvalOption.appendChild(approvalOptionText);

      const delayBox = document.createElement('div');
      Object.assign(delayBox.style, {
        marginTop: '12px', padding: '12px', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '10px',
        background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)'
      });
      const delayHeader = document.createElement('div');
      Object.assign(delayHeader.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '9px' });
      const delayLabel = document.createElement('span');
      delayLabel.textContent = 'Delay entre ações';
      Object.assign(delayLabel.style, { fontSize: '13px', color: 'var(--pos-ui-text-203844, #203844)', fontWeight: '700' });
      const delayValue = document.createElement('span');
      delayValue.textContent = initialDelayMs >= 1000 ? '1 s' : (initialDelayMs + ' ms');
      Object.assign(delayValue.style, { fontSize: '12px', color: 'var(--pos-ui-text-0079b8, #0079b8)', fontWeight: '700', minWidth: '58px', textAlign: 'right' });
      delayHeader.appendChild(delayLabel);
      delayHeader.appendChild(delayValue);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '100';
      slider.max = '1000';
      slider.step = '100';
      slider.value = String(initialDelayMs);
      slider.style.width = '100%';
      slider.style.accentColor = 'var(--pos-ui-accent-0079b8, #0079b8)';
      slider.setAttribute('aria-label', 'Delay entre ações');

      const delayScale = document.createElement('div');
      Object.assign(delayScale.style, { display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontSize: '10px', color: 'var(--pos-ui-text-71838c, #71838c)' });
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
        onDelay(value);
      });

      checkbox.addEventListener('change',()=>{state.showDataValidator=checkbox.checked;});
      approvalCheckbox.addEventListener('change',()=>{state.startAtApproval=approvalCheckbox.checked;});
      container.append(option,approvalOption,delayBox);
  }

  // Reembolso manual COR: cadastro, conferência e gravação autorizada.
  let reimbursementUiOpen = false;
  const reimbursementStorageKey = (environment, kind) => 'manualReimbursementV1.'+environment+'.'+kind;
  function reimbursementRead(key) {
    return new Promise((resolve,reject)=>{
      try { chrome.storage.local.get([key], data=>{
        const error=chrome.runtime.lastError;
        if(error) reject(Error(error.message)); else resolve(data?.[key]);
      }); } catch(error) { reject(error); }
    });
  }
  function reimbursementWrite(key,value) {
    return new Promise((resolve,reject)=>{
      try { chrome.storage.local.set({[key]:value},()=>{
        const error=chrome.runtime.lastError;
        if(error) reject(Error(error.message)); else resolve();
      }); } catch(error) { reject(error); }
    });
  }
  function reimbursementText(text,style={}) {
    const element=document.createElement('div');element.textContent=text;Object.assign(element.style,style);return element;
  }
  function reimbursementField(container,label,control) {
    const wrapper=document.createElement('label');Object.assign(wrapper.style,{display:'block',fontSize:'12px',fontWeight:'700',marginBottom:'10px',minWidth:'0'});
    wrapper.append(reimbursementText(label,{marginBottom:'5px'}),control);container.append(wrapper);
    Object.assign(control.style,{width:'100%',minWidth:'0',boxSizing:'border-box',padding:'9px',border:'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',borderRadius:'7px',fontFamily:'Arial,sans-serif',fontSize:'13px',color:'var(--pos-ui-text-203844, #203844)',background:'var(--pos-ui-bg-fff, #fff)'});
    control.setAttribute('aria-label',label);return control;
  }
  function reimbursementInput(placeholder='',maxLength) {
    const input=document.createElement('input');input.type='text';input.placeholder=placeholder;if(maxLength)input.maxLength=maxLength;return input;
  }
  function reimbursementActions(container,buttons) {
    const actions=document.createElement('div');Object.assign(actions.style,{display:'flex',justifyContent:'flex-end',flexWrap:'wrap',gap:'8px',marginTop:'14px'});
    actions.append(...buttons);container.append(actions);return actions;
  }
  function reimbursementError(container) {
    const error=reimbursementText('',{color:'var(--pos-ui-text-a12622, #a12622)',fontSize:'12px',minHeight:'16px',marginTop:'8px'});error.setAttribute('role','status');container.append(error);return error;
  }
  async function showManualReimbursementRoutine(item,routine) {
    if(reimbursementUiOpen||runningController||generalRecorderActive||document.getElementById(RUN_OPTIONS_ID)||!['corretora','administradora'].includes(protheusEnvironment)||!invoiceEnvironmentConfirmed())return;
    reimbursementUiOpen=true;closeMenu();
    const env=protheusEnvironment, company=env==='administradora'?'Administradora':'Corretora', shortCompany=env==='administradora'?'ADM':'COR', key=reimbursementStorageKey(env,'collaborators'), delayKey=reimbursementStorageKey(env,'stepDelayMs');
    let modal=null;
    try {
      let collaborators=[],expenseTypes=[],storedDelay,rosterError='';
      const typesKey='manualReimbursementV1.shared.expenseTypes';
      try {const saved=await reimbursementRead(key);collaborators=saved===undefined?api.getReimbursementDefaultCollaborators(env):api.normalizeReimbursementCollaborators(saved);storedDelay=await reimbursementRead(delayKey);const savedTypes=await reimbursementRead(typesKey);expenseTypes=savedTypes===undefined?api.getReimbursementDefaultExpenseTypes():api.normalizeReimbursementExpenseTypes(savedTypes);}
      catch(error){rosterError=String(error.message||error);}
      let legacyDelay=await loadSoomarStepDelayPreference();
      if(runningController||generalRecorderActive||document.getElementById(RUN_OPTIONS_ID)||!invoiceEnvironmentConfirmed())return;
      modal=invoiceModal('Reembolso','Configuração da rotina');
      const {backdrop,card,subtitle}=modal;
      Object.assign(card.style,{width:'min(690px,94vw)',maxHeight:'88vh',overflowY:'auto'});
      const title=card.firstElementChild;
      const body=document.createElement('div');card.append(body);
      let closed=false,busy=false,resolveClosed;
      const finished=new Promise(resolve=>{resolveClosed=resolve;});
      const close=(choice=null)=>{if(closed||busy)return;closed=true;backdrop.remove();resolveClosed(choice);};
      const changePage=(heading,sub)=>{if(closed)return;title.textContent=heading;card.setAttribute('aria-label',heading);subtitle.textContent=sub;body.replaceChildren();card.scrollTop=0;};
      let delay=api.normalizeSoomarStepDelayMs(storedDelay??200);
      const blankExpense=()=>({dateText:'',typeCode:'',description:'',value:'',receiptNumber:'',observation:''});
      const blankDraft=()=>({collaboratorCode:'',rows:[blankExpense()],attachments:[]});
      const drafts=[blankDraft()];let activeDraft=0,draft=drafts[0];
      const tabBar=document.createElement('div');tabBar.setAttribute('role','tablist');tabBar.setAttribute('aria-label','Reembolsos do lote');Object.assign(tabBar.style,{display:'none',gap:'4px',alignItems:'flex-end',overflowX:'auto',padding:'0 12px',boxSizing:'border-box',maxWidth:'96vw'});
      const shell=document.createElement('div');Object.assign(shell.style,{maxWidth:'96vw',display:'flex',flexDirection:'column'});backdrop.append(shell);shell.append(tabBar,card);
      const pickAttachments=()=>new Promise((resolve,reject)=>{try{chrome.runtime.sendMessage({type:'pos-protheus-reimbursement-pick',environment:env},result=>{const error=chrome.runtime.lastError;if(error||!result?.ok)reject(Error(error?.message||result?.error||'Seletor indisponível.'));else resolve(result);});}catch(e){reject(e);}}); 
      let activeTab='manual',ignoreAttachments=false;
      const legacyStates={jorge:{showDataValidator:false,startAtApproval:false,jorgeFile:null,jorgeFileError:false},soomar:{showDataValidator:false,startAtApproval:false}};
      const banner=()=>body.append(reimbursementText((ignoreAttachments?'Anexos ignorados. A rotina grava todos os reembolsos e prepara a aprovação.':'A rotina grava, abre os Anexos para envio manual e aguarda Continuar. Ao final, prepara a aprovação.'),{padding:'9px 11px',borderRadius:'7px',background:'var(--pos-ui-bg-eef6fb, #eef6fb)',fontSize:'12px',marginBottom:'14px'}));
      const showSetup=()=>{
        tabBar.style.display='none';card.style.maxHeight='88vh';
        changePage('Reembolso','Escolha a rotina e as opções desta execução.');
        card.style.width='min(790px,94vw)';
        const layout=document.createElement('div');Object.assign(layout.style,{display:'grid',gridTemplateColumns:'155px minmax(0,1fr)',gap:'16px'});body.append(layout);
        const tabs=document.createElement('div');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Rotinas de reembolso');tabs.setAttribute('aria-orientation','vertical');Object.assign(tabs.style,{display:'flex',flexDirection:'column',gap:'6px',borderRight:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',paddingRight:'10px'});layout.append(tabs);
        const settings=document.createElement('div');settings.id='positiva-reimbursement-tabpanel';settings.setAttribute('role','tabpanel');settings.setAttribute('aria-labelledby','positiva-reimbursement-tab-'+activeTab);layout.append(settings);
        const tabDefs=env==='corretora'?[['manual','Reembolso'],['jorge','Plano Jorge Geraldo'],['soomar','Soomar']]:[['manual','Reembolso']];
        for(const [id,label] of tabDefs){const tab=invoiceButton(label,activeTab===id);tab.id='positiva-reimbursement-tab-'+id;tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(activeTab===id));tab.setAttribute('aria-controls',settings.id);Object.assign(tab.style,{height:'auto',minHeight:'36px',padding:'9px',textAlign:'left',whiteSpace:'normal'});tab.addEventListener('click',()=>{if(!busy){activeTab=id;showSetup();}});tabs.append(tab);}
        if(activeTab!=='manual'){
          const tab=activeTab,state=legacyStates[tab];
          const jorgePeriod=tab==='jorge'?api.getSoomarPeriodInfo(new Date()):null;
          let chooseJorge=null,useExisting=null,jorgeStatus=null;
          if(jorgePeriod){
            const month=String(jorgePeriod.month).padStart(2,'0'),periodText=month+'/'+jorgePeriod.year;
            const panel=document.createElement('div');Object.assign(panel.style,{padding:'12px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'9px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)',marginBottom:'12px'});
            panel.append(reimbursementText('PDF do Plano Jorge — '+periodText,{fontSize:'13px',fontWeight:'700'}),reimbursementText('Selecione o comprovante de pagamento do mês. A rotina valida o período e copia para Reembolso Plano jorge como '+month+'.pdf. O original é preservado.',{fontSize:'12px',margin:'7px 0 10px'}));
            chooseJorge=invoiceButton('Selecionar PDF',true);useExisting=invoiceButton('Usar PDF da pasta',false);
            const line=document.createElement('div');Object.assign(line.style,{display:'flex',gap:'8px',flexWrap:'wrap'});line.append(chooseJorge,useExisting);panel.append(line);
            jorgeStatus=reimbursementText(state.jorgeFile?'Pronto: '+state.jorgeFile.pdfName+' · '+state.jorgeFile.paymentDate:state.jorgeFileError?'Selecione um PDF válido ou escolha usar o arquivo da pasta.':'Nenhum novo PDF selecionado. Se iniciar, será usado '+month+'.pdf da pasta habitual.',{fontSize:'12px',marginTop:'8px',overflowWrap:'anywhere'});jorgeStatus.setAttribute('role','status');panel.append(jorgeStatus);settings.append(panel);
          }
          renderLegacyReimbursementOptions(settings,state,legacyDelay,value=>{legacyDelay=value;});
          const error=reimbursementError(settings),cancel=invoiceButton('Cancelar',false),start=invoiceButton('Iniciar',true);
          if(jorgePeriod){
            const refreshJorgeButtons=()=>{start.disabled=busy||state.jorgeFileError;chooseJorge.disabled=busy;useExisting.disabled=busy;cancel.disabled=busy;};
            useExisting.onclick=()=>{if(busy||closed)return;state.jorgeFile=null;state.jorgeFileError=false;error.textContent='';jorgeStatus.textContent='Será usado o PDF do mês já existente na pasta habitual.';refreshJorgeButtons();};
            chooseJorge.onclick=async()=>{
              if(busy||closed||!invoiceEnvironmentConfirmed())return;
              busy=true;refreshJorgeButtons();error.textContent='';jorgeStatus.textContent='Selecionando comprovante…';
              try{
                const selected=await jorgeFileRequest('pos-protheus-jorge-file-select',jorgePeriod.period);
                if(closed||!backdrop.isConnected||!invoiceEnvironmentConfirmed())return;
                if(selected.cancelled){jorgeStatus.textContent=state.jorgeFile?'Pronto: '+state.jorgeFile.pdfName+' · '+state.jorgeFile.paymentDate:state.jorgeFileError?'Selecione um PDF válido ou use o arquivo da pasta.':'Seleção cancelada. Nenhum arquivo alterado.';return;}
                const extracted=api.extractJorgeReimbursementFromPdfBase64(selected.pdfBase64,jorgePeriod.period);
                api.buildJorgeReimbursementPreview(extracted,new Date(jorgePeriod.year,jorgePeriod.month-1,1));
                if(api.getSoomarPeriodInfo(new Date()).period!==jorgePeriod.period)throw Error('O mês mudou. Reabra a configuração.');
                const imported=await jorgeFileRequest('pos-protheus-jorge-file-import',jorgePeriod.period,selected.pdfBase64);
                if(imported.period!==jorgePeriod.period||imported.pdfName!==String(jorgePeriod.month).padStart(2,'0')+'.pdf'||!(/^[a-f0-9]{64}$/.test(imported.fingerprint||'')))throw Error('A cópia do PDF não foi confirmada.');
                state.jorgeFile={period:imported.period,pdfName:imported.pdfName,fingerprint:imported.fingerprint,paymentDate:extracted.paymentDate};state.jorgeFileError=false;
                jorgeStatus.textContent='Pronto: '+imported.pdfName+' · '+extracted.paymentDate+' · '+formatSoomarMoney(extracted.valueCents)+(imported.backupCreated?' · Arquivo anterior preservado em Backups.':'');
              }catch(e){state.jorgeFileError=true;error.textContent=String(e.message||e);jorgeStatus.textContent='Importação não confirmada. Selecione novamente ou use o PDF da pasta.';}
              finally{busy=false;refreshJorgeButtons();}
            };
            refreshJorgeButtons();
          }
          cancel.addEventListener('click',()=>close());start.addEventListener('click',async()=>{
            if(busy||closed||runningController||generalRecorderActive||!invoiceEnvironmentConfirmed()||(jorgePeriod&&state.jorgeFileError))return;
            busy=true;start.disabled=true;cancel.disabled=true;if(chooseJorge){chooseJorge.disabled=true;useExisting.disabled=true;}
            try {const ok=await saveSoomarStepDelayPreference(legacyDelay);if(!ok)throw Error('Não foi possível salvar o delay.');
              if(!backdrop.isConnected||runningController||generalRecorderActive||!invoiceEnvironmentConfirmed()){busy=false;close();return;}
              busy=false;close({tab,options:{...state,stepDelayMs:legacyDelay}});
            }catch(e){error.textContent=String(e.message||e);}
            finally{busy=false;start.disabled=!!(jorgePeriod&&state.jorgeFileError);cancel.disabled=false;if(chooseJorge){chooseJorge.disabled=false;useExisting.disabled=false;}}
          });reimbursementActions(settings,[cancel,start]);return;
        }
        settings.append(reimbursementText((ignoreAttachments?'Anexos ignorados. A rotina grava todos os reembolsos e prepara a aprovação.':'A rotina grava, abre os Anexos para envio manual e aguarda Continuar. Ao final, prepara a aprovação.'),{padding:'9px 11px',borderRadius:'7px',background:'var(--pos-ui-bg-eef6fb, #eef6fb)',fontSize:'12px',marginBottom:'14px'}));
        const delayBox=document.createElement('div');Object.assign(delayBox.style,{padding:'12px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'10px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)',marginBottom:'12px'});
        const heading=document.createElement('div');Object.assign(heading.style,{display:'flex',justifyContent:'space-between',fontSize:'13px',fontWeight:'700'});
        const delayValue=reimbursementText(delay>=1000?'1 s':delay+' ms',{color:'var(--pos-ui-text-0079b8, #0079b8)'});
        heading.append(reimbursementText('Delay entre ações'),delayValue);
        const slider=document.createElement('input');slider.type='range';slider.min='100';slider.max='1000';slider.step='100';slider.value=String(delay);slider.setAttribute('aria-label','Delay entre ações');Object.assign(slider.style,{width:'100%',accentColor:'var(--pos-ui-accent-0079b8, #0079b8)'});
        const scale=document.createElement('div');Object.assign(scale.style,{display:'flex',justifyContent:'space-between',fontSize:'10px',color:'var(--pos-ui-text-71838c, #71838c)'});scale.append(reimbursementText('100 ms'),reimbursementText('1 s'));
        slider.addEventListener('input',()=>{delay=api.normalizeSoomarStepDelayMs(slider.value);delayValue.textContent=delay>=1000?'1 s':delay+' ms';});delayBox.append(heading,slider,scale);settings.append(delayBox);
        const skipLabel=document.createElement('label');skipLabel.style.cssText='display:flex;gap:8px;align-items:center;margin:12px 0;font-size:13px;font-weight:700';const skip=document.createElement('input');skip.type='checkbox';skip.checked=ignoreAttachments;skip.setAttribute('aria-label','Ignorar anexos');skip.onchange=()=>{ignoreAttachments=skip.checked;if(ignoreAttachments)for(const d of drafts)d.attachments=[];};skipLabel.append(skip,document.createTextNode('Ignorar anexos'));settings.append(skipLabel);
        const listButton=invoiceButton('Lista de colaboradores',false);listButton.addEventListener('click',()=>{if(!busy)showRoster();});
        const listLine=document.createElement('div');Object.assign(listLine.style,{display:'flex',alignItems:'center',gap:'10px',flexWrap:'wrap'});listLine.append(listButton,reimbursementText(collaborators.length+' cadastrado(s) na '+shortCompany,{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)'}));settings.append(listLine);
        const typeButton=invoiceButton('Lista de tipos de despesa',false);typeButton.onclick=()=>{if(!busy)showRoster(true);};const typeLine=document.createElement('div');Object.assign(typeLine.style,{display:'flex',gap:'10px',alignItems:'center',flexWrap:'wrap',marginTop:'8px'});typeLine.append(typeButton,reimbursementText(expenseTypes.length+' tipo(s) · ADM e COR',{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)'}));settings.append(typeLine);
        const error=reimbursementError(settings),cancel=invoiceButton('Cancelar',false),start=invoiceButton('Iniciar',true);
        if(rosterError){error.textContent='Não foi possível carregar a lista: '+rosterError;listButton.disabled=true;typeButton.disabled=true;start.disabled=true;}
        cancel.addEventListener('click',()=>close());start.addEventListener('click',async()=>{
          if(busy||closed)return;
          if(!collaborators.length||!expenseTypes.length){error.textContent='Cadastre ao menos um colaborador e um tipo de despesa.';return;}
          busy=true;start.disabled=true;listButton.disabled=true;cancel.disabled=true;
          try {await reimbursementWrite(delayKey,delay);if(!backdrop.isConnected||!invoiceEnvironmentConfirmed()){closed=true;backdrop.remove();resolveClosed();return;}showForm();}
          catch(e){error.textContent='Não foi possível salvar a configuração: '+String(e.message||e);}
          finally{busy=false;start.disabled=false;listButton.disabled=false;cancel.disabled=false;}
        });reimbursementActions(settings,[cancel,start]);
      };
      const showRoster=(isTypes=false)=>{
        const width=isTypes?3:6,entity=isTypes?'tipo de despesa':'colaborador';
        // Subjanela real: fica sobre a configuração, mantendo o slider e o formulário originais.
        const sub=invoiceModal(isTypes?'Lista de tipos de despesa':'Lista de colaboradores',isTypes?'Cadastro compartilhado entre ADM e COR.':'Cadastro local exclusivo da '+company+'.');
        sub.backdrop.id=RUN_OPTIONS_ID+'-reimbursement-roster';
        backdrop.append(sub.backdrop);card.hidden=true;
        const rosterCard=sub.card;Object.assign(rosterCard.style,{width:'min(650px,94vw)',maxHeight:'88vh',overflowY:'auto'});
        let working=(isTypes?expenseTypes:collaborators).map(r=>({...r})),saving=false;
        const search=reimbursementField(rosterCard,isTypes?'Pesquisar por código ou descrição':'Pesquisar por código ou nome',reimbursementInput('Pesquisar...'));
        const scroll=document.createElement('div');Object.assign(scroll.style,{maxHeight:'255px',overflowY:'auto',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px',marginBottom:'12px'});rosterCard.append(scroll);
        const status=reimbursementText('',{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)',marginBottom:'10px'});rosterCard.append(status);
        rosterCard.append(reimbursementText('Adicionar '+entity,{fontSize:'14px',fontWeight:'700',margin:'12px 0 9px'}));
        const fields=document.createElement('div');Object.assign(fields.style,{display:'grid',gridTemplateColumns:'minmax(95px,1fr) minmax(0,3fr)',gap:'10px'});rosterCard.append(fields);
        const code=reimbursementField(fields,'Número',reimbursementInput(isTypes?'054':'000031',width));code.inputMode='numeric';
        const name=reimbursementField(fields,isTypes?'Descrição':'Nome',reimbursementInput(isTypes?'Descrição do tipo':'Nome do colaborador'));
        const add=invoiceButton('Adicionar',true);rosterCard.append(add);
        const error=reimbursementError(rosterCard),cancel=invoiceButton('Voltar sem salvar',false),save=invoiceButton('Salvar lista',true);
        const render=()=>{
          scroll.replaceChildren();const query=search.value.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
          const shown=working.filter(r=>(r.code+' '+r.name).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(query));
          for(const r of shown){const line=document.createElement('div');Object.assign(line.style,{display:'grid',gridTemplateColumns:'68px minmax(0,1fr) auto',alignItems:'center',gap:'8px',padding:'7px 9px',borderBottom:'1px solid var(--pos-ui-border-e6edf0, #e6edf0)',fontSize:'12px'});
            const remove=invoiceButton('Excluir',false);remove.style.minWidth='62px';remove.style.height='28px';remove.style.padding='0 8px';remove.setAttribute('aria-label','Excluir '+r.code+' — '+r.name);remove.addEventListener('click',()=>{if(saving)return;working=working.filter(x=>x.code!==r.code);error.textContent='';render();});
            line.append(reimbursementText(r.code,{fontWeight:'700'}),reimbursementText(r.name,{overflowWrap:'anywhere'}),remove);scroll.append(line);}
          if(!shown.length)scroll.append(reimbursementText('Nenhum '+entity+' encontrado.',{padding:'12px',fontSize:'12px'}));status.textContent=shown.length+' de '+working.length+(isTypes?' tipo(s).':' colaborador(es).');
        };
        const back=()=>{sub.backdrop.remove();card.hidden=false;showSetup();};
        search.addEventListener('input',render);add.addEventListener('click',()=>{if(saving)return;const n=code.value.trim(),label=name.value.trim();
          if(!/^\d+$/.test(n)||n.length>width||!label){error.textContent='Informe um número de até '+width+' dígitos e '+(isTypes?'uma descrição.':'um nome.');return;}
          const padded=n.padStart(width,'0');if(working.some(r=>r.code===padded)){error.textContent='Este código já está cadastrado.';return;}
          working.push({code:padded,name:label});working.sort((a,b)=>a.code.localeCompare(b.code));code.value='';name.value='';search.value='';error.textContent='';render();});
        cancel.addEventListener('click',()=>{if(!saving)back();});
        save.addEventListener('click',async()=>{if(saving)return;saving=true;save.disabled=true;cancel.disabled=true;add.disabled=true;try{
          const valid=isTypes?api.normalizeReimbursementExpenseTypes(working):api.normalizeReimbursementCollaborators(working);await reimbursementWrite(isTypes?typesKey:key,valid);if(isTypes)expenseTypes=valid;else{collaborators=valid;for(const d of drafts)if(d.collaboratorCode&&!valid.some(r=>r.code===d.collaboratorCode))d.collaboratorCode='';}
          if(backdrop.isConnected)back();
        }catch(e){error.textContent='Falha ao salvar lista: '+String(e.message||e);}finally{saving=false;save.disabled=false;cancel.disabled=false;add.disabled=false;}});
        reimbursementActions(rosterCard,[cancel,save]);render();search.focus();
      };
      const showForm=()=>{
        draft=drafts[activeDraft];changePage('Reembolso — despesas','Selecione um colaborador e informe uma ou mais despesas.');card.style.width='min(1250px,96vw)';card.style.maxHeight='84vh';banner();
        tabBar.replaceChildren();tabBar.style.display='flex';
        drafts.forEach((d,index)=>{const tab=invoiceButton('Reembolso '+(index+1),false);tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(index===activeDraft));Object.assign(tab.style,{flexShrink:'0',height:'30px',minWidth:'0',borderRadius:'9px 9px 0 0',background:index===activeDraft?'var(--pos-ui-bg-fff, #fff)':'var(--pos-ui-bg-dce7ec, #dce7ec)',borderBottom:index===activeDraft?'1px solid var(--pos-ui-border-fff, #fff)':'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)'});tab.onclick=()=>{if(!busy){activeDraft=index;showForm();}};tabBar.append(tab);});
        const plus=invoiceButton('+',false);plus.setAttribute('aria-label','Adicionar reembolso');Object.assign(plus.style,{minWidth:'28px',width:'28px',height:'26px',padding:'0',borderRadius:'8px 8px 0 0',flexShrink:'0'});plus.onclick=()=>{if(!busy){drafts.push(blankDraft());activeDraft=drafts.length-1;showForm();}};tabBar.append(plus);
        if(drafts.length>1){const removeTab=invoiceButton('Excluir reembolso',false);Object.assign(removeTab.style,{height:'26px',flexShrink:'0',minWidth:'0',padding:'0 8px',borderRadius:'8px 8px 0 0'});removeTab.onclick=()=>{if(!busy&&window.confirm('Excluir o reembolso '+(activeDraft+1)+' e suas despesas e comprovantes?')){drafts.splice(activeDraft,1);activeDraft=Math.min(activeDraft,drafts.length-1);showForm();}};tabBar.append(removeTab);}
        const typeMap=new Map(expenseTypes.map(r=>[r.code,r.name]));
        const typeList=document.createElement('datalist');typeList.id='positiva-reimbursement-types';for(const r of expenseTypes){const option=document.createElement('option');option.value=r.code;option.label=r.name;typeList.append(option);}body.append(typeList);
        const selected=document.createElement('select');const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Selecione um colaborador';placeholder.disabled=true;selected.append(placeholder);
        for(const row of collaborators){const option=document.createElement('option');option.value=row.code;option.textContent=row.code+' — '+row.name;selected.append(option);}
        reimbursementField(body,'Colaborador',selected);selected.value=draft.collaboratorCode||'';selected.addEventListener('change',()=>{draft.collaboratorCode=selected.value;});
        const scroll=document.createElement('div');Object.assign(scroll.style,{overflowX:'auto',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px'});body.append(scroll);
        const table=document.createElement('table');Object.assign(table.style,{width:'100%',minWidth:'990px',tableLayout:'fixed',borderCollapse:'collapse',fontSize:'12px'});scroll.append(table);
        const widths=['34px','116px','100px','18%','116px','112px','auto','78px'];
        const colgroup=document.createElement('colgroup');for(const width of widths){const col=document.createElement('col');col.style.width=width;colgroup.append(col);}table.append(colgroup);
        const head=document.createElement('thead'),hr=document.createElement('tr');head.append(hr);table.append(head);
        for(const label of ['Item','Data Despesa','Tipo Despesa','Descrição','Vlr. Despesa (R$)','Num. Recibo','Observação','']){const th=document.createElement('th');th.scope='col';th.textContent=label;Object.assign(th.style,{textAlign:'left',padding:'8px 5px',background:'var(--pos-ui-bg-eef6fb, #eef6fb)',fontSize:'11px',color:'var(--pos-ui-text-173847, #173847)'});hr.append(th);}
        const tbody=document.createElement('tbody');table.append(tbody);
        const controlsLine=document.createElement('div');Object.assign(controlsLine.style,{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'10px',marginTop:'10px'});body.append(controlsLine);
        const add=invoiceButton('+ Adicionar despesa',false),total=reimbursementText('',{fontWeight:'700',fontSize:'13px',color:'var(--pos-ui-text-173847, #173847)'});controlsLine.append(add,total);
        const clearFormError=()=>{const el=body.querySelector('[role="status"]');if(el)el.textContent='';};
        const refreshTotal=()=>{const cents=draft.rows.reduce((sum,row)=>sum+(api.parseManualReimbursementMoney(row.value)||0),0);total.textContent=draft.rows.length+' despesa(s) · Total: '+(Number.isSafeInteger(cents)?formatSoomarMoney(cents):'Valor inválido');};
        const renderRows=()=>{
          tbody.replaceChildren();
          draft.rows.forEach((row,i)=>{
            const tr=document.createElement('tr');tbody.append(tr);
            const cell=()=>{const td=document.createElement('td');Object.assign(td.style,{padding:'5px',verticalAlign:'top',borderBottom:'1px solid var(--pos-ui-border-e6edf0, #e6edf0)'});tr.append(td);return td;};cell().textContent=String(i+1);
            const controls={dateText:reimbursementInput('DD/MM/AAAA',10),typeCode:reimbursementInput('053',3),description:reimbursementInput('Descrição'),value:reimbursementInput('0,00'),receiptNumber:reimbursementInput('AAAAMMDD',8),observation:reimbursementInput('Observação')};
            controls.dateText.inputMode='numeric';controls.typeCode.inputMode='numeric';controls.value.inputMode='decimal';controls.receiptNumber.inputMode='numeric';
            const labels={dateText:'Data Despesa',typeCode:'Tipo Despesa (código)',description:'Descrição do tipo de despesa',value:'Vlr. Despesa (R$)',receiptNumber:'Num. Recibo',observation:'Observação'};
            row.description=typeMap.get(row.typeCode)||'';row.receiptNumber=api.reimbursementReceiptFromDate(row.dateText);
            controls.description.readOnly=true;controls.receiptNumber.readOnly=true;controls.description.tabIndex=-1;controls.receiptNumber.tabIndex=-1;controls.typeCode.setAttribute('list',typeList.id);
            const syncType=(pad=false)=>{let code=controls.typeCode.value.replace(/\D/g,'').slice(0,3);if(pad&&code)code=code.padStart(3,'0');controls.typeCode.value=code;row.typeCode=code;row.description=typeMap.get(code)||'';controls.description.value=row.description;controls.description.title=row.description;controls.typeCode.setAttribute('aria-invalid',String(code.length===3&&!typeMap.has(code)));};
            controls.typeCode.addEventListener('blur',()=>syncType(true));controls.typeCode.addEventListener('change',()=>syncType(true));controls.typeCode.addEventListener('keydown',e=>{if(e.key==='Tab')syncType(true);});
            for(const [key,control] of Object.entries(controls)){
              control.value=row[key];control.setAttribute('aria-label','Linha '+(i+1)+' — '+labels[key]);Object.assign(control.style,{width:'100%',minWidth:'0',boxSizing:'border-box',padding:'8px 5px',border:'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',borderRadius:'6px',fontFamily:'Arial,sans-serif',fontSize:'12px',color:'var(--pos-ui-text-203844, #203844)',background:'var(--pos-ui-bg-fff, #fff)'});cell().append(control);if(control.readOnly){control.style.background='var(--pos-ui-bg-f1f5f7, #f1f5f7)';control.style.color='var(--pos-ui-text-526b76, #526b76)';control.title=control.value;}
              control.addEventListener('input',()=>{
                if(key==='dateText'){const digits=control.value.replace(/\D/g,'').slice(0,8);control.value=digits.replace(/^(\d{2})(\d)/,'$1/$2').replace(/^(\d{2}\/\d{2})(\d)/,'$1/$2');const next=api.reimbursementReceiptFromDate(control.value);controls.receiptNumber.value=next;row.receiptNumber=next;}
                if(key==='typeCode')syncType();else if(!control.readOnly)row[key]=control.value;else control.value=row[key];clearFormError();if(key==='value')refreshTotal();
              });
            }
            const remove=invoiceButton('Excluir',false);Object.assign(remove.style,{minWidth:'0',width:'100%',height:'32px',padding:'0 6px'});remove.setAttribute('aria-label','Excluir despesa '+(i+1));remove.disabled=draft.rows.length===1;remove.addEventListener('click',()=>{if(draft.rows.length>1){draft.rows.splice(i,1);clearFormError();renderRows();}});cell().append(remove);
          });refreshTotal();
        };
        add.addEventListener('click',()=>{draft.rows.push(blankExpense());clearFormError();renderRows();tbody.lastElementChild?.querySelector('input')?.focus();});renderRows();
        const error=reimbursementError(body),cancel=invoiceButton('Cancelar',false),back=invoiceButton('Voltar',false),review=invoiceButton('Conferir',true);
        if(!ignoreAttachments){
        const attachmentBox=document.createElement('div');Object.assign(attachmentBox.style,{marginTop:'15px',padding:'10px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)'});body.append(attachmentBox);attachmentBox.append(reimbursementText('Comprovantes deste reembolso',{fontWeight:'700',fontSize:'13px',marginBottom:'8px'}));
        const pick=invoiceButton('+ Anexar arquivos',false),fileList=document.createElement('div');attachmentBox.append(pick,fileList);
        const renderFiles=()=>{fileList.replaceChildren();if(!draft.attachments.length)fileList.append(reimbursementText('Nenhum arquivo selecionado.',{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)',marginTop:'6px'}));draft.attachments.forEach((f,i)=>{const line=document.createElement('div');Object.assign(line.style,{display:'flex',justifyContent:'space-between',gap:'8px',alignItems:'center',marginTop:'6px'});const name=reimbursementText(f.fileName,{fontSize:'12px',overflowWrap:'anywhere'});name.title=f.path;const remove=invoiceButton('Excluir',false);remove.setAttribute('aria-label','Excluir comprovante '+(i+1));remove.onclick=()=>{if(!busy){draft.attachments.splice(i,1);renderFiles();}};line.append(name,remove);fileList.append(line);});};renderFiles();
        pick.onclick=async()=>{if(busy||closed)return;const target=draft;busy=true;for(const btn of [pick,cancel,back,review,add])btn.disabled=true;try{const result=await pickAttachments();if(closed||!backdrop.isConnected||!invoiceEnvironmentConfirmed())return;if(!result.cancelled){if(!Array.isArray(result.files))throw Error('Seletor retornou arquivos inválidos.');for(const f of result.files){if(typeof f.path!=='string'||!f.path||typeof f.fileName!=='string'||!f.fileName)throw Error('Caminho do comprovante inválido.');if(!target.attachments.some(x=>x.path.toLowerCase()===f.path.toLowerCase()))target.attachments.push({path:f.path,fileName:f.fileName});}renderFiles();error.textContent='';}}catch(e){error.textContent=String(e.message||e);}finally{busy=false;for(const btn of [pick,cancel,back,review,add])btn.disabled=false;}};
        }else{body.append(reimbursementText('Anexos ignorados nesta execução.',{fontSize:'12px',marginTop:'10px',color:'var(--pos-ui-text-526b76, #526b76)'}));}
        cancel.addEventListener('click',()=>close());back.addEventListener('click',showSetup);review.addEventListener('click',()=>{try{const preview=api.buildManualReimbursementBatch(ignoreAttachments?drafts.map(d=>({...d,attachments:[]})):drafts,collaborators,expenseTypes);showReview(preview);}catch(e){error.textContent=String(e.message||e);}});
        reimbursementActions(body,[cancel,back,review]);selected.focus();
      };
      const showReview=(batch)=>{
        tabBar.style.display='none';changePage('Reembolso — conferência','Confira todos os reembolsos antes de autorizar a gravação.');card.style.width='min(1250px,96vw)';banner();
        for(const [index,preview] of batch.reimbursements.entries()){
        body.append(reimbursementText('Reembolso '+(index+1)+' · '+preview.collaboratorCode+' — '+preview.collaboratorName,{fontWeight:'700',fontSize:'14px',marginBottom:'12px'}));
        const scroll=document.createElement('div');Object.assign(scroll.style,{overflowX:'auto',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px'});body.append(scroll);
        const table=document.createElement('table');Object.assign(table.style,{width:'100%',minWidth:'850px',borderCollapse:'collapse',fontSize:'13px'});scroll.append(table);
        const addRow=(parent,values,header=false)=>{const tr=document.createElement('tr');parent.append(tr);for(const value of values){const c=document.createElement(header?'th':'td');c.textContent=String(value);Object.assign(c.style,{padding:'9px 7px',textAlign:'left',borderBottom:'1px solid var(--pos-ui-border-e6edf0, #e6edf0)',overflowWrap:'anywhere',background:header?'var(--pos-ui-bg-eef6fb, #eef6fb)':'var(--pos-ui-bg-fff, #fff)'});tr.append(c);}};
        const head=document.createElement('thead');table.append(head);addRow(head,['Item','Data Despesa','Tipo Despesa','Descrição','Vlr. Despesa (R$)','Num. Recibo','Observação'],true);
        const tbody=document.createElement('tbody');table.append(tbody);preview.rows.forEach((r,i)=>addRow(tbody,[i+1,r.dateText,r.typeCode,r.description,formatSoomarMoney(r.valueCents),r.receiptNumber,r.observation]));
        body.append(reimbursementText(preview.rows.length+' despesa(s) · Total: '+formatSoomarMoney(preview.totalCents),{fontWeight:'700',fontSize:'14px',textAlign:'right',marginTop:'12px'}));
        body.append(reimbursementText(ignoreAttachments?'Anexos ignorados':'Comprovantes para envio manual: '+(preview.attachments.map(f=>f.fileName).join(' · ')||'Nenhum selecionado'),{fontSize:'12px',overflowWrap:'anywhere',margin:'8px 0 18px'}));
        }
        body.append(reimbursementText(batch.reimbursements.length+' reembolso(s) · Total geral: '+formatSoomarMoney(batch.totalCents),{fontSize:'15px',fontWeight:'700',textAlign:'right'}));
        body.append(reimbursementText('Descrição apenas informativa: será preenchida pelo ERP. Qtd. KM e Valor KM permanecem em zero, conforme a rotina-base.',{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)',marginTop:'10px'}));
        body.append(reimbursementText((ignoreAttachments?'Nenhuma página de anexos será aberta.':'Envie os arquivos manualmente no File Manager, feche essa página e clique em Continuar no ERP.')+' Após todos os lançamentos, a rotina aprova e encerra cada reembolso automaticamente, após conferir as despesas e o total.',{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)',marginTop:'10px'}));
        const cancel=invoiceButton('Cancelar',false),back=invoiceButton('Editar',false),finish=invoiceButton(ignoreAttachments?'Lançar e preparar aprovação':'Lançar e anexar manualmente',true);cancel.addEventListener('click',()=>close());back.addEventListener('click',showForm);const error=reimbursementError(body);finish.addEventListener('click',async()=>{if(busy||closed)return;busy=true;finish.disabled=true;back.disabled=true;cancel.disabled=true;try{if(!invoiceEnvironmentConfirmed()||runningController)throw Error('Ambiente alterado ou rotina ativa.');const prepared={...batch,environment:env,ignoreAttachments,preparedAt:new Date().toISOString(),stage:'authorized',batchId:crypto.randomUUID(),progress:batch.reimbursements.map((_,i)=>({index:i+1,stage:'pendente'}))};await reimbursementWrite(reimbursementStorageKey(env,'lastPreparedBatch'),prepared);busy=false;close({tab:'manual',batch:prepared,options:{stepDelayMs:delay}});}catch(e){error.textContent='Não foi possível guardar os dados: '+String(e.message||e);}finally{busy=false;finish.disabled=false;back.disabled=false;cancel.disabled=false;}});reimbursementActions(body,[cancel,back,finish]);
      };
      showSetup();const choice=await finished;
      if(choice&&item&&routine&&!runningController&&!generalRecorderActive&&protheusEnvironment===env&&invoiceEnvironmentConfirmed()){
        if(choice.tab==='jorge')await runJorgeReimbursementRoutine(item,routine,choice.options);
        else if(choice.tab==='soomar')await runSoomarRoutine(item,routine,choice.options);
        else if(choice.tab==='manual')await runManualReimbursementRoutine(item,routine,choice.batch,choice.options);
      }
    } catch(error) {
      if(modal?.backdrop?.isConnected)modal.backdrop.remove();
      setDebugStatus('Reembolso: '+String(error.message||error));showDebugPanel();
    } finally {reimbursementUiOpen=false;}
  }


  // A espera é deliberadamente humana: nenhuma chamada de upload nem automação da janela externa.
  function waitManualReimbursementContinue(controller,message,ready){
    return new Promise((resolve,reject)=>{
      const row=document.createElement('div');row.setAttribute('data-positiva-invoice-editor','');row.style.cssText='margin-top:8px;padding-top:8px;border-top:1px solid var(--pos-ui-border-d8e1e6, #d8e1e6);pointer-events:auto';
      const text=reimbursementText(message,{fontSize:'12px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'35vh',overflowY:'auto'}),button=invoiceButton('Continuar',true),note=reimbursementText('',{fontSize:'11px',color:'var(--pos-ui-text-986014, #986014)'});
      button.style.cssText+=';width:100%;margin:8px 0';row.append(text,button,note);debugPanel.append(row);showDebugPanel();
      let done=false;const cleanup=()=>{done=true;row.remove();controller.signal.removeEventListener('abort',abort);};
      const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};
      button.onclick=()=>{if(done||controller.signal.aborted)return;let ok=false;try{ok=document.hasFocus()&&invoiceEnvironmentConfirmed()&&ready();}catch(_){}if(!ok){note.textContent='Retorne ao ERP e confira o registro ou conclua a ação solicitada antes de continuar.';return;}cleanup();resolve(true);};
      controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted)abort();
    });
  }
  async function runManualReimbursementRoutine(item,routine,batch,options){
    const env=protheusEnvironment;
    if(runningController||!['corretora','administradora'].includes(env)||batch?.environment!==env||!invoiceEnvironmentConfirmed()||!batch.reimbursements?.length)return;
    const controller=new AbortController(),signal=controller.signal,stepDelayMs=api.normalizeSoomarStepDelayMs(options?.stepDelayMs),original=routine.label,ignoreAttachments=batch.ignoreAttachments===true;
    let ownProtection=false,success=false,index=0;
    runningAbortOrigin='none';runningController=controller;item.disabled=true;showDebugPanel();setCancelEnabled(true);
    const check=()=>{if(signal.aborted)throw api.makeAbortError();if(protheusEnvironment!==env||!invoiceEnvironmentConfirmed())throw Error('Reembolso: ambiente original deixou de ser confirmado.');};
    const log=(category,message,data)=>diagnosticLogger.log(category,message,data);
    const status=message=>{const text=String(message||'').replace(/^SOOMAR\s*—/i,'REEMBOLSO —');item.textContent=text;setDebugStatus(text);log('STATUS',text,runtimeState());};
    const key=reimbursementStorageKey(env,'lastPreparedBatch');
    const stage=async value=>{batch.stage=value;batch.progress[index].stage=value;batch.progress[index].updatedAt=new Date().toISOString();log('REIMBURSEMENT_STAGE',value,{index:index+1,collaboratorCode:batch.reimbursements[index].collaboratorCode});await reimbursementWrite(key,batch);check();};
    const previousPointer=debugPanel.style.pointerEvents,previousCancel=debugCancel.style.pointerEvents;
    const protect=async()=>{check();if(!backgroundProtectionActive){await startBackgroundProtection();ownProtection=true;}check();};
    const passive=()=>{debugPanel.style.pointerEvents='none';debugCancel.style.pointerEvents='auto';};
    const manual=async(message,ready,resume=true)=>{check();if(ownProtection&&backgroundProtectionActive)await stopBackgroundProtection();check();debugPanel.style.pointerEvents='auto';try{await waitManualReimbursementContinue(controller,message,ready);check();}finally{passive();}if(resume)await protect();};
    const saved=[];
    try{
      await diagnosticLogger.startRun({version:EXTENSION_VERSION,visibility:document.visibilityState,focus:document.hasFocus(),extra:{routine:'reembolso-manual',environment:env,total:batch.reimbursements.length,stepDelayMs,batchId:batch.batchId,ignoreAttachments}});check();
      log('REIMBURSEMENT_BATCH','Lote autorizado pelo usuário.',{totalCents:batch.totalCents,ignoreAttachments,items:batch.reimbursements.map(r=>({collaboratorCode:r.collaboratorCode,rows:r.rows.length,totalCents:r.totalCents,attachments:ignoreAttachments?0:r.attachments.length}))});
      if(api.findSoomarExpenseGrid(document)||api.findSoomarCollaboratorCodeControl(document)||api.findSoomarFinalYesButton(document)||api.findSoomarPostSubmitCloseButton(document)||api.findSoomarApprovalDialog(document))throw Error('Reembolso: existe uma inclusão ou aprovação aberta. Retorne ao menu antes de iniciar.');
      const nav={signal,manualEnvironment:env,onStatus:status,onLog:log,stepDelayMs,onTrustedClick:(...args)=>{check();return sendTrustedClick(...args);},onTrustedDoubleClick:(...args)=>{check();return sendTrustedDoubleClick(...args);},onTrustedKey:(...args)=>{check();return sendTrustedKey(...args);},onTrustedText:(...args)=>{check();return sendTrustedText(...args);},checkEnvironment:check,onStage:stage};
      passive();await stage('preparando');await api.runSoomarEntryPreparation(document,nav);check();await protect();
      let before=null;
      await api.runSoomarPostParameterNavigation(document,{...nav,collaboratorCode:batch.reimbursements[0].collaboratorCode,onBeforeEntryOpen:async doc=>{before=await api.captureManualReimbursementBrowse(doc,nav);if(!before)throw Error('Listagem inicial não confirmada.');}});check();
      for(index=0;index<batch.reimbursements.length;index++){
        const expected=batch.reimbursements[index];check();
        if(index>0){await stage('preparando');before=await api.openManualReimbursementFromBrowse(document,expected.collaboratorCode,nav);check();}
        await stage('preenchendo');status('REEMBOLSO — '+(index+1)+'/'+batch.reimbursements.length+' · '+expected.collaboratorCode);
        const result=await api.runManualReimbursementSave(document,expected,nav);check();
        const opened=await api.openManualReimbursementAttachments(document,expected,before,{...nav,ignoreAttachments,
          onSavedSelection:async selected=>{if(saved.some(r=>r.identity.code===selected.code))throw Error('Código de reembolso repetido no lote.');batch.progress[index].selectedCode=selected.code;await reimbursementWrite(key,batch);check();}
        });check();
        const identity=opened.selected;saved.push({identity,rows:result.approvalRows});
        if(!ignoreAttachments){
          status('REEMBOLSO — anexos manuais · '+identity.code+' · aguardando Continuar.');await stage('aguardando-anexos-manuais');
          const names=(expected.attachments||[]).map(f=>f.fileName+'\n'+f.path).join('\n\n');
          await manual('Reembolso '+identity.code+' — '+identity.name+'\nAnexe os comprovantes manualmente, confira o envio, feche a página de Anexos e retorne ao ERP. Depois clique em Continuar.'+(names?'\n\nArquivos selecionados:\n'+names:''),()=>{const state=api.readManualReimbursementBrowse(document,true);return !api.findManualReimbursementAnexos(document)&&api.manualApprovalRecordMatches(state?.selected,identity);});
          log('REIMBURSEMENT_MANUAL_ATTACHMENTS','Usuário confirmou a conclusão manual dos anexos; upload não verificado automaticamente.',{code:identity.code});
        }
        await stage(ignoreAttachments?'gravado-sem-anexos':'anexos-confirmados-pelo-usuario');
      }
      index=saved.length-1;await stage('abrindo-aprovacao');
      await api.closeManualReimbursementBrowse(document,saved[index].identity,nav);check();
      for(index=0;index<saved.length;index++){
        const entry=saved[index];await stage('preparando-aprovacao');status('REEMBOLSO — aprovação '+(index+1)+'/'+saved.length+' · '+entry.identity.code);
        await api.runSoomarApprovalSelection(document,entry.rows,{...nav,manualApprovalRecord:entry.identity,onPositionApproval:async(identity,ready)=>{await manual('Localize e selecione o reembolso '+identity.code+' — '+identity.name+' na listagem de aprovação. Não clique em Analisar. Clique em Continuar.',ready);}});check();
        await stage('marcado-para-aprovacao');
        await stage('confirmando-aprovacao');
        await api.finalizeManualSoomarApproval(document,entry.rows,{...nav,manualApprovalRecord:entry.identity});check();
        await stage('aprovacao-encerrada');
      }
      batch.stage='concluido';await reimbursementWrite(key,batch);check();
      status('Lote concluído: '+saved.length+' reembolso(s) gravado(s) e aprovação encerrada.');
      await diagnosticLogger.stopRun('concluída',{batchId:batch.batchId,progress:batch.progress,ignoreAttachments,finalApprovalManual:false});success=true;
    }catch(error){
      const message=signal.aborted?'Reembolso cancelado.':String(error?.message||error);status(message+' Confira o ERP e o LOG antes de repetir.');
      batch.stage=signal.aborted?'interrompido':'erro';batch.error=message;
      try{await reimbursementWrite(key,batch);}catch(e){log('REIMBURSEMENT_JOURNAL_ERROR','Não foi possível atualizar o histórico local.',{message:String(e.message||e)});}
      await waitEmergencyStop(controller);await diagnosticLogger.stopRun(signal.aborted?'interrompida':'erro',{message,origin:runningAbortOrigin,progress:batch.progress});
    }finally{
      debugPanel.style.pointerEvents=previousPointer;debugCancel.style.pointerEvents=previousCancel;
      if(ownProtection)await stopBackgroundProtection().catch(()=>{});await waitEmergencyStop(controller);
      if(runningController===controller){runningController=null;runningAbortOrigin='none';setCancelEnabled(false);}
      item.disabled=false;item.textContent=original;if(success)hideDebugPanel();
    }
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
        width: 'min(960px, 94vw)', maxHeight: '88vh', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px'
      });

      const title = document.createElement('div');
      title.textContent = String(titleText || 'Soomar') + ' – Conferência de despesas';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });

      const subtitle = document.createElement('div');
      const unmapped = (preview.rows || []).filter((row) => !row.mappingFound).length;
      subtitle.textContent = (preview.rows || []).length + ' item(ns) com valor encontrados' + (unmapped ? ' • ' + unmapped + ' sem mapeamento' : ' • todos mapeados');
      Object.assign(subtitle.style, { fontSize: '12px', color: unmapped ? 'var(--pos-ui-text-a12622, #a12622)' : 'var(--pos-ui-text-526b76, #526b76)' });

      const textarea = document.createElement('textarea');
      textarea.readOnly = true;
      textarea.value = buildSoomarPreviewText(preview, source, titleText);
      Object.assign(textarea.style, {
        width: '100%', minHeight: '470px', maxHeight: '65vh', resize: 'vertical', boxSizing: 'border-box',
        border: '1px solid var(--pos-ui-border-cfdbe1, #cfdbe1)', borderRadius: '8px', padding: '12px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)',
        color: 'var(--pos-ui-text-16262d, #16262d)', fontFamily: 'Consolas, "Courier New", monospace', fontSize: '12px', lineHeight: '1.45'
      });

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end' });
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Continuar';
      Object.assign(close.style, {
        minWidth: '92px', height: '36px', border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });
      actions.appendChild(close);
      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(textarea);
      card.appendChild(actions);
      backdrop.appendChild(card);
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));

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
    item.style.background = 'var(--pos-ui-bg-eef6fb, #eef6fb)';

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
        item.style.color = 'var(--pos-ui-text-a12622, #a12622)';
      }
      window.setTimeout(() => {
        item.textContent = original;
        item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
      }, 3000);
    } finally {
      if (soomarOwnBackgroundProtection) {
        try { await stopBackgroundProtection(); } catch (_) {}
      }
      await waitEmergencyStop(runningController);runningController=null;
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
    item.style.background = 'var(--pos-ui-bg-eef6fb, #eef6fb)';

    try {
      const month = String(periodInfo.month).padStart(2, '0');
      const status = 'PLANO JORGE — procurando ' + month + '.pdf...';
      item.textContent = status;
      setDebugStatus(status);
      diagnosticLogger.log('STATUS', status, runtimeState());

      if(runOptions.jorgeFile&&runOptions.jorgeFile.period!==periodInfo.period)throw Error('O mês mudou após a seleção do PDF. Reabra a configuração.');
      const rawSource = await readJorgePdf(periodInfo.period);
      if (runningController.signal.aborted) throw api.makeAbortError();
      if(runOptions.jorgeFile&&rawSource.fingerprint!==runOptions.jorgeFile.fingerprint)throw Error('O PDF selecionado foi alterado na pasta. Selecione novamente antes de lançar.');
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
        item.style.color = 'var(--pos-ui-text-a12622, #a12622)';
      }
      window.setTimeout(() => {
        item.textContent = original;
        item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
      }, 3000);
    } finally {
      if (ownBackgroundProtection) {
        try { await stopBackgroundProtection(); } catch (_) {}
      }
      await waitEmergencyStop(runningController);runningController=null;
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
      background:'var(--pos-ui-bg-fff, #fff)', borderRadius:'13px', boxShadow:'0 18px 60px rgba(0,0,0,.32)',
      padding:'18px', boxSizing:'border-box', display:'flex', flexDirection:'column', gap:'10px', overflow:'hidden' });
    const title = document.createElement('h2');
    title.textContent = 'Modelos · Movimento Bancário';
    Object.assign(title.style, { fontSize:'18px', margin:'0', color:'var(--pos-ui-text-173847, #173847)' });
    const description = document.createElement('div');
    description.textContent = 'Cadastre as regras pelo histórico do Santander. As contas A–D são origem; E–H são destino. Todas as alterações ficam salvas neste navegador.';
    Object.assign(description.style, { fontSize:'12px', color:'var(--pos-ui-text-617580, #617580)', lineHeight:'1.5' });
    const note = document.createElement('div');
    Object.assign(note.style, { minHeight:'16px', fontSize:'12px', color:'var(--pos-ui-text-246b45, #246b45)' });
    const listWrap = document.createElement('div');
    Object.assign(listWrap.style, { flex:'1 1 auto', overflow:'auto', border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius:'8px', minHeight:'120px' });
    const table = document.createElement('table');
    Object.assign(table.style, { width:'100%', borderCollapse:'collapse', fontSize:'12px', color:'var(--pos-ui-text-1f3c48, #1f3c48)' });
    const thead = document.createElement('thead');
    const head = document.createElement('tr');
    for (const name of ['Histórico Santander','Tipo','Origem (A–D)','Destino (E–H)','Apelido','Leitura','Ação']) {
      const th = document.createElement('th'); th.textContent = name;
      Object.assign(th.style, { textAlign:'left', padding:'9px', background:'var(--pos-ui-bg-eaf3f7, #eaf3f7)', position:'sticky', top:'0', whiteSpace:'nowrap' });
      head.appendChild(th);
    }
    thead.appendChild(head);
    const tbody = document.createElement('tbody'); table.append(thead,tbody); listWrap.appendChild(table);
    const form = document.createElement('form');
    Object.assign(form.style, { border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius:'9px', padding:'10px',
      display:'grid', gridTemplateColumns:'repeat(4,minmax(0,1fr))', gap:'8px',
      overflowY:'auto', flexShrink:'1' });
    const fields = {};
    const makeInput = (name,key,span=1,choices) => {
      const label = document.createElement('label');
      Object.assign(label.style, { fontSize:'11px', color:'var(--pos-ui-text-4a606d, #4a606d)', gridColumn:'span '+span, display:'flex', flexDirection:'column', gap:'4px' });
      label.textContent = name;
      const input = choices ? document.createElement('select') : document.createElement('input');
      if (choices) for (const [value,text] of choices) {
        const option = document.createElement('option'); option.value=value; option.textContent=text; input.appendChild(option);
      } else input.type = 'text';
      Object.assign(input.style, { width:'100%', minWidth:'0', height:'30px', boxSizing:'border-box', border:'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',
        background:'var(--pos-ui-bg-fff, #fff)', borderRadius:'6px', padding:'5px', color:'var(--pos-ui-text-173847, #173847)', fontSize:'12px' });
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
      Object.assign(button.style, { fontSize:'12px', padding:'9px 13px', border:'1px solid '+(primary?'var(--pos-ui-border-0079b8, #0079b8)':'var(--pos-ui-border-bccbd3, #bccbd3)'),
        borderRadius:'7px', cursor:'pointer', background:primary?'#0079b8':'var(--pos-ui-bg-fff, #fff)', color:primary?'#fff':'var(--pos-ui-text-173847, #173847)', fontWeight:'700' });
      return button;
    };
    const reset = makeButton('Novo modelo'); const save = makeButton('Salvar modelo',true);
    const close = makeButton('Fechar'); const defaults = makeButton('Restaurar modelos padrão');
    formActions.append(reset, save); form.appendChild(formActions);
    // Mesmo botão Modelos: regras independentes de Contas a Receber.
    const recWrap=document.createElement('section');
    Object.assign(recWrap.style,{border:'1px solid var(--pos-ui-border-d5e4ed, #d5e4ed)',background:'var(--pos-ui-bg-f5fafc, #f5fafc)',
      borderRadius:'9px',padding:'10px',display:'flex',flexDirection:'column',gap:'8px'});
    const recHeading=document.createElement('div');
    recHeading.textContent='Contas a Receber · Mútuo ADM → COR';
    Object.assign(recHeading.style,{color:'var(--pos-ui-text-17455b, #17455b)',fontWeight:'700',fontSize:'13px'});
    const recForm=document.createElement('div');
    Object.assign(recForm.style,{display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:'8px'});
    const receivableFields={};
    for(const [key,label] of [['prefix','Prefixo'],['type','Tipo'],['nature','Natureza'],
      ['customer','Cliente'],['history','Histórico']]){
      const wrap=document.createElement('label');
      Object.assign(wrap.style,{fontSize:'11px',color:'var(--pos-ui-text-4a606d, #4a606d)',display:'flex',flexDirection:'column',gap:'3px'});
      wrap.textContent=label;
      const input=document.createElement('input');input.type='text';
      input.setAttribute('aria-label','Mútuo COR - '+label);
      Object.assign(input.style,{width:'100%',minWidth:'0',height:'30px',boxSizing:'border-box',
        border:'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',borderRadius:'6px',padding:'5px',fontSize:'12px'});
      wrap.append(input);recForm.append(wrap);receivableFields[key]=input;
    }
    const recActions=document.createElement('div');
    Object.assign(recActions.style,{display:'flex',justifyContent:'flex-end',gap:'8px'});
    const recReset=document.createElement('button');recReset.type='button';recReset.textContent='Restaurar mútuo padrão';
    const recSave=document.createElement('button');recSave.type='button';recSave.textContent='Salvar regra de mútuo';
    for(const button of [recReset,recSave])Object.assign(button.style,{padding:'7px 11px',borderRadius:'6px',
      border:'1px solid var(--pos-ui-border-b8cdda, #b8cdda)',cursor:'pointer',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-1b536d, #1b536d)',fontWeight:'700'});
    Object.assign(recSave.style,{background:'#0079b8',color:'#fff',borderColor:'var(--pos-ui-border-0079b8, #0079b8)'});
    const recNote=document.createElement('span');
    Object.assign(recNote.style,{fontSize:'11px',color:'var(--pos-ui-text-33754c, #33754c)',alignSelf:'center',marginRight:'auto'});
    recActions.append(recNote,recReset,recSave);
    recWrap.append(recHeading,recForm,recActions);
    const refreshReceivables=()=>{for(const key of Object.keys(receivableFields))
      receivableFields[key].value=receivableModel[key]||'';};
    recSave.addEventListener('click',async()=>{
      const next={};for(const key of Object.keys(receivableFields))next[key]=receivableFields[key].value.trim();
      try {receivableModel=await saveSantanderReceivablesMutuoModel(next);
        recNote.textContent='Regra salva.';recNote.style.color='var(--pos-ui-text-33754c, #33754c)';refreshReceivables();}
      catch(err){recNote.textContent=err.message;recNote.style.color='var(--pos-ui-text-b34138, #b34138)';}
    });
    recReset.addEventListener('click',async()=>{
      if(!window.confirm('Restaurar os valores padrão do mútuo ADM → COR?'))return;
      try{receivableModel=await saveSantanderReceivablesMutuoModel(api.getSantanderReceivablesMutuoDefaultModel());
        refreshReceivables();recNote.textContent='Padrão restaurado.';recNote.style.color='var(--pos-ui-text-33754c, #33754c)';}
      catch(err){recNote.textContent=err.message;recNote.style.color='var(--pos-ui-text-b34138, #b34138)';}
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
          Object.assign(td.style,{ padding:'8px',borderBottom:'1px solid var(--pos-ui-border-e4eaed, #e4eaed)',whiteSpace:'nowrap' });tr.appendChild(td);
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
      } catch(error) { note.textContent='Erro: '+error.message;note.style.color='var(--pos-ui-text-ae342d, #ae342d)'; }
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
    card.append(title,description,note,listWrap,form,recWrap,footer);overlay.appendChild(card);(overlay.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(overlay));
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
      try { const result=await action();if(signal.aborted)throw api.makeAbortError();return result; }
      finally { lastCompleted = Date.now(); }
    };
    return {
      click: (target, options) => run(() => sendTrustedClick(target, { issGuard: true, noScroll: options?.noScroll === true, settlementGridRow: options?.settlementGridRow, onPreDispatchBlocked:options?.onPreDispatchBlocked })),
      hover: (target) => run(() => sendTrustedHover(target)),
      doubleClick: (target, options) => run(() => sendTrustedDoubleClick(target,{issGuard:true,noScroll:options?.noScroll===true})),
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
      card.setAttribute('aria-label', 'Opções da Conciliação Santander');
      Object.assign(card.style, {
        width: 'min(500px, 94vw)', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif'
      });
      const title = document.createElement('div');
      title.textContent = 'Conciliação Santander';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });
      const subtitle = document.createElement('div');
      subtitle.textContent = isAdmin
        ? 'Conciliação completa: movimentos, tarifas/IOF e Contas a Pagar. ADM não processa comissões.'
        : 'Prévia geral: comissões para Teams, movimento bancário, Contas a Pagar e Contas a Receber. Selecione o que deseja pular.';
      Object.assign(subtitle.style, { marginTop: '5px', marginBottom: '14px', fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)', lineHeight: '1.5' });
      const dateBox = document.createElement('label');
      Object.assign(dateBox.style, { display:'flex', alignItems:'center', justifyContent:'space-between',
        gap:'14px', padding:'12px', marginBottom:'12px', background:'var(--pos-ui-bg-edf7fc, #edf7fc)',
        border:'1px solid var(--pos-ui-border-b8dbe9, #b8dbe9)', borderRadius:'9px', fontSize:'13px',fontWeight:'700', color:'var(--pos-ui-text-173847, #173847)' });
      const dateTitle = document.createElement('span');
      dateTitle.textContent = 'Data da conciliação';
      const dateInput = document.createElement('input');
      dateInput.type = 'date';
      dateInput.value = getSantanderPreviousBusinessDayIso();
      dateInput.setAttribute('aria-label', 'Data da conciliação Santander '+(isAdmin?'ADM':'COR'));
      Object.assign(dateInput.style, {fontSize:'13px',padding:'8px',border:'1px solid var(--pos-ui-border-a7c7d6, #a7c7d6)',
        borderRadius:'6px',color:'var(--pos-ui-text-173847, #173847)',background:'var(--pos-ui-bg-fff, #fff)',fontFamily:'Arial,sans-serif'});
      dateBox.append(dateTitle,dateInput);
      const dateError = document.createElement('div');
      Object.assign(dateError.style,{minHeight:'14px',fontSize:'11px',color:'var(--pos-ui-text-aa2a22, #aa2a22)',marginTop:'-8px',marginBottom:'8px'});
      const label = document.createElement('label');
      Object.assign(label.style, {
        display: 'flex', alignItems: 'center', gap: '9px', padding: '11px 12px', marginBottom: '8px',
        border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)',
        color: 'var(--pos-ui-text-203844, #203844)', fontSize: '13px', cursor: 'pointer', userSelect: 'none'
      });
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      Object.assign(checkbox.style, { width: '17px', height: '17px', accentColor: 'var(--pos-ui-accent-0079b8, #0079b8)' });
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
      Object.assign(titlesCheckbox.style, { width: '17px', height: '17px', accentColor: 'var(--pos-ui-accent-0079b8, #0079b8)' });
      const titlesText = document.createElement('span');
      titlesText.textContent = isAdmin
        ? 'Mostrar títulos encontrados no Protheus · ADM'
        : 'Mostrar títulos encontrados no Protheus';
      titlesLabel.append(titlesCheckbox, titlesText);
      const bankStepLabel = label.cloneNode(false);
      bankStepLabel.style.background = 'var(--pos-ui-bg-eaf4f9, #eaf4f9)';
      const bankStepCheckbox = document.createElement('input');
      bankStepCheckbox.type='checkbox'; bankStepCheckbox.checked=false;
      Object.assign(bankStepCheckbox.style,{width:'17px',height:'17px',accentColor:'var(--pos-ui-accent-0079b8, #0079b8)'});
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
      Object.assign(skipBankCheckbox.style,{width:'17px',height:'17px',accentColor:'var(--pos-ui-accent-0079b8, #0079b8)'});
      const skipBankText=document.createElement('span');skipBankText.textContent='Pular Movimento Bancário';
      skipBankLabel.append(skipBankCheckbox,skipBankText);
      const skipCommissionsLabel=label.cloneNode(false);
      const skipCommissionsCheckbox=document.createElement('input');
      skipCommissionsCheckbox.type='checkbox';skipCommissionsCheckbox.checked=false;
      Object.assign(skipCommissionsCheckbox.style,{width:'17px',height:'17px',accentColor:'var(--pos-ui-accent-0079b8, #0079b8)'});
      const skipCommissionsText=document.createElement('span');
      skipCommissionsText.textContent='Pular comissões (não mostrar nem copiar para Teams)';
      skipCommissionsLabel.append(skipCommissionsCheckbox,skipCommissionsText);
      const previewLabel=label.cloneNode(false);
      const previewCheckbox=document.createElement('input');previewCheckbox.type='checkbox';previewCheckbox.checked=false;
      Object.assign(previewCheckbox.style,{width:'17px',height:'17px',accentColor:'var(--pos-ui-accent-0079b8, #0079b8)'});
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
      Object.assign(modelsHint.style,{fontSize:'12px',color:'var(--pos-ui-text-617580, #617580)'});
      const modelsButton=document.createElement('button');
      modelsButton.type='button';modelsButton.textContent='⚙ Modelos';
      Object.assign(modelsButton.style,{background:'var(--pos-ui-bg-fff, #fff)',border:'1px solid var(--pos-ui-border-0079b8, #0079b8)',borderRadius:'7px',
        color:'var(--pos-ui-text-0079b8, #0079b8)',fontWeight:'700',fontSize:'12px',padding:'9px 16px',cursor:'pointer'});
      modelsButton.addEventListener('click',()=>showSantanderBankModels(isAdmin));
      modelsRow.append(modelsHint,modelsButton);

      const delayBox = document.createElement('div');
      Object.assign(delayBox.style, { padding: '12px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px' });
      const delayHeading = document.createElement('div');
      Object.assign(delayHeading.style, { display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: '700', color: 'var(--pos-ui-text-203844, #203844)', marginBottom: '9px' });
      const delayTitle = document.createElement('span');
      delayTitle.textContent = 'Delay entre ações';
      const delayNumber = document.createElement('span');
      delayNumber.style.color = 'var(--pos-ui-text-0079b8, #0079b8)';
      const delaySlider = document.createElement('input');
      delaySlider.type = 'range'; delaySlider.min = '100'; delaySlider.max = '1000'; delaySlider.step = '100';
      delaySlider.value = String(initialDelayMs);
      delaySlider.setAttribute('aria-label', 'Delay entre ações Santander');
      Object.assign(delaySlider.style, { width: '100%', accentColor: 'var(--pos-ui-accent-0079b8, #0079b8)' });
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
      Object.assign(cancel.style, { border: '1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)', background: 'var(--pos-ui-bg-fff, #fff)', color: 'var(--pos-ui-text-304650, #304650)' });
      Object.assign(start.style, { border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', background: '#0079b8', color: '#fff' });
      actions.append(cancel, start);
      card.append(title, subtitle, dateBox, dateError, skipBankLabel, bankStepLabel);
      if(!isAdmin)card.append(skipCommissionsLabel);
      card.append(label, titlesLabel, previewLabel, modelsRow, delayBox, actions);
      backdrop.appendChild(card);
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));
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
      card.setAttribute('aria-label', 'Santander – Pagamentos efetivados');
      Object.assign(card.style, {
        width: 'min(1500px, 97vw)', maxHeight: '92vh', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });
      const title = document.createElement('div');
      title.textContent = 'Conciliação Santander | Pagamentos efetivados';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });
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
          border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)', overflow: 'hidden'
        });
        const label = document.createElement('span');
        label.textContent = labelText + ':';
        Object.assign(label.style, { flex: '0 0 auto', fontSize: '11px', fontWeight: '700', color: 'var(--pos-ui-text-617580, #617580)' });
        const value = document.createElement('span');
        value.textContent = valueText;
        Object.assign(value.style, {
          minWidth: '0', fontSize: '13px', fontWeight: '600', color: 'var(--pos-ui-text-17313f, #17313f)',
          overflowWrap: 'anywhere', userSelect: 'text'
        });
        box.append(label, value);
        fieldsRow.appendChild(box);
      });
      const file = document.createElement('div');
      file.textContent = 'Arquivo identificado: ' + data.fileName;
      file.title = data.filePath || '';
      Object.assign(file.style, { fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)', overflowWrap: 'anywhere' });
      const details = document.createElement('details');
      details.open = true;
      Object.assign(details.style, { border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', background: 'var(--pos-ui-bg-fbfdfe, #fbfdfe)', overflow: 'hidden' });
      const summary = document.createElement('summary');
      summary.textContent = 'Pagamentos com situação Efetivado (' + data.rows.length + ')';
      Object.assign(summary.style, {
        padding: '10px 12px', cursor: 'pointer', fontSize: '13px', fontWeight: '700', color: 'var(--pos-ui-text-244654, #244654)'
      });
      details.appendChild(summary);
      if (data.rows.length) {
        const scroll = document.createElement('div');
        Object.assign(scroll.style, { maxHeight: '430px', overflow: 'auto', borderTop: '1px solid var(--pos-ui-border-e3eaee, #e3eaee)' });
        const table = document.createElement('table');
        Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: 'var(--pos-ui-text-17313f, #17313f)' });
        const head = document.createElement('thead');
        const headerRow = document.createElement('tr');
        const headers = ['Data', 'Favorecido', 'Nº documento', 'Nº pagamento', 'Nº cliente', 'Valor', 'Tipo', 'Situação', 'Canal'];
        headers.forEach((heading, index) => {
          const th = document.createElement('th');
          th.textContent = heading;
          Object.assign(th.style, {
            position: 'sticky', top: '0', zIndex: '1', background: 'var(--pos-ui-bg-edf4f7, #edf4f7)', padding: '9px 10px',
            borderBottom: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', textAlign: index === 5 ? 'right' : 'left',
            fontWeight: '700', whiteSpace: 'nowrap', userSelect: 'text'
          });
          headerRow.appendChild(th);
        });
        head.appendChild(headerRow);
        table.appendChild(head);
        const body = document.createElement('tbody');
        data.rows.forEach((row, index) => {
          const tr = document.createElement('tr');
          if (index % 2) tr.style.background = 'var(--pos-ui-bg-f8fbfd, #f8fbfd)';
          [row.paymentDate, row.beneficiary, row.documentNumber, row.paymentNumber, row.clientNumber,
            formatSantanderMoney(row.valueCents), row.paymentType, row.situation, row.channel].forEach((entry, index) => {
            const td = document.createElement('td');
            td.textContent = String(entry == null ? '' : entry);
            Object.assign(td.style, {
              padding: '8px 10px', borderBottom: '1px solid var(--pos-ui-border-edf1f3, #edf1f3)', whiteSpace: 'nowrap',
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
      Object.assign(note.style, { fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)' });
      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end' });
      const close = document.createElement('button');
      close.type = 'button'; close.textContent = 'Continuar';
      Object.assign(close.style, {
        minWidth: '92px', height: '36px', border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });
      actions.appendChild(close);
      card.append(title, fieldsRow, file, details, note, actions);
      backdrop.appendChild(card);
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));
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
      card.setAttribute('aria-label', 'Santander – Correlação de pagamentos e títulos');
      Object.assign(card.style, {
        width: 'min(1550px, 98vw)', maxHeight: '94vh', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });
      const title = document.createElement('div');
      title.textContent = 'Conciliação Santander | Correlação dos títulos';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });
      const description = document.createElement('div');
      description.textContent = 'Clique em SIM ou NÃO para alternar a baixa. ' +
        'DT Baixa anterior exige confirmação; títulos já baixados no próprio dia ficam travados em NÃO.';
      Object.assign(description.style, { fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)', lineHeight: '1.45' });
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
        Object.assign(box.style, { padding: '9px 11px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px' });
        const k = document.createElement('div'); k.textContent = label;
        Object.assign(k.style, { color: 'var(--pos-ui-text-617580, #617580)', fontWeight: '700', fontSize: '11px' });
        const v = document.createElement('div'); v.textContent = value;
        Object.assign(v.style, { color: 'var(--pos-ui-text-173847, #173847)', fontWeight: '700', fontSize: '15px', marginTop: '3px' });
        box.append(k, v); summary.appendChild(box); summaryValues.set(label, v);
      }
      const filterBar = document.createElement('div');
      Object.assign(filterBar.style, { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' });
      const filterLabel = document.createElement('span');
      filterLabel.textContent = 'Visualizar:';
      Object.assign(filterLabel.style, { fontSize: '12px', fontWeight: '700', color: 'var(--pos-ui-text-244654, #244654)' });
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Filtrar títulos Santander por correlação');
      Object.assign(select.style, { padding: '7px 9px', border: '1px solid var(--pos-ui-border-cbdbe4, #cbdbe4)', borderRadius: '7px', color: 'var(--pos-ui-text-203844, #203844)', background: 'var(--pos-ui-bg-fff, #fff)' });
      for (const [value, label] of [
        ['ALL', 'Todos os títulos'], ['MATCH', 'Baixar (SIM)'], ['MANUAL', 'SIM manual'],
        ['EXCLUDED', 'NÃO manual'], ['ALREADY_PAID', 'Já baixados'],
        ['REVIEW', 'Conferir valores repetidos'], ['NO_MATCH', 'Sem pagamento correspondente']
      ]) {
        const option = document.createElement('option'); option.value = value; option.textContent = label; select.appendChild(option);
      }
      const counter = document.createElement('span');
      Object.assign(counter.style, { fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)' });
      filterBar.append(filterLabel, select, counter);
      const wrapper = document.createElement('div');
      Object.assign(wrapper.style, { overflow: 'auto', minHeight: '190px', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', flex: '1 1 auto' });
      const table = document.createElement('table');
      Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', color: 'var(--pos-ui-text-17313f, #17313f)', fontSize: '12px' });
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
        Object.assign(th.style, { position: 'sticky', top: '0', zIndex: '1', background: 'var(--pos-ui-bg-edf4f7, #edf4f7)',
          padding: '9px 10px', borderBottom: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', textAlign: key === 'titleValueCents' || key === 'bankValue' ? 'right' : 'left', whiteSpace: 'nowrap' });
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
        tr.style.background = result.status === 'MATCH' ? 'var(--pos-ui-bg-e8f6ed, #e8f6ed)' :
          result.status === 'ALREADY_PAID' ? 'var(--pos-ui-bg-eef1f4, #eef1f4)' :
          result.status === 'REVIEW' ? 'var(--pos-ui-bg-fff2d8, #fff2d8)' : (index % 2 ? 'var(--pos-ui-bg-f8fbfd, #f8fbfd)' : 'var(--pos-ui-bg-fff, #fff)');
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
          Object.assign(td.style, { padding: '8px 10px', borderBottom: '1px solid var(--pos-ui-border-edf1f3, #edf1f3)',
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
              border: '1px solid var(--pos-ui-border-b4cbd7, #b4cbd7)', borderRadius: '5px', fontSize: '12px',
              background: 'var(--pos-ui-bg-fff, #fff)', color: 'var(--pos-ui-text-153846, #153846)', display: 'none' });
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
        Object.assign(unmatched.style, { border: '1px solid var(--pos-ui-border-e2d6b8, #e2d6b8)', borderRadius: '9px', background: 'var(--pos-ui-bg-fff9e9, #fff9e9)', flex: '0 0 auto' });
        const heading = document.createElement('summary');
        heading.textContent = 'Pagamentos Santander sem vínculo definido (' + pendingBank.length + ')';
        Object.assign(heading.style, { padding: '9px 12px', cursor: 'pointer', color: 'var(--pos-ui-text-77540e, #77540e)', fontSize: '12px', fontWeight: '700' });
        unmatched.appendChild(heading);
        const list = document.createElement('div');
        Object.assign(list.style, { maxHeight: '130px', overflow: 'auto', padding: '4px 12px 10px', fontSize: '12px', color: 'var(--pos-ui-text-594c36, #594c36)' });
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
      Object.assign(note.style, { fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)', lineHeight: '1.4', flex: '1 1 auto' });
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancelar';
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Baixar títulos';
      for (const control of [cancel, button]) Object.assign(control.style, {
        minWidth: '110px', height: '36px', padding: '0 12px', borderRadius: '8px',
        fontWeight: '700', cursor: 'pointer', whiteSpace: 'nowrap', flex: '0 0 auto'
      });
      Object.assign(cancel.style, { border: '1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)', background: 'var(--pos-ui-bg-fff, #fff)', color: 'var(--pos-ui-text-304650, #304650)' });
      Object.assign(button.style, { border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', background: '#0079b8', color: '#fff' });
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
            toggle.style.color = locked ? 'var(--pos-ui-text-798995, #798995)' : enabled ? 'var(--pos-ui-text-19743b, #19743b)' : 'var(--pos-ui-text-7a4d17, #7a4d17)';
            toggle.style.background = 'transparent';
            toggle.style.textDecoration = locked ? 'none' : 'underline dotted transparent';
            let status = result.status;
            if (edited && enabled && (result.status !== 'MATCH' || !!manualAdjustments[identity])) status = 'MANUAL';
            else if (edited && !enabled && result.status === 'MATCH') status = 'EXCLUDED';
            tr.dataset.status = status;
            tr.style.background = status === 'MANUAL' ? 'var(--pos-ui-bg-e9efff, #e9efff)' :
              status === 'MATCH' ? 'var(--pos-ui-bg-e8f6ed, #e8f6ed)' : status === 'ALREADY_PAID' ? 'var(--pos-ui-bg-eef1f4, #eef1f4)' :
              status === 'REVIEW' ? 'var(--pos-ui-bg-fff2d8, #fff2d8)' : status === 'EXCLUDED' ? 'var(--pos-ui-bg-ffecef, #ffecef)' :
              (entry.index % 2 ? 'var(--pos-ui-bg-f8fbfd, #f8fbfd)' : 'var(--pos-ui-bg-fff, #fff)');
            // O nome e a linha Santander só aparecem quando existe vínculo automático.
            // A seleção manual é destacada, jamais simulada como correspondência do banco.
            if (status === 'MANUAL') {
              cells[methodCellIndex].textContent = result.title.settlementDate ?
                'Baixa complementar manual · DT anterior: ' + result.title.settlementDate :
                'Incluído manualmente · sem vínculo automático';
              cells[methodCellIndex].style.color = 'var(--pos-ui-text-344fa7, #344fa7)';
            } else if (status === 'EXCLUDED') {
              cells[methodCellIndex].textContent = 'Excluído manualmente';
              cells[methodCellIndex].style.color = 'var(--pos-ui-text-a53c4e, #a53c4e)';
            } else {
              cells[methodCellIndex].textContent = String(entry.values.method);
              cells[methodCellIndex].style.color = 'var(--pos-ui-text-17313f, #17313f)';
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
          note.style.color = currentPlan.manualCount ? 'var(--pos-ui-text-a14d18, #a14d18)' : 'var(--pos-ui-text-617580, #617580)';
          button.disabled = !currentPlan.pending.length;
        } catch (error) {
          currentPlan = null;
          note.textContent = 'Seleção inválida: ' + String(error && error.message || error);
          note.style.color = 'var(--pos-ui-text-a12622, #a12622)';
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
      backdrop.appendChild(card); (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));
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
          background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px', padding: '22px', boxSizing: 'border-box',
          boxShadow: '0 16px 54px rgba(0,0,0,.4)', fontFamily: 'Arial,sans-serif' });
        const heading = document.createElement('div');
        heading.textContent = '⚠ Confirmar baixa complementar';
        Object.assign(heading.style, { fontSize: '18px', fontWeight: '700', color: 'var(--pos-ui-text-9a5400, #9a5400)' });
        const intro = document.createElement('p');
        intro.textContent = 'Os títulos abaixo foram marcados manualmente como SIM, mas já possuem DT Baixa. ' +
          'Uma nova baixa será tentada. Confira os valores antes de continuar:';
        Object.assign(intro.style, { fontSize: '13px', lineHeight: '1.55', color: 'var(--pos-ui-text-344b58, #344b58)' });
        const list = document.createElement('div');
        Object.assign(list.style, { maxHeight: '240px', overflow: 'auto', border: '1px solid var(--pos-ui-border-e4d7bc, #e4d7bc)',
          borderRadius: '8px', padding: '9px 12px', background: 'var(--pos-ui-bg-fffaf0, #fffaf0)' });
        for (const item of entries) {
          const line = document.createElement('div');
          line.textContent = (item.prefix || '—') + ' / ' + item.title + ' · ' +
            (item.supplierName || item.supplier || '—') + ' · ' + money(item.titleValueCents) +
            ' · DT Baixa anterior: ' + item.previousSettlementDate;
          Object.assign(line.style, { padding: '6px 0', borderBottom: '1px solid var(--pos-ui-border-f0e7d5, #f0e7d5)',
            fontSize: '12px', color: 'var(--pos-ui-text-33404a, #33404a)' });
          list.appendChild(line);
        }
        const question = document.createElement('p');
        question.textContent = 'Baixar esses títulos mesmo com data de baixa já estabelecida?';
        Object.assign(question.style, { fontSize: '13px', fontWeight: '700', color: 'var(--pos-ui-text-263e4b, #263e4b)' });
        const buttons = document.createElement('div');
        Object.assign(buttons.style, { display: 'flex', justifyContent: 'flex-end', gap: '10px' });
        const no = document.createElement('button'); no.type = 'button'; no.textContent = 'Não';
        const yes = document.createElement('button'); yes.type = 'button'; yes.textContent = 'Sim, baixar';
        for (const el of [no, yes]) Object.assign(el.style, { padding: '9px 20px', borderRadius: '7px',
          fontWeight: '700', cursor: 'pointer' });
        Object.assign(no.style, { background: 'var(--pos-ui-bg-fff, #fff)', color: 'var(--pos-ui-text-314651, #314651)', border: '1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)' });
        Object.assign(yes.style, { background: '#b55d1e', color: '#fff', border: '1px solid var(--pos-ui-border-b55d1e, #b55d1e)' });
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
      Object.assign(box.style, { width: 'min(530px,96vw)', background: 'var(--pos-ui-bg-fff, #fff)',
        color: 'var(--pos-ui-text-173847, #173847)', borderRadius: '12px', padding: '22px', boxSizing: 'border-box',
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
      Object.assign(no.style, { padding: '9px 14px', border: '1px solid var(--pos-ui-border-becbd3, #becbd3)',
        borderRadius: '7px', background: 'var(--pos-ui-bg-fff, #fff)', color: 'var(--pos-ui-text-173847, #173847)', cursor: 'pointer' });
      Object.assign(yes.style, { padding: '9px 14px', border: '1px solid var(--pos-ui-border-217245, #217245)',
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
      overlay.appendChild(box); (overlay.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(overlay));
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

  // Previa informativa ADM: cada linha do extrato e cada pagamento conservam sua identidade.
  // Nao altera modelos, filtros, listas de baixa nem o ERP.
  function buildSantanderAdmPaymentGroups(bank, payments, limits={}) {
    const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
    const sum=rows=>rows.reduce((n,r)=>n+r.valueCents,0);
    const rows=payments.rows.slice();
    const typeOf=row=>{
      const t=normalize(row.paymentType);
      if(/\bPIX\b/.test(t))return 'pix';
      if(/\bTED\b/.test(t))return 'ted';
      if(/TRIBUT|IMPOST|ARRECAD|CONCESSION|CONVENIO|DARF|\bGPS\b|\bDAM\b|\bDAS\b|\bFGTS\b|CONTA DE CONSUMO/.test(t))return 'tax';
      if(/BOLETO|TITULO|COBRANCA|\bDDA\b/.test(t))return 'boleto';
      if(/CREDITO EM CONTA|DEBITO EM CONTA|TRANSFERENCIA ENTRE CONTAS|\bDOC\b/.test(t))return 'credit';
      return 'unknown';
    };
    const classify=history=>{
      const t=normalize(history);
      const tail=/\s+([DB])\s*-\s*(\d+)\s*$/.exec(t);
      const base=tail?t.slice(0,tail.index).trim():t;
      let kind='';
      if(/^(?:PAGFOR PIX|PIX PGTO FORNEC|PGTO FORNECEDORES PIX)\b/.test(base))kind='pix';
      else if(/^(?:TED PGTO FORNECEDORES|PGTO A FORNECEDORES TED|PGTO FORNECEDORES TED)\b/.test(base))kind='ted';
      else if(/^(?:PGTO|PAGAMENTO) (?:A )?FORNEC(?:EDORES)?\s*[- ]\s*(?:TRIB|IMPOST|ARRECAD|CONCESSION)/.test(base))kind='tax';
      else if(/^(?:PAGAMENTO DE TITULO|PGTO FORNEC TIT PROPRIOS|PGTO FORNECEDORES TIT PROPRIOS)\b/.test(base))kind='boleto';
      else if(/^(?:PAGAMENTO A FORNECEDORES|PGTO A FORNECEDORES|PAGAMENTO FORNECEDORES|PGTO FORNECEDORES)$/.test(base))kind='generic';
      if(!kind)return null;
      const count=tail?Number(tail[2]):null;
      return {kind,count:Number.isSafeInteger(count)&&count>0?count:null};
    };
    // Uma tarifa/movimento ja reconhecido nao pode entrar tambem como pagamento.
    const modeled=new Set((bank.identified||[]).flatMap(r=>r.sourceRows||[r.rowNumber]));
    const groups=[];
    for(const row of bank.rows){
      if(row.valueCents>=0||modeled.has(row.rowNumber))continue;
      const c=classify(row.history);if(!c)continue;
      groups.push({rowNumber:row.rowNumber,history:row.history,document:row.document,date:row.date,
        targetCents:-row.valueCents,count:c.count,kind:c.kind,status:c.count?'pending':'no-count',payments:[]});
    }
    groups.sort((a,b)=>(a.count===1?0:1)-(b.count===1?0:1)||a.rowNumber-b.rowNumber);
    const ids=new Set();let inputValid=bank.environment==='ADM'&&payments.environment==='ADM'&&bank.statementDate===payments.paymentDate;
    for(const r of rows){if(!Number.isSafeInteger(r.rowNumber)||ids.has(r.rowNumber)||r.paymentDate!==bank.statementDate||!/^efetivado$/i.test(String(r.situation||'').trim())||!Number.isSafeInteger(r.valueCents)||r.valueCents<=0)inputValid=false;ids.add(r.rowNumber);}
    const bankTotal=groups.reduce((s,g)=>s+g.targetCents,0),paymentTotal=sum(rows);
    if(!Number.isSafeInteger(bankTotal)||!Number.isSafeInteger(paymentTotal)||paymentTotal!==payments.totalCents)inputValid=false;
    let exhausted=false,steps=0,optionCount=0;
    const clock=()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now();
    const deadline=clock()+Math.min(1200,Math.max(0,limits.ms??800));
    const stepLimit=Math.min(1000000,Math.max(0,limits.steps??400000));
    const maxOptions=Math.min(24000,Math.max(0,limits.options??12000));
    const tick=()=>{if(++steps>stepLimit||((steps&63)===0&&clock()>deadline)){exhausted=true;throw Error('search-limit');}};
    const types=rows.map(typeOf);
    // O arquivo nao distingue banco do boleto/PIX. Essas submodalidades sao
    // decididas exclusivamente por quantidade, valor e exclusividade global.
    const compatible=(kind,type)=>kind==='generic'||type==='unknown'||kind===type||
      (kind==='tax'&&type==='boleto');
    const candidateSets=new Map();
    const matches=new Map();
    const finish=()=>{
      const used=new Set();let matchedCents=0;
      for(const g of groups){
        if(g.status!=='matched')continue;
        // Invariantes independentes do resolvedor; falha invalida tudo.
        if(g.payments.length!==g.count||sum(g.payments)!==g.targetCents||g.payments.some(r=>used.has(r.rowNumber))){
          for(const x of groups){x.payments=[];x.status='invalid';}
          return {groups,unmatched:rows,bankTotal,paymentTotal,matchedCents:0,matchedCount:0,complete:false,exhausted:false,steps};
        }
        for(const r of g.payments)used.add(r.rowNumber);
        matchedCents+=g.targetCents;
      }
      const unmatched=rows.filter(r=>!used.has(r.rowNumber));
      return {groups,unmatched,bankTotal,paymentTotal,matchedCents,matchedCount:used.size,
        complete:inputValid&&!exhausted&&groups.every(g=>g.status==='matched')&&unmatched.length===0&&bankTotal===paymentTotal,
        exhausted,steps};
    };
    if(!inputValid){for(const g of groups)g.status='invalid';return finish();}
    try{
      if(rows.length>3000||groups.length>500){exhausted=true;throw Error('search-limit');}
      // Enumeracao exata com poda por quantidade e limites de soma. Linhas de
      // mesmo valor permanecem distintas; nenhuma e deduplicada pelo valor.
      for(const [gi,g] of groups.entries()){
        if(!g.count)continue;
        tick();
        const eligible=rows.map((r,i)=>i).filter(i=>compatible(g.kind,types[i])&&rows[i].valueCents<=g.targetCents)
          .sort((a,b)=>rows[a].valueCents-rows[b].valueCents||rows[a].rowNumber-rows[b].rowNumber);
        const n=eligible.length,k=g.count,target=g.targetCents,opts=[];
        const add=indices=>{if(++optionCount>maxOptions){exhausted=true;throw Error('search-limit');}opts.push(indices.slice());};
        if(k<=n){
          const prefix=[0];for(const i of eligible)prefix.push(prefix[prefix.length-1]+rows[i].valueCents);
          if(k===n){if(prefix[n]===target)add(eligible);}
          else if(k===1){for(const i of eligible){tick();if(rows[i].valueCents===target)add([i]);}}
          else if(k>180){exhausted=true;throw Error('search-limit');}
          else {
            const chosen=[];
            const walk=(start,left,remaining)=>{
              tick();
              if(!left){if(!remaining)add(chosen);return;}
              if(n-start<left||remaining<prefix[start+left]-prefix[start]||remaining>prefix[n]-prefix[n-left])return;
              if(n-start===left){if(prefix[n]-prefix[start]===remaining)add(chosen.concat(eligible.slice(start)));return;}
              for(let j=start;j<=n-left;j++){
                const value=rows[eligible[j]].valueCents;
                if(value>remaining)break;
                if(left>1&&prefix[j+left]-prefix[j]>remaining)break;
                chosen.push(eligible[j]);walk(j+1,left-1,remaining-value);chosen.pop();
              }
            };
            walk(0,k,target);
          }
        }
        if(!opts.length)g.status='no-match';else candidateSets.set(gi,opts);
      }
      // Componentes conectados por pagamentos candidatos. Componentes separados
      // podem ser comprovados de modo independente, mesmo com diferencas no dia.
      const parent=groups.map((_,i)=>i),owner=new Map();
      const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
      for(const [gi,opts] of candidateSets)for(const opt of opts)for(const pi of opt){
        tick();if(owner.has(pi)){const a=root(gi),b=root(owner.get(pi));if(a!==b)parent[b]=a;}else owner.set(pi,gi);
      }
      const components=new Map();for(const gi of candidateSets.keys()){const r=root(gi);if(!components.has(r))components.set(r,[]);components.get(r).push(gi);}
      for(const component of components.values()){
        const order=component.slice().sort((a,b)=>candidateSets.get(a).length-candidateSets.get(b).length||groups[a].count-groups[b].count||a-b);
        const used=new Set(),assigned=new Map(),vary=new Set();let first=null,solutionCount=0;
        const solve=depth=>{
          tick();
          if(depth===order.length){
            solutionCount++;
            if(!first)first=new Map(assigned);
            else for(const gi of order)if(first.get(gi)!==assigned.get(gi))vary.add(gi);
            // Se todos os grupos com mais de uma opcao ja variaram, nao ha
            // necessidade de enumerar as demais solucoes para prova de ambiguidade.
            return order.every(gi=>candidateSets.get(gi).length===1||vary.has(gi));
          }
          const gi=order[depth];
          for(const opt of candidateSets.get(gi)){
            tick();if(opt.some(i=>used.has(i)))continue;
            for(const i of opt)used.add(i);assigned.set(gi,opt);
            const done=solve(depth+1);assigned.delete(gi);for(const i of opt)used.delete(i);
            if(done)return true;
          }
          return false;
        };
        solve(0);
        for(const gi of component){
          const g=groups[gi];
          if(!solutionCount)g.status='conflict';
          else if(vary.has(gi))g.status='ambiguous';
          else {g.status='matched';matches.set(gi,first.get(gi));}
        }
      }
      for(const [gi,opt] of matches)groups[gi].payments=opt.map(i=>rows[i]).sort((a,b)=>a.rowNumber-b.rowNumber);
    }catch(e){
      // Uma busca incompleta nunca prova unicidade. Nao travar o navegador,
      // nao inventar uma distribuicao e preservar todos os titulos para revisao.
      for(const g of groups){g.payments=[];if(g.count)g.status=exhausted?'limit':'invalid';}
    }
    return finish();
  }

  function renderSantanderAdmPaymentGroups(target, report, payables, smallTable, captionNote) {
    const result=buildSantanderAdmPaymentGroups(report,payables);
    const money=formatSantanderMoney;
    const bankCount=result.groups.reduce((n,g)=>n+(g.count||0),0);
    captionNote(target,`${result.groups.length} débito(s) no extrato · ${bankCount} título(s) informado(s) · ${money(result.bankTotal)} | ${result.matchedCount}/${payables.rows.length} vinculados · ${money(result.matchedCents)} | Diferença extrato − pagamentos: ${money(result.bankTotal-result.paymentTotal)}`);
    const info=document.createElement('div');
    info.textContent=result.complete?'✓ Composição exata: quantidade e valor conferidos, sem reutilização.':result.exhausted?'Busca limitada por segurança. Títulos preservados para conferência.':'Conferência parcial: veja os débitos pendentes e os títulos sem vínculo.';
    Object.assign(info.style,{fontWeight:'700',fontSize:'12px',padding:'6px 0',color:'var(--pos-ui-text-173847, #173847)'});target.append(info);
    const labels={'matched':'Conferido','ambiguous':'Ambíguo: mais de uma composição','conflict':'Conflito: títulos concorrentes','no-match':'Sem composição exata','no-count':'Quantidade não informada','limit':'Busca não concluída','invalid':'Dados inconsistentes'};
    const columns=['Excel','Beneficiário','Data','Tipo','Nº pagamento','Valor'];
    const asRows=items=>items.map(r=>[r.rowNumber,r.beneficiary,r.paymentDate,r.paymentType||'—',r.paymentNumber||'—',money(r.valueCents)]);
    const detail=(title,status,open=false)=>{
      const d=document.createElement('details');d.open=open;
      Object.assign(d.style,{border:'1px solid var(--pos-ui-border-dae7ec, #dae7ec)',borderRadius:'7px',margin:'5px 0',padding:'7px 9px',background:'var(--pos-ui-bg-f9fcfe, #f9fcfe)'});
      const s=document.createElement('summary');s.textContent=title+' · '+status;
      Object.assign(s.style,{cursor:'pointer',fontSize:'12px',fontWeight:'700',color:'var(--pos-ui-text-173847, #173847)',lineHeight:'1.55',overflowWrap:'anywhere'});
      d.append(s);target.append(d);return d;
    };
    for(const g of result.groups){
      const single=g.status==='matched'&&g.count===1?' · '+g.payments[0].beneficiary:'';
      const d=detail(g.history+' · '+money(g.targetCents)+' · '+(g.count??'?')+' título(s)'+single,labels[g.status]||g.status);
      captionNote(d,'Extrato: linha '+g.rowNumber+' · documento '+(g.document||'—')+' · '+g.date);
      if(g.status==='matched')smallTable(d,columns,asRows(g.payments));
      else captionNote(d,'Nenhum título foi atribuído a este débito sem comprovação exata e exclusiva.');
    }
    if(result.unmatched.length){const d=detail('Títulos sem vínculo · '+result.unmatched.length+' · '+money(result.unmatched.reduce((n,r)=>n+r.valueCents,0)),'Conferir',true);smallTable(d,columns,asRows(result.unmatched));}
    if(!result.groups.length&&!result.unmatched.length)captionNote(target,'Nenhum débito de fornecedores ou pagamento efetivado na data.');
    captionNote(target,'Agrupamento informativo; não altera as baixas. Tarifas, transferências modeladas e outros movimentos não entram no total de fornecedores.');
    try{diagnosticLogger.log('SANTANDER_ADM_PAYMENT_GROUPS','Agrupamento informativo da prévia ADM.',{bankTotal:result.bankTotal,paymentTotal:result.paymentTotal,matchedCents:result.matchedCents,matchedCount:result.matchedCount,unmatchedRows:result.unmatched.map(r=>r.rowNumber),complete:result.complete,exhausted:result.exhausted,steps:result.steps,groups:result.groups.map(g=>({row:g.rowNumber,history:g.history,amount:g.targetCents,count:g.count,status:g.status,payments:g.payments.map(r=>r.rowNumber)}))});}catch(_){}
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
      card.setAttribute('aria-label','Santander — prévia consolidada da conciliação');
      Object.assign(card.style,{width:'min(1650px,99vw)',height:'min(840px,93vh)',background:'var(--pos-ui-bg-fff, #fff)',
        boxShadow:'0 23px 60px rgba(0,0,0,.36)',borderRadius:'12px',boxSizing:'border-box',
        padding:'17px',display:'flex',flexDirection:'column',gap:'12px'});
      const title=document.createElement('div');
      title.textContent='Conciliação Santander | Visão geral do dia';
      Object.assign(title.style,{fontWeight:'700',fontSize:'18px',color:'var(--pos-ui-text-173847, #173847)'});
      const subtitle=document.createElement('div');
      subtitle.textContent=report.fileName+'  ·  '+report.statementDate+'  ·  '+(isAdmin
        ?'Movimento Bancário / Tarifas e IOF / Contas a Pagar'
        :'Comissões / Movimento Bancário / Contas a Pagar / Contas a Receber');
      Object.assign(subtitle.style,{fontSize:'12px',color:'var(--pos-ui-text-637e89, #637e89)',marginTop:'-6px'});
      const stats=document.createElement('div');
      Object.assign(stats.style,{display:'flex',gap:'9px',flexWrap:'wrap'});
      const s=report.summary;
      const statItems=[['Movimentos',s.movimentos],['Tarifas/IOF',s.tarifas],
        ...(!isAdmin?[['Comissões separadas',s.comissoes]]:[]),['Sem modelo',s.semModelo],['Históricos repetidos',s.repeticoes],['Conflitos',s.conflitos],
        ['Entradas identificadas',formatSantanderMoney(s.totalEntradasCents)],
        ['Saídas identificadas',formatSantanderMoney(s.totalSaidasCents)]];
      for(const [caption,value] of statItems) {
        const box=document.createElement('div');
        Object.assign(box.style,{padding:'8px 12px',borderRadius:'8px',background:'var(--pos-ui-bg-edf4f7, #edf4f7)',
          border:'1px solid var(--pos-ui-border-dce7ed, #dce7ed)',minWidth:'105px'});
        const small=document.createElement('div');small.textContent=caption;
        Object.assign(small.style,{fontSize:'11px',color:'var(--pos-ui-text-5c7380, #5c7380)'});
        const number=document.createElement('div');number.textContent=String(value);
        Object.assign(number.style,{fontSize:'14px',fontWeight:'700',color:'var(--pos-ui-text-173847, #173847)',marginTop:'5px'});
        box.append(small,number);stats.appendChild(box);
      }
      const selector=document.createElement('div');
      Object.assign(selector.style,{display:'flex',alignItems:'center',gap:'9px',fontSize:'12px',color:'var(--pos-ui-text-526e79, #526e79)'});
      const filter=document.createElement('select');
      filter.setAttribute('aria-label','Filtrar movimentos da prévia');
      for(const [value,label] of [['geral','Visão geral · todas as etapas'],['identificado','Identificados para movimento bancário'],['todos','Todas as linhas analisadas'],
        ['sem-modelo','Sem modelo'],...(!isAdmin?[['comissao','Comissões (separadas)']]:[]),['conflito','Conflitos'],['repeticao','Repetições ignoradas']]) {
        const option=document.createElement('option');option.value=value;option.textContent=label;filter.append(option);
      }
      Object.assign(filter.style,{minWidth:'260px',padding:'8px',borderRadius:'7px',
        border:'1px solid var(--pos-ui-border-c9d8e0, #c9d8e0)',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-173847, #173847)'});
      const count=document.createElement('span');selector.append(filter,count);
      const gridWrap=document.createElement('div');
      Object.assign(gridWrap.style,{flex:'1 1 auto',minHeight:'140px',overflow:'auto',
        border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px'});
      const table=document.createElement('table');
      Object.assign(table.style,{width:'max-content',minWidth:'100%',borderCollapse:'collapse',fontSize:'12px',color:'var(--pos-ui-text-193b48, #193b48)'});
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
        Object.assign(th.style,{position:'sticky',top:'28px',zIndex:'2',background:'var(--pos-ui-bg-eaf3f7, #eaf3f7)',
          padding:'10px 9px',textAlign:'left',whiteSpace:'nowrap',borderBottom:'1px solid var(--pos-ui-border-c9dce7, #c9dce7)'});
        header.append(th);
      }
      head.append(groups,header);
      const tbody=document.createElement('tbody');table.append(head,tbody);gridWrap.append(table);
      const note=document.createElement('div');
      Object.assign(note.style,{fontSize:'12px',lineHeight:'1.5',color:'var(--pos-ui-text-627985, #627985)'});
      note.textContent='Prévia bancária (ainda não conferida no Protheus). Nenhum lançamento é realizado nesta tela.';
      const overviewWrap=document.createElement('div');
      overviewWrap.id='positiva-santander-cor-overview';
      Object.assign(overviewWrap.style,{flex:'1 1 auto',minHeight:'140px',overflowY:'auto',
        border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px',padding:'12px',background:'var(--pos-ui-bg-f9fcfe, #f9fcfe)',
        display:'flex',flexDirection:'column',gap:'12px'});
      const ov=overview||{bankReport:report,payables:null,receivables:[],
        mutuoModel:api.getSantanderReceivablesMutuoDefaultModel(),
        skipBankMovements:false,skipPayables:false,skipCommissions:false};
      const commissions=isAdmin?[]:api.getSantanderCorCommissionRows(report);
      const teamsText=isAdmin?'':api.formatSantanderCorCommissionsForTeams(report);
      const cardSection=(caption,details)=>{
        const section=document.createElement('section');
        Object.assign(section.style,{border:'1px solid var(--pos-ui-border-dae7ec, #dae7ec)',borderRadius:'10px',background:'var(--pos-ui-bg-fff, #fff)',
          padding:'10px 12px',flexShrink:'0',minWidth:'0'});
        const h=document.createElement('div');
        Object.assign(h.style,{display:'flex',justifyContent:'space-between',gap:'12px',
          alignItems:'center',marginBottom:'7px',flexWrap:'wrap'});
        const heading=document.createElement('strong');heading.textContent=caption;
        Object.assign(heading.style,{fontSize:'13px',color:'var(--pos-ui-text-173847, #173847)'});
        const badge=document.createElement('span');badge.textContent=details;
        Object.assign(badge.style,{fontSize:'11px',color:'var(--pos-ui-text-536e7b, #536e7b)'});
        h.append(heading,badge);section.append(h);overviewWrap.append(section);
        return {section,heading:h,badge};
      };
      const smallTable=(target,headings,items)=>{
        const wrap=document.createElement('div');
        Object.assign(wrap.style,{maxHeight:'178px',overflow:'auto',border:'1px solid var(--pos-ui-border-e2eaee, #e2eaee)',borderRadius:'7px'});
        const t=document.createElement('table');
        Object.assign(t.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px',color:'var(--pos-ui-text-183b4b, #183b4b)'});
        const thd=document.createElement('thead');const trh=document.createElement('tr');
        for(const heading of headings){const th=document.createElement('th');th.textContent=heading;
          Object.assign(th.style,{position:'sticky',top:'0',background:'var(--pos-ui-bg-ebf4f8, #ebf4f8)',fontSize:'11px',
            padding:'7px',textAlign:'left',borderBottom:'1px solid var(--pos-ui-border-d3e2ea, #d3e2ea)'});trh.append(th);}
        thd.append(trh);t.append(thd);
        const body=document.createElement('tbody');
        for(const item of items){const tr=document.createElement('tr');
          for(const value of item){const td=document.createElement('td');td.textContent=String(value??'');
            Object.assign(td.style,{padding:'6px 7px',borderBottom:'1px solid var(--pos-ui-border-eef2f4, #eef2f4)',whiteSpace:'nowrap'});
            tr.append(td);}body.append(tr);}
        t.append(body);wrap.append(t);target.append(wrap);
      };
      const captionNote=(section,message)=>{const p=document.createElement('div');p.textContent=message;
        Object.assign(p.style,{fontSize:'12px',color:'var(--pos-ui-text-5c7180, #5c7180)',lineHeight:'1.45'});section.append(p);};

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
          border:'1px solid var(--pos-ui-border-c5d6dd, #c5d6dd)',background:'var(--pos-ui-bg-f8fbfc, #f8fbfc)',borderRadius:'7px',padding:'8px',
          fontFamily:'Consolas,monospace',fontSize:'12px',color:'var(--pos-ui-text-173847, #173847)'});
        const button=document.createElement('button');button.type='button';
        button.textContent='Copiar para Teams';
        Object.assign(button.style,{background:'#17754b',color:'#fff',border:'0',borderRadius:'7px',
          padding:'10px 16px',fontWeight:'700',fontSize:'12px',cursor:'pointer'});
        const tip=document.createElement('span');tip.textContent='';
        Object.assign(tip.style,{fontSize:'11px',color:'var(--pos-ui-text-28754b, #28754b)'});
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
        else if(isAdmin)renderSantanderAdmPaymentGroups(payableBox.section,report,ov.payables,smallTable,captionNote);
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
      Object.assign(legend.style,{fontSize:'11px',color:'var(--pos-ui-text-607782, #607782)'});
      const controls=document.createElement('div');
      Object.assign(controls.style,{display:'flex',gap:'9px',alignItems:'center'});
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
      Object.assign(cancel.style,{border:'1px solid var(--pos-ui-border-b6c8d3, #b6c8d3)',color:'var(--pos-ui-text-285268, #285268)',background:'var(--pos-ui-bg-fff, #fff)',
        borderRadius:'8px',fontWeight:'700',padding:'10px 22px',cursor:'pointer'});
      const launch=document.createElement('button');launch.type='button';launch.textContent='Conferir no Protheus';
      launch.disabled=false;
      launch.title='Aplica filtro no Movimento Bancário antes de liberar lançamentos';
      Object.assign(launch.style,{border:'1px solid var(--pos-ui-border-0079b8, #0079b8)',color:'#fff',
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
          tr.style.background=row.status==='identificado'?'var(--pos-ui-bg-f4f9fc, #f4f9fc)':'var(--pos-ui-bg-fff, #fff)';
          const m=row.model||{};
          const values=[m.sourceBank,m.sourceAgency,m.sourceAccount,m.sourceNature,
            m.targetBank,m.targetAgency,m.targetAccount,m.targetNature,row.documentNumber,
            formatSantanderMoney(row.valueCents),m.alias,row.history,
            row.category==='tarifa'?'Tarifa':row.category==='movimento'?'Movimento':row.category==='comissao'?'Comissão':'—',
            String(row.rowNumber),formatStatus(row)];
          values.forEach((value,index)=>{
            const td=document.createElement('td');td.textContent=String(value==null||value===''?'—':value);
            Object.assign(td.style,{padding:'9px',whiteSpace:'nowrap',borderBottom:'1px solid var(--pos-ui-border-e8eef1, #e8eef1)',
              background:index===14?(row.status==='identificado'?'var(--pos-ui-bg-d9f2e4, #d9f2e4)':row.status==='conflito'?'var(--pos-ui-bg-fff0db, #fff0db)':'var(--pos-ui-bg-f3f5f6, #f3f5f6)'):'transparent',
              color:index===14?(row.status==='identificado'?'var(--pos-ui-text-155c3a, #155c3a)':'var(--pos-ui-text-5b6770, #5b6770)'):'var(--pos-ui-text-173847, #173847)',
              fontWeight:index===9||index===14?'700':'400'});
            if(index===9)td.style.color=row.valueCents<0?'var(--pos-ui-text-b12d31, #b12d31)':'var(--pos-ui-text-1a7749, #1a7749)';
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
      backdrop.append(card);(backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.append(backdrop));render();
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
      box.setAttribute('aria-label','Movimento Bancário — Conferência Protheus');
      Object.assign(box.style,{width:'min(1600px,98vw)',height:'min(780px,92vh)',background:'var(--pos-ui-bg-fff, #fff)',borderRadius:'12px',
        boxShadow:'0 25px 65px rgba(0,0,0,.36)',padding:'18px',display:'flex',flexDirection:'column',gap:'12px'});
      const title=document.createElement('div');title.textContent='Movimento Bancário | Santander × Protheus';
      Object.assign(title.style,{fontSize:'18px',fontWeight:'700',color:'var(--pos-ui-text-183b4b, #183b4b)'});
      const sub=document.createElement('div');sub.textContent=`${report.statementDate} · ${correlation.gridCount} registro(s) na grade · `+
        `${correlation.already.length} já lançado(s) · ${correlation.pending.length} pendente(s) · ${correlation.review.length} a conferir`;
      Object.assign(sub.style,{fontSize:'13px',color:'var(--pos-ui-text-52717d, #52717d)'});
      const area=document.createElement('div');Object.assign(area.style,{flex:'1',overflow:'auto',border:'1px solid var(--pos-ui-border-d8e5eb, #d8e5eb)',borderRadius:'9px'});
      const table=document.createElement('table');Object.assign(table.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px',color:'var(--pos-ui-text-173847, #173847)'});
      const header=document.createElement('thead');const hr=document.createElement('tr');
      for(const h of ['Situação','Origem (Banco / Ag. / Conta / Natureza)','Destino (Banco / Ag. / Conta / Natureza)',
        'Tipo','Documento','Valor','Histórico / Apelido','Linha Excel']){
        const th=document.createElement('th');th.textContent=h;
        Object.assign(th.style,{padding:'10px 9px',textAlign:'left',whiteSpace:'nowrap',background:'var(--pos-ui-bg-e9f3f8, #e9f3f8)',
          position:'sticky',top:0,borderBottom:'1px solid var(--pos-ui-border-c8dce7, #c8dce7)'});hr.append(th);
      }
      header.append(hr);table.append(header);const body=document.createElement('tbody');
      for(const entry of correlation.entries){
        const tr=document.createElement('tr');const model=entry.model;
        const values=[entry.bankStatus==='JA_LANCADO'?'JÁ LANÇADO':entry.bankStatus==='CONFERIR'?'CONFERIR':'PENDENTE',
          [model.sourceBank,model.sourceAgency,model.sourceAccount,model.sourceNature].join(' / '),
          [model.targetBank,model.targetAgency,model.targetAccount,model.targetNature].join(' / '),
          entry.category==='tarifa'?'M1':'TB',entry.documentNumber,formatSantanderMoney(entry.valueCents),model.alias,String(entry.rowNumber)];
        for(let i=0;i<values.length;i++){const td=document.createElement('td');td.textContent=String(values[i]);
          Object.assign(td.style,{padding:'10px 9px',borderBottom:'1px solid var(--pos-ui-border-e7eef2, #e7eef2)',whiteSpace:'nowrap',
            background:i===0?(entry.bankStatus==='JA_LANCADO'?'var(--pos-ui-bg-def4e7, #def4e7)':entry.bankStatus==='CONFERIR'?'var(--pos-ui-bg-fff0d5, #fff0d5)':'var(--pos-ui-bg-f1f6f8, #f1f6f8)'):'transparent',
            color:i===0?(entry.bankStatus==='JA_LANCADO'?'var(--pos-ui-text-156139, #156139)':entry.bankStatus==='CONFERIR'?'var(--pos-ui-text-935d00, #935d00)':'var(--pos-ui-text-315364, #315364)'):'var(--pos-ui-text-183b4b, #183b4b)',
            fontWeight:i===0||i===5?'700':'400'});tr.append(td);}body.append(tr);
      }
      table.append(body);area.append(table);
      const note=document.createElement('div');note.textContent=correlation.pending.length===0
        ? 'Nenhum movimento pendente. Cancelar encerra esta conferência bancária; se houver arquivo de Pagamentos, a rotina continua em Contas a Pagar.'
        : 'Somente pendências confirmadas podem ser lançadas. Primeiro as transferências, depois as tarifas via +Pagar. Cancelar encerra sem novos lançamentos.';
      Object.assign(note.style,{fontSize:'12px',color:'var(--pos-ui-text-607782, #607782)'});
      const controls=document.createElement('div');Object.assign(controls.style,{display:'flex',justifyContent:'flex-end',gap:'9px'});
      const cancel=document.createElement('button');cancel.textContent='Cancelar';cancel.type='button';
      const launch=document.createElement('button');launch.textContent='Lançar movimentos e tarifas';launch.type='button';
      launch.disabled=correlation.pending.length===0;
      if(launch.disabled)launch.title='Nenhum movimento pendente: tudo já lançado ou bloqueado para conferência';
      for(const btn of [cancel,launch])Object.assign(btn.style,{padding:'10px 20px',borderRadius:'8px',
        fontSize:'12px',fontWeight:'700',cursor:btn.disabled?'not-allowed':'pointer'});
      Object.assign(cancel.style,{border:'1px solid var(--pos-ui-border-b5c8d1, #b5c8d1)',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-2b4d5d, #2b4d5d)'});
      Object.assign(launch.style,{border:'1px solid var(--pos-ui-border-0079b8, #0079b8)',background:launch.disabled?'var(--pos-ui-bg-a3b4bc, #a3b4bc)':'#0079b8',color:'#fff'});
      controls.append(cancel,launch);box.append(title,sub,area,note,controls);overlay.append(box);(overlay.setAttribute("data-pos-ui-theme-root", ""), document.body.append(overlay));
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
      Object.assign(box.style,{width:'min(1400px,98vw)',height:'min(750px,90vh)',background:'var(--pos-ui-bg-fff, #fff)',
        padding:'18px',borderRadius:'12px',display:'flex',flexDirection:'column',gap:'12px',
        boxShadow:'0 25px 65px rgba(0,0,0,.36)'});
      const heading=document.createElement('div');heading.textContent='Contas a Receber · COR | Possíveis mútuos';
      Object.assign(heading.style,{fontSize:'18px',fontWeight:'700',color:'var(--pos-ui-text-183b4b, #183b4b)'});
      const subtitle=document.createElement('div');subtitle.textContent=date+' · '+receipts.length+' recebimento(s) · '+
        comparison.already.length+' já lançado(s) · '+comparison.pending.length+' pendente(s) · '+
        comparison.review.length+' a conferir · baixa final somente dos novos';
      Object.assign(subtitle.style,{fontSize:'13px',color:'var(--pos-ui-text-52717d, #52717d)'});
      const scroller=document.createElement('div');Object.assign(scroller.style,{flex:'1',overflow:'auto',
        border:'1px solid var(--pos-ui-border-d8e5eb, #d8e5eb)',borderRadius:'9px'});
      const table=document.createElement('table');Object.assign(table.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px'});
      const thead=document.createElement('thead'),trHead=document.createElement('tr');
      for(const title of ['Situação','Data','Histórico Santander','CNPJ','Valor','Título Protheus','Vínculo','Linha Excel']){
        const th=document.createElement('th');th.textContent=title;
        Object.assign(th.style,{padding:'10px',background:'var(--pos-ui-bg-e9f3f8, #e9f3f8)',color:'var(--pos-ui-text-183b4b, #183b4b)',textAlign:'left',
          whiteSpace:'nowrap',borderBottom:'1px solid var(--pos-ui-border-c8dce7, #c8dce7)',position:'sticky',top:'0'});trHead.append(th);
      }
      thead.append(trHead);table.append(thead);const tbody=document.createElement('tbody');
      for(const entry of comparison.entries){
        const tr=document.createElement('tr');
        const label=entry.status==='JA_LANCADO'?'JÁ LANÇADO':entry.status==='PENDENTE_BAIXA'?'JÁ LANÇADO':entry.status==='CONFERIR'?'CONFERIR':'PENDENTE';
        const texts=[label,entry.date,entry.history,entry.cnpj,formatSantanderMoney(entry.valueCents),
          entry.existing?.title || entry.mutuoNumber || '—',entry.evidence || '—',String(entry.rowNumber)];
        texts.forEach((value,index)=>{const td=document.createElement('td');td.textContent=String(value);
          Object.assign(td.style,{padding:'10px',borderBottom:'1px solid var(--pos-ui-border-e7eef2, #e7eef2)',whiteSpace:'nowrap',
            color:index===0?(entry.status==='JA_LANCADO'?'var(--pos-ui-text-16633f, #16633f)':entry.status==='CONFERIR'?'var(--pos-ui-text-935d00, #935d00)':'var(--pos-ui-text-315364, #315364)'):'var(--pos-ui-text-173847, #173847)',
            fontWeight:index===0||index===4?'700':'400',
            background:index===0?(entry.status==='JA_LANCADO'?'var(--pos-ui-bg-def4e7, #def4e7)':entry.status==='CONFERIR'?'var(--pos-ui-bg-fff0d5, #fff0d5)':'var(--pos-ui-bg-f1f6f8, #f1f6f8)'):'transparent'});
          tr.append(td);});tbody.append(tr);
      }
      table.append(tbody);scroller.append(table);
      const note=document.createElement('div');note.textContent=comparison.review.length
        ? 'Valores iguais sem identificação segura ficam em CONFERIR, para impedir duplicidade.'
        : 'Inclui os títulos novos e, ao final, realiza a baixa somente desses novos títulos. Os já existentes são pulados, sem verificar baixa.';
      Object.assign(note.style,{fontSize:'12px',color:'var(--pos-ui-text-617580, #617580)'});
      const actions=document.createElement('div');Object.assign(actions.style,{display:'flex',justifyContent:'flex-end',gap:'9px'});
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
      const launch=document.createElement('button');launch.type='button';launch.textContent=comparison.pending.length?'Lançar recebimentos':'Concluir';
      launch.disabled=comparison.pending.length===0&&comparison.review.length>0;
      if(launch.disabled)launch.title='Há recebimentos para conferir; nenhuma inclusão pendente';
      for(const button of [cancel,launch])Object.assign(button.style,{borderRadius:'8px',padding:'10px 20px',
        cursor:button.disabled?'not-allowed':'pointer',fontWeight:'700',fontSize:'12px'});
      Object.assign(cancel.style,{border:'1px solid var(--pos-ui-border-b5c8d1, #b5c8d1)',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-2b4d5d, #2b4d5d)'});
      Object.assign(launch.style,{border:'1px solid var(--pos-ui-border-0079b8, #0079b8)',background:launch.disabled?'var(--pos-ui-bg-a3b4bc, #a3b4bc)':'#0079b8',color:'#fff'});
      actions.append(cancel,launch);box.append(heading,subtitle,scroller,note,actions);overlay.append(box);(overlay.setAttribute("data-pos-ui-theme-root", ""), document.body.append(overlay));
      let finished=false;
      const finish=(result)=>{if(finished)return;finished=true;
        if(signal)signal.removeEventListener('abort',abort);overlay.remove();resolve(result);};
      const abort=()=>finish('cancel');
      cancel.addEventListener('click',()=>finish('cancel'));
      launch.addEventListener('click',()=>{if(!launch.disabled)finish(comparison.pending.length?'launch':'complete');});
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
      let decision=await showSantanderCorReceivablesComparison(candidates,compare,date,signal);
      if(decision==='launch'&&!compare.pending.length&&!compare.review.length)decision='complete';
      if(signal.aborted)throw api.makeAbortError();
      if(decision!=='launch'){
        if(!backgroundProtectionActive){await startBackgroundProtection();protectedHere=true;}
        // Depois de Cancelar a 3ª etapa deve terminar sem abrir inclusão.
        // Esc com foco na grade de recebimentos, como na rotina bancária.
        await api.runSantanderReceivablesReturnHome(document,{
          signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,
          onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
        });
        return {status:decision==='complete'?'completed':'cancelled',detail:decision==='complete'?'Contas a Receber: títulos já lançados; etapa concluída sem baixa.':'Contas a Receber: conferência encerrada; nenhuma inclusão realizada.'};
      }
      if(!compare.pending.length)
        throw new Error('Santander COR: Lançar recebimentos bloqueado porque não há pendentes.');
      if(!backgroundProtectionActive){await startBackgroundProtection();protectedHere=true;}
      if(api.readSantanderProtheusBaseDate(document)!==date)
        throw new Error('Santander COR: data-base do Protheus mudou durante a conferência; Incluir bloqueado.');
      // Antes de abrir Incluir, confira de novo a grade para impedir dados desatualizados.
      const fresh=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
      const freshComparison=api.correlateSantanderCorMutuoReceipts(candidates,fresh,date,recModel);
      const signature=(arr)=>arr.map((x)=>x.identity+'|'+x.status+'|'+(x.mutuoNumber||'')+'|'+(x.existing?.title||'')).sort().join('::');
      if(signature(freshComparison.entries)!==signature(compare.entries))
        throw new Error('Santander COR: recebíveis mudaram após conferência; reinicie antes de incluir.');
      const candidatesToLaunch=freshComparison.pending;
      if(candidatesToLaunch.length!==compare.pending.length)
        throw new Error('Santander COR: lista de mútuos mudou após conferência; operação bloqueada.');
      if(freshComparison.review.length)throw new Error('Santander COR: há mútuos com conflito para conferir; nenhuma inclusão iniciada.');
      const log=(category,message,data)=>diagnosticLogger.log(category,message,data);
      const results=[];let live=fresh;
      for(const scheduled of candidatesToLaunch){
        if(signal.aborted)throw api.makeAbortError();
        const current=api.correlateSantanderCorMutuoReceipts(candidates,live,date,recModel);
        const first=current.entries.find(entry=>entry.identity===scheduled.identity);
        if(!first||current.review.length)throw new Error('Santander COR: identidade do mútuo mudou ou está em conflito; fila interrompida.');
        if(['JA_LANCADO','PENDENTE_BAIXA'].includes(first.status))continue;
        if(first.status!=='PENDENTE')throw new Error('Santander COR: situação do mútuo não permite lançar.');
        log('SANTANDER_RECEIVABLES_ITEM_START','Processando mútuo da fila, sem repetir anteriores.',
          {rowNumber:first.rowNumber,number:api.planSantanderReceivablesMutuoDraft(first,date,recModel).number,status:first.status});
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
        // na grade com a identidade, tipo e valor exatos antes de avançar.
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
          'Inclusão confirmada por número, tipo, valor e vencimento; baixa reservada à etapa final.',
          {number:planned.number,date,valueCents:planned.valueCents});
        const recheck=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
        if(signal.aborted)throw api.makeAbortError();
        if(api.findSantanderReceivablesMutuoExactMatches(recheck,planned).length!==1)
          throw new Error('Santander COR: inclusão não confirmada de forma única; confira antes de continuar.');
        results.push({identity:first.identity,number:planned.number,includeResult,saveResult,closedResult,registered:true});
        live=recheck;
        log('SANTANDER_RECEIVABLES_ITEM_COMPLETED','Inclusão concluída; avançando ao próximo mútuo antes da etapa final de baixas.',
          {rowNumber:first.rowNumber,number:planned.number,valueCents:planned.valueCents,completed:results.length,total:candidatesToLaunch.length,mode:'include-then-settle-new'});
      }
      const final=api.correlateSantanderCorMutuoReceipts(candidates,live,date,recModel);
      if(final.pending.length||final.review.length)
        throw new Error('Santander COR: ainda existem recebimentos a lançar ou conferir; rotina não encerrada.');
      log('SANTANDER_RECEIVABLES_FINAL_SETTLEMENT_PLAN','Inclusões concluídas; baixar somente os títulos criados nesta execução.',
        {numbers:results.map(done=>done.number),existingSkipped:compare.already.length});
      // Esta lista vem apenas das inclusões confirmadas acima. Não reconstruir
      // pendências de baixa a partir dos títulos que já existiam no início.
      for(const done of results){
        if(signal.aborted)throw api.makeAbortError();
        if(api.readSantanderProtheusBaseDate(document)!==date)
          throw new Error('Santander COR: data-base mudou antes da baixa final; operação interrompida.');
        const receipt=candidatesToLaunch.find(entry=>entry.identity===done.identity);
        const planned=receipt&&api.planSantanderReceivablesMutuoDraft(receipt,date,recModel);
        if(!planned||planned.number!==done.number)throw new Error('Santander COR: título não pertence às novas inclusões confirmadas.');
        live=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
        const matches=api.findSantanderReceivablesMutuoExactMatches(live,planned);
        if(matches.length!==1)throw new Error('Santander COR: novo título não identificado de forma única para a baixa final.');
        if(matches[0].settlementDate&&matches[0].settlementDate!==date)
          throw new Error('Santander COR: novo título apresenta DT Baixa divergente; confira manualmente.');
        setStatus('CONTAS A RECEBER COR — baixa final do novo título '+done.number+'...');
        done.settled=matches[0].settlementDate===date?{ok:true,alreadySettled:true}:
          await api.settleSantanderReceivablesMutuo(document,receipt,date,recModel,{
            signal,onTrustedClick:actions.click,onTrustedHover:actions.hover,onTrustedText:actions.text,
            onTrustedKey:actions.key,onStatus:setStatus,onLog:log
          });
        if(!done.settled?.ok)throw new Error('Santander COR: baixa final sem confirmação; não repetir Salvar.');
        live=await api.collectSantanderReceivablesGridRecords(document,{signal,onTrustedClick:actions.click});
        if(signal.aborted)throw api.makeAbortError();
        const verified=api.findSantanderReceivablesMutuoExactMatches(live,planned);
        if(verified.length!==1||verified[0].settlementDate&&verified[0].settlementDate!==date||!verified[0].settlementDate&&done.settled.dateUnverified!==true)
          throw new Error('Santander COR: baixa final não confirmada; confira antes de continuar.');
        log('SANTANDER_RECEIVABLES_NEW_TITLE_SETTLED','Novo título processado na baixa final; títulos antigos não foram alterados.',
          {number:done.number,valueCents:planned.valueCents,dateUnverified:done.settled.dateUnverified===true});
      }
      // Revalidar todas as identidades após a última baixa, inclusive quando
      // a grade omite DT Baixa. A prova de envio só vale nesta execução.
      for(const done of results){
        const receipt=candidatesToLaunch.find(entry=>entry.identity===done.identity);
        const planned=api.planSantanderReceivablesMutuoDraft(receipt,date,recModel);
        const matches=api.findSantanderReceivablesMutuoExactMatches(live,planned);
        if(matches.length!==1||matches[0].settlementDate&&matches[0].settlementDate!==date||!matches[0].settlementDate&&done.settled?.dateUnverified!==true)
          throw new Error('Santander COR: verificação final dos novos títulos divergente; confira o Protheus.');
      }
      const dateUnverified=results.some(done=>done.settled?.dateUnverified===true);
      log('SANTANDER_RECEIVABLES_REGISTRATION_COMPLETE','Novos títulos incluídos e processados na baixa final; anteriores preservados.',
        {registered:results.length,existingSkipped:compare.already.length,dateUnverified});
      setStatus('CONTAS A RECEBER COR — novos títulos processados; encerrando...');
      await api.runSantanderReceivablesReturnHome(document,{
        signal,onTrustedClick:actions.click,onTrustedKey:actions.key,onStatus:setStatus,onLog:log
      });
      return {status:'completed',detail:dateUnverified?'Contas a Receber: novos títulos incluídos e Salvar baixa enviado; DT Baixa não exibida. Anteriores preservados.':'Contas a Receber: novos títulos incluídos e baixados na etapa final; anteriores preservados.',results};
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
        signal,onTrustedClick:actions.click,expectedDate:result.statementDate,
        onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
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
            registeredBefore:registered,confirmedBefore:regular.slice(0,successful),
            onLog:(category,message,data)=>diagnosticLogger.log(category,message,data),onStatus:setStatus
          });
          successful++;
          diagnosticLogger.log('SANTANDER_BANK_MOVEMENT_COMMITTED','Transferência confirmada pelo reset ou pela grade.',{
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
    item.disabled=true;item.style.cursor='default';item.style.background='var(--pos-ui-bg-eef6fb, #eef6fb)';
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
      await waitEmergencyStop(runningController);runningController=null;runningAbortOrigin='none';setCancelEnabled(false);
      window.setTimeout(()=>{item.textContent=original;item.disabled=false;item.style.cursor='pointer';item.style.background='transparent';},1800);
    }
  }

  async function runSantanderCorRoutine(item, routine, runOptions) {
    const isAdmin=runOptions?.environment==='ADM';
    const company=isAdmin?'ADM':'COR';
    const original = routine.label;
    item.disabled = true;
    item.style.cursor = 'default';
    item.style.background = 'var(--pos-ui-bg-eef6fb, #eef6fb)';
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
        item.style.color = 'var(--pos-ui-text-a12622, #a12622)';
      }
      window.setTimeout(() => {
        item.textContent = original;
        item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
        item.disabled = false;
        item.style.cursor = 'pointer';
        item.style.background = 'transparent';
      }, 3000);
    } finally {
      if (ownProtection) try { await stopBackgroundProtection(); } catch (_) {}
      await waitEmergencyStop(runningController);runningController=null;
      runningAbortOrigin = 'none';
      setCancelEnabled(false);
      // Retira o painel ao encerrar de verdade. Erros permanecem visíveis para debug.
      if (completedWithoutError) hideDebugPanel();
      // Cobre também os encerramentos normais sem arquivo de Pagamentos.
      window.setTimeout(() => {
        item.textContent=original; item.disabled=false;item.style.cursor='pointer';
        item.style.background='transparent';item.style.color='var(--pos-ui-text-1a1a1a, #1a1a1a)';
        closeMenu();
      },2000);
    }
    return null;
  }

  function requestIssFilePreparation(select,period='') {
    return new Promise((resolve,reject)=>chrome.runtime.sendMessage({type:select?'pos-protheus-iss-files-select':'pos-protheus-iss-files-status',period},response=>{
      const error=chrome.runtime?.lastError;
      if(error||response?.ok!==true){reject(new Error(error?.message||response?.error||'Não foi possível preparar os arquivos. Execute ATUALIZAR.cmd para atualizar o helper.'));return;}
      resolve(response);
    }));
  }

  // ISS: a competência dos arquivos e a data operacional são independentes.
  function issBaseDateFromInput(value){
    const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));
    return m?api.parseSantanderProtheusBaseDate(m[3]+'/'+m[2]+'/'+m[1]):'';
  }
  async function prepareIssConfirmedBaseDate(wanted, options){
    const {signal, onLog, startAfterFilter, filterRules, ...actions}=options;
    const read=()=>api.readSantanderProtheusBaseDate(document);
    const assertDate=async()=>{
      api.throwIfAborted(signal);
      const blocked=()=>!!api.findSantanderProtheusBaseDateDialog(document)||api.hasSantanderBankBlockingAlert(document);
      let observed=read();
      // Caminho rápido: não esperar quando a data já está confirmada.
      // Recuperar apenas leituras temporariamente vazias, nunca divergências reais.
      if(!observed&&!blocked()){
        onLog('ISS_BASE_DATE_WAIT','Barra temporariamente ilegível; aguardando nova leitura.',{wanted});
        await api.waitForCondition(()=>blocked()||!!read(),6000,120,signal);
        observed=read();
      }
      if(observed!==wanted||blocked()){
        onLog('ISS_BASE_DATE_BLOCKED','Data-base do ISS não confirmada.',{wanted,observed});
        throw Error('ISS: data-base não confirmada. Esperada: '+wanted+'.');
      }
    };
    if(!api.parseSantanderProtheusBaseDate(wanted))throw Error('ISS: confirme uma data-base válida antes de iniciar.');
    api.throwIfAborted(signal);
    if(api.findSantanderProtheusBaseDateDialog(document)||api.hasSantanderBankBlockingAlert(document))throw Error('ISS: feche os avisos e a janela de data-base antes de iniciar.');
    api.assertIssGridUnblocked(document);
    const ready=()=>api.getIssCorretoraAccountsPayableReadiness(document).ready;
    if(startAfterFilter&&(!ready()||!api.findIssFilterBanner(document)||!api.isIssGridFilteredByRules(document,filterRules)))throw Error('ISS: o filtro já aplicado não foi confirmado. Confira a grade ou desmarque a opção.');
    if(!await api.waitForStableCondition(()=>!!read(),6000,120,200,signal)) throw Error('ISS: não foi possível ler a data-base atual.');
    const previous=read();
    let rebuild=false;
    if(previous!==wanted){
      if(ready()){
        await api.runSantanderPayablesReturnHome(document,{...actions,signal,onLog});
        rebuild=!!startAfterFilter;
      }
      api.throwIfAborted(signal);
      await api.ensureSantanderProtheusBaseDate(document,wanted,{...actions,signal,onLog,onStatus:message=>actions.onStatus(message.replace('SANTANDER COR','ISS CORRETORA'))});
    }
    await assertDate();
    onLog('ISS_BASE_DATE_CONFIRMED','Data-base autorizada para o ISS.',{previous,wanted,changed:previous!==wanted,rebuildFilter:rebuild});
    return {startAfterFilter:!!startAfterFilter&&!rebuild,assertDate};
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
      card.setAttribute('aria-label', 'Opções do ISS');
      Object.assign(card.style, {
        width: 'min(720px, 94vw)', maxHeight:'94vh', overflowY:'auto', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif'
      });

      const title = document.createElement('div');
      title.textContent = 'Opções do ISS';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });
      const subtitle = document.createElement('div');
      subtitle.textContent = 'Escolha as tabelas e, se desejar, execute a baixa dos títulos pendentes.';
      Object.assign(subtitle.style, { marginTop: '5px', marginBottom: '14px', fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)' });

      const preparation=document.createElement('section');
      Object.assign(preparation.style,{border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'9px',padding:'12px',marginBottom:'12px',fontSize:'12px',lineHeight:'1.5',color:'var(--pos-ui-text-203844, #203844)'});
      const prepTitle=document.createElement('strong');prepTitle.textContent='Antes de começar';
      const steps=document.createElement('ol');Object.assign(steps.style,{paddingLeft:'20px',margin:'6px 0'});
      for(const text of ['Na Prefeitura de São Paulo, baixe a guia DAMSP paga do ISS da Corretora e os relatórios NFSe_E e NFSe em CSV (inscrição 58345965).','Use os três arquivos da mesma competência. Os CSVs precisam abranger o mês completo.','Clique abaixo e selecione juntos o PDF e os dois CSVs. A rotina organiza as cópias na pasta correta; os originais são preservados.']){const li=document.createElement('li');li.textContent=text;steps.appendChild(li);}
      const destination=document.createElement('div');destination.textContent='Pasta de destino: consultando…';Object.assign(destination.style,{overflowWrap:'anywhere',fontSize:'11px',marginBottom:'8px'});
      const periodLabel=document.createElement('label');periodLabel.textContent='Competência dos arquivos: ';
      const periods=document.createElement('select');periods.setAttribute('aria-label','Competência dos arquivos do ISS');periodLabel.appendChild(periods);
      const chooseFiles=document.createElement('button');chooseFiles.type='button';chooseFiles.textContent='Selecionar PDF e dois CSVs';Object.assign(chooseFiles.style,{padding:'8px 12px',margin:'8px 0',border:'1px solid #0079b8',borderRadius:'6px',background:'#0079b8',color:'#fff',cursor:'pointer',display:'block'});
      const filesState=document.createElement('div');filesState.setAttribute('role','status');filesState.textContent='Conferindo os arquivos da pasta…';
      preparation.append(prepTitle,steps,destination,periodLabel,chooseFiles,filesState);
      const baseDateSection=document.createElement('section');
      Object.assign(baseDateSection.style,{border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'9px',padding:'12px',marginBottom:'12px',fontSize:'12px',color:'var(--pos-ui-text-203844, #203844)'});
      const baseDateLabel=document.createElement('label');
      const detectedDate=api.readSantanderProtheusBaseDate(document);
      baseDateLabel.textContent=detectedDate?'A data '+detectedDate+' do Protheus está correta?':'Data-base atual não identificada. Confira a data do Protheus.';
      const baseDateInput=document.createElement('input');baseDateInput.type='date';baseDateInput.required=true;
      baseDateInput.setAttribute('aria-label','Data-base do Protheus');
      baseDateInput.value=detectedDate?detectedDate.split('/').reverse().join('-'):'';
      Object.assign(baseDateInput.style,{display:'block',margin:'8px 0',padding:'6px 9px',borderRadius:'6px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-203844, #203844)'});
      const baseDateHint=document.createElement('div');baseDateHint.textContent='Para alterar, selecione outra data. A rotina confirma a data antes de operar; se houver filtro já aplicado, ele será recriado ao mudar a data.';
      baseDateLabel.appendChild(baseDateInput);baseDateSection.append(baseDateLabel,baseDateHint);
      let fileInfo=null,preparing=false;

      const createOption = (text) => {
        const label = document.createElement('label');
        Object.assign(label.style, {
          display: 'flex', alignItems: 'center', gap: '9px', padding: '11px 12px', marginBottom: '8px',
          border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)',
          color: 'var(--pos-ui-text-203844, #203844)', fontSize: '13px', cursor: 'pointer', userSelect: 'none'
        });
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = false;
        checkbox.style.width = '17px';
        checkbox.style.height = '17px';
        checkbox.style.accentColor = 'var(--pos-ui-accent-0079b8, #0079b8)';
        const optionText = document.createElement('span');
        optionText.textContent = text;
        label.appendChild(checkbox);
        label.appendChild(optionText);
        return { label, checkbox };
      };

      const guideOption = createOption('Mostrar conferência da guia ISS');
      guideOption.checkbox.checked = true;
      const protheusOption = createOption('Mostrar registros encontrados no Protheus');
      protheusOption.checkbox.checked = true;
      const settlementOption = createOption('Baixar em sequência todos os títulos SIM ainda pendentes (banco 033, motivo DÉBITO CC)');
      settlementOption.checkbox.checked = true;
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
      start.disabled=true;
      for (const button of [cancel, start]) {
        Object.assign(button.style, {
          minWidth: '86px', height: '36px', padding: '0 14px', borderRadius: '8px',
          fontFamily: 'Arial, sans-serif', fontSize: '12px', fontWeight: '700', cursor: 'pointer'
        });
      }
      Object.assign(cancel.style, { border: '1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)', background: 'var(--pos-ui-bg-fff, #fff)', color: 'var(--pos-ui-text-304650, #304650)' });
      Object.assign(start.style, { border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', background: '#0079b8', color: '#fff' });
      actions.appendChild(cancel);
      actions.appendChild(start);

      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(baseDateSection);
      card.appendChild(preparation);
      card.appendChild(guideOption.label);
      card.appendChild(protheusOption.label);
      card.appendChild(settlementOption.label);
      card.appendChild(pauseDateOption.label);
      card.appendChild(afterFilterOption.label);
      card.appendChild(actions);
      backdrop.appendChild(card);
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));

      let finished = false;
      const finish = (value) => {
        if (finished) return;
        finished = true;
        if (backdrop.isConnected) backdrop.remove();
        resolve(value);
      };
      cancel.addEventListener('click', () => {if(!preparing)finish(null);});
      start.addEventListener('click', () => {const issBaseDate=issBaseDateFromInput(baseDateInput.value);if(preparing||!fileInfo?.ready||!issBaseDate)return;finish({
        issBaseDate,
        issPeriod:fileInfo.period,
        showGuideConference: guideOption.checkbox.checked === true,
        showProtheusRecords: protheusOption.checkbox.checked === true,
        settleAllRecords: settlementOption.checkbox.checked === true,
        pauseAtDueDate: pauseDateOption.checkbox.checked === true,
        startAfterFilter: afterFilterOption.checkbox.checked === true
      });});
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop&&!preparing) finish(null); });
      const syncPreparation=()=>{
        chooseFiles.disabled=preparing;periods.disabled=preparing||!periods.children.length;cancel.disabled=preparing;
        start.disabled=preparing||fileInfo?.ready!==true||!issBaseDateFromInput(baseDateInput.value);start.style.opacity=start.disabled?'.55':'1';
        baseDateInput.disabled=preparing;
      };
      const loadFiles=async(select=false,period='')=>{
        if(preparing||finished)return;preparing=true;syncPreparation();
        filesState.textContent=select?'Selecione a guia PDF e os dois CSVs na janela do Windows…':'Conferindo os arquivos…';
        try{
          const result=await requestIssFilePreparation(select,period);
          if(finished)return;
          if(result.cancelled){filesState.textContent=fileInfo?.ready?'Seleção cancelada. Os arquivos já preparados continuam disponíveis.':'Seleção cancelada. Selecione a guia e os dois CSVs para continuar.';return;}
          fileInfo=result;destination.textContent='Pasta de destino: '+result.directory;
          periods.replaceChildren();
          for(const value of result.periods||[]){const option=document.createElement('option');option.value=value;option.textContent=value.slice(4)+'/'+value.slice(0,4);periods.appendChild(option);}
          periods.value=result.period;
          const missing=(result.files||[]).filter(f=>!f.ready).map(f=>f.type);
          filesState.textContent=result.ready?(select?'Arquivos organizados. ':'')+'Pronto: guia PDF, NFSe_E e NFSe de '+result.period.slice(4)+'/'+result.period.slice(0,4)+'.'+(result.backupDirectory?' Versões anteriores guardadas em backup.':''):'Faltam arquivos válidos ou há duplicados: '+missing.join(', ')+'. Selecione os três arquivos da competência.';
          diagnosticLogger.log('ISS_FILES_PREPARED','Preparação dos arquivos do ISS antes de iniciar a rotina.',{period:result.period,ready:result.ready,copiedCount:result.copiedCount||0});
        }catch(error){
          // Importação falha não autoriza iniciar com o estado anterior.
          fileInfo=null;filesState.textContent=String(error.message||error);
        }finally{preparing=false;if(!finished)syncPreparation();}
      };
      baseDateInput.addEventListener('input',syncPreparation);
      baseDateInput.addEventListener('change',syncPreparation);
      chooseFiles.addEventListener('click',()=>loadFiles(true));
      periods.addEventListener('change',()=>loadFiles(false,periods.value));
      loadFiles();
      try { chooseFiles.focus(); } catch (_) {}
    });
  }

  function showIssCorretoraManualDatePause(data, signal) {
    return new Promise((resolve) => {
      const existing = document.getElementById('positiva-iss-corretora-date-pause');
      if (existing) existing.remove();

      const panel = document.createElement('div');
      panel.id = 'positiva-iss-corretora-date-pause';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'ISS – Pausa no Vencto Real');
      Object.assign(panel.style, {
        position: 'fixed', right: '24px', top: '86px', zIndex: '2147483647',
        width: 'min(350px, calc(100vw - 48px))', padding: '15px 16px', boxSizing: 'border-box',
        background: 'var(--pos-ui-bg-fff, #fff)', border: '1px solid var(--pos-ui-border-cbd8df, #cbd8df)', borderRadius: '12px',
        boxShadow: '0 16px 48px rgba(0,0,0,.28)', fontFamily: 'Arial, sans-serif', color: 'var(--pos-ui-text-203844, #203844)'
      });

      const title = document.createElement('div');
      title.textContent = 'Rotina pausada no Vencto Real';
      Object.assign(title.style, { fontSize: '15px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });

      const text = document.createElement('div');
      text.textContent = 'Digite a data desejada diretamente no campo Vencto Real do Protheus e depois clique em Continuar.';
      Object.assign(text.style, { marginTop: '7px', fontSize: '12px', lineHeight: '1.45', color: 'var(--pos-ui-text-536b77, #536b77)' });

      const suggested = document.createElement('div');
      suggested.textContent = 'Data automática seria: ' + String(data && data.suggestedValue || '');
      Object.assign(suggested.style, { marginTop: '8px', fontSize: '11px', color: 'var(--pos-ui-text-7a8d96, #7a8d96)' });

      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Continuar';
      Object.assign(button.style, {
        display: 'block', marginLeft: 'auto', marginTop: '13px', minWidth: '100px', height: '36px',
        padding: '0 16px', border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });

      panel.appendChild(title);
      panel.appendChild(text);
      panel.appendChild(suggested);
      panel.appendChild(button);
      (panel.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(panel));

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
      card.setAttribute('aria-label', 'ISS – Conferência da guia');
      Object.assign(card.style, {
        width: 'min(1320px, 96vw)', maxHeight: '90vh', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });

      const title = document.createElement('div');
      title.textContent = 'ISS – Conferência da guia';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });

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
          padding: '9px 10px', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px',
          background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)', boxSizing: 'border-box', whiteSpace: 'normal', overflow: 'hidden'
        });

        const label = document.createElement('span');
        label.textContent = field.label + ':';
        Object.assign(label.style, {
          flex: '0 0 auto', fontSize: '11px', fontWeight: '700', color: 'var(--pos-ui-text-617580, #617580)', userSelect: 'text'
        });

        const value = document.createElement('span');
        value.textContent = field.value;
        value.title = field.value;
        Object.assign(value.style, {
          minWidth: '0', fontSize: '13px', fontWeight: '600', color: 'var(--pos-ui-text-17313f, #17313f)', userSelect: 'text', cursor: 'text',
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
        border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', background: 'var(--pos-ui-bg-fbfdfe, #fbfdfe)', overflow: 'hidden'
      });

      const summary = document.createElement('summary');
      summary.textContent = 'Registros encontrados (' + String(records.length) + ')';
      Object.assign(summary.style, {
        padding: '10px 12px', cursor: 'pointer', fontSize: '13px', fontWeight: '700', color: 'var(--pos-ui-text-244654, #244654)', userSelect: 'none'
      });
      details.appendChild(summary);

      if (records.length > 0) {
        const tableWrap = document.createElement('div');
        Object.assign(tableWrap.style, { maxHeight: '380px', overflow: 'auto', borderTop: '1px solid var(--pos-ui-border-e3eaee, #e3eaee)' });
        const table = document.createElement('table');
        Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: 'var(--pos-ui-text-17313f, #17313f)' });

        const thead = document.createElement('thead');
        const headerRow = document.createElement('tr');
        ['Origem', 'NFS-e', 'Nº da guia', 'Código serviço', 'ISS devido'].forEach((text) => {
          const th = document.createElement('th');
          th.textContent = text;
          Object.assign(th.style, {
            position: 'sticky', top: '0', zIndex: '1', background: 'var(--pos-ui-bg-edf4f7, #edf4f7)', padding: '8px 10px',
            borderBottom: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', textAlign: text === 'ISS devido' ? 'right' : 'left',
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
          if (index % 2 === 1) tr.style.background = 'var(--pos-ui-bg-f8fbfd, #f8fbfd)';
          const values = [record.sourceType, record.nfseNumber, record.guideNumber, record.serviceCode, formatCents(record.issDueCents)];
          values.forEach((text, columnIndex) => {
            const td = document.createElement('td');
            td.textContent = String(text == null ? '' : text);
            Object.assign(td.style, {
              padding: '7px 10px', borderBottom: '1px solid var(--pos-ui-border-edf1f3, #edf1f3)', whiteSpace: 'nowrap',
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
        minWidth: '92px', height: '36px', border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });

      actions.appendChild(close);
      card.appendChild(title);
      card.appendChild(fieldsRow);
      card.appendChild(details);
      card.appendChild(actions);
      backdrop.appendChild(card);
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));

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
      card.setAttribute('aria-label', 'ISS – Registros encontrados no Protheus');
      Object.assign(card.style, {
        width: 'min(1500px, 97vw)', maxHeight: '92vh', background: 'var(--pos-ui-bg-fff, #fff)', borderRadius: '12px',
        boxShadow: '0 22px 70px rgba(0,0,0,.32)', padding: '18px', boxSizing: 'border-box',
        fontFamily: 'Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'hidden'
      });

      const title = document.createElement('div');
      title.textContent = 'ISS – Registros encontrados no Protheus';
      Object.assign(title.style, { fontSize: '17px', fontWeight: '700', color: 'var(--pos-ui-text-173847, #173847)' });

      const subtitle = document.createElement('div');
      subtitle.textContent = 'Filtro aplicado e grade carregada. Confira o resumo e os títulos antes de continuar.';
      Object.assign(subtitle.style, { fontSize: '12px', color: 'var(--pos-ui-text-617580, #617580)', marginTop: '-5px' });

      const fieldsRow = document.createElement('div');
      Object.assign(fieldsRow.style, {
        display: 'flex', flexDirection: 'column', gap: '8px', width: '100%'
      });
      const summarySections = api.buildIssProtheusSummarySections(summaryData, reconciliation);
      const settlementTones = {
        blue: ['var(--pos-ui-bg-eef7ff, #eef7ff)', 'var(--pos-ui-border-1681c4, #1681c4)'], green: ['var(--pos-ui-bg-eef9f2, #eef9f2)', 'var(--pos-ui-border-24854d, #24854d)'], amber: ['var(--pos-ui-bg-fff8e8, #fff8e8)', 'var(--pos-ui-border-c88612, #c88612)'],
        purple: ['var(--pos-ui-bg-f5efff, #f5efff)', 'var(--pos-ui-border-7b4bc4, #7b4bc4)'], slate: ['var(--pos-ui-bg-f2f6f8, #f2f6f8)', 'var(--pos-ui-border-627985, #627985)']
      };
      summarySections.forEach((sectionData) => {
        const section = document.createElement('section');
        section.setAttribute('data-summary-section', sectionData.id);
        Object.assign(section.style, {
          border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px', background: 'var(--pos-ui-bg-f8fbfd, #f8fbfd)', padding: '8px 10px', boxSizing: 'border-box'
        });
        const sectionTitle = document.createElement('div');
        sectionTitle.textContent = sectionData.title;
        Object.assign(sectionTitle.style, {
          color: 'var(--pos-ui-text-506975, #506975)', fontSize: '10px', fontWeight: '700', letterSpacing: '.35px',
          textTransform: 'uppercase', marginBottom: '6px'
        });
        const sectionGrid = document.createElement('div');
        const minimumWidth = sectionData.id === 'settlement' ? '170px' : (sectionData.id === 'conference' ? '190px' : '130px');
        Object.assign(sectionGrid.style, {
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(' + minimumWidth + ', 1fr))', gap: '6px'
        });
        sectionData.items.forEach((item) => {
          const box = document.createElement('div');
          const tone = settlementTones[item.tone] || ['transparent', 'var(--pos-ui-border-c7d4da, #c7d4da)'];
          Object.assign(box.style, {
            minWidth: '0', padding: sectionData.id === 'settlement' ? '7px 10px' : '5px 9px',
            borderLeft: (sectionData.id === 'settlement' ? '4px' : '1px') + ' solid ' + tone[1],
            borderRadius: '6px', background: sectionData.id === 'settlement' ? tone[0] : 'transparent', boxSizing: 'border-box'
          });
          const label = document.createElement('div');
          label.textContent = String(item.label);
          Object.assign(label.style, { fontSize: '10.5px', fontWeight: '700', color: 'var(--pos-ui-text-617580, #617580)', marginBottom: '3px' });
          const value = document.createElement('div');
          const hasCents = Object.prototype.hasOwnProperty.call(item, 'valueCents');
          value.textContent = hasCents ? money(item.valueCents) : String(item.value == null ? '—' : item.value);
          Object.assign(value.style, {
            fontSize: sectionData.id === 'settlement' ? '16px' : '14px', fontWeight: '700', color: 'var(--pos-ui-text-17313f, #17313f)',
            whiteSpace: 'normal', overflowWrap: 'break-word', lineHeight: '1.2'
          });
          box.appendChild(label);
          box.appendChild(value);
          if (item.detail || Object.prototype.hasOwnProperty.call(item, 'detailCents')) {
            const detail = document.createElement('div');
            detail.textContent = item.detail || money(item.detailCents);
            Object.assign(detail.style, { fontSize: '11px', color: 'var(--pos-ui-text-617580, #617580)', marginTop: '3px', whiteSpace: 'normal' });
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
        minHeight: '180px', maxHeight: '520px', overflow: 'auto', border: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', borderRadius: '9px'
      });
      const table = document.createElement('table');
      Object.assign(table.style, { width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: 'var(--pos-ui-text-17313f, #17313f)' });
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
          position: 'sticky', top: '0', zIndex: '1', background: 'var(--pos-ui-bg-edf4f7, #edf4f7)', padding: '8px 10px',
          borderBottom: '1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)', textAlign: index === columns.length - 1 ? 'right' : 'left',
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
        if (record.settlementSource === 'subset') tr.style.background = 'var(--pos-ui-bg-f3e8ff, #f3e8ff)';
        else if (record.municipalMatchKind === 'one-cent') tr.style.background = 'var(--pos-ui-bg-eaf4ff, #eaf4ff)';
        else if (record.municipalMatchStatus === 'matched') tr.style.background = 'var(--pos-ui-bg-eaf7ee, #eaf7ee)';
        else if (record.municipalMatchStatus === 'not-found') tr.style.background = 'var(--pos-ui-bg-fff5e8, #fff5e8)';
        else if (rowIndex % 2 === 1) tr.style.background = 'var(--pos-ui-bg-f8fbfd, #f8fbfd)';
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
            padding: '7px 10px', borderBottom: '1px solid var(--pos-ui-border-edf1f3, #edf1f3)', whiteSpace: 'nowrap',
            textAlign: key === 'titleValueCents' || key === 'municipalIssDueCents' || key === 'municipalDifferenceCents' ? 'right' : 'left',
            userSelect: 'text', cursor: 'text'
          });
          if (key === 'shouldSettle') {
            td.style.fontWeight = '700';
            td.style.color = record.municipalMatchStatus === 'not-applicable' ? 'var(--pos-ui-text-617580, #617580)' : (record[key] === true ? 'var(--pos-ui-text-19743b, #19743b)' : 'var(--pos-ui-text-7a4d17, #7a4d17)');
          }
          if (key === 'municipalDifferenceCents' && record.municipalMatchKind === 'one-cent') {
            td.style.fontWeight = '700';
            td.style.color = 'var(--pos-ui-text-005f9e, #005f9e)';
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
        minWidth: '92px', height: '36px', border: '1px solid var(--pos-ui-border-0079b8, #0079b8)', borderRadius: '8px',
        background: '#0079b8', color: '#fff', fontWeight: '700', cursor: 'pointer'
      });
      actions.appendChild(close);
      card.appendChild(title);
      card.appendChild(subtitle);
      card.appendChild(fieldsRow);
      card.appendChild(tableWrap);
      card.appendChild(actions);
      backdrop.appendChild(card);
      (backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(backdrop));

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

  // NF Corretora: análise, correlação local e consulta filtrada; sem criação de pedidos ou documentos.
  const INVOICE_DELAY_KEY = 'invoiceCorStepDelayMs';

  const INVOICE_SUPPLIER_KEY='invoiceCorSupplierCorrelationsV1';
  const INVOICE_SPECIES_KEY=protheusEnvironment==='administradora'?'invoiceAdmSupplierSpeciesV1':'invoiceCorSupplierSpeciesV1';
  const INVOICE_ENTRY_DEFAULTS_KEY=protheusEnvironment==='administradora'?'invoiceAdmSupplierEntryDefaultsV1':'invoiceCorSupplierEntryDefaultsV1';
  const invoiceEntryTypeValid=v=>/^\d{3}$/.test(String(v||''));
  const invoiceNatureValid=v=>/^\d{1,10}$/.test(String(v||''));
  const invoicePaymentTypeValid=v=>v==='01'||v==='03';
  const invoicePaymentDefault=(saved,commission)=>commission?'01':(saved?.paymentType||'');
  function invoicePaymentSelect(select,emptyLabel='Sem padrão'){for(const [v,label] of [['',emptyLabel],['01','01 — Transferência bancária'],['03','03 — Boleto']])select.add(new Option(label,v));return select;}
  // Naturezas COR fornecidas pelo usuário; somente códigos únicos existentes no cadastro.
  const INVOICE_NATURE_IMPORT_KEY='invoiceCorNatureImport6218Done';
  const INVOICE_NATURE_IMPORT={"000018|01":"21005","000019|01":"20805","000029|01":"20806","000057|01":"20801","000112|01":"20806","000164|01":"20401","000235|01":"20805","000370|01":"20827","000387|01":"20607","000396|01":"20107","000417|01":"20202","000444|01":"20802","000452|01":"20107","000495|01":"20905","000506|01":"20805","000510|01":"20110","000516|01":"20106","000571|01":"20805","000587|01":"40218","000588|01":"20102","000610|01":"20110","000642|01":"200001","000663|01":"20107","000664|01":"20107","000667|01":"20109","000678|01":"20801","000681|01":"20101","000690|01":"20702","000703|01":"20809","000710|01":"20827","000812|01":"20605","000817|01":"40201","000889|01":"20107","000918|01":"40218","000966|01":"20824","000967|01":"40219","001007|01":"20811","001102|01":"20109","001129|01":"20104","001137|01":"20902","001151|01":"20809","001165|01":"20902","001243|01":"20107","002014|01":"20607","002085|01":"20805","002098|01":"20828","002115|01":"20805","002145|01":"2000001","002161|01":"20607","002184|01":"20107","002264|01":"20801","002265|01":"20801","002288|01":"40219","002326|01":"21011","002331|01":"20828","002334|01":"20811","002423|01":"1","002432|01":"20811","002433|01":"20816","002434|01":"20703","002435|01":"20905","002436|01":"20807","002443|01":"200001","002449|01":"20905","002458|01":"20703","002461|01":"20807","002464|01":"20807","002465|01":"20706","002466|01":"200001","002467|01":"20812","002486|01":"20816","002488|01":"20816"};
  let invoiceNatureImportPending=null;
  async function invoiceNatureImportOnce(){
    if(protheusEnvironment!=='corretora')return;
    if(invoiceNatureImportPending)return invoiceNatureImportPending;
    const run=async()=>{
      const data=await chrome.storage.local.get([INVOICE_ENTRY_DEFAULTS_KEY,INVOICE_NATURE_IMPORT_KEY]);
      if(data[INVOICE_NATURE_IMPORT_KEY]===true)return;
      const raw={...(data[INVOICE_ENTRY_DEFAULTS_KEY]||{})};
      let changed=false;
      for(const [key,nature] of Object.entries(INVOICE_NATURE_IMPORT)){
        if(!invoiceSupplierByKey.has(key)||!invoiceNatureValid(nature))continue;
        const previous=raw[key];
        if(previous!=null&&(typeof previous!=='object'||Array.isArray(previous)))continue;
        if(previous?.nature!=null&&String(previous.nature).trim()!=='')continue;
        raw[key]={...previous,nature};changed=true;
      }
      await chrome.storage.local.set({...(changed?{[INVOICE_ENTRY_DEFAULTS_KEY]:raw}:{}),[INVOICE_NATURE_IMPORT_KEY]:true});
    };
    // Serializa a importação entre abas do mesmo Protheus quando Web Locks estiver disponível.
    invoiceNatureImportPending=(async()=>{if(globalThis.navigator?.locks?.request)await navigator.locks.request(INVOICE_NATURE_IMPORT_KEY,run);else await run();})();
    try{await invoiceNatureImportPending;}finally{invoiceNatureImportPending=null;}
  }
  async function invoiceEntryDefaultsLoad(){await invoiceNatureImportOnce();const data=await chrome.storage.local.get(INVOICE_ENTRY_DEFAULTS_KEY);return Object.fromEntries(Object.entries(data[INVOICE_ENTRY_DEFAULTS_KEY]||{}).filter(([k,v])=>invoiceSupplierByKey.has(k)&&v&&typeof v==='object').map(([k,v])=>[k,{entryType:invoiceEntryTypeValid(v.entryType)?v.entryType:'',nature:invoiceNatureValid(v.nature)?v.nature:'',paymentType:invoicePaymentTypeValid(v.paymentType)?v.paymentType:''}]));}
  async function invoiceEntryDefaultsSave(key,patch){if(!invoiceSupplierByKey.has(key)||Object.entries(patch).some(([k,v])=>v!==''&&!(k==='entryType'?invoiceEntryTypeValid(v):k==='nature'?invoiceNatureValid(v):k==='paymentType'&&invoicePaymentTypeValid(v))))throw Error('Tipo de entrada, natureza ou tipo de pagamento inválido.');const latest=await invoiceEntryDefaultsLoad();latest[key]={...latest[key],...patch};await chrome.storage.local.set({[INVOICE_ENTRY_DEFAULTS_KEY]:latest});const saved=(await invoiceEntryDefaultsLoad())[key];if(Object.keys(patch).some(k=>saved?.[k]!==patch[k]))throw Error('Padrão não confirmado.');}

  const invoiceSpeciesValid=v=>v==='REC'||v==='NFS';
  async function invoiceSpeciesLoad(){const data=await chrome.storage.local.get(INVOICE_SPECIES_KEY);return Object.fromEntries(Object.entries(data[INVOICE_SPECIES_KEY]||{}).filter(([key,v])=>invoiceSupplierByKey.has(key)&&invoiceSpeciesValid(v)));}
  async function invoiceSpeciesSave(key,value){if(!invoiceSupplierByKey.has(key)||!invoiceSpeciesValid(value))throw Error('Espécie inválida.');const latest=await invoiceSpeciesLoad();latest[key]=value;await chrome.storage.local.set({[INVOICE_SPECIES_KEY]:latest});if((await invoiceSpeciesLoad())[key]!==value)throw Error('Espécie padrão não confirmada.');}
  function invoiceSpeciesGuess(analysis,sources){
    const model=String(analysis.model||'');
    const text=sources.filter(Boolean).map(s=>String(s.pages?.[0]?.text||'').slice(0,2200).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()).join('\n');
    const receipt=/(?:^|\n)\s*recibo(?:\b|\s)/m.test(text)||/\brecibo\s+(?:de servicos?|n[ºo°.]?\s*\d)/.test(text);
    const fiscal=/^NFS-e|^NF-e/.test(model)||/\bnota fiscal(?: eletronica)?\b|\bdanfse\b/.test(text);
    if(fiscal&&!receipt)return {value:'NFS',reason:'Nota fiscal identificada — confira a espécie.'};
    if(receipt&&!fiscal)return {value:'REC',reason:'Recibo identificado — confira a espécie.'};
    return {value:'',reason:'Espécie não confirmada — selecione REC ou NFS.'};
  }
  const INVOICE_SUPPLIERS=[["000001","01","POSITIVA ADMINISTRADORA DE BENEFICIOS LT"],["000002","01","PAULO HENRIQUE MOURAO SAMPAIO"],["000003","01","MIGUEL LUIS LUONGO"],["000004","01","DELL COMPUTADORES DO BRASIL LTDA"],["000004","02","DELL COMPUTADORES DO BRASIL LTDA"],["000005","01","CONDOMÍNIO GREEN DESIGN OFFICE SANTANA"],["000007","01","ELETROPAULO METROPOLITANA ELETRECIDADE"],["000008","01","VIVO"],["000009","01","PMSP"],["000010","01","ASSURE ADM CORRETAGEM DE SEGUROS EIRELI"],["000011","01","RESOLUTO CONTABIL EIRELI - ME"],["000013","01","TELELOK CENTRAL DE LOCAÇÕES E COMPRAS LT"],["000014","01","ENERGY IMOVEIS LTDA- EPP"],["000015","01","CONSELHO REGIONAL DE MEDICINA DO ESTADO"],["000016","01","CONSELHO REGIONAL DE ODONTOLOGIA DE SP"],["000017","01","JCM NITEROI REFRIGERAÇÃO LTDA"],["000018","01","L5 NETWORKS COMERCIO EM TELECOMUNICACOES"],["000019","01","TOTVS SA"],["000020","01","TICKET SERVICOS S/A"],["000021","01","SAO PAULO TRANSPORTE S A"],["000022","01","NEXER ENTERPRISE APPLICATIONS HOLDING S."],["000023","01","WESTCON BRASIL LTDA"],["000024","01","ANA CANEVER"],["000025","01","CAIXA ECONOMICA FEDERAL"],["000026","01","JAILSON DOS SANTOS SENA - ME"],["000027","01","PROMOBOM AUTOPASS S. A."],["000028","01","R ALVES PEREIRA"],["000029","01","RR ARENA SOLUCOES CONTABEIS LTDA"],["000030","01","UNIVERSAL TELECOM S A"],["000031","01","LOGGI TECNOLOGIA LTDA"],["000032","01","CECILIA THOMAZIA DE SOUZA BANDEIRA"],["000033","01","FERNANDA WALLY ROSA DE SOUZA BANDEIRA"],["000034","01","RAIMUNDA DE OLIVEIRA MAIA"],["000035","01","AMIL ASSISTENCIA MEDICA INTERNACIONAL SA"],["000036","01","ULISSES OZZETTI 11400101824"],["000037","01","KALUNGA COMERCIO E INDUSTRIA GRAFICA LTD"],["000038","01","QWW CONSULTORIA E SERVIÇO EM TECNOLOGIA"],["000039","01","GABRIEL JORDAO CARRIJO CUSTODIO LTDA"],["000040","01","ORIENS CONSULTORES E AUDITORES INDEPENDE"],["000041","01","GOVERNO DO ESTADO DE SÃO PAULO"],["000042","01","UNIGIN SERVICOS MEDICOS LTDA"],["000043","01","TUTTI MARKETING SERVICOS DIGITAIS LTDA M"],["000044","01","SAVATORE MORELLO E MORELLO ASSESSORIA EM"],["000045","01","CLAUDIO DE ALBUQUERQUE HAIDAMUS"],["000046","01","MARISA DI BONITO LEITE DE CAMARGO"],["000047","01","FM IMPRESSOS PERSONALIZADOS LTDA"],["000048","01","ORIENS SERVICOS DE APOIO ADMINISTRATIVO"],["000049","01","CAIXA SEGURADORA ESPECIALIZADA EM SAUDE"],["000050","01","LOJA ELECTROLUX COM VIRTUAL DE ELETRODOM"],["000051","01","SIN EMPREG AG AUT COM EMP ASS P IF PQ EM"],["000052","01","WEIKERSHEIMER CASTRO E WAJNBERG ADVOGADO"],["000053","01","CA BOTTON CONSULTORIA EM INFORMATICA"],["000054","01","ANTONIO JOSE VIANNA DE OLIVEIRA"],["000055","01","EMPRESA BRASILEIRA DE CORREIOS E TELEGRA"],["000056","01","HUBERT IMOVEIS E ADMINISTRACAO LTDA"],["000057","01","MLUONGO PRESTACAO DE SERVICOS EM TI LTDA"],["000058","01","JULIANA VEIGA MASCARENHAS"],["000059","01","FELIPE FILGUEIRA AMARAL"],["000060","01","NADIA GISELE SOUSA"],["000061","01","LUCIED BUDNE"],["000062","01","INGRID DE CASTRO SALDANHA NUNES"],["000063","01","DANIEL BACCARAT CARNEIRO DA CUNHA GARCIA"],["000064","01","DIANA HELENA SOARES ROCHA MARINHO"],["000065","01","IGOR KAPICH PIRES"],["000066","01","PEDRO CORREA BOA NOVA"],["000067","01","LUIZA CORREA BOA NOVA"],["000068","01","CESAR CORREA BOA NOVA"],["000069","01","DANIEL ESTIMA DA ROSA"],["000070","01","TIAGO SOUSA FERNANDEZ"],["000071","01","MAURICIO SADA"],["000072","01","THAMISE DE FALCO BAPTISTA"],["000073","01","VINICIUS BRITO GUEDES"],["000074","01","ROQUE BOHNENBERGER JUNIOR"],["000075","01","IG EDITORA GRAFICA LTDA - ME"],["000076","01","ASSOCIACAO UNIVERSIDADE CORPORATIVA ABRA"],["000077","01","TALITA BEITHUM RIBEIRO"],["000078","01","ANDREWS LOPES MEIRELES"],["000079","01","GABRIEL LUIZ NUNES DA SILVA"],["000080","01","PEDRO MORAIS DE ARAUJO"],["000081","01","GABRIELA MORAIS DE ARAUJO"],["000082","01","JOAO HENRIQUE LUZ SOUSA PACHECO BEZERRA"],["000083","01","GERLIANE LUZ SOUSA PACHECO BEZERRA"],["000084","01","ANNA CAROLINA CARDINALI FRANCA"],["000085","01","MIRNA TERESINHA STEFFANI VARGAS"],["000086","01","BARBARA COSTA DE OLIVEIRA"],["000087","01","RICHARD PETITO GARBUGGIO"],["000088","01","RODRIGO CESAR DANTAS CARVALHO"],["000089","01","RAFAEL CORREA GOMES"],["000090","01","FERNANDA LUZIA PIMENTEL BITTENCOURT"],["000091","01","HELENA MARCIA SILVA DE JESUS"],["000092","01","JUSCYLLAN SANTANA QUEIROZ"],["000093","01","CAMILA CESAR CAVALCANTI POTENCIO"],["000094","01","EVELYN GOMES DE LIMA"],["000095","01","MBCORP SOLUCOES COSPORATIVAS E NEGOCIOS"],["000096","01","ALCINDO BRUSTOLIN"],["000097","01","MARIA EDUARDA GALIL DE CARVALHO VALENTIM"],["000098","01","CAMILA MORI FUJITA"],["000099","01","THEREZA NARDELLI E SILVA"],["000100","01","LUISA SORIO FLOR"],["000101","01","DANIELE LOUISE GUIMARAES TENUT"],["000102","01","RAFAELE CRISTINE GUIMARAES TENUTO"],["000103","01","ISABELE HELENE GUIMARAES TENUTO"],["000104","01","CAMILA ANJOS E ANJOS"],["000105","01","RENATO MAZIERO ANDREGHETTO"],["000106","01","GABRIEL DIEGO DE AGUIAR ARANHA 396680608"],["000107","01","GLICIELE ROZZANTI DA SILVA"],["000108","01","LUCIA YOSHIE KURA MATSUNO"],["000109","01","JACINTO LAURENTINO DOS SANTOS 0437188086"],["000110","01","WESLEY DOS SANTOS PERSIANAS – ME"],["000111","01","ENG SEG SEGURANCA DO TRABALHO EIRELLI ME"],["000112","01","TANIA REGINA DE AMARAL 10328749886"],["000113","01","ELIAS RAMOS GIMENES 66230586134"],["000114","01","LUIZA PASSOS MOTA GUERRA"],["000115","01","MURILO CHIUMENTO"],["000116","01","ZAQUEU SOARES RIBEIRO"],["000117","01","RITA DE CASSIA BARBOSA BISPO"],["000118","01","BEATRIZ LOPES SILVA"],["000119","01","VINICIUS RODRIGUES FERREIRA DE OLIVEIRA"],["000120","01","MONICA RODRIGUES FERREIRA DE OLIVEIRA"],["000121","01","ALEXANDRE RODRIGUES FERREIRA DE OLIVEIRA"],["000122","01","ISABELLA CAROLINE DOS SANTOS BARBOSA"],["000123","01","ANELISE CRISTINI DE ABREU"],["000124","01","ADRIANA ROBERTA BRANCO"],["000125","01","LUCAS ALVES MELO 34322512895"],["000126","01","MATEUS MATHIAS DOS SANTOS BERGAMIN"],["000127","01","PEDRO DA MOTA FARIAS"],["000128","01","CAROLINA ROSSATO FERREIRA"],["000129","01","ANA CLARA TOLENTINO CABRAL"],["000130","01","LEONARDO CAMPOS UGLIARA"],["000131","01","ALINE DE MELO FIGUEIREDO"],["000132","01","PAULO HENRIQUE WIESE TEIXEIRA"],["000133","01","IURI USEDA SANTANA"],["000134","01","MARINEZ LOURENCO DA VEIGA"],["000135","01","LURDES TIEKO IAMAMOTO CUZZIOL"],["000136","01","ZENVIA MOBILE SERVICOS DIGITAIS SA"],["000137","01","ALTRUDES FERRELLI LOURES"],["000138","01","VIDROS SAO LUIS LTDA - ME"],["000139","01","CAROLINA CARNEIRO DA CUNHA DE ARAUJO"],["000140","01","CRISTIANO LEPIKSON FILHO"],["000141","01","JULIANA SANTANA MENEZES"],["000142","01","VANESSA MARTINS DE OLIVEIRA DAVID"],["000143","01","KAREN CRISTINE STADLER SANTOS"],["000144","01","CAIO FRANCISCO STADLER SANTOS"],["000145","01","MARCELLA MACEDO FERNANDES FERREIRA"],["000146","01","CLARISSA LOUISE MACEDO MOURA"],["000147","01","MAYRA VILLAS BOAS FRASNCISCO"],["000148","01","START PRINT ARTES GRAFICAS LTDA ME"],["000149","01","MARIANNA ROSALIA KRIZAN TEIXEIRA"],["000150","01","VIVIANE DANTAS CERQUEIRA"],["000151","01","RICARDO VIDAL JUNIOR"],["000152","01","EMANUELE OLIVEIRA SANTOS"],["000153","01","IVANESSA ALVES DE LIMA"],["000154","01","PAULA CAMPOLINA FERNANDES"],["000155","01","JEAN CARLO BOLSONI RODRIGUES"],["000156","01","JOAO DIOGO DE SOUZA CAVALCANTE"],["000157","01","VANESSA MACHADO TEIXEIRA"],["000158","01","NATALIA SANTOS REZENDE"],["000159","01","SUPRICORP SUPRIMENTOS LTDA"],["000160","01","RAFAEL DUARTE CATAO"],["000161","01","BARBARA RODRIGUES DIAS BARROS"],["000162","01","ANA CARLA DE CASTRO FREITAS SOARES"],["000163","01","NAYHARA PEREIRA DA SILVA CAMARGO"],["000164","01","BRADESCO SAUDE SA"],["000165","01","MILA NEIVA FERREIRA"],["000166","01","MATHEUS MORENO DE FIGUEIREDO"],["000167","01","KAREN CRISTINA DE FATIMA GUEDES ALBINO"],["000168","01","AMANDA FERREIRA RODRIGUES"],["000169","01","TOPNET INFORMATICA LTDA"],["000170","01","MARCELO CASTILHOS DE OLIVEIRA"],["000171","01","RICARDO WAGNER DA SILVA SOARES"],["000172","01","JOAO VICTOR MALTA"],["000173","01","ROMULO ROSSETO PETEK"],["000174","01","RAISSA PIRES MORAIS"],["000175","01","DANIEL SEVERO PEDROSA"],["000176","01","RAFAELA DE ANGELIS BARROS"],["000177","01","ROSSANA FELIPE DA SILVA"],["000178","01","FLAVIO COSTA SANTIAGO TAJI"],["000179","01","LIVIA ALMEIDA ADRIANO"],["000180","01","WILLYAN LUDGERO OLIVEIRA DE SOUSA"],["000181","01","B&C ASSESSORIA EMPRESARIAL, CONSULTORIA"],["000182","01","PONTO FIRME BORDADOS E COMERCIO E SERVIC"],["000183","01","EDUARDO RAIMO"],["000184","01","HILDA MARIA SEVERO"],["000185","01","REGINA LUCIA HENRIQUE"],["000186","01","GRAFICA E EDITORA REVELACAO LTDA"],["000187","01","GRAFSTOCK GRAFICA E COMUNICACAO VISUAL L"],["000188","01","A ALBUQUERQUE SILVA COM MAQS DE CAFE"],["000189","01","MJ DE J PIRON EPP"],["000190","01","CLZ PRODUCOES LTDA - ME"],["000191","01","M A RIBEIRO AIRES ME"],["000192","01","RENATA BARBOSA BATISTA ME"],["000193","01","ERICK BONNEMASOU JACCOUD"],["000194","01","ALVARO LUIZ MARTINS"],["000195","01","EWERTON BRUNO MELO SOUSA"],["000196","01","FLAVIO GERALDO PETRO"],["000197","01","PEDRO GUILHERME FERREIRA RODRIGUES"],["000198","01","IVAN MONTANARI LIMA"],["000199","01","MARCEL KLUWE DOS SANTOS"],["000200","01","JESSICA FERREIRA MAIA"],["000201","01","WILLIAN ALVES RIBEIRO MAIA"],["000202","01","CARMEN CELIA MACEDO AGUIAR"],["000203","01","IVAN FURTADO BRAGANCA"],["000204","01","SERENA NOGUEIRA E SILVA BRAGANCA"],["000205","01","WILDO BARBOSA GRACA"],["000206","01","MARILIA LIRA DA SILVEIRA COELHO"],["000207","01","PAULA CUNHA TANSCHEIT"],["000208","01","RAUL TANSCHEIT"],["000209","01","LEONARDO MARQUES CALAZANS"],["000210","01","GIOVANI ANTON PETRO"],["000211","01","SAVATORE MORELLO ASSESSORIA EMPRESARIAL"],["000212","01","CAMILLA ALVES REBOUCAS"],["000213","01","FREDDY RUAS GUEDES"],["000214","01","WINGSIT INFORMACAO E TECNOLOGIA LTDA"],["000215","01","CERTISIGN CERTIFICADO DIGITAL SA"],["000216","01","DULCILMA FREIRE ISIDRO"],["000217","01","LAURO DE DIMAS DE CARVALHO"],["000218","01","JOSE MARCOS VIANA DE ANDRADE"],["000219","01","LUIZ FERNANDO GUIMARAES CAMPOS"],["000220","01","VALERIA BUENO FERREIRA MENQUINI"],["000221","01","TANIA  DALFIOR CARDOSO"],["000222","01","DANUZIA GOMES DA SILVA BRANDAO"],["000223","01","VALMIRA NAIR DE SOUSA"],["000224","01","DIEGO DE SOUSA ALENCAR"],["000225","01","RAONI DE OLIVEIRA SALLES FRANCO"],["000226","01","MARIANA DE SOUSA BOIANOVSKY"],["000227","01","GUILHERME BOIANOVSKY VIEIRA"],["000228","01","FERNANDA SOUZA CAMPOS"],["000229","01","PURPOZ BORDADOS EIRELI"],["000230","01","PJ BANK DE TRINDADE ASSESSORIA EM TECNOL"],["000231","01","FELIPE ROBERTO WERKA"],["000232","01","YANN GUSMAO ALVES DIAS TAVARES"],["000233","01","RAFAEL EDUARDO RIBEIRO SPOSITO"],["000234","01","CLASSI CORRETORA E ADMINISTRADORA DE SEG"],["000235","01","BARBARA LC"],["000240","01","KATIA MARIA ANTONIOLI RITTER"],["000241","01","ROSANGELA EURIDICE MARTINS DA SILVA"],["000242","01","LORENA DE MORAES NASCIMENTO LEITE"],["000243","01","RUTH BRAZ RAMIREZ"],["000244","01","JOÃO PEREIRA ALVIM"],["000245","01","JOSIVAN ANTONIO DE SOUZA"],["000246","01","MARILIA REIS VIEIRA GUILHERME"],["000247","01","GUILHERME DOS SANTOS MARQUES"],["000248","01","BRUNO CHIMINAZZO"],["000249","01","HILMA TERESA ALBUQUERQUE BELLOT"],["000250","01","CONRADO FAVALESSA RODRIGUES"],["000251","01","RENATO JOSE THOMPSON"],["000252","01","EDMILSON SOARES PEREIRA"],["000253","01","JOAQUIM ALBERTO CARDOSO"],["000254","01","KATIA MARIA MANSUR ARAÚJO E SILVA"],["000255","01","AMANDA DE OLIVEIRA BAPTISTA"],["000256","01","VANESSA GABRIELLE NEVES CAMARA"],["000257","01","ELIANE BEZERRA CABRAL FAGUNDES"],["000258","01","M M YABUTA SEGUROS"],["000259","01","CAMILA ROMEIRO QUEIROZ SAMPAIO"],["000260","01","BULLS PUBLICIDADE E MARKETING LTDA-ME"],["000261","01","RD GESTAO E SISTEMAS SA"],["000262","01","LARISSA SANTOS DAS NEVES"],["000263","01","MAURICIO DE AQUINO PECLAT"],["000264","01","EVELINE SANTOS MECENA DE ALMEIDA"],["000265","01","MICHELE ANTUNES"],["000266","01","G&A COMUNICACAO CORPORATIVA LTDA"],["000267","01","MAYRA MITSUE YABUTA"],["000268","01","ASSOCIACAO DOS PASSAGEIROS EXECUTIVOS DO"],["000269","01","VICTOR SOUSA COSTA"],["000270","01","WAGNER LUIS PEREIRA"],["000271","01","BRUNO VALIATE BAPTISTA CUPERTINO"],["000272","01","PROLUCROS ASSESSORIA EMPRESARIAL EMPLTDA"],["000273","01","BERNARDO JOSE CUNHA TORQUATO"],["000274","01","OLGA ARANTES VIEIRA"],["000275","01","LILIAN DUARTE MOURA SANTOS SILVA"],["000276","01","MARIA GORETI NOVAES MODESTO DALVES"],["000277","01","DIVULG COMUNICACAO VISUAL LTDA EPP"],["000278","01","RISIA MARTINS BALDO"],["000279","01","THIAGO SILVA FERREIRA ME"],["000280","01","LETICIA DE SOUZA ALVIM"],["000281","01","LEONARDO FERREIRA FONTES"],["000282","01","FERNANDO CRUZ CAMPOS"],["000283","01","JOSUÉ NAZÁRIO VIANA PEREIRA"],["000284","01","CARPACCIO ADMINISTRACAO DE BENS PROPRIOS"],["000285","01","HFS ADMINISTRACAO E PARTICIPACOES LTDA"],["000286","01","LIMPADORA VELOZ FARIA LIMA EIRELI ME"],["000287","01","FAUSTO NAILSON LOPES"],["000288","01","CONDOMINIO ESCRITORIO MORUMBI PRIME"],["000289","01","YURI GUSMAO ALVES DIAS TAVARES"],["000290","01","REGISNALDO RODRIGUES DOS REIS"],["000291","01","FELIPE BESERRA DA SILVA"],["000292","01","RAFAEL CARDOSO REIS"],["000293","01","JORGE VIDOTE ESLAVA"],["000294","01","SATURNINO GOMES DOS SANTOS"],["000295","01","WELINTON ALBERTO QUINELATTO RANDO 218535"],["000296","01","SAVATORE MORELLO E MORELLO ASSESSORIA EM"],["000297","01","JESSICA GABRIELA RANFT LUZ CUNHA"],["000298","01","LARA CARDOSO GOULART"],["000299","01","INEZ CAMPOS MENDES DE MELO"],["000300","01","BERNADETE MARIA GONCALVES MARTINS"],["000301","01","DIOGO LOPES DE ALMEIDA"],["000302","01","TALITA SOARES FIGUEIREDO"],["000303","01","TIAGO FIGUEIREDO LEAL"],["000304","01","VIA VAREJO S/A"],["000306","01","LL CORRETORA DE SEGUROS LTDA"],["000307","01","CONSELHO REGIONAL DE MEDICINA DO ESTADO"],["000308","01","SQUADS SOLUCOES E DESENVOLVIMENTO DE SOF"],["000309","01","GRUPO HOSPITALAR DO RIO DE JANEIRO LTDA."],["000310","01","JAQUELINE DE SOUZA ZIOLE"],["000311","01","ANGELA MARIA GUIMARAES MARTINS"],["000312","01","DIOGO CARDOSO NOGUEIRA DE OLIVEIRA"],["000313","01","CLASSI CORRETORA DE SEGUROS LTDA"],["000314","01","MONICA MARTINS GUIMARAES"],["000315","01","SOOMAR ASSESSORIA E CORRETAGEM DE SEGURO"],["000316","01","RAFAEL FERRARI SANTANA VAZ"],["000317","01","RAFAEL RODRIGO SILVA DE SOUZA"],["000318","01","NAIARA ABREU DE OLIVEIRA SILVA"],["000319","01","MIRELLA SCHMIDT"],["000320","01","ERIC FELIPE UGLIANO RIBEIRO"],["000321","01","CASSIANA KNAPIK CALIXTO"],["000322","01","CELIA MARIA GLODES BLUM"],["000323","01","IGOR DUMIT DA JUSTA MORAES"],["000324","01","ARTUR ANDRADE GOMES MOURA"],["000325","01","CRISTIANE GOMES DA SILVA BRANDAO"],["000326","01","ANA CAROLINA LUZ BERTOLINE"],["000327","01","MARIA DE NAZARE BORGES LISBOA"],["000328","01","THIAGO ERIR CADETE MENEGUZZO"],["000329","01","JOAO ROBERTO OLIVEIRA SOUZA"],["000330","01","VANIA APARECIDA FRANCHI QUINHONEIRO"],["000331","01","BIANCA ROCHA"],["000332","01","IGOR MOTA DE ALBERGARIA"],["000333","01","JULIANA MALUHY MAGNINO"],["000334","01","DEBORA GOEDERT"],["000335","01","TALITA MENTA ALMEIDA"],["000336","01","ALDENOR DE CASTRO MADEIRA NETO"],["000337","01","LUISA HELENA DALCIN LACERDA"],["000338","01","GABRIELA DE OLIVEIRA CASSIMIRO"],["000339","01","POLICHAT SOLUCOES ADMINISTRATIVAS E WEB"],["000340","01","MARCUS CEZAR PAIVA DE OLIVEIRA"],["000341","01","RAFAELA MIRANDA BARRETO"],["000342","01","ELAINE COSTA LEAO"],["000343","01","LUCIANO CASTRO DE JESUS"],["000344","01","MARIA CRISTINA GOULART FARIA"],["000345","01","ALLISSON LUIS DE SOUZA LIMA"],["000346","01","MARIA CRISTINA GOULART"],["000347","01","SAVATORE MORELLO ASSESSORIA EMPRESARIAL"],["000348","01","DAVID CARLOS HOMSI FERNANDES"],["000349","01","BIANCA LOZANO FERNANDES"],["000350","01","ROSEMARY FERREIRA DA ROCHA CHAVES"],["000351","01","JOSE GILBERTO BASTOS REIS"],["000352","01","LUIZE FERNANDES BORDIGNON"],["000353","01","AGENCIADOR CREMERJ"],["000354","01","ADELIA MARIA REBOUCAS CUNHA"],["000355","01","RAFAEL MARQUES CALAZANS"],["000356","01","JULIANO MEDEIROS RODRIGUES"],["000357","01","MARINA SANTANA BASTOS BARROSO"],["000358","01","MURILO HUMBERTO TOBIAS MARINS"],["000359","01","LUCAS LAUPMAN SOCIEDADE INDIVIDUAL DE AD"],["000360","01","SIMONE SILVA COLLOPY"],["000361","01","JESSICA ALVES KOBASHI"],["000362","01","ADRIANA DA SILVA RODRIGUES"],["000363","01","DIOGO THADEU MEIRA"],["000364","01","DIEGO JESUS SILVA 39029045850"],["000365","01","EDUARDO TELO GOMES JARDIM"],["000366","01","JULIANA LAGE CAMPOS"],["000367","01","VANIA MARTA PIRES LAGE"],["000368","01","DESIREE FONSECA DONATO"],["000369","01","MEDISANITAS BRASIL ASSISTÊNCIA INTEGRAL"],["000370","01","ASTOPPELLI TREINAMENTO E GESTAO EIRELI"],["000371","01","BRUNA CAMPOS ZANIBONI"],["000372","01","ASSEMPERJ"],["000373","01","SWILE DO BRASIL S.A."],["000374","01","AMANDA KAROLINE PEREIRA DOS SANTOS"],["000375","01","ASSOCIACAO NACIONAL DOS ESTUDANTES - ANE"],["000376","01","SUZANA BLECKMANN REIS"],["000377","01","MAYARA DIAS MARQUES FONTES"],["000378","01","QUALYCESTAS EXPRESS LTDA"],["000379","01","AGENCIADOR CREMERJ 2"],["000380","01","ROBERTO QUEIROZ DOS SANTOS"],["000381","01","WIZ SAUDE SOLUCOES E CORRETAGEM DE SEGUR"],["000382","01","PRISCILLA MARTINS DE CAMARGO CASTELHANO"],["000383","01","MARINA IGNACHITI GOMES MONTEIRO DCASTRO"],["000384","01","DEISE VERONICA DA CUNHA MORAES"],["000385","01","TRANQUILA VILAS BOAS COSTA"],["000386","01","CLAUDIO CAPOVILLA BRABO"],["000387","01","JORGE GERALDO SILVA"],["000388","01","JULIANNA FONSECA MARCELINO QUERES"],["000389","01","FERNANDA PALMAS FERNANDES GRECO"],["000390","01","ELIANE ALBUQUERQUE BESERRA"],["000391","01","RICARDO FELICE DALESSANDRO"],["000392","01","VIVIANNE FLORENCIO DE FREITAS"],["000393","01","JESSICA AFONSO SANTANA"],["000394","01","JOSIMAR RUFINO DE CARVALHO JUNIOR"],["000395","01","NATASHA ANDRADE TEBERGES"],["000396","01","BL CORRETORA DE SEGUROS LTDA"],["000398","01","MYCHELLE AGATA DA SILVA MONTEIRO"],["000399","01","RONALDO FRANCA CRUZ"],["000400","01","ORANDO DE SOUSA NOGUEIRA"],["000401","01","GABRIEL NOGUEIRA DE LIMA"],["000402","01","THAIS DE LIMA ANDRADE"],["000403","01","CONTROL MED SAUDE OCUPACIONAL LTDA"],["000404","01","ALINE ALMEIDA DOS SANTOS"],["000405","01","TATIANA DE OLIVEIRA PEREIRA"],["000406","01","ANDREIA ANDRADE SANTOS"],["000407","01","CARLA CRISTINA DE SOUZA"],["000408","01","ROBSON LUIZ VIANA FERREIRA"],["000409","01","LUCAS DO CARMO AVILA DE CARVALHO"],["000410","01","LUIZE TEIXEIRA FERNANDES"],["000411","01","EVELYN TEIXEIRA FERNANDES"],["000412","01","AILTON NEVES BEZERRA 45591988881"],["000413","01","NEO TAGUS INDUSTRIAL LTDA"],["000414","01","PC SERVICE TECNOLOGIA LTDA"],["000415","01","MEDI CONSULTORIA E GERENCIAMENTO"],["000416","01","WALLY CONSULTORIA   EIRELLI EPP"],["000417","01","POSITIVA CORRETORA DE SEGUROS LTDA"],["000418","01","RIOPAR PARTICIPACOES S.A."],["000419","01","WILLIAM CANDIDO GOMES"],["000420","01","GRANMIDIA PRODUTORA EIRELI"],["000421","01","SAMILA DE SOUSA FERREIRA"],["000422","01","MARIA GABRIELA AFONSO PEGAS"],["000423","01","BEST HOMENAGENS E FLORES LTDA"],["000424","01","CIBELE LIMA FRANCISCO"],["000425","01","ANDERSON BERMUDES SANTOS"],["000426","01","FLAVIO SENA DE ARRUDA"],["000427","01","REGIANA CORDEIRO DE SOUZA SILVA"],["000428","01","AUANNA RAQUEL NEVES RODRIGUES"],["000429","01","LUIZA DE PINHO COELHO"],["000430","01","EDUARDO DA SILVA BRANDAO"],["000431","01","RAFAELA CAUPER DE ALMEIDA PEREIRA"],["000432","01","HELENA TAVEIRA CRUZ FORTUNATO"],["000433","01","JORGE ALBERTO MOTA NEVES"],["000434","01","LUCIANGELA MATTOS GALLETTI DA COSTA"],["000435","01","CLAUDIO DE CAMPOS GONCALVES"],["000436","01","MARCEL DE ALMEIDA TRINDADE"],["000437","01","DANIELL KARLA CORREIA DEMEDEIROSROSSATO"],["000438","01","GIOVANA FIGUEIRA RODRIGUES VIEIRA"],["000439","01","THEO VARELA DE ALBUQUERQUE ARAUJO"],["000440","01","FLAVIO FLAMINIO CARLUCCI"],["000441","01","SONIA REGINA ALVES DE OLIVEIRA MARIQUITO"],["000442","01","ALEXANDRE OLIVEIRA TELLES"],["000443","01","DIMITRI AMORIM PILOUPAS"],["000444","01","POLETTI SOCIEDADE INDIVIDUAL DE ADVOCACI"],["000445","01","RENATO TEIXEIRA AUGUSTO LOPES"],["000446","01","MARIANA RIBEIRO MATOS"],["000447","01","MVSS SERVICOS DE IMPLANTACAO E MANUTENCA"],["000448","01","CESAR AUGUSTO DOS SANTOS AMANCIO"],["000449","01","TASSIA LORENE DE CARVALHO"],["000450","01","EVOLUCAO MARCAS E PATENTES EIRELLI EPP"],["000451","01","ABRIGO DO MARINHEIRO"],["000452","01","OMINO CORRETORA DE SEGUROS E CONSULTORIA"],["000453","01","WICHMANN & BIDON CORRETORA DE SEGUROS LT"],["000454","01","CAMILA TREVISOL DE FREITAS"],["000456","01","TALLES ARTHUR SILVEIRA BATISTA"],["000457","01","CAUE MATOS DE OLIVEIRA"],["000458","01","MORGANA MIRANDA CORREIA LIMA"],["000459","01","CLARA BASTOS RODRIGUES CUNHA"],["000460","01","MARCOS LEANDRO FONSECA DE JESUS"],["000461","01","STARVOX AUDIO E VIDEO LTDA"],["000462","01","JONAS SOUZA DOS REIS CAMARA"],["000463","01","FONATA TELECOMUNICACOES LTDA"],["000464","01","ELISA SIQUEIRA BATISTA RUIZ"],["000465","01","ELAINE GONCALVES COSTA DA SILVA"],["000466","01","DANIEL SOUZA OLIVEIRA"],["000467","01","LEANDRO LOPES BASTOS"],["000468","01","FABIO TANCREDO BARROS"],["000469","01","SILVIO LUIS CASSAGNI"],["000470","01","RAPHAEL VILLANUEVA CHEDE"],["000471","01","THIAGO FELTRIN"],["000472","01","LILIANA LEMOS PAES ANDRADE"],["000473","01","RAFAEL GOMES DE SOUZA"],["000474","01","MARCELLE COTRIM ROCHA"],["000475","01","RODRIGO CORREA DO REGO"],["000476","01","LUCAS SILVA ABREU"],["000477","01","CAMILA FREIRE LIMA DE GAUW"],["000478","01","RAFAEL RODRIGO FRAGA ALEN"],["000479","01","MARIANA BALARDINO BOGADO FARIA"],["000480","01","MAURICIO CRUZ AZEVEDO"],["000481","01","MARIANA LOVIS ARAUJO"],["000482","01","FERNANDO MENDES DE AZAMBUJA RODRIGUES"],["000483","01","AISHA FELIX CARVALHO"],["000484","01","LUIZA JACO CAVALCANTI E CYSNE"],["000485","01","ISABELA MARIA F T DE ARRUDA CAMPOS"],["000486","01","LIGIA DE AZEVEDO PINTO SECUNHO"],["000487","01","CAROLINE CARVALHO MARTINS"],["000488","01","LUIS EDUARDO COUTO ANGELO"],["000489","01","ANA CAROLINA SILVA BENEVIDES"],["000490","01","CRISTIANO ANDRADE REIS BRANDAO"],["000491","01","VIVIANE HOLANDA CHAVES"],["000492","01","THIAGO FRANCISCO ALMEIDA DE PAULA"],["000493","01","TMF-G3 CONSULTORIA E CORRETAGEM DE SEGUR"],["000494","01","CAMISA DIMONA E MALHAS LTDA"],["000495","01","VERSAO SHEIK CONFECCOES"],["000496","01","FLAVIA NERI FOLCHINI"],["000497","01","FERNANDA BEZERRA RADO"],["000498","01","GUILHERME AFONSO PINHO"],["000499","01","MARIA BERNADETH VIEIRA MARTINS"],["000500","01","TAMARA DE SIQUEIRA MARCAL"],["000501","01","IRACEMA BRITTO MOREIRA"],["000502","01","HENRIQUE VIEIRA PIRES MARTINS"],["000503","01","BRUNO BORGES DE SA"],["000504","01","POR MAIS FESTA LTDA"],["000505","01","LORENA FREITAS SALGADO DE CASTRO"],["000506","01","CLICKSIGN GESTAO DE DOCUMENTOS S/A"],["000507","01","MARIA DE FATIMA COSTA DIAS"],["000508","01","FRANCISCO RAMON CANALE FERREIRA"],["000509","01","LENITA DE MELO LIMA"],["000510","01","ME PROTEGE LTDA"],["000511","01","LUCAS SANTOS CIRQUEIRA"],["000512","01","PATRICIA DE LIMA ARGENTA"],["000513","01","MARCIA AFFONSO DA SILVA"],["000514","01","JOAO EDUARDO PITANGA MATOS"],["000515","01","RAFAEL MENDONCA DE PAULA"],["000516","01","WIZ BENEFICIOS VAREJO SOLUCOES E CORRETA"],["000517","01","ANDRESSA GENUINO DO A ROSSELLO SOUZA"],["000518","01","ANDREA CORREA DE MORAES"],["000519","01","MARIO SUSUMU GONDO"],["000520","01","JALES PIMENTEL MARINHO"],["000521","01","DANIELA MIRANDA BURELLO"],["000522","01","LILIAM ZARNAUSKAS"],["000523","01","NATALIA ARANTES DE CARVALHO"],["000524","01","LUIS FERNANDO CARBONAR TRUYLIO"],["000525","01","TANIA RIBEIRO CANHADAS"],["000526","01","ALEXANDRE HARTZ"],["000527","01","MARCELO MITSUO GONDO"],["000528","01","VAGNER AUGUSTO LINS"],["000529","01","OUT LINE ARTES GRAFICAS EIRELI"],["000530","01","HMAIS ELETRONICOS LTDA"],["000531","01","LETICIA DEFAVERI DO PRADO"],["000532","01","LUCAS AUGUSTO RODRIGUES DE OLIVEIRA"],["000533","01","CARLOS CAETANO DA SILVA"],["000534","01","THAIS LOURIVAL ESTEVES"],["000535","01","ALMIR COSTA SILVA PEREIRA"],["000536","01","ANELISE DENTZIEN PINZON"],["000537","01","JMX IMPORTACAO E COMERCIO DE TELEFONIA L"],["000538","01","LUANA COSTA DIAS"],["000539","01","ELTON HONORATO DE OLIVEIRA"],["000540","01","FERNANDA RUAS MEDEIROS"],["000541","01","PEDRO QUEIROZ MARTINS"],["000542","01","MR TECNOLOGIA COM. E SERVICOS EIRELI ME"],["000543","01","ALEXANDRE HOSHII SILVA PEREIRA"],["000544","01","ELIANE PEDRA DIAS"],["000545","01","THIAGO NASCIMENTO"],["000546","01","MAURICIO MELLO MENDES JUNIOR"],["000547","01","EVALDO DARCY BOSIO FILHO"],["000548","01","NAYARA CESAR ALENCAR A MONTEIRO"],["000549","01","NELCY SANTOS DE OLIVEIRA"],["000550","01","HENRIQUE DANTAS NETO"],["000551","01","MARCELA OLIVEIRA FIGUEREDO"],["000552","01","SAVATORE MORELLO SOCIEDADE INDIVIDUAL DE"],["000553","01","ASC NITEROI COMERCIO E SERVICOS LTDA"],["000554","01","GABRIEL ARANHA TECNOLOGIA  LTDA"],["000555","01","AVIN CORP SERVICOS E CORRETORA DE SEGURO"],["000557","01","INTERNAUTICA CALL CENTER SERVICOS DE CON"],["000558","01","TAGUS-TEC SERVICOS TECNOLOGICOS LTDA"],["000559","01","ROBERTO MIGUEL SANCHES PEREIRA,"],["000560","01","YAGO ABREU DE OLIVEIRA"],["000561","01","ANDRE ARAGAO ALVES DA SILVA"],["000562","01","CAIO VIEIRA ROCHA"],["000563","01","JANE DA SILVA PEREIRA AZEVEDO"],["000564","01","SMASHPOINTS TECNOLOGIA LTDA"],["000565","01","AGR MED INOVACAO EM SAUDE E SEGURANCA DO"],["000566","01","NATALIE HECKSHER"],["000567","01","ESTEBAN LOPEZ MORENO"],["000568","01","MARIA PIA DINIZ RIBEIRO"],["000569","01","LUIS HENRIQUE DE ALMEIDA AZEVEDO"],["000570","01","PEDRO JHEMYSON FERREIRA DE SOUSA 0327012"],["000571","01","D-SAAS TECNOLOGIA EM DESENVOLVIMENTO DE"],["000572","01","FERNANDO PARANHOS LIMA"],["000573","01","DANIELLA SOUSA DE HOLANDA CAVALCANTE"],["000574","01","FATIMA ELISA D IPPOLITO ALCOCER"],["000575","01","ROBSON TURQUIELLO MACHADO DA SILVA"],["000576","01","NATALIA ALCANTARA DA SILVA"],["000578","01","SECRETARIA DA FAZENDA E PLANEJAMENTO"],["000579","01","C.T.N FERNANDES - ME"],["000580","01","JOSE ANTONIO BERTONCINI FILHO"],["000581","01","JULIANA SOARES MANGUEIRA SOBRAL"],["000582","01","GRAZIELLA ELISA DE ALMEIDA PEREIRA"],["000583","01","ANA CRISTINA RODRIGUES BRITES GARCIA"],["000584","01","ANGELA SHIZUKO TSUDA"],["000585","01","TATIANA SANTOS MASCARENHAS"],["000586","01","VLADIMIR TEIXEIRA DE SANTANA"],["000587","01","PRORISE DESENVOLVIMENTO SERVIÇOS"],["000588","01","RENATO TEIXEIRA AUGUSTO LOPES"],["000589","01","MARINA SANTOS VILELA VIEIRA"],["000590","01","GUILHERME SOARES PINTO"],["000591","01","MÁRIO ROMANO"],["000592","01","DANIELA AMARAL COSTA DOS SANTOS"],["000593","01","WILANNY PEREZ DE SOUZA"],["000594","01","JOSE LIVIO XAVIER SALES"],["000595","01","RENATA QUARESMA"],["000596","01","PEDRO SHOITI WATANABE"],["000597","01","ANGELINA CONCEICAO DE ASSIS"],["000598","01","DANIELA NOGUEIRA BUCARD"],["000599","01","PERSONALE MARKETING EIRELI"],["000600","01","VANESSA CHAVES DE OLIVEIRA"],["000602","01","PORTO SEGURO - SEGURO SAUDE S/A"],["000603","01","ROGERIO DOS SANTOS LIMA"],["000604","01","SUMMA AUDITORIA E CONSULTORIA LTDA"],["000605","01","SARA COSTA GOMES"],["000606","01","OSIRES VICTORINO RIBEIRO DA PENHA"],["000607","01","DAYNE DE QUEIROZ ALVES RIBEIRO"],["000608","01","ANDREA LOBO MIRANDA"],["000609","01","FRANCISCO DE SOUSA MACHADO NETO"],["000610","01","BRAZIL HEALTH CONSULTORIA DE BENEFICIOS"],["000611","01","DENNIS AUGUSTO MATAVELLI"],["000612","01","JORGE GUILHERME VIEIRA DE MORAES"],["000613","01","BRUNO MENDES DE SA PINTO"],["000614","01","PEDRO SOUZA LIMA MARQUES 12798656796"],["000615","01","TATIANA BRUNOW LEHMANN ARNAUD"],["000616","01","FABRICIO FRAZAO DE MATTOS"],["000617","01","CENTRAL NACIONAL UNIMED COOP CENTRAL"],["000618","01","MARIA CARMELITA DOS SANTOS"],["000619","01","ASTOR BRUNO FERREIRA DE MELLO"],["000621","01","BRUNA BARBOSA SILVA"],["000622","01","MARIA DE FATIMA ANDRADE DE ALMEIDA"],["000623","01","ELIMAR MAXIMO DAMASCENO JUNIOR"],["000624","01","VIVIANE MORETTO VEIGA"],["000625","01","BRUNO LEONARDO BRAGA LUZES"],["000626","01","MARIA ISABEL NUNES DE SA"],["000627","01","KJSI CONTABILIDADE LTDA ME"],["000628","01","PEDRO DA SILVA SANTOS"],["000629","01","SEMCO DISPLAYS EXPOSITORES E STANDS"],["000630","01","BYCYBER - SOLUCOES DIGITAIS E IMPRESSAS"],["000631","01","CHOPERIA RESTAURANTE GREY LTDA"],["000632","01","PAULA GUEDES LACERDA"],["000633","01","JONAS RODRIGUES NOGUEIRA"],["000634","01","IGOR LOBATO DO NASCIMENTO"],["000635","01","NATHALIA GONCALVES DOS SANTOS LOPES"],["000636","01","CLAUDIA DA CONCEICAO SOARES DE SOUSA"],["000637","01","CLEONICE APARECIDA DA SILVA"],["000638","01","MB AUDITORES INDEPENDENTES SS"],["000639","01","RAFAEL CASTELLO BRANCO ROMANO"],["000640","01","FERNANDO RODRIGUES DA SILVA"],["000641","01","FELIPEDIONISIO M SALVADOR DA SILVA"],["000642","01","GH PRINTER COMERCIO VAREJISTA E SERVICOS"],["000643","01","PATRICIA DAMIAO GOMES"],["000644","01","WESLLEY LIMA DOS SANTOS"],["000645","01","FERNANDA MONIZ SHOLL"],["000646","01","ANA CAROLINA TEIXEIRA DO NASC MAIA"],["000648","01","LETICIA DA COSTA FALCAO DE ALBUQUERQUE"],["000649","01","OGAIR BATISTA DE ANDREDE JUNIOR"],["000650","01","CRISTIANE SEDLMAYER DE SANTI"],["000652","01","ALINA DE SOUZA DOS SANTOS"],["000653","01","ITALO GUARIZ FERREIRA"],["000654","01","FLAVIA CUNHA DOS SANTOS"],["000655","01","OSCAR AUGUSTO BIRKHAN"],["000656","01","ADAH CHRISTINA LUSTOZA DE MIRANDA"],["000657","01","EDJANE RUFINO DE SANTANA FANTIN"],["000659","01","JOAO VICTOR MARTINS"],["000661","01","ANA PAULA SABA ZACHARIAS"],["000662","01","PRISCILA SABOIA DEMETERCO"],["000663","01","TJK CORRETORA DE SEGUROS LTDA"],["000664","01","COMPARE ASSESSORIA E CORRETORA DE SEGURO"],["000665","01","R.F. LEMOS CORRETORA DE SEGUROS LTDA"],["000666","01","GRU BROKER CORRETORA DE SEGUROS LTDA"],["000667","01","PAULO SERGIO XAVIER PANDOLFI"],["000668","01","123 VIAGENS E TURISMO LTDA"],["000669","01","ANDREA DE ALMEIDA TEIXEIRA"],["000670","01","CLAUDIA AGUIAR DE BARROS"],["000671","01","RODRIGO SOUSA E SILVA FIGUEIREDO"],["000672","01","CONDOMINIO STATION OFFICES SAUDE"],["000673","01","HOMERO VIEGAS NETO"],["000674","01","SERGIO FERNANDO RIBEIRO DE SIQUEIRA"],["000675","01","SIMONE WAJNSZTAJN"],["000676","01","ANTONIO CESAR BARBOSA DOS SANTOS JUNIOR"],["000677","01","DANIEL SANCHES"],["000678","01","45766499 LARISSA BOARATTI BRAGA"],["000679","01","AMAZON AWS SERVIÇOS BRASIL LTDA"],["000680","01","JULIANA DOS SANTOS WANIS"],["000681","01","TREVO SEG CONSULTORIA E CORRETORA DE SEG"],["000682","01","MARIA CLAUDIA BAYAO CARELLI"],["000683","01","VANDA DE ANDRADE STEMPLIUK"],["000684","01","ANNA BEATRIZ HERIEF GOMES"],["000685","01","LIVIA ROMA BARBOSA"],["000686","01","NIVALDO COSTA DA ROCHA"],["000687","01","MARIO MEDEIROS FONTE"],["000688","01","DOMINGOS KIRIAKOS STAVRIDIS"],["000689","01","CARLOS JOSE PEIXOTO"],["000690","01","OCEAN BLUE PARTICIPAÇÕES LTDA"],["000691","01","MM TURISMO & VIAGENS S.A"],["000692","01","LUIZA MACRUZ DAVID AMARAL"],["000693","01","GIZAH NAJLA FERREIRA FUKUSHIMA"],["000694","01","ISAURA LUZIA DE PAULA BERTGES SOARES"],["000695","01","CAMILA CURADO SANTOS"],["000696","01","MARCELO JORGE DE ASSIS MOTTA"],["000697","01","LENICE FERELLI MAIA"],["000698","01","GILBERTO RIBEIRO MAIA FILHO"],["000699","01","ENGEMED SAUDE OCUPACIONAL LTDA"],["000700","01","A. N. BEZERRA LTDA"],["000701","01","ALEXANDRE ROSARIO DA SILVA"],["000702","01","ROBERTA COELHO DE OLIVEIRA"],["000703","01","FILIPE SEIXAS AQUERE"],["000704","01","SORAIA AZEREDO DE ALMEIDA"],["000705","01","CARLOS ALBERTO MULLER"],["000706","01","ANA SARA DUTRA DA SILVA"],["000707","01","TANIA GOUVEA THOMAZ"],["000708","01","CLAUDIO AIBARA"],["000709","01","ORESTES PAULO DE OLIVEIRA FILHO"],["000710","01","KR BORSARI CONSULTORIA E GESTAO EMPRESAR"],["000711","01","TIAGO DE PAIVA TEIXEIRA CUSTODIO"],["000712","01","CAROLINA MACEDO TORRES"],["000713","01","FIT ASSOCIADOS E PARTICIPACOES LTDA"],["000714","01","FERNANDO CESAR RIBEIRO"],["000715","01","G40 TREINAMENTOS E CURSOS LTDA"],["000716","01","AMANDA MARQUES MENINO"],["000800","01","KAROLLINE VARDIERO SILVA"],["000801","01","MARIANA DE FATIMA DE OLIVEIRA RUFINO RIB"],["000802","01","MOTT 6 FORTUNA RESTAURANTE LTDA"],["000803","01","BARBARA DE OLIVEIRA PEREIRA LIMA"],["000805","01","ARCE COMERCIO DE URNAS E ARTIGOS FUNERAR"],["000806","01","VIVIAN APARECIDA POSSO ROSA"],["000807","01","IX8 CONSULTORIA E CORRETORA DE SEGUROS L"],["000808","01","RHAISA MARINS ALONSO"],["000809","01","LUCIA MARIA SILVA"],["000810","01","LUIZA LISBOA CARRAMENHA"],["000811","01","JOSELIA NEPOMUCENO DA FONSECA"],["000812","01","ABALONE TURISMO LTDA"],["000813","01","RENATA LEMOS MARCAL"],["000814","01","GLENDA MATEUS AMORIM"],["000815","01","SERGIO CEOLIN LAMAS"],["000816","01","RENATA DORNAS ATIHE ZACARIAS BATISTA"],["000817","01","AVIDA CORRETORA DE SEGUROS LTDA"],["000818","01","ANNE KELLY LEROY PINTO"],["000819","01","CISSIELLY SIAS FRINHANI"],["000820","01","GOOGLE BRASIL INTERNET LTDA"],["000821","01","PAULA RAMOS CARNEIRO"],["000822","01","LUCAS GONCALVES NASCIMENTO TAVARES"],["000823","01","ALINE DE JESUS ASSIS DE ANDRADE"],["000824","01","FELIPE DE LIMA AMARANTE"],["000825","01","DEBORA FREITAS DA SILVA"],["000826","01","GISELE SOUZA DE ALCANTARA"],["000827","01","NIRLAN NECKIR ZAMPROGNO DE SOUZA"],["000828","01","CRISTIANE FERREIRA DE ARAUJO VIANNA"],["000829","01","CARLOS ALEXANDRE MACEDO PERLINGEIRO DOS"],["000830","01","PATRICIA PITTA DE ABREU"],["000831","01","MIRIAN CRUZ DE SOUZA SANTOS"],["000832","01","MARIANA GONCALVES CARDOSO"],["000833","01","DANIELY OLIVEIRA DA SILVA"],["000834","01","STEPHANIE CAROLINE SOUZA MARTINS"],["000835","01","RENNAN JORGE FERREIRA FARIA"],["000836","01","TIAGO DOS SANTOS NASCIMENTO"],["000837","01","LETICIA VERISSIMA MARTINS BARCELOS"],["000838","01","BERNADETE LEITE GALVÃO DA SILVA"],["000839","01","GILSON DO NASCIMENTO OLIVEIRA"],["000840","01","EUNICE FERREIRA LOPES"],["000841","01","VIRGINIA MARQUES KLEIN"],["000842","01","SERGIO BUENO DA FONSECA"],["000843","01","ISABEL CRISTINA SOUZA VAZ OLIVEIRA"],["000844","01","A L CAMPAGNANI SERVICOS DE INFORMACAO N"],["000845","01","DEMETRIO DA CRUZ SOUZA VIEIRA"],["000846","01","KARINY PAULO DA FONSECA LIMA"],["000847","01","ANA PAULA QUARESMA"],["000848","01","MARCUS VINICIUS DE ALMEIDA LINS SANTOS"],["000849","01","MARCELA NEVES ALEXANDRINO"],["000850","01","CAROLINE DE ALMEIDA AZEVEDO GOMES"],["000851","01","SOLANGE BEZERRA FRANCO"],["000852","01","RAFAEL INGO DE ANDRADE P GONCALVES"],["000853","01","RICKELLA APARECIDA ALVES MOREIRA"],["000854","01","PAULO CESAR DA S MORAIS"],["000855","01","SONIA MARIA BRAGA DE QUEIROZ VEIGA"],["000856","01","MARIO AGOSTINHO SEVERO CONSOLARI"],["000857","01","HELOISA HELENA PESSOA MONTEIRO ROSA"],["000858","01","CAROLINA CAVALCANTE MENDES"],["000859","01","VITOR HENRIQUE LIMA XAVIER"],["000860","01","CAROLINA LIMA GRESS"],["000861","01","ELZA SILVIA COELHO POLLIS"],["000862","01","ADLAE GERALDO DA SILVA JUNIOR"],["000863","01","KAF RIO ASSISTENCIA 24 HORAS LTDA"],["000864","01","CLESIO BARRETO GUIMARAES FARIA"],["000865","01","ANGELA CRISTINA MARINHO MOREIRA"],["000866","01","ARTHUR ZUCHI"],["000867","01","PAULO EDUARDO LUIZ DE MATTOS"],["000868","01","CARLA DE SOUZA CABRAL"],["000869","01","VICTOR HUGO SOUZA DA SILVA"],["000870","01","BRUNO SERGIO SOUZA DA SILVA"],["000871","01","AMANDA TELES SCHIAVO"],["000872","01","ALDO MORENO CALAZANS"],["000873","01","JULIANA PINHEIRO PRADO"],["000874","01","ALICE SCHIAVO SABBAG"],["000875","01","ELIANE VIEIRA DA SILVA"],["000876","01","PRINTCOLOR GRAFICA E EDITORA LTDA"],["000877","01","DIEGO LEONARD BRASIL MARQUES"],["000878","01","CAROLINE FERREIRA LEITE DE MELLO"],["000879","01","HELOÍSA HELENA ALEXANDRE DA SILVA JORGE"],["000880","01","EDUARDO BRITO PEREIRA"],["000881","01","GLAUCIA LIMA GRESS"],["000882","01","IVANEI MARIA TEXEIRA ROSA E PEREIRA"],["000883","01","CAROLINA SOFIA ALMEIDA FILIZOLA DE ABREU"],["000884","01","VIVIAN DE GOUVEA PESCO"],["000885","01","BARBARA MONTEIRO VERGARA"],["000886","01","INOVACAO DESENVOLVIMENTO E GESTAO EM SAU"],["000887","01","ANA PAULA NATIVIDADE DE OLIVEIRA"],["000888","01","YIA BRASIL CORRETAGEM DE SEGUROS S A"],["000889","01","LAKKE CORRETORA DE SEGUROS LTDA"],["000890","01","JULIANA MARTINI DE OLIVEIRA"],["000891","01","MATHEUS DE CAMPOS MEDEIROS"],["000892","01","CRISTINA LIGIERA"],["000893","01","RAQUEL SILVA FERNANDES LYRA"],["000895","01","LETICIA BIANCO BATISTA"],["000896","01","ANA HELENA RIBEIRO DE MORAIS"],["000899","01","STEFANO HORCEL GIUFFRIDA"],["000900","01","JOSE SIMPLICIO BARBOSA"],["000901","01","RAPHAEL MONTEIRO BOECHAT"],["000902","01","FABIO SELERI FERNANDES"],["000903","01","VALTER DIAS GUIMARAES"],["000904","01","CESAR GUILHERME QUEIROZ VALENTIM"],["000905","01","LUCIENE SOARES BASTOS"],["000906","01","MARIA DO SOCORRO VIEIRA DE SOUSA BARBOSA"],["000907","01","ANA LUCIA WIERING DE BARROS CORTES"],["000908","01","PAULA MARQUES DOS SANTOS"],["000909","01","JOSE LUIS MALDAUN BARRETO"],["000910","01","ANGELA DE PAIVA ANSORGE"],["000911","01","DAVID HENRIQUE DE SOUZA CORREA LEITE"],["000912","01","LEANDRO BONATES DE SOUZA"],["000913","01","ANA LUIZA MACHADO DE SOUZA COSTA"],["000914","01","ALESSANDRA FERNANDES MARQUES BRAGA"],["000915","01","REINALDO DE SOUZA MACHADO"],["000916","01","ADRIANA GONZALEZ PINHEIRO MACHADO DOURAD"],["000917","01","LEANDRO CACCIARI CARDOZO PORTO"],["000918","01","TOOLSYS CONSULTORIA DE INFORMATICA LTDA"],["000919","01","HELIDA MARIA GOMES DA COSTA"],["000920","01","YURI AUGUSTO RUSSO GONCALVES PINTO"],["000921","01","TAYNA EMILLI ROSA E PEREIRA"],["000922","01","DIOGO MARTINO FERNANDES ALMEIDA"],["000923","01","CAINARA LINS DRAEGER"],["000924","01","VITTOR GEOVANNY OMENA MENDES"],["000925","01","MARIA LUCIA PERET DE SANT ANA"],["000926","01","SARA NOVAES SANTOS"],["000927","01","ANA GABRIELA DE LEAO RODRIGUES PEREIRA"],["000929","01","NUBIA BORSARI DE LIMA"],["000930","01","26.222.446 LUCIANO APARECIDO DA SILVA"],["000931","01","SANLUZ COM MAT ELETRICOS LTDA"],["000932","01","CARLA CRAICE DA SILVA"],["000933","01","AMANDA EHARALDT GOMES"],["000934","01","THIAGO PONDE DE OLIVEIRA"],["000935","01","SARA SAMPAIO MIRANDA"],["000936","01","DANIEL OLIVEIRA DOS SANTOS"],["000937","01","BERNARDO DA SILVA OLIVEIRA SANTOS"],["000938","01","RBJL COMERCIO DE BICICLETAS LTDA"],["000939","01","CLASS TRANSFER COMERCIO E SERVICOS"],["000940","01","LALAMOVE TECNOLOGIA  BRASIL  LTDA."],["000941","01","BRUNA FERNANDA OLIVEIRA DA SILVA"],["000942","01","ANA ALICE DE LEAO RODRIGUES PEREIRA"],["000943","01","MARIA LUISA RODRIGUES E SILVA"],["000944","01","MARCUS ANTONIO ROLIM SILVA"],["000945","01","BARBARA VILELA GIAMPIETRO"],["000946","01","DIEGO GOMES CANDIDO REIS"],["000947","01","DEIVID AUGUSTO DA SILVA"],["000948","01","LIDIANE CRISTINA TAVARES DA SILVA"],["000949","01","JUAN MANUEL YAMPARA GUARACHI"],["000950","01","HENRIQUE ESCUDEIRO PIRES"],["000951","01","DEA MARCIA PENHA RODRIGUES"],["000952","01","RICARDO JOSE DE SOUZA"],["000953","01","ADRIANA ALVES BIONE DE ARAUJO"],["000954","01","PAOLA GIULIA CONDE"],["000955","01","ISIS LIMA CAVALCANTI SOARES"],["000956","01","ANA CHRISTINA VELLOZO CALUZA"],["000957","01","FLAVIA BIANCAMANO JANSEN ALMEIDA"],["000958","01","MARCIA BRITO BRASIL GODOY SABINO"],["000959","01","VERA LUCIA FERNANDES PIRES MACHADO"],["000960","01","CARLOS RODRIGUES PEREIRA BELCHIOR"],["000961","01","DANIELE GONCALVES FABRE"],["000962","01","DAYANE DA SILVA PEREIRA MULLAR"],["000963","01","THIAGO MOYSES ALVES GARCIA"],["000964","01","DANIELA MORAIS PEREIRA DA COSTA"],["000965","01","NILO LISBOA MENDES BORGES SOARES"],["000966","01","DC FAST SERVICE COMERCIO E CONSULTORIA E"],["000967","01","ABC GIFTS SERVICOS LTDA"],["000968","01","NIPO SERVICOS LTDA"],["000969","01","APARECIDA PAULICIO"],["000970","01","KAREN BORGES SCHNEID"],["000971","01","KAUE FERREIRA GOMES"],["000972","01","IAN HENRIQUES DE ANDRADE"],["000973","01","MARCUS LAZARO DOS SANTOS OLIVEIRA"],["000974","01","ARILMA DE OLIVEIRA BAHIA"],["000975","01","RAFAEL FELIPE DE OLIVEIRA MONTEIRO"],["000976","01","BRUNA COLLARES MOREIRA"],["000977","01","NAYARA KARINE GONZAGA DE OLIVEIRA PRUDEN"],["000978","01","ELISANGELA ANDRADE DE REZENDE SOUZA"],["000979","01","RUBENS DA SILVA DUARTE"],["000980","01","JHONATAN LANA PAULINO"],["000981","01","ROGERIO DE MORAES MATTOS"],["000982","01","BEATRIZ ESTEVES MATTOS"],["000983","01","REFRIGERACAO GELOCENTER LTDA"],["000984","01","ISABELA OLIVEIRA GUEDES RIBEIRO"],["000985","01","MARCIO MARQUES MOREIRA"],["000986","01","FAZENDA PALMEIRAS DO RICARDO S A"],["000987","01","JORGE CARDOSO ANACLETO"],["000988","01","CAROLINE DALLA NORA"],["000989","01","LILIAN HELENA DIAS"],["000990","01","ANDRE ESTACIO BITTAR"],["000991","01","OSCAR FERNANDO NARVAEZ GOMEZ"],["000992","01","MORELLOS ASSESSORIA EMPRESARIAL LTDA"],["000993","01","GLACIENE BANDEIRA SERRA TREINAMENTO"],["000994","01","19.684.965 SERGIO ROBERTO MEER FERNANDES"],["000995","01","LETICIA RODRIGUES DE SOUZA"],["000996","01","GESSO MM DE SANTO ANDRE LTDA"],["000997","01","ROSINEIDE MANCERA 06462181826"],["000998","01","EXACT DESENVOLVIMENTO E PROGRAMACAO"],["000999","01","MARCEL KENDI FUJII"],["001000","01","MARCO ANTONIO NOVAIS CARVALHO"],["001001","01","ERICK SIEBEL CONTI"],["001002","01","ANASTACIA SENA DE ARRUDA"],["001003","01","MARIA CRISTINA MATTOS COUTO"],["001004","01","CARLA RUFFIER COUTINHO MOTTA"],["001005","01","ARESSA SOUZA CAVALCANTI DE JESUS"],["001006","01","FRIGELAR COMERCIO E INDUSTRIA LTDA"],["001007","01","ART NEW GRAFICA RAPIDA LTDA"],["001008","01","LUIZ FELIPE ROCHA DANIEL DE DEUS"],["001009","01","ANA CAROLINE BARROS DA SILVA"],["001010","01","CONSTRUTORA MENDES E MENDES LTDA"],["001011","01","CENTER TUDO CASA E CONSTRUCAO LTDA"],["001012","01","TREKO COMERCIO DE UTILIDADES E IMPORTACA"],["001013","01","DUAL COMP - COMERCIO E DISTRIBUICAO"],["001014","01","AGENCIA NACIONAL DE SAUDE SUPLEMENTAR"],["001015","01","IBRAIM ALI JAROUCHE"],["001016","01","MOBLY COMERCIO VAREJISTA LTDA."],["001017","01","TIPO COMERCIO DE FAIXAS E BANNERS LTDA"],["001018","01","ASTRO REI PANIFICADORA E DELIVERY LTDA"],["001019","01","COMERCIAL LUZIA MEIRE DE GENEROS"],["001020","01","ESTOK DISTRIBUIDORA E SERVICOS S.A"],["001021","01","AILTON NEVES BEZERRA"],["001022","01","ABC GARDEN LTDA"],["001023","01","CARREFOUR COMERCIO E INDUSTRIA LTDA"],["001024","01","TOKIO MARINE SEGURADORA S.A."],["001025","01","LETICIA FERREIRA DE SOUZA E SILVA"],["001026","01","CONDOMINIO EDIFICIO COLUMBUS"],["001027","01","ELTON ALVES COSTA"],["001028","01","ZULEIKA ALVO DE LUCIA"],["001029","01","VICTOR FRAGA CEOTTO"],["001030","01","GIOVANA MIHO KAWAMOTO"],["001031","01","BARBARA MONTEIRO SOARES"],["001032","01","CAMILA ALMEIDA LOPES"],["001033","01","PRIMICIA SELECAO E AGENCIAMENTO LTDA"],["001034","01","EBAZAR.COM.BR. LTDA"],["001035","01","EUROPA COMERCIAL LTDA"],["001036","01","DAZINHA R A DA SILVA METAIS"],["001037","01","BADAN ARTIGOS ESPORTIVOS LTDA"],["001038","01","AMAZON SERVICOS DE VAREJO DO BRASIL LTDA"],["001039","01","CAIXA TOMADA DISTRIBUIDORA DE MATERIAIS"],["001040","01","MEGAMAMUTE COMERCIO ON LINE"],["001041","01","JULIO SHIGUERU HAYASHI"],["001042","01","GIRAFA COMERCIO ELETRONICO LTDA"],["001043","02","CARREFOUR COMERCIO E INDUSTRIA LTDA"],["001044","01","SIMPLIFY NEGOCIOS DIGITAIS LTDA"],["001045","01","SUPRENERGY LTDA"],["001046","01","SOLANGE DE SOUSA OLIVEIRA"],["001047","01","FERNANDA CRISTO VERCELLINO"],["001048","01","ELETROMIDIA S.A."],["001049","01","GABRIELLY DA SILVA"],["001050","01","RICARDO CHAGAS DE ABREU"],["001051","01","R S ROSA"],["001052","01","GREGORY PIRES GREEN SHORT"],["001053","01","F.R.ARTIGOS PARA FESTAS LTDA"],["001054","01","RUDSON MAIA DE SOUZA"],["001055","01","BEATRIZ VICENSI FERNANDES"],["001056","01","PAULO EDUARDO BRAGA PIEROZZI"],["001057","01","NADIA AMANDA MILANI"],["001058","01","SONIA MARIA TAVOLARI"],["001059","01","GABRIELE SANTANA SA LIMA"],["001060","01","CARLOS EDUARDO BRANTIS DE CARVALHO"],["001061","01","THAMIRIS SOBRINHO FERREIRA"],["001062","01","JWS COMERCIO DE UTILIDADES LTDA"],["001063","01","57.709.068 FERNANDO HENRIQUE PEDRO DOS A"],["001064","01","EUGENIA ALEJANDRA LLANOS PERPINAN"],["001065","01","ANNA LETYCIA MIRANDA MESQUITA"],["001066","01","HMX ECOMMERCE LTDA"],["001067","01","MIX ELETROELETRONICOS LTDA"],["001068","01","GUGALEO COMERCIO LTDA"],["001069","01","49.043.919 ALEX RABELO DA SILVA"],["001070","01","ZHAO WENYU"],["001071","01","STARTSE INFORMACOES E SISTEMAS S/A"],["001072","01","ALBERTO PAULINO AMORIM FILHO"],["001073","01","ANTONIO CARLOS DE CASTILHO BRAZ FILHO"],["001074","01","JULIA FONZAR TANNOUS"],["001075","01","IESIDE ARRUDA VALADARES CHAMON"],["001076","01","JESSICA ZAMPROGNO"],["001077","01","DANIELA DE ABREU E SILVA MARTINEZ"],["001078","01","PATEO SP RESTAURANTE LTDA"],["001079","01","DM SIMOES LTDA"],["001080","01","V4 CONSULTORIA E ASSESSORIA ADMINISTRATI"],["001081","01","TEMPO REAL COMERCIO E INTERMEDIACAO LTDA"],["001082","01","WD COMERCIO LTDA"],["001083","01","RS EVENTOS E GASTRONOMIA LTDA"],["001084","01","KARINA MESQUITA PEGO LIMA 22693307813"],["001085","01","ERNANI MORAIS PEREIRA"],["001086","01","NEOLEADS LTDA"],["001087","01","URIEL MONTEIRO DE OLIVEIRA"],["001088","01","MAURIZIO AIMERY FRATUS"],["001089","01","CRISTIANE DE LACERDA GONCALVES CHAVES"],["001090","01","JOSENILDO FRANCISCO DOS SANTOS FILHO"],["001091","01","FABIOLA VIEIRA GONCALVES"],["001092","01","NIKOLAS LYMBERIS SCURO"],["001093","01","RAPHAEL CALERO FARIA GARCIA"],["001094","01","LAURA SILVIA GRAGEDA GARCIA"],["001095","01","VERONICA JIMENA PENARRIETA SOTO"],["001096","01","LUIZ FELIPE OLIVEIRA SANTOS"],["001097","01","CARLOS ALBERTO MOUTINHO SALDANHA DE VASC"],["001098","01","KELLY EVELYN DIAS ELIAS MACHADO"],["001099","01","CAROLINA DE MORAES MALAQUIAS PINHEIRO"],["001100","01","HELENO CAETANO DOS SANTOS FILHO"],["001101","01","VINICIUS OLIVEIRA DE SOUZA"],["001102","01","YIA BROKER CORRETORA DE SEGUROS MASSIFIC"],["001103","01","DOS HERMANOS COMERCIO LTDA"],["001104","01","GAV NOVA SP ASSESSORIA EMPRESARIAL LTDA"],["001105","01","NESTLE BRASIL LTDA"],["001106","01","EVANDRO NICHOLAS FERREIRA"],["001107","01","CSC COMERCIAL SAO CRISTOVAO LTDA"],["001108","01","STI COMPUTADORES INDUSTRIA E COMERCIO LT"],["001109","01","ARIADNE BONACHELA DE MOURA"],["001110","01","VERONICA COLARES PEREIRA"],["001111","01","DANIEL SCORZELLO LOPES"],["001112","01","DOUGLAS DOS SANTOS SILVA"],["001113","01","TRADEAL SERVICOS EM TECNOLOGIA DA INFORM"],["001114","01","LUANA HELENA TEIXEIRA NUNEZ"],["001115","01","CRISTIANE CLETO MARTINS"],["001116","01","LEANDRO BRAGA DE AZEVEDO"],["001117","01","DANIELLA TEOTONIO DE ARAUJO CARTAXO QUEI"],["001118","01","LUCAS SPINELLI ALVES"],["001119","01","CRISTIANE MORAES MALAQUIAS MOREIRA"],["001120","01","ISABEL CRISTINA NAVARRO DE OLIVEIRA"],["001121","01","RODRIGO SOARES DE FREITAS"],["001122","01","SAMUEL SOARES DE SANTANA LOURENCO"],["001123","01","LUANE TAVARES GAMA"],["001124","01","GUILHERME AUGUSTO RODRIGUES COSTA"],["001125","01","GUILHERME KENJI ITO"],["001126","01","ANA LUCIA SALES CARVALHO"],["001127","01","SONIA REGINA CARELLI TEIXEIRA DA SILVA"],["001128","01","MERCIA MARIA GUIMARÃES PESTANA"],["001129","01","VT WEALTH CLUB LTDA"],["001130","01","ENGAGE ELETRO COMERCIO S.A."],["001131","01","ANA ELISA TAVARES DINIZ"],["001132","01","SUL AMERICA SEGUROS DE PESSOAS E PREVIDE"],["001133","01","VOGEL SOLUCOES EM TELECOMUNICACOES E INF"],["001134","01","ANA MARIA ROCHA PINTO E SILVA"],["001135","01","ALEXANDRE MALLORCA SILVEIRA"],["001136","01","ANDREA MARIA DE LACERDA"],["001137","01","TATI DOCES LTDA"],["001138","01","FERNANDA MATOS LEITE DE CARVALHO E SILVA"],["001139","01","ALANDRA CUNHA E OLIVEIRA"],["001140","01","BAR E RESTAURANTE NOVA IPANEMA LTDA"],["001141","01","JULIANA FERNANDES MELO HELENO"],["001142","01","DIEGO PEREIRA DE SOUZA"],["001143","01","RENATA CAROLINA FROTA NEVES"],["001144","01","RAFAEL SANCHEZ"],["001145","01","FABIANE FERREIRA DURAO"],["001146","01","LUCAS VEGA MARTINEZ VERAS FERREIRA"],["001147","01","MONIQUE LIMA AMORIM ANDRADE ALVES"],["001148","01","FREDERICO MIRANDA ALELUIA"],["001149","01","ADRIANO JOAO RODRIGUES DA SILVA"],["001150","01","MAICON SANTOS DA SILVA 31941385885"],["001151","01","CAROLINA DE SOUZA EVANGELISTA 1405814772"],["001152","01","INGRID BARRETO PINHEIRO"],["001153","01","THAMARA GAMBOGI MEIRELES"],["001154","01","CAROLINE TEODORO"],["001155","01","JOSE ANTONIO DE MELLO BARTASEVICIUS"],["001156","01","NICOLLAS GARCIA RODRIGUES"],["001157","01","ISABELA NAGIME BARROS GOMES"],["001158","01","LUDIMILA ALEXANDRE DA COSTA"],["001159","01","MARCELLA BRASIL CABRAL"],["001160","01","GUILHERME BONACUL RODRIGUES"],["001161","01","CRISTIANE DE ANDRADE FERREIRA"],["001162","01","AHYLTON GUARAGNA JUNIOR"],["001163","01","ANA YARA DE PAIVA CHAIM"],["001164","01","GABRIEL BARRETO PEREZ"],["001165","01","JAQUELINE APARECIDA DA SILVA LOPES"],["001166","01","LUCAS PREZOTTO GIORDANI"],["001167","01","B C M - COMERCIO DE PECAS E ACESSORIOS L"],["001168","01","EDILSON GONCALVES DE SOUZA 22346854867"],["001169","01","CHOCOARTE COMERCIO DE ALIMENTOS LTDA"],["001170","01","HEBER SAMUEL COLARES COSTA"],["001171","01","JULIANA WATSON DE SOUSA"],["001172","01","ANA BEATRIZ RODRIGUES DA MOTA"],["001173","01","FELLIPE FERNANDES TAVEIRA"],["001174","01","GABRIELA GONCALVES TEODORO E SILVA"],["001175","01","RAQUEL ARAUJO DE CARVALHO"],["001176","01","FERNANDO JOSE MACEDO MENDES"],["001177","01","BRUNO LUIS FERREIRA PIMENTEL"],["001178","01","RODRIGO BARRIENTOS DAVALOS"],["001179","01","MARIA ELISABETH LOPES MOREIRA"],["001180","01","SIMONE NOGUEIRA CAMARGO"],["001181","01","MOON SUP HAN"],["001182","01","LAERCIO DE MENDONCA FURTADO"],["001183","01","GUSTAVO DUTRA CAVALCANTI"],["001184","01","ANDREA DE CARVALHO KNABE"],["001185","01","RAQUEL VIEIRA DA SILVA"],["001186","01","ADRIANA MARQUES CAROLI DE FREITAS BOTTIN"],["001187","01","THOMAS ALMEIDA DE SOUSA NOGUEIRA"],["001188","01","FLAVIA MARIA DAMIANI"],["001189","01","LUIZ PAULO PIMENTEL DE ARAUJO SA"],["001190","01","LYDIA HELENA CHAVES DE ARAUJO SA"],["001191","01","RICARDO PARREIRAS DE BRAGANCA ONETO ARAU"],["001192","01","VICTORIA DUARTE GONCALVES CHINZARIAN"],["001193","01","ALVARO LIMA MARTINS BAHIENSE"],["001194","01","JESSICA DE LIMA EWALD"],["001195","01","ANA BEATRIZ RAVAGNANI SALTO"],["001196","01","BRENNO CHAVES DE ARAUJO SA"],["001197","01","RAPHAEL LACERDA RODRIGUES"],["001198","01","PEDRO FELIPE ARAUJO DE PAULA SANTOS"],["001199","01","ANA CAROLINA RAEDER LA CAVA TINOCO"],["001200","01","LEANDRO BIANCHINI ANTONIO"],["001201","01","CLAUDIO BARBOSA COUTINHO DE SOUZA"],["001202","01","LUANA ISABEL PEREIRA DA SILVA"],["001203","01","BONFATTI EVENTOS LTDA"],["001204","01","RG TECNOLOGIA E EVENTOS LTDA"],["001205","01","S.P. JAMBOO RESTAURANTE LTDA"],["001206","01","ECCO EVENTOS LTDA"],["001207","01","LAYS COSTA SILVA"],["001208","01","CICERO AUGUSTO MUNIZ TERRA"],["001209","01","ANDRE DE OLIVEIRA COSTA"],["001210","01","RAFAELA DIAS FERREIRA BUSCAROLI"],["001211","01","PRISCILA PEIXOTO DE ARAUJO"],["001212","01","LEONARDO LOPES DA SILVA SANTOS"],["001213","01","CARLOS ALBERTO DE OLIVEIRA"],["001214","01","DANIELE DOS SANTOS NOGUEIRA FERNANDES"],["001215","01","PATRICIA SANTIAGO DA SILVA"],["001216","01","JOSE EDUARDO CARVALHO TEIXEIRA"],["001217","01","MARINA CAVALCANTE FURTADO"],["001218","01","MARIA CLARA MARQUES PARDINI"],["001219","01","ALVARO JOSE DE ALMEIDA CALEGARE"],["001220","01","MARIAM VANESSA RUIZ SANCHEZ"],["001221","01","JOAO CARLOS ALVES DA SILVA"],["001222","01","ZELIA ESTEVES LIMA"],["001223","01","MARCELLO ABRAAO DE SOUZA PEREIRA"],["001224","01","LEANDRO FREITAS RIBEIRO"],["001225","01","VERONICA YULIN PRIETO CHANG"],["001226","01","PAULA BERNARDES DE CARVALHO"],["001227","01","BEATRIZ BENETTON BOSIO"],["001228","01","OTAVIO PETITA BALLAN"],["001229","01","ADRIANO BALTAR MOREIRA"],["001230","01","LORENA LOPES DE PAULA"],["001231","01","RODRIGO OCTAVIO DELIBERATO"],["001232","01","SARAH STERPHANE FERNANDES"],["001233","01","DANIELI PASCHOAL MILANI"],["001234","01","RENAN PINHEIRO DA ROCHA"],["001235","01","TATIANA POLO SALVA LUSTRI"],["001236","01","PATRICIA NUNES PECEGO"],["001237","01","RODRIGO LUTTGARDES PACHECO DE CASTRO"],["001238","01","THAIS COSTA LIMA DE MOURA"],["001239","01","CINTIA SCHUWARTZ DEPS"],["001240","01","LINDETE DE PAIVA OLIVEIRA 26022846889"],["001241","01","DACIANA MAGALHAES DE PAIVA CAMPOS"],["001242","01","GO SELLERS SALESTECH E CORRETORA DE SEGU"],["001243","01","SANTA PACE HI9 CORRETORA DE SEGUROS LTDA"],["001244","01","AUTOCONHECINEMA TREINAMENTOS E ROTEIROS"],["001999","01","RENATA FERREIRA BADILHO"],["002000","01","DANIELA SALGADO FERREIRA ROCHA COUTINHO"],["002001","01","HENRIQUE JORGE DUARTE BRANDAO JUNIOR"],["002002","01","ELIZA FELIX ROCHA"],["002003","01","MARCIA MARIA DAMAZIO GUEDES PEREIRA PILD"],["002004","01","PAMELA RODRIGUES FEITOSA DOS SANTOS"],["002005","01","CAROLINA DE SOUZA EVANGELISTA"],["002006","01","RENATO CESAR DE CARVALHO COUTO 229366868"],["002007","01","BAZAR BECO D OURO LTDA"],["002008","01","GO COMERCIO DE ARTIGOS ELETRONICOS E ACE"],["002009","01","MR18 AGENCIA DE VIAGENS E TURISMO LTDA."],["002010","01","TANIA MARCO SIQUEIRA"],["002011","01","WEBCONTINENTAL LTDA"],["002012","01","MAGAZINE LUIZA S/A"],["002013","01","FELIPE VALADARES DOS SANTOS 07421734708"],["002014","01","ADRIANA STOPPELLI BORGES DE ALMEIDA"],["002015","01","VIA CAPI VIAGENS E TURISMO LTDA"],["002016","01","GLOBAL PRODUCOES LTDA"],["002017","01","VR FESTAS - ALUGUEL DE BRINQUEDOS LTDA"],["002018","01","RODRIGO FERNANDO DE MEDEIROS DIAS"],["002019","01","GERALDO NOGUEIRA DA SILVA"],["002020","01","MARCELO REIS BEZERRA"],["002021","01","AMAURY POYARES ROCHA"],["002022","01","DIEGO CARVALHO GONCALVES DE OLIVEIRA"],["002023","01","MARIA TERESA BRIGIDO PLAISANT"],["002024","01","VINICIUS BARCELOS RANGEL"],["002025","01","MARIANE PAIVA RAMOS CAMPOS"],["002026","01","THALES RAMOS PIZZIOLO"],["002027","01","RAMON COSTA MONTEIRO"],["002028","01","MARIANA OLIVIA DA COSTA"],["002029","01","FERNANDO PEREIRA DE ALMEIDA"],["002030","01","LEONARDO FREITAS DAFLON DA SILVA"],["002031","01","GABRIEL CUSTODIO RANGEL"],["002032","01","MONICA FONSECA COELHO"],["002033","01","DANIELA FERRAZ DE ALMEIDA ADDISON"],["002034","01","EDIVANIA SIQUEIRA MIRANDA FERNANDES"],["002035","01","ENEIDA LEBRE DE ASSIS PACHECO"],["002036","01","VINICIUS OLIVEIRA NOTTO"],["002037","01","LUIZA PAIVA FERREIRA MALTA"],["002038","01","PRISCILA SILVA MONTEIRO"],["002039","01","BEATRIZ LOPES SILVA"],["002040","01","DOUGLAS POSCHINGER FIGUEIREDO"],["002041","01","ARISTANIA AUGUSTA ALVES"],["002042","01","ADRIANA DA SILVA LOCKMANN"],["002043","01","CARLA DE SOUSA MARTINS"],["002044","01","PAULO CESAR DOS SANTOS"],["002045","01","TIAGO CARNEIRO DE CARVALHO"],["002046","01","ADRIANA DE SOUZA GOMES"],["002047","01","EDSON CAVALCANTE DA SILVA NETO"],["002048","01","CLEDISON REZENDE ALMEIDA"],["002049","01","RENATO LUIZ DA SILVA COSTA"],["002050","01","ISABELLY FERNANDES PIRES"],["002051","01","JEFFERSON LOPES"],["002052","01","CRISTIANE TORRES BAENA"],["002053","01","PATRICIA CAMPO DALL ORTO LARA CAMARGO"],["002054","01","GUILHERME ESPOLADOR BIANCHI"],["002055","01","ANA GABRIELA DAVID PEDROSA"],["002056","01","CRISTIANE PINHEIRO DE ARAUJO"],["002057","01","ELLEN FRANCIANA VIEIRA SILVA"],["002058","01","ANTONIO CARLOS NOGUEIRA ROCHA"],["002059","01","DENISE BANDEIRA DE MELLO GOMES ROCHA"],["002060","01","TANIA OCIMOTO ODA"],["002061","01","FABIOLA NOGUEIRA MOREIRA DE SOUZA"],["002062","01","LUIZA DE PAULA FAUSTINO"],["002063","01","SELMA GONCALVES SIMOES DOS SANTOS"],["002064","01","LARA VALESKA DE MEDEIROS ROCHA ZOLA BAHI"],["002065","01","SHIGEO MARCOS SOARES IKUTA"],["002066","01","PRISCILA PADUA"],["002067","01","ALBERTO CARLOS DE AGUIAR"],["002068","01","JOSE FRANCISCO VASCONCELLOS GOMES"],["002069","01","LEANDRO LUDSON DA SILVA RANGEL"],["002070","01","PEDRO HENRIQUE JARDIM SANTOS"],["002071","01","AMARYLIS PEREIRA FONSECA DE SOUZA"],["002072","01","NATHALIA MANCUSO LUFT"],["002073","01","ANA PAULA PACHECO MOTTA"],["002074","01","AB PESQUISAS, INSIGHTS E TENDENCIAS LTDA"],["002075","01","DULCINEA ALVES MARTINS"],["002076","01","JESSICA PEREIRA DO NASCIMENTO"],["002077","01","LEONARDO MARTINS NOGUEIRA REGO"],["002078","01","DANILO RYUKO CANDIDO NISHIKAWA"],["002079","01","PAULA CAROLINA SILVA PEREIRA"],["002080","01","JOSE FELIPE DE SOUZA GOMES"],["002081","01","JOANA CASTRO CARVALHO"],["002082","01","MARIA ODETE VIEIRA DA COSTA FERRAZ"],["002083","01","MARIANA LEAL DO REGO"],["002084","01","TIAGO DA SILVA SANTOS FERINO"],["002085","01","SOCIALHUB SERVICOS DIGITAIS LTDA"],["002086","01","BENS DE RAIZ PARTICIPACOES LTDA"],["002087","01","ADELSON DE OLIVEIRA SOUZA"],["002088","01","RAFAEL ANTAO SABENCA CRUZ"],["002089","01","LETICIA GARBIN PEDROSO"],["002090","01","KLEBER EDUARDO MALIM"],["002091","01","ADRIANA AMORIM RAUNHEITTI"],["002092","01","ARI MATER BASTOS PACHECO"],["002093","01","ISABELA ARAGAO DA SILVA LANGLANDS"],["002094","01","SANDRA SAYURI UEDA OCAMPO"],["002095","01","ALINE COELHO MENDES"],["002096","01","VER DEFENDE ASSESSORIA LTDA"],["002097","01","NEXER ENTERPRISE APPLICATIONS - SERVICOS"],["002098","01","PH3A COMERCIO E SERVICOS DE TECNOLOGIA"],["002099","01","GILVANIA DE OLIVEIRA SANTOS FERRAZ XAVIE"],["002100","01","RICARDO SAMPAIO BASTOS"],["002101","01","JOSE MANOEL FERREIRA NETO"],["002102","01","MICHAEL JENWEI CHEN"],["002103","01","ANA BARBARA MOREIRA DELFINO"],["002104","01","ANA PAULA BONVINI MENESES"],["002105","01","FELIPE PEREIRA BATISTA"],["002106","01","DANIELLA LIRA DO NASCIMENTO CORREIA"],["002107","01","CLAUDIA APARECIDA ZERBINATTI DE CARVALHO"],["002108","01","NEILDO DA SILVA CHAVES"],["002109","01","FLAVIA MANDARINO"],["002110","01","LARANJA LIMA DECOR LTDA"],["002111","01","CLARO S.A."],["002112","01","CNC SOROCABA LTDA"],["002113","01","MEGA IMPRESS DE BATATAIS PAPELARIA E INF"],["002114","01","CECILIA ARRUDA ALTRUDA"],["002115","01","AGGER S.A"],["002116","01","PRINT GO SUPER - COMERCIO DE PAPELARIA E"],["002117","01","CAROLINE PEREIRA ALVES"],["002118","01","FACEBOOK SERVICOS ONLINE DO BRASIL LTDA"],["002119","01","39.310.921 MONICA APARECIDA DE ASSIS OLI"],["002120","01","BRUNA CARDOZO ECOMMERCE DE UTENSILIOS LT"],["002121","01","MARCELO IWASAKA TOSCANO"],["002122","01","MARIAH FERNANDES MEIRELLES LIMA"],["002123","01","LUCAS GONCALVES CORREA"],["002124","01","LUCAS COSTA FELICISSIMO"],["002125","01","GABRIELA DE ARANTES SILVA"],["002126","01","ROGERIO CROTTI"],["002127","01","IRISANDRA LEYVA HECHAVARRIA"],["002128","01","HELOISA AURORA CAVALCANTE SOARES DE MELO"],["002129","01","ALINE ROCHELLE FILGUEIRA DANTAS"],["002130","01","GABRIEL GARCIA CANO DA COSTA"],["002131","01","RITA CARVALHO DA SILVA DE SANT ANNA"],["002132","01","ROSANE CARVALHO DA SILVA"],["002133","01","MICHELE MARTINELLI SCRIGNOLI"],["002134","01","FELIPE AUGUSTO SANTOS DE QUEIROZ CHAVES"],["002135","01","JOSE ELABRAS FILHO"],["002136","01","WILSON NUNES HIRATA"],["002137","01","CRISTIANE TEIXEIRA DA FONSECA"],["002138","01","MEMORY SOLUCAO EM MARKETING PROMOCIONAL"],["002139","01","CAMILA MACEDO GOMES"],["002140","01","CLAUDINOR DA SILVA"],["002141","01","IVANIA FAVERO"],["002142","01","ALEXANDRE BRUNET DI MAIO FERREIRA"],["002143","01","ADRIANA LACERDA DE REZENDE"],["002144","01","HUGO PADILHA NUNES"],["002145","01","CHURRASCARIA FOGO DE CHAO RJ LTDA"],["002146","01","ALTRUISTA OSTERIA LTDA"],["002147","01","IRAJA ALIFE NINO RESTAURANTE LTDA"],["002148","01","CLAUDIA LOURENCO DE CARVALHO"],["002149","01","ANNA LIA AMADIO BELLI"],["002150","01","DESENTUPIDORA JN SERVICOS LTDA"],["002151","01","PAULA CAROLINA BOMBONATI"],["002152","01","GERALDO DA FONSECA"],["002153","01","ARTHUR FRANCO BRUN"],["002154","01","MILENE SOARES RIBEIRO"],["002155","01","LEONARDO CARDOSO DO NASCIMENTO"],["002156","01","TATIANA SOUZA DA SILVA WERLE"],["002157","01","SERGIO PADILHA DE MENDONCA NETO"],["002158","01","JADHE MAILLARD OLIVEIRA"],["002159","01","MAJORIE BASILIO ZANE"],["002160","01","ELIAS FERNANDES PEREIRA FILHO"],["002161","01","PRISCILLA PESSANHA BARBOSA"],["002162","01","NATAN NOVAK"],["002163","01","LIDIANE PEREIRA MARQUES"],["002164","01","PHILIPPE DE ALMEIDA AFFONSO CIAMPI"],["002165","01","LEONARDO GIGLIO GONCALVES DE SOUZA"],["002166","01","FELIPE AUGUSTO SA LUZ"],["002167","01","THAIS STAHL DE NOVAIS"],["002168","01","CARLOS AUGUSTO SANTOS FURTADO PEREIRA DE SOUZA"],["002169","01","FERNANDO KANAMURA TOMITA"],["002170","01","CARLOS ALBERTO SILVA ANDERS"],["002171","01","REGINA FATIMA FREIRE QUINTAES"],["002172","01","VITOR SILVA PINTO"],["002173","01","CAMILA SILVA PINTO"],["002174","01","BRUNA ROMANELLI SCARPA MATUCK"],["002175","01","GABRIEL LAZZERI CORTEZ"],["002176","01","RAFAEL OLIVEIRA AMORIM"],["002177","01","VITOR GABRIEL RIBEIRO GROSSI"],["002178","01","MARIA EDUARDA TIEMY KAWAKAMI KIRYU"],["002179","01","PETERSON LODI"],["002180","01","GABRIELA LUCIA ALVES NUNES LOURENCO"],["002181","01","GABRIELA MARQUES JACCOUD"],["002182","01","NADSON BRUNO SERRA SANTOS"],["002183","01","MARCELLA ANDRADE BARROS"],["002184","01","OURO SEGUROS LTDA"],["002185","01","JULIANA PERPETUO SOARES"],["002186","01","BRUNO NASSAR MODESTO"],["002187","01","ANA CAROLINA CARVALHO DA FONSECA"],["002188","01","MICHELLE GARCIA RODRIGUES"],["002189","01","JOANA FERRAZ SILVARES"],["002190","01","VICTOR CARVALHO DOS SANTOS"],["002191","01","JULIA MALAGUTI FONTENELLE"],["002192","01","YURI SILVA TOLEDO BRANDAO"],["002193","01","LARISSA AQUINO DE OLIVEIRA"],["002194","01","LEANDRO EDSON CARNEIRO MARCELINO"],["002195","01","CARLOS EDUARDO DE ALBUQUERQUE LIMA"],["002196","01","ANA LUIZA MORAES GARRIDO"],["002197","01","MICHELLE PINHEIRO DE SOUZA"],["002198","01","VICTOR HUGO SOUZA DOS SANTOS"],["002199","01","CLARISSE FILGUEIRA PIMENTEL"],["002200","01","MARLOS TADEU BELAS PINTO PACCA"],["002201","01","ISABELA MOREIRA SILVA"],["002202","01","ISABELA MARAVALLE RAMOS"],["002203","01","CAROLINA RODRIGUES TOSI PIRES"],["002204","01","MAURO ZERAIK LIMA"],["002205","01","GISELLA DE SOUZA CONSTANCIO PEREIRA"],["002206","01","FLAVIA CAROLINA ZANETI PASCHOAL"],["002207","01","CAROLINE NABARRETE MOURAO"],["002208","01","STEFANO KAPPS DA SILVEIRA"],["002209","01","FABIO DE LA NUEZ FIDA"],["002210","01","IAGO DE PAULA KAPPS DA SILVEIRA"],["002211","01","PERLA PEREZ CORTADA"],["002212","01","OFICIAL WEBSHOP COMERCIO DE PRODUTOS ESPECIAIS LTD"],["002213","01","MARIANNA VASCONCELOS FERREIRA"],["002214","01","MAJLLA MAGALHAES SILVA"],["002215","01","CACAU COMERCIO ELETRONICO LTDA"],["002216","01","CAIO FORNASARI DE SOUZA"],["002217","01","PB ARTIGOS PARA FESTAS LTDA"],["002218","01","DAB10E12 LTDA"],["002221","01","LETICIA MARIA RIBEIRO"],["002222","01","SEIGO KAJIMURA"],["002223","01","FELIPE FAKHOURI"],["002224","01","BRUNO MACEDO PINTO"],["002225","01","MARIA CAROLINA MACHADO GOMIDES"],["002226","01","FERNANDA CRISTINA DE CARVALHO GARCIA"],["002227","01","FELIPE DALLA FERREIRA"],["002228","01","NATALIA DE MORAES MARINHO"],["002229","01","LUCIANA MARIA CAMILLO COURA"],["002230","01","JESSIKA BRANDHALY BARRADA BRANDAO"],["002231","01","GABRIEL VITOR RIBEIRO DA SILVA"],["002232","01","THIEMY NISHITANI"],["002233","01","ANA CAROLINA BAIAO MARTINS"],["002234","01","GUILHERME ZANUTTO CARDILLO"],["002235","01","MARCELO DE MARSILLAC VIEIRA"],["002236","01","ROSANA BUDREVICIUS"],["002237","01","ROBERTA MIRANDA BRITO BRANCHES"],["002238","01","LARISSA UNGARELLI BORGES"],["002239","01","LUCAS ALVES DOMICIANO FERREIRA"],["002240","01","GIACOMO CHINELLI"],["002241","01","AMILTON MACEDO ARAUJO"],["002242","01","RAISSA BRANDAO DE SA ALMEIDA"],["002243","01","MARIA DE FATIMA ROSOLEN"],["002244","01","DINORAH MACHADO"],["002245","01","LUCAS FIGUEIREDO DE ALMEIDA ALVES"],["002246","01","MARIA INES FERNANDES VANNUCCHI"],["002247","01","SABRINA D AVILA AMARAL XAVIER"],["002249","01","PATRICIA ELOAN DA SILVA MONTEIRO"],["002250","01","OZLEM BRASIL LTDA"],["002251","01","VPCORP LTDA"],["002252","01","ESPACO ABDA LTDA"],["002253","01","P10 E-COMMERCE LTDA"],["002254","01","LN CASA E DECORACAO LTDA"],["002255","01","A E V SOLUCOES LTDA"],["002256","01","U Z INDUSTRIA COMERCIO IMPORTACAO E EXPORTACAO DE"],["002257","01","VITAL HEALTHTEC LTDA"],["002258","01","DANIEL SOTO LOPES"],["002259","01","GABRIEL DOURADO DE QUEIROS LEAL"],["002260","01","MARCOS DE CASTRO JASMIN"],["002261","01","EKATERINI SIMOES GOUDOURIS"],["002262","01","RPJ NEGOCIOS LTDA"],["002263","01","UNIVERSO ALT DECORACOES LTDA"],["002264","01","OTIMA DIGITAL LTDA"],["002265","01","AURELIO RODRIGUES ARAUJO LTDA"],["002266","SA","PREMIER INDUSTRIA E COMERCIO DE METAIS LTDA"],["002267","SS","A M DE SA COMERCIO DE METAIS"],["002268","01","ESSENZA COMERCIAL LTDA"],["002269","01","PIZATTO E CIA LTDA"],["002270","01","WHITE AMBER LTDA"],["002271","01","WYLLIANE DRYELE ALCANTARA RIBEIRO"],["002272","01","BEATRIZ FARAO SHEER"],["002273","01","ALANA SOARES AGUIAR"],["002274","01","ERIKA C A BRANDAO GLEICHER TREINAMENTO E CONSULTOR"],["002275","01","JOSE MOACIR DE LACERDA JUNIOR"],["002277","01","ANDRE DECHICHI GROSSI - 4º C.P - CNPJ 59.945.840/0"],["002278","01","INFINITYONN LTDA"],["002279","01","PIXER COMERCIO DE QUADROS DECORATIVOS LTD"],["002280","01","WESLEI PEREIRA DA SILVA"],["002281","01","R. BASAGLIA VIDRACARIA LTDA"],["002282","01","DEPOSITO DOS COPOS LTDA"],["002283","01","43.936.282 CAROLINA ELIAM TOMESANI"],["002284","01","MOISES COSTA PITANGUY"],["002285","01","ENOVA MAGAZINE STORE LTDA"],["002286","01","MARINA ROBERTA CONCI"],["002287","01","RENTAL BRASIL FACILITY LOCACAO LTDA."],["002288","01","CINEMARK BRASIL S.A."],["002289","01","MANOEL DINIZ PESTANA"],["002290","01","JOAO EVANGELISTA CIDADE NETO"],["002291","01","FORTUNA COMERCIO LTDA"],["002292","01","BRADA DOCARIA BRASILEIRA LTDA"],["002293","01","RICARDO USHIRO"],["002294","01","REGINA CELIA GATTO"],["002295","01","JULIANA MEGUMI MACIEL ARIE"],["002296","01","ANA CLAUDIA BORGES DO CARMO"],["002297","01","LUIZA BORGES DO CARMO RIBEIRO DE SOUZA"],["002298","01","ALYSSON CASTILHO DOS SANTOS"],["002299","01","BRUNO MIRANDA E SILVA"],["002300","01","DENIO LOPES DE ALMEIDA"],["002301","01","DANIELLA AMARAL MAURO"],["002302","01","PATRICIA CABRAL ZACHARIAS SERAPICOS"],["002303","01","ELIZABETH JAUHAR CARDOSO BESSA"],["002304","01","MARCIA MARIA SILVA FONTENELLE"],["002305","01","LETICIA CATINI TROMBETA"],["002306","01","ALEXANDRE ATSUSHI YAI"],["002307","01","DANIELA BARLETTA RIBEIRO"],["002308","01","LUIS GUILHERME FAULHABER DE OLIVEIRA RABELLO"],["002309","01","DANIELLE CRUZ PEREIRA CORREIA"],["002310","01","MARIA DE FATIMA PINHEIRO"],["002311","01","JOSE MARIA HONORIO DE CARVALHO NETO"],["002312","01","CLAUDIA COUTINHO MOTA"],["002313","01","IGOR TEIXEIRA ALCANTARA"],["002314","01","MANOEL OLIVEIRA PINHO"],["002315","01","EMILY MUNHOZ GARCIA"],["002316","01","LUCAS SANT ANA BEAGE"],["002317","01","MARIA VICTORIA PESSOA FREIRE"],["002318","01","ANDREIA RIBEIRO HENRIQUES"],["002319","01","ELISA BOURET CAMPOS BARROSO"],["002320","01","JENIFFER ALMEIDA CORREA DO NASCIMENTO"],["002321","01","JAIRO MAROPO DE ALENCAR"],["002322","01","MARIA EDUARDA JUNQUEIRA PEDRAS ZUPPARDO"],["002323","01","LUANA GARCIA GUTIERRES DA ENCARNACAO"],["002324","01","FABIO BERGMAN"],["002325","01","KEVYN JHONATTAN CARVALHO DE OLIVEIRA"],["002326","01","41.192.982 TATIANA DE MORAES MISFELDT"],["002327","01","ESPACO JIL FERREIRA ESTETICA LTDA"],["002328","01","SUENI DE OLIVEIRA VOLKWEIS"],["002329","01","RV 2007 COMERCIO E ACESSORIOS PARA RELOGIOS LTDA"],["002330","01","LEONARDO F FURTUNATO LTDA"],["002331","01","IDENTIDADE TECNOLOGIA LTDA"],["002332","01","CONIC SERVICOS E COMERCIO DE ARTIGOS GRAFICOS, PAP"],["002333","01","RIO JV PARTNERS PARTICIPACOES LTDA."],["002334","01","BASS PRODUCOES LTDA"],["002335","01","A. DE O. GUIMARAES FEITOZA LORD CESTA"],["002336","01","SEBASTIAO NERY TOLENTINO FLORICULTURA"],["002337","01","LAURO MARTINS NETO"],["002338","01","JULIA FADINI MARGON"],["002339","01","TAINA CURADO GOMES DE BARROS"],["002340","01","BRUNA ROCHA SOARES"],["002341","01","GILBERTO LUIS CAMANHO"],["002342","01","JANAINA QUEIROZ DOS SANTOS MOTTA"],["002343","01","JULIANA FRANCATTO DA SILVA"],["002344","01","ANNA LUISA FIGUEIREDO DRUMOND"],["002345","01","MPE CONFECCOES LTDA"],["002346","01","M.C.P. STANDS LTDA"],["002347","01","SAMEDIL - SERVICOS DE ATENDIMENTO MEDICO S /A"],["002348","01","CONSTRUINDO EVENTOS LTDA"],["002349","01","M.R.F. FOCACCIA SOCIEDADE INDIVIDUAL DE ADVOCACIA"],["002350","01","CHRISTIANE DA SILVA ORSELLI MUTRAN"],["002351","01","RAFAEL MORRIELLO"],["002352","01","MARCUS FELICIO DAFLON ANTONIO"],["002353","01","SHERILYN YASMINE FERNANDES DE CARVALHO ROCHA"],["002354","01","ERIKA ALVARENGA CORREA GOMES"],["002355","01","JULIA MARCOLONGO DA SILVA"],["002356","01","GISELA DE SOUZA PACHA"],["002357","01","JULIO CEZAR COSTA CASOTTE"],["002358","01","LAIS OLIVEIRA SANCHO"],["002359","01","GIOVANNA RODRIGUES RIBEIRO DA SILVA"],["002360","01","MARIANE SILVA DE ARAUJO"],["002361","01","RENATO MEDINA GOMES"],["002362","01","26.810.280 CLAUDIO ALLAO DE AZEVEDO"],["002363","01","32.568.963 MARIA TEREZA HELUY DA SILVEIRA DA COSTA"],["002364","01","BRANDAO SIGN PLACAS, ADESIVOS E CENOGRAFIA LTDA"],["002365","01","PANOS E CORES EVENTOS LTDA"],["002366","01","FLOREAL DE DUQUES COMERCIO DE PLANTAS LTDA"],["002367","01","ELISANGELA DA ROCHA PENHA"],["002368","01","SIMONE COSTA"],["002369","01","HELLEN DE ROSA LIMA"],["002370","01","LUCIANA MARIA MYCZKOWSKI"],["002371","01","VERONICA LAZZARI"],["002372","01","MATTHAEUS FARIA ESTRADO"],["002373","01","NORMA MATOS DE SOUZA FRANCO"],["002374","01","ISABELA ATTEN COLARES"],["002375","01","IGOR FARIAS DE ARAUJO"],["002376","01","CHRISTIAN ERNESTO AILLON VALVERDE"],["002377","01","PRINT A PIC LOCACAO DE EQUIPAMENTOS E SERVICOS FOT"],["002378","01","ALLIZ ADMINISTRACAO DE BENS E CONDOMINIOS LTDA"],["002380","01","GILSANE FATIMA OLIVEIRA"],["002381","01","MARCOS VELOSO MOITINHO"],["002382","01","SAMPAIO PARTICIPACOES E CONSULTORIA LTDA"],["002383","01","MARIANA RITA DE NOVAES FERNANDES"],["002384","01","WAGNER TERIGE PERRUOLO"],["002385","01","LEONARDO GOMES MOTTA"],["002386","01","ROBERTO LOHN NAHON"],["002387","01","ROBERTA CARNEIRO GARCIA TUCHE"],["002388","01","MARCUS VINICIUS MONTECHIARI TEIXEIRA"],["002389","01","JESSICA CARVALHO DA SILVA"],["002390","01","CHRISTIAN BARKER SILVA SANTISTEBAN"],["002391","01","DHONY PETER MATOS DE LIMA"],["002392","01","MARINA MARIA VIEIRA DE FIGUEIREDO CALDAS"],["002393","01","ABRAAO IURI MEDEIROS ANGELIM"],["002394","01","RICARDO TRAJANO SANDOVAL PEIXOTO"],["002395","01","GABRIELA MACHADO BARBOSA DA SILVA"],["002396","01","ANDERSON GASPARELLO PACHECO"],["002397","01","GEO EMPREENDIMENTOS EM PRESENTES LTDA"],["002398","01","65.008.048 MYRCIA HESSEN DE ARAUJO MILHOMEM"],["002399","01","BSAUDE CONSULTORIA LTDA"],["002400","01","58.705.782 RODRIGO FERNANDES CASTELANI"],["002401","01","FABIOLA FERREIRA MACHADO"],["002402","01","TOUFIC MOHAMAD SLEIMAN"],["002403","01","LARISSA KALINE SANTANA DINIZ"],["002404","01","RENAN MOREIRA SILVA"],["002405","01","CAIO HENRIQUE ZACARIAS"],["002406","01","CHRISTIANE CARDOSO PAES DE LOUREIRO"],["002407","01","HURACAN REFORMAS COMERCIAIS LTDA"],["002408","01","COMERCIAL DE GESSOS M.B.M LTDA"],["002409","01","TRANSNET COMERCIO, IMPORTACAO E EXPORTACAO DE PROD"],["002410","01","LUIZ FERNANDO LEMES PEREIRA"],["002411","01","ANA LUIZA RIBEIRO CAMPOS"],["002412","01","GUILHERME ROCHA BOTELHO"],["002413","01","EMANUELLE DE JESUS PEREIRA BORHER JARDIM"],["002414","01","IURI CARVALHO VIEIRA"],["002415","01","GUILHERME ANTONIO DE PAULA MACHADO"],["002416","01","GIANCARLO MIRANDA CARNICELLI"],["002417","01","UNIAR COMERCIO DE ELETRO-ELETRONICOS E SERVICOS LT"],["002418","01","ANDRE LUIZ SILVA"],["002419","01","KATIA DE CASSIA TEIXEIRA"],["002420","01","VIVIANE PRECCI MONTEIRO"],["002421","01","CAROLINA DA ROCHA GOMES CUNHA"],["002422","01","RAIANE TEIXEIRA DA COSTA"],["002423","01","KOMUNICAR SOLUCOES EM SISTEMA E TELEFONIA LTDA"],["002424","01","SEVEN GLASS COMERCIO E SERVICOS DE VIDROS E CRISTA"],["002425","01","PERSIPISOS - DECORACOES LTDA"],["002426","01","LEANDRO RIBEIRO DA FONSECA"],["002427","01","ELISEU CARDOSO DA SILVA"],["002428","01","IVAN SALLES SANTOS"],["002429","01","IAGO MORAIS BARRETO"],["002430","01","DANIELA SANTOS AMARAL"],["002431","01","SUMAYA CONCEICAO FRAIHA"],["002432","01","STEPHANNY REINOSO FERREIRA 15561124757"],["002433","01","FFARRUDA APOIO ADMINISTRATIVO LTDA"],["002434","01","57.565.669 MATIAS FERNANDO DALTO"],["002435","01","DRY COMERCIO DE ROUPAS E ACESSORIOS LTDA"],["002436","01","ALEX SANDRO BARBOSA DA SILVA"],["002437","01","CJR MARCENARIA E CARPINTARIA LTDA"],["002438","01","SIDNEY CHAVES DA SILVA"],["002439","01","CAMILA DE OLIVEIRA MACEDO"],["002440","01","MARCOS APARECIDO BRAZ JUNIOR"],["002441","01","TOPMIXX-S COMERCIO E SERVICOS DE MOVEIS LTDA"],["002442","01","FELIPE FREITAS ARRUDA"],["002443","01","DUJU BUFFET EVENTOS E SERVICOS LTDA"],["002444","01","JULIA CASSARO PELISSARI BERTOLINI"],["002445","01","LUCAS DE SOUZA MATA"],["002446","01","CECILIA NAVAS ALVES DE CASTRO"],["002447","01","SOFIA NORONHA ARAUJO DOS SANTOS"],["002448","01","GUILHERME CORREA GUIMARAES"],["002449","01","CAROLINE DA SILVA BERNARDO DE OLIVEIRA"],["002450","01","69.044.655 CAROLINE VITORIA MOREIRA"],["002451","01","MARCELO LOPES LOURENÇO"],["002452","01","VIDRACARIA NOVA BROOKLIN LTDA"],["002453","01","MARCELINO GOMES DE BRITO JUNIOR"],["002454","01","OTAVIO DE MELO DROGHETTI"],["002455","01","VITOR MATEUS FRANCO"],["002456","01","MONIZE NASCIMENTO SANTANA"],["002457","01","INGRIDY KELLY GONCALVES DA SILVA"],["002458","01","ANDAIMENORTE LOCACAO DE EQUIPAMENTOS PARA CONSTRUC"],["002459","01","RICARDO DOS SANTOS FERREIRA 20032342845"],["002460","01","C E C PROFETA COMERCIO E SERVICOS DE PISOS LTDA"],["002461","01","CLÓVIS DELOVO"],["002462","01","CENTRAL CABOS COMERCIO DE CONEXOES ELETRONICAS LTD"],["002463","01","RAFAEL CRUZ ALVES"],["002464","01","JONATHAN MARCIO DIAS CONCEIÇÃO"],["002465","01","57.353.040 KATIA FERNANDA COSTA DE VILLIO"],["002466","01","OFFICE DAY PIZZARIA LTDA"],["002467","01","WEILER ALVES FINAMORE FILHO"],["002468","01","WBL GRAFICA E EDITORA LTDA"],["002469","01","GABRIEL MASCARENHAS DE SANTANA"],["002470","01","LIZ RACHID RAMOS RODRIGUES"],["002471","01","DEBORA SILVA DE ALMEIDA"],["002472","01","MAHER MAHMUD KARIM"],["002473","01","RODRIGO DA SILVA ROCHA"],["002474","01","VIDOTE CONSULTORIA E PARTICIPACOES LTDA"],["002475","01","MEGA SIST LTDA"],["002476","01","KARINA KDSON COMERCIO LTDA"],["002477","01","TATISSA CAETANO LOMBARDI NUNES"],["002478","01","EXTRA MEGA STORE COMERCIO E DISTRIBUICAO LTDA"],["002479","01","MASTER VENDAS BRASIL LTDA"],["002480","01","ESCOVAS LUNA COMERCIO E EQUIPAMENTOS DE PRODUTOS P"],["002481","01","VALEN DECOR LTDA"],["002482","01","MW COMERCIO E SERVICOS LTDA"],["002483","01","LOJA 24 SOLUCOES EM TELECOMUNICACOES LTDA"],["002484","01","FAVORITO DA WEB UTILIDADES E ARTIGOS EM GERAL LTDA"],["002485","01","S.H. DE OLIVEIRA CONFECCOES"],["002486","01","ROSITA PAISAGISMO LTDA"],["002487","01","GUILHERME HENRIQUE PEREIRA DE MATOS"],["002488","01","ANGELICA BORGES GONCALVES DUQUE SERVICOS ADMINISTR"],["002489","01","TUDO EM SACHE LTDA"],["002490","01","1CALLWAY COMERCIO E SERVICOS EM TECNOLOGIA LTDA"],["002491","01","59.825.194 CAMILI ISABEL DE SOUZA FORTES"],["002492","01","LF COMERCIO PRIME LTDA"],["002493","01","WT GUIL COMERCIO LTDA"],["002494","01","POLIBRAS MINAS PLASTICOS LTDA"],["002495","01","AURORA STORE COMERCIAL LTDA"],["002496","01","EFC SHOP LTDA"],["002497","01","COMPACT STORE LTDA"],["002498","01","A LOJA DOS UTENSILIOS LTDA"],["002499","01","SJ COMERCIO DE PRODUTOS DE HIGIENE LTDA"],["002500","01","ADVANZ COMMERCE LTDA"],["002501","01","53.872.642 GILBERTO ALVES DO NASCIMENTO"],["002502","01","ANA PAULA SANTOS RIBEIRO DA SILVA"],["002503","01","HONYAN ELETRICA LTDA"],["002504","01","VIKINGS DIGITAL LTDA"],["002505","01","FORWARD MASTER LTDA"],["002506","01","ADRIANA FERREIRA COMERCIO DE BEBIDAS LTDA"],["002507","01","VITRINE 360 PRODUTOS E ACESSORIOS LTDA"],["002508","01","ALFA INFORMATICA LTDA"],["002509","01","MARCO ZERO FESTAS"],["002510","01","29.409.428 FABIANO PEREIRA DOS SANTOS"],["002511","01","MARCOS ANTONIO GALHARDI LTDA"],["002512","01","LOJA DIGITAL PRO LTDA"],["002513","01","DESLEY B ALBANO"],["002514","01","SANRI VARIEDADES E UTILIDADES LTDA"],["002515","01","T RANGEL MENDES BARBOZA VIDROS LTDA"],["002516","01","CASA RENOVE LTDA"],["002517","01","FRIGERIO INDUSTRIA E COMERCIO DE PRODUTOS DE FERRO"],["002518","01","INCASA DISTRIBUIDORA DE MODAS MASCULINA E FEMININA"],["002519","01","BRINFERR COMERCIO VAREJISTA LTDA"],["002520","01","SILVEIRO TEXTIL LTDA"],["002521","01","CLIQ ON COMERCIO LTDA"],["002522","01","MEGA BYTE MAGAZINE LTDA"],["002523","01","DUNAMIS BRASIL COMERCIO LTDA"],["002524","01","SHOP PRIME BRASIL COMERCIO ELETRONICO LTDA"],["002525","01","CASA ESTILO OUTLET COMERCIO E IMPORTACAO LTDA"],["002526","01","FABY SHOP LTDA"],["002527","01","IDEALIZA - COMERCIO DE UTILIDADES LTDA"],["002528","01","MORON SHOP LTDA"],["002529","01","GRUPO CASAS BAHIA S.A."],["002530","01","MAGO COMERCIO DE MATERIAIS DE CONSTRUCAO LTDA"],["002531","01","MOVEIS.COM - COMERCIO DE MOVEIS LTDA"],["002532","01","CECILAR MAGAZINE LTDA"],["002533","01","BRAV BRASIL LTDA"],["002534","01","COMERCIAL CARLESSI LTDA"],["002535","01","OFFSHOP NACIONAIS E IMPORTADOS LTDA"],["002536","01","MADOCK VARIEDADES LTDA"],["002537","01","BRAZ E MIRA DECOR LTDA"],["002538","01","LEROY MERLIN COMPANHIA BRASILEIRA DE BRICOLAGEM"],["002539","01","PERSIANAS ACCIARDI INDUSTRIA E COMERCIO LTDA"],["002540","01","COMERCIAL CEDRO - COMERCIO DE MATERIAIS PARA CONST"],["002541","01","HUB DECOR LTDA"],["002542","01","38.305.549 LAIS ANDRADE FERREIRA GRANNA"],["002543","01","FAIRWAY SEGUROS S A"],["002544","01","ANNA KARINA HERIEF GOMES"],["002545","01","PEDRO MANHAES CORDEIRO"],["002546","01","BRUNO FERNANDO CARRIJO MONTEIRO"],["002547","01","RAQUEL FERNANDA WEIDERPASS"],["002548","01","70.117.136 CLAUDIA FERNANDES DA SILVA"],["002549","01","DAMAS DO CHOCOLATE LTDA ME"],["002550","01","MARIDALVA CABRAL MARTINS"],["002551","01","BANCO SANTANDER  BRASIL  S.A - FATURA"],["002552","01","BEATRIZ GARAVASO AGUIAR"],["002553","01","KAUY VICTOR MARTINEZ FARIA"],["002554","01","DALTRO CASTELAR DE ALMEIDA JUNIOR"],["002555","01","MARINA ANDRADE MACEDO PACETTI MIRANDA"],["002556","01","JOAO CLAUDIO REBELO NUNES"],["002557","01","CAMILA ARAUJO OLIVEIRA"],["002558","01","NATACHA PALOMA SILVA DE RIZ"],["002559","01","LEONARDO VIEIRA NETO"],["002561","01","LAURA ANDRADE BUENO PAJOLLI"],["002563","01","RONALDO ALVES FONTES"],["INPS","00","INSTITUTO NACIONAL DE PREVIDENCIA SOCIAL"],["INPS01","01","RAIMUNDO NONATO PADILHA FILHO"],["INPS02","01","PLINIO COSTA BITENCOURT SANTOS"],["INPS03","01","JOSE AUGUSTO BEZERRA SANTOS"],["INPS04","01","PENELOPE TABATINGA CASTRO"],["INPS05","01","MARIA DE LOURDES DE ALMEIDA AZEVEDO"],["INPS06","01","LUCIANA SODRE ALEXANDRE NUNES"],["INPS07","01","NATALIA KRONIG"],["INPS08","01","TERRAZZA DINING LTDA"],["INPS09","01","NUCLEO DE INFORMACAO E COORDENACAO DE PO"],["INPS0A","01","FLAVIO LUIS DA COSTA JUNIOR"],["INPS0B","01","RENATO CUNHA MORAIS DE FREITAS"],["INPS0C","01","LORENA FONSECA RAMOS CATRES"],["INPS0D","01","NILDA DE MEDEIROS"],["MUNIC","00","MUNICIPIO"],["UNIAO","00","UNIAO"]].map(([code,store,name])=>({code,store,name,key:code+'|'+store}));
  const invoiceSupplierByKey=new Map(INVOICE_SUPPLIERS.map(s=>[s.key,s]));
  const invoiceSupplierIndex=INVOICE_SUPPLIERS.map(s=>({supplier:s,name:invoiceSupplierFold(s.name),search:invoiceSupplierFold(s.code+' '+s.store+' '+s.name)}));
  function invoiceSupplierFold(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();}
  function invoiceSupplierCnpj(v){const d=String(v||'').replace(/\D/g,'');if(!/^\d{14}$/.test(d)||/^(\d)\1+$/.test(d))return '';for(const n of [12,13]){let sum=0,w=n-7;for(let i=0;i<n;i++){sum+=+d[i]*w;w=w===2?9:w-1;}const k=sum%11<2?0:11-sum%11;if(+d[n]!==k)return '';}return d;}
  const INVOICE_COMMISSION_KEY=protheusEnvironment==='administradora'?'positivaInvoiceAdmCommissionBySupplierV1':'positivaInvoiceCommissionBySupplierV1';
  async function invoiceCommissionLoad(){const data=await chrome.storage.local.get(INVOICE_COMMISSION_KEY);return Object.fromEntries(Object.entries(data[INVOICE_COMMISSION_KEY]||{}).filter(([k,v])=>invoiceSupplierByKey.has(k)&&v===true));}
  async function invoiceCommissionSave(key,value){if(!invoiceSupplierByKey.has(key)||typeof value!=='boolean')throw Error('Fornecedor de comissão inválido.');const latest=await invoiceCommissionLoad();if(value)latest[key]=true;else delete latest[key];await chrome.storage.local.set({[INVOICE_COMMISSION_KEY]:latest});if(((await invoiceCommissionLoad())[key]===true)!==value)throw Error('Preferência de comissão não confirmada.');return latest;}
  function invoiceAnalysisSupplier(analysis,correlations){const f=analysis.fields,get=k=>f[k]??f.suggestions?.[k]?.value??'';return invoiceSupplierMatch(get('issuer'),get('issuerCnpj'),correlations);}
  function invoiceIssuerFromCorrelation(analysis,correlations){
    const f=analysis.fields;
    if(String(f.issuer||'').trim()||String(f.suggestions?.issuer?.value||'').trim())return analysis;
    const id=invoiceSupplierCnpj(f.issuerCnpj);
    if(!id||id===invoiceSupplierCnpj(f.recipientCnpj)||['28929873000100','25006061000197'].includes(id))return analysis;
    if((f.warnings||[]).some(w=>/emitente/i.test(w)&&/diverg|conflit|mais de um/i.test(w)))return analysis;
    const saved=correlations[id],supplier=saved&&invoiceSupplierByKey.get(saved.key),name=String(supplier?.name||'').trim();
    if(!name||invoiceNameIsLabel(name)||! /\p{L}{2}/u.test(name))return analysis;
    const warnings=(f.warnings||[]).flatMap(w=>{if(!/^Conferência manual:/i.test(w))return [w];const remaining=w.replace(/^Conferência manual:\s*/i,'').replace(/\.$/,'').split(',').map(x=>x.trim()).filter(x=>!/^emitente$/i.test(x));return remaining.length?['Conferência manual: '+remaining.join(', ')+'.']:[];});
    const reviewFields={...f.reviewFields,issuer:'Nome obtido do cadastro Protheus pela correlação de CNPJ.'};
    diagnosticLogger.log('NF_COR_ISSUER_FROM_CNPJ','Nome do emitente preenchido pelo cadastro correlacionado.',{supplierKey:supplier.key,cnpj:id});
    return {...analysis,fields:{...f,issuer:name,reviewFields,warnings}};
  }
  function invoiceAmountForMode(analysis,sources,commission,supplierKey){if(commission)return api.invoiceGrossAmount(sources);const f=analysis.fields;return {value:f.netCents??f.suggestions?.netCents?.value??null,reason:f.netCents!=null?(f.reviewFields?.netCents||''):(f.suggestions?.netCents?.reason||'Não identificado — preencher e conferir.'),confirmed:f.netCents!=null&&!f.reviewFields?.netCents};}
  async function invoiceSupplierLoad(){const data=await chrome.storage.local.get(INVOICE_SUPPLIER_KEY);const raw=data[INVOICE_SUPPLIER_KEY]||{};return Object.fromEntries(Object.entries(raw).filter(([cnpj,m])=>invoiceSupplierCnpj(cnpj)===cnpj&&m&&invoiceSupplierByKey.has(m.key)&&typeof m.invoiceName==='string'));}
  function invoiceSupplierMatch(name,cnpj,correlations){const id=invoiceSupplierCnpj(cnpj);const saved=id&&correlations[id];if(saved&&invoiceSupplierByKey.has(saved.key))return {key:saved.key,reason:'Correlação por CNPJ',inferred:false};const n=invoiceSupplierFold(name);if(n.length<4)return {key:'',reason:'Selecione o fornecedor.',inferred:true};const exact=invoiceSupplierIndex.filter(s=>s.name===n).map(s=>s.supplier);if(exact.length===1)return {key:exact[0].key,reason:'Nome correspondente — confirme o cadastro.',inferred:true};if(exact.length>1)return {key:'',reason:'Mais de um cadastro com esse nome — escolha a loja.',inferred:true};const partial=invoiceSupplierIndex.filter(s=>{const k=s.name;return Math.min(k.length,n.length)>=20&&(n.startsWith(k)||k.startsWith(n));}).map(s=>s.supplier);if(partial.length===1)return {key:partial[0].key,reason:'Nome parcialmente correspondente — confira.',inferred:true};return {key:'',reason:partial.length?'Correspondência ambígua — escolha na lista.':'Nome não localizado — escolha na lista.',inferred:true};}
  async function invoiceSupplierSave(fields,previous){const cnpj=invoiceSupplierCnpj(fields.issuerCnpj),s=invoiceSupplierByKey.get(fields.supplierKey);if(!cnpj||!s||!invoiceSpeciesValid(fields.species)||!invoiceEntryTypeValid(fields.entryType)||!invoiceNatureValid(fields.nature)||!invoiceReviewDate(fields.dueDate))throw new Error('CNPJ, fornecedor ou espécie inválida.');const current=await invoiceSupplierLoad();if(current[cnpj]?.key!==previous?.[cnpj]?.key&&current[cnpj]?.key!==s.key)throw new Error('Correlação alterada em outra aba. Reabra a rotina para conferir.');current[cnpj]={key:s.key,invoiceName:fields.issuer.trim(),cnpj};const species=await invoiceSpeciesLoad();species[s.key]=fields.species;await chrome.storage.local.set({[INVOICE_SUPPLIER_KEY]:current,[INVOICE_SPECIES_KEY]:species});const readback=await invoiceSupplierLoad();if(readback[cnpj]?.key!==s.key||readback[cnpj]?.invoiceName!==fields.issuer.trim()||(await invoiceSpeciesLoad())[s.key]!==fields.species)throw new Error('Não foi possível confirmar a gravação da correlação.');await invoiceEntryDefaultsSave(s.key,{entryType:fields.entryType,nature:fields.nature,paymentType:fields.paymentType||''});return s;}
  async function showInvoiceSupplierSettings(){const {backdrop,card,subtitle}=invoiceModal('Configurações — fornecedores','Cadastro original do Protheus e correlações confirmadas neste navegador.');backdrop.id='positiva-invoice-supplier-settings';Object.assign(card.style,{width:'min(1250px,94vw)',height:'min(82vh,850px)',display:'flex',flexDirection:'column',overflow:'hidden'});const search=document.createElement('input');search.placeholder='Pesquisar código, nome, loja ou CNPJ';search.setAttribute('aria-label','Pesquisar fornecedores');Object.assign(search.style,{padding:'9px',border:'1px solid var(--pos-ui-border-bfcfd7, #bfcfd7)',borderRadius:'6px',marginBottom:'10px'});const wrap=document.createElement('div');Object.assign(wrap.style,{overflow:'auto',flex:'1',minHeight:'0',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px'});const table=document.createElement('table');Object.assign(table.style,{width:'100%',borderCollapse:'collapse',fontSize:'12px'});const thead=table.createTHead(),h=thead.insertRow();for(const t of ['Número do fornecedor','Nome','Correlação','Espécie padrão','Tipo Entrada','Natureza','Tipo Pagto','Nota de comissão']){const cell=document.createElement('th');cell.textContent=t;Object.assign(cell.style,{position:'sticky',top:'0',background:'var(--pos-ui-bg-e8f1f5, #e8f1f5)',textAlign:'left',padding:'9px',zIndex:'1'});h.append(cell);}const body=table.createTBody();wrap.append(table);const close=invoiceButton('Fechar',false);close.style.alignSelf='flex-end';close.style.marginTop='10px';card.append(search,wrap,close);close.onclick=()=>backdrop.remove();let data={},species={},entryDefaults={},commissions={};try{data=await invoiceSupplierLoad();species=await invoiceSpeciesLoad();entryDefaults=await invoiceEntryDefaultsLoad();commissions=await invoiceCommissionLoad();}catch(e){subtitle.textContent='Falha ao ler correlações: '+String(e.message||e);search.disabled=true;return;}
    // Indexação em memória: normaliza o cadastro uma vez por alteração das correlações.
    const pageSize=40, searchDelay=180;
    let page=0,indexedData=null,index=[],cachedQuery=null,cachedMatches=[];
    let searchTimer=null,writePending=false,renderPending=false,composing=false;
    const pager=document.createElement('div');
    Object.assign(pager.style,{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',flexWrap:'wrap',paddingTop:'10px',flexShrink:'0'});
    const pageInfo=document.createElement('span');pageInfo.style.fontSize='12px';pageInfo.setAttribute('role','status');pageInfo.setAttribute('aria-live','polite');
    const pageActions=document.createElement('div');pageActions.style.cssText='display:flex;gap:8px;align-items:center';
    const previous=invoiceButton('Anterior',false),next=invoiceButton('Próxima',false);
    pageActions.append(previous,next);pager.append(pageInfo,pageActions);card.insertBefore(pager,close);
    function refreshIndex(){
      if(indexedData===data)return;
      const groups=new Map();
      for(const [cnpj,m] of Object.entries(data)){if(!groups.has(m.key))groups.set(m.key,[]);groups.get(m.key).push([cnpj,m]);}
      index=INVOICE_SUPPLIERS.map(s=>{
        const linked=groups.get(s.key)||[];
        return {s,linked,search:invoiceSupplierFold(s.code+' loja '+s.store+' '+s.name+' '+linked.map(([id,m])=>id+' '+m.invoiceName).join(' ')),ids:linked.map(([id])=>id)};
      });
      indexedData=data;cachedQuery=null;cachedMatches=[];
    }
    function findMatches(){
      refreshIndex();
      const raw=search.value.trim(),q=invoiceSupplierFold(raw),digits=/^[\d.\/\-\s]+$/.test(raw)?raw.replace(/\D/g,''):'';
      const key=JSON.stringify([q,digits]);
      if(key===cachedQuery)return cachedMatches;
      const tokens=q.split(' ').filter(Boolean);
      cachedMatches=!q?index:index.filter(row=>tokens.every(t=>row.search.includes(t))||!!(digits&&digits.length>=5&&row.ids.some(id=>id.includes(digits))));
      cachedQuery=key;return cachedMatches;
    }
    function updateBusy(){
      const busy=writePending||searchTimer!==null||composing;
      body.inert=busy;body.setAttribute('aria-busy',String(busy));
      if(busy){previous.disabled=true;next.disabled=true;}
      close.disabled=writePending;
    }
    function scheduleSearch(){
      if(searchTimer!==null)clearTimeout(searchTimer);
      page=0;searchTimer=setTimeout(()=>{searchTimer=null;render();},searchDelay);
      pageInfo.textContent='Pesquisando…';updateBusy();
    }
    // Não recriar controles enquanto uma gravação local estiver em andamento.
    // Os handlers existentes continuam responsáveis por validar e salvar os padrões.
    function protectWrite(control,prop){
      const action=control[prop];if(typeof action!=='function')return;
      control[prop]=async function(event){
        if(writePending||!backdrop.isConnected)return;
        writePending=true;updateBusy();
        try{await action.call(this,event);}finally{
          writePending=false;updateBusy();
          if(backdrop.isConnected){
            if(renderPending&&searchTimer===null&&!composing)render();
            else if(searchTimer===null&&!composing){previous.disabled=page===0;next.disabled=(page+1)*pageSize>=cachedMatches.length;}
          }
        }
      };
    }
    previous.onclick=()=>{if(writePending||searchTimer!==null||composing||page===0)return;page--;render();};
    next.onclick=()=>{if(writePending||searchTimer!==null||composing||(page+1)*pageSize>=cachedMatches.length)return;page++;render();};
    close.onclick=()=>{if(writePending)return;if(searchTimer!==null)clearTimeout(searchTimer);searchTimer=null;backdrop.remove();};
    function render(){
      if(!backdrop.isConnected)return;
      if(writePending||searchTimer!==null||composing){renderPending=true;return;}
      renderPending=false;
      const matches=findMatches(),count=matches.length;
      const lastPage=Math.max(0,Math.ceil(count/pageSize)-1);page=Math.min(lastPage,Math.max(0,page));
      const fragment=document.createDocumentFragment(),offset=page*pageSize;
      for(const {s,linked} of matches.slice(offset,offset+pageSize)){const tr=document.createElement('tr');for(const t of [s.code+' · loja '+s.store,s.name]){const td=tr.insertCell();td.textContent=t;td.style.padding='7px 9px';td.style.borderBottom='1px solid var(--pos-ui-border-e5ebef, #e5ebef)';}const td=tr.insertCell();Object.assign(td.style,{padding:'7px 9px',borderBottom:'1px solid var(--pos-ui-border-e5ebef, #e5ebef)'});if(!linked.length)td.textContent='—';for(const [id,m] of linked){const row=document.createElement('div');row.textContent=m.invoiceName+' · '+id.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5')+' ';const del=invoiceButton('Remover',false);Object.assign(del.style,{height:'24px',minWidth:'0',padding:'0 7px',fontSize:'10px'});del.onclick=async()=>{if(!window.confirm('Remover esta correlação?'))return;del.disabled=true;try{const latest=await invoiceSupplierLoad();if(latest[id]?.key!==s.key)throw new Error('Correlação alterada em outra aba.');delete latest[id];await chrome.storage.local.set({[INVOICE_SUPPLIER_KEY]:latest});data=await invoiceSupplierLoad();render();}catch(e){subtitle.textContent=String(e.message||e);del.disabled=false;}};row.append(del);td.append(row);}const speciesCell=tr.insertCell();Object.assign(speciesCell.style,{padding:'7px 9px',borderBottom:'1px solid var(--pos-ui-border-e5ebef, #e5ebef)'});const select=document.createElement('select');select.setAttribute('aria-label','Espécie padrão '+s.code+' loja '+s.store);for(const [v,t] of [['','Sem padrão'],['REC','REC — Recibo'],['NFS','NFS — Nota']]){const o=document.createElement('option');o.value=v;o.textContent=t;if(!v)o.disabled=true;select.append(o);}select.value=species[s.key]||'';select.onchange=async()=>{select.disabled=true;try{await invoiceSpeciesSave(s.key,select.value);species=await invoiceSpeciesLoad();}catch(e){subtitle.textContent=String(e.message||e);select.value=species[s.key]||'';}finally{select.disabled=false;}};speciesCell.append(select);for(const [key,label,max,valid] of [['entryType','Tipo Entrada',3,invoiceEntryTypeValid],['nature','Natureza',10,invoiceNatureValid]]){const td=tr.insertCell();td.style.padding='7px 9px';td.style.borderBottom='1px solid var(--pos-ui-border-e5ebef, #e5ebef)';const input=document.createElement('input');input.type='text';input.inputMode='numeric';input.maxLength=max;input.style.width=key==='entryType'?'64px':'100px';input.placeholder=key==='entryType'?'003':'Sem padrão';input.setAttribute('aria-label',label+' '+s.code+' loja '+s.store);input.value=entryDefaults[s.key]?.[key]||'';input.onchange=async()=>{const v=input.value.trim();if(v&&!valid(v)){subtitle.textContent='Código inválido: '+label;input.value=entryDefaults[s.key]?.[key]||'';return;}input.disabled=true;try{await invoiceEntryDefaultsSave(s.key,{[key]:v});entryDefaults=await invoiceEntryDefaultsLoad();}catch(e){subtitle.textContent=String(e.message||e);input.value=entryDefaults[s.key]?.[key]||'';}finally{input.disabled=false;}};td.append(input);}const paymentCell=tr.insertCell();paymentCell.style.cssText='padding:7px 9px;border-bottom:1px solid var(--pos-ui-border-e5ebef, #e5ebef)';const paymentSelect=invoicePaymentSelect(document.createElement('select'));paymentSelect.style.maxWidth='155px';paymentSelect.setAttribute('aria-label','Tipo Pagto '+s.code+' loja '+s.store);paymentSelect.value=entryDefaults[s.key]?.paymentType||'';paymentSelect.onchange=async()=>{paymentSelect.disabled=true;try{await invoiceEntryDefaultsSave(s.key,{paymentType:paymentSelect.value});entryDefaults=await invoiceEntryDefaultsLoad();}catch(e){subtitle.textContent=String(e.message||e);paymentSelect.value=entryDefaults[s.key]?.paymentType||'';}finally{paymentSelect.disabled=false;}};paymentCell.append(paymentSelect);const commissionCell=tr.insertCell();commissionCell.style.cssText='padding:7px 9px;border-bottom:1px solid var(--pos-ui-border-e5ebef, #e5ebef);text-align:center';const commission=document.createElement('input');commission.type='checkbox';commission.checked=commissions[s.key]===true;commission.setAttribute('aria-label','Nota de comissão '+s.code+' loja '+s.store);commission.style.accentColor='var(--pos-ui-accent-0079b8, #0079b8)';commission.onchange=async()=>{commission.disabled=true;paymentSelect.disabled=true;try{commissions=await invoiceCommissionSave(s.key,commission.checked);if(commission.checked){await invoiceEntryDefaultsSave(s.key,{paymentType:'01'});entryDefaults=await invoiceEntryDefaultsLoad();paymentSelect.value='01';}}catch(e){subtitle.textContent=String(e.message||e);commission.checked=commissions[s.key]===true;}finally{commission.disabled=false;paymentSelect.disabled=false;}};commissionCell.append(commission);
      for(const control of tr.querySelectorAll('input,select,button')){protectWrite(control,'onchange');protectWrite(control,'onclick');}
      fragment.append(tr);}
      if(!count){const tr=document.createElement('tr'),td=tr.insertCell();td.colSpan=8;td.textContent='Nenhum fornecedor encontrado.';td.style.padding='16px';fragment.append(tr);}
      body.replaceChildren(fragment);wrap.scrollTop=0;
      subtitle.textContent=count+' de '+INVOICE_SUPPLIERS.length+' cadastros · '+Object.keys(data).length+' correlações salvas localmente.';
      pageInfo.textContent=count?'Exibindo '+(offset+1)+'–'+Math.min(offset+pageSize,count)+' de '+count+' · Página '+(page+1)+'/'+(lastPage+1):'0 resultados';
      updateBusy();previous.disabled=page===0;next.disabled=page>=lastPage;
    }
    search.addEventListener('compositionstart',()=>{composing=true;if(searchTimer!==null)clearTimeout(searchTimer);searchTimer=null;updateBusy();});
    search.addEventListener('compositionend',()=>{composing=false;scheduleSearch();});
    search.addEventListener('input',event=>{if(!composing&&!event.isComposing)scheduleSearch();});
    search.addEventListener('keydown',event=>{if(event.key==='Enter'&&!composing&&!event.isComposing){event.preventDefault();if(searchTimer!==null)clearTimeout(searchTimer);searchTimer=null;page=0;render();}});
    render();}

  const invoiceCompanyCode=()=>protheusEnvironment==='administradora'?'ADM':protheusEnvironment==='corretora'?'COR':'';
  const invoiceCompanyName=()=>invoiceCompanyCode()==='ADM'?'Administradora':invoiceCompanyCode()==='COR'?'Corretora':'';
  const invoiceCompanyId=()=>invoiceCompanyCode()==='ADM'?'25006061000197':invoiceCompanyCode()==='COR'?'28929873000100':'';
  function invoiceCompanyMismatch(fields){
    const current=invoiceCompanyCode(),other=current==='ADM'?'COR':'ADM';
    if(!current)return 'Ambiente da Positiva não confirmado. Lançamento bloqueado.';
    const id=other==='ADM'?'25006061000197':'28929873000100',name=other==='ADM'?'Administradora':'Corretora';
    const read=k=>[fields?.[k],fields?.suggestions?.[k]?.value];
    if(read('environment').includes(other)||read('recipientCnpj').some(v=>String(v||'').replace(/\D/g,'')===id)||read('recipient').some(v=>new RegExp('positiva.*'+name,'i').test(String(v||''))))return 'Documento identificado como '+name+' ('+other+'). Lançamento bloqueado na '+invoiceCompanyName()+'.';
    return '';
  }
  function invoiceEnvironmentConfirmed() {
    const host=invoiceCompanyCode()==='ADM'?'erp.positiva.com.br':invoiceCompanyCode()==='COR'?'erp-corretora.positiva.com.br':'';
    return !!host && window.location.hostname===host &&
      api.resolveProtheusEnvironment(window.location.hostname, document.body.innerText || '')===protheusEnvironment;
  }
  function callInvoiceNative(action, path, fingerprint, pageIndex) {
    const controller=runningController,signal=controller?.signal,readOnly=['analyze','visual','preview'].includes(action),started=Date.now();
    return new Promise((resolve,reject)=>{
      let settled=false;
      const finish=(error,result)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);if(diagnosticLogger.isActive())diagnosticLogger.log('NF_NATIVE_RESULT','Resultado do helper local.',{action,pageIndex,durationMs:Date.now()-started,ok:!error,error:error?String(error.message||error):null});error?reject(error):resolve(result);};
      const abort=()=>finish(api.makeAbortError());
      try{
        if(action!=='finish'&&signal?.aborted)return abort();
        if(readOnly)signal?.addEventListener('abort',abort,{once:true});
        if(diagnosticLogger.isActive())diagnosticLogger.log('NF_NATIVE_START','Solicitação ao helper local.',{action,pageIndex});
        chrome.runtime.sendMessage({type:'pos-protheus-invoice-cor',environment:protheusEnvironment,action,path,fingerprint,pageIndex,runToken:routineToken(controller)},result=>{
          const err=chrome.runtime.lastError;if(err||!result||result.ok!==true)finish(Error(String(err?.message||result?.error||'Helper de notas indisponível.')));else finish(null,result);
        });
      }catch(e){finish(e);}
    });
  }
  function invoiceModal(titleText, subtitleText) {
    const backdrop = document.createElement('div'); backdrop.id = RUN_OPTIONS_ID; backdrop.setAttribute('data-positiva-invoice-editor','');
    Object.assign(backdrop.style,{position:'fixed',inset:'0',zIndex:'2147483647',background:'rgba(15,27,34,.48)',display:'flex',alignItems:'center',justifyContent:'center',padding:'24px',boxSizing:'border-box'});
    const card = document.createElement('div');
    Object.assign(card.style,{width:'min(530px,92vw)',background:'var(--pos-ui-bg-fff, #fff)',borderRadius:'12px',boxShadow:'0 22px 70px rgba(0,0,0,.32)',padding:'18px',boxSizing:'border-box',fontFamily:'Arial,sans-serif',color:'var(--pos-ui-text-203844, #203844)'});
    card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-label',titleText);
    const title = document.createElement('div');title.textContent=titleText;
    Object.assign(title.style,{fontSize:'17px',fontWeight:'700',color:'var(--pos-ui-text-173847, #173847)',marginBottom:'6px'});
    const subtitle = document.createElement('div');subtitle.textContent=subtitleText;
    Object.assign(subtitle.style,{fontSize:'12px',color:'var(--pos-ui-text-526b76, #526b76)',marginBottom:'14px'});
    card.append(title,subtitle);backdrop.append(card);(backdrop.setAttribute("data-pos-ui-theme-root", ""), document.body.append(backdrop));
    return {backdrop,card,subtitle};
  }
  function invoiceButton(label, primary) {
    const button=document.createElement('button');button.type='button';button.textContent=label;
    Object.assign(button.style,{minWidth:'86px',height:'36px',padding:'0 14px',borderRadius:'8px',fontFamily:'Arial,sans-serif',fontSize:'12px',fontWeight:'700',cursor:'pointer',border:primary?'1px solid var(--pos-ui-border-0079b8, #0079b8)':'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',background:primary?'#0079b8':'var(--pos-ui-bg-fff, #fff)',color:primary?'#fff':'var(--pos-ui-text-304650, #304650)'});
    return button;
  }
  function invoiceButtonEnabled(button, enabled) {button.disabled=!enabled;button.style.opacity=enabled?'1':'.45';button.style.cursor=enabled?'pointer':'not-allowed';}
  const INVOICE_SIMPLE_CONFIRMATIONS=Object.freeze(['purchaseReview','entryReview','chooseOrder','purchaseMissing','entryMissing']);
  const INVOICE_CRITICAL_CONFIRMATIONS=Object.freeze(['purchaseDuplicate','entryDuplicate','purchaseApproval','initialReview']);
  function invoiceConfirmationPolicy(raw={},express=false){
    if(express===true)return Object.freeze({all:false,simple:true,...Object.fromEntries(INVOICE_SIMPLE_CONFIRMATIONS.map(k=>[k,true])),...Object.fromEntries(INVOICE_CRITICAL_CONFIRMATIONS.map(k=>[k,k!=='purchaseApproval']))});
    const all=raw.all===true,simple=all||raw.simple!==false;
    return Object.freeze({all,simple,...Object.fromEntries(INVOICE_SIMPLE_CONFIRMATIONS.map(k=>[k,all||simple||raw[k]===true])),...Object.fromEntries(INVOICE_CRITICAL_CONFIRMATIONS.map(k=>[k,all||raw[k]===true]))});
  }
  function invoiceConfirmationControls(card,onChange){
    const box=document.createElement('fieldset');box.style.cssText='border:1px solid var(--pos-ui-border-d8e1e6, #d8e1e6);border-radius:9px;padding:10px 12px;margin:0 0 14px;min-width:0;background:var(--pos-ui-bg-f8fbfd, #f8fbfd)';
    const legend=document.createElement('legend');legend.textContent='Confirmações da rotina';legend.style.cssText='font-size:13px;font-weight:700;color:var(--pos-ui-text-203844, #203844)';box.append(legend);card.append(box);
    const controls={},labels={},individual={};let express=false;
    function checkbox(key,text,checked,indent=false){const label=document.createElement('label');label.style.cssText='display:flex;align-items:flex-start;gap:7px;font-size:12px;line-height:1.45;margin:5px 0;padding-left:'+(indent?'16px':'0');const input=document.createElement('input');input.type='checkbox';input.checked=checked;input.setAttribute('aria-label',text);input.style.cssText='margin:2px 0 0;flex:none;accent-color:var(--pos-ui-text-0079b8, #0079b8)';label.append(input,document.createTextNode(text));box.append(label);controls[key]=input;labels[key]=label;input.addEventListener('change',()=>{if(!input.disabled)individual[key]=input.checked;sync();});individual[key]=checked;return label;}
    checkbox('all','Pular TODAS as confirmações (risco elevado)',false).style.fontWeight='700';
    checkbox('simple','Pular todas as confirmações banais',true).style.fontWeight='700';
    checkbox('purchaseReview','Conferência final do pedido de compra',false,true);
    checkbox('entryReview','Conferência final do documento de entrada',false,true);
    checkbox('chooseOrder','Escolha entre pedidos de compra iguais',false,true);
    checkbox('purchaseMissing','Incluir pedido quando nenhum correspondente for encontrado',false,true);
    checkbox('entryMissing','Incluir documento quando nenhum correspondente for encontrado',false,true);
    const divider=document.createElement('div');divider.style.cssText='border-top:1px solid var(--pos-ui-border-d8e1e6, #d8e1e6);margin:9px 0 7px';divider.textContent='Confirmações importantes — marque para autorizar automaticamente';divider.style.fontSize='11px';divider.style.color='var(--pos-ui-text-986014, #986014)';box.append(divider);
    checkbox('purchaseDuplicate','Duplicidade de pedido de compra (criar outro)',false,true);
    checkbox('entryDuplicate','Duplicidade de documento de entrada (gerar outro número)',false,true);
    checkbox('purchaseApproval','Continuar sem perguntar se o pedido foi aprovado',false,true);
    checkbox('initialReview','Pular conferência inicial dos dados da nota',false,true);
    const dueLabel=document.createElement('label');dueLabel.style.cssText='display:none;align-items:center;gap:8px;font-size:12px;margin:10px 0 4px';dueLabel.append(document.createTextNode('Vencimento obrigatório: '));const due=document.createElement('input');due.type='date';due.setAttribute('aria-label','Vencimento para análise automática');due.style.cssText='padding:5px;border:1px solid var(--pos-ui-border-bfcfd7, #bfcfd7);border-radius:5px';dueLabel.append(due);box.append(dueLabel);
    const warning=document.createElement('div');warning.style.cssText='font-size:11px;color:var(--pos-ui-text-986014, #986014);margin-top:8px;line-height:1.4';box.append(warning);
    function dueDate(){return /^\d{4}-\d{2}-\d{2}$/.test(due.value)?invoiceReviewDate(due.value.split('-').reverse().join('/')):null;}
    function read(){return invoiceConfirmationPolicy(individual,express);}
    function sync(){const policy=read();for(const [key,input] of Object.entries(controls)){input.disabled=express||(key!=='all'&&(policy.all||(INVOICE_SIMPLE_CONFIRMATIONS.includes(key)&&policy.simple)));input.checked=policy[key];labels[key].style.color=input.disabled?'var(--pos-ui-text-89969c, #89969c)':key==='all'?'var(--pos-ui-text-986014, #986014)':'var(--pos-ui-text-203844, #203844)';labels[key].style.cursor=input.disabled?'default':'pointer';}dueLabel.style.display=policy.initialReview?'flex':'none';due.required=policy.initialReview;warning.textContent=express?'Express: sem consultas prévias de duplicidade. A aprovação do pedido continua obrigatória. Informe o vencimento; dados faltantes exigem conferência.':policy.all?'Modo automático: autoriza duplicidades e inclusões; não aprova pedidos no ERP. Dados faltantes ou falhas de validação interrompem a rotina.':policy.initialReview?'Sem conferência inicial: informe o vencimento. Dados obrigatórios ausentes interrompem a rotina.':'As opções dispensam a confirmação humana, não as validações do Protheus.';onChange?.();}
    due.addEventListener('input',()=>onChange?.());due.addEventListener('change',()=>onChange?.());
    // Inicialização sem chamar o callback antes de a tela terminar de montar.
    return {read,dueDate,sync,setExpress(value){express=value===true;for(const k of Object.keys(individual))individual[k]=k==='simple';sync();},valid:()=>!read().initialReview||!!dueDate()};
  }
  async function showInvoiceCorOptions() {
    let initial=200;
    try { const stored=await chrome.storage.local.get(INVOICE_DELAY_KEY);initial=api.normalizeSoomarStepDelayMs(stored[INVOICE_DELAY_KEY]??200); } catch(_){}
    if(document.getElementById(RUN_OPTIONS_ID))return null;
    return new Promise(resolve=>{
      const {backdrop,card}=invoiceModal('Lançamento de Notas','Configure a execução e selecione um ou mais PDFs (até 20).');
      Object.assign(card.style,{width:'min(660px,92vw)',maxHeight:'calc(100vh - 48px)',overflowY:'auto'});
      const delayBox=document.createElement('div');Object.assign(delayBox.style,{padding:'12px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'10px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)',marginBottom:'14px'});
      const header=document.createElement('div');Object.assign(header.style,{display:'flex',justifyContent:'space-between',fontSize:'13px',fontWeight:'700',marginBottom:'8px'});
      const label=document.createElement('span');label.textContent='Intervalo entre ações';
      const value=document.createElement('span');value.style.color='var(--pos-ui-text-0079b8, #0079b8)';value.textContent=initial+' ms';header.append(label,value);
      const slider=document.createElement('input');slider.type='range';slider.min='100';slider.max='1000';slider.step='100';slider.value=String(initial);slider.setAttribute('aria-label','Intervalo entre ações');Object.assign(slider.style,{width:'100%',accentColor:'var(--pos-ui-accent-0079b8, #0079b8)'});
      slider.addEventListener('input',()=>{value.textContent=slider.value+' ms';});delayBox.append(header,slider);card.append(delayBox);
      const confirmations=invoiceConfirmationControls(card,()=>refreshStart());
      const expressLabel=document.createElement('label');Object.assign(expressLabel.style,{display:'flex',alignItems:'center',gap:'8px',fontSize:'12px',fontWeight:'700',color:'var(--pos-ui-text-203844, #203844)',margin:'0 0 8px',cursor:'pointer'});
      const express=document.createElement('input');express.type='checkbox';express.setAttribute('aria-label','Express');expressLabel.append(express,document.createTextNode('Express'));expressLabel.title='Inclui sem consultar duplicidades; use somente se tiver certeza de que os lançamentos não existem.';card.append(expressLabel);express.addEventListener('change',()=>confirmations.setExpress(express.checked));
      const skipLabel=document.createElement('label');Object.assign(skipLabel.style,{display:'flex',alignItems:'center',gap:'8px',fontSize:'12px',color:'var(--pos-ui-text-203844, #203844)',margin:'0 0 14px',cursor:'pointer'});
      const skipPurchase=document.createElement('input');skipPurchase.type='checkbox';skipPurchase.checked=false;skipPurchase.setAttribute('aria-label','Pular pedido de compra');skipLabel.append(skipPurchase,document.createTextNode('Pular pedido de compra'));card.append(skipLabel);
      const fileLabel=document.createElement('label');fileLabel.textContent='Arquivo da nota ou recibo';Object.assign(fileLabel.style,{fontSize:'13px',fontWeight:'700',display:'block',marginBottom:'7px'});card.append(fileLabel);
      const row=document.createElement('div');Object.assign(row.style,{display:'flex',gap:'8px',alignItems:'center'});
      const pathBox=document.createElement('input');pathBox.type='text';pathBox.readOnly=true;pathBox.placeholder='Selecione um ou mais PDFs';pathBox.setAttribute('aria-label','Caminho do arquivo PDF');Object.assign(pathBox.style,{flex:'1',minWidth:'0',height:'34px',boxSizing:'border-box',border:'1px solid var(--pos-ui-border-cbd6dc, #cbd6dc)',borderRadius:'7px',padding:'0 9px',fontSize:'12px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)',color:'var(--pos-ui-text-203844, #203844)'});
      const choose=invoiceButton('Selecionar…',false);row.append(pathBox,choose);card.append(row);
      const fileName=document.createElement('div');Object.assign(fileName.style,{fontSize:'10px',color:'var(--pos-ui-text-21834a, #21834a)',marginTop:'5px',minHeight:'13px',overflowWrap:'anywhere'});fileName.setAttribute('aria-live','polite');card.append(fileName);
      const errorText=document.createElement('div');Object.assign(errorText.style,{fontSize:'11px',color:'var(--pos-ui-text-b32929, #b32929)',marginTop:'4px',overflowWrap:'anywhere'});card.append(errorText);
      const controls=document.createElement('div');Object.assign(controls.style,{display:'flex',justifyContent:'flex-end',gap:'8px',marginTop:'16px'});
      const cancel=invoiceButton('Cancelar',false), start=invoiceButton('Iniciar',true);invoiceButtonEnabled(start,false);const settings=invoiceButton('Configurações',false);settings.style.marginRight='auto';settings.onclick=()=>{if(!document.getElementById('positiva-invoice-supplier-settings'))showInvoiceSupplierSettings().catch(e=>{errorText.textContent=String(e.message||e);});};controls.append(settings,cancel,start);card.append(controls);
      let selection=null, finished=false, choosing=false;
      function refreshStart(){invoiceButtonEnabled(start,!finished&&!choosing&&!!selection&&(selection.files?.length>1||confirmations.valid()));}
      confirmations.sync();
      const finish=result=>{if(finished)return;finished=true;backdrop.remove();resolve(result);};
      choose.addEventListener('click',async()=>{
        if(choosing||finished)return;choosing=true;invoiceButtonEnabled(choose,false);invoiceButtonEnabled(start,false);errorText.textContent='';
        try {
          const result=await callInvoiceNative('select');if(finished)return;
          if(!result.cancelled&&result.path&&result.fileName){const files=Array.isArray(result.files)?result.files:[result];selection={path:String(result.path),fileName:String(result.fileName),files:files.map(f=>({path:String(f.path),fileName:String(f.fileName)}))};pathBox.value=files.length===1?selection.path:files.length+' PDFs selecionados';pathBox.title=files.map(f=>f.path).join('\n');fileName.textContent=files.map(f=>f.fileName).join(' · ')+(files.length>1?' — conferência e vencimento individuais obrigatórios.':'');}
        }catch(e){if(!finished){selection=null;pathBox.value='';fileName.textContent='';errorText.textContent=String(e.message||e);}}
        finally{choosing=false;if(!finished){invoiceButtonEnabled(choose,true);refreshStart();}}
      });
      start.addEventListener('click',()=>{if(finished||choosing||!selection||(!(selection.files?.length>1)&&!confirmations.valid()))return;const stepDelayMs=api.normalizeSoomarStepDelayMs(slider.value);try{chrome.storage.local.set({[INVOICE_DELAY_KEY]:stepDelayMs});}catch(_){}finish({...selection,stepDelayMs,express:express.checked,skipPurchase:skipPurchase.checked,confirmations:confirmations.read(),automaticDueDate:confirmations.dueDate()});});
      cancel.addEventListener('click',()=>finish(null));backdrop.addEventListener('click',e=>{if(e.target===backdrop&&!choosing)finish(null);});
    });
  }
  // Conferência NF: sem comandos de gravação, e sem depender de iframe/file:// ou de CSP do ERP.
  function invoiceReviewMoney(text) {
    const t=String(text||'').replace(/^\s*R\s*\$\s*/i,'').trim();
    if(!/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$|^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$|^\d+$/.test(t))return null;
    const i=Math.max(t.lastIndexOf(','),t.lastIndexOf('.'));
    const n=i<0?Number(t)*100:Number(t.slice(0,i).replace(/\D/g,''))*100+Number(t.slice(i+1));
    return Number.isSafeInteger(n)&&n>0?n:null;
  }
  function invoiceReviewDate(text) {
    const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text||'').trim());if(!m)return null;
    const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return +m[3]>=1900&&d.getUTCFullYear()===+m[3]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[1]?m[0]:null;
  }
  // Mantém a emissão original na conferência e no aprendizado visual. Apenas
  // a data operacional do lançamento pode ser antecipada dentro da competência.
  function invoiceIssueDatePolicy(issueValue,dueValue){
    const originalIssueDate=invoiceReviewDate(issueValue),dueDate=invoiceReviewDate(dueValue);
    if(!originalIssueDate||!dueDate)return {originalIssueDate,dueDate,issueDate:originalIssueDate,adjusted:false,error:''};
    const order=d=>d.slice(6)+d.slice(3,5)+d.slice(0,2);
    if(order(dueDate)>=order(originalIssueDate))return {originalIssueDate,dueDate,issueDate:originalIssueDate,adjusted:false,error:''};
    if(dueDate.slice(3)!==originalIssueDate.slice(3))return {originalIssueDate,dueDate,issueDate:originalIssueDate,adjusted:false,error:'Vencimento anterior à emissão só é permitido no mesmo mês e ano.'};
    return {originalIssueDate,dueDate,issueDate:dueDate,adjusted:true,error:''};
  }
  function invoiceOperationalDates(fields){
    const policy=invoiceIssueDatePolicy(fields.issueDate,fields.dueDate);
    if(!policy.originalIssueDate||!policy.dueDate||policy.error)throw Error('NF: '+(policy.error||'Datas de emissão ou vencimento inválidas.'));
    return {...fields,originalIssueDate:policy.originalIssueDate,issueDate:policy.issueDate,dueDate:policy.dueDate,issueDateAdjusted:policy.adjusted};
  }
  // Máscara visual de vencimento: as barras nunca contam como dígitos editáveis.
  function bindInvoiceDueDateMask(input) {
    const digitsOf=value=>String(value||'').replace(/\D/g,'');
    const format=digits=>[digits.slice(0,2),digits.slice(2,4),digits.slice(4,8)].filter(Boolean).join('/');
    const caretAt=(value,count)=>{if(count<=0)return 0;let seen=0;for(let i=0;i<value.length;i++)if(/\d/.test(value[i])&&++seen===count)return i+1;return value.length;};
    function normalize(){
      const raw=input.value,start=input.selectionStart??raw.length,end=input.selectionEnd??start;
      const formatted=format(digitsOf(raw).slice(0,8));
      if(raw===formatted)return;
      input.value=formatted;
      input.setSelectionRange(caretAt(formatted,digitsOf(raw.slice(0,start)).length),caretAt(formatted,digitsOf(raw.slice(0,end)).length));
    }
    input.inputMode='numeric';
    input.addEventListener('beforeinput',event=>{
      const backward=event.inputType==='deleteContentBackward',forward=event.inputType==='deleteContentForward';
      if(!event.cancelable||(!backward&&!forward))return;
      const raw=input.value,start=input.selectionStart,end=input.selectionEnd;
      if(start==null||end==null||start!==end)return;
      // Ao apagar junto a uma barra, remova o dígito vizinho em vez da barra.
      if(backward?raw[start-1]!=='/':raw[start]!=='/')return;
      const digits=digitsOf(raw),offset=digitsOf(raw.slice(0,start)).length,index=backward?offset-1:offset;
      if(index<0||index>=digits.length)return;
      event.preventDefault();
      input.value=format(digits.slice(0,index)+digits.slice(index+1));
      const pos=caretAt(input.value,index);input.setSelectionRange(pos,pos);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    input.addEventListener('input',normalize);
  }
  // O identificador é texto, não número: preserva zeros e não corta documentos longos.
  function invoiceReviewNumber(value) {
    const digits=String(value??'').replace(/\D/g,'');
    return digits?digits.padStart(9,'0'):'';
  }
  function invoiceReceiptNumber(date) {
    const valid=invoiceReviewDate(date);return valid?valid.slice(6)+valid.slice(3,5)+valid.slice(0,2):'';
  }
  function invoiceNameIsLabel(v){return api.invoicePartyHeadingOnly(v);}
  function invoiceReviewValidate(values,sourceFields) {
    const errors={};const cnpj=v=>String(v||'').replace(/[.\/\-\s]/g,'');
    if(values.species==='REC'){if(!invoiceReceiptNumber(values.issueDate)||values.number!==invoiceReceiptNumber(values.issueDate))errors.number='REC: número deve corresponder à emissão (AAAAMMDD).';}
    else if(!/^\d{9}$/.test(values.number||''))errors.number=String(values.number||'').length>9?'Número acima de 9 dígitos — confira, sem cortar automaticamente.':'Informe o número do documento (9 dígitos).';
    for(const k of ['issuer','recipient'])if(invoiceNameIsLabel(values[k])||!/\p{L}{2}/u.test(values[k]||'')||String(values[k]).trim().length<3)errors[k]='Informe o nome completo.';
    for(const k of ['issuerCnpj','recipientCnpj'])if(!/^\d{14}$/.test(cnpj(values[k]))||/^(\d)\1+$/.test(cnpj(values[k])))errors[k]='Informe um CNPJ com 14 dígitos.';
    if(!errors.issuerCnpj&&!errors.recipientCnpj&&cnpj(values.issuerCnpj)===cnpj(values.recipientCnpj))errors.issuerCnpj='Emitente e tomador não podem ter o mesmo CNPJ.';
    if(!invoiceSpeciesValid(values.species))errors.species='Selecione REC ou NFS.';
    if(!/^[A-Z0-9]{1,3}$/.test(String(values.series||'').trim().toUpperCase()))errors.series='Informe a série (1 a 3 letras ou dígitos).';
    if(!invoiceEntryTypeValid(values.entryType))errors.entryType='Informe Tipo Entrada com 3 dígitos.';
    if(!invoiceNatureValid(values.nature))errors.nature='Informe o código da Natureza.';
    if(values.paymentType&&!invoicePaymentTypeValid(values.paymentType))errors.paymentType='Tipo de pagamento inválido.';
    const datePolicy=invoiceIssueDatePolicy(values.issueDate,values.dueDate);
    if(!datePolicy.dueDate)errors.dueDate='Informe manualmente o vencimento (DD/MM/AAAA).';
    else if(datePolicy.error)errors.dueDate=datePolicy.error;
    else if(datePolicy.adjusted&&sourceFields?.competenceDate===values.issueDate)errors.dueDate='Vencimento anterior à competência. Confira as datas antes de continuar.';
    if(!invoiceCompanyCode()||values.environment!==invoiceCompanyCode())errors.environment='Selecione a empresa do ambiente atual: '+invoiceCompanyName()+'.';
    if(!errors.recipientCnpj&&cnpj(values.recipientCnpj)!==invoiceCompanyId())errors.recipientCnpj='O CNPJ do tomador deve ser o da '+invoiceCompanyName()+'.';
    const companyMismatch=invoiceCompanyMismatch(values);if(companyMismatch)errors.environment=companyMismatch;
    const netCents=invoiceReviewMoney(values.netCents),issueDate=invoiceReviewDate(values.issueDate);
    if(netCents==null)errors.netCents='Informe um valor positivo, ex.: 1.234,56.';
    if(!issueDate)errors.issueDate='Informe uma data válida (DD/MM/AAAA).';
    return {errors,valid:!Object.keys(errors).length,datePolicy,fields:{...values,dueDate:datePolicy.dueDate,series:String(values.series||'').trim().toUpperCase(),issuerCnpj:cnpj(values.issuerCnpj),recipientCnpj:cnpj(values.recipientCnpj),netCents,issueDate}};
  }
  function invoiceReviewMatches(sources,key,value) {
    const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const digits=s=>String(s||'').replace(/\D/g,'');
    if(key==='environment'){key='recipientCnpj';value=value==='COR'?'28929873000100':value==='ADM'?'25006061000197':'';}
    if(['entryType','nature','dueDate'].includes(key)||!String(value||'').trim())return [];
    const match=text=>{
      if(key==='netCents'||key==='grossCents'){const n=invoiceReviewMoney(value);return n!=null&&[...text.matchAll(/(?:R\s*\$\s*)?(?<!\d)\d+(?:[.,]\d{3})*[.,]\d{2}(?!\d)/g)].some(m=>invoiceReviewMoney(m[0])===n);}
      if(key==='issueDate')return [...text.matchAll(/(?<!\d)\d{2}[\/-]\d{2}[\/-]\d{4}(?!\d)/g)].some(m=>m[0].replace(/-/g,'/')===value);
      if(key.endsWith('Cnpj'))return [...text.matchAll(/(?<!\d)\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}(?!\d)/g)].some(m=>digits(m[0])===digits(value));
      if(key==='number'){
        const n=invoiceReviewNumber(value);
        if(!/^\d{9}$/.test(n))return false;
        // Compara o identificador original, inclusive separadores, ao número de 9 dígitos.
        return [...text.matchAll(/(?<![\p{L}\d])\d+(?:\s*[-/.]\s*\d+)*(?![\p{L}\d])/gu)].some(m=>invoiceReviewNumber(m[0])===n);
      }
      const v=fold(value);return v.length>=3&&(' '+fold(text)+' ').includes(' '+v+' ');
    };
    const anchors={number:/numero da (?:nota|nfs e)|nota de servico|recibo|nfs e numero/,issueDate:/competencia|data (?:e hora )?(?:de |da )?emissao/,grossCents:/valor bruto|total bruto|comissao bruta|valor total do servico|valor total da nota|valor total|^total$/,netCents:/valor liquido|valor total cobrado|total a pagar|^total$|valor total do servico/,issuer:/prestador|emitente|fornecedor/,issuerCnpj:/prestador|emitente|fornecedor/,recipient:/tomador|cliente|destinatario|adquirente/,recipientCnpj:/tomador|cliente|destinatario|adquirente/};
    const all=[];
    for(const source of sources.filter(Boolean))for(const page of source.pages||[]){
      const runs=(page.layout||[]).filter(r=>Array.isArray(r)&&r.length>=4&&r.slice(0,3).every(Number.isFinite)&&r[2]>r[0]&&typeof r[3]==='string').sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
      const normalizedRuns=new Map(runs.map(r=>[r,fold(r[3])]));
      const heading=t=>/^(?:prestador(?: de servicos?)?|emitente|fornecedor|contratado|beneficiario)\b/.test(t)?'issuer':/^(?:tomador(?: de servicos?)?|cliente|destinatario|adquirente|contratante)\b/.test(t)?'recipient':/^(?:intermediario|discriminacao|servico prestado|pagamento|tributacao|valor total|servicos)$/.test(t)?'other':null;
      const roleField=['issuer','issuerCnpj','recipient','recipientCnpj'].includes(key);
      const headings=roleField?runs.map(r=>({r,role:heading(normalizedRuns.get(r))})).filter(a=>a.role):[];
      const add=group=>{
        const r=group[0],joined=group.map(x=>x[3]).join(' ');if(!match(joined))return;
        // Pontua o rótulo correspondente, inclusive totais alinhados à direita da mesma linha.
        const strength=label=>{
          if(!anchors[key]?.test(label))return 0;
          if(key==='issueDate')return /\bdps\b|\brps\b/.test(label)?1:/nfs e|nota/.test(label)?12:10;
          if(key==='grossCents')return /bruto|bruta/.test(label)?14:8;
          if(key==='netCents')return /valor liquido/.test(label)?(/ibs|cbs/.test(label)?7:12):/valor total cobrado|total a pagar|^total$/.test(label)?10:5;
          return 8;
        };
        let score=strength(fold(joined))*2;
        for(const a of runs){const rank=strength(normalizedRuns.get(a));if(!rank)continue;const dy=a[1]-r[1];
          if(dy>=-3&&dy<=28&&a[0]<=r[2]+12&&a[2]>=r[0]-30)score=Math.max(score,rank+(dy<3?2:0));
          else if(['netCents','grossCents'].includes(key)&&Math.abs(dy)<=2.5&&a[2]<r[0]&&r[0]-a[2]<=350){
            // Tabela com múltiplas colunas: valor total só se o rótulo não tiver outro valor monetário mais próximo.
            const between=runs.some(q=>q!==r&&q!==a&&Math.abs(q[1]-a[1])<=2.5&&q[0]>=a[2]&&q[2]<=r[0]&&/\d+[.,]\d{2}(?!\d)/.test(q[3]));
            if(!between)score=Math.max(score,rank);
          }
        }
        if(['issuer','issuerCnpj','recipient','recipientCnpj'].includes(key)){
          const role=key.startsWith('issuer')?'issuer':'recipient';
          let section=null;
          for(const a of headings){if(a.r[1]<r[1]-2)continue;if(!section||a.r[1]<section.r[1])section=a;}
          if(section&&section.r[1]-r[1]<200&&section.role===role)score+=5;
          if(key.endsWith('Cnpj')&&/cnpj|cpf/.test(fold(joined)))score+=3;
          if(/pix|pagamento|dados bancarios/.test(fold(joined)))score-=12;
        }
        if(page.index===0)score+=2;
        all.push({page:page.index,method:page.method,runs:group,score});
      };
      for(let i=0;i<runs.length;i++){
        const r=runs[i];if(match(r[3]))add([r]);
        else if(['issuer','recipient'].includes(key)){
          let group=[r];for(let j=i+1;j<Math.min(i+5,runs.length);j++){const q=runs[j],prev=group[group.length-1];if(prev[1]-q[1]>20||q[0]<r[0]-20||q[0]>Math.max(prev[2]+12,r[0]+40))break;group.push(q);if(match(group.map(x=>x[3]).join(' '))){add(group.slice());break;}}
        }
      }
    }
    if(!all.length)return [];
    // Se o texto nativo contém o valor, prefere sua geometria. OCR é alternativa.
    const native=all.filter(m=>m.method==='text'),pool=native.length?native:all;
    const best=Math.max(...pool.map(m=>m.score));return pool.filter(m=>m.score===best).slice(0,24);
  }
  function invoiceReviewRect(run,method,preview) {
    const [l,y,r,,bottom,top]=run;const b=Number.isFinite(bottom)?bottom:y-3,t=Number.isFinite(top)?top:y+9;
    let points;
    if(method==='ocr')points=[[l,b],[l,t],[r,b],[r,t]].map(([x,z])=>[x/preview.pageWidth,1-z/preview.pageHeight]);
    else{const m=preview.transform;if(!Array.isArray(m)||m.length!==6||!m.every(Number.isFinite))return null;points=[[l,b],[l,t],[r,b],[r,t]].map(([x,z])=>[m[0]+m[2]*x+m[4]*z,m[1]+m[3]*x+m[5]*z]);}
    const x=Math.max(0,Math.min(...points.map(p=>p[0]))-.002),Y=Math.max(0,Math.min(...points.map(p=>p[1]))-.002),right=Math.min(1,Math.max(...points.map(p=>p[0]))+.002),bottomY=Math.min(1,Math.max(...points.map(p=>p[1]))+.002);
    return right>x&&bottomY>Y?{x,y:Y,w:right-x,h:bottomY-Y}:null;
  }
  // Moldes visuais locais: guardam apenas geometria, rótulos e identidade fixa.
  // Nunca guardam número, data, valor, vencimento, boleto ou imagem da nota anterior.
  const INVOICE_TEMPLATE_PREFIX='invoiceCorVisualTemplatesV1:';
  const INVOICE_TEMPLATE_KEYS=['issuer','issuerCnpj','recipient','recipientCnpj','number','issueDate','netCents','grossCents'];
  const INVOICE_TEMPLATE_PARTIES=INVOICE_TEMPLATE_KEYS.slice(0,4);
  const INVOICE_TEMPLATE_ANCHORS={
    number:/\b(?:numero (?:da |do |de )?(?:nfs e|nf e|nota fiscal|nota|recibo)|nfs e numero|numero do documento)\b/,
    issueDate:/\b(?:data (?:e hora )?(?:da |de )?emissao(?: da nfs e| da nota fiscal)?|emitido em|emissao)\b/,
    netCents:/\b(?:valor liquido(?: da nfs e| da nota fiscal| do servico| da nota)?|total liquido)\b/,
    grossCents:/\b(?:valor bruto|total bruto|comissao bruta|valor total do servico|valor total da nota(?: fiscal)?|valor total da nfs e)\b/
  };
  const invoiceTemplateCanon=(k,v)=>k==='number'?invoiceReviewNumber(v):k.endsWith('Cnpj')?invoiceSupplierCnpj(v):['issuer','recipient'].includes(k)?invoiceSupplierFold(v):k.endsWith('Cents')?Number(v):String(v||'').replace(/-/g,'/');
  const invoiceTemplateDigits=s=>String(s||'').replace(/\D/g,'');
  const invoiceTemplateFold=s=>invoiceSupplierFold(s).toLowerCase();
  function invoiceTemplateToken(key,text){
    const s=String(text||'').trim();if(!s)return null;
    if(key.endsWith('Cnpj')){const a=[...s.matchAll(/(?<!\d)\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}(?!\d)/g)].map(m=>invoiceSupplierCnpj(m[0])).filter(Boolean);return a.length===1?a[0]:null;}
    if(key==='issueDate'){const a=[...s.matchAll(/(?<!\d)\d{2}[/-]\d{2}[/-]\d{4}(?!\d)/g)].map(m=>invoiceReviewDate(m[0].replace(/-/g,'/'))).filter(Boolean);return a.length===1?a[0]:null;}
    if(key==='number'){
      // Retira somente rótulo explícito; não interpreta datas, CNPJ ou série como número.
      const n=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/nfs\s*-\s*e/g,'nfs e').replace(/nf\s*-\s*e/g,'nf e').replace(INVOICE_TEMPLATE_ANCHORS.number,'').replace(/^numero\s*[:#º°.-]?\s*/, '').replace(/^[\s:#º°.-]+|[\s:]+$/g,'');
      return /^\d{1,9}$/.test(n)&&+n>0?invoiceReviewNumber(n):null;
    }
    if(key.endsWith('Cents')){
      const normalized=invoiceTemplateFold(s),hasLabel=INVOICE_TEMPLATE_ANCHORS[key].test(normalized)||(key==='netCents'&&/^total a pagar\b/.test(normalized));
      const a=[...s.matchAll(/(?:R\s*\$\s*)?(?<!\d)(?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2}(?!\d)/g)];
      if(a.length!==1||(!hasLabel&&!/^\s*(?:R\s*\$\s*)?[\d.,]+\s*$/i.test(s)))return null;
      return invoiceReviewMoney(a[0][0]);
    }
    return null;
  }
  function invoiceTemplateRectValid(r){return !!r&&['x','y','w','h'].every(k=>Number.isFinite(r[k]))&&r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1.001&&r.y+r.h<=1.001;}
  function invoiceTemplateUnion(rects){if(!rects.length||rects.some(r=>!invoiceTemplateRectValid(r)))return null;const x=Math.min(...rects.map(r=>r.x)),y=Math.min(...rects.map(r=>r.y)),r=Math.max(...rects.map(q=>q.x+q.w)),b=Math.max(...rects.map(q=>q.y+q.h));return {x,y,w:r-x,h:b-y};}
  function invoiceTemplateNear(a,b,x=.035,y=.008){return invoiceTemplateRectValid(a)&&invoiceTemplateRectValid(b)&&Math.abs(a.y+a.h/2-b.y-b.h/2)<=y&&(Math.abs(a.x-b.x)<=x||Math.abs(a.x+a.w-b.x-b.w)<=x);}
  function invoiceTemplateAnchorNear(a,b){const dy=b.y+b.h/2-a.y-a.h/2;return dy>=-.012&&dy<=.037&&a.x<=b.x+b.w+.025&&b.x-a.x-a.w<=.36;}
  function invoiceTemplatePageRuns(sources,index,preview,method){
    const page=sources.map(s=>s.pages?.[index]).find(p=>p?.method===method&&p.layout?.length);if(!page)return [];
    return page.layout.filter(r=>Array.isArray(r)&&r.length>=4&&r.slice(0,3).every(Number.isFinite)&&r[2]>r[0]&&typeof r[3]==='string').map(run=>({run,text:run[3],rect:invoiceReviewRect(run,method,preview)})).filter(r=>invoiceTemplateRectValid(r.rect));
  }
  // Rótulos simples só valem dentro de um bloco documental reconhecível.
  // A posição é proporcional à página; totais alinhados à direita podem estar longe do rótulo.
  function invoiceTemplateAnchorLabel(key,text){
    const t=invoiceTemplateFold(text),explicit=t.match(INVOICE_TEMPLATE_ANCHORS[key])?.[0];
    if(explicit)return explicit;
    if(key==='number'&&/^numero(?: \d{1,9})?$/.test(t))return 'numero';
    if(key==='issueDate'&&/^data(?: \d{2} \d{2} \d{4})?$/.test(t))return 'data';
    if(key==='netCents'&&/^total a pagar(?: |$)/.test(t))return 'total a pagar';
    return null;
  }
  function invoiceTemplateAnchorFits(key,a,rect,runs){
    const label=a.label,dy=rect.y+rect.h/2-a.rect.y-a.rect.h/2;
    const simple=label==='numero'||label==='data';
    if(simple){
      const heading=runs.filter(q=>/^recibo de (?:locacao|prestacao|servicos?|pagamento)\b/.test(invoiceTemplateFold(q.text))&&q.rect.y<a.rect.y&&a.rect.y-q.rect.y<=.16);
      if(heading.length!==1)return false;
      // Não confundir a data do documento com vencimento ou outra coluna da mesma linha.
      if(Math.abs(dy)>.008||rect.x<a.rect.x-.005||rect.x-a.rect.x>.36)return false;
    }else if(label==='total a pagar'){
      if(Math.abs(dy)>.008||rect.x<a.rect.x-.005||rect.x-a.rect.x>.90)return false;
    }else if(!invoiceTemplateAnchorNear(a.rect,rect))return false;
    if(key==='issueDate'&&/\b(?:dps|rps|vencimento|competencia)\b/.test(invoiceTemplateFold(a.text)))return false;
    // Na mesma linha, não atravessar outro campo de mesmo tipo nem rótulo de vencimento.
    if(Math.abs(dy)<=.008&&runs.some(q=>q!==a&&q.rect.x>=a.rect.x+a.rect.w-.003&&q.rect.x+q.rect.w<=rect.x+.003&&Math.abs(q.rect.y+q.rect.h/2-a.rect.y-a.rect.h/2)<=.008&&
      (invoiceTemplateToken(key,q.text)!=null||(key==='issueDate'&&/\b(?:vencimento|competencia|dps|rps)\b/.test(invoiceTemplateFold(q.text))))))return false;
    return true;
  }
  function invoiceTemplateAnchor(key,rect,runs){
    if(!INVOICE_TEMPLATE_ANCHORS[key])return null;
    const a=runs.map(r=>({...r,label:invoiceTemplateAnchorLabel(key,r.text)})).filter(r=>r.label&&invoiceTemplateAnchorFits(key,r,rect,runs));
    a.sort((p,q)=>(Math.abs(p.rect.y-rect.y)*4+Math.abs(p.rect.x-rect.x))-(Math.abs(q.rect.y-rect.y)*4+Math.abs(q.rect.x-rect.x)));
    return a.length?{label:a[0].label,rect:a[0].rect}:null;
  }
  // Compartilha a imagem/transformação com o visualizador; arquivo sempre verificado pelo fingerprint.
  function invoiceTemplatePreviewLoader(raw,options,check){
    const dataCache=new Map(),pending=new Map();
    return async index=>{if(dataCache.has(index))return dataCache.get(index);if(pending.has(index))return pending.get(index);
      const work=(async()=>{const d=await callInvoiceNative('preview',options.path,raw.fingerprint,index);check();if(d.fingerprint!==raw.fingerprint||d.index!==index||!Number.isInteger(d.width)||!Number.isInteger(d.height)||d.width<1||d.height<1||d.width>1800||d.height>1800||!(d.pageWidth>0&&d.pageHeight>0)||typeof d.jpeg!=='string'||d.jpeg.length>740000)throw Error('Página do molde inválida.');dataCache.set(index,d);while(dataCache.size>3)dataCache.delete(dataCache.keys().next().value);return d;})();pending.set(index,work);try{return await work;}finally{pending.delete(index);}};
  }
  async function invoiceTemplateEvidence(sources,key,value,previewFor,check){
    if(!INVOICE_TEMPLATE_ANCHORS[key]){
      const hits=invoiceReviewMatches(sources,key,value),unique=new Map(hits.map(h=>[JSON.stringify([h.page,h.method,h.runs]),h]));
      if(unique.size!==1)return null;
      const h=[...unique.values()][0],preview=await previewFor(h.page);check();const rect=invoiceTemplateUnion(h.runs.map(r=>invoiceReviewRect(r,h.method,preview)));
      return rect?{page:h.page,method:h.method,aspect:preview.pageWidth/preview.pageHeight,rect}:null;
    }
    return (await invoiceTemplateVariableEvidence(sources,key,value,previewFor,check)).region;
  }
  // Recibos podem dividir data/valor em vários segmentos, e repetir o mesmo total.
  // Aprende a geometria, não os valores da nota anterior.
  function invoiceTemplateExtendedToken(key,text){
    const t=invoiceTemplateFold(text),raw=String(text||'');
    if(key==='issueDate'){
      if(/\b(?:vencimento|vcto|pagamento|competencia|validade|referencia|dps|rps)\b/.test(t)&&! /\b(?:emissao|emitido)\b/.test(t))return null;
      const a=[...raw.matchAll(/(?<!\d)(\d{1,2})\s*[\/-]\s*(\d{1,2})\s*[\/-]\s*(\d{4}|\d{2})(?!\d)/g)];
      if(a.length!==1)return null;const m=a[0],year=m[3].length===2?'20'+m[3]:m[3];
      return invoiceReviewDate(m[1].padStart(2,'0')+'/'+m[2].padStart(2,'0')+'/'+year);
    }
    if(key.endsWith('Cents'))return invoiceTemplateLooseToken(key,raw.replace(/(\d)\s*([.,])\s*(?=\d)/g,'$1$2'));
    return invoiceTemplateToken(key,raw);
  }
  function invoiceTemplateVariableRuns(key,runs){
    const ordered=[...runs].sort((a,b)=>a.rect.y-b.rect.y||a.rect.x-b.rect.x),out=[];
    const add=(q,value)=>{if(value!=null&&!out.some(p=>invoiceTemplateCanon(key,p.value)===invoiceTemplateCanon(key,value)&&invoiceTemplateNear(p.rect,q.rect,.005,.003)))out.push({...q,value});};
    for(const q of ordered)add(q,invoiceTemplateExtendedToken(key,q.text));
    for(const q of ordered){
      if(invoiceTemplateExtendedToken(key,q.text)!=null)continue;
      const line=ordered.filter(a=>a!==q&&Math.abs(a.rect.y+a.rect.h/2-q.rect.y-q.rect.h/2)<=.005&&a.rect.x>=q.rect.x+q.rect.w-.004&&a.rect.x-q.rect.x<=.20).sort((a,b)=>a.rect.x-b.rect.x);
      const group=[q];let prev=q;
      for(const a of line.slice(0,5)){
        if(a.rect.x-prev.rect.x-prev.rect.w>.018||invoiceTemplateExtendedToken(key,a.text)!=null)break;
        group.push(a);prev=a;
        const joined=group.map(r=>r.text).join(' '),compact=joined.replace(/(\d)\s*([.,/\-])\s*(?=\d)/g,'$1$2');
        const value=invoiceTemplateExtendedToken(key,compact),rect=invoiceTemplateUnion(group.map(r=>r.rect));
        if(value!=null&&rect){add({text:joined,rect},value);break;}
      }
    }
    return out;
  }
  function invoiceTemplateExtraAnchor(key,q,runs){
    const labelFor=text=>{const t=invoiceTemplateFold(text);if(key==='issueDate'){if(/\b(?:vencimento|vcto|pagamento|competencia|validade|referencia|dps|rps)\b/.test(t))return null;return t.match(/^(?:data (?:da postagem|do documento|do recibo|da operacao|da transacao)|data)(?=\s+\d|$)/)?.[0]||null;}
      if(key==='netCents'){if(/\b(?:desconto|troco|saldo|subtotal|imposto|tributo|retencao|bruto|unitario|taxa)\b/.test(t))return null;return t.match(/^(?:valor total(?: cobrado| pago| do documento| do recibo)?|total (?:geral|cobrado|pago|do documento|do recibo)|valor a pagar|valor pago|valor recebido|total)(?=\s+(?:r\s+)?\d|$)/)?.[0]||null;}return null;};
    const list=runs.map(r=>({...r,label:labelFor(r.text)})).filter(a=>a.label&&Math.abs(a.rect.y+a.rect.h/2-q.rect.y-q.rect.h/2)<=.008&&a.rect.x<=q.rect.x+.004&&q.rect.x-a.rect.x<.91&&!runs.some(b=>b.rect.x>=a.rect.x+a.rect.w-.002&&b.rect.x+b.rect.w<=q.rect.x+.002&&Math.abs(b.rect.y+b.rect.h/2-q.rect.y-q.rect.h/2)<=.008&&(invoiceTemplateExtendedToken(key,b.text)!=null||/\b(?:vencimento|desconto|troco|subtotal|saldo)\b/.test(invoiceTemplateFold(b.text)))));
    list.sort((a,b)=>b.rect.x-a.rect.x);return list.length?{label:list[0].label,rect:list[0].rect,extra:true}:null;
  }
  function invoiceTemplateVariableAnchor(key,q,runs){return invoiceTemplateAnchor(key,q.rect,runs)||invoiceTemplateExtraAnchor(key,q,runs);}
  async function invoiceTemplateVariableEvidence(sources,key,value,previewFor,check,choose){
    if(value==null||value==='')return {region:null,reason:'campo vazio',count:0};
    const pools=[];
    for(const method of ['text','ocr']){
      const candidates=[];
      for(const page of sources[0].pages){check();
        if(!sources.some(s=>s.pages?.[page.index]?.method===method&&s.pages[page.index].layout?.length))continue;
        const preview=await previewFor(page.index);check();const runs=invoiceTemplatePageRuns(sources,page.index,preview,method);
        for(const q of invoiceTemplateVariableRuns(key,runs)){
          if(invoiceTemplateCanon(key,q.value)!==invoiceTemplateCanon(key,value))continue;
          const anchor=invoiceTemplateVariableAnchor(key,q,runs),region={page:page.index,method,aspect:preview.pageWidth/preview.pageHeight,rect:q.rect,anchor};
          if(region.rect.h>.10||region.rect.w>.95)continue;
          const context=runs.filter(a=>Math.abs(a.rect.y+a.rect.h/2-q.rect.y-q.rect.h/2)<=.010).sort((a,b)=>a.rect.x-b.rect.x).map(a=>a.text).join(' ').slice(0,180);
          candidates.push({region,context,rank:anchor?(anchor.extra?1:2):0});
        }
      }
      pools.push(candidates);
    }
    // Rótulo explícito vence ocorrências avulsas; OCR pode esclarecer a ambiguidade do texto.
    const rank=Math.max(-1,...pools.flat().map(q=>q.rank));
    const bestPools=pools.map(p=>p.filter(q=>q.rank===rank));
    const pool=bestPools.find(p=>p.length)||[];
    if(pool.length===1)return {region:pool[0].region,reason:'localizado',count:pool.length};
    if(choose&&pool.length>1&&pool.length<=24){const selected=await choose(key,pool);check();if(selected&&pool.includes(selected))return {region:selected.region,reason:'posição confirmada',count:pool.length};}
    return {region:null,reason:pool.length?'ocorrências ambíguas':'valor conferido não localizado no texto/ OCR',count:pool.length};
  }
  function invoiceTemplateLooseToken(key,text){
    const t=invoiceTemplateFold(text);
    if(key==='issueDate'&&/\b(?:vencimento|vcto|pagamento|competencia|validade|referencia|dps|rps)\b/.test(t))return null;
    if(!key.endsWith('Cents'))return invoiceTemplateToken(key,text);
    if(/\b(?:cnpj|cpf|pix|agencia|conta|aliquota|cep|telefone|saldo anterior|desconto|retencao|imposto)\b/.test(t)||/%|[-−]\s*(?:R\s*\$\s*)?\d/i.test(text))return null;
    const m=[...String(text).matchAll(/(?<![\d.,])(?:R\s*\$\s*)?(?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2}(?![\d.,])/gi)];
    return m.length===1?invoiceReviewMoney(m[0][0]):null;
  }
  function invoiceTemplateIdentity(sources){
    const ids=new Set(),texts=[];
    for(const source of sources)for(const page of source.pages||[]){
      const layout=(page.layout||[]).filter(r=>Array.isArray(r)&&typeof r[3]==='string');
      for(const text of [page.text,layout.map(r=>r[3]).join(' '),layout.slice().sort((a,b)=>Math.abs(a[1]-b[1])<=2.5?a[0]-b[0]:b[1]-a[1]).map(r=>r[3]).join(' ')]){
        texts.push(' '+invoiceSupplierFold(text)+' ');
        for(const m of String(text||'').matchAll(/(?<!\d)\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}(?!\d)/g)){const id=invoiceSupplierCnpj(m[0]);if(id)ids.add(id);}
      }
    }
    const companies=['28929873000100','25006061000197'];
    return {ids,issuers:[...ids].filter(id=>!companies.includes(id)),hasName(name){const n=invoiceSupplierFold(name);return n.length>=5&&!invoiceNameIsLabel(name)&&texts.some(t=>t.includes(' '+n+' '));}};
  }
  // Só alterações reais dos dados impressos ensinam um molde já conhecido.
  // Compara valores sem máscara; vencimento, TES, natureza, tipo de pagamento etc. são operacionais.
  function invoiceTemplateEditedKeys(fields,analysis,initial){
    const keys=INVOICE_TEMPLATE_KEYS.filter(k=>k!=='grossCents'&&!(k==='number'&&fields.species==='REC')&&!(k==='issueDate'&&(analysis.fields.competenceDate||analysis.fields.competenceConflict)));
    return keys.filter(k=>{
      const before=k==='netCents'?invoiceReviewMoney(initial[k]):k==='issueDate'?invoiceReviewDate(initial[k]):invoiceTemplateCanon(k,initial[k]);
      const after=invoiceTemplateCanon(k,fields[k]);
      return before!==after;
    }).map(k=>k==='netCents'&&fields.commission?'grossCents':k);
  }
  function invoiceTemplateStoredSignature(value){
    if(Array.isArray(value))return '['+value.map(invoiceTemplateStoredSignature).join(',')+']';
    if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+invoiceTemplateStoredSignature(value[k])).join(',')+'}';
    return JSON.stringify(value);
  }
  async function invoiceTemplateUpdateKnown(sources,fields,analysis,previewFor,check,choose,editedKeys,storageKey,previous){
    const known=analysis.learnedTemplate.template;
    if(!known||known.supplierKey!==fields.supplierKey||known.issuerCnpj!==invoiceSupplierCnpj(fields.issuerCnpj)||known.recipientCnpj!==invoiceSupplierCnpj(fields.recipientCnpj)||known.species!==fields.species||!!known.commission!==!!fields.commission)
      return {saved:false,skipped:true,reason:'molde reconhecido; configuração operacional ou identidade diferente, anteriores preservados',editedFields:editedKeys};
    const signature=invoiceTemplateStoredSignature(known),same=t=>invoiceTemplateStoredSignature(t)===signature;
    const old=previous.find(same);
    if(!old)return {saved:false,skipped:true,reason:'molde original não localizado para atualização segura',editedFields:editedKeys};
    const identity=invoiceTemplateIdentity(sources);
    if(!identity.ids.has(known.recipientCnpj)||(!identity.ids.has(known.issuerCnpj)&&!identity.hasName(fields.issuer)))return {saved:false,reason:'identidade não confirmada para atualização',editedFields:editedKeys};
    let updated={...old,regions:{...old.regions}};const changed=[],evidenceDetail={};
    const values={...fields,grossCents:fields.netCents};
    for(const key of editedKeys){
      check();const evidence=INVOICE_TEMPLATE_ANCHORS[key]?await invoiceTemplateVariableEvidence(sources,key,values[key],previewFor,check,choose):{region:await invoiceTemplateEvidence(sources,key,values[key],previewFor,check)};
      const region=evidence.region;
      if(!region||region.rect.h>.10||region.rect.w>.95){evidenceDetail[key]={found:false,reason:evidence.reason||'posição não única'};continue;}
      const trial={...updated,regions:{...updated.regions,[key]:region}};
      if(['issuer','recipient'].includes(key))trial[key]=String(values[key]).trim();
      const replay=await invoiceTemplateRead(trial,sources,previewFor,check);check();
      if(!replay||replay[key]==null||invoiceTemplateCanon(key,replay[key])!==invoiceTemplateCanon(key,values[key])){evidenceDetail[key]={found:false,reason:'posição não reproduziu o valor conferido'};continue;}
      updated=trial;changed.push(key);evidenceDetail[key]={found:true,reason:evidence.reason||'posição validada'};
    }
    if(!changed.length)return {saved:false,reason:'nenhuma correção com evidência suficiente; molde original preservado',editedFields:editedKeys,evidenceDetail};
    const current=(await chrome.storage.local.get(storageKey))[storageKey];check();
    const index=Array.isArray(current)?current.findIndex(same):-1;
    if(index<0)return {saved:false,skipped:true,reason:'molde alterado durante a conferência; anteriores preservados',editedFields:editedKeys};
    updated.confirmedAt=Date.now();updated.confirmations=(Number(old.confirmations)||1)+1;
    const next=current.slice();next[index]=updated;
    await chrome.storage.local.set({[storageKey]:next});check();
    const persisted=(await chrome.storage.local.get(storageKey))[storageKey];check();
    if(!Array.isArray(persisted)||!persisted.some(t=>invoiceTemplateStoredSignature(t)===invoiceTemplateStoredSignature(updated)))throw Error('Atualização do molde não confirmada.');
    return {saved:true,created:false,updated:true,fields:changed,preservedFields:Object.keys(old.regions).filter(k=>!changed.includes(k)),editedFields:editedKeys,evidenceDetail,issuerCnpj:known.issuerCnpj,count:next.length,confirmations:updated.confirmations};
  }
  async function invoiceTemplateLearn(sources,fields,analysis,previewFor,check,choose,initial){
    const cnpj=invoiceSupplierCnpj(fields.issuerCnpj),recipient=invoiceSupplierCnpj(fields.recipientCnpj);
    if(!cnpj||recipient!==invoiceCompanyId()||!invoiceSupplierByKey.has(fields.supplierKey)||!['NFS','REC'].includes(fields.species))return {saved:false,reason:'identidade não confirmada'};
    const editedKeys=invoiceTemplateEditedKeys(fields,analysis,initial);
    const storageKey=INVOICE_TEMPLATE_PREFIX+cnpj;
    const existing=(await chrome.storage.local.get(storageKey))[storageKey];check();
    const knownTemplates=Array.isArray(existing)?existing:[];
    const matchedSameIssuer=analysis.learnedTemplate?.issuerCnpj===cnpj;
    if((matchedSameIssuer||knownTemplates.length)&&!editedKeys.length)return {saved:false,skipped:true,reason:'molde existente; nenhum dado do documento alterado',editedFields:[],issuerCnpj:cnpj,count:knownTemplates.length};
    if(matchedSameIssuer)return invoiceTemplateUpdateKnown(sources,fields,analysis,previewFor,check,choose,editedKeys,storageKey,knownTemplates);
    const mode=fields.commission?'grossCents':'netCents',values={...fields,[mode]:fields.netCents};
    const keys=[...INVOICE_TEMPLATE_PARTIES,...(fields.species==='REC'?[]:['number']),...(analysis.fields.competenceDate||analysis.fields.competenceConflict?[]:['issueDate']),mode],regions={};
    const evidenceDetail={};
    for(const key of keys){check();const evidence=INVOICE_TEMPLATE_ANCHORS[key]?await invoiceTemplateVariableEvidence(sources,key,values[key],previewFor,check,choose):{region:await invoiceTemplateEvidence(sources,key,values[key],previewFor,check)};const region=evidence.region;if(region&&region.rect.h<=.10&&region.rect.w<=.95)regions[key]=region;evidenceDetail[key]={found:!!regions[key],reason:evidence.reason|| (regions[key]?'localizado':'posição não única'),count:evidence.count??null};}
    const identity=invoiceTemplateIdentity(sources);
    const nameSeen=identity.hasName(fields.issuer),idSeen=identity.ids.has(cnpj);
    const missing=keys.filter(k=>!regions[k]);
    if((!idSeen&&!nameSeen)||!identity.ids.has(recipient)||!keys.slice(4).some(k=>regions[k]))return {saved:false,reason:'identidade ou campo variável sem evidência única',fields:Object.keys(regions),missing,idSeen,nameSeen,recipientSeen:identity.ids.has(recipient),evidenceDetail};
    const template={version:3,supplierKey:fields.supplierKey,issuer:fields.issuer.trim(),issuerCnpj:cnpj,recipient:fields.recipient.trim(),recipientCnpj:recipient,species:fields.species,commission:!!fields.commission,pageCount:sources[0].pages.length,regions,model:analysis.model,confirmedAt:Date.now(),confirmations:1};
    // Testa o próprio molde contra o documento que o ensinou, antes de gravar.
    const replay=await invoiceTemplateRead(template,sources,previewFor,check);if(!replay)return {saved:false,reason:'molde não reproduziu identidade ou campos variáveis',fields:Object.keys(regions),evidenceDetail};
    for(const k of Object.keys(regions))if(replay[k]==null||invoiceTemplateCanon(k,replay[k])!==invoiceTemplateCanon(k,values[k])){delete regions[k];evidenceDetail[k]={found:false,reason:'posição não reproduziu o valor conferido'};if(!missing.includes(k))missing.push(k);}
    if(!keys.slice(4).some(k=>regions[k]))return {saved:false,reason:'nenhum campo variável reproduzido',fields:Object.keys(regions),evidenceDetail};
    const stored=await chrome.storage.local.get(storageKey);check();const previous=Array.isArray(stored[storageKey])?stored[storageKey]:[];
    const same=t=>t?.version===template.version&&t?.supplierKey===template.supplierKey&&t.species===template.species&&t.commission===template.commission&&t.pageCount===template.pageCount&&invoiceTemplateCanon('issuer',t.issuer)===invoiceTemplateCanon('issuer',template.issuer)&&invoiceTemplateCanon('recipient',t.recipient)===invoiceTemplateCanon('recipient',template.recipient)&&Object.keys(t.regions||{}).length===Object.keys(regions).length&&Object.entries(regions).every(([k,r])=>{const p=t.regions[k];return p?.page===r.page&&p.method===r.method&&Math.abs(p.aspect/r.aspect-1)<.025&&invoiceTemplateNear(p.rect,r.rect,.025,.006)&&p.anchor?.label===r.anchor?.label&&(!r.anchor||invoiceTemplateNear(p.anchor.rect,r.anchor.rect,.02,.006));});
    const i=previous.findIndex(same);if(i>=0){template.confirmations=(Number(previous[i].confirmations)||1)+1;previous[i]={...previous[i],confirmedAt:template.confirmedAt,confirmations:template.confirmations};}else{if(previous.length>=24)return {saved:false,reason:'limite local de 24 moldes por CNPJ; anteriores preservados'};previous.push(template);}
    await chrome.storage.local.set({[storageKey]:previous});check();const persisted=(await chrome.storage.local.get(storageKey))[storageKey];check();if(!Array.isArray(persisted)||!persisted.some(t=>same(t)&&t.confirmations===template.confirmations))throw Error('Gravação do molde não confirmada.');return {saved:true,created:i<0,fields:Object.keys(regions),missing,idSeen,nameSeen,evidenceDetail,issuerCnpj:cnpj,count:previous.length,confirmations:template.confirmations};
  }
  async function invoiceTemplateRead(template,sources,previewFor,check,identity=invoiceTemplateIdentity(sources)){
    if(![1,2,3].includes(template?.version)||template.pageCount!==sources[0].pages.length||!invoiceSupplierByKey.has(template.supplierKey)||!template.regions||template.recipientCnpj!==invoiceCompanyId()||!invoiceSupplierCnpj(template.issuerCnpj)||!['REC','NFS'].includes(template.species))return null;
    const idSeen=identity.ids.has(template.issuerCnpj),nameSeen=identity.hasName(template.issuer);
    if(!identity.ids.has(template.recipientCnpj)||(!idSeen&&!nameSeen)||(!idSeen&&identity.issuers.length))return null;
    const found={};
    for(const key of INVOICE_TEMPLATE_KEYS){const r=template.regions[key];if(!r)continue;check();if(!Number.isInteger(r.page)||r.page<0||r.page>=template.pageCount||!['text','ocr'].includes(r.method)||!invoiceTemplateRectValid(r.rect)||!(r.aspect>0))continue;
      if(!sources.some(s=>s.pages?.[r.page]?.method===r.method&&s.pages[r.page].layout?.length))continue;
      const preview=await previewFor(r.page);check();if(Math.abs(preview.pageWidth/preview.pageHeight/r.aspect-1)>.025)return null;
      const runs=invoiceTemplatePageRuns(sources,r.page,preview,r.method);if(!runs.length)continue;
      if(template.version<3&&r.anchor&&(!invoiceTemplateRectValid(r.anchor.rect)||!runs.some(q=>invoiceTemplateAnchorLabel(key,q.text)===r.anchor.label&&invoiceTemplateNear(q.rect,r.anchor.rect,.02,.008)&&invoiceTemplateAnchorFits(key,{...q,label:r.anchor.label},r.rect,runs))))continue;
      if(INVOICE_TEMPLATE_ANCHORS[key]&&template.version===1&&!r.anchor)continue;
      if(['issuer','recipient'].includes(key)){
        const v=template[key];if(invoiceNameIsLabel(v))continue;const hits=invoiceReviewMatches(sources,key,v).filter(h=>h.page===r.page&&h.method===r.method&&invoiceTemplateNear(invoiceTemplateUnion(h.runs.map(q=>invoiceReviewRect(q,h.method,preview))),r.rect));
        if(hits.length===1)found[key]=v;continue;
      }
      let candidates=template.version===3&&INVOICE_TEMPLATE_ANCHORS[key]?invoiceTemplateVariableRuns(key,runs).filter(q=>invoiceTemplateNear(q.rect,r.rect,.025,.006)&&(!r.anchor||(()=>{const a=invoiceTemplateVariableAnchor(key,q,runs);return a&&a.label===r.anchor.label&&invoiceTemplateNear(a.rect,r.anchor.rect,.025,.008);})())).map(q=>({q,value:q.value})):runs.filter(q=>invoiceTemplateNear(q.rect,r.rect,key.endsWith('Cnpj')?.022:.035,.008)).map(q=>({q,value:r.anchor?invoiceTemplateToken(key,q.text):invoiceTemplateLooseToken(key,q.text)})).filter(q=>q.value!=null&&(!r.anchor||runs.some(a=>invoiceTemplateAnchorLabel(key,a.text)===r.anchor.label&&invoiceTemplateNear(a.rect,r.anchor.rect,.02,.008)&&invoiceTemplateAnchorFits(key,{...a,label:r.anchor.label},q.q.rect,runs))));
      if(key.endsWith('Cnpj')&&!candidates.length){
        // A leitura orientada pelo molde pode recuperar um CNPJ dividido em segmentos.
        const line=runs.filter(q=>Math.abs(q.rect.y+q.rect.h/2-r.rect.y-r.rect.h/2)<=.008&&q.rect.x>=r.rect.x-.012&&q.rect.x+q.rect.w<=r.rect.x+r.rect.w+.025).sort((a,b)=>a.rect.x-b.rect.x);
        const combined=invoiceTemplateUnion(line.map(q=>q.rect));
        if(line.length>1&&invoiceTemplateNear(combined,r.rect,.025,.008)){
          const value=invoiceTemplateToken(key,line.map(q=>q.text).join(' '));
          if(value)candidates=[{q:{rect:combined},value}];
        }
      }
      if(candidates.length!==1)continue;
      if(key.endsWith('Cnpj')&&candidates[0].value!==template[key])return null;
      found[key]=candidates[0].value;
    }
    // Mais de um CNPJ externo: exige prova do emitente na região ou nome literal; nunca escolhe pelo arquivo.
    if(identity.issuers.length>1&&found.issuerCnpj!==template.issuerCnpj&&!found.issuer&&!nameSeen)return null;
    if(!['number','issueDate','netCents','grossCents'].some(k=>found[k]!=null))return null;
    if(idSeen)found.issuerCnpj=template.issuerCnpj;
    if(nameSeen)found.issuer=template.issuer;
    found.recipientCnpj=template.recipientCnpj;
    return {...found,environment:found.recipientCnpj==='25006061000197'?'ADM':'COR'};
  }
  async function invoiceTemplateLookup(sources,correlations,commissions,previewFor,check){
    const identity=invoiceTemplateIdentity(sources),ids=identity.issuers;
    // CNPJ primeiro. Sem CNPJ externo legível, consulta os moldes dos cadastros correlacionados pelo nome literal.
    const mode=ids.length?'CNPJ':'nome';
    const keys=(ids.length?ids:Object.keys(correlations)).filter(id=>correlations[id]).map(id=>INVOICE_TEMPLATE_PREFIX+id);
    if(ids.length>30||!keys.length){diagnosticLogger.log('NF_COR_TEMPLATE_LOOKUP','Pré-análise sem molde candidato.',{mode,issuerIds:ids,candidates:0,reason:ids.length>30?'identidade ambígua':'sem cadastro correlacionado'});return {mode,candidates:0,matches:[],needsOcr:false};}
    const data=await chrome.storage.local.get(keys);check();
    const templates=keys.flatMap(k=>Array.isArray(data[k])?data[k]:[]).filter(t=>t&&t.pageCount===sources[0].pages.length&&t.recipientCnpj===invoiceCompanyId()&&correlations[t.issuerCnpj]?.key===t.supplierKey&&!!commissions[t.supplierKey]===!!t.commission&&(ids.length?ids.includes(t.issuerCnpj):identity.hasName(t.issuer)));
    templates.sort((a,b)=>Object.keys(b.regions||{}).length-Object.keys(a.regions||{}).length||(b.confirmations||0)-(a.confirmations||0));
    const matches=[];
    if(templates.length<=36)for(const t of templates){check();const values=await invoiceTemplateRead(t,sources,previewFor,check,identity);if(values)matches.push({template:t,values});}
    const needsOcr=sources.length===1&&sources[0].pages.some(p=>p.method==='text')&&templates.some(t=>Object.values(t.regions||{}).some(r=>r.method==='ocr'));
    diagnosticLogger.log('NF_COR_TEMPLATE_LOOKUP','Pré-análise de moldes personalizados (antes dos gerais).',{mode,issuerIds:ids,candidates:templates.length,matches:matches.length,needsOcr});
    return {mode,candidates:templates.length,matches,needsOcr};
  }
  function invoiceTemplateApply(analysis,lookup){
    const f=analysis.fields;if(analysis.companyMismatch||invoiceCompanyMismatch(f))return analysis;
    const matches=lookup.matches.filter(({template:t,values:v})=>{
      // Identidade reconhecida pelo leitor geral não pode divergir do fornecedor ou do destinatário.
      for(const k of ['issuerCnpj','recipientCnpj','environment'])if(f[k]!=null&&v[k]!=null&&invoiceTemplateCanon(k,f[k])!==invoiceTemplateCanon(k,v[k]))return false;
      const issuerId=invoiceSupplierCnpj(f.issuerCnpj??f.suggestions?.issuerCnpj?.value);
      if(issuerId&&issuerId!==t.issuerCnpj)return false;
      const recipientId=invoiceSupplierCnpj(f.recipientCnpj??f.suggestions?.recipientCnpj?.value);
      if(recipientId&&recipientId!==t.recipientCnpj)return false;
      if((f.warnings||[]).some(w=>/diverg|conflit|mais de um/i.test(w)&&/cnpj do emitente|cnpj do tomador|bloco de emitente|bloco de tomador|empresa destinat/i.test(w)))return false;
      return !(t.species==='REC'&&f.number!=null&&!/recibo/i.test(analysis.model));
    });
    if(!matches.length||new Set(matches.map(m=>m.template.issuerCnpj+'|'+m.template.supplierKey+'|'+m.template.species)).size!==1)return analysis;
    const suggestions={...f.suggestions},reviewFields={...f.reviewFields},fields={...f,suggestions,reviewFields},used=[],conflicts=[],confirmed=[];
    for(const key of [...INVOICE_TEMPLATE_KEYS,'environment']){
      if(key==='grossCents'||key==='issueDate'&&(f.competenceDate||f.competenceConflict))continue;
      const list=matches.filter(m=>m.values[key]!=null).map(m=>m.values[key]);if(!list.length)continue;
      if(new Set(list.map(v=>invoiceTemplateCanon(key,v))).size!==1){conflicts.push(key);reviewFields[key]='Moldes visuais com valores diferentes — conferir.';continue;}
      const value=list[0],prior=f[key]??suggestions[key]?.value;
      if(['issuer','recipient','issuerCnpj','recipientCnpj','environment'].includes(key)&&f[key]!=null){continue;}
      if(prior!=null&&invoiceTemplateCanon(key,prior)!==invoiceTemplateCanon(key,value))conflicts.push(key);
      // A região aprendida já exige leitura única. Só o uso do molde não é
      // uma pendência; diferenças entre leituras continuam exigindo conferência.
      fields[key]=value;delete suggestions[key];
      if(conflicts.includes(key))reviewFields[key]='Localizado pelo molde visual aprendido — diverge da leitura geral; conferir.';
      else {delete reviewFields[key];confirmed.push(key);}
      used.push(key);
      if(key==='issueDate')fields.printedIssueDate=value;
    }
    const labels={number:'número',issueDate:'data de emissão',netCents:'valor líquido',issuer:'emitente',issuerCnpj:'CNPJ do emitente',recipient:'tomador',recipientCnpj:'CNPJ do tomador',environment:'empresa destinatária'};
    fields.warnings=(f.warnings||[]).flatMap(w=>{
      if(!/^Conferência manual:/i.test(w))return [w];
      const remaining=w.replace(/^Conferência manual:\s*/i,'').replace(/\.$/,'').split(',').map(x=>x.trim()).filter(x=>!used.some(k=>invoiceTemplateFold(labels[k]||'')===invoiceTemplateFold(x)||k==='issueDate'&&invoiceTemplateFold(x)==='emissao'));
      return remaining.length?['Conferência manual: '+remaining.join(', ')+'.']:[];
    });
    const best=matches[0].template;
    return {...analysis,learnedTemplate:{supplierKey:best.supplierKey,issuerCnpj:best.issuerCnpj,matched:matches.length,fields:Object.keys(best.regions),used,conflicts,confirmed,mode:lookup.mode,template:best},fields};
  }
  // Compartilhado pela nota individual e pelo lote: procura molde antes de classificar modelos gerais.
  async function invoiceAnalyzePriority(raw,sources,correlations,commissions,previewFor,loadVisual,check,logRead=()=>{},onOcr=()=>{}){
    let lookup={matches:[],mode:'',needsOcr:false},ocrError=null,ocrAttempted=false;
    const search=async()=>{try{return await invoiceTemplateLookup(sources,correlations,commissions,previewFor,check);}catch(e){check();diagnosticLogger.log('NF_COR_TEMPLATE_READ_ERROR','Molde indisponível; mantendo leitura normal.',{error:String(e.message||e).slice(0,500)});return {matches:[],mode:'',needsOcr:false};}};
    const ocr=async()=>{if(ocrAttempted)return;ocrAttempted=true;onOcr();try{await loadVisual(true);lookup=await search();}catch(e){check();ocrError=e;diagnosticLogger.log('NF_COR_OCR_FAILURE','Leitura visual complementar falhou.',{error:String(e.message||e).slice(0,800)});}};
    lookup=await search();if(lookup.needsOcr)await ocr();
    let analysis=api.classifyInvoicePdf(raw),mismatch=invoiceCompanyMismatch(analysis.fields);logRead('texto/inicial',raw,analysis);
    const provisional=invoiceTemplateApply({...analysis,companyMismatch:mismatch},lookup),supplier=invoiceAnalysisSupplier(provisional,correlations),commission=commissions[supplier.key]===true;
    if(sources.length===1&&(api.invoiceNeedsVisual(provisional)||(commission&&!api.invoiceGrossAmount(sources).value&&raw.pages.some(p=>p.method==='text'))))await ocr();
    if(sources.length>1){const visual=sources[1],v=api.classifyInvoicePdf(visual);logRead('OCR complementar',visual,v);mismatch=mismatch||invoiceCompanyMismatch(v.fields);analysis=api.mergeInvoiceVisual(analysis,v);}
    else if(ocrError){analysis.visualStatus='OCR complementar indisponível';analysis.fields.warnings.push('Leitura visual não concluída: '+String(ocrError.message||ocrError));}
    analysis.companyMismatch=mismatch||invoiceCompanyMismatch(analysis.fields);
    analysis=invoiceTemplateApply(analysis,lookup);check();
    if(analysis.learnedTemplate){const t=analysis.learnedTemplate;diagnosticLogger.log('NF_COR_TEMPLATE_MATCH','Molde personalizado priorizado.',{supplierKey:t.supplierKey,mode:t.mode,matched:t.matched,fields:t.fields,used:t.used,conflicts:t.conflicts});}
    else diagnosticLogger.log('NF_COR_TEMPLATE_FALLBACK','Sem molde personalizado aplicável; modelos gerais e leitura genérica.',{model:analysis.model});
    return analysis;
  }

  function invoiceReviewDeferred(run,delay=3000){
    let timer=null,dirty=false;
    const cancel=()=>{if(timer!==null)clearTimeout(timer);timer=null;dirty=false;};
    const flush=()=>{if(!dirty)return false;cancel();run();return true;};
    return {schedule(ms=delay){if(timer!==null)clearTimeout(timer);dirty=true;timer=setTimeout(flush,ms);},flush,cancel,pending:()=>dirty};
  }
  async function showInvoiceReview({card,results,controls,close,subtitle,analysis,sources,options,controller,check,loadVisual,templatePreview}) {
    const f=analysis.fields,raw=sources[0],supplierCorrelations=await invoiceSupplierLoad(),supplierSpecies=await invoiceSpeciesLoad(),entryDefaults=await invoiceEntryDefaultsLoad(),commissionDefaults=await invoiceCommissionLoad(),speciesGuess=invoiceSpeciesGuess(analysis,sources);check();
    const el=(tag,text,style)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(style)Object.assign(n.style,style);return n;};
    const formatCnpj=v=>String(v||'').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');
    const formatMoney=v=>Number.isSafeInteger(v)?(v/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'';
    Object.assign(card.style,{width:'min(1720px,96vw)',height:'min(94vh,1100px)',maxHeight:'94vh',display:'flex',flexDirection:'column',overflow:'hidden',padding:'18px'});
    Object.assign(results.style,{padding:'0',border:'0',background:'transparent',display:'grid',gridTemplateColumns:'minmax(0, 0.92fr) minmax(0, 1.08fr)',gap:'14px',flex:'1',minHeight:'0',overflow:'hidden',lineHeight:'1.4'});results.replaceChildren();
    const form=el('div',null,{overflowY:'auto',minWidth:'0',padding:'2px 8px 8px 2px'});
    const right=el('div',null,{display:'flex',flexDirection:'column',minWidth:'0',minHeight:'0',border:'1px solid var(--pos-ui-border-d5e0e5, #d5e0e5)',borderRadius:'10px',background:'var(--pos-ui-bg-f1f4f6, #f1f4f6)',overflow:'hidden'});results.append(form,right);
    const legend=el('div',null,{border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'9px',background:'var(--pos-ui-bg-f5f9fb, #f5f9fb)',padding:'10px',marginBottom:'12px',fontSize:'12px'});
    for(const [label,val] of [['Modelo',analysis.model],['PDF',analysis.media],['Leitura complementar',analysis.visualStatus||'Não necessária']]){const row=el('div');row.append(el('strong',label+': '),document.createTextNode(val));legend.append(row);}if(analysis.learnedTemplate){const t=analysis.learnedTemplate;const row=el('div');row.append(el('strong','Molde visual: '),document.createTextNode(t.used.length?'Prioritário por '+t.mode+' — '+t.used.length+' campo(s) identificado(s)'+(t.conflicts.length?' · há divergências para conferir.':'.'):'Reconhecido — leitura normal preservada.'));legend.append(row);}else{const row=el('div');row.append(el('strong','Molde visual: '),document.createTextNode('Novo ou não confirmado — aprende após conferência, se houver evidência.'));legend.append(row);}form.append(legend);
    form.append(el('div','Dados da nota', {fontSize:'15px',fontWeight:'700',marginBottom:'4px'}),el('div','Tipo Pagto pode ficar vazio. Laranja = dado que precisa de conferência.',{fontSize:'11px',color:'var(--pos-ui-text-986014, #986014)',marginBottom:'9px'}));
    const fields=[['Número da nota / recibo','number',invoiceReviewNumber],[f.competenceDate?'Emissão no ERP (competência)':'Data de emissão','issueDate',v=>v??''],['Emitente / fornecedor','issuer',v=>v??''],['CNPJ do emitente','issuerCnpj',formatCnpj],['Valor líquido (R$)','netCents',formatMoney],['Tomador / destinatário','recipient',v=>v??''],['CNPJ do tomador','recipientCnpj',formatCnpj],['Empresa Positiva','environment',v=>v??''],['Espécie do documento','species',v=>v??''],['Série do documento','series',()=> 'E'],['Tipo Entrada (TES)','entryType',v=>v??''],['Natureza','nature',v=>v??''],['Vencimento (preenchimento manual)','dueDate',()=>options.express===true?(invoiceReviewDate(options.automaticDueDate)||''):''],['Tipo Pagto','paymentType',()=> '']];
    const grid=el('div',null,{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:'10px'});form.append(grid);
    const inputMap={},rowMap={},initial={},reasons={},standardHints={};let activeKey=null,hoverKey=null,focusKey=null,settled=false,saving=false;
    let supplierDirty=false,searchDirty=false;
    const evidenceCache=new Map();let evidenceSourceCount=sources.length;
    const highlightWork=invoiceReviewDeferred(()=>highlightActive(),100);
    const reviewWork=invoiceReviewDeferred(()=>{
      if(settled||saving)return;
      if(supplierDirty){supplierDirty=false;refreshSupplierMatch();searchDirty=false;}
      if(searchDirty){searchDirty=false;supplierOptions();}
      validate();activate(focusKey||hoverKey);
    });
    function queueReview(key){
      if(settled||saving)return;
      if(key==='issuer'||key==='issuerCnpj')supplierDirty=true;
      if(key==='supplierSearch')searchDirty=true;
      if(!reviewWork.pending()){
        highlightWork.cancel();matches=[];overlay.replaceChildren();
        if(previewReady)message.textContent='Aguardando o fim da digitação para localizar o dado…';
        validation.textContent='Atualizando após a digitação ou ao sair do campo…';
        invoiceButtonEnabled(confirm,false);ack.disabled=true;
      }
      reviewWork.schedule();
    }
    function finishReviewEdit(){if(!settled&&!saving)reviewWork.flush();}
    const warnings=el('div',null,{marginTop:'12px',padding:'10px',borderRadius:'8px',background:'var(--pos-ui-bg-fff4df, #fff4df)',color:'var(--pos-ui-text-80510b, #80510b)',fontSize:'11px'});if(f.warnings.length){warnings.append(el('strong','Observações da leitura original'));for(const msg of f.warnings)warnings.append(el('div',msg,{marginTop:'3px'}));}
    for(const [label,key,formatter] of fields){
      const suggestion=f.suggestions?.[key],value=f[key]??suggestion?.value??null;
      reasons[key]=f[key]!=null?f.reviewFields?.[key]:suggestion?.reason||'Não identificado — preencher e conferir.';
      if(analysis.learnedTemplate?.confirmed?.includes(key))standardHints[key]='Localizado pelo molde visual aprendido';
      const box=el('label',null,{display:'flex',flexDirection:'column',gap:'4px',padding:'8px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px',background:'var(--pos-ui-bg-fff, #fff)',minWidth:'0',gridColumn:['issuer','recipient'].includes(key)?'1 / -1':'auto'});
      const fieldLabel=el('span',label+(key==='paymentType'?'':' *'),{fontSize:'12px',fontWeight:'700'});box.append(fieldLabel);
      const input=el(['environment','species','paymentType'].includes(key)?'select':'input');if(key==='paymentType'){invoicePaymentSelect(input,'Informar depois');}else if(key==='species'){for(const [v,t] of [['','Selecione…'],['REC','REC — Recibo'],['NFS','NFS — Nota']]){const opt=el('option',t);opt.value=v;input.append(opt);}}else if(key==='environment'){for(const [v,t] of [['','Selecione…'],['COR','Corretora (COR)'],['ADM','Administradora (ADM)']]){const opt=el('option',t);opt.value=v;input.append(opt);}}else{input.type='text';input.maxLength=['issuer','recipient'].includes(key)?180: key.endsWith('Cnpj')?22:['issueDate','dueDate','nature'].includes(key)?10:['entryType','series'].includes(key)?3:40;input.autocomplete='off';input.spellcheck=false;if(key.endsWith('Cnpj')||key==='netCents'||key==='issueDate')input.inputMode='decimal';if(['issueDate','dueDate'].includes(key))input.placeholder='DD/MM/AAAA';if(['entryType','nature'].includes(key))input.inputMode='numeric';if(key==='number'){input.inputMode='numeric';input.placeholder='000000000';input.title='Somente dígitos; completa com zeros à esquerda ao sair do campo.';}}
      if(['issueDate','dueDate'].includes(key))bindInvoiceDueDateMask(input);
      input.value=formatter(value);if(key==='series'){input.style.textTransform='uppercase';reasons[key]='';standardHints[key]='Padrão E';}input.required=key!=='paymentType';input.setAttribute('aria-label',label);initial[key]=input.value;inputMap[key]=input;
      Object.assign(input.style,{width:'100%',height:'34px',minWidth:'0',boxSizing:'border-box',padding:'5px 8px',border:'1px solid var(--pos-ui-border-bfcfd7, #bfcfd7)',borderRadius:'6px',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-203844, #203844)',fontSize:'13px',fontFamily:'Arial,sans-serif'});
      const hint=el('div',null,{fontSize:'10px',minHeight:'14px',overflowWrap:'anywhere'});box.append(input,hint);grid.append(box);rowMap[key]={box,hint,label:fieldLabel};
      box.addEventListener('pointerenter',()=>{hoverKey=key;activate(key);});box.addEventListener('pointerleave',()=>{hoverKey=null;activate(focusKey);});
      let lastInputValue=input.value;
      input.addEventListener('focus',()=>{focusKey=key;activate(key);});
      input.addEventListener('blur',()=>{
        if(key==='number'&&inputMap.species.value!=='REC'){const formatted=invoiceReviewNumber(input.value);if(formatted!==input.value){input.value=formatted;lastInputValue=formatted;ack.checked=false;queueReview(key);}}
        focusKey=null;finishReviewEdit();activate(hoverKey);
      });
      input.addEventListener('input',()=>{if(key==='number'){const rawValue=input.value,caret=input.selectionStart??rawValue.length,digits=rawValue.replace(/\D/g,'');if(rawValue!==digits){input.value=digits;const pos=rawValue.slice(0,caret).replace(/\D/g,'').length;input.setSelectionRange(pos,pos);}}if(!['dueDate','paymentType'].includes(key))ack.checked=false;lastInputValue=input.value;queueReview(key);});
      input.addEventListener('change',()=>{
        if(input.tagName==='SELECT'||input.value!==lastInputValue){lastInputValue=input.value;if(!['dueDate','paymentType'].includes(key))ack.checked=false;queueReview(key);}
        if(input.tagName==='SELECT')finishReviewEdit();
      });
    }
    // Escolha sempre explícita na conferência; código e loja preservados como texto.
    const supplierBox=el('div',null,{gridColumn:'1 / -1',padding:'10px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'8px',background:'var(--pos-ui-bg-f5f9fb, #f5f9fb)'});
    supplierBox.append(el('strong','Fornecedor cadastrado no Protheus *',{fontSize:'12px'}));
    const supplierSearch=el('input'),supplierSelect=el('select'),supplierHint=el('div',null,{fontSize:'11px',marginTop:'5px',color:'var(--pos-ui-text-986014, #986014)'});
    supplierSearch.type='search';supplierSearch.placeholder='Pesquisar código, nome ou loja';supplierSearch.setAttribute('aria-label','Pesquisar cadastro do fornecedor');supplierSelect.setAttribute('aria-label','Fornecedor cadastrado no Protheus');
    for(const n of [supplierSearch,supplierSelect])Object.assign(n.style,{width:'100%',boxSizing:'border-box',height:'34px',marginTop:'6px',border:'1px solid var(--pos-ui-border-bfcfd7, #bfcfd7)',borderRadius:'6px',padding:'5px 8px',fontSize:'12px',background:'var(--pos-ui-bg-fff, #fff)',color:'var(--pos-ui-text-203844, #203844)'});
    supplierBox.append(supplierSearch,supplierSelect,supplierHint);grid.append(supplierBox);
    let supplierChoice=invoiceSupplierMatch(inputMap.issuer.value,inputMap.issuerCnpj.value,supplierCorrelations),supplierManual=false;
    const commissionBox=el('label',null,{gridColumn:'1 / -1',padding:'10px',border:'1px solid var(--pos-ui-border-89b6d0, #89b6d0)',borderRadius:'8px',background:'var(--pos-ui-bg-eaf5fb, #eaf5fb)',display:'flex',alignItems:'center',gap:'9px',fontSize:'13px',fontWeight:'700'});
    const commission=el('input');commission.type='checkbox';commission.style.accentColor='var(--pos-ui-accent-0079b8, #0079b8)';commission.setAttribute('aria-label','Nota de Comissão');const commissionHint=el('span','',{fontSize:'11px',fontWeight:'400'});commissionBox.append(commission,el('span','Nota de Comissão'),commissionHint);grid.append(commissionBox);
    let commissionBusy=false,commissionError='';
    function refreshCommissionAmount(){const mode=commission.checked;const amount=invoiceAmountForMode(analysis,sources,mode,supplierChoice.key);const label=mode?'Valor bruto (R$)':'Valor líquido (R$)';rowMap.netCents.label.textContent=label+' *';inputMap.netCents.setAttribute('aria-label',label);inputMap.netCents.value=formatMoney(amount.value);initial.netCents=inputMap.netCents.value;reasons.netCents=amount.reason;standardHints.netCents=!mode&&analysis.learnedTemplate?.confirmed?.includes('netCents')?'Localizado pelo molde visual aprendido':'';commissionHint.textContent=mode?'Maior valor da nota · pula a criação do pedido de compra.':'Líquido · fluxo normal.';warnings.replaceChildren();const messages=f.warnings.flatMap(msg=>{if(!mode)return [msg];if(/^Conferência manual:/i.test(msg)){const remaining=msg.replace(/^Conferência manual:\s*/i,'').replace(/\.$/,'').split(',').map(x=>x.trim()).filter(x=>!/^valor líquido$/i.test(x));return remaining.length?['Conferência manual: '+remaining.join(', ')+'.']:[];}return /líquido/i.test(msg)?[]:[msg];});if(mode&&amount.reason)messages.push(amount.reason);warnings.style.display=messages.length?'block':'none';if(messages.length){warnings.append(el('strong','Observações da leitura'));for(const msg of messages)warnings.append(el('div',msg,{marginTop:'3px'}));}}
    function syncCommission(){commission.checked=commissionDefaults[supplierChoice.key]===true;commission.disabled=!supplierChoice.key||commissionBusy;refreshCommissionAmount();}
    syncCommission();
    commission.addEventListener('change',async()=>{if(!supplierChoice.key||commissionBusy)return;const key=supplierChoice.key,desired=commission.checked;commissionBusy=true;commissionError='';commission.disabled=true;for(const n of [supplierSelect,supplierSearch,inputMap.issuer,inputMap.issuerCnpj,inputMap.netCents,inputMap.paymentType])n.disabled=true;ack.checked=false;validate();try{await invoiceCommissionSave(key,desired);if(desired)commissionDefaults[key]=true;else delete commissionDefaults[key];check();manualDefaults.delete('paymentType');refreshEntryDefaults(['paymentType']);refreshCommissionAmount();if(desired&&!api.invoiceGrossAmount(sources).value&&sources.length===1&&raw.pages.some(p=>p.method==='text')&&loadVisual){commissionHint.textContent='Reanalisando o bruto por OCR…';try{await loadVisual();}catch(e){check();diagnosticLogger.log('NF_COR_COMMISSION_OCR_FAILURE','OCR do bruto indisponível.',{error:String(e.message||e)});}check();refreshCommissionAmount();}diagnosticLogger.log('NF_COR_COMMISSION_CHANGED','Preferência do fornecedor atualizada imediatamente.',{key,commission:desired,amount:invoiceReviewMoney(inputMap.netCents.value),selection:desired?api.invoiceGrossAmount(sources):null});}catch(e){commissionError=String(e.message||e);commission.checked=commissionDefaults[key]===true;refreshCommissionAmount();}finally{commissionBusy=false;for(const n of [supplierSelect,supplierSearch,inputMap.issuer,inputMap.issuerCnpj,inputMap.netCents,inputMap.paymentType])n.disabled=false;commission.disabled=!supplierChoice.key;validate();if(activeKey==='netCents')activate('netCents');}});
    const supplierSearchIndex=invoiceSupplierIndex;
    let lastSupplierOptions=null,supplierLimit=100,lastSupplierQuery=null;
    const moreSuppliers=invoiceButton('Mostrar mais fornecedores',false);
    supplierSelect.after(moreSuppliers);
    moreSuppliers.onclick=()=>{supplierLimit+=100;lastSupplierOptions=null;supplierOptions();};
    function supplierOptions(){
      const q=invoiceSupplierFold(supplierSearch.value),old=supplierChoice.key,stamp=JSON.stringify([q,old]);
      if(q!==lastSupplierQuery){supplierLimit=100;lastSupplierQuery=q;}
      if(stamp===lastSupplierOptions&&supplierSelect.value===old)return;
      const fragment=document.createDocumentFragment(),blank=el('option','Selecione um fornecedor…');blank.value='';fragment.append(blank);
      let displayed=0,remaining=0;
      for(const {supplier:s,search} of supplierSearchIndex){
        if(s.key!==old&&q&&!search.includes(q))continue;
        if(s.key!==old&&displayed>=supplierLimit){remaining++;continue;}
        const o=el('option',s.code+' · '+s.name+' · loja '+s.store);o.value=s.key;fragment.append(o);displayed++;
      }
      moreSuppliers.hidden=remaining===0;moreSuppliers.textContent='Mostrar mais fornecedores ('+remaining+' restantes)';
      supplierSelect.replaceChildren(fragment);supplierSelect.value=old;lastSupplierOptions=stamp;
    }
    let speciesManual=false;const manualDefaults=new Set();
    let lastNumberSpecies='',originalNoteNumber=inputMap.number.value;const originalNumberReason=reasons.number;
    function syncReceiptNumber(){
      const rec=inputMap.species.value==='REC';
      if(rec){if(lastNumberSpecies!=='REC')originalNoteNumber=invoiceReviewNumber(inputMap.number.value);inputMap.number.value=invoiceReceiptNumber(inputMap.issueDate.value);inputMap.number.readOnly=true;inputMap.number.title='REC: data de emissão em AAAAMMDD';reasons.number='';standardHints.number='REC: número gerado pela data de emissão (AAAAMMDD).';initial.number=inputMap.number.value;}
      else {if(lastNumberSpecies==='REC'){inputMap.number.value=originalNoteNumber;initial.number=invoiceReviewNumber(f.number??f.suggestions?.number?.value);reasons.number=originalNumberReason;delete standardHints.number;}inputMap.number.readOnly=false;inputMap.number.title='Somente dígitos; completa com zeros à esquerda ao sair do campo.';}
      lastNumberSpecies=inputMap.species.value;
    }
    function refreshEntryDefaults(keys=['entryType','nature','paymentType']){const saved=entryDefaults[supplierChoice.key]||{},isCommission=commissionDefaults[supplierChoice.key]===true;for(const k of keys){if(manualDefaults.has(k))continue;const v=k==='paymentType'?invoicePaymentDefault(saved,isCommission):saved[k]||(k==='entryType'?'003':'');inputMap[k].value=v;initial[k]=v;reasons[k]=v||k==='paymentType'?'':'Informe a natureza correta do fornecedor.';standardHints[k]=k==='paymentType'&&isCommission?'Padrão 01 — Nota de comissão':saved[k]?'Padrão salvo do fornecedor':k==='entryType'?'Padrão 003':k==='paymentType'?'Será solicitado após anexar o PDF.':'';}}
    refreshEntryDefaults();for(const k of ['entryType','nature','paymentType']){inputMap[k].addEventListener('input',()=>manualDefaults.add(k));inputMap[k].addEventListener('change',()=>manualDefaults.add(k));}reasons.dueDate='';standardHints.dueDate='Preenchimento manual obrigatório a cada nota.';
    function refreshSpecies(){const saved=supplierSpecies[supplierChoice.key];const v=saved||speciesGuess.value;inputMap.species.value=v;initial.species=v;reasons.species=saved&&speciesGuess.value&&saved!==speciesGuess.value?'Espécie salva diverge do documento identificado — confira.':v?'':speciesGuess.reason;standardHints.species=saved?'Padrão salvo do fornecedor':v?(v==='REC'?'Recibo identificado':'Nota fiscal identificada'):'';}
    refreshSpecies();inputMap.species.addEventListener('change',()=>{speciesManual=true;ack.checked=false;validate();});
    supplierOptions();
    supplierSearch.addEventListener('input',()=>queueReview('supplierSearch'));
    supplierSearch.addEventListener('change',finishReviewEdit);supplierSearch.addEventListener('blur',finishReviewEdit);
    supplierSelect.addEventListener('pointerdown',finishReviewEdit);supplierSelect.addEventListener('focus',finishReviewEdit);
    commission.addEventListener('pointerdown',finishReviewEdit);commission.addEventListener('focus',finishReviewEdit);
    supplierSelect.addEventListener('change',()=>{const oldKey=supplierChoice.key;supplierManual=true;supplierChoice={key:supplierSelect.value,reason:'Escolhido manualmente — confira.',inferred:true};if(oldKey!==supplierChoice.key){speciesManual=false;refreshSpecies();manualDefaults.clear();refreshEntryDefaults();commissionError='';syncCommission();}ack.checked=false;validate();});
    function refreshSupplierMatch(){const oldKey=supplierChoice.key;supplierManual=false;supplierChoice=invoiceSupplierMatch(inputMap.issuer.value,inputMap.issuerCnpj.value,supplierCorrelations);supplierOptions();if(oldKey!==supplierChoice.key){speciesManual=false;refreshSpecies();manualDefaults.clear();refreshEntryDefaults();commissionError='';syncCommission();}ack.checked=false;}
    form.append(warnings);
    const bar=el('div',null,{display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:'6px',padding:'9px',background:'var(--pos-ui-bg-fff, #fff)',borderBottom:'1px solid var(--pos-ui-border-d5e0e5, #d5e0e5)'});right.append(bar);
    const barTitle=el('strong','Documento original',{fontSize:'13px'});bar.append(barTitle);
    const nav=el('div',null,{display:'flex',alignItems:'center',gap:'5px'});bar.append(nav);
    const prev=invoiceButton('‹',false),next=invoiceButton('›',false),minus=invoiceButton('−',false),plus=invoiceButton('+',false),fit=invoiceButton('Ajustar',false);for(const b of [prev,next,minus,plus,fit])Object.assign(b.style,{minWidth:'30px',height:'29px',padding:'0 9px'});
    const pageLabel=el('span','1 / '+analysis.pageCount,{fontSize:'11px',minWidth:'48px',textAlign:'center'});prev.title='Página anterior';next.title='Próxima página';minus.title='Diminuir zoom';plus.title='Aumentar zoom';nav.append(prev,pageLabel,next,minus,plus,fit);
    const message=el('div','Carregando PDF…',{padding:'6px 10px',fontSize:'11px',color:'var(--pos-ui-text-526b76, #526b76)',minHeight:'16px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)'});right.append(message);
    const view=el('div',null,{flex:'1',minHeight:'0',overflow:'auto',padding:'10px',boxSizing:'border-box',overscrollBehavior:'contain',overflowAnchor:'none',cursor:'grab',userSelect:'none'});view.setAttribute('aria-label','Visualizador PDF');view.title='Role para ampliar ou reduzir. Arraste com o botão esquerdo ou do meio para mover.';right.append(view);
    const sheet=el('div',null,{position:'relative',width:'100%',margin:'0 auto',background:'#fff',boxShadow:'0 2px 8px var(--pos-ui-shadow-aab7bd, #aab7bd)',display:'none'});const canvas=el('canvas',null,{display:'block',width:'100%',height:'auto'}),overlay=el('div',null,{position:'absolute',inset:'0',pointerEvents:'none'});sheet.append(canvas,overlay);view.append(sheet);
    let current=0,zoom=1,preview=null,serial=0,matches=[],previewReady=false;const cache=new Map(),pending=new Map();
    const updateZoom=()=>{if(!preview)return;const availableW=Math.max(80,view.clientWidth-22),availableH=Math.max(80,view.clientHeight-22);const fitted=Math.min(availableW,availableH*preview.width/preview.height);sheet.style.width=Math.max(40,Math.round(fitted*zoom))+'px';};
    const resize=new ResizeObserver(updateZoom);resize.observe(view);
    let drag=null;
    function zoomAt(value,x,y){
      if(!preview||!previewReady||settled)return;
      const target=Math.max(.5,Math.min(3,value));if(Math.abs(target-zoom)<.0001)return;
      const bounds=view.getBoundingClientRect(),before=sheet.getBoundingClientRect();
      const px=x??(bounds.left+view.clientWidth/2),py=y??(bounds.top+view.clientHeight/2);
      const fx=Math.max(0,Math.min(1,(px-before.left)/before.width)),fy=Math.max(0,Math.min(1,(py-before.top)/before.height));
      const anchorX=before.left+fx*before.width,anchorY=before.top+fy*before.height;
      zoom=target;updateZoom();const after=sheet.getBoundingClientRect();
      view.scrollLeft+=after.left+fx*after.width-anchorX;
      view.scrollTop+=after.top+fy*after.height-anchorY;
    }
    view.addEventListener('wheel',e=>{
      e.preventDefault();e.stopPropagation();if(drag||!e.deltaY)return;
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?view.clientHeight:1);
      zoomAt(zoom*Math.exp(-Math.max(-300,Math.min(300,delta))*.0025),e.clientX,e.clientY);
    },{passive:false});
    function endDrag(e){
      if(!drag||(e&&e.pointerId!==drag.id))return;
      const id=drag.id;drag=null;view.style.cursor='grab';
      if(view.hasPointerCapture(id))view.releasePointerCapture(id);
    }
    view.addEventListener('pointerdown',e=>{
      if(settled||!previewReady||drag||e.pointerType!=='mouse'||![0,1].includes(e.button))return;
      const r=view.getBoundingClientRect();if(e.clientX>=r.left+view.clientWidth||e.clientY>=r.top+view.clientHeight)return;
      e.preventDefault();e.stopPropagation();drag={id:e.pointerId,button:e.button,x:e.clientX,y:e.clientY,left:view.scrollLeft,top:view.scrollTop};
      view.style.cursor='grabbing';view.setPointerCapture(e.pointerId);
    });
    view.addEventListener('pointermove',e=>{
      if(!drag||e.pointerId!==drag.id)return;
      if(!(e.buttons&(drag.button===0?1:4))){endDrag(e);return;}
      e.preventDefault();view.scrollLeft=drag.left+drag.x-e.clientX;view.scrollTop=drag.top+drag.y-e.clientY;
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(event,endDrag);
    // Impede o modo de rolagem automática do navegador ao pressionar o botão do meio.
    for(const event of ['mousedown','auxclick'])view.addEventListener(event,e=>{if(e.button===1)e.preventDefault();});
    window.addEventListener('blur',endDragOnBlur);
    function endDragOnBlur(){endDrag();}
    const syncNav=()=>{pageLabel.textContent=(current+1)+' / '+analysis.pageCount;invoiceButtonEnabled(prev,current>0);invoiceButtonEnabled(next,current+1<analysis.pageCount);};
    function drawHighlights(scroll){
      overlay.replaceChildren();if(!preview||!previewReady||!activeKey)return;
      const found=matches.filter(m=>m.page===current);let first=null;
      for(const match of found)for(const run of match.runs){const rect=invoiceReviewRect(run,match.method,preview);if(!rect)continue;const box=el('div',null,{position:'absolute',left:(rect.x*100)+'%',top:(rect.y*100)+'%',width:(rect.w*100)+'%',height:(rect.h*100)+'%',boxSizing:'border-box',background:'rgba(255,226,0,.35)',border:'2px solid #e0a700',borderRadius:'2px',boxShadow:'0 0 0 1px rgba(255,255,255,.7)'});overlay.append(box);if(!first)first=box;}
      message.textContent=first?(matches.length>1?'Ocorrências possíveis destacadas em amarelo. Confira a correspondente.':'Trecho localizado no PDF — confira o destaque amarelo.'):matches.length?'Trecho localizado em outra página.':'Sem trecho correspondente localizado no PDF.';
      if(first&&scroll){const a=first.getBoundingClientRect(),b=view.getBoundingClientRect();if(a.top<b.top+10||a.bottom>b.bottom-10)view.scrollTop+=a.top-b.top-view.clientHeight/3;if(a.left<b.left||a.right>b.right)view.scrollLeft+=a.left-b.left-view.clientWidth/3;}
    }
    async function fetchPage(index){
      if(cache.has(index))return cache.get(index);if(pending.has(index))return pending.get(index);
      const work=(async()=>{const data=await (templatePreview?templatePreview(index):callInvoiceNative('preview',options.path,raw.fingerprint,index));check();if(data.fingerprint!==raw.fingerprint||data.index!==index||!Number.isInteger(data.width)||!Number.isInteger(data.height)||data.width<1||data.height<1||data.width>1800||data.height>1800||!(data.pageWidth>0&&data.pageHeight>0)||typeof data.jpeg!=='string'||data.jpeg.length>740000)throw new Error('Página PDF inválida.');
        if(settled)throw new Error('Conferência encerrada.');cache.set(index,data);while(cache.size>3)cache.delete(cache.keys().next().value);return data;})();pending.set(index,work);try{return await work;}finally{pending.delete(index);}
    }
    async function loadPage(index,scroll=false){
      if(settled)return;endDrag();const ticket=++serial;current=index;preview=null;previewReady=false;validate();syncNav();sheet.style.display='none';overlay.replaceChildren();message.textContent='Carregando página '+(index+1)+'…';
      try{const data=await fetchPage(index);if(ticket!==serial||settled)return;
        const bytes=Uint8Array.from(atob(data.jpeg),c=>c.charCodeAt(0));const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));try{if(ticket!==serial||settled)return;if(bitmap.width!==data.width||bitmap.height!==data.height)throw new Error('Dimensão da imagem divergente.');canvas.width=data.width;canvas.height=data.height;canvas.getContext('2d').drawImage(bitmap,0,0);}finally{bitmap.close();}
        preview=data;previewReady=true;sheet.style.display='block';updateZoom();view.scrollTop=0;view.scrollLeft=0;message.textContent='Passe o mouse sobre um campo para localizar o dado.';drawHighlights(scroll);validate();diagnosticLogger.log('NF_COR_PREVIEW','Página PDF renderizada localmente.',{page:index+1,width:data.width,height:data.height});
      }catch(e){if(ticket!==serial||settled)return;message.textContent='Não foi possível visualizar: '+String(e.message||e);previewReady=false;validate();diagnosticLogger.log('NF_COR_PREVIEW_ERROR','Falha ao renderizar página.',{page:index+1,error:String(e.message||e).slice(0,500)});}
    }
    function activate(key){
      if(settled||saving)return;activeKey=key;highlightWork.cancel();
      if(reviewWork.pending())return;
      if(!key){matches=[];overlay.replaceChildren();if(previewReady)message.textContent='Passe o mouse sobre um campo para localizar o dado.';return;}
      highlightWork.schedule();
    }
    function highlightActive(){
      if(settled||saving||reviewWork.pending())return;
      const key=activeKey,evidenceKey=key==='number'&&inputMap.species.value==='REC'?'issueDate':key;
      if(!evidenceKey)return;
      const lookup=evidenceKey==='netCents'&&commission.checked?'grossCents':evidenceKey,value=inputMap[evidenceKey].value;
      if(evidenceSourceCount!==sources.length){evidenceCache.clear();evidenceSourceCount=sources.length;}
      const stamp=JSON.stringify([lookup,value]);
      if(!evidenceCache.has(stamp)){
        evidenceCache.set(stamp,invoiceReviewMatches(sources,lookup,value));
        if(evidenceCache.size>64)evidenceCache.delete(evidenceCache.keys().next().value);
      }
      matches=evidenceCache.get(stamp);
      if(matches.length&&!matches.some(m=>m.page===current))loadPage(matches[0].page,true);else drawHighlights(true);
    }
    prev.addEventListener('click',()=>{if(current>0)loadPage(current-1);});next.addEventListener('click',()=>{if(current+1<analysis.pageCount)loadPage(current+1);});minus.addEventListener('click',()=>zoomAt(zoom-.25));plus.addEventListener('click',()=>zoomAt(zoom+.25));fit.addEventListener('click',()=>{endDrag();zoom=1;updateZoom();view.scrollLeft=0;view.scrollTop=0;});
    const ack=el('input');ack.type='checkbox';ack.style.accentColor='var(--pos-ui-accent-0079b8, #0079b8)';const ackLabel=el('label',null,{display:'flex',alignItems:'center',gap:'7px',fontSize:'12px',color:'var(--pos-ui-text-304650, #304650)',marginRight:'auto'});ackLabel.append(ack,document.createTextNode('Conferi todos os dados com o PDF original.'));
    const confirm=invoiceButton(options.batchTotal?String(options.batchIndex).padStart(2,'0')+'/'+String(options.batchTotal).padStart(2,'0')+' Confirmar':'Confirmar e consultar pedidos',true);const validation=el('div',null,{fontSize:'11px',color:'var(--pos-ui-text-986014, #986014)',marginTop:'6px',minHeight:'14px'});form.append(validation);
    const blockingNote=el('div',null,{display:'none',flexBasis:'100%',padding:'8px 10px',boxSizing:'border-box',border:'1px solid var(--pos-ui-border-d8a54f, #d8a54f)',background:'var(--pos-ui-bg-fff4df, #fff4df)',color:'var(--pos-ui-text-80510b, #80510b)',fontSize:'12px',fontWeight:'700',borderRadius:'7px'});blockingNote.setAttribute('role','status');let lastBlock='';
    Object.assign(controls.style,{display:'flex',justifyContent:'flex-end',gap:'10px',flexShrink:'0',alignItems:'center',flexWrap:'wrap',marginTop:'12px'});controls.prepend(blockingNote,ackLabel);controls.append(confirm);
    function validate(){
      syncReceiptNumber();
      const values=Object.fromEntries(Object.entries(inputMap).map(([k,v])=>[k,v.value.trim()]));const result=invoiceReviewValidate(values,f);
      const wrongCompany=analysis.companyMismatch||invoiceCompanyMismatch(f);if(wrongCompany){result.errors.environment=wrongCompany;result.valid=false;}
      const chosen=invoiceSupplierByKey.get(supplierSelect.value),id=invoiceSupplierCnpj(values.issuerCnpj),saved=id&&supplierCorrelations[id];
      if(!id){result.errors.issuerCnpj='CNPJ do emitente inválido (dígitos verificadores).';result.valid=false;}
      if(!chosen){result.errors.supplierKey='Selecione o fornecedor cadastrado.';result.valid=false;}
      result.fields.supplierKey=chosen?.key||'';result.fields.commission=commission.checked;
      if(commissionError){result.valid=false;result.errors.commission=commissionError;}
      confirm.textContent=options.batchTotal?String(options.batchIndex).padStart(2,'0')+'/'+String(options.batchTotal).padStart(2,'0')+' Confirmar':commission.checked||options.skipPurchase?'Confirmar e consultar entrada':'Confirmar e consultar pedidos';
      supplierHint.textContent=(chosen&&saved&&saved.key!==chosen.key?'A confirmação substituirá a correlação anterior deste CNPJ. ': '')+supplierChoice.reason;
      const supplierAttention=!chosen||supplierChoice.inferred||!!(saved&&saved.key!==chosen.key);
      supplierHint.style.color=supplierAttention?'var(--pos-ui-text-986014, #986014)':'var(--pos-ui-text-36815a, #36815a)';supplierSelect.style.borderColor=supplierAttention?'var(--pos-ui-border-d8a54f, #d8a54f)':'var(--pos-ui-border-bfcfd7, #bfcfd7)';
      // Padrões e vencimento obrigatório não são divergências do PDF.
      const attentionFields=[];
      for(const [key,input] of Object.entries(inputMap)){
        const err=result.errors[key],edited=input.value!==initial[key],reason=['dueDate','paymentType'].includes(key)?'':edited?'Editado manualmente — conferir.':reasons[key];
        const warn=!!(err||reason);
        if(warn&&!['dueDate','paymentType'].includes(key))attentionFields.push(key);
        rowMap[key].hint.textContent=err||reason||(key==='paymentType'?(values.paymentType?(edited?'Tipo de pagamento escolhido':standardHints[key]):'Será solicitado após anexar o PDF.'):key==='dueDate'&&result.datePolicy.dueDate?(result.datePolicy.adjusted?'Emissão no Protheus: '+result.datePolicy.issueDate+' (mesmo mês da emissão original).':'Vencimento informado'):standardHints[key])||(key==='number'?'Identificado — 9 dígitos':'Identificado');
        rowMap[key].hint.style.color=warn?(key==='dueDate'?'var(--pos-ui-text-886a12, #886a12)':'var(--pos-ui-text-986014, #986014)'):'var(--pos-ui-text-36815a, #36815a)';rowMap[key].box.style.background=warn?(key==='dueDate'?'var(--pos-ui-bg-fff9dd, #fff9dd)':'var(--pos-ui-bg-fff9ee, #fff9ee)'):'var(--pos-ui-bg-fff, #fff)';input.style.borderColor=warn?(key==='dueDate'?'var(--pos-ui-border-d5b64d, #d5b64d)':'var(--pos-ui-border-d8a54f, #d8a54f)'):'var(--pos-ui-border-bfcfd7, #bfcfd7)';input.setAttribute('aria-invalid',err?'true':'false');
      }
      const readingAttention=warnings.style.display!=='none'&&warnings.childElementCount>0;
      result.requiresAck=attentionFields.length>0||supplierAttention||readingAttention;
      ack.required=result.requiresAck;
      ack.disabled=!result.requiresAck||settled||saving||commissionBusy||reviewWork.pending();
      if(!result.requiresAck)ack.checked=false;
      ackLabel.style.opacity=ack.disabled?'.55':'1';ackLabel.style.cursor=ack.disabled?'not-allowed':'pointer';
      ackLabel.title=result.requiresAck?'Obrigatório: há dados para conferir.':'Desativado: nenhum dado exige conferência adicional.';
      supplierSelect.setAttribute('aria-invalid',chosen?'false':'true');
      validation.textContent=commissionBusy?'Atualizando a preferência e o valor…':commissionError?commissionError:!result.valid?(wrongCompany||result.errors.environment||result.datePolicy.error||'Preencha/corrija todos os campos obrigatórios.'):!previewReady?'A visualização do PDF precisa estar disponível.':result.requiresAck&&!ack.checked?'Confirme a conferência com o documento.':'Dados prontos para confirmação.';
      const blocked=wrongCompany||result.errors.environment||(!result.valid?Object.entries(result.errors).map(([k,v])=>(rowMap[k]?.label?.textContent|| (k==='supplierKey'?'Fornecedor':'Conferência'))+': '+v).join(' | '):'');
      blockingNote.textContent=blocked?(wrongCompany?'Empresa incorreta: '+wrongCompany+' Abra a rotina no ambiente indicado na nota.':'Confirmação bloqueada: '+blocked):'';blockingNote.style.display=blocked?'block':'none';confirm.title=blocked||'';
      if(blocked!==lastBlock){lastBlock=blocked;if(blocked)diagnosticLogger.log('NF_REVIEW_BLOCKED','Conferência bloqueada; nenhum lançamento autorizado.',{environment:invoiceCompanyCode(),wrongCompany:!!wrongCompany,fields:Object.keys(result.errors)});}
      invoiceButtonEnabled(confirm,result.valid&&previewReady&&(!result.requiresAck||ack.checked)&&!settled&&!saving&&!commissionBusy&&!reviewWork.pending());return result;
    }
    ack.addEventListener('change',validate);subtitle.textContent='Revise os dados e o fornecedor. Notas de comissão usam o bruto e seguem diretamente ao Documento de Entrada.';
    // Só pede uma posição quando o valor confirmado aparece mais de uma vez sem distinção segura.
    function chooseTeachingPosition(key,candidates){
      return new Promise(resolve=>{
        if(controller.signal.aborted||settled){resolve(null);return;}
        const layer=el('div',null,{position:'absolute',inset:'0',zIndex:'10',background:'rgba(15,27,34,.45)',display:'flex',alignItems:'center',justifyContent:'center',padding:'16px'});
        const box=el('div',null,{background:'var(--pos-ui-bg-fff, #fff)',borderRadius:'10px',padding:'16px',width:'min(660px,95%)',maxHeight:'90%',overflow:'auto',boxSizing:'border-box',boxShadow:'0 12px 40px var(--pos-ui-shadow-43515a, #43515a)'});
        const label={issueDate:'Data de emissão',netCents:'Valor líquido',grossCents:'Valor bruto',number:'Número da nota'}[key]||key;
        box.append(el('strong','Ensinar molde — '+label),el('p','O dado aparece em mais de um lugar. Selecione a posição correta no documento ou ignore este aprendizado.',{fontSize:'12px'}));
        const skip=invoiceButton('Ignorar aprendizado deste campo',false);box.append(skip);
        const close=selection=>{controller.signal.removeEventListener('abort',abort);layer.remove();resolve(selection);};const abort=()=>close(null);controller.signal.addEventListener('abort',abort,{once:true});skip.onclick=()=>close(null);
        for(const candidate of candidates){const r=candidate.region,button=invoiceButton('Página '+(r.page+1)+' · '+Math.round(r.rect.y*100)+'% da altura — Selecionar',false);Object.assign(button.style,{height:'auto',minHeight:'36px',width:'100%',whiteSpace:'normal',textAlign:'left',marginTop:'8px'});
          const detail=el('div',candidate.context||'Trecho identificado',{fontSize:'11px',padding:'4px 0',overflowWrap:'anywhere'});const crop=el('canvas',null,{display:'none',width:'100%',maxHeight:'90px',objectFit:'contain',border:'1px solid var(--pos-ui-border-e4eaee, #e4eaee)'});box.append(button,detail,crop);button.onclick=()=>close(candidate);
          fetchPage(r.page).then(async d=>{if(!layer.isConnected)return;const bmp=await createImageBitmap(new Blob([Uint8Array.from(atob(d.jpeg),c=>c.charCodeAt(0))],{type:'image/jpeg'}));try{if(!layer.isConnected)return;const y=Math.max(0,Math.floor((r.rect.y-.012)*bmp.height)),h=Math.min(bmp.height-y,Math.max(12,Math.ceil((r.rect.h+.024)*bmp.height)));crop.width=bmp.width;crop.height=h;const ctx=crop.getContext('2d');ctx.drawImage(bmp,0,y,bmp.width,h,0,0,bmp.width,h);ctx.strokeStyle='#e0a700';ctx.lineWidth=3;ctx.strokeRect(r.rect.x*bmp.width,r.rect.y*bmp.height-y,r.rect.w*bmp.width,r.rect.h*bmp.height);crop.style.display='block';}finally{bmp.close();}}).catch(()=>{});
        }
        layer.append(box);card.parentElement.append(layer);
      });
    }
    return new Promise((resolve,reject)=>{
      const cleanup=()=>{settled=true;reviewWork.cancel();highlightWork.cancel();evidenceCache.clear();serial++;endDrag();window.removeEventListener('blur',endDragOnBlur);resize.disconnect();cache.clear();pending.clear();overlay.replaceChildren();canvas.width=1;canvas.height=1;controller.signal.removeEventListener('abort',cancel);};
      const cancel=()=>{if(settled)return;cleanup();backdropRemove();reject(new Error('Conferência cancelada.'));};
      const backdropRemove=()=>card.parentElement?.remove();
      controller.signal.addEventListener('abort',cancel,{once:true});
      confirm.addEventListener('click',async()=>{if(settled||confirm.disabled||reviewWork.pending())return;try{check();const result=validate();if(!result.valid||!previewReady||(result.requiresAck&&!ack.checked)||saving||commissionBusy)return;const edited=Object.keys(inputMap).filter(k=>inputMap[k].value!==initial[k]);saving=true;invoiceButtonEnabled(confirm,false);for(const input of [...Object.values(inputMap),supplierSearch,supplierSelect,ack,commission])input.disabled=true;const chosen=await invoiceSupplierSave(result.fields,supplierCorrelations);check();result.fields.supplierCode=chosen.code;result.fields.supplierStore=chosen.store;try{const learned=await invoiceTemplateLearn(sources,result.fields,analysis,fetchPage,check,chooseTeachingPosition,initial);diagnosticLogger.log('NF_COR_TEMPLATE_LEARN','Aprendizado visual após conferência humana.',learned);}catch(e){check();diagnosticLogger.log('NF_COR_TEMPLATE_LEARN_ERROR','Aprendizado opcional indisponível; conferência preservada.',{error:String(e.message||e).slice(0,500)});}check();diagnosticLogger.log('NF_COR_SUPPLIER_CONFIRMED','Correlação persistida localmente após conferência.',{code:chosen.code,store:chosen.store,method:supplierManual?'manual':supplierChoice.reason,species:result.fields.species,entryType:result.fields.entryType,nature:result.fields.nature,dueDate:result.fields.dueDate});diagnosticLogger.log('NF_COR_REVIEW_CONFIRMED','Conferência confirmada, sem gravar no ERP.',{editedFields:edited,reviewedFields:Object.keys(reasons).filter(k=>reasons[k]),requiresAck:result.requiresAck,acknowledged:ack.checked,environment:invoiceCompanyCode()});cleanup();backdropRemove();resolve(result.fields);}catch(e){cleanup();backdropRemove();reject(e);}});
      if(controller.signal.aborted){cancel();return;}validate();loadPage(0);
    });
  }

  function invoicePurchasePrompt(controller,title,message,accept,review,alternative){
    return new Promise((resolve,reject)=>{
      const {backdrop,card,subtitle}=invoiceModal(title,message);
      if(review){Object.assign(backdrop.style,{background:'transparent',pointerEvents:'none',alignItems:'flex-end',justifyContent:'flex-end',padding:'16px'});Object.assign(card.style,{pointerEvents:'auto',width:'min(460px,92vw)',maxHeight:'65vh',overflow:'auto'});card.setAttribute('aria-modal','false');}
      const detail=document.createElement('div');Object.assign(detail.style,{fontSize:'12px',lineHeight:'1.55',whiteSpace:'pre-wrap',margin:'8px 0 14px'});card.append(detail);
      const actions=document.createElement('div');Object.assign(actions.style,{display:'flex',gap:'10px',justifyContent:'flex-end'});const cancel=invoiceButton('Cancelar',false),confirm=invoiceButton(accept,true);actions.append(cancel);const other=alternative?invoiceButton(alternative,false):null;if(other)actions.append(other);actions.append(confirm);card.append(actions);
      actions.style.flexWrap='wrap';
      let settled=false,timer=null;const cleanup=()=>{settled=true;if(timer)clearInterval(timer);controller.signal.removeEventListener('abort',abort);backdrop.remove();};
      const abort=()=>{if(!settled){cleanup();reject(api.makeAbortError());}};
      const refresh=()=>{if(!review)return null;const r=review();const v=r.values;detail.textContent=v?.items?['Fornecedor: '+v.supplier+' · Condição: '+v.condition,...v.items.map(r=>r.item+' · Produto '+r.product+' · Qtd '+r.quantity/100+' · '+(r.total/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+' · Armazém '+(r.warehouse||'PREENCHER')+' · CC '+(r.center||'PREENCHER')),'Total do pedido: '+(v.total/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})].join('\n'):v?['Fornecedor: '+v.supplier+' · Condição: '+v.condition,'Produto: '+v.product+' · Quantidade: '+(v.quantity==null?'—':v.quantity/100),'Preço unitário: '+((v.price||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),'Total: '+((v.total||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),'Centro de custo: '+(v.center||'Não preenchido'),'Armazém: '+(v.warehouse||'Preencha manualmente no pedido')].join('\n'):'Formulário indisponível.';if(!r.ok)detail.textContent+='\n\nConferir: '+r.errors.join(', ');detail.style.color=r.ok?'var(--pos-ui-text-203844, #203844)':'var(--pos-ui-text-986014, #986014)';invoiceButtonEnabled(confirm,r.ok);return r;};
      cancel.onclick=()=>{runningAbortOrigin='user-invoice-cancel';controller.abort();};if(other)other.onclick=()=>{if(settled)return;cleanup();resolve(false);};confirm.onclick=()=>{if(settled)return;const r=refresh();if(review&&!r?.ok)return;cleanup();resolve(review?r.values:true);};
      controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted){abort();return;}if(review){refresh();timer=setInterval(refresh,500);}
    });
  }

  function chooseInvoiceEntryPurchase(controller,rows){return new Promise((resolve,reject)=>{const {backdrop,card}=invoiceModal('Escolher pedido de compra','Confirme o pedido exato a vincular. A igualdade de valor não garante que seja a mesma nota.');const select=document.createElement('select');select.style.cssText='width:100%;padding:8px;margin:10px 0';select.add(new Option('Selecione o pedido…',''));for(const r of rows)select.add(new Option(r.number+' / item '+r.item+' / '+r.product+' / '+(r.price/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),r.number+'|'+r.item));card.append(select);const bar=document.createElement('div');bar.style.cssText='display:flex;gap:10px;justify-content:flex-end';const cancel=invoiceButton('Cancelar',false),ok=invoiceButton('Vincular pedido',true);bar.append(cancel,ok);card.append(bar);invoiceButtonEnabled(ok,false);let done=false;const cleanup=()=>{done=true;controller.signal.removeEventListener('abort',abort);backdrop.remove();};const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};select.onchange=()=>invoiceButtonEnabled(ok,!!select.value);cancel.onclick=()=>controller.abort();ok.onclick=()=>{if(!done&&select.value){const value=select.value;cleanup();resolve(value);}};controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted)abort();});}

  function invoiceBatchDuplicatePrompt(controller,message,number){
    return new Promise((resolve,reject)=>{
      const {backdrop,card}=invoiceModal('Possível documento duplicado',message);
      const bar=document.createElement('div');bar.style.cssText='display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end';
      const cancel=invoiceButton('Cancelar',false),skip=invoiceButton('Pular nota',true);
      const include=number?invoiceButton('Incluir como '+number,false):null;
      bar.append(cancel);if(include)bar.append(include);bar.append(skip);card.append(bar);
      let done=false;const cleanup=()=>{done=true;controller.signal.removeEventListener('abort',abort);backdrop.remove();};
      const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};
      const choose=value=>{if(done||controller.signal.aborted)return;cleanup();resolve(value);};
      cancel.onclick=()=>{runningAbortOrigin='user-invoice-cancel';controller.abort();};skip.onclick=()=>choose('skip');if(include)include.onclick=()=>choose('include');
      controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted)abort();else skip.focus();
    });
  }

  function chooseInvoicePayment(controller,initial,wanted){return new Promise((resolve,reject)=>{
    const {backdrop,card}=invoiceModal(initial==='03'?'Linha digitável do boleto':'Tipo de Pagto não informado, selecione:', 'Documento '+wanted.number+' · Fornecedor '+wanted.supplier+' · Informe a forma de pagamento desta nota.');
    const select=invoicePaymentSelect(document.createElement('select'),'Selecione…');select.setAttribute('aria-label','Tipo Pagto');select.style.cssText='width:100%;padding:8px;margin:0 0 12px';select.value=invoicePaymentTypeValid(initial)?initial:'';
    const box=document.createElement('label');box.style.cssText='display:flex;flex-direction:column;gap:5px;font-size:12px;margin-bottom:12px';box.append(document.createTextNode('Linha digitável do boleto'));
    const line=document.createElement('input');line.type='text';line.inputMode='numeric';line.autocomplete='off';line.spellcheck=false;line.setAttribute('aria-label','Linha digitável');line.placeholder='Cole ou digite a linha completa';line.style.cssText='width:100%;padding:8px;box-sizing:border-box';
    const hint=document.createElement('div');hint.style.cssText='font-size:11px;color:var(--pos-ui-text-986014, #986014)';box.append(line,hint);
    const bar=document.createElement('div');bar.style.cssText='display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end';const cancel=invoiceButton('Cancelar',false),skip=invoiceButton('03 — Ignorar linha dig.',false),ok=invoiceButton('Confirmar',true);skip.title='Manter tipo 03, sem digitar ou apagar a linha do boleto desta nota';bar.append(cancel,skip,ok);card.append(select,box,bar);
    let done=false;const digits=()=>line.value.replace(/[.\s-]/g,'');
    const refresh=()=>{const boleto=select.value==='03';box.style.display=boleto?'flex':'none';line.required=boleto;line.disabled=!boleto;hint.textContent=digits().length+' dígitos — boleto bancário: 47; arrecadação: 48 (inicia com 8).';invoiceButtonEnabled(ok,invoicePaymentTypeValid(select.value)&&(!boleto||api.invoicePaymentLineValid(digits())));};
    select.onchange=()=>{if(select.value!=='03')line.value='';refresh();if(select.value==='03')line.focus();};line.oninput=refresh;
    const cleanup=()=>{done=true;controller.signal.removeEventListener('abort',abort);backdrop.remove();};const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};
    cancel.onclick=()=>controller.abort();skip.onclick=()=>{if(done||controller.signal.aborted)return;cleanup();resolve({paymentType:'03',line:'',ignoreLine:true});};ok.onclick=()=>{refresh();if(done||ok.disabled)return;const result={paymentType:select.value,line:select.value==='03'?digits():'',ignoreLine:false};cleanup();resolve(result);};controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted){abort();return;}refresh();
  });}

  function waitInvoicePurchaseApproval(controller,homeReady){
    return new Promise((resolve,reject)=>{
      const button=invoiceButton('Pedido de compra aprovado',true);button.style.width='100%';button.style.marginTop='8px';
      const note=document.createElement('div');Object.assign(note.style,{fontSize:'11px',color:'var(--pos-ui-text-986014, #986014)',marginTop:'6px'});note.setAttribute('role','alert');
      const row=document.createElement('div');row.setAttribute('data-positiva-invoice-editor','');row.append(button,note);debugPanel.append(row);showDebugPanel();
      let done=false;const cleanup=()=>{done=true;row.remove();controller.signal.removeEventListener('abort',abort);};const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};
      button.onclick=()=>{if(done)return;if(!homeReady()){note.textContent='Volte à tela inicial do Protheus (menu Atualizações) e só então confirme aqui.';diagnosticLogger.log('NF_COR_APPROVAL_HOME_BLOCKED','Retomada recusada fora da tela inicial.',{});return;}cleanup();resolve(true);};
      controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted)abort();
    });
  }

  function waitInvoiceManualAttachment(controller,fileName,readState,clicked){
    return new Promise((resolve,reject)=>{
      const row=document.createElement('div');row.setAttribute('data-positiva-invoice-editor','');row.style.cssText='margin-top:8px;border-top:1px solid var(--pos-ui-border-d8e1e6, #d8e1e6);padding-top:8px';
      const instructions=document.createElement('div');instructions.style.cssText='font-size:11px;overflow-wrap:anywhere';instructions.textContent=(clicked?'Selecione o PDF na janela Abrir.':'Se a janela não abriu, clique em Selecionar no Wizard.')+' Arquivo: '+fileName+'. Clique em Continuar ou aguarde a detecção do upload completo.';
      const button=invoiceButton('Continuar',true);button.style.width='100%';button.style.marginTop='8px';
      const note=document.createElement('div');note.style.cssText='font-size:11px;color:var(--pos-ui-text-986014, #986014);margin-top:6px;overflow-wrap:anywhere';note.setAttribute('role','alert');
      row.append(instructions,button,note);debugPanel.append(row);showDebugPanel();
      let done=false,timer=null,deadline=null,lastUpload='',waitingAtZero=false;
      const cleanup=()=>{done=true;if(timer!==null)clearInterval(timer);row.remove();controller.signal.removeEventListener('abort',abort);};
      const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};
      const read=(upload=false)=>{try{return invoiceEnvironmentConfirmed()?readState(upload):null;}catch(_){return null;}};
      const resume=(automatic,state)=>{
        if(done||controller.signal.aborted)return;
        if(!state?.ok){if(!automatic){note.textContent=!state?.sameWizard?'Mantenha o Wizard original aberto. Se fechou, cancele a automação e confira Conhecimento.':state.object?'Confira o PDF selecionado e aguarde o botão Avançar ficar disponível.':'Selecione o PDF no Wizard antes de continuar.';diagnosticLogger.log('NF_COR_ATTACHMENT_MANUAL_BLOCKED','Retomada recusada: arquivo ou tela não confirmados.',{sameWizard:!!state?.sameWizard,objectPresent:!!state?.object});}return;}
        diagnosticLogger.log('NF_COR_ATTACHMENT_CONTINUE','Retomada do anexo com PDF e Wizard confirmados.',{automatic,fileName});cleanup();resolve(true);
      };
      const reset=()=>{deadline=null;waitingAtZero=false;button.textContent='Continuar';};
      const poll=()=>{
        if(done||controller.signal.aborted)return;
        const state=read(true),upload=state?.upload;
        const key=upload?.visible?String(upload.percent??'indeterminado')+':'+!!upload.complete+':'+!!upload.ambiguous:'ausente';
        if(key!==lastUpload){lastUpload=key;diagnosticLogger.log('NF_ATTACHMENT_UPLOAD_STATE','Estado da janela de upload observada.',{fileName,...upload,sameWizard:!!state?.sameWizard,correctFile:!!state?.correctFile,ready:!!state?.ok});}
        if(!state?.originalWizardPresent||state.otherWizard||(state.object&&!state.correctFile)||(upload?.visible&&!upload.complete)||(!state.sameWizard&&!upload?.complete)){reset();return;}
        if(upload?.complete&&deadline===null){deadline=Date.now()+5000;note.textContent='Upload 100% identificado. Retomada automática após conferência do PDF.';diagnosticLogger.log('NF_ATTACHMENT_COUNTDOWN','Upload completo identificado; iniciando cinco segundos.',{fileName});}
        if(deadline===null)return;
        const remaining=Math.max(0,Math.ceil((deadline-Date.now())/1000));button.textContent='Continuar '+remaining;
        if(remaining===0){
          if(state.ok){resume(true,state);return;}
          if(!waitingAtZero){waitingAtZero=true;note.textContent='Aguardando confirmação do PDF e do botão Avançar.';diagnosticLogger.log('NF_ATTACHMENT_COUNTDOWN_WAIT','Tempo concluído; aguardando Wizard seguro.',{fileName});}
        }
      };
      button.onclick=()=>resume(false,read());
      controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted){abort();return;}
      timer=setInterval(poll,350);poll();
    });
  }

  async function invoiceAutomaticReview(analysis,sources,options,check){
    if(analysis.learnedTemplate?.used?.length)throw Error('NF: dados recuperados por molde visual exigem conferência humana. Execute com conferência inicial habilitada.');
    const f=analysis.fields,correlations=await invoiceSupplierLoad(),speciesBySupplier=await invoiceSpeciesLoad(),defaults=await invoiceEntryDefaultsLoad();check();
    const get=k=>f[k]??f.suggestions?.[k]?.value??'';
    const choice=invoiceSupplierMatch(get('issuer'),get('issuerCnpj'),correlations),supplier=invoiceSupplierByKey.get(choice.key),saved=defaults[choice.key]||{};
    const commission=(await invoiceCommissionLoad())[choice.key]===true;check();const species=speciesBySupplier[choice.key]||invoiceSpeciesGuess(analysis,sources).value,issueDate=String(get('issueDate')).trim(),amount=invoiceAmountForMode(analysis,sources,commission,choice.key),cents=amount.value;
    const values={number:species==='REC'?invoiceReceiptNumber(issueDate):invoiceReviewNumber(get('number')),issueDate,issuer:String(get('issuer')).trim(),issuerCnpj:String(get('issuerCnpj')),recipient:String(get('recipient')).trim(),recipientCnpj:String(get('recipientCnpj')),environment:String(get('environment')),species,series:'E',entryType:saved.entryType||'003',nature:saved.nature||'',paymentType:invoicePaymentDefault(saved,commission),dueDate:options.automaticDueDate||'',netCents:Number.isSafeInteger(cents)?(cents/100).toFixed(2).replace('.',','):''};
    const result=invoiceReviewValidate(values,f);
    if(!invoiceSupplierCnpj(values.issuerCnpj))result.errors.issuerCnpj='CNPJ do emitente inválido.';
    if(!supplier)result.errors.supplierKey='Fornecedor não identificado de forma única.';
    if(commission&&amount.requiresReview)result.errors.netCents=amount.reason;
    if(commission)diagnosticLogger.log('NF_COR_GROSS_MAX','Seleção do bruto pelo maior valor monetário.',amount);
    const wrongCompany=analysis.companyMismatch||invoiceCompanyMismatch(f);if(wrongCompany)result.errors.environment=wrongCompany;
    if(Object.keys(result.errors).length)throw Error('NF: conferência automática incompleta: '+Object.values(result.errors).join(' ')+' Execute com conferência inicial habilitada.');
    result.fields.supplierKey=supplier.key;result.fields.commission=commission;
    const chosen=await invoiceSupplierSave(result.fields,correlations);check();result.fields.supplierCode=chosen.code;result.fields.supplierStore=chosen.store;
    diagnosticLogger.log('NF_COR_AUTO_REVIEW','Análise aceita pelo modo automático configurado, sem confirmação humana.',{code:chosen.code,store:chosen.store,method:choice.reason,species,entryType:values.entryType,nature:values.nature,dueDate:values.dueDate,suggestions:Object.keys(f.suggestions||{}),reviewFields:Object.keys(f.reviewFields||{})});
    return result.fields;
  }
  async function invoiceExpressReview(analysis,sources,options,check,manual){
    try{return await invoiceAutomaticReview(analysis,sources,options,check);}
    catch(e){check();if(!/^NF: (dados recuperados por molde visual|conferência automática incompleta)/.test(String(e.message||e)))throw e;
      diagnosticLogger.log('NF_EXPRESS_REVIEW_REQUIRED','Express: dados precisam de conferência antes de gravar.',{reason:String(e.message||e)});return manual();}
  }
  function invoiceExpressEmptyScan(){return {recent:[],matches:[],occupiedNumbers:[],records:[],allRecords:[],count:0,express:true};}
  async function invoiceConfirmation(policy,key,controller,title,message,accept,review,alternative){
    if(controller.signal.aborted)throw api.makeAbortError();
    if(!policy[key])return invoicePurchasePrompt(controller,title,message,accept,review,alternative);
    if(review){const result=review();if(!result?.ok)throw Error('NF: conferência automática bloqueada: '+(result?.errors||['Formulário indisponível']).join(', '));diagnosticLogger.log('NF_COR_CONFIRMATION_SKIPPED','Confirmação humana dispensada; validação automática aprovada.',{key,values:result.values});return result.values;}
    diagnosticLogger.log('NF_COR_CONFIRMATION_SKIPPED','Confirmação dispensada conforme configuração; resposta afirmativa.',{key});return true;
  }
  // Lote: primeiro confirmar todos os PDFs, depois consultar, autorizar, gravar e anexar.
  // Agrupa pela data operacional (já validada), mesmo quando as notas não são consecutivas.
  // Não altera a ordem da conferência nem o índice/identidade de cada PDF.
  function invoiceBatchGroups(list,preferredDate){
    const byDate=new Map();
    for(const x of list){const date=x.fields.issueDate;if(!byDate.has(date))byDate.set(date,[]);byDate.get(date).push(x);}
    if(byDate.has(preferredDate)){const first=byDate.get(preferredDate);byDate.delete(preferredDate);return [first,...byDate.values()];}
    return [...byDate.values()];
  }
  function invoiceBatchPurchasePlan(notes,mergeSuppliers,preferredDate){
    const dateKey=s=>s.split('/').reverse().join('');const buckets=new Map();
    for(const x of notes){const f=x.fields,key=f.supplierKey+(mergeSuppliers.has(f.supplierKey)?'':'|'+f.issueDate);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(x);}
    const orders=[...buckets.values()].map(items=>{const oldest=items.map(x=>x.fields.issueDate).sort((a,b)=>dateKey(a).localeCompare(dateKey(b)))[0];return {items,fields:{...items[0].fields,issueDate:oldest}};});
    return invoiceBatchGroups(orders,preferredDate);
  }
  function invoiceBatchLabel(x){const f=x.fields;return String(x.index).padStart(2,'0')+' · '+f.issuer+' · NF '+f.number+' · '+(f.netCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
  function invoiceBatchPurchaseChoice(controller,notes){
    return new Promise((resolve,reject)=>{
      const {backdrop,card,subtitle}=invoiceModal('Pedidos de compra — conferência do lote','Marque os novos pedidos. Existentes desmarcados serão usados; notas sem pedido desmarcadas ficarão fora do lote.');
      Object.assign(card.style,{width:'min(900px,94vw)',maxHeight:'88vh',display:'flex',flexDirection:'column'});
      const list=document.createElement('div'),bar=document.createElement('div');
      list.style.cssText='display:grid;gap:7px;overflow:auto;min-height:0';
      bar.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:16px';card.append(list,bar);
      const eligible=notes.filter(x=>['missing','existing'].includes(x.purchaseState)&&!x.fields.commission);
      const missing=eligible.filter(x=>x.purchaseState==='missing'),existing=eligible.filter(x=>x.purchaseState==='existing');
      const chosen=new Set(missing),refreshRows=[];
      const cancel=invoiceButton('Cancelar',false),authorize=invoiceButton('Criar novos pedidos',true);
      const reuse=invoiceButton(existing.length?'Usar existentes e avançar':'Avançar para Documento de Entrada',false);
      let settled=false;
      const cleanup=()=>{settled=true;controller.signal.removeEventListener('abort',abort);backdrop.remove();};
      const abort=()=>{if(!settled){cleanup();reject(api.makeAbortError());}};
      const finish=selection=>{if(settled||controller.signal.aborted)return;cleanup();resolve(new Set(selection));};
      const refresh=()=>{
        const duplicates=[...chosen].some(x=>x.purchaseState==='existing');
        authorize.textContent=(duplicates?'Autorizar possível duplicidade':'Criar novos pedidos')+' ('+chosen.size+')';
        invoiceButtonEnabled(authorize,chosen.size>0);refreshRows.forEach(f=>f());
      };
      for(const x of notes){
        const row=document.createElement('label'),info=document.createElement('div'),state=document.createElement('div');
        row.style.cssText='display:flex;align-items:center;gap:12px;padding:11px 14px;border:1px solid var(--pos-ui-border-d8e4eb, #d8e4eb);border-radius:8px;font:13px Arial,sans-serif;line-height:1.45';
        const known=x.purchaseState==='existing',allowed=eligible.includes(x);
        const description=!allowed?(x.fields.commission?'Comissão · pedido já realizado':'Pedido já realizado'):known?'Pedido existente: '+x.known.map(r=>r.number+' / '+r.item).join(', '):'Sem pedido';
        refreshRows.push(()=>{
          const duplicate=known&&chosen.has(x);
          state.textContent=description+(duplicate?' · Criar outro (risco de duplicidade)':allowed&&chosen.has(x)?' · Criar pedido':known?' · Utilizar existente':allowed?' · Fora do lote':'');
          state.style.color=duplicate?'var(--pos-ui-text-954900, #954900)':!allowed||known?'var(--pos-ui-text-236247, #236247)':'var(--pos-ui-text-855100, #855100)';
          row.style.background=duplicate?'var(--pos-ui-bg-fff1dd, #fff1dd)':'var(--pos-ui-bg-f4f8fa, #f4f8fa)';
        });
        if(allowed){const input=document.createElement('input');input.type='checkbox';input.checked=chosen.has(x);input.onchange=()=>{if(input.checked)chosen.add(x);else chosen.delete(x);refresh();};row.append(input);row.style.cursor='pointer';}
        info.append(invoiceBatchLabel(x),state);row.append(info);list.append(row);
      }
      bar.append(cancel);
      if(eligible.length)bar.append(authorize);
      if(missing.length<notes.length){
        if(missing.length)reuse.textContent+=' (pular '+missing.length+' sem pedido)';
        reuse.onclick=()=>finish([]);bar.append(reuse);
      }
      authorize.onclick=()=>{if(chosen.size&&!authorize.disabled)finish(chosen);};
      cancel.onclick=()=>{if(!settled){runningAbortOrigin='user-invoice-cancel';controller.abort();}};
      controller.signal.addEventListener('abort',abort,{once:true});
      if(controller.signal.aborted){abort();return;}
      refresh();
    });
  }
  function waitInvoiceBatchApproval(controller,notes,homeReady){return new Promise((resolve,reject)=>{
    const box=document.createElement('div');box.setAttribute('data-positiva-invoice-editor','');box.style.cssText='display:grid;gap:5px;margin-top:8px;max-height:40vh;overflow:auto';
    const note=document.createElement('div');note.style.cssText='font-size:11px;color:var(--pos-ui-text-986014, #986014)';note.textContent='Confirme apenas pedidos já aprovados no Protheus.';box.append(note);
    let done=false;const cleanup=()=>{done=true;box.remove();controller.signal.removeEventListener('abort',abort);};const abort=()=>{if(!done){cleanup();reject(api.makeAbortError());}};
    const pick=items=>{if(done)return;if(!homeReady()){note.textContent='Volte à tela inicial do Protheus antes de confirmar.';return;}cleanup();resolve(items);};
    for(const x of notes){const btn=invoiceButton('Aprovado '+String(x.index).padStart(2,'0')+' · '+x.fields.issuer+' · NF '+x.fields.number,false);btn.style.cssText+=';height:auto;min-height:34px;white-space:normal;text-align:left';btn.onclick=()=>pick([x]);box.append(btn);}
    const all=invoiceButton('Todos aprovados',true);all.onclick=()=>pick([...notes]);box.append(all);debugPanel.append(box);showDebugPanel();controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted)abort();
  });}
  async function runInvoiceBatchRoutine(item,routine,options){
    if(runningController||!invoiceEnvironmentConfirmed()||routine.environment!==protheusEnvironment)return;
    if(chrome.runtime.getManifest().version!==EXTENSION_VERSION){setDebugStatus('Recarregue a extensão no Edge e reabra o Protheus.');showDebugPanel();return;}
    const files=options.files;if(!Array.isArray(files)||files.length<2||files.length>20||new Set(files.map(f=>f.fileName.toLowerCase())).size!==files.length)return;
    const controller=new AbortController();runningController=controller;runningAbortOrigin='none';setCancelEnabled(true);item.disabled=true;closeMenu();showDebugPanel();
    const notes=[],usedOrders=new Map();let protection=false,success=false,current=null,previousDebug=null,previousCancel=null,reviewBackdrop=null;
    const policy=invoiceConfirmationPolicy(options.confirmations,options.express===true);
    const check=()=>{if(controller.signal.aborted)throw api.makeAbortError();if(!invoiceEnvironmentConfirmed())throw Error('Ambiente da '+invoiceCompanyName()+' não confirmado.');};
    const status=m=>{setDebugStatus(m);diagnosticLogger.log('STATUS',m);};
    const passive=()=>{if(previousDebug===null){previousDebug=debugPanel.style.pointerEvents;previousCancel=debugCancel.style.pointerEvents;}debugPanel.style.pointerEvents='none';debugCancel.style.pointerEvents='auto';showDebugPanel();};
    const interactive=()=>{if(previousDebug!==null){debugPanel.style.pointerEvents=previousDebug;debugCancel.style.pointerEvents=previousCancel||'';previousDebug=null;previousCancel=null;}};
    const protect=async()=>{check();if(!protection){await startBackgroundProtection();protection=true;}passive();check();};
    const unprotect=async()=>{interactive();if(protection){await stopBackgroundProtection();protection=false;}check();};
    const actions=makeSantanderCorActions(options.stepDelayMs,controller.signal),safe=fn=>async(...args)=>{check();const value=await fn(...args);check();return value;};
    const nav={signal:controller.signal,stepDelayMs:options.stepDelayMs,onTrustedClick:safe(actions.click),onTrustedDoubleClick:safe(actions.doubleClick),onTrustedText:safe(actions.text),onTrustedKey:safe(actions.key),onStatus:m=>status(m.replace(/ISS CORRETORA|ISS Corretora|SANTANDER COR/g,'NOTA FISCAL '+invoiceCompanyCode())),onLog:(k,m,d)=>diagnosticLogger.log(k,m,d)};
    const confirm=async(key,...args)=>{interactive();try{return await invoiceConfirmation(policy,key,controller,...args);}finally{if(protection&&!controller.signal.aborted)passive();}};
    const mandatory=async(...args)=>{interactive();try{return await invoicePurchasePrompt(controller,...args);}finally{if(protection&&!controller.signal.aborted)passive();}};
    const mark=(x,state)=>{const previous=x.state,now=Date.now(),durationMs=x.lastStateAt?now-x.lastStateAt:null;x.state=state;x.lastStateAt=now;diagnosticLogger.log('NF_BATCH_STATE',state,{index:x.index,number:x.fields?.number,supplier:x.fields?.supplierCode,previous,purchaseState:x.purchaseState,issueDate:x.fields?.issueDate,commission:x.fields?.commission,durationMs});};
    const home=()=>invoiceEnvironmentConfirmed()&&api.invoiceHomeReady(document);
    const currentDate=()=>{try{return api.readSantanderProtheusBaseDate(document);}catch(_){return null;}};
    const groups=list=>invoiceBatchGroups(list,currentDate());
    const date=async(f)=>{if(!home())throw Error('Volte à tela inicial para ajustar a data-base.');await api.ensureSantanderProtheusBaseDate(document,f.issueDate,nav);check();};
    const filter=async(f,entry,batchFields=null)=>{const ruleSets=batchFields?.map(x=>api.invoiceRecentRules(x));diagnosticLogger.log('NF_BATCH_FILTER_PLAN','Fornecedores para um único filtro: OU entre fornecedores, E com data.',{mode:entry?'entry':'purchase',dateBase:currentDate(),supplier:f.supplierCode,sets:ruleSets||[api.invoiceRecentRules(f)]});await api.runIssCorretoraDynamicFilter(document,{...nav,[entry?'entryDocuments':'purchaseOrders']:true,rules:api.invoiceRecentRules(f),...(ruleSets?.length>1?{invoiceFilterSets:ruleSets}:{}),filterName:'AUTO NF '+invoiceCompanyCode()+' '+f.supplierCode+' '+Date.now()});check();};
    const record=()=>notes.map(x=>({index:x.index,fileName:x.file.fileName,number:x.fields?.number,supplier:x.fields?.supplierCode,purchaseState:x.purchaseState,state:x.state,purchaseItems:x.known?.map(r=>({number:r.number,item:r.item,date:r.date})),entryNumber:x.entryFields?.number}));
    try{
      await diagnosticLogger.startRun({version:EXTENSION_VERSION,visibility:document.visibilityState,focus:document.hasFocus(),extra:{routine:routine.id,stage:'invoice-batch',environment:protheusEnvironment,total:files.length,express:options.express===true}});check();
      for(const [i,file] of files.entries()){
        current={index:i+1,file,state:'análise'};notes.push(current);
        const localOptions={...options,...file,batchIndex:i+1,batchTotal:files.length};
        const {backdrop,card,subtitle}=invoiceModal('Análise da nota fiscal '+String(i+1).padStart(2,'0')+'/'+String(files.length).padStart(2,'0'),'Lendo PDF localmente…');reviewBackdrop=backdrop;
        const name=document.createElement('div');name.textContent=file.fileName;name.style.cssText='font-size:11px;color:var(--pos-ui-text-21834a, #21834a);margin-bottom:12px;overflow-wrap:anywhere';card.append(name);
        const results=document.createElement('div');results.textContent='Identificando texto ou imagem…';card.append(results);
        const controls=document.createElement('div'),close=invoiceButton('Cancelar',false);controls.style.cssText='display:flex;justify-content:flex-end;margin-top:16px';controls.append(close);card.append(controls);close.onclick=()=>{runningAbortOrigin='user-invoice-cancel';controller.abort();backdrop.remove();};
        status('NOTA FISCAL — analisando '+(i+1)+'/'+files.length);const raw=await callInvoiceNative('analyze',file.path);check();if(raw.fileName!==file.fileName)throw Error('Arquivo retornado diverge da seleção.');
        const sources=[raw];let analysis;
        const correlations=await invoiceSupplierLoad(),commissions=await invoiceCommissionLoad();check();
        const loadVisual=async(preflight=false)=>{if(sources.length>1)return sources[1];const visual=await callInvoiceNative('visual',file.path,raw.fingerprint);check();if(visual.fileName!==raw.fileName||visual.fingerprint!==raw.fingerprint||visual.pages.length!==raw.pages.length)throw Error('PDF visual divergente da leitura original.');sources.push(visual);if(!preflight&&analysis)analysis.companyMismatch=analysis.companyMismatch||invoiceCompanyMismatch(api.classifyInvoicePdf(visual).fields);return visual;};
        const templatePreview=invoiceTemplatePreviewLoader(raw,localOptions,check);
        analysis=await invoiceAnalyzePriority(raw,sources,correlations,commissions,templatePreview,loadVisual,check,(phase,source,result)=>diagnosticLogger.log('NF_COR_READ_DETAIL','Diagnóstico da leitura local.',{index:i+1,phase,model:result.model,pages:source.pages.map(p=>({index:p.index,method:p.method,characters:p.text.length,layoutSegments:p.layout?.length||0})),missing:['number','issuer','issuerCnpj','recipient','recipientCnpj','environment','netCents','issueDate'].filter(k=>result.fields[k]==null),warnings:result.fields.warnings}),()=>status('NOTA FISCAL — leitura visual complementar '+(i+1)+'/'+files.length+'…'));
        analysis.companyMismatch=analysis.companyMismatch||invoiceCompanyMismatch(analysis.fields);if(analysis.companyMismatch&&!analysis.fields.warnings.includes(analysis.companyMismatch))analysis.fields.warnings.push(analysis.companyMismatch);
        analysis=invoiceIssuerFromCorrelation(analysis,correlations);
        const finalSupplier=invoiceAnalysisSupplier(analysis,correlations),finalCommission=commissions[finalSupplier.key]===true;
        if(finalCommission)diagnosticLogger.log('NF_COR_GROSS_MAX','Seleção do bruto pelo maior valor monetário.',{index:i+1,...api.invoiceGrossAmount(sources)});
        const manualReview=()=>showInvoiceReview({card,results,controls,close,subtitle,analysis,sources,options:localOptions,controller,check,loadVisual,templatePreview});
        const reviewed=options.express===true&&options.automaticDueDate?await invoiceExpressReview(analysis,sources,localOptions,check,manualReview):await manualReview();check();backdrop.remove();reviewBackdrop=null;
        current.fields=invoiceOperationalDates(reviewed);const f=current.fields;
        diagnosticLogger.log('NF_BATCH_NOTE_DATES','Datas da nota e decisão operacional.',{index:current.index,number:f.number,supplier:f.supplierCode,printedIssueDate:analysis.fields.printedIssueDate||null,competenceDate:analysis.fields.competenceDate||null,competenceConflict:!!analysis.fields.competenceConflict,reviewDate:reviewed.issueDate,erpIssueDate:f.issueDate,dueDate:f.dueDate,adjusted:f.issueDateAdjusted,commission:f.commission,netCents:f.netCents});
        if(analysis.companyMismatch||invoiceCompanyMismatch(f)||f.environment!==invoiceCompanyCode()||f.recipientCnpj!==invoiceCompanyId()||!invoiceSupplierByKey.has(f.supplierKey))throw Error('Empresa ou fornecedor divergente.');
        current.fingerprint=raw.fingerprint;
        if(notes.slice(0,-1).some(x=>x.fingerprint===current.fingerprint||x.fields.supplierCode===f.supplierCode&&x.fields.number.replace(/^0+(?=\d)/,'')===f.number.replace(/^0+(?=\d)/,'')))throw Error('Documento repetido no lote. Remova a duplicidade e reinicie.');
        current.known=[];current.purchaseState=options.skipPurchase===true||f.commission===true?'skip':'pending';mark(current,'conferida');
      }
      await protect();
      // Consulta todos os fornecedores sem gravar nenhum pedido.
      const bySupplier=new Map();for(const x of notes.filter(x=>x.purchaseState==='pending')){const code=x.fields.supplierCode;if(!bySupplier.has(code))bySupplier.set(code,[]);bySupplier.get(code).push(x);}
      diagnosticLogger.log('NF_BATCH_PURCHASE_QUERY_PLAN','Fornecedores consultados e notas dispensadas de pedido.',{consult:[...bySupplier].map(([supplier,xs])=>({supplier,notes:xs.map(x=>x.index)})),skip:notes.filter(x=>x.purchaseState==='skip').map(x=>({index:x.index,supplier:x.fields.supplierCode,reason:x.fields.commission?'commission':'user-skip-purchase'}))});
      const recentLimit=10*notes.length;
      let purchaseOpen=false;
      const firstPurchase=groups(notes.filter(x=>x.purchaseState==='pending'))[0]?.[0];
      if(firstPurchase){
        current=firstPurchase;await date(firstPurchase.fields);await api.runInvoicePurchaseOrderNavigation(document,nav);check();
        purchaseOpen=true;
      }
      const supplierQueries=[...bySupplier.values()].map(supplierNotes=>{
        const first=[...supplierNotes].sort((a,b)=>a.fields.issueDate.split('/').reverse().join('').localeCompare(b.fields.issueDate.split('/').reverse().join('')))[0];
        return {first,supplierNotes,fields:first.fields};
      });
      const purchaseQueries=groups(supplierQueries).flat();
      const purchaseFilterFields=purchaseQueries.map(q=>q.first.fields);
      let combinedPurchaseScan=null;
      if(purchaseQueries.length&&options.express!==true){
        await filter(purchaseQueries[0].first.fields,false,purchaseFilterFields);
        combinedPurchaseScan=await api.scanInvoicePurchaseOrders(document,purchaseQueries[0].first.fields,{...nav,recentLimit,batchAllSuppliers:true});check();
        if(!combinedPurchaseScan.recentBySupplier||purchaseFilterFields.some(f=>!Array.isArray(combinedPurchaseScan.recentBySupplier[f.supplierCode])))throw Error('NF: consulta conjunta de pedidos incompleta.');
      }
      for(const {first,supplierNotes} of purchaseQueries){
        current=first;
        if(!purchaseOpen||!api.invoicePurchaseOrderReady(document))throw Error('Pedidos de Compra não está disponível para consulta do lote.');
        if(options.express===true){for(const x of supplierNotes){x.purchaseScan=invoiceExpressEmptyScan();x.known=[];x.purchaseState='missing';mark(x,'pedido autorizado Express');}continue;}
        // A consulta usa a data explícita no filtro, não a data-base do lançamento.
        // A grade conjunta é conferida uma vez; separar os registros por fornecedor.
        if(!api.invoicePurchaseOrderFilterApplied(document,api.invoiceRecentRules(first.fields)))throw Error('NF: filtro conjunto de pedidos deixou de estar confirmado.');
        const scan={...combinedPurchaseScan,recent:combinedPurchaseScan.recentBySupplier[first.fields.supplierCode]};check();
        for(const x of supplierNotes){x.purchaseScan={...scan,matches:api.invoicePurchaseRecentMatches(scan.recent,x.fields)};x.known=x.purchaseScan.matches;x.purchaseState=x.known.length?'existing':'missing';mark(x,x.known.length?'pedido existente':'pedido pendente');}
      }
      if(purchaseOpen&&!api.invoicePurchaseOrderReady(document))throw Error('Pedidos de Compra saiu da tela antes da conferência do lote.');
      await unprotect();const selected=options.express===true?new Set(notes.filter(x=>x.purchaseState==='missing')):await invoiceBatchPurchaseChoice(controller,notes);check();
      if(purchaseOpen&&!api.invoicePurchaseOrderReady(document))throw Error('Mantenha Pedidos de Compra aberto durante a conferência do lote.');
      for(const x of notes)if(x.purchaseState==='missing'&&!selected.has(x)){x.purchaseState='excluded';mark(x,'pulado pelo usuário');}
      diagnosticLogger.log('NF_BATCH_PURCHASE_DECISION','Decisão do lote antes de gravar.',{create:notes.filter(x=>selected.has(x)).map(x=>x.index),duplicate:notes.filter(x=>selected.has(x)&&x.purchaseState==='existing').map(x=>x.index),reuse:notes.filter(x=>x.purchaseState==='existing'&&!selected.has(x)).map(x=>x.index)});
      // Não deixar duas notas dependerem do mesmo pedido existente sem alternativa.
      const assigned=new Map();const claim=(x,seen)=>{for(const r of x.known){const id=x.fields.supplierCode+'|'+r.number+'|'+r.item;if(seen.has(id))continue;seen.add(id);if(!assigned.has(id)||claim(assigned.get(id),seen)){assigned.set(id,x);return true;}}return false;};
      for(const x of notes.filter(x=>x.purchaseState==='existing'&&!selected.has(x)))if(!claim(x,new Set()))throw Error('Pedidos existentes insuficientes para notas de mesmo fornecedor/valor. Nenhum pedido foi criado; reinicie e autorize o pedido adicional correto.');
      const existing=notes.filter(x=>x.purchaseState==='existing'&&!selected.has(x));const overlapping=new Set(existing.filter(x=>existing.some(y=>y!==x&&y.fields.supplierCode===x.fields.supplierCode&&y.known.some(r=>x.known.some(q=>q.number===r.number&&q.item===r.item)))));for(const [id,x] of assigned){if(overlapping.has(x)){x.requireExistingChoice=true;x.known=x.known.filter(r=>x.fields.supplierCode+'|'+r.number+'|'+r.item===id);}}
      // Agrupa somente inclusões autorizadas, mantendo as datas das notas intactas.
      const toCreate=notes.filter(x=>selected.has(x)&&['missing','existing'].includes(x.purchaseState)&&!x.fields.commission),mergeSuppliers=new Set(),supplierGroups=new Map();
      for(const x of toCreate){const k=x.fields.supplierKey;if(!supplierGroups.has(k))supplierGroups.set(k,[]);supplierGroups.get(k).push(x);}
      for(const [k,list] of supplierGroups){if(options.express===true)break;if(new Set(list.map(x=>x.fields.issueDate)).size<2)continue;
        const oldest=list.map(x=>x.fields.issueDate).sort((a,b)=>a.split('/').reverse().join('').localeCompare(b.split('/').reverse().join('')))[0];
        const yes=await mandatory('Agrupar pedidos do mesmo fornecedor?',list[0].fields.issuer+' — '+list.length+' notas com datas diferentes.\n'+list.map(x=>invoiceBatchLabel(x)+' · '+x.fields.issueDate).join('\n')+'\n\nDeseja lançar um único pedido com emissão em '+oldest+'? As notas de entrada manterão suas datas.','Agrupar em '+oldest,null,'Separar por data');check();if(yes)mergeSuppliers.add(k);
      }
      const plan=options.express===true?groups(toCreate.map(x=>({items:[x],fields:x.fields}))):invoiceBatchPurchasePlan(toCreate,mergeSuppliers,currentDate());
      diagnosticLogger.log('NF_BATCH_PURCHASE_PLAN','Pedidos agrupados por fornecedor/loja e data autorizada.',{groups:plan.flat().map(g=>({date:g.fields.issueDate,notes:g.items.map(x=>x.index)}))});
      for(const day of plan){
        await protect();current=day[0].items[0];const wanted=day[0].fields.issueDate;
        let visibleDate='';
        if(purchaseOpen){if(!api.invoicePurchaseOrderReady(document))throw Error('Pedidos de Compra não está mais aberto; lançamento interrompido.');visibleDate=await api.waitInvoicePurchaseBatchDate(document,nav);check();if(visibleDate!==wanted){await api.closeInvoicePurchaseOrderBrowse(document,nav);check();purchaseOpen=false;}}
        if(!purchaseOpen){await date(day[0].fields);await api.runInvoicePurchaseOrderNavigation(document,nav);check();purchaseOpen=true;visibleDate=await api.waitInvoicePurchaseBatchDate(document,nav);check();}
        if(!api.invoicePurchaseOrderReady(document)||visibleDate!==wanted||currentDate()!==wanted)throw Error('Pedidos de Compra ou data-base divergente antes do lançamento.');
        let reuse=false;
        for(const [j,g] of day.entries()){
          const x=g.items[0],f=g.fields,multi=g.items.length>1;current=x;
          let prior=x.purchaseScan;
          // Para consolidar, identifique com segurança o número novo e TODOS os itens na mesma grade. Sem recriar o filtro após Salvar.
          if(multi){if(reuse)throw Error('NF: formulário vazio inesperado antes da conferência de grupo.');if(!api.invoicePurchaseOrderFilterApplied(document,api.invoiceRecentRules(f)))await filter(f,false);prior=await api.scanInvoicePurchaseOrders(document,f,{...nav,recentLimit:200});check();}
          for(const n of g.items)mark(n,'preenchendo pedido');
          const local={...nav,reuseBlank:reuse,allowMatchingOrder:prior.matches.length>0};
          const draft=multi?await api.prepareInvoicePurchaseGroup(document,f,g.items.map(n=>n.fields),prior,local):await api.prepareInvoicePurchaseOrder(document,f,prior,local);check();
          const verify=()=>multi?api.invoiceDraftVerifyGroup(document,f,draft.items):api.invoiceDraftVerify(document,f,draft.product);
          const values=await confirm('purchaseReview','Conferir pedido '+g.items.map(n=>n.index).join('/'),g.items.map(invoiceBatchLabel).join('\n')+'\nData do pedido: '+f.issueDate+'. Preencha o armazém se necessário.','Confirmar e salvar',verify);check();
          const keepBlank=!multi&&j<day.length-1&&day[j+1].items.length===1;
          const savedPurchase=await api.saveInvoicePurchaseOrder(document,f,draft.product,{...nav,groupItems:multi?draft.items:null,batchSave:true,express:options.express===true,keepBlank,ensurePurchaseFilter:()=>filter(f,false),priorScan:prior,reviewedValues:values,onSaveAttempt:()=>{for(const n of g.items)mark(n,'pedido: Salvar solicitado');},onSaveConfirmed:()=>{for(const n of g.items){n.purchaseState='created';n.known=[];mark(n,'pedido gravado; identificação pendente');}}});check();reuse=savedPurchase?.reset===true&&savedPurchase.closed===false;
          if(!multi&&savedPurchase?.matches?.length===1){x.known=savedPurchase.matches;mark(x,'pedido '+savedPurchase.matches[0].number+' / item '+savedPurchase.matches[0].item+' gravado');}
          if(multi){let matched=savedPurchase?.matches||null;for(let attempt=1;attempt<=3&&!matched;attempt++){check();if(!api.invoicePurchaseOrderFilterApplied(document,api.invoiceRecentRules(f)))await filter(f,false);const after=await api.scanInvoicePurchaseOrders(document,f,{...nav,recentLimit:200});check();matched=api.invoiceFindNewPurchaseGroup(prior.recent,after.recent,f,draft.items);diagnosticLogger.log('NF_BATCH_GROUP_MATCH','Verificação do pedido consolidado.',{attempt,matched});}
            if(!matched)throw Error('Pedido consolidado gravado, mas número/itens não confirmados. Não repita o lançamento; confira manualmente.');
            for(const [i,n] of g.items.entries()){n.known=[matched[i]];n.groupedPurchase=true;mark(n,'pedido '+matched[i].number+' / item '+matched[i].item+' gravado');}
          }
        }
      }
      // Fechar somente depois de lançar todos os pedidos autorizados (ou se nenhum for necessário).
      if(purchaseOpen){await protect();await api.closeInvoicePurchaseOrderBrowse(document,nav);check();purchaseOpen=false;}
      await unprotect();let pending=notes.filter(x=>x.purchaseState!=='excluded');
      if(pending.length){const now=pending.every(x=>x.purchaseState==='skip')?true:await mandatory('Pedidos consultados / lançados',pending.map(invoiceBatchLabel).join('\n')+'\n\nConfirme somente após aprovação no Protheus.','Todos aprovados',null,'Aguardar');check();let approved=now&&home()?[...pending]:null;
        while(pending.length){if(!approved){status('NOTA FISCAL — aguardando aprovação dos pedidos.');approved=await waitInvoiceBatchApproval(controller,pending,home);check();}await protect();
          // Uma abertura por data: consultar todas as notas do dia antes de incluir,
          // manter a rotina aberta durante inclusões, anexos e Forma Pagto.
          const reserved=new Set();
          for(const group of groups(approved)){
            const day=group[0].fields.issueDate;
            current=group[0];await date(group[0].fields);await api.openInvoiceEntryDocument(document,nav);check();
            const assertDayBrowse=async(requireInclude=false)=>{
              check();await api.waitInvoiceBatchBrowse(document,day,nav,requireInclude);check();
            };
            await assertDayBrowse();
            diagnosticLogger.log('NF_BATCH_ENTRY_DAY','Documento de Entrada aberto uma vez para consultar, incluir e finalizar as notas da data.',{date:day,notes:group.map(x=>x.index)});
            // Fornecedor e data iguais usam exatamente o mesmo filtro dos últimos quatro meses.
            const byEntrySupplier=new Map();for(const x of group){const code=x.fields.supplierCode;if(!byEntrySupplier.has(code))byEntrySupplier.set(code,[]);byEntrySupplier.get(code).push(x);}
            const entryFilterFields=[...byEntrySupplier.values()].map(xs=>xs[0].fields);
            diagnosticLogger.log('NF_BATCH_ENTRY_QUERY_PLAN','Fornecedores e notas da data-base.',{date:day,suppliers:[...byEntrySupplier].map(([supplier,xs])=>({supplier,notes:xs.map(x=>x.index)}))});
            let activeFilter=false;
            const ensureEntryFilter=async(f,force=false)=>{
              await assertDayBrowse();
              if(!force&&activeFilter&&api.invoiceEntryFilterApplied(document,api.invoiceRecentRules(f))){diagnosticLogger.log('NF_BATCH_ENTRY_FILTER_REUSED','Filtro único do lote já aplicado e conferido.',{date:day,supplier:f.supplierCode});return;}
              activeFilter=false;await filter(f,true,entryFilterFields);await assertDayBrowse();
              if(!entryFilterFields.every(x=>api.invoiceEntryFilterApplied(document,api.invoiceRecentRules(x))))throw Error('NF: filtros do Documento de Entrada não confirmados.');
              activeFilter=true;
            };
            if(options.express===true){
              diagnosticLogger.log('NF_EXPRESS_ENTRY_SKIP','Express: consulta prévia de documentos dispensada.',{date:day,notes:group.map(x=>x.index)});
              for(const x of group){current=x;x.entryScan=invoiceExpressEmptyScan();x.entryFields=x.fields;x.entryPriorScan=x.entryScan;const key=x.fields.supplierCode+'|'+x.fields.number.replace(/^0+(?=\d)/,'');if(reserved.has(key))throw Error('Numeração duplicada no lote.');reserved.add(key);mark(x,'entrada autorizada Express');}
            }else{
            await ensureEntryFilter(entryFilterFields[0],true);
            const combinedScan=await api.scanInvoiceEntryDocuments(document,entryFilterFields[0],nav);await assertDayBrowse();
            if(!Array.isArray(combinedScan.allRecords)||!entryFilterFields.every(x=>api.invoiceEntryFilterApplied(document,api.invoiceRecentRules(x)))||combinedScan.allRecords.some(r=>!byEntrySupplier.has(r.supplier)))throw Error('NF: consulta conjunta de duplicidades incompleta.');
            for(const supplierNotes of byEntrySupplier.values()){
              current=supplierNotes[0];
              const records=combinedScan.allRecords.filter(r=>r.supplier===current.fields.supplierCode);
              const snapshot={...combinedScan,records,count:records.length,occupiedNumbers:[...new Set(records.map(r=>r.number).filter(Boolean))]};
              for(const x of supplierNotes){current=x;const f=x.fields;
                const number=String(f.number).padStart(9,'0');const scan={...snapshot,matches:snapshot.records.filter(r=>r.number===number)};
                x.entryScan=scan;x.entryFields=f;x.entryPriorScan=scan;
                const alternate=api.invoiceEntryHistoricalNumber(f),alternateOccupied=alternate&&scan.occupiedNumbers.includes(alternate);
                if(scan.matches.length){
                  let n=null;try{if(!alternateOccupied)n=api.resolveInvoiceEntryDuplicate(f,scan);}catch(e){diagnosticLogger.log('NF_BATCH_DUPLICATE_NUMBER_UNAVAILABLE',String(e.message||e),{index:x.index});}
                  interactive();let decision;try{decision=await invoiceBatchDuplicatePrompt(controller,invoiceBatchLabel(x)+' já consta na consulta. Pule a nota para continuar o lote sem incluí-la novamente.'+(n?' Inclua como '+n+' somente se for outra nota.':' Não há alternativa de numeração segura.'),n);}finally{if(protection&&!controller.signal.aborted)passive();}
                  check();await assertDayBrowse();
                  if(decision==='skip'){x.entrySkipped=true;mark(x,'pulada — documento já existente');diagnosticLogger.log('NF_BATCH_ENTRY_SKIPPED','Nota pulada pelo usuário; nenhum documento, anexo ou pagamento será alterado para esta nota.',{index:x.index,number:f.number,supplier:f.supplierCode,matches:scan.matches});continue;}
                  if(decision!=='include'||!n)throw Error('NF: numeração alternativa não autorizada.');
                  x.entryFields={...f,duplicateOriginalNumber:f.number,number:n};x.entryPriorScan={...scan,matches:[]};
                }else if(alternateOccupied)throw Error('Número alternativo '+alternate+' já existe; confira a nota '+x.index+'.');
                else await confirm('entryMissing','Documento de Entrada não encontrado',invoiceBatchLabel(x)+' — deseja continuar?','Continuar');
                await assertDayBrowse();
                const key=f.supplierCode+'|'+x.entryFields.number.replace(/^0+(?=\d)/,'');if(reserved.has(key)||group.some(y=>y!==x&&y.fields.supplierCode===f.supplierCode&&String(y.fields.number).padStart(9,'0')===String(x.entryFields.number).padStart(9,'0')))throw Error('Numeração de entrada duplicada no lote.');reserved.add(key);mark(x,'entrada consultada');
              }
            }
            }
            // Todas as consultas da data concluídas. Reutilizar o formulário
            // zerado também entre fornecedores, sem sair da rotina.
            const entryGroup=group.filter(x=>!x.entrySkipped);
            for(const [j,x] of entryGroup.entries()){
              current=x;let f=x.entryFields;check();if(j===0)await assertDayBrowse(true);else if(currentDate()!==day)throw Error('NF: data-base divergente antes da inclusão.');else if(!api.invoiceEntryBlankDraft(document))throw Error('NF: formulário vazio não confirmado para a próxima nota.');mark(x,'preenchendo entrada');await api.beginInvoiceEntryDocument(document,f,{...nav,batchPrechecked:true,reuseBlank:j>0});check();
              const excluded=x.purchaseState==='created'&&!x.groupedPurchase?(x.purchaseScan?.recent||[]).map(r=>r.number):[];const excludedItems=[...(usedOrders.get(f.supplierCode)||[])];
              const complete=()=>api.completeInvoiceEntryDraft(document,f,x.known,{...nav,excludedOrders:excluded,excludedItems,requireOrderChoice:x.requireExistingChoice===true,chooseOrder:async rows=>{interactive();try{return await chooseInvoiceEntryPurchase(controller,rows);}finally{if(protection&&!controller.signal.aborted)passive();}}});
              let review;try{await api.fillInvoiceEntryHeader(document,f,nav);check();review=await complete();check();}catch(e){check();if(!api.invoiceEntryExistNFDialog(document))throw e;if(options.express===true)throw Error('NF Express: ERP informou documento existente. Não renumerar automaticamente; confira antes de repetir.');const n=api.invoiceEntryHistoricalNumber(f);if(!n||x.entryScan.occupiedNumbers.includes(n)||reserved.has(f.supplierCode+'|'+n.replace(/^0+(?=\d)/,''))||approved.some(y=>y!==x&&(y.entryFields||y.fields).supplierCode===f.supplierCode&&(y.entryFields||y.fields).number===n))throw Error('EXISTNF sem alternativa segura.');await mandatory('Número já cadastrado — EXISTNF',invoiceBatchLabel(x)+' — confirme que é outra nota e autorize o número '+n+'.','Usar '+n);check();const previous=f;reserved.add(f.supplierCode+'|'+n.replace(/^0+(?=\d)/,''));f=x.entryFields={...f,historicalOriginalNumber:f.number,number:n};x.entryPriorScan={...x.entryScan,matches:[]};await api.recoverInvoiceEntryHistoricalNumber(document,previous,f,nav);check();review=await complete();check();}
              await confirm('entryReview','Conferir Documento de Entrada '+x.index,invoiceBatchLabel(x)+'\nPedido: '+review.order+' / '+review.orderItem+'\nNúmero: '+review.number+'\nNatureza: '+review.nature+' · TES '+review.tes+'\nEmissão: '+f.issueDate+' · Vencimento: '+review.dueDate,'Confirmar e salvar');check();
              await api.saveInvoiceEntryDocument(document,f,review,{...nav,batchSave:true,keepBlank:j<entryGroup.length-1,priorScan:x.entryPriorScan,onSaveAttempt:()=>mark(x,'entrada: Salvar solicitado'),onSaveConfirmed:()=>{if(!usedOrders.has(f.supplierCode))usedOrders.set(f.supplierCode,new Set());usedOrders.get(f.supplierCode).add(review.order+'|'+review.orderItem);mark(x,'entrada gravada; anexo pendente');}});check();
            }
            // Finalizar os documentos sem reabrir a rotina. Começar pelo último
            // fornecedor consultado para reaproveitar o filtro que está ativo.
            const attachmentScans=new Map();
            const attachmentOrder=[...byEntrySupplier.values()].reverse().flat().filter(x=>!x.entrySkipped);
            for(const x of attachmentOrder){current=x;const f=x.entryFields;if(options.express===true)diagnosticLogger.log('NF_EXPRESS_ATTACHMENT_FILTER','Filtro somente após gravação para anexar o PDF.',{number:f.number});await ensureEntryFilter(f);
              const attachment=await api.attachInvoiceEntryPdf(document,f,x.entryPriorScan,{...nav,attachmentScans,keepBrowse:true,fileName:x.file.fileName,waitManualAttachment:async(readState,clicked)=>{await unprotect();status('NF '+x.index+' — anexe '+x.file.fileName+' e clique em Continuar.');await waitInvoiceManualAttachment(controller,x.file.fileName,readState,clicked);await protect();},choosePayment:async(initial,wanted)=>{await unprotect();const chosen=await chooseInvoicePayment(controller,initial,wanted);check();await invoiceEntryDefaultsSave(f.supplierKey,{paymentType:chosen.paymentType});await protect();return chosen;},onAttachmentSaveAttempt:()=>mark(x,'entrada gravada; anexo: Salvar solicitado'),onAttachmentSaved:()=>mark(x,'entrada e anexo gravados; pagamento pendente'),onPaymentConfirmAttempt:()=>mark(x,'forma de pagamento: Confirmar solicitado'),onPaymentConfirmed:()=>mark(x,'forma de pagamento confirmada')});check();mark(x,'concluída');x.attachment=attachment;
            }
            await assertDayBrowse(true);await api.closeInvoiceEntryBatchBrowse(document,nav);check();
            diagnosticLogger.log('NF_BATCH_ENTRY_DAY_DONE','Documentos da data finalizados ou pulados; rotina fechada para próxima data ou aprovação.',{date:day,notes:entryGroup.map(x=>x.index),skipped:group.filter(x=>x.entrySkipped).map(x=>x.index)});
          }
          await unprotect();pending=pending.filter(x=>!approved.includes(x));approved=null;
        }
      }
      status('Lote concluído: '+notes.filter(x=>x.state==='concluída').length+' nota(s) finalizada(s) · '+notes.filter(x=>x.entrySkipped).length+' pulada(s).');await diagnosticLogger.stopRun('concluida',{batch:record()});success=true;
    }catch(e){const message=controller.signal.aborted?'Lote cancelado.':String(e.message||e);status(message+' Confira o log antes de repetir; lançamentos anteriores podem estar gravados.');if(current)diagnosticLogger.log('NF_BATCH_INTERRUPTED',message,{index:current.index,state:current.state});await waitEmergencyStop(controller);await diagnosticLogger.stopRun(controller.signal.aborted?'interrompida':'erro',{message,origin:runningAbortOrigin,batch:record(),stack:controller.signal.aborted?null:String(e?.stack||'').slice(0,3000)});}
    finally{reviewBackdrop?.remove();interactive();if(protection)await stopBackgroundProtection().catch(()=>{});await callInvoiceNative('finish').catch(()=>{});if(runningController===controller){await waitEmergencyStop(runningController);runningController=null;runningAbortOrigin='none';setCancelEnabled(false);}item.disabled=false;if(success&&!controller.signal.aborted)hideDebugPanel();}
  }

  async function runInvoiceCorRoutine(item,routine,options) {
    if(runningController||!invoiceEnvironmentConfirmed()||routine.environment!==protheusEnvironment)return;
    if(!options?.path||!options.fileName)return;
    const confirmationPolicy=invoiceConfirmationPolicy(options.confirmations,options.express===true);
    const confirmStep=async(key,...args)=>{
      // O painel é interativo durante as confirmações manuais; na navegação
      // fica transparente aos cliques para não bloquear a grade do ERP.
      const restorePassive=previousDebugPointerEvents!==null&&!confirmationPolicy[key];
      if(restorePassive)interactiveDebug();
      try{return await invoiceConfirmation(confirmationPolicy,key,controller,...args);}
      finally{if(restorePassive&&!controller.signal.aborted)passiveDebug();}
    };
    if(chrome.runtime.getManifest().version!==EXTENSION_VERSION){setDebugStatus('Recarregue a extensão em edge://extensions e reabra o Protheus.');showDebugPanel();return;}
    const controller=new AbortController();runningController=controller;runningAbortOrigin='none';setCancelEnabled(true);item.disabled=true;closeMenu();showDebugPanel();
    const {backdrop,card,subtitle}=invoiceModal('Análise da nota fiscal','Preparando o leitor PDF local…');
    const name=document.createElement('div');name.textContent=options.fileName;Object.assign(name.style,{fontSize:'11px',color:'var(--pos-ui-text-21834a, #21834a)',marginBottom:'12px',overflowWrap:'anywhere'});card.append(name);
    const results=document.createElement('div');Object.assign(results.style,{padding:'12px',border:'1px solid var(--pos-ui-border-d8e1e6, #d8e1e6)',borderRadius:'10px',background:'var(--pos-ui-bg-f8fbfd, #f8fbfd)',fontSize:'13px',lineHeight:'1.6'});results.textContent='Identificando texto ou imagem…';card.append(results);
    const controls=document.createElement('div');Object.assign(controls.style,{display:'flex',justifyContent:'flex-end',marginTop:'16px'});const close=invoiceButton('Cancelar',false);controls.append(close);card.append(controls);
    let done=false,success=false,queryStarted=false,ownProtection=false,draftStarted=false,saveAttempted=false,saveConfirmed=false,entryDraftStarted=false,entrySaveAttempted=false,entrySaveConfirmed=false,attachmentSaveAttempted=false,attachmentSaved=false,paymentConfirmAttempted=false,paymentConfirmed=false,previousDebugPointerEvents=null,previousCancelPointerEvents=null;close.addEventListener('click',()=>{if(done){backdrop.remove();return;}runningAbortOrigin='user-invoice-cancel';controller.abort();backdrop.remove();close.textContent='Cancelando…';invoiceButtonEnabled(close,false);});
    // O painel permanece visível sem interceptar os controles da grade.
    // Durante essa etapa o cancelamento imediato continua disponível pelo F11.
    const passiveDebug=()=>{
      if(previousDebugPointerEvents===null){previousDebugPointerEvents=debugPanel.style.pointerEvents;previousCancelPointerEvents=debugCancel.style.pointerEvents;}
      debugPanel.style.pointerEvents='none';
      debugCancel.style.pointerEvents='auto';
      debugTitle.textContent='Automação Protheus · '+EXTENSION_VERSION;
      debugCancel.title='Cancelar (F11 ou Ctrl+Shift+9)';
      showDebugPanel();
    };
    const interactiveDebug=()=>{
      if(previousDebugPointerEvents!==null){debugPanel.style.pointerEvents=previousDebugPointerEvents;debugCancel.style.pointerEvents=previousCancelPointerEvents||'';previousDebugPointerEvents=null;previousCancelPointerEvents=null;}
      debugTitle.textContent='Automação Protheus · '+EXTENSION_VERSION;
    };
    const delay=()=>new Promise(resolve=>setTimeout(resolve,options.stepDelayMs));
    const check=()=>{if(controller.signal.aborted)throw new Error('Análise cancelada.');if(!invoiceEnvironmentConfirmed())throw new Error('Ambiente '+invoiceCompanyName()+' não confirmado.');};
    let lastInvoiceStatus='';const status=message=>{lastInvoiceStatus=message;setDebugStatus(message);diagnosticLogger.log('STATUS',message);};
    try {
      await diagnosticLogger.startRun({version:EXTENSION_VERSION,visibility:document.visibilityState,focus:document.hasFocus(),extra:{routine:routine.id,stage:'pdf-analysis-purchase-and-entry',environment:protheusEnvironment,stepDelayMs:options.stepDelayMs,skipPurchase:options.skipPurchase===true,express:options.express===true,confirmations:confirmationPolicy}});
      status('NOTA FISCAL — analisando PDF localmente…');await delay();check();
      subtitle.textContent='Lendo a camada de texto; usando OCR se necessário. Na primeira execução o leitor pode precisar ser instalado.';
      const raw=await callInvoiceNative('analyze',options.path);check();await delay();check();
      if(raw.fileName!==options.fileName)throw new Error('Arquivo retornado diverge da seleção.');
      const logRead=(phase,source,result)=>diagnosticLogger.log('NF_COR_READ_DETAIL','Diagnóstico da leitura local (sem texto integral do PDF).',{phase,readerVersion:source.readerVersion||'não informado',ocrLanguage:source.ocrLanguage||null,layoutOmitted:!!source.layoutOmitted,pages:source.pages.map(p=>({index:p.index,method:p.method,characters:p.text.length,layoutSegments:Array.isArray(p.layout)?p.layout.length:0})),model:result.model,evidence:result.fields.evidence||[],suggestions:Object.fromEntries(Object.entries(result.fields.suggestions||{}).map(([k,v])=>[k,v.reason])),reviewFields:result.fields.reviewFields||{},missing:['number','issuer','issuerCnpj','recipient','recipientCnpj','environment','netCents','issueDate'].filter(k=>result.fields[k]==null),warnings:result.fields.warnings});
      const sources=[raw];let analysis;
      const correlations=await invoiceSupplierLoad(),commissionDefaults=await invoiceCommissionLoad();check();
      const loadVisual=async(preflight=false)=>{if(sources.length>1)return sources[1];const visual=await callInvoiceNative('visual',options.path,raw.fingerprint);check();if(visual.fileName!==raw.fileName||visual.fingerprint!==raw.fingerprint||visual.pages.length!==raw.pages.length)throw Error('PDF visual divergente da leitura original.');sources.push(visual);if(!preflight&&analysis)analysis.companyMismatch=analysis.companyMismatch||invoiceCompanyMismatch(api.classifyInvoicePdf(visual).fields);return visual;};
      const templatePreview=invoiceTemplatePreviewLoader(raw,options,check);
      analysis=await invoiceAnalyzePriority(raw,sources,correlations,commissionDefaults,templatePreview,loadVisual,check,logRead,()=>{subtitle.textContent='Campos incompletos: renderizando o PDF e fazendo leitura visual (OCR local)…';status('NOTA FISCAL — leitura visual complementar…');});
      const companyMismatch=analysis.companyMismatch;
      let supplier,commission;
      analysis=invoiceIssuerFromCorrelation(analysis,correlations);
      supplier=invoiceAnalysisSupplier(analysis,correlations);commission=commissionDefaults[supplier.key]===true;
      diagnosticLogger.log('NF_COR_AMOUNT_MODE','Fornecedor correlacionado antes da escolha do valor.',{supplierKey:supplier.key,commission,amount:invoiceAmountForMode(analysis,sources,commission,supplier.key)});
      check();const f=analysis.fields;
      analysis.companyMismatch=companyMismatch||analysis.companyMismatch||invoiceCompanyMismatch(f);
      if(analysis.companyMismatch&&!f.warnings.includes(analysis.companyMismatch))f.warnings.push(analysis.companyMismatch);
      status(confirmationPolicy.initialReview?'NOTA FISCAL — conferindo dados automaticamente.':'NOTA FISCAL — aguardando conferência dos dados.');diagnosticLogger.log('NF_COR_ANALYSIS','Campos analisados localmente, sem gravar.',{model:analysis.model,media:analysis.media,pages:analysis.pageCount,recipientEnvironment:f.environment,identified:{number:!!f.number,issuer:!!f.issuer,recipient:!!f.recipient,net:f.netCents!=null,date:!!f.issueDate},warningCount:f.warnings.length,suggestions:Object.fromEntries(Object.entries(f.suggestions||{}).map(([k,v])=>[k,v.reason])),reviewFields:f.reviewFields||{},evidence:f.evidence||[],visualStatus:analysis.visualStatus||'Não necessária',warnings:f.warnings});
      const manualReview=()=>showInvoiceReview({card,results,controls,close,subtitle,analysis,sources,options,controller,check,loadVisual,templatePreview});
      const reviewedFields=options.express===true?await invoiceExpressReview(analysis,sources,options,check,manualReview):confirmationPolicy.initialReview?await invoiceAutomaticReview(analysis,sources,options,check):await manualReview();
      check();const confirmedFields=invoiceOperationalDates(reviewedFields);
      diagnosticLogger.log('NF_NOTE_DATES','Datas da nota e decisão operacional.',{number:confirmedFields.number,supplier:confirmedFields.supplierCode,printedIssueDate:analysis.fields.printedIssueDate||null,competenceDate:analysis.fields.competenceDate||null,competenceConflict:!!analysis.fields.competenceConflict,reviewDate:reviewedFields.issueDate,erpIssueDate:confirmedFields.issueDate,dueDate:confirmedFields.dueDate,adjusted:confirmedFields.issueDateAdjusted,commission:confirmedFields.commission,netCents:confirmedFields.netCents});
      if(confirmedFields.issueDateAdjusted)diagnosticLogger.log('NF_COR_ISSUE_DATE_ADJUSTED','Emissão operacional antecipada para o vencimento na mesma competência. Emissão original e número do documento preservados para conferência.',{originalIssueDate:confirmedFields.originalIssueDate,issueDate:confirmedFields.issueDate,dueDate:confirmedFields.dueDate,number:confirmedFields.number});
      if(confirmationPolicy.initialReview){backdrop.remove();status('NOTA FISCAL — dados validados automaticamente.');}
      check();if(analysis.companyMismatch||invoiceCompanyMismatch(confirmedFields)||confirmedFields.environment!==invoiceCompanyCode()||confirmedFields.recipientCnpj!==invoiceCompanyId()||!invoiceSupplierByKey.has(confirmedFields.supplierKey))throw new Error('Empresa ou fornecedor divergente.');
      queryStarted=true;await startBackgroundProtection();ownProtection=true;check();
      const actions=makeSantanderCorActions(options.stepDelayMs,controller.signal);
      const safe=(fn)=>async(...args)=>{check();const result=await fn(...args);check();return result;};
      const nav={signal:controller.signal,stepDelayMs:options.stepDelayMs,onTrustedClick:safe(actions.click),onTrustedDoubleClick:safe(actions.doubleClick),onTrustedText:safe(actions.text),onTrustedKey:safe(actions.key),onStatus:m=>status(m.replace(/ISS CORRETORA|ISS Corretora|SANTANDER COR/g,'NOTA FISCAL '+invoiceCompanyCode())),onLog:(k,m,d)=>diagnosticLogger.log(k,m,d)};
      let orderMatches=[],purchaseResult=null,scan=null;
      if(options.skipPurchase===true||confirmedFields.commission===true){
        diagnosticLogger.log('NF_COR_PURCHASE_SKIPPED',confirmedFields.commission?'Nota de comissão; consulta, inclusão e aprovação ignoradas.':'Usuário informou pedido já realizado; consulta, inclusão e aprovação ignoradas.',{commission:confirmedFields.commission===true});
      }else{
      passiveDebug();
      status('NOTA FISCAL — ajustando data-base para a emissão…');
      const date=await api.ensureSantanderProtheusBaseDate(document,confirmedFields.issueDate,nav);check();
      diagnosticLogger.log('NF_COR_BASE_DATE','Data-base conferida.',date);
      await api.runInvoicePurchaseOrderNavigation(document,nav);check();
      if(options.express===true){scan=invoiceExpressEmptyScan();diagnosticLogger.log('NF_EXPRESS_PURCHASE_SKIP','Express: consulta prévia de pedidos dispensada.',{supplier:confirmedFields.supplierCode});}
      else{
      purchaseResult=await api.runIssCorretoraDynamicFilter(document,{...nav,purchaseOrders:true,rules:api.invoiceRecentRules(confirmedFields),filterName:'AUTO NF '+invoiceCompanyCode()+' '+confirmedFields.supplierCode+' '+Date.now()});check();
      scan=await api.scanInvoicePurchaseOrders(document,confirmedFields,nav);check();}
      orderMatches=scan.matches;let createOrder=options.express===true;
      if(options.express===true){status('NOTA FISCAL — Express: inclusão direta do pedido.');}
      else if(orderMatches.length){
        status(confirmationPolicy.purchaseDuplicate?'NOTA FISCAL — duplicidade de pedido autorizada automaticamente.':'NOTA FISCAL — possível pedido existente; aguardando decisão.');
        const matchesText=orderMatches.map(x=>x.number+' / '+x.item).join(', ');
        const value=(confirmedFields.netCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
        createOrder=await confirmStep('purchaseDuplicate','Possível pedido de compra existente','Encontrado(s): '+matchesText+'. Valor: '+value+' — emissão: '+confirmedFields.issueDate+'. Pode ser outra nota do mesmo valor e data. Deseja incluir outro pedido igual ou prosseguir sem criar?','Incluir outro pedido',null,'Não criar outro');check();
        diagnosticLogger.log('NF_COR_PURCHASE_MATCH_DECISION','Decisão sobre possível duplicidade.',{createOrder,matches:orderMatches,automatic:confirmationPolicy.purchaseDuplicate});
      }else{
        status(confirmationPolicy.purchaseMissing?'NOTA FISCAL — inclusão do pedido autorizada automaticamente.':'NOTA FISCAL — aguardando autorização para incluir pedido.');
        createOrder=await confirmStep('purchaseMissing','Pedido de compra não encontrado','Nos '+scan.recent.length+' últimos registros conferidos do fornecedor '+confirmedFields.supplierCode+', não foi encontrado valor e emissão iguais à nota. Deseja incluir um novo pedido?','Incluir pedido');check();
      }
      if(createOrder){
        draftStarted=true;
        const draft=await api.prepareInvoicePurchaseOrder(document,confirmedFields,scan,{...nav,allowMatchingOrder:scan.matches.length>0});check();
        status(confirmationPolicy.purchaseReview?'NOTA FISCAL — validando o pedido preenchido automaticamente.':'NOTA FISCAL — aguardando conferência do pedido preenchido.');
        const reviewedValues=await confirmStep('purchaseReview','Conferir pedido de compra','Confira o pedido na tela. Se faltar armazém, preencha manualmente. Cancelar encerra a automação sem salvar o pedido.','Confirmar e salvar',()=>api.invoiceDraftVerify(document,confirmedFields,draft.product));check();
        status('NOTA FISCAL — salvando pedido autorizado…');
        const savedPurchase=await api.saveInvoicePurchaseOrder(document,confirmedFields,draft.product,{...nav,express:options.express===true,priorScan:scan,reviewedValues,onSaveAttempt:()=>{saveAttempted=true;},onSaveConfirmed:()=>{saveConfirmed=true;}});orderMatches=options.express===true?(savedPurchase.matches||[]):savedPurchase;saveConfirmed=true;check();
      }
      await api.closeInvoicePurchaseOrderBrowse(document,nav);check();
      interactiveDebug();
      await stopBackgroundProtection();ownProtection=false;
      status(confirmationPolicy.purchaseApproval?'NOTA FISCAL — confirmação de aprovação dispensada.':'NOTA FISCAL — pedido de compra concluído. Aguardando aprovação.');
      const approved=await confirmStep('purchaseApproval','Pedido de compra aprovado?',(orderMatches.length?'Pedido(s): '+orderMatches.map(x=>x.number).join(', '):'Pedido lançado para '+confirmedFields.issuer+' — '+(confirmedFields.netCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}))+'. Confirme somente após a aprovação no Protheus.','Sim',null,'Aguardar');check();
      const homeReady=()=>invoiceEnvironmentConfirmed()&&api.invoiceHomeReady(document);
      if(confirmationPolicy.purchaseApproval&&!homeReady())throw Error('NF: tela inicial não confirmada após pedido; modo automático interrompido.');
      if(!approved||!homeReady()){
        status('NOTA FISCAL — aguardando aprovação do pedido de compra. Volte à tela inicial para retomar.');
        diagnosticLogger.log('NF_COR_APPROVAL_WAIT','Automação pausada; proteção de segundo plano desligada.',{approvedButNotHome:approved===true});
        await waitInvoicePurchaseApproval(controller,homeReady);check();
      }
      diagnosticLogger.log(confirmationPolicy.purchaseApproval?'NF_COR_APPROVAL_SKIPPED':'NF_COR_APPROVAL_CONFIRMED',confirmationPolicy.purchaseApproval?'Confirmação de aprovação dispensada; o ERP ainda precisa disponibilizar o pedido no F6.':'Aprovação informada pelo usuário na tela inicial.',{});
      await startBackgroundProtection();ownProtection=true;check();
      }
      if(!api.invoiceHomeReady(document))throw Error('NF: volte à tela inicial antes do Documento de Entrada.');
      passiveDebug();
      status('NOTA FISCAL — conferindo data-base antes do Documento de Entrada…');
      const entryDate=await api.ensureSantanderProtheusBaseDate(document,confirmedFields.issueDate,nav);check();
      diagnosticLogger.log('NF_COR_ENTRY_BASE_DATE','Data-base conferida antes da entrada.',entryDate);
      await api.openInvoiceEntryDocument(document,nav);check();
      let entryScan;
      if(options.express===true){entryScan=invoiceExpressEmptyScan();diagnosticLogger.log('NF_EXPRESS_ENTRY_SKIP','Express: consulta prévia de documentos dispensada.',{supplier:confirmedFields.supplierCode,number:confirmedFields.number});}
      else{await api.runIssCorretoraDynamicFilter(document,{...nav,entryDocuments:true,rules:api.invoiceRecentRules(confirmedFields),filterName:'AUTO NF ENTRADA '+confirmedFields.supplierCode+' '+Date.now()});check();
      entryScan=await api.scanInvoiceEntryDocuments(document,confirmedFields,nav);check();}
      let entryFields=confirmedFields,entryPriorScan=entryScan;
      const historicalCandidate=api.invoiceEntryHistoricalNumber(confirmedFields);
      if(historicalCandidate&&entryScan.occupiedNumbers.includes(historicalCandidate))throw Error('NF: número alternativo '+historicalCandidate+' já consta no histórico recente. Confira se a nota já foi lançada.');
      if(entryScan.matches.length){
        const details=entryScan.matches.map(x=>x.raw+' / série '+(x.series||'—')+' / emissão '+(x.date||'—')+' / loja '+x.store+' / '+(x.cents==null?'valor não lido':(x.cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}))).join('\n');
        status(confirmationPolicy.entryDuplicate?'NOTA FISCAL — duplicidade de documento autorizada automaticamente.':'NOTA FISCAL — número já encontrado; aguardando decisão.');
        const nextNumber=api.resolveInvoiceEntryDuplicate(confirmedFields,entryScan);
        await confirmStep('entryDuplicate','Documento de Entrada já encontrado','O número '+confirmedFields.number+' já existe para o fornecedor. '+details+' Deseja incluir mesmo assim com o novo número '+nextNumber+'?','Incluir mesmo assim');check();
        entryFields={...confirmedFields,duplicateOriginalNumber:confirmedFields.number,number:nextNumber};
        // O número escolhido estava livre na varredura completa; as duplicidades do original não são do novo registro.
        entryPriorScan={...entryScan,matches:[]};
        diagnosticLogger.log('NF_COR_ENTRY_DUPLICATE_RENUMBER','Novo número autorizado, livre na consulta do fornecedor.',{originalNumber:confirmedFields.number,newNumber:nextNumber,species:confirmedFields.species,occupiedCount:entryScan.occupiedNumbers.length,automatic:confirmationPolicy.entryDuplicate});
      }
      if(options.express!==true&&!entryScan.matches.length){
        status(confirmationPolicy.entryMissing?'NOTA FISCAL — inclusão do documento autorizada automaticamente.':'NOTA FISCAL — nenhum documento encontrado; aguardando autorização.');
        await confirmStep('entryMissing','Documento de Entrada não encontrado','Nenhum documento com o número '+confirmedFields.number+' foi localizado nos '+entryScan.count+' registros recentes do fornecedor '+confirmedFields.supplierCode+' (desde '+api.invoiceRecentRules(confirmedFields)[1].value+'). Deseja continuar com a inclusão?','Continuar');check();
      }
      await api.beginInvoiceEntryDocument(document,entryFields,{...nav,batchPrechecked:options.express===true});entryDraftStarted=true;check();
      status('NOTA FISCAL — preenchendo número, série, fornecedor e espécie do documento…');
      const completeEntry=()=>api.completeInvoiceEntryDraft(document,entryFields,orderMatches,{...nav,chooseOrder:rows=>{check();if(options.express===true||!confirmationPolicy.chooseOrder)return chooseInvoiceEntryPurchase(controller,rows);if(!rows.length)throw Error('NF: nenhum pedido compatível.');const selected=rows[0];diagnosticLogger.log('NF_COR_CONFIRMATION_SKIPPED','Escolha automática do primeiro pedido compatível.',{key:'chooseOrder',selected,candidates:rows.length});return selected.number+'|'+selected.item;}});
      let entryReview;
      try{
        await api.fillInvoiceEntryHeader(document,entryFields,nav);check();entryReview=await completeEntry();check();
      }catch(error){
        check();
        if(!api.invoiceEntryExistNFDialog(document))throw error;
        if(options.express===true)throw Error('NF Express: ERP informou documento existente. Não renumerar automaticamente; confira antes de repetir.');
        const alternative=api.invoiceEntryHistoricalNumber(entryFields);
        if(!alternative||entryScan.occupiedNumbers.includes(alternative))throw Error('NF: EXISTNF sem número alternativo seguro. Confira manualmente.');
        status('NOTA FISCAL — EXISTNF: conferindo possível numeração histórica.');
        // O aviso do ERP não comprova que seja uma nota diferente. Exija confirmação
        // humana antes de contornar uma duplicidade fora do período consultado.
        interactiveDebug();
        await invoicePurchasePrompt(controller,'Número já cadastrado — EXISTNF','O Protheus informa que '+entryFields.number+' já existe, embora não tenha sido localizado na consulta recente. Confirme que se trata de outra nota, com numeração reiniciada, e não de um lançamento repetido. Alterar somente o número no ERP para '+alternative+'?','Usar '+alternative);check();
        passiveDebug();
        const previous=entryFields;entryFields={...previous,historicalOriginalNumber:previous.number,number:alternative};
        entryPriorScan={...entryScan,matches:[]};
        await api.recoverInvoiceEntryHistoricalNumber(document,previous,entryFields,nav);check();
        entryReview=await completeEntry();check();
      }
      await stopBackgroundProtection();ownProtection=false;
      const money=(entryReview.total/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
      status(confirmationPolicy.entryReview?'NOTA FISCAL — conferência final automática do Documento de Entrada.':'NOTA FISCAL — aguardando conferência final do Documento de Entrada.');
      await confirmStep('entryReview','Conferir Documento de Entrada','Pedido: '+entryReview.order+' / item '+entryReview.orderItem+'\nNota: '+entryReview.number+' — '+entryReview.species+' — série '+entryReview.series+'\nFornecedor: '+entryReview.supplier+'\nValor: '+money+'\nTipo Entrada: '+entryReview.tes+'\nNatureza: '+entryReview.nature+'\nEmissão no Protheus: '+entryFields.issueDate+(entryFields.issueDateAdjusted?' (original: '+entryFields.originalIssueDate+')':'')+'\nVencimento: '+entryReview.dueDate+'\n\nEstá tudo certo? O documento será salvo após sua confirmação.','Confirmar e salvar');check();
      await startBackgroundProtection();ownProtection=true;check();
      const entrySaved=await api.saveInvoiceEntryDocument(document,entryFields,entryReview,{...nav,priorScan:entryPriorScan,onSaveAttempt:()=>{entrySaveAttempted=true;},onSaveConfirmed:()=>{entrySaveConfirmed=true;}});check();
      status('NOTA FISCAL — Documento de Entrada salvo; iniciando anexo do PDF.');
      if(options.express===true){diagnosticLogger.log('NF_EXPRESS_ATTACHMENT_FILTER','Filtro somente após gravação, para localizar o documento e anexar o PDF.',{number:entryFields.number});await api.runIssCorretoraDynamicFilter(document,{...nav,entryDocuments:true,rules:api.invoiceRecentRules(entryFields),filterName:'AUTO NF ANEXO '+entryFields.supplierCode+' '+Date.now()});check();}
      const attachment=await api.attachInvoiceEntryPdf(document,entryFields,entryPriorScan,{...nav,fileName:options.fileName,waitManualAttachment:async(readState,clicked)=>{check();interactiveDebug();await stopBackgroundProtection();ownProtection=false;check();status('NOTA FISCAL — documento salvo. Selecione o PDF manualmente e clique em Continuar.');await waitInvoiceManualAttachment(controller,options.fileName,readState,clicked);check();passiveDebug();await startBackgroundProtection();ownProtection=true;check();},choosePayment:async(initial,wanted)=>{check();interactiveDebug();await stopBackgroundProtection();ownProtection=false;check();status('NOTA FISCAL — documento e anexo salvos. Aguardando dados de pagamento.');const chosen=await chooseInvoicePayment(controller,initial,wanted);check();await invoiceEntryDefaultsSave(entryFields.supplierKey,{paymentType:chosen.paymentType});check();passiveDebug();await startBackgroundProtection();ownProtection=true;check();return chosen;},onAttachmentSaveAttempt:()=>{attachmentSaveAttempted=true;},onAttachmentSaved:()=>{attachmentSaved=true;},onPaymentConfirmAttempt:()=>{paymentConfirmAttempted=true;},onPaymentConfirmed:()=>{paymentConfirmed=true;}});check();
      status('NOTA FISCAL — Documento de Entrada salvo, PDF anexado, Forma Pagto '+attachment.payment.paymentType+' confirmada e rotina encerrada.');
      await diagnosticLogger.stopRun('concluida',{model:analysis.model,media:analysis.media,reviewConfirmed:!confirmationPolicy.initialReview,confirmations:confirmationPolicy,supplierCode:confirmedFields.supplierCode,visibleRows:purchaseResult?.renderedRows,recentCount:scan?.recent.length,orderMatches,saveAttempted,saveConfirmed,skipPurchase:options.skipPurchase===true||confirmedFields.commission===true,commission:confirmedFields.commission===true,entryOpened:true,entryDraftOpened:true,entryHeaderFilled:true,entryReview,entrySaved,entrySaveAttempted,entrySaveConfirmed,attachment,attachmentSaveAttempted,attachmentSaved,paymentConfirmAttempted,paymentConfirmed,species:confirmedFields.species,entryRecords:entryScan.count,entryMatches:entryScan.matches.length,originalNumber:confirmedFields.number,entryNumber:entryFields.number});success=true;
    }catch(e){
      const message=controller.signal.aborted?'Rotina cancelada.':String(e.message||e);diagnosticLogger.log('NF_RUN_EXCEPTION','Exceção da rotina de nota fiscal.',{message,lastStatus:lastInvoiceStatus,stack:controller.signal.aborted?null:String(e?.stack||''),state:runtimeState()});const state=entrySaveConfirmed?(attachmentSaved?(paymentConfirmed?'Documento, anexo e Forma Pagto processados; confira o encerramento.':paymentConfirmAttempted?'Documento e anexo salvos; confirmação da Forma Pagto não verificada. Não relance a nota.':'Documento e anexo salvos; Forma Pagto pendente. Não relance a nota.'):attachmentSaveAttempted?'Documento salvo; salvamento do anexo não confirmado. Não relance a nota.':'Documento salvo; anexo não concluído. Não relance a nota; confira Conhecimento.'):entrySaveAttempted?'Salvar solicitado; resultado não confirmado. Confira no Protheus antes de repetir.':entryDraftStarted?'Documento de Entrada não gravado; confira o formulário aberto.':saveConfirmed?'Pedido localizado após Salvar.':saveAttempted?'Salvar foi solicitado; resultado não confirmado. Confira no Protheus antes de repetir.':draftStarted?'Pedido não salvo pela automação; confira o formulário aberto.':queryStarted?'Fluxo interrompido antes de gravar a entrada; consulte o motivo específico acima e o log.':'Nenhuma alteração no Protheus.';subtitle.textContent=message;results.textContent=state;status(message+' '+state);if(ownProtection){await stopBackgroundProtection().catch(()=>{});ownProtection=false;}
      await waitEmergencyStop(controller);await diagnosticLogger.stopRun(controller.signal.aborted?'interrompida':'erro',{message,origin:runningAbortOrigin,draftStarted,saveAttempted,saveConfirmed,entryDraftStarted,entrySaveAttempted,entrySaveConfirmed,attachmentSaveAttempted,attachmentSaved,paymentConfirmAttempted,paymentConfirmed});
    }finally{interactiveDebug();if(ownProtection)await stopBackgroundProtection().catch(()=>{});await callInvoiceNative('finish').catch(()=>{});done=true;if(controller.signal.aborted)backdrop.remove();close.textContent='Fechar';invoiceButtonEnabled(close,true);if(runningController===controller){await waitEmergencyStop(runningController);runningController=null;runningAbortOrigin='none';setCancelEnabled(false);}item.disabled=false;if(success)hideDebugPanel();}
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
    item.disabled=true;item.style.cursor='default';item.style.background='var(--pos-ui-bg-eef6fb, #eef6fb)';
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
      await waitEmergencyStop(runningController);runningController=null;runningAbortOrigin='none';setCancelEnabled(false);
      item.textContent=original;item.disabled=false;item.style.cursor='pointer';
      item.style.background='transparent';
      closeMenu();
      // Manter debug apenas se erro; no sucesso o comando de impressao ja foi enviado.
      if(completed)hideDebugPanel();
    }
  }

  async function runIssCorretoraRoutine(item, routine, runOptions) {
    const displayOptions = api.getIssRunDisplayOptions(runOptions);
    const issBaseDate=runOptions?.issBaseDate;
    let dateGuard=null;
    const original = routine.label;
    let keepDebugOpenForRecorder = false;
    item.disabled = true;
    item.style.cursor = 'default';
    item.style.background = 'var(--pos-ui-bg-eef6fb, #eef6fb)';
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
        stage: 'pdf-identification', issBaseDate, showGuideConference: displayOptions.showGuideConference,
        showProtheusRecords: displayOptions.showProtheusRecords,
        startAfterFilter: displayOptions.startAfterFilter,
        settleAllRecords: displayOptions.settleAllRecords,
        pauseAtDueDate: displayOptions.pauseAtDueDate
      }
    });

    try {
      if(!api.parseSantanderProtheusBaseDate(issBaseDate))throw Error('ISS: confirme a data-base antes de iniciar.');
      const searching = 'ISS CORRETORA — procurando guia DAMSP...';
      item.textContent = searching;
      setDebugStatus(searching);
      diagnosticLogger.log('STATUS', searching, runtimeState());

      const rawSource = await readIssCorretoraPdf(runOptions?.issPeriod||'');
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
        dateGuard=await prepareIssConfirmedBaseDate(issBaseDate,{
          signal:runningController.signal,startAfterFilter:displayOptions.startAfterFilter,filterRules,
          onTrustedClick:target=>sendTrustedClick(target,{issGuard:true}),onTrustedKey:sendTrustedKey,
          onStatus:message=>{item.textContent=message;setDebugStatus(message);diagnosticLogger.log('STATUS',message,runtimeState());},
          onLog:(category,message,data)=>diagnosticLogger.log(category,message,data)
        });
        if (dateGuard.startAfterFilter) {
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

          await dateGuard.assertDate();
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

        await dateGuard.assertDate();
        const collecting = 'ISS CORRETORA — coletando registros encontrados no Protheus...';
        item.textContent = collecting;
        setDebugStatus(collecting);
        diagnosticLogger.log('STATUS', collecting, runtimeState());
        const protheusRecords = await api.collectIssProtheusGridRecords(document, {
          signal: runningController.signal,
          onTrustedClick: (target) => sendTrustedClick(target, { issGuard: true })
        });
        if (dateGuard.startAfterFilter) api.assertIssPreappliedFilter(protheusRecords, filterRules);
        await dateGuard.assertDate();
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
        await dateGuard.assertDate();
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
              'Data da baixa e débito: ' + issBaseDate + '\n' +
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
              await dateGuard.assertDate();
              const settled = await api.settleIssRecordInProtheus(document, record, {
                expectedPaymentDate:issBaseDate,
                issAdaptiveWait:true,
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
        item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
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
        item.style.color = 'var(--pos-ui-text-a12622, #a12622)';
        setDebugStatus('ERRO: ' + message);
        diagnosticLogger.log('ERROR', 'Falha na rotina ISS Corretora.', {
          message,
          stack: error && error.stack ? String(error.stack).slice(0, 4000) : ''
        });
        await diagnosticLogger.stopRun('erro', { message });
        window.setTimeout(() => {
          item.textContent = original;
          item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
          item.disabled = false;
          item.style.cursor = 'pointer';
          item.style.background = 'transparent';
        }, 4500);
      }
    } finally {
      await waitEmergencyStop(runningController);runningController=null;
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
    display: 'block', width: '100%', padding: '10px 11px', marginBottom: '5px', border: '1px solid var(--pos-ui-border-c7dce8, #c7dce8)',
    borderRadius: '7px', background: 'var(--pos-ui-bg-f3f9fc, #f3f9fc)', color: 'var(--pos-ui-text-00659a, #00659a)', textAlign: 'left',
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
      color: 'var(--pos-ui-text-1a1a1a, #1a1a1a)',
      textAlign: 'left',
      fontFamily: 'Arial, sans-serif',
      fontSize: '13px',
      cursor: 'pointer'
    });

    item.addEventListener('click', async () => {
      if (item.disabled) return;
      if (routine.id === 'nota-fiscal-cor' || routine.id === 'nota-fiscal-adm') {
        if(runningController||!invoiceEnvironmentConfirmed())return;
        const options=await showInvoiceCorOptions();
        if(options){if(options.files?.length>1)await runInvoiceBatchRoutine(item,routine,options);else await runInvoiceCorRoutine(item,routine,options);}
        return;
      }
      if (routine.id === 'reembolso-manual') {
        await showManualReimbursementRoutine(item,routine);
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
      item.style.background = 'var(--pos-ui-bg-eef6fb, #eef6fb)';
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
          item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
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
          item.style.color = 'var(--pos-ui-text-a12622, #a12622)';
          window.setTimeout(() => {
            item.textContent = original;
            item.style.color = 'var(--pos-ui-text-1a1a1a, #1a1a1a)';
            item.disabled = false;
            item.style.cursor = 'pointer';
            item.style.background = 'transparent';
          }, 3000);
        }
      } finally {
        if (backgroundProtectionActive) {
          try { await stopBackgroundProtection(); } catch (_) {}
        }
        await waitEmergencyStop(runningController);runningController=null;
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
    border: '1px solid var(--pos-ui-border-b9c3ca, #b9c3ca)',
    borderRadius: '7px',
    background: 'var(--pos-ui-bg-ffffff, #ffffff)',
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
      background: 'var(--pos-ui-bg-263238-icon, #263238)',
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
    refreshProtheusUiTheme();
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

  (panel.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(panel));
  (launcher.setAttribute("data-pos-ui-theme-root", ""), document.body.appendChild(launcher));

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
    try { window.removeEventListener('keydown', onEmergencyF11, true);window.removeEventListener('keyup',onEmergencyF11,true);chrome.runtime.onMessage.removeListener(onEmergencyCommand); } catch (_) {}
    try { document.removeEventListener('keydown', onEmergencyF11, true); } catch (_) {}
    try { document.removeEventListener('keydown', onUserKeyDiagnostic, true); } catch (_) {}
    try { document.removeEventListener('visibilitychange', onVisibilityDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('focus', onWindowFocusDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('blur', onWindowBlurDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('error', onWindowErrorDiagnostic); } catch (_) {}
    try { if (typeof window.removeEventListener === 'function') window.removeEventListener('unhandledrejection', onUnhandledRejectionDiagnostic); } catch (_) {}
    try { launcher.removeEventListener('click', onLauncherClick); } catch (_) {}
    try { panel.removeEventListener('click', onPanelClick); } catch (_) {}
    try { debugCancel.removeEventListener('click', onDebugCancel);debugCancel.removeEventListener('pointerdown',onDebugCancelDown); } catch (_) {}
    try { debugLogAuthorize.removeEventListener('click', onAuthorizeLogs); } catch (_) {}
    try { debugRecorderButton.removeEventListener('click', onGeneralRecorderButton); } catch (_) {}
    try { stopGeneralRecorderObservers(); } catch (_) {}
    try { document.getElementById(RUN_OPTIONS_ID)?.remove(); } catch (_) {}
    try { panel.remove(); } catch (_) {}
    try { launcher.remove(); } catch (_) {}
    try { debugPanel.remove(); } catch (_) {}
    try { if (uiThemeProbeTimer !== null) window.clearInterval(uiThemeProbeTimer); themeRoot.removeAttribute('data-pos-protheus-theme'); } catch (_) {}
    try { motionStyle.remove(); } catch (_) {}
    runtimeHandle.initialized = false;
    if (window.__PosProtheusContentRuntime === runtimeHandle) window.__PosProtheusContentRuntime = null;
  };
  runtimeHandle.cleanup = window.__PosProtheusUiCleanup;
})();
