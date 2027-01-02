import { onBeforeUnmount, ref, watch, type Ref } from "vue";
type Asset = { id: string; title: string };
export type SpeakerCommand = {
  asset?: Asset;
  operation:
    "play" | "pause" | "resume" | "stop" | "volume" | "next" | "missing";
  track?: string;
  level?: number;
};
export function useSpeaker(
  playing: Ref<number>,
  notice: Ref<string>,
  chatPath?: string,
) {
  const panel = ref(false),
    volume = ref(0.36),
    on = ref(false),
    paused = ref(false),
    current = ref(0);
  const tracks = ref([{ title: "月下舞步", url: "/stage/moonstep.mp3" }]);
  const player = new Audio();
  player.preload = "none";
  let job = 0,
    disposed = false,
    lastResult = "";
  const uploading = ref(false);
  function report(status: string) {
    if (disposed || lastResult === status) return;
    lastResult = status;
    if (chatPath)
      void fetch(chatPath + "/playback?status=" + status, {
        method: "POST",
      }).catch(() => {});
  }
  const libraryPath = "/api/music/assets";
  function register(asset: Asset) {
    if (!/^[a-f0-9]{64}$/.test(asset.id)) throw Error("invalid track");
    const url = libraryPath + "/" + asset.id;
    const existing = tracks.value.findIndex((t) => t.url === url);
    return existing < 0
      ? tracks.value.push({ title: asset.title, url }) - 1
      : existing;
  }
  async function loadLibrary() {
    try {
      const r = await fetch(libraryPath);
      if (!r.ok) throw Error();
      const list: Asset[] = await r.json();
      if (!disposed) list.forEach(register);
    } catch {
      notice.value = "暂时无法读取已上传的音乐。";
    }
  }
  function gain() {
    player.volume = volume.value * (playing.value ? 0.22 : 1);
  }
  watch([volume, playing], gain);
  function state() {
    return {
      on: on.value,
      paused: paused.value,
      localCount: tracks.value.filter((t) => t.url.startsWith(libraryPath))
        .length,
      lastResult,
    };
  }
  const close = () => {
    job++;
    player.pause();
    player.removeAttribute("src");
    player.load();
    on.value = false;
    paused.value = false;
  };
  async function run(command: SpeakerCommand) {
    if (command.operation === "missing") {
      panel.value = true;
      report("missing");
      return;
    }
    if (command.operation === "stop") {
      report("stopped");
      close();
      panel.value = false;
      return;
    }
    if (command.operation === "volume") {
      volume.value = command.level ?? 0.36;
      return;
    }
    if (command.operation === "pause") {
      if (on.value) {
        job++;
        player.pause();
        paused.value = true;
        report("paused");
      }
      return;
    }
    let index = command.asset ? register(command.asset) : current.value;
    const list = tracks.value;
    if (command.operation === "next") index = (index + 1) % list.length;
    if (command.operation === "play" && command.track) {
      const title = command.track.toLowerCase().replace(/[《》]/g, "");
      index = list.findIndex((x) => x.title.toLowerCase().includes(title));
      if (index < 0) {
        panel.value = true;
        notice.value = "音箱里还没有这首歌，可以从本机加入。";
        return;
      }
    }
    if (
      !on.value ||
      index !== current.value ||
      command.operation === "next" ||
      command.operation === "play"
    ) {
      current.value = index;
      player.src = list[index].url;
    }
    const n = ++job;
    on.value = true;
    paused.value = false;
    gain();
    try {
      await player.play();
      if (n === job) report("playing");
    } catch (err) {
      if (n !== job) return;
      paused.value = true;
      panel.value = true;
      const blocked = (err as Error).name === "NotAllowedError";
      report(blocked ? "blocked" : "error");
      notice.value = blocked
        ? "浏览器需要你点一下音箱的播放键。"
        : "音箱未能播放，请检查文件或选择另一首。";
    }
  }
  player.onended = () => {
    if (on.value) void run({ operation: "next" });
  };
  function playGenerated(id: number, chatPath: string) {
    const url = chatPath + "/audio/" + id;
    let i = tracks.value.findIndex((track) => track.url === url);
    if (i === -1) i = tracks.value.push({ title: "原创配乐 · " + id, url }) - 1;
    current.value = i;
    return run({ operation: "play" });
  }
  async function add(event: Event) {
    const input = event.target as HTMLInputElement,
      files = Array.from(input.files ?? []);
    input.value = "";
    return uploadFiles(files);
  }
  async function uploadFiles(files: File[]) {
    if (uploading.value || !files.length) return;
    uploading.value = true;
    notice.value = "";
    let first = true;
    const errors: string[] = [];
    try {
      for (const file of files) {
        if (disposed) return;
        try {
          if (file.size > 48 * 1024 * 1024) throw Error("单首最多 48 MB");
          const title = file.name.replace(/\.[^.]+$/, "");
          const r = await fetch(
            libraryPath + "?title=" + encodeURIComponent(title),
            { method: "POST", body: file },
          );
          const data = await r.json();
          if (!r.ok) throw Error(data.error || "上传失败");
          if (disposed) return;
          const index = register(data);
          if (first) {
            first = false;
            current.value = index;
            void run({ operation: "play" });
          }
        } catch (e) {
          errors.push(file.name + " · " + (e as Error).message);
        }
      }
      if (errors.length) notice.value = errors.join("；");
    } finally {
      uploading.value = false;
    }
  }
  function select(event: Event) {
    current.value = Number((event.target as HTMLSelectElement).value);
    void run({ operation: "play" });
  }
  onBeforeUnmount(() => {
    disposed = true;
    player.onended = null;
    close();
  });
  return {
    player,
    panel,
    volume,
    on,
    paused,
    current,
    tracks,
    add,
    uploadFiles,
    loadLibrary,
    uploading,
    playGenerated,
    run,
    select,
    state,
    close,
  };
}
