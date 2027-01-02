import { CanvasTexture, SRGBColorSpace } from "three";

/** A texture drawn by code, because the game has no image files for the match. */
export function paint(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export const font = (size: number, weight = 800) => `${weight} ${size}px system-ui, sans-serif`;

export const skins = ["#f3cfb0", "#e3b08a", "#c98d62", "#a56b43", "#7a4a2c", "#55331f"] as const;
