export function bindEyeMasks(core, renderer, pupils, irises) {
  const restore = [];
  if (!core.getDrawableMasks || !core.getDrawableMaskCounts) return () => {};
  const oldMasks = core.getDrawableMasks,
    oldCounts = core.getDrawableMaskCounts;
  const masks = Array.from(oldMasks.call(core)),
    counts = oldCounts.call(core).slice();
  const whites = new Set();
  let changed = false;
  for (const [pupil, side] of pupils) {
    const iris = irises.get(side)?.index;
    if (iris === undefined || counts[pupil] || !counts[iris]) continue;
    const ids = masks[iris];
    if (
      ids.length !== 1 ||
      !/^ArtMeshEyewhite[LR]$/.test(core.getDrawableId(ids[0]))
    )
      continue;
    masks[pupil] = ids;
    counts[pupil] = counts[iris];
    changed = true;
  }
  for (let i = 0; i < masks.length; i++) {
    if (/^ArtMeshEyewhite[LR]$/.test(core.getDrawableId(i))) whites.add(i);
  }
  const previous = core.getDrawableDynamicFlagVertexPositionsDidChange;
  if (previous && whites.size) {
    core.getDrawableDynamicFlagVertexPositionsDidChange = function (i) {
      return whites.has(i) || previous.call(this, i);
    };
    restore.push(() => {
      core.getDrawableDynamicFlagVertexPositionsDidChange = previous;
    });
  }
  if (changed) {
    core.getDrawableMasks = () => masks;
    core.getDrawableMaskCounts = () => counts;
    restore.push(() => {
      core.getDrawableMasks = oldMasks;
      core.getDrawableMaskCounts = oldCounts;
    });
    if (renderer) {
      const size = renderer.getClippingMaskBufferSize();
      if (size > 0) renderer.setClippingMaskBufferSize(size);
    }
  }
  return () => {
    for (const reset of restore) reset();
  };
}
export function irisCoverage(open) {
  const t = Math.min(1, Math.max(0, (open - 0.33) / 0.4));
  return t * t * (3 - 2 * t);
}
