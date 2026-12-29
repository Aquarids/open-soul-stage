import { createCanvas, loadImage } from "@napi-rs/canvas";
export async function handRegion({ sheet, replacement, id }) {
  const image = await loadImage(Buffer.from(sheet, "base64"));
  const w = image.width,
    h = image.height,
    top = 2 * Math.floor(h / 3);
  if (!replacement) {
    const view = createCanvas(768, 384),
      ctx = view.getContext("2d");
    ctx.fillStyle = "#28263b";
    ctx.fillRect(0, 0, 768, 384);
    ctx.drawImage(image, 0, top, w, h - top, 0, 0, 768, 384);
    return view.toBuffer("image/png");
  }
  if (!["point", "paw"].includes(id)) throw Error("invalid part gesture");
  const fresh = await loadImage(Buffer.from(replacement, "base64"));
  const canvas = createCanvas(w, h),
    c = canvas.getContext("2d");
  c.drawImage(image, 0, 0);
  const x = id === "point" ? Math.floor(w / 2) : 0,
    bottom = 2 * Math.floor(fresh.height / 3);
  c.clearRect(x, top, Math.floor(w / 2), h - top);
  c.drawImage(
    fresh,
    id === "point" ? Math.floor(fresh.width / 2) : 0,
    bottom,
    Math.floor(fresh.width / 2),
    fresh.height - bottom,
    x,
    top,
    Math.floor(w / 2),
    h - top,
  );
  return canvas.toBuffer("image/png");
}
