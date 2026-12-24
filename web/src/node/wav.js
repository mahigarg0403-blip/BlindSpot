// Join the windows and save them as a 16-bit mono WAV.
export function encodeWav(windows, sampleRate) {
  const total = windows.reduce((n, w) => n + w.length, 0);
  const view = new DataView(new ArrayBuffer(44 + total * 2));

  const text = (at, s) =>
    [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));

  text(0, 'RIFF');
  view.setUint32(4, 36 + total * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, total * 2, true);

  let at = 44;
  for (const w of windows) {
    for (const s of w) {
      const v = Math.max(-1, Math.min(1, s));
      view.setInt16(at, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      at += 2;
    }
  }

  return new Uint8Array(view.buffer);
}