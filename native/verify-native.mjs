// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';

const directory = process.argv[2];
if (!directory) throw new Error('Usage: node verify-native.mjs <native-output-directory>');

const read = (name) => readFileSync(join(directory, name));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const report = JSON.parse(read('native-manifest.json'));
const engine = JSON.parse(read('engine-manifest.json'));
const javascript = read('blender.js');
const compressed = read('blender.wasm.zst');
const wasm = zstdDecompressSync(compressed);

assert.equal(sha256(javascript), report['blender.js'].sha256);
assert.equal(sha256(compressed), report['blender.wasm.zst'].sha256);
assert.equal(sha256(wasm), report['blender.wasm.zst'].uncompressedSha256);
assert.equal(wasm.length, engine.wasmDecodedBytes);

const module = await WebAssembly.compile(wasm);
const imports = WebAssembly.Module.imports(module);
const exports = WebAssembly.Module.exports(module);
for (const name of ['blender_web_file_open_at', 'blender_web_set_has_fsaccess', 'blender_web_mount_provider']) {
  assert.ok(exports.some((entry) => entry.kind === 'function' && entry.name === name), `Missing ${name}`);
}
for (const name of ['wasmfs_mount_localdir', 'wasmfs_localdir_mount_status', 'wasmfs_create_localdir_backend']) {
  assert.ok(!imports.some((entry) => entry.name === name), `Unexpected import ${name}`);
  assert.ok(!exports.some((entry) => entry.name === name), `Unexpected export ${name}`);
  assert.ok(!javascript.includes(name), `Unexpected script reference ${name}`);
}
assert.ok(!javascript.includes('/mnt/c/Users/'), 'The generated script contains a builder user path');
assert.ok(!wasm.includes('/mnt/c/Users/'), 'The generated module contains a builder user path');

console.log(JSON.stringify({
  valid: true,
  javascriptBytes: javascript.length,
  compressedBytes: compressed.length,
  uncompressedBytes: wasm.length,
  imports: imports.length,
  exports: exports.length,
  localDirectoryAdapter: 'absent',
}, null, 2));
