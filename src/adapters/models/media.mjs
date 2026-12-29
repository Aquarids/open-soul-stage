import { modelEndpoint, upstreamError } from "./endpoint.mjs";
import { reasoningParams } from "./reasoning.mjs";

function fail(operation, e) {
  return Object.assign(new Error(e.message), {
    name: e.name,
    operation,
    status: e.status,
    reason: e.reason,
    cause: e.cause,
  });
}
export async function readVideo(config, bytes, prompt, signal) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 12 ||
    bytes.length > 32 * 1024 * 1024 ||
    bytes.toString("ascii", 4, 8) !== "ftyp"
  )
    throw Error("invalid mp4");
  const headers = config.key ? { Authorization: "Bearer " + config.key } : {};
  const upload = new FormData();
  upload.set("purpose", "user_data");
  upload.set("file", new Blob([bytes], { type: "video/mp4" }), "clip.mp4");
  let fileId;
  try {
    const r = await fetch(modelEndpoint(config.url, "files"), {
      method: "POST",
      body: upload,
      headers,
      redirect: "error",
      signal,
    });
    if (!r.ok) throw await upstreamError(r);
    fileId = (await r.json()).id;
    if (
      typeof fileId !== "string" ||
      !/^file-[a-zA-Z0-9_-]{1,155}$/.test(fileId)
    )
      throw Error("bad video id");
  } catch (e) {
    throw fail("上传视频", e);
  }
  try {
    const body = {
      model: config.model,
      stream: false,
      store: false,
      tools: [{ type: "video_read", execution: "server" }],
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_video_reference",
              file_id: fileId,
              execution: "server",
            },
            { type: "input_text", text: prompt },
          ],
        },
      ],
      ...reasoningParams(config),
    };
    if (config.maxTokens != null) body.max_output_tokens = config.maxTokens;
    const r = await fetch(modelEndpoint(config.url, "responses"), {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal,
    });
    if (!r.ok) throw await upstreamError(r);
    const result = await r.json();
    if (
      !result?.output?.some(
        (item) =>
          item.type === "video_read_call" && item.status === "completed",
      )
    )
      throw Error("missing video receipt");
    return result;
  } catch (e) {
    throw fail("读取视频画面", e);
  } finally {
    try {
      const cleanup = await fetch(
        modelEndpoint(config.url, "files/" + fileId),
        {
          method: "DELETE",
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!cleanup.ok) throw Error();
    } catch {
      console.warn(
        "Temporary video cleanup failed; check upstream file retention.",
      );
    }
  }
}
export function videoInput(messages) {
  const videos = messages.flatMap((m) =>
    Array.isArray(m.content)
      ? m.content.filter((p) => p.type === "video_url")
      : [],
  );
  if (!videos.length) return null;
  if (
    videos.length !== 1 ||
    messages.length !== 1 ||
    messages[0].role !== "user" ||
    messages[0].content.some((p) => !["video_url", "text"].includes(p.type))
  )
    throw Error("single video required");
  const url = videos[0].video_url?.url;
  const prefix = "data:video/mp4;base64,";
  if (
    typeof url !== "string" ||
    !url.startsWith(prefix) ||
    url.length > 45_000_000
  )
    throw Error("invalid mp4");
  const prompt = messages[0].content
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
  if (!prompt) throw Error("missing video prompt");
  return { bytes: Buffer.from(url.slice(prefix.length), "base64"), prompt };
}
