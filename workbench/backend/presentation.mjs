import { randomUUID } from "node:crypto";
import { speakerState } from "../../src/skills/conversation/speaker.mjs";

export function presentations(timeout = 90000) {
  const pending = new Map();
  function deliver(id, session, push, turn, signal) {
    signal.throwIfAborted();
    if (
      !turn.speaker &&
      turn.action === "idle" &&
      !turn.messages.some((m) => m.role === "assistant" || m.music)
    ) {
      push({ type: "step", turn });
      return Promise.resolve({ status: "silent" });
    }
    const ticket = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish({ status: "timeout" }), timeout);
      const abort = () => finish(null, signal.reason);
      function finish(result, error) {
        if (!pending.delete(ticket)) return;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve(result);
      }
      pending.set(ticket, { id, session, finish });
      signal.addEventListener("abort", abort, { once: true });
      try {
        push({ type: "step", turn, ticket });
      } catch (e) {
        finish(null, e);
      }
    });
  }
  function sense(id, session, push, kind, signal, location) {
    signal.throwIfAborted();
    const ticket = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(abort, 5000);
      function abort() {
        finish(null);
      }
      function finish(value) {
        if (!pending.delete(ticket)) return;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        resolve(value?.kind === kind ? value : null);
      }
      pending.set(ticket, { id, session, kind, finish });
      signal.addEventListener("abort", abort, { once: true });
      try {
        push({ type: "sense", kind, ticket, location });
      } catch {
        abort();
      }
    });
  }
  function accept(id, data) {
    const entry = pending.get(data?.ticket);
    if (!entry || id !== entry.id || entry.session !== data.session)
      return false;
    if (entry.kind) {
      if (
        !Object.hasOwn(data, "sample") ||
        (data.sample && data.sample.kind !== entry.kind)
      )
        return false;
      entry.finish(data.sample);
      return true;
    }
    if (Object.hasOwn(data, "sample")) return false;
    entry.finish({
      position: data.position,
      status: data.status === "unavailable" ? "unavailable" : "played",
      speaker: speakerState(data.speaker),
      voice: data.voice !== false,
    });
    return true;
  }
  return { deliver, accept, sense };
}
