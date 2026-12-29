import { frame } from "./composition.mjs";
import { boxesFromAlpha } from "../avatar/motion/alpha-boxes.mjs";
export { boxesFromAlpha };
export async function registerSheet(bytes, person) {
  const data = await frame(bytes);
  return boxesFromAlpha(data, person ? 3 : 2, person ? 3 : 2, person);
}
