export type ViewerEvent = {
  name: string;
  type: "gift" | "sc" | "chat" | "idle" | "host";
  value: number;
  text: string;
  quantity?: number;
  gift?: string;
  boost?: number;
};
export type FeedRow = ViewerEvent & { n: number };
export type Line = {
  n: number;
  at: number;
  actor?: string;
  actorId?: string;
  text?: string;
  gesture?: string;
  status: string;
  event: ViewerEvent;
  errors?: number;
  audience?: string[];
};
export type Session = {
  id?: string;
  active: boolean;
  ready: boolean;
  adapter?: string;
  connection?: string;
  mode?: "simulation" | "broadcast";
  linked?: boolean;
  connecting?: boolean;
  projectConfigured?: boolean;
  hosts?: string[];
  seconds?: number;
  halfLife?: number;
  pushing?: boolean;
  notice?: string;
  announcement?: string;
  hostPending?: number;
  log?: Line[];
  feed?: FeedRow[];
  playing?: Line;
  thinking?: ViewerEvent;
  chats?: number;
  urgent?: number;
  remaining?: number;
  errors?: number;
  stats?: {
    received: number;
    expired: number;
    chosen: number;
    merged: number;
    duplicate: number;
    unknown: number;
    overflow: number;
  };
};
export async function liveRequest(
  body?: Record<string, unknown>,
): Promise<Session> {
  const r = await fetch(
    "/api/live",
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error ?? "无法连接直播服务。");
  return v;
}
export function renderTitles(
  c: CanvasRenderingContext2D,
  line: Line | undefined,
  panelBottom: number,
  interactive: boolean,
) {
  c.save();
  c.fillStyle = "#14102cbc";
  c.beginPath();
  c.roundRect(46, 40, 210, 56, 28);
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fff8ef";
  c.font = "500 26px system-ui";
  c.fillText(interactive ? "AI 生成 · 互动" : "AI 生成 · 直播", 151, 69);
  if (line?.text) {
    c.font = "600 40px system-ui";
    const lines: string[] = [];
    let text = "";
    for (const ch of line.text) {
      if (c.measureText(text + ch).width > 1220) {
        lines.push(text);
        text = "";
      }
      text += ch;
    }
    lines.push(text);
    const w = Math.max(420, ...lines.map((s) => c.measureText(s).width + 108)),
      h = 94 + 56 * lines.length,
      center = 1020 - h < panelBottom + 16 ? Math.min(960, 1350 - w / 2) : 960;
    c.fillStyle = "#100f20dc";
    c.beginPath();
    c.roundRect(center - w / 2, 1020 - h, w, h, 28);
    c.fill();
    c.fillStyle = "#ffd5a7";
    c.font = "600 30px system-ui";
    c.fillText(line.actor ?? "", center, 1060 - h, w - 46);
    c.fillStyle = "#fffaf2";
    c.font = "600 40px system-ui";
    lines.forEach((l, i) => c.fillText(l, center, 1110 - h + i * 56));
  }
  c.restore();
}
export function broadcast(
  canvas: HTMLCanvasElement,
  voice: MediaStream,
  session: string,
  failed: () => void,
) {
  const video = canvas.captureStream(30);
  const mixed = new MediaStream([
    ...video.getVideoTracks(),
    ...voice.getAudioTracks(),
  ]);
  const recorder = new MediaRecorder(mixed, {
    mimeType: "video/webm;codecs=vp8,opus",
    videoBitsPerSecond: 6500000,
  });
  let pending = Promise.resolve(),
    queued = 0,
    seq = 0,
    stopped = false;
  const abort = new AbortController();
  async function stop(flush = false) {
    if (stopped) return;
    if (recorder.state !== "inactive") {
      const done = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });
      recorder.stop();
      if (flush) {
        await Promise.race([
          done.then(() => pending),
          new Promise<void>((ok) => setTimeout(ok, 2000)),
        ]);
      }
    }
    stopped = true;
    abort.abort();
    video.getTracks().forEach((track) => track.stop());
  }
  function failure() {
    if (!stopped) {
      stop();
      failed();
    }
  }
  recorder.onerror = failure;
  recorder.ondataavailable = ({ data }) => {
    if (!data.size || stopped) return;
    if (++queued > 10) return failure();
    pending = pending
      .then(async () => {
        if (stopped) return;
        const r = await fetch(
          "/api/live/frame?session=" + session + "&seq=" + seq++,
          {
            method: "POST",
            headers: { "content-type": "video/webm" },
            body: data,
            signal: abort.signal,
          },
        );
        if (!r.ok) throw Error();
        queued--;
      })
      .catch(failure);
  };
  recorder.start(500);
  return stop;
}
