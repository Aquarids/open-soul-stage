export const modelSpace: Readonly<{
  width: number;
  height: number;
  crown: number;
  sole: number;
  viewWidth: number;
  viewHeight: number;
  margin: number;
}>;
export const modelHeight: number;
export const viewScale: number;
export function modelBox(
  x: number,
  y: number,
  height: number,
): {
  scale: number;
  left: number;
  top: number;
  width: number;
  height: number;
  viewHeight: number;
  viewTop: number;
  pivot: number;
};
