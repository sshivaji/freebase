import { PgnSplitter } from "./model";

const WINDOWS_1252 =
  "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

export function mixedText(
  data: Uint8Array,
  utf8 = new TextDecoder("utf-8", { fatal: true }),
): string {
  let out = "",
    start = 0,
    i = 0;
  while (i < data.length) {
    const b = data[i];
    if (b < 0x80) {
      i++;
      continue;
    }
    const size =
      b >= 0xc2 && b <= 0xdf
        ? 2
        : b >= 0xe0 && b <= 0xef
          ? 3
          : b >= 0xf0 && b <= 0xf4
            ? 4
            : 0;
    const next = data[i + 1];
    let valid = size > 0 && i + size <= data.length;
    for (let j = 1; valid && j < size; j++)
      valid = data[i + j] >= 0x80 && data[i + j] <= 0xbf;
    valid &&=
      !(b === 0xe0 && next < 0xa0) &&
      !(b === 0xed && next >= 0xa0) &&
      !(b === 0xf0 && next < 0x90) &&
      !(b === 0xf4 && next >= 0x90);
    if (valid) {
      i += size;
      continue;
    }
    out += utf8.decode(data.subarray(start, i));
    out +=
      b >= 0x80 && b <= 0x9f ? WINDOWS_1252[b - 0x80] : String.fromCharCode(b);
    start = ++i;
  }
  return out + utf8.decode(data.subarray(start));
}

/** PGN structure is ASCII. Split its original bytes before decoding names and
 * comments, since merged reference bases can mix UTF-8 and Windows-1252 games. */
export class PgnByteStream {
  private splitter = new PgnSplitter();
  private utf8 = new TextDecoder("utf-8", { fatal: true });
  private prefix: number[] = [];
  private started = false;
  legacyGames = 0;

  push(bytes = new Uint8Array(), final = false): string[] {
    if (!this.started) {
      const take = Math.min(3 - this.prefix.length, bytes.length);
      this.prefix.push(...bytes.subarray(0, take));
      bytes = bytes.subarray(take);
      if (this.prefix.length < 3 && !final) return [];
      this.started = true;
      if (
        this.prefix[0] !== 0xef ||
        this.prefix[1] !== 0xbb ||
        this.prefix[2] !== 0xbf
      ) {
        const combined = new Uint8Array(this.prefix.length + bytes.length);
        combined.set(this.prefix);
        combined.set(bytes, this.prefix.length);
        bytes = combined;
      }
    }
    const blocks: string[] = [];
    for (let i = 0; i < bytes.length; i += 8192)
      blocks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    return this.splitter.push(blocks.join(""), final).map((raw) => {
      if (!/[^\x00-\x7f]/.test(raw)) return raw;
      const data = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
      try {
        return this.utf8.decode(data);
      } catch {
        this.legacyGames++;
        return mixedText(data, this.utf8);
      }
    });
  }
}
