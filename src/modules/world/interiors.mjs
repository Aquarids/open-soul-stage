export const roomNames = {
  home: "客厅",
  bedroom: "卧室",
  kitchen: "厨房",
  bathroom: "浴室",
};
export function interior(key) {
  const parts = [],
    objects = [],
    tile = key === "bathroom",
    sleep = key === "bedroom";
  const box = (c, x, y, z, w, h, d, g = "decor", shape = "box", angle = 0) =>
    parts.push([shape, c, x, y, z, w, h, d, 0, angle, g]);
  const round = (c, x, y, z, w, h, d, g) => box(c, x, y, z, w, h, d, g, "ball");
  const jar = (c, x, y, z, w, h, g) => box(c, x, y, z, w, h, w, g, "cylinder");
  const fixture = (uid, name, x, z, bounds, extra = {}) =>
    objects.push({
      uid,
      name,
      group: uid,
      actions: ["approach"],
      approach: [x, 0.02, z],
      yaw: Math.PI,
      ...(bounds ? { bounds } : {}),
      ...extra,
    });
  const oak = "af7151",
    cream = "fff1d9",
    brass = "e8b676",
    slate = "374258",
    green = "649e90",
    blue = "63719c";
  const plant = (x, y, z, s) => {
    jar("da855f", x, y + 0.13 * s, z, 0.32 * s, 0.26 * s);
    for (let i = -2; i <= 2; i++)
      box(
        i % 2 ? "53946b" : "91ba6b",
        x + i * 0.1 * s,
        y + (0.43 - 0.025 * Math.abs(i)) * s,
        z,
        0.15 * s,
        0.46 * s,
        0.16 * s,
        "decor",
        "ball",
        i * -0.56,
      );
  };
  const lamp = (x, y, z) => {
    jar(oak, x, y + 0.035, z, 0.26, 0.07, "lamp");
    jar(brass, x, y + 0.22, z, 0.048, 0.38, "lamp");
    box("ffe1a0", x, y + 0.47, z, 0.42, 0.34, 0.42, "lamp", "cone");
    box("fff1ae", x, y + 0.31, z, 0.34, 0.035, 0.34, "lamp", "glow");
    fixture("lamp", "台灯", x, z + 0.85, null, {
      on: true,
      actions: ["toggle"],
      position: [x, y + 0.35, z + 0.2],
      control: [x, y + 0.15, z],
    });
  };
  const wall = sleep ? "b599a2" : tile ? "add5d0" : "ffe5c6";
  box(wall, 0, 1.96, -2.94, 8.6, 4, 0.16);
  for (const side of [-1, 1]) box(wall, side * 4.2, 1.96, 0, 0.16, 4, 6);
  box("88644f", 0, -0.105, 0, 8.6, 0.16, 6.2);
  for (let i = 0; i < 14; i++)
    for (let j = 0; j < (tile ? 18 : 5); j++)
      box(
        tile
          ? ["d8e7e1", "e0ede4"][(i + j) % 2]
          : ["d49b73", "cd916b", "d99e79"][(i + j) % 3],
        tile ? -4.08 + j * 0.48 : -4.1 + j * 1.92 + (i % 2) * 0.72,
        -0.016,
        -2.72 + i * 0.43,
        tile ? 0.471 : 1.909,
        0.032,
        0.423,
      );
  if (tile)
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 19; j++)
        box(
          ["cae6e0", "b8dbd5", "c0dfdb"][(i + j * 2) % 3],
          -4.05 + j * 0.45,
          0.22 + i * 0.45,
          -2.844,
          0.44,
          0.44,
          0.04,
        );
  const rug = (x, z, w, d, c) => {
    box(c, x, 0.01, z, w, 0.02, d);
    for (const side of [-1, 1])
      box(cream, x, 0.022, z + side * (d / 2 - 0.085), w - 0.14, 0.005, 0.024);
  };
  const window = (x, w) => {
    box("80685f", x, 2.26, -2.76, w + 0.17, 1.96, 0.13);
    box("a4c9e1", x, 2.26, -2.68, w, 1.8, 0.05, "sky.32");
    for (let i = -1; i <= 1; i++)
      box(cream, x + i * w * 0.49, 2.26, -2.63, 0.054, 1.86, 0.08);
    box(cream, x, 1.32, -2.62, w + 0.32, 0.1, 0.34);
    box(cream, x, 2.62, -2.62, w, 0.04, 0.07);
    plant(x + 0.31 * w, 1.37, -2.55, 0.69);
  };
  const drawers = (x, y, z, w, h, d, c, g) => {
    box(c, x, y + h / 2, z, w, h, d, g);
    for (let j = 0; j < 2; j++) {
      box(
        c,
        x,
        y + h * (0.25 + 0.5 * j),
        z + d / 2,
        w - 0.045,
        h * 0.49 - 0.018,
        0.045,
        g,
      );
      box(
        brass,
        x,
        y + h * (0.25 + 0.5 * j),
        z + d / 2 + 0.05,
        w * 0.28,
        0.037,
        0.05,
        g,
      );
    }
  };
  if (sleep) {
    window(0.68, 2.82);
    for (const side of [-1, 1])
      for (let i = 0; i < 6; i++)
        jar(
          i % 2 ? "66628d" : "76729d",
          0.68 + side * (1.44 + i * 0.077),
          1.87,
          -2.47,
          0.14,
          3.35,
        );
    rug(0.04, 0.89, 3.93, 2.48, "9586ac");
    box("905843", 0, 0.25, -0.86, 2.85, 0.42, 1.68, "bed");
    box("8b594e", -1.45, 0.74, -0.86, 0.13, 1.42, 1.77, "bed");
    for (let i = 0; i < 6; i++)
      box("bb8978", -1.37, 0.87, -1.59 + i * 0.29, 0.11, 0.99, 0.27, "bed");
    box("f6e7d8", 0, 0.515, -0.86, 2.79, 0.24, 1.63, "bed");
    for (const z of [-1.23, -0.53])
      round("fff0dd", -1.01, 0.706, z, 0.75, 0.245, 0.78, "bed");
    box("8886bc", 0.43, 0.66, -0.86, 2.02, 0.105, 1.72, "bed");
    box("7473aa", 0.43, 0.49, 0.015, 2.03, 0.44, 0.082, "bed");
    box("b4acd8", -0.49, 0.72, -0.86, 0.2, 0.095, 1.74, "bed");
    for (let i = 0; i < 8; i++)
      round("ffda97", -0.4 + i * 0.234, 0.49, 0.06, 0.057, 0.057, 0.016, "bed");
    drawers(-1.99, 0, -1.17, 0.78, 0.61, 0.76, oak, "nightstand");
    lamp(-2.02, 0.61, -1.12);
    box(oak, -2.2, 2.15, -2.63, 1.96, 0.1, 0.45);
    plant(-2.86, 2.2, -2.53, 0.95);
    for (let i = 0; i < 6; i++)
      box(
        [cream, blue, "df9362"][i % 3],
        -2.45 + i * 0.113,
        2.38,
        -2.55,
        0.1,
        0.36,
        0.23,
      );
    for (let i = 0; i < 2; i++) {
      const x = 2.69 + i * 0.8;
      box("ba8763", x, 1.27, -2.21, 0.79, 2.54, 0.89, "closet");
      box("deaf86", x, 1.31, -1.75, 0.73, 2.37, 0.055, "closet");
      jar(brass, x + (i ? -0.26 : 0.26), 1.22, -1.69, 0.055, 0.31, "closet");
    }
    fixture("bed", "床", 0, 0.64, [-1.53, -1.76, 1.47, 0.09]);
    fixture("closet", "衣柜", 2.65, -1, [2.2, -2.8, 3.98, -1.65]);
  } else if (key === "kitchen") {
    window(0.04, 2.15);
    rug(0, 0.22, 3.26, 1.27, "a8b990");
    for (let i = 0; i < 7; i++)
      drawers(
        -2.45 + i * 0.82,
        0.04,
        -2.33,
        0.81,
        0.87,
        0.96,
        green,
        "counter",
      );
    box(cream, 0, 0.96, -2.32, 5.82, 0.11, 1.11, "counter");
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const x = side * (1.74 + i * 0.79);
        box("dca675", x, 2.52, -2.53, 0.78, 1.07, 0.56);
        box(cream, x, 2.52, -2.22, 0.72, 0.98, 0.075);
        box(brass, x, 2.12, -2.14, 0.26, 0.032, 0.06);
      }
      box(
        "ffdf93",
        side * 2.13,
        1.965,
        -2.37,
        1.54,
        0.04,
        0.25,
        "decor",
        "glow",
      );
    }
    box(slate, -1.82, 1.025, -2.3, 1.38, 0.035, 0.76, "stove");
    for (const x of [-2.15, -1.53])
      jar("828493", x, 1.05, -2.28, 0.49, 0.044, "stove");
    jar("c75542", -2.12, 1.23, -2.27, 0.48, 0.33, "stove");
    jar(cream, -2.12, 1.41, -2.27, 0.5, 0.06, "stove");
    jar(slate, -2.12, 1.478, -2.27, 0.118, 0.077, "stove");
    box(slate, -2.12, 1.3, -2.27, 0.72, 0.046, 0.08, "stove");
    box("a2adb0", 0, 1.026, -2.27, 0.99, 0.023, 0.65, "sink");
    box("5e858a", 0, 1.04, -2.27, 0.87, 0.018, 0.55, "sink");
    jar(brass, 0, 1.28, -2.59, 0.067, 0.52, "sink");
    box(brass, 0, 1.52, -2.43, 0.07, 0.07, 0.38, "sink");
    jar(brass, 0, 1.45, -2.25, 0.07, 0.18, "sink");
    for (let i = 0; i < 4; i++) {
      const x = 1.48 + i * 0.27;
      jar([cream, "b37750", cream, "e09856"][i], x, 1.181, -2.51, 0.215, 0.34);
      jar(oak, x, 1.37, -2.51, 0.225, 0.052);
    }
    round("fbdfad", 1.22, 1.11, -2.02, 0.75, 0.21, 0.46);
    for (let i = 0; i < 4; i++)
      round(
        i % 2 ? "f3a13f" : "da5148",
        1.03 + i * 0.126,
        1.22 + (i % 2) * 0.047,
        -2.05,
        0.2,
        0.2,
        0.2,
      );
    box("ecbe74", -3.53, 1.23, -2.18, 1.12, 2.46, 1.24, "fridge");
    for (const [y, h] of [
      [0.84, 1.58],
      [2.038, 0.73],
    ]) {
      box("fbe6be", -3.53, y, -1.55, 1.085, h, 0.13, "fridge");
      jar(slate, -3.15, y, -1.45, 0.06, h * 0.48, "fridge");
    }
    plant(3.43, 0, -1.23, 2.1);
    fixture("counter", "料理台", 1.78, -1.15, [-2.94, -2.86, 2.94, -1.74]);
    fixture("sink", "水槽", 0, -1.12);
    fixture("stove", "灶台", -1.88, -1.12);
    fixture("fridge", "冰箱", -3.21, -0.88, [-4, -2.8, -3, -1.45]);
  } else {
    rug(0.18, 0.59, 2.83, 1.54, "c99282");
    box("f9f6ed", -1.82, 0.37, -1.52, 2.53, 0.73, 1.34, "tub");
    box("7fbbbf", -1.82, 0.74, -1.52, 2.41, 0.02, 1.22, "tub");
    for (const side of [-1, 1]) {
      box(cream, -1.82, 0.755, -1.52 + side * 0.65, 2.62, 0.12, 0.13, "tub");
      box(cream, -1.82 + side * 1.25, 0.755, -1.52, 0.13, 0.12, 1.4, "tub");
    }
    jar(brass, -2.81, 1.43, -2.3, 0.052, 2.77, "tub");
    box(brass, -2.81, 2.79, -2.06, 0.055, 0.055, 0.51, "tub");
    jar(brass, -2.81, 2.735, -1.8, 0.39, 0.065, "tub");
    for (const x of [-2.34, -1.06]) {
      box(oak, x, 2.11, -2.59, 1.08, 0.074, 0.36);
      plant(x - 0.21, 2.15, -2.51, 0.85);
      jar("fcba80", x + 0.12, 2.3, -2.51, 0.14, 0.3);
      jar(cream, x + 0.32, 2.265, -2.51, 0.14, 0.23);
    }
    drawers(1.78, 0.08, -2.22, 2.13, 0.84, 1.06, "ac8b69", "vanity");
    box(cream, 1.78, 0.95, -2.22, 2.28, 0.086, 1.19, "vanity");
    round(cream, 1.78, 1.064, -2.16, 1.06, 0.29, 0.76, "vanity");
    jar(brass, 1.78, 1.22, -2.55, 0.074, 0.48, "vanity");
    box(brass, 1.78, 1.44, -2.43, 0.073, 0.07, 0.28, "vanity");
    round(brass, 1.78, 2.14, -2.72, 1.56, 1.56, 0.11);
    round("a1bcca", 1.78, 2.14, -2.65, 1.46, 1.46, 0.08);
    for (const x of [0.75, 2.81])
      box("fff0bb", x, 2.17, -2.65, 0.12, 0.59, 0.148, "decor", "glow");
    plant(-3.48, 0, -0.42, 1.96);
    plant(2.55, 1, -2.34, 0.93);
    box(brass, 3.56, 1.75, -2.59, 0.75, 0.046, 0.066);
    box("faf4dc", 3.56, 1.42, -2.59, 0.53, 0.73, 0.09);
    fixture("tub", "浴缸", -1.78, -0.16, [-3.18, -2.3, -0.47, -0.7]);
    fixture("vanity", "洗手台", 1.8, -1.01, [0.55, -2.84, 2.98, -1.52]);
  }
  const center = [0, 0.02, 1.12];
  return {
    title: roomNames[key],
    indoor: true,
    environment: {
      homeRoom: key,
      skySteps: 50,
      ...(sleep ? { bed: [0.48, 1.08, -0.84] } : {}),
    },
    parts,
    objects,
    positions: {
      center,
      near: [0, 0.02, 2],
      left: [-1.72, 0.02, 1.1],
      right: [1.72, 0.02, 1.1],
      far: sleep ? [1.94, 0, -0.65] : [0, 0, -1.08],
    },
    navigation: { bounds: [-3.6, -2.48, 3.6, 2.45], radius: 0.28 },
  };
}
export const roomKeys = Object.keys(roomNames);
export function expandHome(house) {
  if (!house.indoor || !house.environment?.residence) return [house];
  const { interiors, ...living } = house;
  return [
    living,
    ...roomKeys.slice(1).map((key) => {
      const room = interiors?.[key] ?? interior(key);
      return {
        ...room,
        code: house.code + "." + key,
        version: house.version,
        environment: { ...room.environment, homeRoom: key, parent: house.code },
      };
    }),
  ];
}
export function roomKey(g) {
  return g?.environment?.residence ? "home" : g?.environment?.homeRoom;
}
