import { onBeforeUnmount, ref } from "vue";

export function useVoice(path: string) {
  const lips = ref(0),
    playing = ref(0);
  let context: AudioContext | undefined,
    source: AudioBufferSourceNode | undefined,
    analyser: AnalyserNode | undefined;
  let output: MediaStreamAudioDestinationNode | undefined;
  function stream() {
    unlock();
    if (!output) {
      output = context!.createMediaStreamDestination();
      analyser?.connect(output);
      const silence = context!.createConstantSource();
      silence.offset.value = 0;
      silence.connect(output);
      silence.start();
    }
    return output.stream;
  }
  let ticket = 0,
    frame = 0;
  function unlock() {
    try {
      context ??= new AudioContext();
      if (context.state !== "running") void context.resume().catch(() => {});
    } catch {}
  }
  let finished: (() => void) | undefined;
  function stop() {
    finished?.();
    finished = undefined;
    ticket++;
    cancelAnimationFrame(frame);
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {}
      source.disconnect();
      source = undefined;
    }
    analyser?.disconnect();
    analyser = undefined;
    lips.value = 0;
    playing.value = 0;
  }
  async function play(id: number, start: () => void, query = "") {
    stop();
    unlock();
    const audio = context,
      n = ticket;
    if (!audio) throw Error();
    const result = await fetch(path + "/audio/" + id + query);
    if (!result.ok) throw Error();
    const buffer = await audio.decodeAudioData(await result.arrayBuffer());
    if (n !== ticket) return;
    if (audio.state !== "running") throw Error();
    source = audio.createBufferSource();
    source.buffer = buffer;
    const meter = audio.createAnalyser();
    analyser = meter;
    meter.fftSize = 1024;
    const samples = new Float32Array(meter.fftSize);
    source.connect(meter);
    meter.connect(audio.destination);
    if (output) meter.connect(output);
    source.onended = () => {
      if (n === ticket) stop();
    };
    playing.value = id;
    start();
    source.start();
    function tick() {
      if (n !== ticket) return;
      meter.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const v of samples) energy += v * v;
      const open = Math.min(
        1,
        Math.max(0, (Math.sqrt(energy / samples.length) - 0.009) * 7.5),
      );
      lips.value += (open - lips.value) * (open > lips.value ? 0.72 : 0.44);
      frame = requestAnimationFrame(tick);
    }
    tick();
    await new Promise<void>((resolve) => {
      finished = resolve;
    });
  }
  onBeforeUnmount(() => {
    stop();
    void context?.close();
  });
  return { lips, playing, unlock, stop, play, stream };
}
