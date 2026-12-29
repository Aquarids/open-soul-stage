export const efforts: readonly ["low", "medium", "high", "xhigh", "max"];
type Settings = {
  provider: string;
  url: string;
  thinking: boolean | null;
  effort: (typeof efforts)[number];
  reasoningFormat: string;
};
export function resolveFormat(config: Settings): string;
export function reasoningParams(config: Settings): Record<string, unknown>;
