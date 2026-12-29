import type { CustomClip } from "./custom.mjs";
export const presets: Array<{
  kind: "expression" | "action";
  id: string;
  label: string;
  aliases: string[];
  clip: CustomClip;
}>;
export function presetFor(value: string): (typeof presets)[number] | undefined;
