export function routeAt(route, now) {
  if (!route) return { offset: 0, walking: false, elapsed: 0 };
  const elapsed = Math.max(0, (now - route.at) / 1000 - (route.delay ?? 0));
  const t = route.seconds ? Math.min(route.seconds, elapsed) : elapsed;
  return {
    offset: (route.start ?? 0) + (route.speed ?? 0) * t,
    elapsed: t,
    remaining: route.seconds ? route.seconds - t : Infinity,
    walking:
      !!route.speed &&
      elapsed > 0 &&
      (!route.seconds || elapsed < route.seconds),
  };
}
export function wrap(value) {
  return ((value % 1) + 1) % 1;
}
export function onRoad(x, rate, offset) {
  return wrap(x - rate * offset);
}
