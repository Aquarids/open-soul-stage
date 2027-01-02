export type VideoFrameSink = (
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
) => void;

function subtitle(ctx: CanvasRenderingContext2D, text: string) {
  if (!text) return;
  const { width, height } = ctx.canvas;
  const size = Math.round(Math.min(width, height) / 29);
  ctx.font = "600 " + size + 'px system-ui, "PingFang SC", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines: string[] = [];
  let line = "";
  for (const c of text) {
    if (
      c === "\n" ||
      (line && ctx.measureText(line + c).width > width * 0.82)
    ) {
      lines.push(line);
      line = "";
    }
    if (c !== "\n") line += c;
  }
  if (line) lines.push(line);
  const step = size * 1.45;
  const w =
    Math.max(...lines.map((s) => ctx.measureText(s).width), 0) + size * 1.6;
  const h = lines.length * step + size * 0.7;
  const y = height * 0.94 - h;
  ctx.fillStyle = "#100f20d9";
  ctx.beginPath();
  ctx.roundRect((width - w) / 2, y, w, h, size * 0.55);
  ctx.fill();
  ctx.fillStyle = "#fffaf2";
  lines.forEach((s, i) =>
    ctx.fillText(s, width / 2, y + h / 2 + (i - (lines.length - 1) / 2) * step),
  );
}

export function sceneVideo(
  text: () => string,
  ready: (canvas: HTMLCanvasElement) => void,
  failed: () => void,
): VideoFrameSink {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false })!;
  let last = -Infinity;
  return (width, height, paint) => {
    const now = performance.now();
    if (width < 2 || height < 2 || now - last < 1000 / 30 - 1) return;
    const first = last === -Infinity;
    if (first) {
      const scale = Math.min(
        1920 / Math.max(width, height),
        1080 / Math.min(width, height),
      );
      canvas.width = 2 * Math.round((width * scale) / 2);
      canvas.height = 2 * Math.round((height * scale) / 2);
    }
    const k = Math.min(canvas.width / width, canvas.height / height);
    const x = (canvas.width - width * k) / 2,
      y = (canvas.height - height * k) / 2;
    ctx.save();
    try {
      ctx.fillStyle = "#101226";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(x, y);
      ctx.scale(k, k);
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      paint(ctx);
    } catch {
      failed();
      return;
    } finally {
      ctx.restore();
    }
    ctx.save();
    subtitle(ctx, text());
    ctx.restore();
    last = now;
    if (first) ready(canvas);
  };
}

const formats = [
  "video/mp4;codecs=avc1.42E028,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9,opus",
  "video/mp4",
];

export const videoFormat =
  typeof MediaRecorder !== "undefined" &&
  typeof HTMLCanvasElement.prototype.captureStream === "function"
    ? formats.find((type) => MediaRecorder.isTypeSupported(type))
    : undefined;

type SaveWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
};

export async function prepareVideo(label: string) {
  if (!videoFormat)
    throw Error("当前环境不支持录制视频，请使用新版 Chrome 或 Edge。");
  const type = videoFormat.split(";")[0];
  const ext = type.split("/")[1];
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .replace(" ", "-")
    .replaceAll(":", "");
  const filename = "SoulStage-" + label + "-" + stamp + "." + ext;
  const file = await (window as SaveWindow).showSaveFilePicker?.({
    suggestedName: filename,
    types: [
      {
        description: ext.toUpperCase() + " 视频",
        accept: { [type]: ["." + ext] },
      },
    ],
  });
  return {
    filename: file?.name ?? filename,
    file,
    type,
    mimeType: videoFormat,
  };
}

export async function recordVideo(
  canvas: HTMLCanvasElement,
  audio: MediaStream,
  target: Awaited<ReturnType<typeof prepareVideo>>,
) {
  const file = await target.file?.createWritable();
  const chunks: Blob[] = [];
  let pending = Promise.resolve(),
    bytes = 0,
    failed = false;
  const tracks: MediaStreamTrack[] = [];
  try {
    tracks.push(...canvas.captureStream(30).getVideoTracks());
    if (!tracks.length) throw Error("当前画面无法录制。");
    const mixed = new MediaStream([...tracks, ...audio.getAudioTracks()]);
    const recorder = new MediaRecorder(mixed, {
      mimeType: target.mimeType,
      videoBitsPerSecond: 6_500_000,
      audioBitsPerSecond: 128_000,
    });
    function stop() {
      if (recorder.state !== "inactive") recorder.stop();
    }
    recorder.onerror = () => {
      failed = true;
      stop();
    };
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return;
      bytes += data.size;
      if (!file) chunks.push(data);
      else
        pending = pending
          .then(() => file.write(data))
          .catch(() => {
            failed = true;
            stop();
          });
    };
    const ended = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start(1000);
    const done = ended.then(async () => {
      tracks.forEach((t) => t.stop());
      await pending;
      if (failed || !bytes) {
        await file?.abort().catch(() => {});
        throw Error(
          failed
            ? "录制中断，请检查编码支持和可用磁盘空间。"
            : "没有录到画面，请等待场景加载后重试。",
        );
      }
      if (file) await file.close();
      else {
        const link = document.createElement("a");
        const url = URL.createObjectURL(
          new Blob(chunks, { type: target.type }),
        );
        link.href = url;
        link.download = target.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    });
    return { stop, done };
  } catch (error) {
    tracks.forEach((t) => t.stop());
    await file?.abort().catch(() => {});
    throw error;
  }
}
