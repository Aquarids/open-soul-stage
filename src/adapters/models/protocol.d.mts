export type Protocol = "auto" | "responses" | "chat" | "images";
export function protocolOf(config: {
  protocol?: Protocol;
  provider: string;
  model: string;
}): Exclude<Protocol, "auto">;
