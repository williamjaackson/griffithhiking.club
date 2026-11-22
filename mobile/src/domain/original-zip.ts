// Stored ZIP entries preserve original bytes; no image encoder or compression.
export function originalZipParts(
  files: { name: string; bytes: Uint8Array }[],
): Uint8Array[] {
  const chunks: Uint8Array[] = [],
    directory: Uint8Array[] = [];
  let offset = 0,
    size = 0;
  const put = (v: DataView, o: number, n: number, len = 4) =>
    len === 2 ? v.setUint16(o, n, true) : v.setUint32(o, n, true);
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    let crc = 0xffffffff;
    for (const b of f.bytes) {
      crc ^= b;
      for (let k = 0; k < 8; k++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = new Uint8Array(30 + name.length),
      v = new DataView(local.buffer);
    put(v, 0, 0x04034b50);
    put(v, 4, 20, 2);
    put(v, 6, 0x800, 2);
    put(v, 12, 33, 2);
    put(v, 14, crc);
    put(v, 18, f.bytes.length);
    put(v, 22, f.bytes.length);
    put(v, 26, name.length, 2);
    local.set(name, 30);
    chunks.push(local, f.bytes);
    const central = new Uint8Array(46 + name.length),
      c = new DataView(central.buffer);
    put(c, 0, 0x02014b50);
    put(c, 4, 20, 2);
    put(c, 6, 20, 2);
    put(c, 8, 0x800, 2);
    put(c, 14, 33, 2);
    put(c, 16, crc);
    put(c, 20, f.bytes.length);
    put(c, 24, f.bytes.length);
    put(c, 28, name.length, 2);
    put(c, 42, offset);
    central.set(name, 46);
    directory.push(central);
    size += central.length;
    offset += local.length + f.bytes.length;
  }
  const end = new Uint8Array(22),
    e = new DataView(end.buffer);
  put(e, 0, 0x06054b50);
  put(e, 8, files.length, 2);
  put(e, 10, files.length, 2);
  put(e, 12, size);
  put(e, 16, offset);
  return [...chunks, ...directory, end];
}
