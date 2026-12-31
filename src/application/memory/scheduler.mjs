import { setImmediate as yieldTask } from "node:timers/promises";
import { consolidate, digest } from "../../modules/memory/consolidate.mjs";
import { scheduleRest } from "../../modules/memory/cognition.mjs";

export function memoryScheduler({
  repo,
  development,
  store,
  sync,
  settings,
  soul,
  growth,
  zone,
}) {
  const workers = new Map(),
    timers = new Map();
  function defer(id, ms) {
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void run(id);
      }, ms).unref(),
    );
  }
  async function processQueue(id, signal) {
    await yieldTask();
    while (!signal.aborted) {
      const job = repo.next(id);
      if (!job) return;
      if (job.retry_at > Date.now() && settings().memoryModel !== 0)
        return defer(id, job.retry_at - Date.now());
      let schedule;
      try {
        sync(id);
        const { boundary, started, attempts } = job;
        const { sleepMinutes = 480, historyLimit = 100 } = settings();
        const pending = repo.pendingCount(job);
        schedule = scheduleRest(
          id,
          started,
          zone(),
          sleepMinutes,
          {},
          growth?.policy,
          {
            phase: "organize",
            attempts,
            pending,
            offline: !!job.offline,
            batch:
              growth?.policy?.(id, "consolidation", { window: historyLimit })
                ?.batch ?? 24,
          },
        );
        const batch = Math.round(schedule.batch);
        const name = JSON.parse(store.read(id)).identity?.name;
        let client;
        const useModel = () => {
          if (settings().memoryModel === 0) return null;
          client ??= soul?.();
          if (!client) throw Error("memory_model_unavailable");
          return client;
        };
        for (;;) {
          signal.throwIfAborted();
          const rows = repo.pending(job, batch);
          if (!rows.length) break;
          const model = useModel();
          const result = model
            ? await consolidate(model, rows, signal, name)
            : null;
          signal.throwIfAborted();
          repo.finish(
            id,
            rows,
            result?.summary ?? digest(rows),
            result?.facts ?? [],
          );
          await yieldTask();
        }
        const model = useModel();
        const reflected = model
          ? await development.reflect(id, boundary, model, signal, started)
          : undefined;
        signal.throwIfAborted();
        repo.complete(
          job,
          model
            ? reflected
              ? "已整理并完成反思"
              : pending
                ? "已整理"
                : "没有新的经历"
            : "已用本地摘录整理",
          reflected,
        );
        await yieldTask();
      } catch (error) {
        if (signal.aborted || !repo.state(id)) return;
        const wait = 1000 * (schedule?.retrySeconds ?? 60);
        repo.defer(job, Date.now() + wait);
        console.warn(
          "[memory-resume]",
          id,
          job.boundary,
          error.code ?? error.name,
        );
        return defer(id, wait);
      }
    }
  }
  function run(id) {
    if (workers.has(id)) return workers.get(id).ready;
    clearTimeout(timers.get(id));
    timers.delete(id);
    const controller = new AbortController();
    const ready = processQueue(id, controller.signal).finally(() => {
      if (workers.get(id)?.controller === controller) workers.delete(id);
    });
    workers.set(id, { controller, ready });
    return ready;
  }
  return {
    run,
    active: (id) => workers.has(id),
    resume: () =>
      Promise.all(repo.interrupted().map(({ owner }) => run(owner))),
    stop(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      workers.get(id)?.controller.abort();
      workers.delete(id);
    },
  };
}
