import { currentTime } from "../../skills/time/clock.mjs";
import { daylight } from "./daylight.mjs";

export function validZone(value) {
  if (
    typeof value !== "string" ||
    value.length > 100 ||
    !/^(?:UTC|GMT|[A-Za-z_]+(?:\/[A-Za-z0-9_.+-]+)+)$/.test(value)
  )
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
export function worldClock(state, ms) {
  const userZone = state.userZone ?? "UTC";
  const zone = state.timeZone ?? userZone;
  const date = new Date(ms);
  const { local, utc } = currentTime(zone, date);
  const offset = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    timeZoneName: "longOffset",
  })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName").value;
  return {
    now: ms,
    zone,
    override: state.timeZone ?? null,
    userZone,
    local,
    utc,
    offset,
    period: daylight(date, zone).phase,
  };
}
