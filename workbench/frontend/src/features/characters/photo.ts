import { shallowRef } from "vue";
import { sceneNow, type SceneClock } from "./environment";

export type CameraFrame = () => HTMLCanvasElement | null | undefined;
export type PaintActor = (ctx: CanvasRenderingContext2D, area: DOMRect) => void;
export type Photo = {
  image: HTMLCanvasElement;
  title: string;
  stamp: string;
  filename: string;
};

export function photoSize(w: number, h: number) {
  const scale = 1920 / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export function usePhoto(
  frame: CameraFrame,
  info: () => { title: string; clock?: SceneClock },
  fail: (reason: string) => void,
) {
  const photo = shallowRef<Photo>();
  function takePhoto() {
    if (photo.value) return;
    try {
      const { title, clock } = info();
      const at = sceneNow(clock);
      const image = frame();
      if (!image?.width || !image.height) {
        fail("场景还在加载，请稍后再拍。");
        return;
      }
      const date = new Intl.DateTimeFormat("sv-SE", {
        timeZone: clock?.zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).format(at);
      const name = title.replace(/[\\/:*?"<>|]/g, "-");
      photo.value = {
        image,
        title,
        stamp: date.slice(0, 16).replaceAll("-", ".").replace(" ", "  "),
        filename: `SoulStage-${name}-${date.replace(" ", "-").replaceAll(":", "")}.png`,
      };
    } catch {
      fail("拍照失败，请等画面加载完成后重试。");
    }
  }
  return { photo, takePhoto };
}

export async function savePhoto(canvas: HTMLCanvasElement, filename: string) {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw Error();
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
