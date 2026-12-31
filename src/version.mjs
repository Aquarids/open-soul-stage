export const platformVersion = "0.2.0";
export const initialPackageVersion = "0.1.0";
const pattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
export const validVersion = (v) => typeof v === "string" && pattern.test(v);
export function compareVersions(a, b) {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
export function packageRevision(revision = 0, base = initialPackageVersion) {
  const [major, minor, patch] = base.split(".").map(Number);
  return [major, minor, patch + revision].join(".");
}
export function checkPlatform(minimum) {
  if (minimum === undefined) return;
  if (!validVersion(minimum)) throw Error("最低工作台版本无效。");
  if (compareVersions(platformVersion, minimum) < 0)
    throw Error("该版本需要 SoulStage v" + minimum + " 或更高版本。");
}
