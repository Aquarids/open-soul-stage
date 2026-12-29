export const defaultSceneObjects = 10;
export const maxSceneObjects = 999;
export function validObjectIndex(raw) {
  return (
    typeof raw === "string" &&
    /^(0|[1-9]\d{0,2})$/.test(raw) &&
    Number(raw) < maxSceneObjects
  );
}
