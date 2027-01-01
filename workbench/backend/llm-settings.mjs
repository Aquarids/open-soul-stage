import { requiredModels } from "../../src/modules/models/availability.mjs";
import { reflex as probeReflex } from "../../src/modules/behavior/reflex.mjs";
import {
  musicClient,
  musicDefaults,
} from "../../src/adapters/music/eleven.mjs";
import { previewVoice } from "../../src/adapters/speech/character.mjs";
import { speechClient } from "../../src/adapters/speech/synthesize.mjs";
import { searchWeb } from "../../src/skills/web_search/search.mjs";
import { protocolOf } from "../../src/adapters/models/protocol.mjs";
import {
  getModels,
  probeFailure,
} from "../../src/adapters/models/endpoint.mjs";
import { randomUUID } from "node:crypto";
import {
  imageClient,
  testCapability,
} from "../../src/adapters/models/images.mjs";
import {
  efforts,
  formats,
  reasoningParams,
} from "../../src/adapters/models/reasoning.mjs";
import { DatabaseSync } from "node:sqlite";
import { createLLM } from "../../src/adapters/models/llm.mjs";
import {
  deepSeekUrl,
  deepSeekModels,
  deepSeekEfforts,
} from "../../src/adapters/models/deepseek.mjs";

const reactionTokenBudget = 384;

function normalizeUrl(value) {
  const url = new URL(value);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error();
  return url.href
    .replace(/\/+$/, "")
    .replace(
      /\/(chat\/completions|responses|models|images\/(generations|edits))$/,
      "",
    );
}
function deepSeekConfig(input, slot) {
  const models = deepSeekModels(slot);
  const model = input.model ?? models[0].id;
  if (!models.some((m) => m.id === model)) throw Error("deepseek_model");
  return {
    ...input,
    model,
    url: deepSeekUrl,
    protocol: "chat",
    reasoningFormat: "deepseek",
    effort: deepSeekEfforts.includes(input.effort) ? input.effort : "high",
    temperature: null,
    maxTokens: null,
    timeout: 90,
  };
}
function parse(input, current, slot) {
  if (input.provider === "deepseek") input = deepSeekConfig(input, slot);
  if (slot === "music") {
    const { provider, model, seconds, timeout } = input;
    const url = normalizeUrl(input.url.trim()).replace(/\/music$/, "");
    if (
      provider !== "elevenlabs" ||
      !["music_v2_5", "music_v2"].includes(model) ||
      url.length > 2048 ||
      !Number.isInteger(seconds) ||
      seconds < 10 ||
      seconds > 60 ||
      !Number.isInteger(timeout) ||
      timeout < 5 ||
      timeout > 600
    )
      throw Error();
    if (input.keepKey && (provider !== current.provider || current.url !== url))
      throw Error();
    const key = input.keepKey === true ? current.key : input.key.trim();
    if (!/^[\x21-\x7e]{1,2048}$/.test(key)) throw Error();
    return { provider, protocol: "music", url, model, key, timeout, seconds };
  }
  const {
    provider,
    thinking = null,
    effort = "medium",
    reasoningFormat = "auto",
    temperature = null,
    maxTokens = null,
    timeout,
  } = input;
  if (
    !(
      slot === "speech"
        ? ["compatible", "openai", "fish"]
        : ["compatible", "openai", "deepseek", "dashscope"]
    ).includes(provider) ||
    ![true, false, null].includes(thinking) ||
    !efforts.includes(effort) ||
    !formats.includes(reasoningFormat) ||
    !(
      temperature === null ||
      (Number.isFinite(temperature) && temperature >= 0 && temperature <= 2)
    ) ||
    !(
      maxTokens === null ||
      (Number.isInteger(maxTokens) && maxTokens >= 1 && maxTokens <= 1000000)
    ) ||
    !Number.isInteger(timeout) ||
    timeout < 5 ||
    timeout > 600
  )
    throw Error();
  const protocol =
    slot === "speech"
      ? "speech"
      : slot === "image"
        ? "images"
        : (input.protocol ?? "auto");
  if (
    !["image", "speech"].includes(slot) &&
    !["auto", "chat", "responses"].includes(protocol)
  )
    throw Error();
  const size = input.size ?? "1024x1536";
  if (
    slot === "image" &&
    (!["auto", "1024x1024", "1024x1536", "1536x1024"].includes(size) ||
      !["openai", "compatible"].includes(provider))
  )
    throw Error();
  const model = input.model.trim(),
    url = normalizeUrl(input.url.trim()).replace(
      slot === "speech" ? /\/(audio\/speech|tts)$/ : /$/,
      "",
    );
  if (!model || model.length > 256 || url.length > 2048) throw Error();
  const keep = input.keepKey === true;
  if (keep && (current.provider !== provider || current.url !== url))
    throw Error();
  const key = keep ? current.key : input.key.trim();
  if (provider === "deepseek" && !key) throw Error("deepseek_key");
  if (!/^[\x21-\x7e]*$/.test(key)) throw Error();
  if (slot === "speech") {
    const instructions = input.instructions?.trim() || "",
      audioFormat = input.audioFormat ?? "wav";
    if (instructions.length > 500 || !["mp3", "wav"].includes(audioFormat))
      throw Error();
    return {
      protocol,
      provider,
      url,
      model,
      key,
      timeout,
      instructions,
      audioFormat,
    };
  }
  return {
    ...(slot === "image" ? { size } : {}),
    protocol,
    provider,
    url,
    model,
    key,
    thinking: slot === "reflex" ? false : thinking,
    effort: slot === "reflex" ? "low" : effort,
    reasoningFormat,
    temperature,
    maxTokens: slot === "reflex" ? reactionTokenBudget : maxTokens,
    timeout,
  };
}
function visible({ key, ...fields }) {
  return {
    ...fields,
    hostGateway: process.env.SOULSTAGE_HOST_GATEWAY || "",
    hasKey: Boolean(key),
    enabled:
      !fields.disabled &&
      Boolean(
        fields.url && fields.model && (fields.protocol !== "music" || key),
      ),
  };
}
function copySettings(source, target, slot) {
  const { url, key, timeout } = source;
  if (slot === "music") return { ...target, url, key, timeout };
  const data = { ...source };
  if (data.provider === "deepseek" && ["vision", "sight"].includes(slot))
    data.model = deepSeekModels(slot)[0].id;
  if (slot === "image" || slot === "speech") {
    if (data.provider !== "openai") data.provider = "compatible";
    if (slot === "image") data.size = target.size;
    else {
      data.instructions = target.instructions;
      data.audioFormat = target.audioFormat;
    }
  }
  return parse(data, target, slot);
}
export function modelService(file, slot, env = {}, primary) {
  const path = "/api/llm/" + slot;
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS llm_settings (slot TEXT PRIMARY KEY, config TEXT NOT NULL)",
  );
  const saved = db
    .prepare("SELECT config FROM llm_settings WHERE slot=?")
    .get(slot);
  let current = saved
    ? JSON.parse(saved.config)
    : slot === "music"
      ? { ...musicDefaults, key: "" }
      : {
          provider: "compatible",
          url: env.SOULSTAGE_BASE_URL
            ? normalizeUrl(env.SOULSTAGE_BASE_URL)
            : "",
          model: env.SOULSTAGE_MODEL || "",
          key: env.SOULSTAGE_API_KEY || "",
          thinking: null,
          temperature: null,
          maxTokens: null,
          timeout: slot === "image" ? 300 : 90,
          ...(slot === "image" ? { size: "1024x1536" } : {}),
        };
  current = {
    ...(slot === "speech" ? { instructions: "", audioFormat: "wav" } : {}),
    effort: "medium",
    reasoningFormat: "auto",
    protocol: slot === "image" ? "images" : "auto",
    ...current,
  };
  if (slot === "speech") delete current.voice;
  if (current.provider === "deepseek") {
    if (![deepSeekUrl, deepSeekUrl + "/v1"].includes(current.url)) {
      current.provider = "compatible";
      if (current.reasoningFormat === "auto")
        current.reasoningFormat = "deepseek";
    } else {
      current.url = deepSeekUrl;
      if (
        ["deepseek-v4-flash", "deepseek-v4-flash-vision-exp"].includes(
          current.model,
        )
      )
        current.model = "deepseek-flash";
    }
  }
  const required = requiredModels.includes(slot);
  if (required) current.disabled = false;
  const disabled = () => current.disabled === true;
  function status() {
    const { provider, model, thinking, protocol, effort } = current;
    const configured = !!(
      current.url &&
      model &&
      (slot !== "music" || current.key)
    );
    return {
      required,
      configured,
      disabled: disabled(),
      available: configured && !disabled(),
      provider,
      model,
      thinking,
      protocol,
      effort,
    };
  }
  function expose() {
    return { ...visible(current), ...status() };
  }
  function persist(next) {
    if (
      slot === "soul" &&
      ["url", "model", "provider"].some((k) => next[k] !== current[k])
    )
      db.prepare(
        "DELETE FROM general_settings WHERE name='offlineModel'",
      ).run();
    db.prepare("INSERT OR REPLACE INTO llm_settings VALUES (?,?)").run(
      slot,
      JSON.stringify(next),
    );
    current = next;
  }
  let receipt = null;
  let draft = null;
  function guarded(target) {
    const snapshot = current;
    const wrap =
      (fn) =>
      async (...args) => {
        if (snapshot !== current || disabled())
          throw Error("模型已关闭或配置已更改");
        return fn(...args);
      };
    if (typeof target === "function") return wrap(target);
    return {
      complete: wrap(target.complete),
      tools: wrap(target.tools),
      submit: wrap(target.submit),
    };
  }
  function client(selection) {
    if (disabled()) return null;
    if (slot === "music")
      return current.key ? guarded(musicClient(current)) : null;
    return current.url && current.model
      ? slot === "speech"
        ? guarded(speechClient(current, selection))
        : slot === "image"
          ? guarded(imageClient(current))
          : guarded(createLLM(current))
      : null;
  }
  async function api(req, res, next) {
    const listing = req.url === path + "/models";
    const copying = primary && req.url === path + "/copy";
    if (!copying && !listing && ![path, path + "/test"].includes(req.url))
      return next();
    function send(code, obj) {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(obj));
    }
    if (listing && slot === "music") return send(404, {});
    const testing = req.url.endsWith("/test");
    if (req.method === "GET" && req.url === path) return send(200, expose());
    const toggle = req.method === "PATCH" && req.url === path;
    if (
      (!toggle &&
        req.method !== (testing || listing || copying ? "POST" : "PUT")) ||
      req.headers.origin !== "http://" + req.headers.host ||
      req.headers["content-type"] !== "application/json"
    )
      return send(403, {});
    let config, token;
    if (testing) receipt = null;
    try {
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        raw += part;
        if (raw.length > 16384) return send(413, {});
      }
      const input = JSON.parse(raw);
      if (toggle) {
        if (required || typeof input.disabled !== "boolean")
          return send(400, { error: "管理模型和对话模型均不可关闭。" });
        receipt = null;
        draft = null;
        persist({ ...current, disabled: input.disabled });
        return send(200, expose());
      }
      if (disabled()) return send(409, { error: "请先启用此模型。" });
      if (copying) {
        const source = primary();
        if (slot === "soul" && source.provider !== "deepseek")
          return send(409, { error: "管理模型未配置 DeepSeek。" });
        if (!source.url || !source.model)
          return send(409, { error: "请先配置同组的主要模型并保存。" });
        const settings = copySettings(source, current, slot);
        receipt = null;
        const copyToken = randomUUID();
        draft = { copyToken, settings };
        return send(200, { ...visible(settings), copyToken });
      }
      if (input.copyToken && input.copyToken !== draft?.copyToken)
        return send(409, { error: "复制的配置已失效，请重新复制主要模型。" });
      token = input.testToken;
      if (listing && input.provider === "deepseek")
        return send(200, { models: deepSeekModels(slot).map((m) => m.id) });
      config = parse(
        listing ? { ...input, model: "list" } : input,
        input.copyToken ? draft.settings : current,
        slot,
      );
    } catch (e) {
      if (e.message === "deepseek_model")
        return send(400, { error: "请选择当前功能支持的 DeepSeek 模型。" });
      if (e.message === "deepseek_key")
        return send(400, { error: "请填写 DeepSeek API Key。" });
      return send(400, {
        error:
          slot === "music"
            ? "请检查 ElevenLabs 地址、密钥、模型和时长，切换地址后需要重新填写密钥。"
            : slot === "speech"
              ? "请检查配音地址、模型 ID、音频格式和密钥。"
              : "请检查地址、模型 ID 和参数范围。更换服务时请重新填写密钥。",
      });
    }
    if (listing) {
      try {
        return send(200, { models: await getModels(config) });
      } catch (e) {
        e.operation = "获取模型列表";
        return send(502, { error: probeFailure(slot, config, e) });
      }
    }
    if (testing) {
      try {
        let sample;
        if (slot === "music") {
          const clip = await musicClient({ ...config, seconds: 3 })({
            kind: "instrumental",
            prompt: "Original soft solo piano, a brief warm cadence.",
          });
          sample = clip.bytes.toString("base64");
        } else if (slot === "speech") await speechClient(config)("你好");
        else if (slot === "reflex") {
          const response = await probeReflex(
            createLLM(config),
            "你好呀！",
            new AbortController().signal,
          );
          if (!response)
            return send(502, {
              error:
                "3.5 秒内没有收到有效的小动作与表情，请检查模型、协议或延迟。",
            });
        } else
          await testCapability(
            {
              evolution: "management",
              sight: "vision",
              hearing: "audio",
              watch: "video",
            }[slot] ?? slot,
            config,
          );
        receipt = {
          token: randomUUID(),
          config: JSON.stringify(config),
          expires: Date.now() + 900000,
        };
        return send(200, {
          ok: true,
          sample,
          sent: ["image", "speech", "music"].includes(slot)
            ? {}
            : reasoningParams(config),
          testToken: receipt.token,
          protocol:
            slot === "music"
              ? "music"
              : slot === "speech"
                ? "speech"
                : protocolOf(config),
          tested: slot,
        });
      } catch (e) {
        return send(502, { error: probeFailure(slot, config, e) });
      }
    }
    if (
      !receipt ||
      receipt.token !== token ||
      receipt.expires < Date.now() ||
      receipt.config !== JSON.stringify(config)
    )
      return send(409, { error: "请先测试当前配置，测试通过后再保存。" });
    receipt = null;
    try {
      persist(config);
      draft = null;
      return send(200, expose());
    } catch {
      return send(500, { error: "无法保存配置，请检查数据卷。" });
    }
  }
  return {
    ...(required && {
      secondary: (name, env = {}) =>
        modelService(file, name, env, () => current),
    }),
    status,
    disabled,
    layerClient: () =>
      !disabled() && slot === "image" && current.url && current.model
        ? guarded(
            imageClient(
              { ...current, size: "1536x1024" },
              false,
              "transparent",
            ),
          )
        : null,
    sceneClient: () =>
      !disabled() && slot === "image" && current.url && current.model
        ? guarded(
            imageClient({ ...current, size: "1536x1024" }, false, "opaque"),
          )
        : null,
    fastClient: () =>
      !disabled() && current.url && current.model
        ? guarded(
            createLLM({
              ...current,
              thinking: false,
              effort: "low",
              maxTokens: reactionTokenBudget,
              timeout: Math.min(4, current.timeout),
            }),
          )
        : null,
    client,
    ...(slot === "speech"
      ? {
          binding: () =>
            !disabled() && current.url && current.model
              ? JSON.stringify([
                  current.provider,
                  current.url,
                  current.model,
                  current.instructions,
                  current.audioFormat,
                ])
              : "",
          preview: (profile, take) => {
            if (!status().available) throw Error("配音模型不可用");
            return previewVoice(current, profile, take);
          },
        }
      : {}),
    api,
    search: (query, signal) => {
      if (!status().available) throw Error("管理模型不可用");
      return searchWeb(current, query, signal);
    },
  };
}
