import { monoWav } from "./pcm";
import { inject } from "vue";
import { sceneAudio } from "./voice";

export function rainSound() {
  const audioBus = inject(sceneAudio)!;
  let ctx: AudioContext | undefined,
    rumble: GainNode,
    level: GainNode,
    filter: BiquadFilterNode,
    source: AudioBufferSourceNode;
  let started = 0;
  let strength = 1,
    storm = false,
    wet = false,
    indoor = false,
    quiet = false;
  function update() {
    if (!ctx) return;
    rumble.gain.setTargetAtTime(
      quiet || !storm || !wet ? 0 : indoor ? 0.52 : 0.86,
      ctx.currentTime,
      0.05,
    );
    filter.frequency.setTargetAtTime(
      indoor ? 1200 : 7600,
      ctx.currentTime,
      0.45,
    );
    level.gain.setTargetAtTime(
      !wet || quiet ? 0 : (indoor ? 0.064 : 0.085) * strength,
      ctx.currentTime,
      0.38,
    );
  }
  function unlock() {
    if (quiet) return;
    try {
      if (!ctx) {
        const { context, bus } = audioBus();
        ctx = context;
        const rate = ctx.sampleRate,
          b = ctx.createBuffer(2, rate * 7, rate);
        for (let i = 0; i < 2; i++) {
          const samples = b.getChannelData(i);
          for (let k = 0; k < samples.length; k++)
            samples[k] = (Math.random() * 2 - 1) * 0.44;
          for (let k = 0; k < 400; k++) {
            const start = Math.floor(
                Math.random() * (samples.length - rate * 0.07),
              ),
              amplitude = Math.random() ** 3 * 0.52;
            for (let j = 0; j < rate * 0.06; j++)
              samples[start + j] +=
                (Math.random() * 2 - 1) *
                amplitude *
                Math.exp(-j / (rate * 0.008));
          }
        }
        source = ctx.createBufferSource();
        source.buffer = b;
        source.loop = true;
        filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.Q.value = 0.25;
        rumble = ctx.createGain();
        rumble.gain.value = 0;
        rumble.connect(bus);
        level = ctx.createGain();
        level.gain.value = 0;
        source.connect(filter).connect(level).connect(bus);
        started = ctx.currentTime;
        source.start();
        update();
      }
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
    } catch {}
  }
  return {
    unlock,
    thunder() {
      if (
        !ctx ||
        ctx.state !== "running" ||
        quiet ||
        !storm ||
        !wet ||
        !source.buffer
      )
        return;
      const noise = ctx.createBufferSource(),
        low = ctx.createBiquadFilter(),
        env = ctx.createGain();
      noise.buffer = source.buffer;
      low.type = "lowpass";
      const start = ctx.currentTime + 0.8 + Math.random() * 1.5;
      low.frequency.setValueAtTime(185, start);
      low.frequency.exponentialRampToValueAtTime(58, start + 3.7);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(1.6, start + 0.12);
      env.gain.exponentialRampToValueAtTime(0.42, start + 0.52);
      env.gain.exponentialRampToValueAtTime(0.83, start + 0.76);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 4.5);
      noise.connect(low).connect(env).connect(rumble);
      noise.start(start, Math.random() * 2, 4.6);
    },
    sample() {
      if (!wet || quiet || !ctx || ctx.state !== "running" || !source.buffer)
        return null;
      const b = source.buffer,
        input = b.getChannelData(0),
        rate = 16000,
        n = rate * 2;
      const { bytes, view } = monoWav(n, rate);
      let low = 0;
      const start = (ctx.currentTime - started + b.duration - 2) % b.duration;
      for (let i = 0; i < n; i++) {
        const v =
          input[Math.floor((start + i / rate) * b.sampleRate) % input.length];
        low += (v - low) * (indoor ? 0.36 : 0.92);
        view.setInt16(
          44 + 2 * i,
          Math.max(-32767, Math.min(32767, low * 24576)),
          true,
        );
      }
      let raw = "";
      for (let i = 0; i < bytes.length; i += 8192)
        raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return "data:audio/wav;base64," + btoa(raw);
    },
    set(
      rain: boolean,
      inside: boolean,
      mute: boolean,
      intensity = 1,
      thunder = false,
    ) {
      storm = thunder;
      strength = Math.min(1.4, intensity);
      wet = rain;
      indoor = inside;
      quiet = mute;
      update();
    },
    close() {
      if (!ctx) return;
      source.stop();
      level.disconnect();
      rumble.disconnect();
      ctx = undefined;
    },
  };
}
