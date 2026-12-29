export function frameClock(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  advance: (deltaMS: number, timeMS: number) => void,
): (ticker: { deltaMS: number }) => void;
export function headTracking(): (
  pose: { yaw: number; pitch: number; roll: number },
  ms: number,
  automatic: boolean,
) => void;
export function bindStageViewport(internal: {
  viewport: number[];
  draw(gl: WebGLRenderingContext): void;
}): () => void;
