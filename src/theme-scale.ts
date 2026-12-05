import type { RGBA } from "@opentui/core";

type Color = Pick<RGBA, "toInts">;

/** The step OpenCode documents as the full-strength colour of a hue scale. */
const BASE_STEP = "400";

/**
 * Scales below this chroma are treated as grey. Grey steps all sit close to
 * zero, so "most saturated" would only pick up rounding noise.
 */
const GREY_CHROMA = 0.05;

const cache = new WeakMap<object, Color>();

function isColor(value: unknown): value is Color {
  return Boolean(value) && typeof (value as Color).toInts === "function";
}

/** Chroma of an sRGB colour in OKLCH. */
function chroma(color: Color) {
  const [red, green, blue] = color.toInts();
  const linear = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const r = linear(red);
  const g = linear(green);
  const b = linear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return Math.hypot(a, bb);
}

/**
 * The full-strength colour of a theme hue scale.
 *
 * OpenCode moved the base step of its built-in hue scales from `200` to
 * `400`, and the steps before the base are low-chroma tints towards the text
 * colour. Reading a fixed step therefore either returns a grey tint on new
 * releases or a dark shade on old ones. The base step is the one with the most
 * chroma in both layouts, so pick that instead of pinning a step number.
 *
 * Grey scales have no meaningful "most saturated" step and fall back to the
 * documented base step. Returns `undefined` only when the scale has no usable
 * colours, so callers can keep their own fallback.
 */
export function vividScaleColor<T extends Color>(
  scale: Readonly<Partial<Record<string, T | undefined>>> | undefined,
): T | undefined {
  if (!scale) return undefined;
  const cached = cache.get(scale) as T | undefined;
  if (cached) return cached;

  let best: T | undefined;
  let bestChroma = 0;
  for (const value of Object.values(scale)) {
    if (!isColor(value)) continue;
    const chromaValue = chroma(value);
    if (chromaValue > bestChroma) {
      best = value;
      bestChroma = chromaValue;
    }
  }
  if (!best) return undefined;

  const base = (scale as Record<string, unknown>)[BASE_STEP];
  const result = (bestChroma < GREY_CHROMA && isColor(base) ? base : best) as T;
  cache.set(scale, result);
  return result;
}
