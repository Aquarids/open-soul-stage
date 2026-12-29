import { createCanvas, loadImage } from "@napi-rs/canvas";
const canvas = (w, h) => createCanvas(Math.round(w), Math.round(h));
export async function dressFeet(bytes, shoe, frame, side = false) {
  const image = await loadImage(Buffer.from(bytes, "base64"));
  const result = canvas(image.width, image.height);
  const ctx = result.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const [l, t, r, b] = frame ?? [0, 0, 1, 1];
  const x = Math.round(l * image.width),
    y = Math.round(t * image.height);
  const width = Math.round(r * image.width) - x,
    height = Math.round(b * image.height) - y;
  const pixels = ctx.getImageData(x, y, width, height).data;
  const opening = band(shoe, 0.17, 0.32);
  const count = frame ? 1 : 2;
  for (let i = 0; i < count; i++) {
    const left = Math.floor((i * width) / count);
    const right = Math.floor(((i + 1) * width) / count);
    const span = (j) => {
      let a = left,
        z = right - 1;
      while (a <= z && pixels[(j * width + a) * 4 + 3] < 96) a++;
      while (z >= a && pixels[(j * width + z) * 4 + 3] < 96) z--;
      return { width: z - a + 1, center: (a + z + 1) / 2, row: j };
    };
    let sole = height - 1;
    while (sole > 0 && span(sole).width < width * 0.015) sole--;
    const nominal = height * (frame ? 0.18 : 0.092);
    const rows = Array.from({ length: Math.ceil(nominal * 0.42) }, (_, j) =>
      span(Math.round(sole - 1.16 * nominal) + j),
    );
    const ankle = rows
      .filter((s) => s.width > 0)
      .sort((a, b) => a.width - b.width)[0];
    if (!ankle) throw Error("服装脚踝定位失败");
    const oldWidth = Math.max(
      ...Array.from(
        { length: Math.ceil(nominal * 0.7) },
        (_, j) => span(sole - j).width,
      ),
    );
    const h = (sole + 1 - ankle.row) / 0.83;
    const w = Math.max(
      oldWidth * 0.86,
      Math.min(oldWidth * 1.12, (h * shoe.width) / shoe.height),
    );
    const shift = (side ? opening.center / shoe.width : 0.5) * w;
    const origin = Math.max(left, Math.min(right - w, ankle.center - shift));
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + left, y, right - left, height);
    ctx.clip();
    ctx.clearRect(x + left, y + ankle.row + 1, right - left, sole - ankle.row);
    ctx.translate(x + origin, y + sole + 1 - h);
    if (count === 2 && i === 1) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(shoe, 0, 0, w, h);
    ctx.restore();
    if (
      !ctx.getImageData(x + Math.floor(ankle.center), y + ankle.row + 1, 1, 1)
        .data[3]
    )
      throw Error("服装鞋口与脚踝未接合");
  }
  return result.toBuffer("image/png").toString("base64");
}
function extent(tile, fraction) {
  const { width: w, height: h } = tile;
  const y = Math.min(h - 1, Math.round(h * fraction));
  const row = tile.getContext("2d").getImageData(0, y, w, 1).data;
  let l = 0,
    r = w - 1;
  while (l < r && row[l * 4 + 3] < 110) l++;
  while (r > l && row[r * 4 + 3] < 110) r--;
  return { center: (l + r + 1) / 2, width: r - l + 1 };
}
function band(tile, from, to) {
  const rows = Array.from({ length: 11 }, (_, i) =>
    extent(tile, from + ((to - from) * i) / 10),
  ).filter((r) => r.width > tile.width * 0.07);
  if (!rows.length) throw Error("服装鞋口或踝部缺少连接区域");
  return rows.sort((a, b) => a.center - b.center)[Math.floor(rows.length / 2)];
}
export function fitFootwear(src, view, fit) {
  const side = view === 1,
    shoe = src.shoes[view],
    w = side ? 300 : 218;
  const height = fit.boot
    ? 193
    : Math.max(
        120,
        Math.min(146, Math.round((214 * shoe.height) / shoe.width)),
      );
  const top = 760 - height,
    sw = side ? 218 : 186;
  const throat = band(shoe, 0.19, 0.32);
  const axis = side ? 96 : 109;
  const ox = Math.max(
    0,
    Math.min(w - sw, axis - (throat.center * sw) / shoe.width),
  );
  const opening = ox + (throat.center * sw) / shoe.width;
  const cuff =
    !fit.short &&
    !fit.boot &&
    band(src.legs[view], 0.91, 0.95).width > src.legs[view].width * 0.55;
  const end = top + Math.round(height * (cuff ? 0.15 : 0.43));
  const leg = canvas(w, 760),
    ctx = leg.getContext("2d");
  const draw = (key, x, y, width, h) =>
    ctx.drawImage(src[key][view], x, y, width, h);
  if (fit.short) {
    draw("leg", axis - 68, -82, 136, end + 66);
    const origin =
      fit.legStart != null
        ? Math.min(end - 42, Math.round(636 * fit.legStart))
        : 515;
    draw("legs", axis - 72, origin, 144, end - origin);
  } else draw("legs", axis - 89, 0, 178, end);
  const ankle = band(leg, (end - 37) / 760, (end - 11) / 760);
  const result = canvas(w, 760),
    g = result.getContext("2d");
  const shift = opening - ankle.center;
  const scale = Math.max(
    0.64,
    Math.min(
      1,
      (((throat.width * sw) / shoe.width) * (cuff ? 1.19 : 0.94)) / ankle.width,
    ),
  );
  const start = top - 138;
  if (cuff) g.drawImage(shoe, ox, top, sw, height);
  g.drawImage(leg, 0, 0, w, start, 0, 0, w, start);
  for (let y = start; y < end; y++) {
    const t = Math.min(1, (y - start) / (top + height * 0.16 - start));
    const f = t * t * (3 - 2 * t),
      ratio = 1 + (scale - 1) * f;
    g.drawImage(
      leg,
      0,
      y,
      w,
      1,
      shift * f + ankle.center * (1 - ratio),
      y,
      w * ratio,
      1,
    );
  }
  if (!cuff) g.drawImage(shoe, ox, top, sw, height);
  const joint = band(result, (top - 20) / 760, (top - 1) / 760);
  if (Math.abs(joint.center - opening) > Math.max(13, joint.width * 0.26))
    throw Error("服装脚踝与鞋口偏移过大");
  for (let y = top - 12; y < top + height * 0.65; y++)
    if (extent(result, y / 760).width < 9) throw Error("服装脚踝连接断开");
  return { tile: result, axis, error: Math.abs(joint.center - opening) };
}
export async function rebindLegs({ bank, pages, plates }) {
  const src = {};
  for (const key of ["leg", "legs", "shoes"]) {
    const { page, frames } = bank[key];
    const img = await loadImage(Buffer.from(pages[page], "base64"));
    src[key] = frames.map(([l, t, r, b]) => {
      const tile = canvas((r - l) * img.width, (b - t) * img.height);
      tile
        .getContext("2d")
        .drawImage(
          img,
          l * img.width,
          t * img.height,
          (r - l) * img.width,
          (b - t) * img.height,
          0,
          0,
          tile.width,
          tile.height,
        );
      return tile;
    });
  }
  return Promise.all(
    plates.map(async ({ bytes, frames, view, fit }) => {
      const img = await loadImage(Buffer.from(bytes, "base64"));
      const c = canvas(img.width, img.height),
        g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const { tile, axis, error } = fitFootwear(src, view, fit);
      const [l, t, r, b] = frames[2];
      const h = (b - t) * img.height,
        w = (h * tile.width) / tile.height,
        x = ((r + l) * img.width - w) / 2;
      if (view === 2 && Math.abs(w - (r - l) * img.width) > 2)
        throw Error("服装背面图集不匹配");
      g.clearRect(
        Math.floor(l * img.width) - 1,
        Math.floor(t * img.height) - 1,
        Math.ceil((r - l) * img.width) + 3,
        Math.ceil(h) + 3,
      );
      g.drawImage(tile, x, t * img.height, w, h);
      frames[2] = [
        x / img.width,
        t,
        (x + w) / img.width,
        b,
        (x + (w * axis) / tile.width) / img.width,
        b,
      ];
      return {
        bytes: c.toBuffer("image/png").toString("base64"),
        frames,
        error,
      };
    }),
  );
}
