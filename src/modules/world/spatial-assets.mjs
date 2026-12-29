import { readFileSync, existsSync } from "node:fs";
const data = (b) => Buffer.from(b).toString("base64");
const file = (path) =>
  readFileSync(
    (existsSync("dist/stage")
      ? "dist/stage/"
      : "workbench/frontend/public/stage/") + path,
  );
export function spatialAssets(world, dressing, owner, location, place, fresh) {
  const kit = world.kit,
    look = kit.view(owner),
    key = kit.costume(owner);
  const background =
    fresh?.bytes ??
    (place.plate && ["parkclean", "homeclean"].includes(place.plate)
      ? file("kits/" + place.plate + ".png")
      : location === "home"
        ? file("living.png")
        : ["bedroom", "kitchen", "bathroom"].includes(location)
          ? file(location + ".png")
          : world.image(location)?.image);
  if (!background) throw Error("找不到背景");
  const images = {},
    props = place.objects.map((o) => {
      const k =
        o.asset ?? (o.furnitureId ? "f" + o.furnitureId : "i" + o.index);
      if (!images[k])
        images[k] = data(
          o.furnitureId
            ? kit.furnitureImage(owner, o.furnitureId)
            : ["homeprops", "parkprops"].includes(o.asset)
              ? file("kits/" + o.asset + ".png")
              : (fresh?.files[o.index]?.bytes ??
                world.object(location, o.index)),
        );
      return { ...o, img: k };
    });
  const actor =
    look.whole && look.profile && look.rear && look.sheets?.length === 3
      ? {
          base: dressing.boundMaterial(owner, key),
          body: data(kit.file(owner, look.whole)),
          sheets: [...look.sheets, look.profile, look.rear].map((o) => ({
            bytes: data(kit.file(owner, o.id)),
            frames: o.frames,
          })),
        }
      : null;
  return {
    background: data(background),
    images,
    actor,
    place: { ...place, objects: props, library: undefined },
  };
}
