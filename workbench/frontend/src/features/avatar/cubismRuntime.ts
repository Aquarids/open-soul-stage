async function loadCore() {
  if ("Live2DCubismCore" in window) return;
  await new Promise<void>((ok, fail) => {
    const script = document.createElement("script");
    script.src =
      "https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js";
    script.crossOrigin = "anonymous";
    script.integrity =
      "sha384-MeKqhuhBpq1ZqqshjOzqDOQJ/00BuDVdnNeYgPKul9hmgROzmT17WkmUeFJ9Jlrb";
    script.onload = () => ok();
    script.onerror = () => fail(Error("Cubism Core 加载失败，请检查网络。"));
    document.head.append(script);
  });
}

let loading: Promise<void> | undefined;
export function runtime() {
  return (loading ??= loadCore().catch((error) => {
    loading = undefined;
    throw error;
  }));
}
