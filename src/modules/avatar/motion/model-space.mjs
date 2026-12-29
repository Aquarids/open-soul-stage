export const modelSpace = Object.freeze({
  width: 1024,
  height: 1536,
  crown: 6,
  sole: 1480,
  viewWidth: 640,
  viewHeight: 800,
  margin: 5,
});
export const modelHeight = modelSpace.sole - modelSpace.crown;
export const viewScale =
  (modelSpace.viewHeight - 2 * modelSpace.margin) / modelSpace.height;
export function modelBox(footX, footY, projectedHeight) {
  const scale = projectedHeight / modelHeight;
  const viewHeight = (scale * modelSpace.viewHeight) / viewScale;
  const pivot =
    (modelSpace.margin + modelSpace.sole * viewScale) / modelSpace.viewHeight;
  return {
    scale,
    left: footX - (modelSpace.width * scale) / 2,
    top: footY - modelSpace.sole * scale,
    width: modelSpace.width * scale,
    height: modelSpace.height * scale,
    viewHeight,
    viewTop: footY - pivot * viewHeight,
    pivot,
  };
}
