import { modelEndpoint, upstreamError } from "../models/endpoint.mjs";
import { referenceRequest } from "./fish.mjs";
export function speechClient(config, selection = {}) {
  return async (text, signal) => {
    const fish = config.provider === "fish";
    const reference = fish && selection.audio;
    const instructions = [
      config.instructions,
      /tts-1/i.test(config.model) ||
      (config.provider === "compatible" &&
        !config.model.includes("gpt-4o-mini-tts"))
        ? ""
        : selection.instruction,
    ]
      .filter(Boolean)
      .join(" ");
    const route = fish
      ? new URL(config.url).pathname.endsWith("/v1")
        ? "tts"
        : "v1/tts"
      : "audio/speech";
    const response = await fetch(modelEndpoint(config.url, route), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.any([
        AbortSignal.timeout(config.timeout * 1000),
        ...(signal ? [signal] : []),
      ]),
      headers: {
        "Content-Type": reference ? "application/msgpack" : "application/json",
        ...(config.key ? { Authorization: "Bearer " + config.key } : {}),
        ...(fish ? { model: config.model } : {}),
      },
      body: reference
        ? referenceRequest(text, selection)
        : JSON.stringify(
            fish
              ? { text, format: "wav" }
              : {
                  model: config.model,
                  input: text,
                  voice: selection.voice ?? "alloy",
                  response_format: config.audioFormat,
                  ...(instructions ? { instructions } : {}),
                },
          ),
    });
    if (!response.ok) throw await upstreamError(response);
    const chunks = [];
    let size = 0;
    for await (const part of response.body) {
      if ((size += part.length) > 32 * 1024 * 1024) throw Error("audio size");
      chunks.push(part);
    }
    const bytes = Buffer.concat(chunks);
    const wav =
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WAVE" &&
      bytes.includes(Buffer.from("data"));
    const mp3 =
      bytes.toString("ascii", 0, 3) === "ID3" ||
      (bytes[0] === 255 && (bytes[1] & 224) === 224);
    if (bytes.length <= 44 || (!wav && !mp3)) throw Error("invalid speech");
    return { bytes, mime: wav ? "audio/wav" : "audio/mpeg" };
  };
}
