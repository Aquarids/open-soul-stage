import { bounds } from "./view-audit.mjs";
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export function jawAnchor(image, box = bounds(image)) {
  const { width, height } = image;
  const p = image.getContext("2d").getImageData(0, 0, width, height).data;
  const rows = [];
  for (
    let y = Math.floor(box.top + box.height * 0.12);
    y < box.top + box.height * 0.26;
    y++
  ) {
    let start = -1,
      end = -1;
    for (let x = Math.floor(box.axis); x < width; x++) {
      const k = 4 * (y * width + x);
      if (
        p[k + 3] > 128 &&
        p[k] > p[k + 1] &&
        p[k] - p[k + 2] > 14 &&
        p[k] > 110
      ) {
        if (start < 0) start = x;
        end = x;
      } else start = -1;
      if (end - start >= box.height * 0.032 && start >= 0) {
        while (end + 1 < width) {
          const j = 4 * (y * width + end + 1);
          if (p[j + 3] <= 128 || p[j] <= p[j + 1] || p[j] - p[j + 2] <= 14)
            break;
          end++;
        }
        rows.push({
          y: (y - box.top) / box.height,
          x: (start - box.axis) / box.height,
          front: (end - box.axis) / box.height,
        });
        break;
      }
    }
  }
  const nose = Math.max(...rows.map((r) => r.front));
  if (nose < 0.04 || nose > 0.2) return;
  const jaw = rows.filter((r) => r.front > nose * 0.75 && r.y > 0.165).at(-1);
  return jaw && jaw.y < 0.25 ? jaw : undefined;
}
export function sidePosture(actual, reference, rig, fit) {
  const jaw = jawAnchor(actual);
  const target = jawAnchor(reference.canvas, reference.box);
  if (!jaw) return;
  const shoulder = (rig.a.shoulderL[1] + rig.a.shoulderR[1]) / 2;
  const neck =
    rig.sprite.neck?.[2] ??
    Math.abs(rig.a.shoulderL[0] - rig.a.shoulderR[0]) / 4;
  const scale = clamp((target?.y ?? rig.a.neck[1] / 1480) / jaw.y, 0.96, 1.025);
  const projected = (jaw.x + 0.69 * (scale - 1) * jaw.front) * 1440;
  const skull = clamp(neck / 4 - projected, -neck, 0);
  const armX = fit.openShoulder ? -neck * 0.6 : undefined;
  const armY = fit.openShoulder
    ? clamp(shoulder - 410, -neck / 2, neck / 2)
    : undefined;
  return { jaw, target, skull, scale, armX, armY };
}
