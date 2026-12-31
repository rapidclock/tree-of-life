// MD5, only because GBIF names its small copies of pictures after the MD5 of their address. It protects nothing.

const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

export function md5(text) {
  const bytes = new TextEncoder().encode(text), n = bytes.length, words = new Int32Array(((n + 8 >> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= bytes[i] << (i % 4 * 8);
  words[n >> 2] |= 0x80 << (n % 4 * 8);
  words[words.length - 2] = n * 8;
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let at = 0; at < words.length; at += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const round = i >> 4, f = [b & c | ~b & d, d & b | ~d & c, b ^ c ^ d, c ^ (b | ~d)][round], g = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16;
      const sum = a + f + K[i] + words[at + g] | 0, turn = S[round * 4 + i % 4];
      [a, d, c, b] = [d, c, b, b + (sum << turn | sum >>> 32 - turn) | 0];
    }
    [a0, b0, c0, d0] = [a0 + a | 0, b0 + b | 0, c0 + c | 0, d0 + d | 0];
  }
  return [a0, b0, c0, d0].map(x => [0, 8, 16, 24].map(s => (x >>> s & 255).toString(16).padStart(2, '0')).join('')).join('');
}
