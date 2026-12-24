
// Runs on the audio thread. Sends the microphone samples to the page in blocks.
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(4096);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0][0]; // first input, first (mono) channel
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      this.block[this.filled++] = channel[i];

      if (this.filled === this.block.length) {
        this.port.postMessage(this.block.slice(0));
        this.block.fill(0);
        this.filled = 0;
      }
    }

    return true;
  }
}

registerProcessor('capture-processor', CaptureProcessor);
