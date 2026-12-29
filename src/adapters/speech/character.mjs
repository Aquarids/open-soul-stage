import { modelEndpoint, upstreamError } from "../models/endpoint.mjs";
import { speechClient } from "./synthesize.mjs";

export const transcript =
  "你好呀，今天过得怎么样？我刚泡好茶，坐下来陪我聊一会儿吧。";
export function designFor(profile, take = 0) {
  const { gender, age } = profile.identity;
  const { description, speechStyle } = profile.personality;
  const traits = [speechStyle, description].join(" ");
  const warm = /温柔|沉稳|安静|柔和|慢|内向|低沉|冷静/.test(traits);
  const bright = /活泼|开朗|俏皮|元气|热情|爽朗|外向|轻快/.test(traits);
  const mature = parseInt(age, 10) >= 35;
  const voices =
    gender === "男" ? ["onyx", "echo", "alloy"] : ["shimmer", "nova", "alloy"];
  const index = warm || mature ? 0 : bright || parseInt(age, 10) < 24 ? 1 : 2;
  const tone = warm
    ? "温和沉静，语速舒缓"
    : bright
      ? "明亮活泼，节奏轻快"
      : "自然亲切，节奏从容";
  const delivery = /简短|少言|话少|简洁/.test(traits)
    ? "语气简洁，停顿干净"
    : /撒娇|可爱|软糯/.test(traits)
      ? "轻柔，有一点撒娇的尾音"
      : "像面对面闲聊，停顿自然";
  return {
    voice: voices[(index + take) % voices.length],
    instruction: `中文，${parseInt(age, 10)}岁${gender}声，${tone}，${delivery}。`,
  };
}
export async function previewVoice(config, profile, take) {
  const design = designFor(profile, take);
  if (config.provider !== "fish") {
    const audio = await speechClient(config, design)(transcript);
    return { ...audio, design };
  }
  const route = new URL(config.url).pathname.endsWith("/v1")
    ? "voice-design"
    : "v1/voice-design";
  const res = await fetch(modelEndpoint(config.url, route), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(config.timeout * 1000),
    headers: {
      "Content-Type": "application/json",
      model: "voice-design-1",
      ...(config.key ? { Authorization: "Bearer " + config.key } : {}),
    },
    body: JSON.stringify({
      instruction: design.instruction,
      reference_text: transcript,
      language: "zh",
      n: 1,
    }),
  });
  if (!res.ok) throw await upstreamError(res);
  const encoded = (await res.json()).candidates?.[0]?.audio_base64;
  if (typeof encoded !== "string" || encoded.length > 12 * 1024 * 1024)
    throw Error("invalid candidate");
  const bytes = Buffer.from(encoded, "base64");
  if (
    bytes.length <= 44 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WAVE" ||
    !bytes.includes(Buffer.from("data"))
  )
    throw Error("invalid wav");
  return { bytes, mime: "audio/wav", design: { transcript } };
}
