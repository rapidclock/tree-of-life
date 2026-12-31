// Small tools for the packed files in site/data. See pipeline/DATA.md.

export const text = new TextDecoder();

export async function unzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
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
