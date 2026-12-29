export const str = { type: "string" },
  num = { type: "number" },
  bool = { type: "boolean" },
  int = { type: "integer" };
export const oneOf = (...values) => ({ type: "string", enum: values });
export const array = (items) => ({ type: "array", items });
export const obj = (properties = {}, required = []) => ({
  type: "object",
  properties,
  required,
});
export const fields = (keys, shape = str) =>
  Object.fromEntries(
    keys
      .split(" ")
      .filter(Boolean)
      .map((k) => [k, shape]),
  );
export function tool(name, description, properties, required = []) {
  return { name, description, parameters: obj(properties, required) };
}
export class ToolError extends Error {
  constructor(code, toolName) {
    super(code);
    this.name = "ToolError";
    this.reason = code;
    this.code = code;
    this.toolName = toolName;
  }
}
export function toolRequest(body, definitions, responses, auto = false) {
  if (!definitions.length) throw new ToolError("no_tools");
  body.tools = definitions.map((fn) =>
    responses
      ? { type: "function", ...fn, strict: false }
      : { type: "function", function: fn },
  );
  body.tool_choice = auto ? "auto" : "required";
}
const traces = new WeakMap();
export function receipt(call, result) {
  const trace = traces.get(call);
  const id = trace?.id ?? "call_" + crypto.randomUUID().replaceAll("-", "");
  return {
    role: "tool",
    call: {
      id,
      name: call.name,
      arguments: JSON.stringify(call.args),
      reasoning: trace?.reasoning,
    },
    content: JSON.stringify(result ?? null),
  };
}
export function exchanges({ call, content }, responses) {
  const { name, id, arguments: args, reasoning } = call;
  return responses
    ? [
        { type: "function_call", call_id: id, name, arguments: args },
        { type: "function_call_output", call_id: id, output: content },
      ]
    : [
        {
          role: "assistant",
          content: null,
          ...(reasoning ? { reasoning_content: reasoning } : {}),
          tool_calls: [
            { id, type: "function", function: { name, arguments: args } },
          ],
        },
        { role: "tool", tool_call_id: id, content },
      ];
}
export function readCalls(items, definitions, reasoning) {
  if (!Array.isArray(items) || !items.length)
    throw new ToolError("missing_tool_call");
  return items.map((item) => {
    const fn = item?.function ?? item;
    if (!fn) throw new ToolError("invalid_tool_arguments");
    const def = definitions.find((d) => d.name === fn.name);
    if (!def) throw new ToolError("unknown_skill");
    let args = fn.arguments;
    if (typeof args === "string") {
      try {
        args = JSON.parse(args);
      } catch {
        throw new ToolError("invalid_tool_arguments", fn.name);
      }
    }
    if (!args || Array.isArray(args) || typeof args !== "object")
      throw new ToolError("invalid_tool_arguments", fn.name);
    if (def.parameters.required.some((key) => !Object.hasOwn(args, key)))
      throw new ToolError("missing_tool_argument", fn.name);
    const result = { name: fn.name, args };
    traces.set(result, { id: item.call_id ?? item.id, reasoning });
    return result;
  });
}
export function eventCalls(stream, definitions) {
  const items = new Map();
  let completed = false,
    reasoning = "";
  for (const line of stream.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw) continue;
    if (raw === "[DONE]") {
      completed = true;
      continue;
    }
    const e = JSON.parse(raw);
    if (
      e.error ||
      ["error", "response.failed", "response.incomplete"].includes(e.type)
    )
      throw Error("incomplete response");
    const choice = e.choices?.[0];
    if (["length", "content_filter"].includes(choice?.finish_reason))
      throw Object.assign(Error("incomplete response"), {
        reason: choice.finish_reason === "length" ? "length" : "refusal",
      });
    if (choice?.delta?.reasoning_content)
      reasoning += choice.delta.reasoning_content;
    const k = e.output_index ?? 0;
    if (e.item?.type === "function_call") {
      items.set(k, {
        ...items.get(k),
        ...e.item,
        arguments: e.item.arguments || items.get(k)?.arguments || "",
      });
    } else if (e.type === "response.function_call_arguments.delta") {
      const call = items.get(k) ?? { name: e.name, arguments: "" };
      call.arguments += e.delta;
      items.set(k, call);
    } else if (e.type === "response.function_call_arguments.done") {
      items.set(k, {
        ...items.get(k),
        name: e.name ?? items.get(k)?.name,
        arguments: e.arguments,
      });
    } else if (e.type === "response.completed") {
      completed = true;
      const final = e.response?.output?.filter(
        (o) => o.type === "function_call",
      );
      if (final?.length) return readCalls(final, definitions);
    }
    for (const piece of e.choices?.[0]?.delta?.tool_calls ?? []) {
      const key = piece.index ?? 0,
        call = items.get(key) ?? { name: "", arguments: "" };
      call.id ??= piece.id;
      call.name += piece.function?.name ?? "";
      call.arguments += piece.function?.arguments ?? "";
      items.set(key, call);
    }
  }
  if (!completed) throw Error("incomplete response");
  return readCalls([...items.values()], definitions, reasoning);
}
