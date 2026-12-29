import { modelEndpoint, upstreamError } from "../models/endpoint.mjs";
export const musicDefaults = {
  provider: "elevenlabs",
  model: "music_v2_5",
  url: "https://api.elevenlabs.io/v1",
  timeout: 240,
  seconds: 20,
  protocol: "music",
};
export function musicRequest(config, request) {
  const model_id = config.model;
  if (request.kind === "instrumental") {
    return {
      model_id,
      prompt: request.prompt,
      force_instrumental: true,
      music_length_ms: config.seconds * 1000,
    };
  }
  if (request.kind !== "song") throw Error("invalid music request");
  const style =
    request.style === "bright"
      ? "playful, upbeat"
      : request.style === "gentle"
        ? "intimate lullaby"
        : "warm acoustic pop";
  return {
    model_id,
    composition_plan: {
      chunks: [
        {
          text: "[Verse]\n" + request.lyrics,
          duration_ms: config.seconds * 1000,
          positive_styles: [
            "Mandarin Chinese lyrics",
            request.vocal === "male"
              ? "male lead vocals"
              : "female lead vocals",
            style,
            "melodic singing",
            "clear pronunciation",
            "light accompaniment",
            "vocals from the start",
          ],
          negative_styles: [
            "spoken word",
            "recitation",
            "long instrumental intro",
          ],
        },
      ],
    },
  };
}
function isMP3(b) {
  let pos = 0;
  if (b.toString("ascii", 0, 3) === "ID3") {
    pos = 10;
    for (let j = 6; j < 10; j++) pos += (b[j] & 127) * 2 ** (7 * (9 - j));
  }
  for (let n = 0; n < 2; n++) {
    if (b[pos] !== 255 || (b[pos + 1] & 254) !== 250) return false;
    const bits = [
      0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
    ][b[pos + 2] >> 4];
    const hz = [44100, 48000, 32000][(b[pos + 2] >> 2) & 3];
    if (!bits || !hz) return false;
    pos += Math.floor((144000 * bits) / hz) + ((b[pos + 2] >> 1) & 1);
  }
  return pos <= b.length;
}
export function musicClient(config) {
  return async (request, signal) => {
    const url = new URL(modelEndpoint(config.url, "music"));
    url.searchParams.set("output_format", "mp3_44100_128");
    const res = await fetch(url.href, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "xi-api-key": config.key },
      body: JSON.stringify(musicRequest(config, request)),
      signal: AbortSignal.any([
        AbortSignal.timeout(config.timeout * 1000),
        ...(signal ? [signal] : []),
      ]),
    });
    if (!res.ok) throw await upstreamError(res);
    const chunks = [];
    let total = 0;
    for await (const part of res.body) {
      if ((total += part.length) > 24 * 1024 * 1024) throw Error("music size");
      chunks.push(part);
    }
    const bytes = Buffer.concat(chunks);
    if (!isMP3(bytes)) throw Error("invalid music");
    return { mime: "audio/mpeg", bytes };
  };
}
