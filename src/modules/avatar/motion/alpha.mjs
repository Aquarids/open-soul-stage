export function premultiplyRGBA(bytes) {
  for (let i = 0; i < bytes.length; i += 4) {
    const a = bytes[i + 3];
    if (a === 255) continue;
    bytes[i] = Math.round((bytes[i] * a) / 255);
    bytes[i + 1] = Math.round((bytes[i + 1] * a) / 255);
    bytes[i + 2] = Math.round((bytes[i + 2] * a) / 255);
  }
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
