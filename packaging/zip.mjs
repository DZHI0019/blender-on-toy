// SPDX-License-Identifier: GPL-3.0-or-later
import { crc32, deflateRawSync } from 'node:zlib';

// ZIP32 is sufficient for this 50 MB artifact. Dates are held fixed for rebuilds.
export function makeZip(files) {
  const chunks = [];
  const directory = [];
  let offset = 0;
  for (const [path, raw] of [...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const name = Buffer.from(path);
    const compressed = deflateRawSync(raw, { level: 9 });
    const data = compressed.length < raw.length ? compressed : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(data === raw ? 0 : 8, 8);
    local.writeUInt16LE(0x0021, 12);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    chunks.push(local, name, data);
    offset += local.length + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.reduce((length, chunk) => length + chunk.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...directory, end]);
}
