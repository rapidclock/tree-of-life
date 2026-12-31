// Small tools for the packed files in site/data. See pipeline/DATA.md.

export const text = new TextDecoder();

export async function unzip(bytes) {
  const { readable, writable } = new DecompressionStream('gzip'), writer = writable.getWriter(), reader = readable.getReader(), pieces = [];
  writer.write(bytes).catch(() => {});          // a broken file also fails in the loop below
  writer.close().catch(() => {});
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    size += value.length;
  }
  if (pieces.length === 1) return pieces[0];
  const whole = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

/** The n parts of an unzipped file. Their lengths stand at the start. */
export function parts(bytes, n) {
  const view = new DataView(bytes.buffer, bytes.byteOffset), out = [];
  let at = n * 4;
  for (let i = 0; i < n; i++) {
    const size = view.getUint32(i * 4, true);
    out.push(bytes.subarray(at, at + size));
    at += size;
  }
  return out;
}

/** Reads whole numbers of any size, one by one. They are stored with 7 bits to a byte. */
export function numbers(bytes) {
  let at = 0;
  return () => {
    let x = 0, unit = 1;
    for (;;) {
      const b = bytes[at++];
      x += (b & 127) * unit;
      if (b < 128) return x;
      unit *= 128;
    }
  };
}

export const list = s => (s ? s.split(';') : []);
