export function worn(catalog) {
  if (!catalog?.wearing) return;
  const closet = catalog.wardrobe;
  const pieces = closet?.items
    .filter((i) => closet.wearing[i.slot] === i.id)
    .map((i) => closet.categories[i.slot] + "·" + i.name);
  return {
    name: catalog.wearing,
    appearance: pieces?.length
      ? pieces.join("、")
      : catalog.appearance || undefined,
  };
}
export const presentRule =
  "当前现场是工作台此刻的事实。outfit 是你现在实际穿的衣服，原装表示已换回角色初始造型。衣橱清单只表示可选项。地点、位置、在手物品、穿着、时间、天气只读当前现场。对话历史、回忆、通知、过去说过的话只代表当时的经历或说法，不能更新现场。衣物未备好不改变当前穿着。即使你上一句说错了也以最新现场为准。可以回忆旧衣或拒绝出门，但不要拿过去的穿着当现在的理由。看不出原装细节时可以用 look 看自己。";
const types =
  /睡衣|睡裙|女仆裙|女仆装|西装|校服|婚纱|浴袍|泳衣|泳装|旗袍|羽绒服|运动服|休闲装/g;
function kinds(text) {
  return (text.match(types) ?? []).map((s) =>
    s
      .replace(/女仆裙/, "女仆装")
      .replace(/睡裙/, "睡衣")
      .replace(/泳装/, "泳衣"),
  );
}
export function contradictsOutfit(line, outfit) {
  if (!outfit || typeof line !== "string") return false;
  const active = kinds(outfit.name + " " + (outfit.appearance ?? ""));
  if (!active.length) return false;
  for (const clause of line.split(/[，,。！!；;\n]/)) {
    if (
      /之前|那时|以前|当时|刚才|刚刚|昨天|曾经|原先|打算|准备|要是|如果|假如|等会|想穿|想换|不是|没穿|不再|脱下|换掉|换下|你穿|你身上|[“「”」]|[?？]/.test(
        clause,
      )
    )
      continue;
    const claim = clause.match(
      /(?:我(?:现在|这会儿)?身上(?:穿的|穿着的)?(?:还)?(?:是|穿着)|我(?:现在|这会儿)?(?:还)?穿(?:着|的是)|这(?:不)?(?:还)?是(?:那身|这身|一身)|这还是(?=睡衣|女仆裙)|这身(?:还)?是|我现在这身|我这身|我还在穿)(.{0,14})/,
    );
    if (!claim) continue;
    if (
      /换成|换回|换上|想试|比起|搭配|像是|更像|不像|以前|之前|那时候/.test(
        claim[1],
      )
    )
      continue;
    const first = kinds(claim[1])[0];
    if (first && !active.includes(first)) return true;
  }
  return false;
}
