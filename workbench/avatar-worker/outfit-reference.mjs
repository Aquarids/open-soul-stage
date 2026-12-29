import { createCanvas, loadImage } from "@napi-rs/canvas";
import { bounds } from "./view-audit.mjs";

export async function alignOutfitViews({ bytes, frames }) {
  const image = await loadImage(Buffer.from(bytes, "base64"));
  const views = frames.slice(0, 3).map(([l, t, r, b]) => {
    const w = Math.round(image.width * (r - l)),
      h = Math.round(image.height * (b - t));
    const tile = createCanvas(w, h);
    tile
      .getContext("2d")
      .drawImage(image, l * image.width, t * image.height, w, h, 0, 0, w, h);
    const box = bounds(tile);
    return { tile, box };
  });
  if (views.length !== 3) throw Error("服装三视图不完整");
  const sheet = createCanvas(1536, 1024),
    c = sheet.getContext("2d");
  const height = Math.floor(
    Math.min(
      960,
      ...views.map(({ tile, box }) => (480 * box.height) / tile.width),
    ),
  );
  if (height < 512) throw Error("服装三视图缺少完整直立人像");
  const aligned = views.map(({ tile, box }, i) => {
    const k = height / box.height;
    const w = tile.width * k;
    const x = i * 512 + Math.max(16, Math.min(496 - w, 256 - box.axis * k));
    const y = 992 - height;
    c.drawImage(tile, x, y - box.top * k, w, tile.height * k);
    return [
      x / 1536,
      y / 1024,
      (x + w) / 1536,
      992 / 1024,
      (x + box.axis * k) / 1536,
      992 / 1024,
    ];
  });
  return {
    bytes: sheet.toBuffer("image/png").toString("base64"),
    frames: aligned,
  };
}
