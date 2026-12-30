import { shortlist, visibleObjects } from "./supplies.mjs";
import { unproject } from "./spatial.mjs";
import { inFront, farEdge } from "./ground.mjs";
import { viewportOf, visiblePart } from "./visibility.mjs";
import { routeAt, onRoad } from "./route.mjs";
import { daylight, visibleAmbient } from "./daylight.mjs";
import { currentTime } from "../../skills/time/clock.mjs";
import { speakerState } from "../../skills/conversation/speaker.mjs";
export function surroundings(
  world,
  event,
  now = new Date(world?.clock?.now ?? Date.now()),
) {
  const zone = world?.clock?.zone ?? event.timeZone;
  const time = currentTime(zone, now);
  const light = daylight(now, zone);
  if (world?.clock) {
    time.offset = world.clock.offset;
    if (world.clock.userZone !== zone)
      time.userTime = currentTime(world.clock.userZone, now);
  }
  const here = {
    realm: world?.realm,
    ...(world && {
      weatherMode: world.local ? "local" : world.auto ? "random" : "manual",
      weatherChoices: world.local ? [] : world.weatherChoices,
      currentCityId: world.currentCityId,
      currentRegion: world.currentRegion,
      currentCity: world.currentCity ?? "未设置",
      followsUser: world.followsUser,
      localWeather: world.local
        ? (world.weatherData ?? { unavailable: true })
        : undefined,
      environment: world.nature && {
        season: world.nature.season,
        sky: world.nature.sky,
        mist: world.nature.mist,
        overcast: world.nature.overcast,
        wind: world.nature.wind,
        moon: world.nature.moonVisible
          ? world.nature.lit > 0.96
            ? "近满月"
            : "可见月亮，亮面约" + Math.round(world.nature.lit * 100) + "%"
          : "当前场景看不到月亮",
        water: !!world.place?.layers?.water?.length,
        trees:
          !!world.place?.layers?.trees?.length ||
          world.place?.objects?.some((o) => o.name === "乔木"),
      },
    }),
    dimension: world?.dimension ?? "2d",
    characterId: world?.characterId,
    skinId: world?.skinId,
    rigId: world?.rigId,
    form: world?.form ?? "2d",
    shared: world?.shared
      ? {
          ...world.shared,
          crowd: undefined,
          notices: world.shared.notices?.map(({ show, ...v }) => v),
          bag: shortlist(world.shared.bag ?? []),
        }
      : undefined,
    outings: world?.outings,
    wearing: world?.wearing,
    time,
    period: light.phase,
    lightsOff: world ? !!world.lightsOff : event.night === true,
    physical: world?.physical,
    speaker: speakerState(event.speaker),
  };
  if (!world?.place) return here;
  if (world.dimension === "3d")
    return {
      ...here,
      dimension: "3d",
      facing: world.facing,
      objects: world.shared
        ? visibleObjects(world.place.objects ?? [], null, event.message ?? "")
        : world.place.objects,
      place: world.place.name,
      indoor: world.place.indoor,
      canSeeWindow: !!world.place.windows?.length,
      location: world.place.name,
      actor: {
        form: world.form,
        wearing: world.wearing,
        stance: world.stance,
        facing: world.facing,
        position: world.destination,
      },
      canTurn: true,
      canWalk: true,
      locations: world.locations,
      weather: world.weather,
    };
  const place = world.place;
  const route = routeAt(world.route, now.getTime());
  const p =
    !world.viewer && event.position?.location === world.location
      ? event.position
      : null;
  const window =
    !!place.indoor && !!place.windows?.length && p?.visibleWindow !== false;
  const x = Number.isFinite(p?.x) ? Math.max(-1, Math.min(1, p.x)) : null;
  const footprint = p?.foot ?? world.actorFoot;
  const feet =
    Number.isFinite(footprint?.x) &&
    Number.isFinite(footprint?.y) &&
    footprint.x >= 0 &&
    footprint.x <= 1 &&
    footprint.y >= 0 &&
    footprint.y <= 1
      ? {
          x: footprint.x,
          y: Math.max(
            footprint.y,
            place.ground ? farEdge(place.ground, footprint.x) : 0,
          ),
        }
      : null;
  const atWindow = window && p?.atWindow === true;
  const idleMotion = [
    "crossing",
    "wander",
    "rest",
    "stretch",
    "sway",
    "distant",
    "still",
  ].includes(p?.mode)
    ? p.mode
    : undefined;
  const rain =
    world.weather === "rain" && (!place.indoor || place.windows?.length);
  return {
    ...here,
    place: place.name,
    userPlace: world.viewer?.name ?? place.name,
    together: !world.viewer,
    inside: place.indoor,
    artworkDescription: place.description,
    backdrop: place.fixed,
    facing: world.facing,
    destination: world.destination,
    canTurn: !!world.sheets?.length,
    canStroll: !!place.road,
    walkingOnRoad: route.walking,
    viewport: viewportOf(p?.view),
    ground: place.ground,
    actor: {
      feet,
      groundXZ:
        feet && place.spatial
          ? unproject(place.spatial.camera, feet.x, feet.y)
          : undefined,
      heightM: place.spatial?.actorM,
      route: place.spatial?.path,
      stance: world.whole ? (world.stance ?? "auto") : undefined,
      support: feet ? "floor" : undefined,
      facing: world.facing,
      destination: world.destination,
      location: world.location,
      source: p?.foot ? "live" : feet ? "last_seen" : "unknown",
    },
    availableProps: place.library?.map(({ index, name, orientation }) => ({
      index,
      name,
      orientation,
    })),
    objects: place.objects?.map(
      ({
        name,
        uid,
        x,
        y,
        on,
        occupied,
        held,
        owner,
        amount,
        placed,
        actions,
        style,
        rate,
        depth,
        motion,
        orientation,
        height,
        support,
        contactY,
        asset,
        furnitureId,
        metric,
        mounted,
        layerOverride,
      }) => ({
        support,
        contactY,
        metric: metric ?? mounted,
        canDiagnose: !asset && !furnitureId,
        relativeLayer: feet
          ? inFront(
              { y, contactY, depth, support, metric, layerOverride },
              feet.y,
              place.ground,
              feet.x,
            )
            ? "in_front"
            : "behind"
          : undefined,
        orientation,
        height,
        ...visiblePart(
          p?.view,
          uid,
          rate ? onRoad(x, rate, route.offset) : x,
          y,
          height,
          place.revision,
        ),
        name,
        uid,
        appearance: style?.name,
        occupied,
        held,
        owner,
        amount,
        placed,
        actions,
        x: rate ? onRoad(x, rate, route.offset) : x,
        y,
        on,
        depth,
        motion,
      }),
    ),
    weather: {
      clear: "晴",
      rain: "雨",
      cloudy: "多云",
      snow: "雪",
      fog: "大雾",
      thunder: "雷雨",
      downpour: "暴雨",
      overcast: "阴天",
    }[world.nature?.sky ?? world.weather],
    position: atWindow
      ? "窗边"
      : x == null
        ? "暂无现场定位"
        : x < -0.2
          ? "左侧"
          : x > 0.2
            ? "右侧"
            : "中央附近",
    x,
    depth: p ? (p.back ? "靠后" : "前景") : undefined,
    idleMotion,
    canSeeWindow: window,
    targets: [
      "center",
      "near",
      "far",
      ...(place.walk?.[1] - place.walk?.[0] > 0.01 ? ["left", "right"] : []),
      ...(window ? ["window"] : []),
    ],
    ambient:
      world.nature?.sky === "thunder" && rain
        ? "远处的雷声和雨声"
        : rain
          ? place.indoor
            ? "窗外的雨声"
            : "周围的雨声"
          : "无场景音轨",
    muted: p?.quiet === true,
    ambientParticles: visibleAmbient(
      place.ambient?.kind,
      world.weather,
      place.indoor,
      light.day,
    ),
    effect: world.fx?.kind,
    travelling: world.job?.error ? undefined : world.job?.name,
  };
}
