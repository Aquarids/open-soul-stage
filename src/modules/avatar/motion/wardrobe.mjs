export const slots = {
  top: ["torso"],
  sleeves: ["upperL", "upperR", "foreL", "foreR"],
  bottom: ["skirt"],
  legs: ["thighL", "thighR", "calfL", "calfR"],
  shoes: ["shoeL", "shoeR"],
};
export function outfitSlots(name, description, requested) {
  const chosen = Array.isArray(requested)
    ? [
        ...new Set(
          requested.filter(
            (k) => typeof k === "string" && Object.hasOwn(slots, k),
          ),
        ),
      ]
    : [];
  const target = (
    (description ?? "").match(
      /(?:只(?:更换|换|改动|改|替换))([^，。；,]+)/,
    )?.[1] ?? name
  ).normalize("NFKC");
  const detected = [];
  if (/衬衫|上衣|卫衣|外套|毛衣|T恤|短袖|长袖|夹克/i.test(target))
    detected.push("top", "sleeves");
  if (/袖子|袖口/.test(target)) detected.push("sleeves");
  if (/连衣裙|礼服/.test(target)) detected.push("top", "sleeves", "bottom");
  if (/裙|裤/.test(target)) detected.push("bottom");
  if (/丝[袜绒]|[黑白肉灰]丝|袜|裤|护腿/.test(target)) detected.push("legs");
  if (/鞋|靴/.test(target)) detected.push("shoes");
  return chosen.length
    ? chosen
    : detected.length
      ? [...new Set(detected)]
      : Object.keys(slots);
}
