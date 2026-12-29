import { ref } from "vue";
import type { Router } from "vue-router";

export const navigationFailure = ref("");
let retryPath = "",
  sequence = 0;
export function retryNavigation() {
  if (retryPath) window.location.assign(retryPath);
}
export function installRecovery(router: Router) {
  const failedImports = new WeakSet<object>();
  window.addEventListener("vite:preloadError", (event) => {
    const cause = (event as Event & { payload?: object }).payload;
    if (cause) failedImports.add(cause);
  });
  router.beforeEach(() => {
    sequence++;
    navigationFailure.value = "";
  });
  router.onError(async (error, to) => {
    const seq = sequence;
    const target = router.resolve(to.fullPath).href;
    if (new URL(target, location.href).origin !== location.origin) return;
    retryPath = target;
    const asset =
      failedImports.has(error) ||
      /dynamically imported module|importing a module script failed|failed to load module script|unable to preload css|loading chunk/i.test(
        error.message,
      );
    if (asset) {
      const key = "soulstage:route-reload";
      try {
        if (Date.now() - Number(sessionStorage.getItem(key) || 0) > 30000) {
          for (const wait of [200, 650, 1500]) {
            await new Promise((resolve) => window.setTimeout(resolve, wait));
            if (seq !== sequence) return;
            const ok = await fetch("/index.html", {
              method: "HEAD",
              cache: "no-store",
              signal: AbortSignal.timeout(2500),
            }).then(
              (r) => r.ok,
              () => false,
            );
            if (ok && seq === sequence) {
              sessionStorage.setItem(key, String(Date.now()));
              location.assign(target);
              return;
            }
          }
        }
      } catch {
      }
    }
    if (seq === sequence) navigationFailure.value = "页面暂时没能打开。";
  });
}
