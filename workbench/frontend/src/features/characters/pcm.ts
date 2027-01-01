export function monoWav(n: number, rate = 16000) {
  const bytes = new Uint8Array(44 + n * 2),
    view = new DataView(bytes.buffer);
  const label = (at: number, text: string) =>
    bytes.set(new TextEncoder().encode(text), at);
  label(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, n * 2, true);
  return { bytes, view };
}
