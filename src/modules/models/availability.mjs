export const requiredModels = ["management", "soul"];
export const slots = [
  "soul",
  "reflex",
  "speech",
  "music",
  "sight",
  "hearing",
  "watch",
  "management",
  "evolution",
  "image",
  "vision",
  "audio",
  "video",
];
export const fallbacks = { reflex: "soul", watch: "sight" };
export function modelSnapshot(services) {
  const status = Object.fromEntries(
    slots.map((slot) => [slot, services[slot].status()]),
  );
  for (const [slot, source] of Object.entries(fallbacks)) {
    const item = status[slot];
    if (!item.disabled && !item.configured && status[source].available) {
      item.available = true;
      item.fallback = source;
    }
  }
  return status;
}
export function withoutUnavailable(skills, models) {
  if (!models) return skills;
  for (const [key, slot] of Object.entries({
    search_web: "management",
    look: "sight",
    listen: "hearing",
    learn: "evolution",
  })) {
    if (!models[slot]?.available) delete skills[key];
  }
  if (!models.management.available) {
    delete skills.learn;
    delete skills.effect;
  }
  if (!models.vision.available || !models.evolution.available)
    delete skills.diagnose_prop;
  if (!models.vision.available || !models.management.available)
    delete skills.inspect_space;
  if (
    !models.vision.available ||
    !models.management.available ||
    !models.image.available
  )
    delete skills.furniture;
  if (!models.sight.available || !models.management.available)
    delete skills.generate_action;
  return skills;
}
export const emptyModels = Object.fromEntries(
  slots.map((slot) => [
    slot,
    {
      required: requiredModels.includes(slot),
      configured: false,
      disabled: false,
      available: false,
    },
  ]),
);
