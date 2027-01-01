class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(320);
    this.offset = 0;
  }
  process(inputs) {
    const data = inputs[0]?.[0];
    if (data)
      for (const value of data) {
        this.frame[this.offset++] = value;
        if (this.offset === this.frame.length) {
          this.port.postMessage(this.frame, [this.frame.buffer]);
          this.frame = new Float32Array(320);
          this.offset = 0;
        }
      }
    return true;
  }
}
registerProcessor("voice-capture", VoiceCapture);
