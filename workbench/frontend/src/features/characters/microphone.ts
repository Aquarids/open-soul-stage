import { monoWav } from "./pcm";

export function speechSegments(free: boolean, deliver: (audio: Blob) => void) {
  let frames: Float32Array[] = [],
    voiced = 0,
    silence = 0,
    floor = 0.002;
  function reset() {
    frames = [];
    voiced = silence = 0;
  }
  function flush() {
    const send = voiced >= 5 && frames.length >= 9;
    if (send) {
      const n = frames.length - Math.max(0, silence - 10);
      const { bytes, view } = monoWav(n * 320);
      let j = 44;
      for (const samples of frames.slice(0, n))
        for (const sample of samples) {
          view.setInt16(
            j,
            Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
            true,
          );
          j += 2;
        }
      deliver(new Blob([bytes], { type: "audio/wav" }));
    }
    reset();
    return send;
  }
  function add(samples: Float32Array) {
    let sum = 0;
    for (const s of samples) sum += s * s;
    const rms = Math.sqrt(sum / samples.length);
    const above =
      rms > Math.max(free ? 0.009 : 0.0035, floor * (voiced >= 5 ? 2 : 3));
    frames.push(samples);
    if (above) {
      voiced++;
      silence = 0;
    } else {
      silence++;
      if (!voiced) floor += 0.04 * (Math.min(rms, 0.02) - floor);
    }
    if (free && voiced < 5 && silence > 6) voiced = 0;
    if (!voiced && frames.length > 15) frames.shift();
    if ((free && voiced >= 5 && silence >= 38) || frames.length >= 1400)
      flush();
    return voiced >= 5;
  }
  return { add, reset, flush };
}

export async function captureVoice(
  signal: AbortSignal,
  onFrame: (samples: Float32Array) => void,
  onEnded: () => void,
) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw Error("请在 localhost 或 HTTPS 中使用麦克风。");
  const ctx = new AudioContext({ sampleRate: 16000 });
  let stream: MediaStream | undefined, node: AudioWorkletNode | undefined;
  function close() {
    stream?.getTracks().forEach((t) => t.stop());
    if (node) {
      node.port.close();
      node.disconnect();
    }
    if (ctx.state !== "closed") void ctx.close().catch(() => {});
  }
  signal.addEventListener("abort", close, { once: true });
  try {
    await ctx.resume();
    const response = await fetch("/api/voice-input", { signal });
    if (!response.ok || !(await response.json()).available)
      throw Error("请先在「设置 → 灵魂 → 角色听觉」中配置音频模型。");
    await ctx.audioWorklet.addModule("/voice-capture.js");
    signal.throwIfAborted();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });
    signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    track.addEventListener("ended", onEnded, { signal });
    node = new AudioWorkletNode(ctx, "voice-capture", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    node.port.onmessage = (e) => {
      if (!signal.aborted) onFrame(e.data);
    };
    node.onprocessorerror = onEnded;
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
  } catch (e) {
    close();
    if (e instanceof DOMException && e.name === "NotAllowedError")
      throw Error("没有麦克风权限，请在浏览器或系统设置中允许录音。");
    if (e instanceof DOMException)
      throw Error("无法使用麦克风，请检查输入设备。");
    throw e;
  }
}
export async function transcribe(audio: Blob, signal: AbortSignal) {
  const response = await fetch("/api/voice-input", {
    method: "POST",
    body: audio,
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? "语音识别暂时不可用");
  return data.text as string;
}
