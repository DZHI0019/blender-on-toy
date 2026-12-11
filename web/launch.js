// SPDX-License-Identifier: GPL-3.0-or-later

import { openAssetArchive } from './asset-archive.js';
import { connectProjectFiles } from './project-files.js';
import { mountLoadingSnake } from './toy-loading-snake.js';
import { createZstdDecoder } from './zstd-decoder.js';

const engineFile = 'blender.wasm.bin';
const assetFile = 'assets.tar.bin';
const engineScript = new URL('./blender.js', import.meta.url);
const preparedFiles = [engineFile, assetFile];
const toyBundleLimit = 50_000_000;

function recordPhase(name) {
  performance.mark(`blender:${name}`);
}

async function openResource(name, signal) {
  const response = await fetch(new URL(name, import.meta.url), { mode: 'same-origin', signal });
  if (!response.ok) throw new Error(`${name} 加载失败（HTTP ${response.status}）。`);
  return response;
}

async function receiveResource(name, signal, track) {
  const response = await openResource(name, signal);
  const length = Number(response.headers.get('content-length'));
  const encoding = response.headers.get('content-encoding');
  const expected = Number.isSafeInteger(length) && length > 0 && length <= toyBundleLimit &&
    (!encoding || encoding.toLowerCase() === 'identity') ? length : null;
  track(name, 0, expected);
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > toyBundleLimit) throw new Error(`${name} 超出 Toy 上传包大小限制。`);
    track(name, bytes.length, bytes.length);
    return bytes;
  }

  let direct = expected === null ? null : new Uint8Array(expected);
  const chunks = [];
  let received = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (received + value.length > toyBundleLimit) throw new Error(`${name} 超出 Toy 上传包大小限制。`);
      if (direct && received + value.length <= direct.length) {
        direct.set(value, received);
      } else {
        if (direct) chunks.push(direct.subarray(0, received));
        direct = null;
        chunks.push(value);
      }
      received += value.length;
      track(name, received, expected !== null && received <= expected ? expected : null);
    }
  } finally {
    reader.releaseLock();
  }
  track(name, received, received);
  if (direct) return direct.subarray(0, received);

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function fitCanvas(canvas) {
  const width = Math.max(1, Math.round(canvas.clientWidth));
  const height = Math.max(1, Math.round(canvas.clientHeight));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

function startupArguments() {
  const preferences = [
    'import bpy',
    'workbench_ui = bpy.context.preferences.view',
    'workbench_ui.show_splash = False',
    "workbench_ui.language = 'zh_HANS'",
    'workbench_ui.use_translate_interface = True',
    'workbench_ui.use_translate_tooltips = True',
  ];
  if (matchMedia('(pointer: coarse)').matches) {
    preferences.push('bpy.context.preferences.inputs.use_mouse_continuous = False');
  }
  const preview = Array.isArray(window.__BARGS) ? window.__BARGS : [];
  return ['--factory-startup', '--disable-autoexec', '--python-expr', preferences.join('; '), ...preview];
}

function loadEngine(canvas, compiled, assets) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let phaseDone = false;

    function browserError(event) {
      finish(new Error(event.message || 'Blender 运行脚本报告错误。'));
    }

    function finish(error) {
      if (phaseDone) return;
      phaseDone = true;
      clearTimeout(deadline);
      window.removeEventListener('error', browserError);
      if (error) reject(error);
      else resolve(engine);
    }

    function handlePrint(message) {
      if (!phaseDone && typeof message === 'string' &&
          (message.includes('WGPU_FIRST_CONTENT') || message.includes('WINK_FIRST_FRAME'))) {
        recordPhase('first-frame');
        finish();
      }
      console.info(message);
    }

    const engine = {
      canvas,
      arguments: startupArguments(),
      mainScriptUrlOrBlob: engineScript.href,
      locateFile(name) {
        return new URL(name, engineScript).href;
      },
      geckoProviders: { 0: assets },
      preRun: [() => {
        Object.assign(engine.ENV, {
          BLENDER_SYSTEM_RESOURCES: '/assets/5.3',
          BLENDER_SYSTEM_PYTHON: '/assets',
          PYTHONHOME: '/assets',
          PYTHONDONTWRITEBYTECODE: '1',
          BLENDER_WEB_ASSET_PROVIDER: '1',
          BLENDER_WEB_AUTO_LOCALE: '1',
          LC_ALL: 'zh_HANS.UTF-8',
        });
      }],
      onRuntimeInitialized() {
        engine.ccall('blender_web_set_has_fsaccess', null, ['number'], [0]);
        recordPhase('runtime-initialized');
      },
      instantiateWasm(imports, receive) {
        const module = compiled;
        compiled = undefined;
        WebAssembly.instantiate(module, imports).then(instance => {
          receive(instance, module);
        }).catch(finish);
        return {};
      },
      onAbort(reason) {
        finish(new Error(`Blender 初始化中断。${reason ? ` ${reason}` : ''}`));
      },
      print: handlePrint,
      printErr: handlePrint,
    };

    const deadline = window.setTimeout(() => finish(new Error('Blender 未能在两分钟内完成初始化。')), 120000);
    window.addEventListener('error', browserError);
    window.Module = engine;
    script.src = engineScript.href;
    script.addEventListener('error', () => finish(new Error('Blender 运行脚本加载失败。')), { once: true });
    document.head.append(script);
  });
}

async function prepareEngine(signal, track, preparing) {
  let [sizes, decodeResource] = await Promise.all([
    openResource('manifest.json', signal).then(response => response.json()),
    createZstdDecoder(),
  ]);
  for (const name of preparedFiles) {
    if (!Number.isSafeInteger(sizes[name]) || sizes[name] <= 0) {
      throw new Error(`${name} 的解压长度记录无效。`);
    }
  }
  let remaining = preparedFiles.length;
  function unpack(name, compressed) {
    preparing();
    try {
      return decodeResource(compressed, sizes[name]);
    } finally {
      if (--remaining === 0) decodeResource = undefined;
    }
  }
  const engines = receiveResource(engineFile, signal, track).then(compressed => {
    return WebAssembly.compile(unpack(engineFile, compressed));
  }).then(compiled => {
    recordPhase('wasm-compiled');
    return compiled;
  });
  const assets = receiveResource(assetFile, signal, track).then(compressed => {
    return openAssetArchive(unpack(assetFile, compressed));
  }).then(provider => {
    recordPhase('assets-indexed');
    return provider;
  });
  return Promise.all([engines, assets]);
}

export async function start() {
  const shell = document.getElementById('splash-shell');
  const stage = document.getElementById('stage-card');
  const status = document.getElementById('splash-status');
  const transition = document.getElementById('toy-loading-transition');
  const progress = document.getElementById('engine-progress');
  const detail = document.getElementById('progress-detail');
  const retry = document.getElementById('retry-start');
  const canvas = document.getElementById('canvas');
  const abort = new AbortController();
  const samples = new Map();
  let lastUpdate = 0;
  let stopSnake;

  function track(name, bytes, expected) {
    samples.set(name, { bytes, expected });
    const now = performance.now();
    if (now - lastUpdate < 70 || stage.dataset.phase !== 'loading') return;
    lastUpdate = now;
    let knownBytes = 0;
    let receivedBytes = 0;
    for (const { bytes: transferred, expected: total } of samples.values()) {
      receivedBytes += transferred;
      knownBytes += total ?? 0;
    }
    if (preparedFiles.every(file => samples.get(file)?.expected > 0)) {
      progress.value = Math.min(1, receivedBytes / knownBytes);
      detail.textContent = `${Math.round(progress.value * 100)}%`;
    } else {
      progress.removeAttribute('value');
      detail.textContent = `${(receivedBytes / 1048576).toFixed(1)} MB`;
    }
  }

  function preparing() {
    if (stage.dataset.phase !== 'loading') return;
    stopSnake?.();
    stage.dataset.snakeWindow = 'initializing';
    stage.dataset.phase = 'console';
    transition.hidden = false;
    status.textContent = '正在解压与编译运行资源';
    recordPhase('resource-preparation');
  }

  try {
    if (!window.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
      throw new Error('当前页面未能启用 Blender 需要的多线程。');
    }
    if (!navigator.gpu) throw new Error('请使用支持 WebGPU 的浏览器打开 Blender。');
    status.textContent = '正在下载运行资源';
    stage.dataset.snakeWindow = 'network';
    stopSnake = mountLoadingSnake();
    fitCanvas(canvas);
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    recordPhase('resource-download');

    const adapter = navigator.gpu.requestAdapter().then(result => {
      if (!result) throw new Error('未检测到可用于 Blender 的图形设备。');
    });
    const [prepared] = await Promise.all([prepareEngine(abort.signal, track, preparing), adapter]);
    const [compiled, assets] = prepared;
    status.textContent = '正在启动 Blender';
    recordPhase('engine-start');
    const engine = await loadEngine(canvas, compiled, assets);
    window.addEventListener('resize', () => fitCanvas(canvas));
    connectProjectFiles(engine);
    stage.dataset.phase = 'ready';
    transition.hidden = true;
    document.getElementById('splash').classList.add('done');
    canvas.classList.add('ready');
    canvas.focus({ preventScroll: true });
  } catch (error) {
    abort.abort();
    stopSnake?.();
    shell.dataset.phase = 'failed';
    stage.dataset.phase = 'failed';
    transition.hidden = true;
    progress.hidden = true;
    detail.textContent = '';
    retry.hidden = false;
    retry.addEventListener('click', () => window.location.reload(), { once: true });
    status.textContent = error instanceof Error ? error.message : 'Blender 启动失败。';
  }
}
