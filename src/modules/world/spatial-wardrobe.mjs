const categories = {
  top: "上衣",
  bottom: "下装",
  shoes: "鞋",
  headwear: "头饰",
};
const slots = Object.keys(categories);
const key = (slot, name) => slot + ":" + name;
function resolve(items, pieces) {
  return slots.flatMap((slot) => {
    const name = pieces?.[slot];
    if (name === null && slot === "headwear") return [];
    const found = items.find((p) => p.slot === slot && p.name === name);
    if (!found) throw Error("3D 衣橱里没有对应的" + categories[slot]);
    return [found];
  });
}
export function validateCloset(closet, check) {
  if (!closet) return;
  const { pieces, outfits, wearing } = closet;
  if (
    !Array.isArray(pieces) ||
    !Array.isArray(outfits) ||
    !outfits.some((v) => v.name === wearing) ||
    outfits.length > 256 ||
    pieces.length > 512
  )
    throw Error("3D 衣橱配置无效");
  for (const p of pieces) {
    if (
      !slots.includes(p.slot) ||
      typeof p.name !== "string" ||
      !p.name ||
      p.wardrobe
    )
      throw Error("3D 单品配置无效");
    check(p);
  }
  for (const o of outfits) resolve(pieces, o.pieces);
}
export function spatialWardrobe(db, getState, save) {
  const read = db.prepare("select model from world_forms where owner=?");
  let wardrobe;
  function load(owner) {
    const state = getState(owner);
    const model = JSON.parse(read.get(owner)?.model ?? "null");
    const closet = model?.wardrobe;
    if (!closet) return { model };
    const bindings = new Map();
    for (const row of db
      .prepare(
        "SELECT binding,solid FROM wearable_links WHERE owner=? AND solid IS NOT NULL ORDER BY rowid",
      )
      .all(owner)) {
      const extra = JSON.parse(row.solid);
      const target = extra.variants[state.skinId];
      if (
        !target ||
        target.renderer !== "three" ||
        target.rigId !== state.rigId
      )
        continue;
      for (const p of extra.pieces)
        if (!closet.pieces.some((v) => v.slot === p.slot && v.name === p.name))
          closet.pieces.push(p);
      for (const v of extra.outfits) {
        if (!closet.outfits.some((o) => o.name === v.name)) {
          closet.outfits.push(v);
          if (row.binding && extra.outfits.length === 1)
            bindings.set(v.name, row.binding);
        }
      }
    }
    const outfits = closet.outfits;
    const flat = wardrobe?.current(owner);
    const linked = outfits.find(
      (v) =>
        bindings.has(v.name) &&
        bindings.get(v.name) === (flat?.suit ?? flat?.id),
    );
    const base =
      outfits.find(
        (v) => v.name === state.wearing && (!wardrobe || !bindings.has(v.name)),
      ) ??
      linked ??
      outfits.find((v) => v.name === closet.wearing);
    const changes = Object.entries(state.adjustment ?? {}).filter(
      ([slot, name]) =>
        slots.includes(slot) &&
        base.pieces[slot] !== name &&
        ((slot === "headwear" && name === null) ||
          closet.pieces.some((p) => p.slot === slot && p.name === name)),
    );
    const outfit = changes.length
      ? {
          name:
            base.name +
            "（" +
            changes
              .map(([slot, name]) => name ?? "无" + categories[slot])
              .join("、") +
            "）",
          pieces: { ...base.pieces, ...Object.fromEntries(changes) },
        }
      : base;
    return { base, model, closet, outfits, outfit, bindings };
  }
  function catalog(owner) {
    const { model, closet, outfits, outfit } = load(owner);
    if (!closet) return { items: [], wearing: model?.title ?? "原装" };
    return {
      wearing: outfit.name,
      items: outfits.map(({ name, pieces }) => ({
        id: name,
        name,
        kind: "outfit",
        status: "ready",
        pieces,
      })),
      wardrobe: {
        categories,
        items: closet.pieces.map(({ slot, name, color }) => ({
          slot,
          name,
          color,
          id: key(slot, name),
        })),
        wearing: Object.fromEntries(
          resolve(closet.pieces, outfit.pieces).map((p) => [
            p.slot,
            key(p.slot, p.name),
          ]),
        ),
      },
    };
  }
  function render(owner) {
    const { model, closet, outfit } = load(owner);
    if (!closet) return model;
    const { wardrobe, ...rig } = model;
    return {
      ...rig,
      bodyCount: rig.parts.length,
      wearing: outfit.name,
      parts: [
        ...rig.parts,
        ...resolve(closet.pieces, outfit.pieces).flatMap((p) => p.parts),
      ],
    };
  }
  function change(owner, { title, pieces, prepareOnly }) {
    const { base, closet, outfits, outfit, bindings } = load(owner);
    if (!closet) throw Error("这个三维角色包缺少服装部件");
    function select(name, adjustment) {
      const paired =
        wardrobe &&
        (bindings.has(name) || (name === closet.wearing && bindings.size));
      if (
        paired &&
        (wardrobe.current(owner)?.id ?? null) !== (bindings.get(name) ?? null)
      )
        wardrobe.wear(owner, bindings.get(name) ?? null);
      save(owner, { wearing: paired ? undefined : name, adjustment });
    }
    if (!pieces) {
      const existing = outfits.find((o) => o.name === title?.trim());
      if (!existing) throw Error("请选择已有套装或单品");
      if (!prepareOnly) select(existing.name);
      return existing.name;
    }
    if (
      !Object.keys(pieces).length ||
      Object.keys(pieces).some((k) => !slots.includes(k))
    )
      throw Error("请选择可用的 3D 单品");
    const selection = { ...outfit.pieces, ...pieces };
    resolve(closet.pieces, selection);
    if (prepareOnly) return outfit.name;
    const match = outfits.find((o) =>
      slots.every((k) => o.pieces[k] === selection[k]),
    );
    const adjustment = match
      ? undefined
      : Object.fromEntries(
          slots
            .filter((k) => selection[k] !== base.pieces[k])
            .map((k) => [k, selection[k]]),
        );
    select((match ?? base).name, adjustment);
    return load(owner).outfit.name;
  }
  function share(owner, name) {
    const { closet, outfits } = load(owner);
    const target = outfits?.find((v) => v.name === name);
    if (!target) return null;
    return { pieces: resolve(closet.pieces, target.pieces), outfits: [target] };
  }
  return {
    catalog,
    render,
    change,
    share,
    bind(store) {
      wardrobe = store;
    },
    changed(owner) {
      const state = getState(owner);
      if (state.wearing || state.adjustment)
        save(owner, { wearing: undefined, adjustment: undefined });
    },
  };
}
