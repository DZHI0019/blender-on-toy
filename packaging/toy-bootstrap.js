// SPDX-License-Identifier: GPL-3.0-or-later
function fail(message) {
  document.getElementById('splash-status').textContent = message;
  document.getElementById('stage-card').dataset.phase = 'failed';
  document.getElementById('splash-shell').dataset.phase = 'failed';
  const retry = document.getElementById('retry-start');
  retry.hidden = false;
  retry.addEventListener('click', () => location.reload(), { once: true });
}

async function withDeadline(promise, milliseconds, message) {
  let timeout;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error(message)), milliseconds); }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function boot() {
  if (!navigator.gpu) throw new Error('当前环境未提供 WebGPU，请用支持 WebGPU 的浏览器打开。');
  if (crossOriginIsolated && typeof SharedArrayBuffer === 'function') {
    const { start } = await import('./launch.js');
    await start();
    return;
  }

  const directory = new URL('./', location.href);
  const editor = new URL('editor.html', directory);
  if (location.pathname === editor.pathname) {
    throw new Error('当前环境未提供 Blender 所需的多线程隔离。');
  }
  if (directory.pathname.split('/').filter(Boolean).length < 2 || !navigator.serviceWorker) {
    throw new Error('请在 Toy 的完整作品地址打开编辑器。');
  }

  const worker = new URL('toy-isolation.js', directory);
  const status = document.getElementById('splash-status');
  status.textContent = '正在准备多线程运行环境…';
  const old = await withDeadline(navigator.serviceWorker.getRegistration(editor.href), 7000, '查询编辑器工作线程超时。');
  const existing = old?.active ?? old?.waiting ?? old?.installing;
  if (existing && existing.scriptURL !== worker.href) {
    throw new Error('作品目录已有其他页面处理程序。');
  }
  if (!old) {
    await withDeadline(navigator.serviceWorker.register(worker.href, {
      scope: directory.href,
      updateViaCache: 'none',
    }), 15000, '注册编辑器工作线程超时。');
  }
  const ready = await withDeadline(navigator.serviceWorker.ready, 12000, '激活编辑器工作线程超时。');
  if (ready.scope !== directory.href || ready.active?.scriptURL !== worker.href) {
    throw new Error('当前运行环境没有匹配的编辑器工作线程。');
  }
  status.textContent = '正在打开 Blender…';
  setTimeout(() => fail('打开编辑器文档超时，请重新打开作品。'), 15000);
  location.replace(editor.href);
}

boot().catch(error => fail(error?.message || 'Blender 启动失败。'));
