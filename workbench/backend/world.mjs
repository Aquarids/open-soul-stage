import { validObjectIndex } from "../../src/modules/world/object-limits.mjs";
export function worldApi(
  world,
  store,
  interaction,
  system,
  memory,
  calibration,
  beds,
  continuous,
  workshop,
) {
  return async (req, res, next) => {
    const url = new URL(req.url, "http://local");
    const match = url.pathname.match(
      /^\/api\/profiles\/([a-f0-9-]{36})\/world(?:\/(plate\/[a-f0-9-]{36}|arrange|views|face|walk|stroll|retry-sleep|inspect-space|seasons|bedroom|kitchen|bathroom|sleep-image|home|reset-fit|repair-turn|repair-width|return|put_down|[a-f0-9-]{36}|art\/[a-f0-9-]{36}))?$/,
    );
    if (!match) return next();
    const [, owner, key] = match;
    function send(status, data, type) {
      res.writeHead(status, {
        "Content-Type": type || "application/json",
        "Cache-Control": type ? "private, max-age=86400" : "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(type ? data : JSON.stringify(data));
    }
    if (!store.confirmed(owner)) return send(404, {});
    const snapshot = () => {
      const data = {
        ...(world.view?.(owner) ?? world.snapshot(owner)),
        bond: store.bond?.(owner),
        stage:
          world.dimension?.(owner) === "3d"
            ? null
            : interaction?.snapshot(owner),
        preparing: !!world.preparing?.(owner),
        fit:
          world.dimension?.(owner) === "3d"
            ? undefined
            : calibration?.current(owner),
        asleep: !!memory?.sleeping(owner),
        sleepAfter: memory?.wakeAfter(owner) ?? 0,
      };
      if (world.communityActive?.(owner)) data.wakeAfter = null;
      if (data.dimension === "3d") {
        if (data.form === "2d") {
          const look = world.kit?.view(owner);
          if (look)
            Object.assign(data, {
              whole: look.whole,
              profile: look.profile,
              rear: look.rear,
              sheets: look.sheets,
              layered: look.layered,
              viewJob: look.viewJob,
            });
        }
        if (data.shared) data.companions = world.companions(owner);
        data.stage = null;
        data.fit = null;
        data.preparing = false;
        data.continuous =
          !data.asleep &&
          !world.communityActive?.(owner) &&
          !!continuous?.active(owner);
        if (data.continuous && req.headers?.["x-stage-visible"] === "1")
          continuous.checkIn(owner);
        data.extensions = world.extensions?.(owner, data);
        data.cameraProgram = workshop?.camera();
        return data;
      }
      data.extensions = world.extensions?.(owner, {
        ...data,
        items: data.stage?.items,
      });
      if (!data.fx && data.extensions?.effects?.length)
        data.fx = {
          density: 0.48,
          speed: 0.6,
          color: "#ffdfa8",
          ...data.extensions.effects[0],
        };
      data.continuous =
        !data.asleep &&
        !world.communityActive?.(owner) &&
        !!continuous?.active(owner);
      if (data.continuous) {
        if (req.headers?.["x-stage-visible"] === "1") continuous.checkIn(owner);
        data.wakeAfter = continuous.delay(owner);
      }
      return data.asleep && beds ? beds.view(owner, data) : data;
    };
    if (
      world.dimension?.(owner) === "3d" &&
      !(req.method === "POST" && key === "views") &&
      !(req.method === "GET" && key?.startsWith("plate/")) &&
      (key ||
        [...url.searchParams.keys()].some(
          (k) =>
            ![
              "continuous",
              "clock",
              "lights",
              "room",
              "zone",
              "weather",
              "local-weather",
              "mode",
              "cities",
            ].includes(k),
        ))
    )
      return send(409, { error: "仅适用于 2D 世界" });
    if (key?.startsWith("plate/") && req.method === "GET") {
      const file = world.kit?.file(owner, key.slice(6));
      return file ? send(200, file, "image/png") : send(404, {});
    }
    if (key === "sleep-image" && req.method === "GET") {
      const file = beds?.image(owner);
      return file ? send(200, file.image, file.mime) : send(404, {});
    }
    if (req.method === "GET" && !key && url.searchParams.has("furniture")) {
      const id = Number(url.searchParams.get("furniture"));
      const file =
        Number.isSafeInteger(id) &&
        id > 0 &&
        world.kit?.furnitureImage(owner, id);
      return file ? send(200, file, "image/png") : send(404, {});
    }
    if (req.method === "GET" && url.searchParams.has("object")) {
      const index = url.searchParams.get("object");
      const file = validObjectIndex(index) && world.object(key, Number(index));
      return file ? send(200, file, "image/png") : send(404, {});
    }
    if (key?.startsWith("art/")) {
      const image =
        req.method === "GET" && interaction?.image(owner, key.slice(4));
      return image ? send(200, image, "image/png") : send(404, {});
    }
    if (req.method === "GET" && !key && url.searchParams.has("cities")) {
      try {
        return send(
          200,
          await world.searchCities(url.searchParams.get("cities")),
        );
      } catch (e) {
        return send(e instanceof RangeError ? 400 : 503, {
          error: "暂时无法查询城市，请检查名称后重试。",
        });
      }
    }
    if (req.method === "GET" && !key) return send(200, snapshot());
    if (req.method === "GET") {
      const file =
        url.searchParams.get("layer") === "distance"
          ? world.distance(key)
          : world.image(key, url.searchParams.get("season"));
      return file ? send(200, file.image, file.mime) : send(404, {});
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});
    try {
      if (!key && url.searchParams.has("lights")) {
        const value = url.searchParams.get("lights");
        if (!["on", "off"].includes(value)) return send(400, {});
        world.setLights(owner, value === "off", url.searchParams.get("room"));
        return send(200, snapshot());
      }
      if (!key && url.searchParams.has("continuous")) {
        const value = url.searchParams.get("continuous");
        if (!continuous || !["0", "1"].includes(value)) return send(400, {});
        if (value === "1" && memory?.sleeping(owner))
          return send(409, { error: "asleep" });
        if (value === "1" && world.communityActive?.(owner))
          return send(409, { error: "请先暂停共享世界中的自主活动" });
        continuous.set(owner, value === "1");
        world.touch(owner);
        return send(200, snapshot());
      }
      if (key === "retry-sleep" && memory?.sleeping(owner)) {
        void beds.retry(owner);
        return send(200, snapshot());
      }
      if (memory?.sleeping(owner) && (key || !url.searchParams.has("clock")))
        return send(409, { error: "asleep" });
      if (["arrange", "views", "face", "walk", "stroll"].includes(key)) {
        if (key === "views") void world.kit.prepare(owner);
        else {
          let raw = "";
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 4096) return send(413, {});
          }
          const cmd = JSON.parse(raw);
          if (key === "arrange" && cmd.op === "turn") {
            const state = world.snapshot(owner);
            if (
              state.viewer ||
              state.location !== cmd.location ||
              state.place.revision !== cmd.revision ||
              world.preparing(owner)
            )
              return send(409, { error: "布置已变化或正在准备" });
            try {
              const repairMessage = await world.furniture.run(
                owner,
                { ...cmd, operation: "turn" },
                undefined,
                AbortSignal.timeout(850000),
              );
              return send(200, { ...snapshot(), repairMessage });
            } catch (e) {
              return send(422, {
                error: e.feedback || "家具检视未通过，已保留原件",
              });
            }
          }
          if (key === "arrange" && ["check", "engineer"].includes(cmd.op)) {
            const review = await world.checkProp(owner, cmd);
            return send(200, {
              ...snapshot(),
              repairMessage: review || "物件检视已通过。",
            });
          }
          if (key === "arrange") world.edit(owner, cmd, true);
          else {
            const current = world.snapshot(owner);
            if (
              current.viewer ||
              interaction?.snapshot(owner)?.away ||
              interaction?.snapshot(owner)?.held
            )
              return send(409, { error: "请先回到镜头并放下物品" });
            if (key === "walk") world.walkTo(owner, cmd.target);
            else if (key === "face") world.face(owner, cmd.direction);
            else if (cmd.stop) world.stopWalk(owner);
            else world.stroll(owner, cmd.direction, cmd.seconds);
          }
        }
        return send(200, snapshot());
      }
      if (world.preparing?.(owner) && !url.searchParams.has("clock"))
        return send(409, { error: "preparing" });
      if (!key && url.searchParams.has("stance")) {
        world.posture(owner, url.searchParams.get("stance"));
        return send(200, snapshot());
      }
      if (!key && url.searchParams.has("whole")) {
        try {
          await world.prepareLook(owner);
          return send(200, {
            ...snapshot(),
            repairMessage: "已启用整套动作。",
          });
        } catch {
          return send(200, {
            ...snapshot(),
            repairMessage: "试穿未完成，已保留原模型。",
          });
        }
      }
      if (!key && url.searchParams.has("retry-scene")) {
        world.retryScene(owner);
        return send(200, snapshot());
      }
      if (!key && url.searchParams.has("prepare-scene")) {
        const name = url.searchParams.get("prepare-scene").trim();
        if (!name || name.length > 44 || world.preparing?.(owner))
          return send(409, {});
        world.travel(
          owner,
          name,
          "保留符合当地环境的空间与中央站立区。",
          false,
        );
        return send(200, snapshot());
      }
      if (key === "inspect-space") {
        world.inspectSpace(owner);
        return send(200, snapshot());
      }
      if (key === "seasons") {
        world.seasons(owner);
        return send(200, snapshot());
      }
      if (key === "repair-turn") {
        try {
          const repairMessage = await world.turns.repair(owner);
          return send(200, { ...snapshot(), repairMessage });
        } catch (e) {
          console.warn("[turn-repair]", e.status ?? e.name);
          return send(422, { error: "转身检修未通过，已保留现有素材。" });
        }
      }
      if (key === "repair-width") {
        const message = await calibration
          .repair(
            owner,
            "请校正三视图宽度",
            undefined,
            AbortSignal.timeout(180000),
          )
          .catch(() => "宽度检修未通过，保留当前穿搭。");
        return send(200, { ...snapshot(), repairMessage: message });
      }
      if (key === "reset-fit") {
        calibration.reset(owner);
        return send(200, snapshot());
      }
      if (!key && url.searchParams.has("clock")) {
        const userZone = req.headers["x-user-time-zone"];
        const override = url.searchParams.has("zone")
          ? url.searchParams.get("zone") || null
          : undefined;
        if (system)
          await system.dispatch(owner, { type: "clock", userZone, override });
        else world.syncClock(owner, userZone, override);
        return send(200, snapshot());
      }
      if (key === "return" && world.rejoin) {
        if (interaction?.snapshot(owner)?.phase)
          return send(409, { error: "busy" });
        if (system) await system.dispatch(owner, { type: "rejoin" });
        else world.rejoin(owner);
        return send(200, snapshot());
      }
      if (["return", "put_down"].includes(key)) {
        await interaction.run(owner, { operation: key });
        return send(200, snapshot());
      }
      if (!key && url.searchParams.has("local-weather")) {
        try {
          const city = Number(url.searchParams.get("local-weather")),
            mode = url.searchParams.get("mode") ?? "independent";
          if (!Number.isSafeInteger(city) || city <= 0)
            throw RangeError("城市 ID 无效");
          if (system)
            await system.dispatch(owner, {
              type: "localWeather",
              cityId: city,
              mode,
            });
          else await world.followWeather(owner, city, mode);
          return send(200, snapshot());
        } catch (e) {
          return send(400, {
            error:
              e instanceof RangeError
                ? "没有找到该城市，请检查城市名称。"
                : "当地天气暂时不可用，已保留原设置。",
          });
        }
      }
      if (!key && url.searchParams.has("weather"))
        await (system
          ? system.dispatch(owner, {
              type: "weather",
              kind: url.searchParams.get("weather"),
            })
          : world.weather(owner, url.searchParams.get("weather"), true));
      else if (system)
        await system.dispatch(owner, { type: "select", location: key });
      else world.move(owner, key);
      return send(200, snapshot());
    } catch (e) {
      if (["arrange", "face", "walk", "stroll", "views"].includes(key))
        return send(400, { error: "无法更新，请检查场景或三视图状态。" });
      if (e instanceof RangeError)
        return send(400, { error: "invalid_time_zone" });
      return send(404, {});
    }
  };
}
