export function taskInbox(signal) {
  const ready = [],
    running = new Set();
  let wake;
  const notify = () => wake?.();
  function add(task) {
    running.add(task);
    task
      .then(
        (result) => {
          if (result && !signal.aborted) ready.push(result);
        },
        () => {},
      )
      .finally(() => {
        running.delete(task);
        notify();
      });
  }
  async function wait() {
    if (!running.size || ready.length) return;
    signal.throwIfAborted();
    try {
      await new Promise((resolve) => {
        wake = resolve;
        signal.addEventListener("abort", notify, { once: true });
      });
    } finally {
      signal.removeEventListener("abort", notify);
      wake = undefined;
    }
    signal.throwIfAborted();
  }
  async function pause(ms) {
    signal.throwIfAborted();
    let timer;
    try {
      await new Promise((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, ms);
        signal.addEventListener("abort", notify, { once: true });
      });
    } finally {
      clearTimeout(timer);
      wake = undefined;
      signal.removeEventListener("abort", notify);
    }
    signal.throwIfAborted();
  }
  return {
    pause,
    add,
    notify,
    wait,
    ready,
    get pending() {
      return running.size > 0 || ready.length > 0;
    },
  };
}
