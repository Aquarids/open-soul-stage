import { planEnvironment } from "./environment-planner.mjs";
export function systemLoop(world, management, interaction, studio, workshop) {
  const queues = new Map();
  function interpret(owner, message) {
    const text = message.trim().replace(/[。！!～~\s]+$/u, "");
    if (
      !text ||
      !/(?:我|咱|本人)/.test(text) ||
      !/(?:去|出|进|走|回|离开|退|来到|挪到)/.test(text)
    )
      return;
    if (
      /[?？]|(?:假如|如果|要是|要不要|我能不能|我可以|不出去|没出去|不想|我想|别让我|我们|咱们|带我|陪我|跟我|一起)/.test(
        text,
      )
    )
      return;
    const current = world.snapshot(owner);
    const destinations = current.locations;
    const prefix =
      /^(?:好[的吧啦]?[,， ]*|那|行[,， ]*)*我(?:就|这就|先|已经|现在|自己|这会儿|再)*\s*/;
    const action = text.replace(prefix, "");
    if (action !== text) {
      if (
        /^(?:走出去|出去了?|退出来|退回去|出门|出来|到外面|去外面|走出房间|走了|出去等你|在外面等你)(?:了|啦|咯|吧|哈|哦|啊|喽|噢)*$/.test(
          action,
        )
      )
        return "exit";
      if (
        /^(?:回来|回去|进来|进去|回来了|回到你身边)(?:了|啦|咯|哈|哦|啊)*$/.test(
          action,
        )
      )
        return "rejoin";
      const name = action.match(
        /^(?:去|回|走去|走到|到了|进入|来到|回到|退到|到)(.+?)(?:了|啦|等你|等你了)?$/,
      )?.[1];
      const place = destinations.find(
        (l) =>
          l.name === name ||
          (l.id === "home" && ["客厅", "家里"].includes(name)),
      );
      if (place) return place.id;
    }
  }
  async function handle(owner, event) {
    const signal = event.signal ?? new AbortController().signal;
    signal.throwIfAborted();
    if (event.type === "clock")
      return world.syncClock(owner, event.userZone, event.override);
    if (event.type === "rejoin") {
      if (interaction?.snapshot(owner)?.phase) throw Error("当前动作还未结束");
      return world.rejoin(owner);
    }
    if (event.type === "travel")
      return world.travel(
        owner,
        event.place,
        event.description,
        event.prepareOnly,
      );
    if (event.type === "localWeather")
      return world.followWeather(owner, event.cityId, event.mode);
    if (event.type === "actorWeather") {
      if (world.snapshot(owner).local) return "当前跟随当地天气，不改动实况。";
      return world.weather(owner, event.kind);
    }
    if (event.type === "weather") return world.weather(owner, event.kind, true);
    if (event.type === "select") return world.selectView(owner, event.location);
    if (event.type !== "input") return;
    const scene = {
      ...world.snapshot(owner),
      items:
        world.dimension?.(owner) === "3d"
          ? []
          : interaction?.snapshot(owner)?.items,
    };
    workshop?.runtime.pulse(owner, scene);
    workshop?.runtime.fire(owner, "onMessage", "world", scene);
    if (
      event.message?.startsWith("【互动现场】") ||
      event.message?.startsWith("【互动请求】")
    )
      return;
    const key =
      scene.dimension === "3d" ? null : interpret(owner, event.message);
    if (key) {
      const movement = world.viewerMove(owner, key);
      if (movement) event.push?.({ type: "world" });
      return movement;
    }
    if (event.timer) return;
    try {
      const outcome = await planEnvironment(
        owner,
        event,
        world,
        management,
        interaction,
        studio,
        workshop,
      );
      if (outcome) event.push?.({ type: "world" });
      return outcome;
    } catch {
      signal.throwIfAborted();
    }
  }
  async function drain(owner, queue) {
    while (queue.length) {
      const { event, resolve, reject } = queue[0];
      try {
        resolve(await handle(owner, event));
      } catch (e) {
        reject(e);
      }
      queue.shift();
    }
    queues.delete(owner);
  }
  return {
    dispatch(owner, event) {
      return new Promise((resolve, reject) => {
        const queue = queues.get(owner) ?? [];
        queues.set(owner, queue);
        queue.push({ event, resolve, reject });
        if (queue.length === 1) void drain(owner, queue);
      });
    },
    sleeping: (owner) => !queues.has(owner),
  };
}
