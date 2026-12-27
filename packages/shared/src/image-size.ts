import type { ImageSettings } from './image-settings.ts';

/** How a picture of src width × height is sized for the settings: the output size, and the part of the source it is drawn from. */
export interface Fit {
  width: number;
  height: number;
  /** The rectangle of the source that fills the output (the whole source unless the picture is cropped). */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * The size rules of the settings (max: fit inside and never enlarge; scale: exactly that size; crop: fill that size and cut off
 * the rest), for engines that draw the picture themselves. ImageMagick follows the same rules with its own geometry.
 */
export function fitSize(srcWidth: number, srcHeight: number, settings: Pick<ImageSettings, 'width' | 'height' | 'fit'>): Fit {
  const whole = { sx: 0, sy: 0, sw: srcWidth, sh: srcHeight };
  const { width, height } = settings;
  if (width === undefined && height === undefined) return { width: srcWidth, height: srcHeight, ...whole };
  const w = width ?? Math.max(1, Math.round((srcWidth * height!) / srcHeight));
  const h = height ?? Math.max(1, Math.round((srcHeight * width!) / srcWidth));
  const fit = settings.fit ?? 'max';
  if (fit === 'scale') return { width: w, height: h, ...whole };
  if (fit === 'max') {
    const scale = Math.min(w / srcWidth, h / srcHeight, 1);
    return { width: Math.max(1, Math.round(srcWidth * scale)), height: Math.max(1, Math.round(srcHeight * scale)), ...whole };
  }
  // crop: fill the box, then take the middle
  const scale = Math.max(w / srcWidth, h / srcHeight);
  const sw = w / scale;
  const sh = h / scale;
  return { width: w, height: h, sx: (srcWidth - sw) / 2, sy: (srcHeight - sh) / 2, sw, sh };
}
