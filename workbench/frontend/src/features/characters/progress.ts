export type Progress = { phase: string; mood?: string; bubble?: string };
export async function readTurn<T, E = never>(
  response: Response,
  update: (event: Progress) => void,
  emit?: (event: E) => void,
): Promise<T> {
  if (!response.ok) throw Error("chat unavailable");
  if (!response.headers.get("content-type")?.includes("application/x-ndjson"))
    return response.json();
  const reader = response.body!.getReader(),
    decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      if (done && pending) lines.push(pending);
      for (const line of lines) {
        if (!line.trim()) continue;
        const data = JSON.parse(line);
        if (data.type === "result") return data.turn;
        if (data.type === "error") throw Error("turn failed");
        if (data.type === "progress")
          update({ phase: data.phase, mood: data.mood, bubble: data.bubble });
        else emit?.(data);
      }
      if (done) throw Error("incomplete turn");
    }
  } finally {
    reader.releaseLock();
  }
}
