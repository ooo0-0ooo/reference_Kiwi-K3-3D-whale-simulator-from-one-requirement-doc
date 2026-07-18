/**
 * main — 入口：WebGL 可用性检查 → 初始化 → 开始流程。
 *
 * 失败路径（architecture.md §14）：
 *  - WebGL 不可用 → #error-overlay 明确说明，不留黑画布；
 *  - 初始化失败 → 错误浮层 + 重试（重新加载）；
 *  - Pointer Lock 被拒 → 进入游戏但提示（无头环境可玩）；
 *  - WebGL context lost → Game 内暂停/恢复，恢复失败给重载入口。
 */

function showError(message: string, detail: string): void {
  const overlay = document.getElementById('error-overlay');
  const msg = document.getElementById('error-message');
  const det = document.getElementById('error-detail');
  if (overlay && msg && det) {
    msg.textContent = message;
    det.textContent = detail;
    overlay.classList.add('visible');
  }
}

function setStartStatus(text: string): void {
  const el = document.getElementById('start-status');
  if (el) el.textContent = text;
}

/** WebGL 可用性探测（不可用必须显式报错） */
function webglAvailable(): boolean {
  try {
    const probe = document.createElement('canvas');
    return !!(probe.getContext('webgl2') ?? probe.getContext('webgl'));
  } catch {
    return false;
  }
}

async function boot(): Promise<void> {
  if (!webglAvailable()) {
    document.getElementById('start-overlay')?.classList.add('hidden');
    showError(
      '当前浏览器不支持 WebGL，无法进入海洋',
      '请使用支持 WebGL2 的桌面浏览器（Chrome / Edge / Firefox / Safari 较新版本），并确认硬件加速已开启。',
    );
    return;
  }

  const app = document.getElementById('app');
  if (!app) throw new Error('#app 不存在');
  const canvas = document.createElement('canvas');
  app.appendChild(canvas);

  const params = new URLSearchParams(window.location.search);
  const game = params.get('engine') === 'babylon'
    ? new (await import('./engine/BabylonGame.js')).BabylonGame(canvas, window.location.search)
    : new (await import('./app/Game.js')).Game(canvas, window.location.search);
  try {
    setStartStatus('正在初始化海洋与鲸体…');
    await game.init();
  } catch (err) {
    document.getElementById('start-overlay')?.classList.add('hidden');
    showError('初始化失败', err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err));
    return;
  }

  game.markReady();
  setStartStatus('海洋已经苏醒');

  let started = false;
  const helpOverlay = document.getElementById('help-overlay');
  const openHelp = (): void => {
    helpOverlay?.classList.add('visible');
    document.exitPointerLock?.();
    if (started) game.pause(true);
  };
  const closeHelp = (): void => {
    helpOverlay?.classList.remove('visible');
    if (started) {
      game.pause(false);
      game.retryPointerLock();
    }
  };
  document.getElementById('help-button')?.addEventListener('click', openHelp);
  document.getElementById('help-close')?.addEventListener('click', closeHelp);
  helpOverlay?.addEventListener('click', (event) => {
    if (event.target === helpOverlay) closeHelp();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && helpOverlay?.classList.contains('visible')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeHelp();
    }
  }, true);

  document.getElementById('error-retry')?.addEventListener('click', () => window.location.reload());
  canvas.addEventListener('click', () => game.retryPointerLock());

  const startButton = document.getElementById('start-button');
  startButton?.addEventListener('click', () => {
    void game.start().then(() => {
      started = true;
      document.getElementById('start-overlay')?.classList.add('hidden');
    });
  });
}

void boot();
