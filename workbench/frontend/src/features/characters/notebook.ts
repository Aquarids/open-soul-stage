import { onBeforeUnmount, onMounted, ref, watch } from "vue";
type Note = { id: string; task: string; due: number };
export function useNotebook(
  id: string,
  wake: () => Promise<void>,
  syncHistory: () => Promise<void>,
) {
  const path = "/api/profiles/" + id + "/notes";
  const items = ref<Note[]>([]),
    open = ref(false),
    error = ref("");
  let timer = 0,
    sequence = 0,
    disposed = false;
  async function refresh(remove?: string) {
    const n = ++sequence;
    window.clearTimeout(timer);
    try {
      const response = await fetch(
        path + (remove ? "/" + remove : ""),
        remove ? { method: "DELETE" } : {},
      );
      if (disposed || n !== sequence) return;
      if (response.status === 409 && remove) return void refresh();
      if (!response.ok) throw Error();
      const data = await response.json();
      if (disposed || n !== sequence) return;
      items.value = data.items;
      error.value = "";
      const first = items.value[0];
      if (!first || document.hidden) return;
      const delay = first.due - data.now;
      timer = window.setTimeout(
        async () => {
          if (disposed || document.hidden || n !== sequence) return;
          if (delay < 2147480000) await wake();
          if (!disposed) void refresh();
        },
        Math.max(200, Math.min(2147480000, delay + 100)),
      );
    } catch {
      if (!disposed && n === sequence) {
        error.value = "记事本暂时打不开。";
        timer = window.setTimeout(() => refresh(), 30000);
      }
    }
  }
  const visibility = () => {
    if (document.hidden) {
      clearTimeout(timer);
      return;
    }
    void refresh();
    void syncHistory();
  };
  onMounted(() => {
    void refresh();
    document.addEventListener("visibilitychange", visibility);
  });
  watch(open, (show) => {
    if (show) void refresh();
  });
  onBeforeUnmount(() => {
    disposed = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", visibility);
  });
  return { items, open, error, refresh };
}
