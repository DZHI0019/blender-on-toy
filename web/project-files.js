// SPDX-License-Identifier: GPL-3.0-or-later

function localFilename(name) {
  const result = name.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/gu, '_');
  if (!result.toLowerCase().endsWith('.blend') || new TextEncoder().encode(result).length > 240) {
    throw new Error('请使用文件名较短的 .blend 项目。');
  }
  return result;
}

export function connectProjectFiles(engine) {
  const bar = document.getElementById('file-controls');
  const input = document.getElementById('project-input');
  const dialog = document.getElementById('project-dialog');
  const pick = document.getElementById('pick-project');
  const save = document.getElementById('save-project');
  const download = document.getElementById('download-project');
  const status = document.getElementById('file-status');
  const canvas = document.getElementById('canvas');
  let fileUrl;
  let serial = 0;
  let busy = false;

  function choose() {
    if (busy) return;
    input.value = '';
    input.click();
  }

  pick.addEventListener('click', choose);
  document.getElementById('choose-project').addEventListener('click', choose);
  input.addEventListener('change', async () => {
    const selected = Array.from(input.files);
    if (selected.length === 0 || busy) return;
    if (dialog.open) dialog.close();
    const target = `/mnt/toy-project-${++serial}`;
    const staged = [];
    busy = true;
    pick.disabled = true;
    save.disabled = true;
    status.textContent = '正在读取本地项目…';
    let created = false;
    try {
      const names = new Set(selected.map(file => localFilename(file.name)));
      if (names.size !== selected.length) throw new Error('所选项目中有同名文件。');
      engine.FS.mkdirTree(target);
      created = true;
      for (const file of selected) {
        if (file.size === 0) throw new Error('所选文件为空。');
        const path = `${target}/${localFilename(file.name)}`;
        staged.push(path);
        engine.FS.writeFile(path, new Uint8Array(await file.arrayBuffer()));
      }
      canvas.focus();
      engine.ccall('blender_web_file_open_at', null, ['string'], [`${target}/`]);
      status.textContent = '请选择要打开的项目';
    } catch (error) {
      for (const path of staged) {
        try { engine.FS.unlink(path); } catch {}
      }
      if (created) {
        try { engine.FS.rmdir(target); } catch {}
      }
      status.textContent = error instanceof Error ? error.message : '无法读取 .blend 项目。';
    } finally {
      busy = false;
      pick.disabled = false;
      save.disabled = false;
    }
  });

  save.addEventListener('click', () => {
    if (busy) return;
    try {
      canvas.focus();
      engine.ccall('blender_web_file_save_at', null, ['string'], ['/tmp/websave/']);
      status.textContent = '正在保存项目…';
    } catch {
      status.textContent = '无法保存项目。';
    }
  });

  window.__blenderFileOpenHook = () => {
    if (!busy && !dialog.open) dialog.showModal();
  };
  window.__blenderSaveDownload = path => {
    if (typeof path !== 'string' || !path.startsWith('/tmp/websave/') || path.includes('/../')) {
      status.textContent = 'Blender 返回了无效的保存位置。';
      return;
    }
    try {
      const bytes = engine.FS.readFile(path);
      const filename = localFilename(path.split('/').at(-1));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      if (fileUrl) URL.revokeObjectURL(fileUrl);
      fileUrl = url;
      download.href = url;
      download.download = filename;
      download.hidden = false;
      status.textContent = '项目已保存，可以下载。';
    } catch {
      status.textContent = '无法生成 .blend 下载文件。';
    }
  };
  window.addEventListener('pagehide', () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
  }, { once: true });
  const sizeWatch = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--workbench-file-height', `${bar.offsetHeight}px`);
  });
  sizeWatch.observe(bar);
  bar.hidden = false;
}
