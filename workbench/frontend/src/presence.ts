export function trackPresence() {
  let sending = false;
  async function resume() {
    if (document.hidden || sending) return;
    sending = true;
    try {
      await fetch("/api/community/presence", {
        method: "POST",
        headers: {
          "X-User-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      return;
    } finally {
      sending = false;
    }
  }
  window.addEventListener("pageshow", resume);
  window.addEventListener("focus", resume);
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", resume);
  void resume();
}
