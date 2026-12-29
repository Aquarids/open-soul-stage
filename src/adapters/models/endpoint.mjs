export function modelEndpoint(
  base,
  path,
  gateway = process.env.SOULSTAGE_HOST_GATEWAY,
) {
  const url = new URL(base);
  if (
    gateway &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname.toLowerCase())
  )
    url.hostname = gateway;
  url.pathname = url.pathname.replace(/\/+$/, "") + "/" + path;
  return url.href;
}
export function probeFailure(slot, config, error) {
  const phase =
    error.operation ||
    {
      image: "生成图片",
      vision: "视觉检查",
      audio: "音频输入",
      speech: "配音",
      music: "配乐与歌声",
      video: "视频输入",
    }[slot] ||
    "文本对话";
  const status = error.status;
  const code = error.cause?.code || error.cause?.errors?.[0]?.code;
  const host = new URL(modelEndpoint(config.url, "")).host;
  const reason = () => {
    if (error.message === "invalid music")
      return "服务没有返回可播放的 MP3 音频。";
    if (slot === "music" && [400, 422].includes(status))
      return "请核对音乐模型 ID 和配乐接口参数。";
    if (error.message === "bad video id")
      return "服务没有返回有效的 file_id，请确认支持 MP4 文件上传。";
    if (error.message === "missing video receipt")
      return "未收到 video_read_call 读取回执，请确认代理已开启服务端视频读取。";
    if (error.operation === "上传视频" && [404, 405, 422].includes(status))
      return "请检查 /files 上传接口和代理的视频读取开关。";
    if (error.operation === "读取视频画面" && [400, 422].includes(status))
      return "请检查所选模型和账号是否支持 video_read。";
    if (error.reason === "audio")
      return "当前模型或接口不支持 input_audio，请选择支持音频的模型。";
    if (error.reason === "no_upstream")
      return "代理没有可用的上游凭据。请检查对应模型的账号登录状态和路由。";
    if (error.reason === "model")
      return "当前上游未找到该模型或账号不支持该模型，请检查模型 ID 和可用账号。";
    if (error.reason === "auth") return "鉴权失败，请核对密钥或上游账号。";
    if (error.reason === "quota") return "服务额度不足。";
    if (error.reason === "parameter")
      return "上游不支持某项参数。请核对接口协议、思考强度和温度。";
    if (error.message === "incomplete response")
      return "上游未完成回复，请检查输出上限和服务状态。";
    if (error.message === "model list")
      return "服务未返回可用的模型列表，请手动填写模型 ID。";

    if (code === "ECONNREFUSED")
      return host + " 拒绝连接，请检查服务是否启动及端口映射。";
    if (["ENOTFOUND", "EAI_AGAIN"].includes(code))
      return "无法解析 " + host + "，请检查主机名和容器网络。";
    if (
      error.name === "TimeoutError" ||
      ["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"].includes(code)
    )
      return "请求超时，请检查地址或增加超时时间。";
    if (code?.includes("CERT") || code?.includes("TLS"))
      return "TLS 证书校验失败，请检查 HTTPS 证书。";
    if (status === 401 || status === 403)
      return "鉴权失败，请核对 API Key 和模型权限。";
    if (status === 404)
      return "找不到接口或模型，请检查 Base URL 的版本前缀及模型 ID。";
    if (status === 429) return "服务限流或额度不足。";
    if (status === 400 || status === 422)
      return "请求参数不兼容，请检查模型 ID、思考模式及输入格式。";
    if (status) return "上游服务请求失败。";
    if (error.format) return "图像接口需要返回 data[0].b64_json。";
    if (error.message === "invalid speech")
      return "接口未返回有效的 WAV 或 MP3 音频。";
    if (error.message === "image")
      return "返回的图片无法解码，请检查格式与大小。";
    if (error instanceof SyntaxError)
      return "服务没有返回 JSON，请检查 Base URL 是否为 API 地址。";
    if (error.name === "ToolError")
      return "没有收到有效工具调用，请确认模型和网关支持原生工具调用。";
    if (error.message === "empty response")
      return "服务返回了空内容，请检查模型和输出长度。";
    return "无法获得有效回复，请检查服务地址和模型配置。";
  };
  return (
    phase + "失败" + (status ? "（HTTP " + status + "）" : "") + "：" + reason()
  );
}

export function classifyFailure(payload) {
  const detail = JSON.stringify(payload ?? {}).toLowerCase();
  if (/auth_unavailable|no auth available|no available credential/.test(detail))
    return "no_upstream";
  if (
    /model_not_found|model is not supported|unsupported_model|model_not_supported/.test(
      detail,
    )
  )
    return "model";
  if (/input_audio|audio input/.test(detail)) return "audio";
  if (/unsupported_parameter|unsupported_value/.test(detail))
    return "parameter";
  if (/invalid_api_key|authentication_error/.test(detail)) return "auth";
  if (/context_length_exceeded|maximum context length/.test(detail))
    return "context";
  if (/insufficient_quota/.test(detail)) return "quota";
  return "unknown";
}
export async function upstreamError(response) {
  const payload = await response.json().catch(() => null);
  return Object.assign(Error("upstream request failed"), {
    status: response.status,
    retryAfter:
      Math.max(0, Number(response.headers?.get("retry-after")) || 0) * 1000,
    reason: classifyFailure(payload),
  });
}
export async function getModels(config) {
  const response = await fetch(modelEndpoint(config.url, "models"), {
    headers: config.key ? { Authorization: "Bearer " + config.key } : {},
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw await upstreamError(response);
  const { data } = await response.json();
  if (!Array.isArray(data)) throw Error("model list");
  return [
    ...new Set(
      data
        .map((item) => item?.id)
        .filter((id) => typeof id === "string" && id && id.length <= 256),
    ),
  ].sort();
}
