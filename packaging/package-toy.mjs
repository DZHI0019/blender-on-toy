// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from './zip.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const shared = join(project, 'shared');
const sourceLicense = join(shared, 'licenses');
const knownAssetHash = '0166cc165147cf2aa77b49b1d13b37b2a1f1d7f5ac54425136577bd3f9a267c6';
const sizeLimit = 50_000_000;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function assertZstd(data, name) {
  if (data.length < 4 || data.readUInt32LE() !== 0xfd2fb528) {
    throw new Error(`${name} is not a Zstandard frame.`);
  }
}

async function main([nativeDirectory, compactAssetArchive, outputDirectory]) {
  if (!nativeDirectory || !compactAssetArchive || !outputDirectory) {
    throw new Error('Usage: node package-toy.mjs <native-output> <assets.tar.zst> <output-directory>');
  }
  const files = new Map();
  const copy = async (source, name) => { files.set(name, await readFile(source)); };
  const native = resolve(nativeDirectory);
  const out = resolve(outputDirectory);
  const web = join(project, 'web');
  const decoder = join(project, 'decoder');
  const [archive, wasm, glue, engineManifest] = await Promise.all([
    readFile(compactAssetArchive),
    readFile(join(native, 'blender.wasm.zst')),
    readFile(join(native, 'blender.js')),
    readFile(join(native, 'engine-manifest.json'), 'utf8'),
  ]);
  assertZstd(archive, 'assets.tar.zst');
  assertZstd(wasm, 'blender.wasm.zst');
  if (sha256(archive) !== knownAssetHash) throw new Error('Unexpected Blender resource archive.');
  if (/wasmfs_(?:mount_localdir|create_localdir_backend)|localdir_mount_status/.test(glue.toString('utf8'))) {
    throw new Error('Native JavaScript still references the removed local-directory code.');
  }
  const { wasmDecodedBytes } = JSON.parse(engineManifest);
  if (!Number.isSafeInteger(wasmDecodedBytes) || wasmDecodedBytes < 1 || wasmDecodedBytes > 256 * 1024 * 1024) {
    throw new Error('Invalid decoded WebAssembly byte length.');
  }
  files.set('blender.js', glue);
  files.set('blender.wasm.bin', wasm);
  files.set('assets.tar.bin', archive);
  files.set('manifest.json', Buffer.from(JSON.stringify({
    'blender.wasm.bin': wasmDecodedBytes,
    'assets.tar.bin': 61_706_240,
  })));

  for (const name of await readdir(web)) {
    if (/^[a-z][a-z\d-]*\.(?:js|css|html)$/u.test(name)) await copy(join(web, name), name);
  }
  for (const name of ['touch-controls.css', 'touch-controls.js', 'toy-loading-snake.js', 'toy-loading-snake.css']) {
    await copy(join(shared, 'ui', name), name);
  }
  for (const name of ['toy-bootstrap.js', 'toy-isolation.js']) {
    await copy(join(project, 'packaging', name), name);
  }
  await copy(join(decoder, 'zstd-decoder.js'), 'zstd-decoder.js');
  await copy(join(decoder, 'dist', 'zstd-module.js'), 'zstd-module.js');
  await copy(join(decoder, 'dist', 'Zstandard-BSD-3-Clause.txt'), 'licenses/Zstandard-BSD-3-Clause.txt');
  await copy(join(project, 'packaging', 'Emscripten-LICENSE.txt'), 'licenses/Emscripten-LICENSE.txt');
  await copy(join(sourceLicense, 'GPL-3.0.txt'), 'LICENSE.txt');
  await copy(join(sourceLicense, 'Blender-THIRD_PARTY_NOTICES.txt'), 'THIRD_PARTY_NOTICES.txt');
  for (const name of ['Dawn-LICENSE.txt', 'Firefox-wasm-MPL-2.0.txt', 'Mesa-Wink-license.rst', 'NumPy-LICENSE.txt', 'OFL-Noto-CJK.txt', 'oneTBB-LICENSE.txt']) {
    await copy(join(sourceLicense, name), `licenses/${name}`);
  }
  await copy(join(project, 'packaging', 'NOTICES.txt'), 'NOTICES.txt');
  await copy(join(project, 'rights', 'FONT-NOTICES.txt'), 'licenses/FONT-NOTICES.txt');

  const page = files.get('index.html')?.toString('utf8');
  if (!page?.includes('<head>') || !files.has('launch.js') ||
      /\b(?:src|href)\s*=\s*["'](?:https?:|\/)/iu.test(page)) {
    throw new Error('Expected an isolated-launch shell with local relative resources.');
  }
  const marker = '<meta name="toy-editor-document" content="blender">';
  const editor = page.includes(marker) ? page : page.replace('<head>', `<head>\n    ${marker}`);
  files.set('editor.data', Buffer.from(editor));

  const bytes = makeZip(files);
  const hash = sha256(bytes);
  if (bytes.length > sizeLimit) throw new Error(`Toy package exceeds 50 MB (${bytes.length} bytes).`);
  await mkdir(out, { recursive: true });
  const file = join(out, `toy-blender-${hash.slice(0, 12)}.zip`);
  await writeFile(file, bytes);
  const result = { file, bytes: bytes.length, limit: sizeLimit, sha256: hash, entries: files.size,
    nativeWasmSha256: sha256(wasm), assetsSha256: sha256(archive) };
  await writeFile(join(out, 'TOY-PACKAGE.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}

main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
