// SPDX-License-Identifier: GPL-3.0-or-later

const sector = 512;
const text = new TextDecoder('utf-8', { fatal: true });

function field(bytes, start, end) {
  const range = bytes.subarray(start, end);
  const terminator = range.indexOf(0);
  return text.decode(terminator === -1 ? range : range.subarray(0, terminator));
}

function octal(header, start, end) {
  const digits = field(header, start, end).trim();
  if (!/^[0-7]+$/u.test(digits)) throw new Error('资源归档含有无效的数字字段。');
  return Number.parseInt(digits, 8);
}

function localPath(name) {
  if (name.includes('\\') || name.includes('\0')) throw new Error('资源归档路径无效。');
  const segments = name.split('/').filter(part => part && part !== '.');
  if (segments.includes('..')) throw new Error('资源归档路径超出目录。');
  return segments.join('/');
}

function paxPath(payload) {
  let path;
  let start = 0;
  while (start < payload.length) {
    const space = payload.indexOf(32, start);
    if (space === -1) throw new Error('资源归档的扩展头不完整。');
    const rawLength = text.decode(payload.subarray(start, space));
    const length = Number(rawLength);
    const end = start + length;
    if (!/^[1-9][0-9]*$/u.test(rawLength) || end > payload.length ||
        end <= space + 2 || payload[end - 1] !== 10) {
      throw new Error('资源归档的扩展头长度无效。');
    }
    const entry = text.decode(payload.subarray(space + 1, end - 1));
    if (entry.startsWith('path=')) path = entry.slice(5);
    // The payload length must be carried by the actual file header.
    if (entry.startsWith('size=') || entry.startsWith('GNU.sparse.')) {
      throw new Error('资源归档使用了不受支持的扩展。');
    }
    start = end;
  }
  return path;
}

export function openAssetArchive(bytes) {
  const directories = new Map([['', new Set()]]);
  const files = new Map();
  let nextName;
  let done = false;

  function addDirectory(path) {
    if (files.has(path)) throw new Error('资源归档的文件与目录路径冲突。');
    if (directories.has(path)) return;
    const slash = path.lastIndexOf('/');
    const parent = path.slice(0, Math.max(slash, 0));
    addDirectory(parent);
    directories.get(parent).add(path.slice(slash + 1));
    directories.set(path, new Set());
  }

  for (let offset = 0; offset + sector <= bytes.length;) {
    const header = bytes.subarray(offset, offset + sector);
    if (header.every(value => value === 0)) {
      done = true;
      break;
    }
    const checksum = header.reduce((sum, value, index) =>
      sum + (index >= 148 && index < 156 ? 32 : value), 0);
    if (octal(header, 148, 156) !== checksum) throw new Error('资源归档头部校验失败。');

    const start = offset + sector;
    const size = octal(header, 124, 136);
    const end = start + size;
    offset = start + Math.ceil(size / sector) * sector;
    if (end > bytes.length || offset > bytes.length) throw new Error('资源归档的文件内容不完整。');

    const kind = header[156];
    if (kind === 76) { // GNU long name
      nextName = field(bytes, start, end);
      continue;
    }
    if (kind === 120) { // PAX extended header for the next file
      nextName = paxPath(bytes.subarray(start, end)) ?? nextName;
      continue;
    }
    if (kind === 103) { // Global PAX header
      if (paxPath(bytes.subarray(start, end)) !== undefined) {
        throw new Error('资源归档中有不受支持的全局路径。');
      }
      continue;
    }
    if (kind !== 0 && kind !== 48 && kind !== 53) {
      throw new Error('资源归档只接受普通文件和目录。');
    }

    const prefix = field(header, 345, 500);
    const shortName = field(header, 0, 100);
    const name = nextName ?? (prefix ? `${prefix}/${shortName}` : shortName);
    nextName = undefined;
    if (name.startsWith('/')) throw new Error('资源归档中有绝对路径。');
    const path = localPath(name);
    if (kind === 53) {
      addDirectory(path);
      continue;
    }
    if (!path || files.has(path) || directories.has(path)) {
      throw new Error('资源归档中有无效或重复的文件路径。');
    }
    const slash = path.lastIndexOf('/');
    const parent = path.slice(0, Math.max(slash, 0));
    addDirectory(parent);
    directories.get(parent).add(path.slice(slash + 1));
    files.set(path, bytes.subarray(start, end));
  }
  if (!done || !directories.has('5.3') || !directories.has('lib')) {
    throw new Error('资源归档未包含 Blender 的运行目录。');
  }

  function readOnly() {
    throw new Error('Blender 内置资源目录为只读。');
  }

  return {
    stat(name) {
      const path = localPath(name);
      if (directories.has(path)) return { isDir: true, size: 0 };
      const file = files.get(path);
      return file ? { isDir: false, size: file.byteLength } : null;
    },
    readFile(name) {
      const file = files.get(localPath(name));
      if (!file) throw new Error('找不到 Blender 内置资源。');
      return file;
    },
    readdir(name) {
      const entries = directories.get(localPath(name));
      if (!entries) throw new Error('找不到 Blender 内置资源目录。');
      return [...entries];
    },
    writeFile: readOnly,
    mkdir: readOnly,
    unlink: readOnly,
    rename: readOnly,
  };
}
