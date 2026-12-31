export const deepSeekUrl = "https://api.deepseek.com";
export const deepSeekEfforts = ["low", "high", "max"];
const flash = { id: "deepseek-flash", name: "DeepSeek Flash" };
const pro = { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" };
export function deepSeekModels(slot) {
  return ["vision", "sight"].includes(slot) ? [flash] : [flash, pro];
}
