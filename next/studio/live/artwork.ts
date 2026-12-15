// Use the front cover in common ID3v2.3 / v2.4 files. Never fetch linked
// pictures or read the whole recording. Unsupported tags get the music glyph.
export async function mp3Artwork(file: File) {
  const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  const name = (bytes: Uint8Array) => String.fromCharCode(...bytes);
  if (header.length !== 10 || name(header.subarray(0, 3)) !== 'ID3') return;
  const version = header[3];
  if ((version !== 3 && version !== 4) || header[5] & 0xc0) return;
  const decode = (bytes: Uint8Array, syncSafe: boolean) =>
    bytes.reduce((value, byte) => value * (syncSafe ? 128 : 256) + (byte & (syncSafe ? 127 : 255)), 0);
  const size = decode(header.subarray(6), true);
  if (size < 14 || size > 5 * 1024 * 1024) return;
  const tag = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer());
  let picture: Blob | undefined;
  for (let pos = 0; pos + 10 <= tag.length && tag[pos]; ) {
    const id = name(tag.subarray(pos, pos + 4));
    const length = decode(tag.subarray(pos + 4, pos + 8), version === 4);
    const start = pos + 10,
      end = start + length;
    if (!length || end > tag.length) break;
    const flags = tag[pos + 9];
    pos = end;
    if (id !== 'APIC' || flags || length < 12) continue;
    const frame = tag.subarray(start, end);
    const mimeEnd = frame.indexOf(0, 1);
    if (mimeEnd < 1 || mimeEnd > 35) continue;
    const mime = name(frame.subarray(1, mimeEnd)).toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(mime)) continue;
    const wide = frame[0] === 1 || frame[0] === 2;
    const step = wide ? 2 : 1;
    let at = mimeEnd + 2;
    while (at < frame.length && (frame[at] || (wide && frame[at + 1]))) at += step;
    at += step;
    if (frame[at] !== 0xff && frame[at] !== 0x89) continue;
    const blob = file.slice(10 + start + at, 10 + end, mime);
    if (frame[mimeEnd + 1] === 3) return blob;
    picture ??= blob;
  }
  return picture;
}
