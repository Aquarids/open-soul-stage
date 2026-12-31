import { modelEndpoint, upstreamError } from "./endpoint.mjs";
import { readFileSync } from "node:fs";
import { createLLM } from "./llm.mjs";
export function checkedImage(data) {
  const m = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(data);
  if (!m || m[2].length > 22_400_000) throw Error("image");
  const b = Buffer.from(m[2], "base64");
  const valid =
    m[1] === "png"
      ? b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
        b.subarray(-8, -4).toString() === "IEND"
      : m[1] === "jpeg"
        ? b[0] === 255 && b[1] === 216 && b.at(-2) === 255 && b.at(-1) === 217
        : b.toString("ascii", 0, 4) === "RIFF" &&
          b.toString("ascii", 8, 12) === "WEBP";
  if (!valid || b.length < 48) throw Error("image");
  return { bytes: b, type: "image/" + m[1] };
}
export function imageClient(config, probe = false, background = "transparent") {
  return async (prompt, ref) => {
    const fields = {
      model: config.model,
      prompt,
      n: 1,
      size: config.size || "1024x1536",
    };
    if (!probe)
      Object.assign(fields, {
        background,
        output_format: "png",
      });
    if (probe && /^gpt-image-/i.test(config.model)) fields.quality = "low";
    const headers = config.key ? { Authorization: "Bearer " + config.key } : {};
    let body;
    if (ref) {
      body = new FormData();
      for (const [k, v] of Object.entries(fields)) body.set(k, String(v));
      for (const data of Array.isArray(ref) ? ref : [ref]) {
        const { bytes, type } = checkedImage(data);
        body.append(
          Array.isArray(ref) ? "image[]" : "image",
          new Blob([bytes], { type }),
          "reference." + type.split("/")[1],
        );
      }
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(fields);
    }
    const res = await fetch(
      modelEndpoint(config.url, ref ? "images/edits" : "images/generations"),
      {
        method: "POST",
        redirect: "error",
        headers,
        body,
        signal: AbortSignal.timeout(config.timeout * 1000),
      },
    );
    if (!res.ok) throw await upstreamError(res);
    const result = await res.json();
    const encoded = result.data?.[0]?.b64_json;
    if (typeof encoded !== "string")
      throw Object.assign(Error("format"), { format: true });
    const mime = encoded.startsWith("/9j/")
      ? "jpeg"
      : encoded.startsWith("UklG")
        ? "webp"
        : "png";
    const data = "data:image/" + mime + ";base64," + encoded;
    checkedImage(data);
    return data;
  };
}
export function inspect(client, text, image, task) {
  const messages = [
    {
      role: "user",
      content: [
        { type: "text", text },
        { type: "image_url", image_url: { url: image } },
      ],
    },
  ];
  return task ? client.submit(task, messages) : client.complete(messages);
}
export async function testCapability(slot, config) {
  if (slot === "image") {
    await imageClient({ ...config, size: "1024x1024" }, true)("Blue dot.");
    return;
  }
  const limit =
    config.provider === "deepseek" && config.thinking !== false ? 1024 : 64;
  const client = createLLM({
    ...config,
    maxTokens: Math.min(config.maxTokens ?? limit, limit),
  });
  const probe = async (content) => {
    const result = await client.submit("check_connection", [
      { role: "user", content },
    ]);
    if (result.ok !== true) throw Error("工具调用测试未通过");
  };
  if (slot === "vision") {
    const png = readFileSync(new URL("./probes/check.png", import.meta.url));
    await probe([
      {
        type: "text",
        text: "Call check_connection with ok=true if the image is visible.",
      },
      {
        type: "image_url",
        image_url: {
          url: "data:image/png;base64," + png.toString("base64"),
          detail: "low",
        },
      },
    ]);
    return;
  }
  if (slot === "audio" || slot === "video") {
    const audio = slot === "audio";
    const data = readFileSync(
      new URL(
        audio ? "./probes/check.wav" : "./probes/check.mp4",
        import.meta.url,
      ),
    ).toString("base64");
    const part = audio
      ? { type: "input_audio", input_audio: { data, format: "wav" } }
      : {
          type: "video_url",
          video_url: { url: "data:video/mp4;base64," + data },
        };
    await client.complete([
      {
        role: "user",
        content: [
          part,
          {
            type: "text",
            text: audio
              ? "Sound? One word."
              : "Read 0–1s at 1 fps. Color? One word.",
          },
        ],
      },
    ]);
    return;
  }
  await probe("Call check_connection with ok=true.");
}
