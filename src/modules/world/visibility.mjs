import { maxSceneObjects } from "./object-limits.mjs";
export function viewportOf(view) {
  const box = view?.rect;
  if (
    !Array.isArray(box) ||
    box.length !== 4 ||
    !box.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
    box[2] - box[0] < 0.05 ||
    box[3] - box[1] < 0.05
  )
    return;
  return box;
}
export function visiblePart(view, uid, x, y, height, revision) {
  const box = viewportOf(view);
  if (!box || view.revision !== revision || !Array.isArray(view.widths)) return;
  const w = view.widths
    .slice(0, maxSceneObjects)
    .find((row) => row?.uid === uid && row.height === height)?.width;
  if (
    !Number.isFinite(w) ||
    w <= 0 ||
    w > 5 ||
    !Number.isFinite(height) ||
    height <= 0
  )
    return;
  const [a, b, c, d] = box,
    L = x - w / 2,
    R = x + w / 2,
    T = y - height;
  const visible =
    Math.max(0, Math.min(c, R) - Math.max(a, L)) *
    Math.max(0, Math.min(d, y) - Math.max(b, T));
  return {
    width: w,
    visiblePercent: Math.round((100 * visible) / (w * height)),
    cropped: [
      L < a ? "左" : "",
      R > c ? "右" : "",
      T < b ? "上" : "",
      y > d ? "下" : "",
    ].filter(Boolean),
  };
}
