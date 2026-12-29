import type { Prop } from "./environment";
export function sourceUrl(base: string, location: string, o: Prop) {
  if (o.furnitureId) return base + "?furniture=" + o.furnitureId;
  return o.asset
    ? "/stage/kits/" + o.asset + ".png"
    : base + "/" + location + "?object=" + o.index;
}
export {
  drawProp,
  bounds,
  pavement,
} from "../../../../../src/modules/world/draw-prop.mjs";
