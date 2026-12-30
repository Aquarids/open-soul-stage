import * as T from "three";

export type FireworkShow = {
  period: number;
  palette: string[];
  shells: [
    number,
    number,
    number,
    number,
    number,
    number,
    "peony" | "ring" | "willow",
  ][];
};

export function fireworks(scene: T.Scene) {
  const capacity = 24000;
  const positions = new Float32Array(capacity * 3);
  const tint = new Float32Array(capacity * 4);
  const radius = new Float32Array(capacity);
  const geometry = new T.BufferGeometry();
  const dynamic = (v: Float32Array, n: number) =>
    new T.BufferAttribute(v, n).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position", dynamic(positions, 3));
  geometry.setAttribute("spark", dynamic(tint, 4));
  geometry.setAttribute("diameter", dynamic(radius, 1));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `attribute vec4 spark;
      attribute float diameter;
      varying vec4 glow;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(diameter*10./max(.1,-p.z),1.,200.);
        glow=spark;
      }`,
    fragmentShader: `varying vec4 glow;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float d=dot(p,p);
        if(d>1.)discard;
        float f=exp(-5.*d)*.5+exp(-26.*d);
        gl_FragColor=vec4(glow.rgb,f*glow.a);
      }`,
  });
  const cloud = new T.Points(geometry, material);
  cloud.frustumCulled = false;
  cloud.visible = false;
  cloud.renderOrder = 2;
  scene.add(cloud);
  let count = 0,
    last = "",
    colors: T.Color[] = [];
  const gold = new T.Color("#ffd693").convertLinearToSRGB();
  const white = new T.Color("#fff7e5").convertLinearToSRGB();
  function add(
    x: number,
    y: number,
    z: number,
    c: T.Color,
    d: number,
    b: number,
  ) {
    if (count >= capacity || b <= 0 || y < 0) return;
    const k = count * 3,
      j = count * 4;
    positions[k] = x;
    positions[k + 1] = y;
    positions[k + 2] = z;
    tint[j] = c.r;
    tint[j + 1] = c.g;
    tint[j + 2] = c.b;
    tint[j + 3] = b;
    radius[count++] = d;
  }
  const hash = (i: number) => {
    const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  return (show?: FireworkShow, elapsed = 0, ox = 0, oz = 0) => {
    cloud.visible = !!show;
    if (!show) return;
    const key = show.palette.join();
    if (key !== last) {
      last = key;
      colors = show.palette.map((c) => new T.Color(c).convertLinearToSRGB());
    }
    cloud.position.set(ox, 0, oz);
    count = 0;
    for (const [offset, x, y, z, r, index, shape] of show.shells) {
      if (elapsed < offset) continue;
      const t = (elapsed - offset) % show.period;
      const hue = colors[index];
      const lift = 0.59 + 0.045 * y;
      if (t < lift + 0.35) {
        for (let k = 0; k < 45; k++) {
          const u = (t - 0.009 * k) / lift;
          if (u < 0 || u > 1) continue;
          add(
            x * 0.87 + x * 0.13 * u + 0.014 * Math.sin(13 * u),
            0.09 + (y - 0.09) * u * (1.28 - 0.28 * u),
            z,
            k < 4 ? white : gold,
            k < 2 ? 13 : 5.1,
            (1 - k / 45) ** 1.7,
          );
        }
      }
      const dt = t - lift,
        willow = shape === "willow",
        ring = shape === "ring";
      const span = willow ? 3.7 : 2.48;
      if (dt < 0 || dt > span) continue;
      add(x, y, z, hue, 138, 0.68 * Math.exp(-6 * dt));
      add(x, y, z, white, 50, 1.3 * Math.exp(-12 * dt));
      const total = ring ? 103 : willow ? 154 : 185;
      const trails = willow ? 22 : 16;
      for (let i = 0; i < total; i++) {
        const a = ring ? (i / total) * Math.PI * 2 : i * 2.39996323;
        const up = ring ? Math.sin(a) : 1 - (2 * (i + 0.5)) / total;
        const horizontal = ring ? 1 : Math.sqrt(1 - up * up);
        const depth = ring ? Math.cos(a) * 0.25 : horizontal * Math.sin(a);
        const seed = i + index * 143 + offset * 15;
        const power =
          r * (ring ? 0.95 + 0.05 * hash(seed) : 0.74 + 0.33 * hash(seed));
        const c = willow ? gold : i % 9 === 0 ? white : hue;
        const life = span * (0.72 + 0.28 * hash(seed + 15));
        if (dt > life) continue;
        const brightness =
          Math.min(1, (life - dt) * 1.72) *
          (0.82 + 0.18 * Math.sin(30 * dt + seed));
        for (let j = 0; j < trails; j++) {
          const f = j / trails;
          const age = dt - (willow ? 0.032 : 0.011) * j * Math.min(1, dt * 2.6);
          if (age < 0) break;
          const scale = power * (1 - Math.exp(-(willow ? 1.48 : 2.28) * age));
          const sx = x + horizontal * Math.cos(a) * scale + 0.075 * age * age;
          const sy = y + up * scale - (willow ? 0.31 : 0.215) * age * age;
          add(
            sx,
            sy,
            z + depth * scale,
            c,
            j === 0 ? 11 : 6.5,
            (j === 0 ? 1.5 : 0.86) * (1 - f) ** 1.5 * brightness,
          );
          if (j === 0 && i % 2 === 0)
            add(sx, sy, z + depth * scale, hue, 29, 0.25 * brightness);
        }
      }
    }
    geometry.setDrawRange(0, count);
    for (const attribute of Object.values(geometry.attributes))
      attribute.needsUpdate = true;
  };
}
