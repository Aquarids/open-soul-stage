import { samplePath } from "../../world/spatial.mjs";
import { strideClock } from "./stride.mjs";
export function leisure(random = Math.random) {
  let trip = null,
    atWindow = false,
    depth = 0;
  let key = "",
    nextAt = 0,
    start = 0,
    mode = "",
    from = 0,
    to = 0,
    x = 0,
    sign = 1,
    previous = "";
  return (time, room, active, affect = {}, command) => {
    if (!room) return null;
    const roomKey =
      room.location +
      (room.spatial
        ? "@" +
          room.revision +
          "@" +
          room.projection.w +
          "@" +
          room.projection.ih
        : "");
    const identity = roomKey + ":" + room.idle;
    if (key !== identity && (!mode || key.split(":")[0] !== roomKey)) {
      if (key.split(":")[0] !== roomKey) {
        x = room.startX ?? 0;
        trip = null;
        atWindow = room.destination === "window" && !!room.window;
        depth = room.destination === "far" ? 1 : 0;
      }
      key = identity;
      mode = "";
      nextAt = time + (room.idle === "auto" ? 2 + random() * 3 : 0.8);
    }
    const range = room.range;
    x = Math.max(range[0], Math.min(range[1], x));
    const view = room.window;
    const roomDepth = room.depth ?? 0;
    const floor = (z) => ({
      y: -z * roomDepth,
      scale: 1 - ((z * roomDepth) / room.height) * 0.94,
    });
    if (command) {
      if (!trip || trip.serial !== command.serial) {
        const destination = command.target;
        const windowGoal = destination === "window" && view;
        const delta =
          destination === "left"
            ? -1
            : destination === "right"
              ? 1
              : x > 0
                ? -1
                : 1;
        const edge = delta < 0 ? range[0] : range[1];
        const goal = windowGoal
          ? view.x
          : ["near", "far"].includes(destination)
            ? x
            : destination === "center"
              ? (room.startX ?? 0)
              : x +
                delta * Math.min(Math.abs(edge - x) * 0.85, room.height * 0.23);
        const along =
          room.spatial &&
          (windowGoal || destination === "far" || atWindow || depth);
        const reverse = !!(atWindow || depth);
        const far = !!windowGoal || destination === "far";
        const path = along ? room.spatial.path : null;
        const px = room.projection;
        const endpoint = path ? px.x + path.at(-1)[0] * px.iw - px.w / 2 : goal;
        trip = {
          route:
            along && !reverse && Math.abs(x - room.startX) > 0.1
              ? {
                  ...room.spatial,
                  path: [
                    [(x + px.w / 2 - px.x) / px.iw, (px.floor - px.y) / px.ih],
                    ...path,
                  ],
                }
              : room.spatial,
          along,
          reverse,
          farTarget: far,
          serial: command.serial,
          from: x,
          to: along ? (far ? endpoint : (room.startX ?? 0)) : goal,
          start: atWindow && view ? view : floor(depth),
          end: windowGoal ? view : floor(destination === "far" ? 1 : 0),
          destination,
          far: destination === "far",
          goal: !!windowGoal,
        };
      }
      const { u, progress: f } = strideClock(command.elapsed);
      x = trip.from + (trip.to - trip.from) * f;
      let projected;
      if (trip.along) {
        const t =
          trip.reverse === trip.farTarget
            ? Number(trip.reverse)
            : trip.reverse
              ? 1 - f
              : f;
        const point = samplePath(trip.route, t),
          px = room.projection;
        x = px.x + px.iw * point.x - px.w / 2;
        projected = {
          x,
          y: px.y + point.y * px.ih - px.floor,
          scale: (point.height * px.ih) / room.height,
        };
      }
      const arc =
        trip.goal || atWindow || trip.far || depth
          ? 0
          : Math.sin(Math.PI * f) * 0.65;
      const retreat = floor(arc);
      const distance = ((trip.to - trip.from) * 1536) / room.height;
      mode = "";
      nextAt = time + 3;
      return {
        x,
        y: trip.start.y + (trip.end.y - trip.start.y) * f + retreat.y,
        scale:
          trip.start.scale +
          (trip.end.scale - trip.start.scale) * f +
          (retreat.scale - 1),
        ...projected,
        destination: trip.destination,
        mode: "crossing",
        distance,
        sign: u > 0.67 && trip.goal ? view.sign : Math.sign(distance) || 1,
        weight: Math.sin(u * Math.PI),
        elapsed: command.elapsed,
      };
    }
    if (trip) {
      atWindow = !!trip.goal;
      depth = trip.far ? 1 : 0;
      x = trip.to;
      trip = null;
    }
    if (room.spatial && depth) {
      const point = samplePath(room.spatial, 1),
        px = room.projection;
      x = px.x + px.iw * point.x - px.w / 2;
      return {
        x,
        y: px.y + point.y * px.ih - px.floor,
        scale: (point.height * px.ih) / room.height,
        mode: "distant",
        sign: room.windowDirection,
      };
    }
    if (atWindow && view) {
      x = view.x;
      return {
        x,
        y: view.y,
        scale: view.scale,
        mode: "distant",
        sign: view.sign,
        weight: active ? 0.83 + 0.12 * Math.sin(time * 0.73) : 0.26,
      };
    }
    if (!mode && (!active || room.idle === "still")) {
      mode = "";
      nextAt = time + 1.6;
      return { x, ...floor(depth) };
    }
    if (!mode && time >= nextAt) {
      const options = ["distant", "sway", "stretch", "rest"];
      if (affect.sadness > 0.25) options.push("rest", "distant");
      if (range[1] - range[0] > 55) options.push("wander", "wander");
      const pool = options.filter((v) => v !== previous);
      mode =
        room.idle === "auto"
          ? pool[Math.floor(random() * pool.length)]
          : room.idle;
      previous = mode;
      from = x;
      start = time;
      sign = random() > 0.5 ? 1 : -1;
      if (mode === "wander") {
        const left = x - range[0],
          right = range[1] - x;
        const edge = right > left ? range[1] : range[0];
        to =
          x +
          Math.sign(edge - x) *
            Math.min(
              Math.abs(edge - x) * (0.65 + 0.32 * random()),
              room.height * 0.23,
            );
        if (Math.abs(to - x) < 36) mode = "distant";
        else sign = Math.sign(to - x);
      }
      if (mode === "distant" && room.windowDirection)
        sign = room.windowDirection;
    }
    if (!mode) return { x, ...floor(depth) };
    const elapsed = Math.max(0, time - start);
    const span =
      mode === "wander"
        ? 4
        : mode === "rest"
          ? 5.5
          : mode === "stretch"
            ? 3.8
            : 4.6;
    const u = Math.min(1, elapsed / span);
    const gait = strideClock(elapsed);
    const weight = Math.sin(Math.PI * (mode === "wander" ? gait.u : u)) ** 2;
    if (mode === "wander")
      x = Math.max(
        range[0],
        Math.min(range[1], from + (to - from) * gait.progress),
      );
    if (u >= 1) {
      mode = "";
      nextAt = time + 4 + random() * 8;
      return { x, ...floor(depth) };
    }
    return {
      x,
      ...floor(
        depth + (mode === "wander" ? (depth ? -0.65 : 0.65) * weight : 0),
      ),
      mode,
      weight,
      sign,
      elapsed,
      distance: ((to - from) * 1536) / room.height,
    };
  };
}
