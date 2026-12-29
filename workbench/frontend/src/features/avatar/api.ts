export type Model = {
  version: string;
  entry: string;
  route: string;
  annotated?: number;
  poses?: number;
  mouths?: number;
  face?: number;
};
export type Revision = {
  id: number;
  brief: string;
  note: string;
  review?: string;
  design: string;
  approved: number;
  hasSource: number;
  hasMaterials?: number;
  rawUpload: number;
};
export type Workspace = {
  panel: "reference" | "build" | "live";
  selected: number | null;
  modelRef: number | null;
  failure: string;
};
export type Summary = Pick<Workspace, "panel" | "selected" | "modelRef"> & {
  running?: string;
  failed?: number;
  version?: string;
  confirmed?: boolean;
};
export type Repair = {
  revision: number;
  used: number;
  budget: number;
  kind: string;
};
export type Stage = {
  initialization?: { avatar: string; appearance: string };
  feedback?: {
    id: number;
    revision: number;
    role: "user" | "assistant";
    content: string;
  }[];
  repair: Repair | null;
  repairLimit: number;
  workspace: Workspace | null;
  model: Model | null;
  revisions: Revision[];
  running: string;
  configured: Record<string, boolean>;
};
export const endpoint = (id: string) => "/api/avatars/" + id;
export function outfitPath(
  id: string,
  outfit?: { id: string; entry: string } | null,
) {
  return outfit
    ? "/api/profiles/" +
        id +
        "/studio/" +
        outfit.id +
        "/files/" +
        encodeURIComponent(outfit.entry)
    : "";
}
export function modelPath(id: string, model: Model) {
  return (
    endpoint(id) +
    "/models/" +
    model.version +
    "/" +
    encodeURIComponent(model.entry)
  );
}
export async function stage(
  id: string,
  action = "",
  body?: File | Record<string, unknown>,
): Promise<Stage> {
  const res = await fetch(
    endpoint(id) + (action ? "/" + action : ""),
    body
      ? {
          method: "POST",
          headers: {
            "Content-Type":
              body instanceof File ? "application/zip" : "application/json",
          },
          body: body instanceof File ? body : JSON.stringify(body),
        }
      : {},
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "无法读取形象。");
  return result;
}

export const phases: Record<string, string> = {
  voice: "正在准备试听",
  generate: "正在准备参考图",
  design: "正在根据档案设计外貌",
  drawing: "正在绘制参考图",
  edit: "正在修改参考图",
  review: "正在检查画面",
  import: "正在校验模型包",
  approve: "正在确认参考图",
  build: "正在准备建模",
  body: "正在定位全身关节和部件",
  face: "正在精细定位五官",
  handDirection: "正在核对手心、手背和拇指方向",
  repairHand: "正在修正手势贴图",
  layers: "正在补全遮挡的头发和衣物",
  poses: "正在检查六个动作",
  feedback: "正在理解你的修改意见",
  rearHair: "正在绘制独立后发",
  faceParts: "正在绘制独立五官和前发",
  mouth: "正在按立绘生成四种嘴型",
  rebind: "正在读取已有部件",
  rigging: "正在分层、补面和绑定动作",
  validating: "正在校验模型资源",
  saving: "正在保存模型",
};
export async function overview(): Promise<Record<string, Summary>> {
  const res = await fetch("/api/avatars", {
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error("形象状态读取失败");
  return res.json();
}
