import { createCanvas, loadImage } from "@napi-rs/canvas";
export async function reuseIdentity({ rig, atlas }, a) {
  const src = await loadImage(Buffer.from(atlas, "base64"));
  const before = rig.a,
    span = before.eyeR[0] - before.eyeL[0];
  const scale = (a.eyeR[0] - a.eyeL[0]) / span;
  if (!Number.isFinite(scale) || scale < 0.72 || scale > 1.3)
    throw Error("invalid part head scale");
  const project = ([x, y]) => [
    Math.round(a.neck[0] + (x - before.neck[0]) * scale),
    Math.round(a.neck[1] + (y - before.neck[1]) * scale),
  ];
  for (const key of ["eyeL", "eyeR", "mouth"]) a[key] = project(before[key]);
  if (before.features)
    a.features = Object.fromEntries(
      Object.entries(before.features).map(([k, v]) => [k, project(v)]),
    );
  function sprite(id, name) {
    const rect = rig.sprite[id];
    if (!rect) throw Error("invalid part identity " + id);
    const [u, v, width, height, l, t] = rect;
    const [x, y] = project([l, t]),
      w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (x < 0 || y < 0 || x + w > 1024 || y + h > 1536)
      throw Error("invalid part head framing");
    const canvas = createCanvas(w, h),
      ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, u, v, width, height, 0, 0, w, h);
    if (!rig.faceVersion && ["head", "hairL", "hairR"].includes(id)) {
      const im = ctx.getImageData(0, 0, w, h),
        p = im.data;
      const blend = Math.max(0, Math.min(h, Math.round(y + h - a.neck[1] - 1)));
      for (let u = 0; u < w; u++) {
        if (![1, 2, 3, 4].some((j) => p[((h - j) * w + u) * 4 + 3] >= 85))
          continue;
        for (let d = 0; d < blend; d++) {
          const t = d / blend;
          p[((h - 1 - d) * w + u) * 4 + 3] *= t * t * (3 - 2 * t);
        }
      }
      const f = a.features;
      if (id === "head" && f?.chin && f.jawL && f.jawR) {
        const [cx, cy] = f.chin;
        for (let u = 0; u < w; u++) {
          const offset = x + u - cx;
          const jaw = offset < 0 ? f.jawL : f.jawR;
          const ratio = offset / (jaw[0] - cx);
          if (!Number.isFinite(ratio) || ratio < 0 || ratio > 0.8) continue;
          const center = Math.round(cy - y + (jaw[1] - cy) * ratio);
          const radius = Math.ceil((a.eyeR[0] - a.eyeL[0]) * 0.1);
          let line = -1,
            contrast = 0;
          for (
            let v = Math.max(2, center - radius);
            v < Math.min(h - 2, center + radius);
            v++
          ) {
            const i = (v * w + u) * 4;
            const edge = p[i - 8 + 1] - p[i + 1] - Math.abs(v - center);
            if (p[i + 3] > 180 && edge > contrast) {
              line = v;
              contrast = edge;
            }
          }
          if (line < 0 || contrast < 10)
            line = center + Math.round(radius * 0.45);
          for (let v = line + 1; v < h; v++) {
            const i = (v * w + u) * 4;
            if (p[i] > p[i + 2] || (p[i] > 180 && p[i + 1] > 140))
              p[i + 3] *= Math.max(0, 1 - (v - line) / 1.6);
          }
        }
      }
      ctx.putImageData(im, 0, 0);
    }
    return { id, name, canvas, x, y, w, h };
  }
  const pieces = [sprite("head", "顔")];
  for (const side of ["L", "R"]) {
    const prefix = side === "L" ? "右" : "左";
    for (const [id, label] of [
      ["eye", "眼白"],
      ["iris", "瞳孔"],
      ["lid", "上睫毛"],
      ["brow", "眉"],
    ]) {
      if (id === "brow" && !rig.sprite[id + side]) continue;
      pieces.push(sprite(id + side, prefix + label));
    }
  }
  if (rig.sprite.nose) pieces.push(sprite("nose", "鼻"));
  const lips = Object.fromEntries(
    ["mouth", "mouthOpen", "mouthHush", "mouthSmile"].map((id) => [
      id,
      sprite(id, "嘴"),
    ]),
  );
  pieces.push(lips.mouth, sprite("fringe", "前髪"));
  for (const [key, label] of [
    ["hairL", "右横髪"],
    ["hairR", "左横髪"],
    ["pupilL", "右瞳芯"],
    ["pupilR", "左瞳芯"],
  ])
    if (rig.sprite[key]) pieces.push(sprite(key, label));
  return {
    pieces,
    tail: rig.sprite.tail ? sprite("tail", "尾巴") : null,
    lips,
    back: rig.sprite.hairBack ? sprite("hairBack", "後髪") : null,
  };
}
