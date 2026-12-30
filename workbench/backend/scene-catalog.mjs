import { districtSigns } from "../../src/modules/world/town.mjs";
import { expandHome } from "../../src/modules/world/interiors.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { validateMesh } from "../../src/modules/world/dimensions.mjs";

export function sceneCatalog(db, file, worlds) {
  const root = join(dirname(file), "workshop-assets");
  let key,
    installed = [],
    map,
    revision;
  function refresh() {
    const current = worlds.current(),
      definition = worlds.pack().world;
    const packages = db
      .prepare(
        "SELECT id,filename,meta FROM market_assets WHERE json_extract(meta,'$.type')='scene' AND json_extract(meta,'$.worlds[0]')='3d' AND json_extract(meta,'$.worldId')=? ORDER BY rowid DESC",
      )
      .all(current.worldId);
    const next =
      JSON.stringify([current.id, definition.home, definition.town]) +
      packages.map((p) => p.filename).join("/");
    if (next === key) return;
    const list = [];
    let town;
    for (const row of packages) {
      const meta = JSON.parse(row.meta);
      const data = gunzipSync(readFileSync(join(root, row.filename)), {
        maxOutputLength: 32 * 1024 * 1024,
      });
      const header = JSON.parse(data.subarray(4, 4 + data.readUInt32BE(0)));
      const model = {
        ...validateMesh(header.geometry),
        title: meta.name,
        code: meta.id,
        version: meta.version,
      };
      if (meta.scene?.kind === "town") {
        if (!definition.town || row.id === definition.town) town ??= model;
      } else if (model.positions?.center) list.push(model);
    }
    key = next;
    installed = list
      .sort(
        (a, b) =>
          Number(b.code === definition.home) -
          Number(a.code === definition.home),
      )
      .flatMap((g) => expandHome(g).map(validateMesh));
    for (const scene of installed) {
      const lot = town?.town?.lots.find((l) => l.id === scene.code);
      const signage = districtSigns(scene, lot?.doors ?? [], installed);
      if (signage.length) scene.markers = signage;
    }
    map = town;
    revision =
      current.id +
      ":" +
      [map, ...installed]
        .filter(Boolean)
        .map((g) => g.code + "@" + g.version)
        .join("|");
  }
  function all() {
    refresh();
    return installed;
  }
  return {
    all,
    supports: (mode) => worlds.pack().worlds.includes(mode),
    blocked: (action) => worlds.pack().world.blockedActions.includes(action),
    resolve(code) {
      return all().find((g) => g.code === code);
    },
    town() {
      refresh();
      return map;
    },
    revision() {
      refresh();
      return revision;
    },
  };
}
