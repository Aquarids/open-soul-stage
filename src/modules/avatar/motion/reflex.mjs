export function reflexPose(reaction, age, releaseAge = Infinity) {
  const out = {
    pitch: 0,
    yaw: 0,
    roll: 0,
    gaze: 0,
    smile: 0,
    scowl: 0,
    frown: 0,
    open: 0,
    left: 1,
    right: 1,
  };
  if (!reaction || age < 0 || age > 3) return out;
  const ease = (x) => Math.max(0, Math.min(1, x));
  const fade = Number.isFinite(releaseAge) ? ease(1 - releaseAge / 0.16) : 1;
  if (!fade) return out;
  const power = fade * reaction.strength;
  const pulse = Math.sin(Math.PI * ease(age / 0.85)) * power;
  const hold = ease(age / 0.15) * ease((2.5 - age) / 0.8) * power;
  switch (reaction.gesture) {
    case "nod":
      out.pitch = -0.55 * pulse;
      break;
    case "tilt":
      out.roll = 0.94 * hold;
      break;
    case "recoil":
      out.pitch = 0.64 * pulse;
      out.roll = -0.4 * pulse;
      break;
    case "avert":
      out.yaw = -0.38 * hold;
      out.gaze = -0.48 * hold;
      break;
    case "shake":
      out.yaw = 0.42 * pulse * Math.sin(age * 13);
      break;
  }
  switch (reaction.face) {
    case "angry":
    case "sad":
      out.scowl = (reaction.face === "angry" ? 1 : -1) * hold;
      out.frown = Math.min(1, hold * 1.6);
      out.left = out.right = 1 - 0.26 * hold;
      out.pitch -= 0.32 * hold;
      if (reaction.face === "sad") out.roll += 0.42 * hold;
      break;
    case "laugh":
      out.smile = hold;
      out.open = 0.76 * pulse;
      out.left = out.right = 1 - Math.min(1, pulse * 1.45);
      out.pitch += 0.36 * pulse;
      break;
    case "surprised":
      out.open = 0.64 * pulse;
      out.pitch += 0.45 * pulse;
      break;
    case "happy":
    case "smile":
      out.smile = hold;
      break;
    case "blink":
      out.left = out.right =
        1 - Math.sin(Math.PI * ease(age / 0.23)) * Math.min(1, 2 * power);
      break;
    case "wink":
      out.left = 1 - Math.min(1, 2 * pulse);
      break;
    case "squint":
      out.left = out.right = 1 - 0.54 * hold;
      break;
  }
  return out;
}
