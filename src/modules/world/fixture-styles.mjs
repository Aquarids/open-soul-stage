export function resolveStyles(scene) {
  if (!Array.isArray(scene.objects)) return scene;
  const slots = new Set();
  const objects = scene.objects.map((o) => {
    if (!o.styles) return o;
    const flat = o.styles["2d"],
      solid = o.styles["3d"];
    if (
      !solid ||
      !solid.group ||
      typeof solid.group !== "string" ||
      (flat &&
        (typeof flat.slot !== "string" ||
          !flat.slot.trim() ||
          slots.has(flat.slot))) ||
      Object.keys(o.styles).some((key) => key !== "2d" && key !== "3d")
    )
      throw Error("物件 " + o.uid + " 的子样式缺少模型或重复绑定了平面素材");
    for (const [dimension, style] of Object.entries(o.styles)) {
      const fields =
        dimension === "2d"
          ? ["slot", "name"]
          : ["name", "group", "contents", "label"];
      if (
        !style ||
        Object.keys(style).some((k) => !fields.includes(k)) ||
        (style.name !== undefined &&
          (typeof style.name !== "string" || !style.name.trim()))
      )
        throw Error("物件 " + o.uid + " 的子样式只能定义外观");
    }
    if (flat) slots.add(flat.slot);
    return {
      ...o,
      group: solid.group,
      contents: solid.contents,
      label: solid.label,
    };
  });
  return { ...scene, objects };
}
export function flatFixtures(place, fixtures) {
  const slots = new Map(
    fixtures
      .filter((o) => o.styles?.["2d"])
      .map((o) => [o.styles["2d"].slot, o]),
  );
  if (!slots.size) return place;
  const objects = place.objects?.map((sprite) => {
    const o = slots.get(sprite.uid);
    if (!o) return sprite;
    return {
      ...sprite,
      uid: o.uid,
      name: o.name,
      style: o.styles["2d"],
      on: o.on ?? sprite.on,
      amount: o.amount,
      occupied: o.occupied,
      held: o.held,
      owner: o.owner,
      placed: o.placed,
      actions: o.actions,
    };
  });
  return { ...place, objects };
}
