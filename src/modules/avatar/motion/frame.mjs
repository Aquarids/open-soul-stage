export function frameClock(gl, advance) {
  let time = 0;
  return (ticker) => {
    if (gl.isContextLost()) return;
    gl.clearColor(0, 0, 0, 0);
    const delta = Math.max(0, Math.min(ticker.deltaMS, 50));
    time += delta;
    advance(delta, time);
  };
}

export function headTracking() {
  let previous;
  return (pose, ms, automatic) => {
    if (previous && automatic) {
      const weight = -Math.expm1(-Math.max(0, ms - previous.ms) / 45);
      for (const axis of ["yaw", "pitch", "roll"])
        pose[axis] = previous[axis] + (pose[axis] - previous[axis]) * weight;
    }
    const chase =
      previous && automatic
        ? -Math.expm1(-Math.max(0, ms - previous.ms) / 185)
        : 1;
    pose.chestYaw = (previous?.chestYaw ?? 0) * (1 - chase) + pose.yaw * chase;
    pose.chestPitch =
      (previous?.chestPitch ?? 0) * (1 - chase) + pose.pitch * chase;
    previous = {
      ms,
      yaw: pose.yaw,
      pitch: pose.pitch,
      roll: pose.roll,
      chestYaw: pose.chestYaw,
      chestPitch: pose.chestPitch,
    };
  };
}

export function bindStageViewport(internal) {
  const draw = internal.draw;
  internal.draw = function (gl) {
    if (this.boundFramebuffer == null) {
      this.viewport[2] = gl.drawingBufferWidth;
      this.viewport[3] = gl.drawingBufferHeight;
    }
    return draw.call(this, gl);
  };
  return () => {
    internal.draw = draw;
  };
}
