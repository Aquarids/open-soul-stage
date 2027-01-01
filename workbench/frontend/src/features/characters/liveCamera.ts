import { computed, ref, watch, type Ref } from "vue";
import type { Town } from "./community";
import { chooseSubject } from "./cameraDirector";

export type LiveMode = "free" | "follow" | "cinematic" | "auto";

export function useLiveCamera(
  scene: Readonly<Ref<Town | undefined>>,
  speaker: Readonly<Ref<string>>,
) {
  const cameraMode = ref<LiveMode>("follow"),
    follow = ref(""),
    directed = ref(""),
    freePlace = ref("");
  let holdUntil = 0;
  const hosts = computed(() => scene.value?.members ?? []);
  const locations = computed(
    () =>
      scene.value?.rooms.filter((r) =>
        r.indoor
          ? !r.host || hosts.value.some((m) => m.id === r.host || m.room === r.id)
          : !!scene.value?.map.places[r.id],
      ) ?? [],
  );
  const target = computed(() => {
    const t = scene.value;
    if (!t || cameraMode.value === "free") return;
    const id =
      cameraMode.value === "auto"
        ? directed.value
        : follow.value || directed.value;
    return (
      t.members.find((m) => m.id === id) ??
      t.members.find((m) => !m.asleep) ??
      t.members[0]
    );
  });
  const focus = computed(() => target.value?.id ?? "");
  const place = computed(() => {
    const id =
      cameraMode.value === "free"
        ? freePlace.value
        : target.value?.trip
          ? undefined
          : target.value?.room;
    return locations.value.find((r) => r.id === id);
  });
  const district = computed(() =>
    cameraMode.value === "free" && !place.value?.indoor
      ? (place.value?.id ?? "")
      : "",
  );
  const room = computed(() => (place.value?.indoor ? place.value.id : ""));
  const stageKey = computed(() =>
    [
      scene.value?.universe.current.saveId,
      scene.value?.map.version,
      room.value || "@town",
    ].join("/"),
  );
  const cinematic = computed(
    () =>
      !!scene.value?.cameraProgram &&
      (cameraMode.value === "cinematic" || cameraMode.value === "auto"),
  );
  const locationText = computed(() => {
    const trip = target.value?.trip;
    const to = trip && scene.value?.rooms.find((r) => r.id === trip.target);
    return to
      ? "前往" + to.name
      : place.value?.name || scene.value?.map.title || "小镇";
  });
  function direct() {
    const t = scene.value;
    if (!t) return;
    const now = performance.now();
    const talking = t.members.find((m) => m.id === speaker.value);
    if (talking) {
      directed.value = talking.id;
      holdUntil = now + 3000;
      return;
    }
    const present = t.members.some((m) => m.id === directed.value);
    if (cameraMode.value === "auto" && (!present || now >= holdUntil)) {
      const next = chooseSubject(t, directed.value, "");
      if (next && next !== directed.value) {
        directed.value = next;
        holdUntil = now + 4500;
      }
    } else if (!present) directed.value = "";
  }
  watch(
    [scene, speaker],
    () => {
      if (!scene.value) return;
      if (!hosts.value.some((m) => m.id === follow.value)) follow.value = "";
      if (
        freePlace.value &&
        !locations.value.some((r) => r.id === freePlace.value)
      )
        freePlace.value = "";
      if (cameraMode.value === "cinematic" && !scene.value.cameraProgram)
        cameraMode.value = "follow";
      direct();
    },
    { immediate: true, flush: "sync" },
  );
  function chooseMode(next: LiveMode) {
    if (next === cameraMode.value) return;
    if (next === "free") freePlace.value = place.value?.id ?? "";
    if (next === "cinematic" && !follow.value)
      follow.value = focus.value || directed.value || hosts.value[0]?.id || "";
    cameraMode.value = next;
    if (next === "auto") {
      holdUntil = 0;
      direct();
    }
  }
  function pin(id: string) {
    if (!hosts.value.some((m) => m.id === id)) return;
    follow.value = id;
    cameraMode.value = "follow";
  }
  function visit(id: string) {
    if (id && !locations.value.some((r) => r.id === id)) return;
    freePlace.value = id;
    cameraMode.value = "free";
  }
  return {
    cameraMode,
    follow,
    focus,
    target,
    place,
    locations,
    locationText,
    district,
    room,
    stageKey,
    cinematic,
    chooseMode,
    pin,
    visit,
  };
}
