// SPDX-License-Identifier: GPL-3.0-or-later
import instantiateDecoder from './zstd-module.js';

const maximumDecodedBytes = 256 * 1024 * 1024;

export async function createZstdDecoder() {
  const module = await instantiateDecoder();

  return function decode(frame, expectedBytes) {
    if (!(frame instanceof Uint8Array) || !frame.length || !Number.isSafeInteger(expectedBytes) ||
        expectedBytes < 1 || expectedBytes > maximumDecodedBytes) {
      throw new Error('Zstandard 资源长度无效。');
    }

    let input = 0;
    let output = 0;
    try {
      input = module._malloc(frame.length);
      output = module._malloc(expectedBytes);
      if (!input || !output) throw new Error('浏览器没有足够的内存解压资源。');
      module.HEAPU8.set(frame, input);
      const size = module._ZSTD_decompress(output, expectedBytes, input, frame.length);
      if (module._ZSTD_isError(size) || size !== expectedBytes) {
        throw new Error('Zstandard 解压结果与打包清单不符。');
      }
      return module.HEAPU8.slice(output, output + size);
    } finally {
      if (output) module._free(output);
      if (input) module._free(input);
    }
  };
}
