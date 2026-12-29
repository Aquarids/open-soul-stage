import { ref } from "vue";
import type {
  Profile,
  Initialization,
} from "../../../../../src/modules/initialization/profile";
export * from "../../../../../src/modules/initialization/profile";
const api = "/api/profiles";
export async function read(id: string): Promise<Profile | null> {
  const res = await fetch(api + "/" + encodeURIComponent(id), {
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw Error();
  return res.json();
}
export async function list(): Promise<Profile[]> {
  const res = await fetch(api, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw Error();
  return res.json();
}
export async function remove(id: string) {
  const res = await fetch(api + "/" + id, { method: "DELETE" });
  if (!res.ok) throw Error();
}
export async function save(p: Profile) {
  const res = await fetch(api + "/" + p.id, {
    method: "PUT",
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(p),
  });
  if (!res.ok) throw Error();
}
export const enabled = ref(false);
export const checked = ref(false);
export async function checkModel() {
  checked.value = false;
  try {
    const data = await (
      await fetch("/api/interview", { cache: "no-store" })
    ).json();
    enabled.value = data.enabled === true;
    return data.plan as Initialization | undefined;
  } catch {
    enabled.value = false;
  } finally {
    checked.value = true;
  }
}
