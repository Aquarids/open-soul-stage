import type { Texture } from "pixi.js";
import { premultiplyRGBA } from "../../../../../src/modules/avatar/motion/alpha.mjs";

export function prepareCubismTextures(
  model: { textures: Texture[] },
  pixi: Pick<typeof import("pixi.js"), "Texture" | "BufferImageSource">,
  extras: (HTMLCanvasElement | HTMLImageElement)[] = [],
) {
  const original = model.textures;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("Canvas unavailable");
  const copies: Texture[] = [];
  function release() {
    model.textures = original;
    for (const copy of copies) copy.destroy(true);
  }
  try {
    for (const texture of [
      ...original,
      ...extras.map((resource) => ({
        source: {
          resource,
          pixelWidth: resource.width,
          pixelHeight: resource.height,
        },
      })),
    ]) {
      const {
        resource,
        pixelWidth: width,
        pixelHeight: height,
      } = texture.source;
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(resource as CanvasImageSource, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height);
      const source = new pixi.BufferImageSource({
        width,
        height,
        resource: premultiplyRGBA(pixels.data),
        format: "rgba8unorm",
        alphaMode: "premultiplied-alpha",
        scaleMode: "linear",
      });
      copies.push(new pixi.Texture({ source }));
    }
    model.textures = copies;
    return release;
  } catch (e) {
    release();
    throw e;
  } finally {
    canvas.width = canvas.height = 0;
  }
}
