
 // Plays an audio file into the node in real time, one window at a time.
import { resample } from './capture.js';

export async function startFile(
  ctx,
  file,
  windowSeconds,
  onWindow,
  onProgress,
  onEnd
) {
  const audio = await ctx.decodeAudioData(await file.arrayBuffer());

  const mono = new Float32Array(audio.length);

  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);

    for (let i = 0; i < data.length; i++) {
      mono[i] += data[i] / audio.numberOfChannels;
    }
  }

  const samples = await resample(mono, audio.sampleRate, 16000);

  const player = ctx.createBufferSource();
  player.buffer = audio;
  player.connect(ctx.destination);

  const startedAt = Date.now();
  player.start();

  const size = windowSeconds * 16000;
  const timers = [];

  // A leftover piece shorter than 1 s is skipped.
  const count = Math.max(
    1,
    Math.ceil((samples.length - 16000) / size)
  );

  for (let n = 0; n < count; n++) {
    const chunk = new Float32Array(size);
    chunk.set(samples.subarray(n * size, (n + 1) * size));

    const ms = Math.min(
      (n + 1) * windowSeconds,
      audio.duration
    ) * 1000;

    timers.push(setTimeout(async () => {
      await onWindow(
        chunk,
        startedAt + ms,
        startedAt + n * windowSeconds * 1000
      );

      if (n === count - 1) onEnd();
    }, ms));

    timers.push(
      setTimeout(() => onProgress(windowSeconds), ms - 100)
    );
  }

  return function stop() {
    timers.forEach(clearTimeout);

    try {
      player.stop();
    } catch {
      // Already finished.
    }

    onProgress(0);
  };
}
