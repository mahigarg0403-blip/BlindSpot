
// Microphone -> windows of exactly window_s seconds at 16 kHz.

export async function resample(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples.slice();

  const length = Math.round((samples.length * toRate) / fromRate);
  const offline = new OfflineAudioContext(1, length, toRate);
  const buffer = offline.createBuffer(1, samples.length, fromRate);
  buffer.copyToChannel(samples, 0);

  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();

  return (await offline.startRendering()).getChannelData(0).slice();
}

// ctx must be created (and resumed) from a button tap.
export async function startMic(ctx, windowSeconds, onWindow, onProgress) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      // Keep these filters off; they can erase drilling noise.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const source = ctx.createMediaStreamSource(stream);
  const buffer = new Float32Array(
    Math.round(ctx.sampleRate * windowSeconds)
  );

  let filled = 0;
  let stopped = false;

  const push = (block) => {
    if (stopped) return;

    let offset = 0;

    while (offset < block.length) {
      const n = Math.min(block.length - offset, buffer.length - filled);
      buffer.set(block.subarray(offset, offset + n), filled);
      filled += n;
      offset += n;

      if (filled === buffer.length) {
        const full = buffer.slice();
        buffer.fill(0);
        filled = 0;

        const endedAt = Date.now();

        resample(full, ctx.sampleRate, 16000).then((out) => {
          full.fill(0);
          if (!stopped) onWindow(out, endedAt);
          else out.fill(0);
        });
      }
    }

    block.fill(0);
    onProgress(filled / ctx.sampleRate);
  };

  const silent = ctx.createGain();
  silent.gain.value = 0;
  silent.connect(ctx.destination);

  let worker;

  if (ctx.audioWorklet) {
    await ctx.audioWorklet.addModule('/capture-worklet.js');
    worker = new AudioWorkletNode(ctx, 'capture-processor');
    worker.port.onmessage = (e) => push(e.data);
  } else {
    worker = ctx.createScriptProcessor(4096, 1, 1);
    worker.onaudioprocess = (e) =>
      push(e.inputBuffer.getChannelData(0).slice());
  }

  source.connect(worker);
  worker.connect(silent);

  return function stop() {
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    source.disconnect();
    worker.disconnect();
    silent.disconnect();
    buffer.fill(0);
    onProgress(0);
  };
}
