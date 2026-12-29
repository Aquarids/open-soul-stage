import {
  exchanges,
  toolRequest,
  readCalls,
  eventCalls,
  ToolError,
} from "./tools.mjs";
import { submission } from "./submissions.mjs";
import { readVideo, videoInput } from "./media.mjs";
import { modelEndpoint, upstreamError, classifyFailure } from "./endpoint.mjs";
import { reasoningParams } from "./reasoning.mjs";
import { protocolOf } from "./protocol.mjs";

function inputPart(part) {
  if (part.type === "text") return { type: "input_text", text: part.text };
  if (part.type === "image_url")
    return {
      type: "input_image",
      image_url: part.image_url.url,
      detail: part.image_url.detail || "high",
    };
  if (part.type === "input_audio") {
    if (
      !["wav", "mp3"].includes(part.input_audio?.format) ||
      !part.input_audio?.data
    )
      throw Error("invalid audio");
    return { type: "input_audio", input_audio: part.input_audio };
  }
  throw Error("unsupported input");
}

export function requestBody(config, messages) {
  const { provider, model, temperature, maxTokens } = config;
  const responses = protocolOf(config) === "responses";
  const body = { model, stream: false, ...reasoningParams(config) };
  if (responses) {
    body.store = false;
    const instructions = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n");
    if (instructions) body.instructions = instructions;
    body.input = messages
      .filter((m) => m.role !== "system")
      .flatMap(({ role, content, call }) =>
        role === "tool"
          ? exchanges({ call, content }, true)
          : {
              role,
              content: Array.isArray(content)
                ? content.map(inputPart)
                : role === "assistant"
                  ? content
                  : [{ type: "input_text", text: content }],
            },
      );
  } else
    body.messages = messages.flatMap((m) =>
      m.role === "tool" ? exchanges(m, false) : m,
    );
  if (temperature != null) body.temperature = temperature;
  if (maxTokens != null)
    body[
      responses
        ? "max_output_tokens"
        : provider === "openai"
          ? "max_completion_tokens"
          : "max_tokens"
    ] = maxTokens;
  return body;
}
export function extractResponse(result) {
  if (
    result?.error ||
    ["failed", "incomplete", "cancelled"].includes(result?.status)
  )
    throw Object.assign(Error("incomplete response"), {
      reason: classifyFailure(result?.error),
    });
  const chunks = result?.output
    ?.filter((item) => item.type === "message")
    .flatMap((item) => item.content || [])
    .filter(
      (part) => part.type === "output_text" && typeof part.text === "string",
    );
  return result?.output_text || chunks?.map((part) => part.text).join("") || "";
}
export function parseEvents(stream) {
  let text = "",
    finished = false;
  for (const line of stream.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw) continue;
    if (raw === "[DONE]") {
      finished = true;
      continue;
    }
    const e = JSON.parse(raw);
    if (
      e.type === "error" ||
      e.type === "response.failed" ||
      e.type === "response.incomplete" ||
      e.error
    )
      throw Object.assign(Error("incomplete response"), {
        reason: classifyFailure(e.error || e.response?.error),
      });
    if (e.type === "response.output_text.delta") text += e.delta;
    if (e.type === "response.completed") {
      finished = true;
      text = extractResponse(e.response) || text;
    }
  }
  if (!finished) throw Error("incomplete response");
  return text;
}
export function createLLM(config) {
  let auto = false;
  async function request(messages, signal, definitions) {
    const timeout = AbortSignal.timeout(config.timeout * 1000);
    const responses = protocolOf(config) === "responses";
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const video = responses ? videoInput(messages) : null;
    if (video) {
      if (definitions) throw new ToolError("unsupported_video_tools");
      const result = await readVideo(
        config,
        video.bytes,
        video.prompt,
        requestSignal,
      );
      const text = extractResponse(result);
      if (!text.trim()) throw Error("empty response");
      return text.trim();
    }
    const body = requestBody(config, messages);
    if (definitions) toolRequest(body, definitions, responses, auto);
    const response = await fetch(
      modelEndpoint(config.url, responses ? "responses" : "chat/completions"),
      {
        method: "POST",
        redirect: "error",
        signal: requestSignal,
        headers: {
          "Content-Type": "application/json",
          ...(config.key ? { Authorization: "Bearer " + config.key } : {}),
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      const err = await upstreamError(response);
      if (
        definitions &&
        !auto &&
        [400, 422].includes(err.status) &&
        ["parameter", "unknown"].includes(err.reason)
      ) {
        auto = true;
        return request(messages, requestSignal, definitions);
      }
      throw err;
    }
    let text;
    if (response.headers.get("content-type")?.includes("text/event-stream")) {
      const stream = await response.text();
      if (definitions) return eventCalls(stream, definitions);
      text = parseEvents(stream);
    } else {
      const result = await response.json();
      if (!responses && result?.error)
        throw Object.assign(Error("provider error"), {
          reason: classifyFailure(result.error),
        });
      const choice = result?.choices?.[0];
      if (
        !responses &&
        (choice?.finish_reason === "content_filter" || choice?.message?.refusal)
      )
        throw Object.assign(Error("refusal"), { reason: "refusal" });
      if (definitions && choice?.finish_reason === "length")
        throw Object.assign(Error("incomplete response"), { reason: "length" });
      if (definitions) {
        if (responses) extractResponse(result);
        return readCalls(
          responses
            ? result.output?.filter((o) => o.type === "function_call")
            : choice?.message?.tool_calls,
          definitions,
          choice?.message?.reasoning_content,
        );
      }
      text = responses
        ? extractResponse(result)
        : result?.choices?.[0]?.message?.content;
    }
    if (typeof text !== "string" || !text.trim()) throw Error("empty response");
    return text.trim();
  }
  return {
    complete: (messages, signal) => request(messages, signal),
    tools: (messages, definitions, signal) =>
      request(messages, signal, definitions),
    async submit(name, messages, signal) {
      const calls = await request(messages, signal, [submission(name)]);
      if (calls.length !== 1)
        throw new ToolError("unexpected_tool_count", name);
      return calls[0].args;
    },
  };
}
