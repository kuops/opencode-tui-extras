/** @jsxImportSource @opentui/solid */
import {
  RGBA,
  type OptimizedBuffer,
  type Renderable,
} from "@opentui/core";
import type { Context } from "@opencode/plugin/tui/plugin";
import { vividScaleColor } from "./theme-scale.js";
import { frameBuffer, type FrameBuffer } from "./frame-buffer.js";

type Color = Pick<RGBA, "toInts">;
type CellBuffer = FrameBuffer;
type ResolvedCells = readonly (readonly string[])[];

/** The glyphs between segments. `flat` draws none. */
export type PowerlineSeparators = "classic" | "rounded" | "angled" | "flat";

/** How a segment takes its colour. */
export type PowerlineFill = "solid" | "soft";

export interface PowerlineStyle {
  readonly separators: PowerlineSeparators;
  readonly fill: PowerlineFill;
  /**
   * The contrast text keeps with its segment. A solid segment whose colour cannot offer it, a mid-tone, is
   * lightened or darkened just enough; `4.5` leaves every theme colour as it is.
   */
  readonly contrast: number;
}

const SEPARATOR_STYLES: ReadonlyArray<PowerlineSeparators> = ["classic", "rounded", "angled", "flat"];
const FILL_STYLES: ReadonlyArray<PowerlineFill> = ["solid", "soft"];

/** Reads the style options, falling back to the defaults for anything unknown. */
export function powerlineStyle(options: Readonly<Record<string, unknown>>): PowerlineStyle {
  const separators = options.powerlineSeparators;
  const fill = options.powerlineFill;
  const contrast = options.powerlineContrast;
  return {
    separators:
      typeof separators === "string" && SEPARATOR_STYLES.includes(separators as PowerlineSeparators)
        ? (separators as PowerlineSeparators)
        : "classic",
    fill: typeof fill === "string" && FILL_STYLES.includes(fill as PowerlineFill) ? (fill as PowerlineFill) : "solid",
    contrast:
      typeof contrast === "number" && Number.isFinite(contrast) ? Math.min(21, Math.max(READABLE, contrast)) : LEGIBLE,
  };
}

export interface PowerlineRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PowerlinePalette {
  foreground: (background: Color) => Color;
  /**
   * OpenCode draws the emphasised half of a hint in this colour (shortcut keys, `esc`) and a clickable item in it
   * while the pointer is over it. Cells drawn with it keep `foreground`; other text gets `secondary`.
   */
  primary?: Color;
  /** A dimmer companion to `foreground`, for the subdued half of a hint. */
  secondary?: (background: Color) => Color;
  /** Keeps the colour of the native working animation readable on a segment background. */
  animation?: (original: Color, background: Color) => Color;
  /** Background of a clickable segment while the pointer is over it. */
  hover?: (background: Color) => Color;
  /** The interrupt-armed state, which OpenCode marks with the theme's warning colour. */
  warning?: Color;
  transparent: Color;
  location: Color;
  branch: Color;
  activity: Color;
  context: (percentage: number) => Color;
  cost: Color;
  command: Color;
  neutral: Color;
  /** Which glyphs to draw between segments; omitted means the classic arrows. */
  separators?: PowerlineSeparators;
  /**
   * A glyph normally takes the colour of the segment it continues. Between two tints of a soft fill that is
   * nearly invisible, so those are drawn in that segment's subdued text colour instead.
   */
  jointInk?: boolean;
}

interface SeparatorGlyphs {
  /** Filled by the segment on its left, as that segment continues into the next. */
  right: number;
  /** Filled by the segment on its right, as that segment begins. */
  left: number;
  /** Whether a segment that ends against the bare surface gets a glyph too. */
  caps: boolean;
}

// Powerline symbols. `classic` is in every Powerline font; the others need one with the extended set, such as a
// Nerd Font. `angled` leans like italic text, so both edges of a segment are parallel.
const SEPARATOR_GLYPHS: Record<PowerlineSeparators, SeparatorGlyphs> = {
  classic: { right: 0xe0b0, left: 0xe0b2, caps: true },
  rounded: { right: 0xe0b4, left: 0xe0b6, caps: true },
  angled: { right: 0xe0b8, left: 0xe0be, caps: true },
  // Space: a flat joint is simply the first cell of the segment that follows it.
  flat: { right: 0x20, left: 0x20, caps: false },
};

function glyphsOf(palette: PowerlinePalette) {
  return SEPARATOR_GLYPHS[palette.separators ?? "classic"];
}

/**
 * The cell where the segment on the left meets the one on the right. With a glyph the two share it: a forward
 * glyph is filled by the left segment on the right segment's colour, a backward glyph the other way round.
 * Flat style gives the whole cell to the segment on the right instead.
 */
function paintJoint(
  buffer: CellBuffer,
  x: number,
  y: number,
  palette: PowerlinePalette,
  forward: boolean,
  left: Color,
  right: Color,
) {
  const glyphs = glyphsOf(palette);
  if (!glyphs.caps) {
    setCodepoint(buffer, x, y, SPACE);
    paintCell(buffer, x, y, right, right);
    return;
  }
  setCodepoint(buffer, x, y, forward ? glyphs.right : glyphs.left);
  const owner = forward ? left : right;
  paintCell(
    buffer,
    x,
    y,
    palette.jointInk && palette.secondary ? palette.secondary(owner) : owner,
    forward ? right : left,
  );
}

/** The glyph that closes a segment which ends against the bare surface. Flat style draws none. */
function paintCap(buffer: CellBuffer, x: number, y: number, palette: PowerlinePalette, forward: boolean, color: Color) {
  const glyphs = glyphsOf(palette);
  if (!glyphs.caps) return;
  setCodepoint(buffer, x, y, forward ? glyphs.right : glyphs.left);
  paintCell(buffer, x, y, color, palette.transparent);
}

interface Boundary {
  start: number;
  end: number;
  separator: number;
  connected: boolean;
}

interface Segment {
  start: number;
  end: number;
  before?: Boundary;
}

type SegmentKind = "location" | "activity" | "warning" | "context" | "cost" | "command" | "neutral";

interface StyledSegment extends Segment {
  background: Color;
  kind: SegmentKind;
}

const SPACE = " ".codePointAt(0)!;
const MIDDLE_DOT = "·".codePointAt(0)!;
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const BLACK = RGBA.fromInts(0, 0, 0);
const WHITE = RGBA.fromInts(255, 255, 255);

function luminance(color: Color) {
  const [red, green, blue] = color.toInts().slice(0, 3).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function powerlineContrast(first: Color, second: Color) {
  const left = luminance(first);
  const right = luminance(second);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

/** Contrast a reader should not have to work for: WCAG AAA for normal text. */
const LEGIBLE = 7;
/** The least contrast text may keep where the background allows no more: WCAG AA. */
const READABLE = 4.5;

/**
 * Pure black or white, whichever reads best on `background`. A theme's own text colour is close to one of them
 * but, at a contrast of 4.5 to 5, barely readable on a mid-tone segment; pure black or white gets the most the
 * segment allows. Where both read about as well, the text stays on the theme's side so the bars match the UI.
 */
export function readablePowerlineForeground(background: Color, dark: boolean): Color {
  const black = powerlineContrast(background, BLACK);
  const white = powerlineContrast(background, WHITE);
  const best = white > black ? WHITE : BLACK;
  const other = best === WHITE ? BLACK : WHITE;
  if (Math.abs(white - black) < 0.5 && powerlineContrast(background, other) >= READABLE) return dark ? WHITE : BLACK;
  return best;
}

function mix(first: Color, second: Color, amount: number): Color {
  const from = first.toInts();
  const to = second.toInts();
  const channel = (index: number) => Math.round(from[index] + (to[index] - from[index]) * amount);
  return { toInts: () => [channel(0), channel(1), channel(2), from[3]] };
}

/**
 * The dimmest tint of `color` that still reads comfortably on `background`. A text that cannot reach `minimum`
 * is left as it is: reading it matters more than keeping two tones.
 */
export function dimPowerlineForeground(color: Color, background: Color, minimum = LEGIBLE): Color {
  if (powerlineContrast(background, color) <= minimum) return color;
  let readable = 0;
  let unreadable = 1;
  for (let step = 0; step < 7; step += 1) {
    const amount = (readable + unreadable) / 2;
    if (powerlineContrast(background, mix(color, background, amount)) >= minimum) readable = amount;
    else unreadable = amount;
  }
  return mix(color, background, readable);
}

/** Keeps `color` where it can be read on `background`, otherwise pulls it toward black or white until it can. */
export function readablePowerlineTint(color: Color, background: Color, minimum = 3): Color {
  if (powerlineContrast(background, color) >= minimum) return color;
  const towards = powerlineContrast(background, BLACK) >= powerlineContrast(background, WHITE) ? BLACK : WHITE;
  let unreadable = 0;
  let readable = 1;
  for (let step = 0; step < 7; step += 1) {
    const amount = (unreadable + readable) / 2;
    if (powerlineContrast(background, mix(color, towards, amount)) >= minimum) readable = amount;
    else unreadable = amount;
  }
  return mix(color, towards, readable);
}

function sameColor(channels: Uint16Array, cell: number, color: Color | undefined) {
  if (!color) return false;
  const value = color.toInts();
  const offset = cell * 4;
  for (let channel = 0; channel < 4; channel += 1) {
    if (Math.abs(channels[offset + channel] - value[channel]) > 2) return false;
  }
  return true;
}

function cellColor(channels: Uint16Array, cell: number): Color {
  const offset = cell * 4;
  return {
    toInts: () => [channels[offset], channels[offset + 1], channels[offset + 2], channels[offset + 3]],
  };
}

// How OpenCode drew a cell, which is the only place its hover, armed and two-tone states can be read from.
const BLANK = 0;
const ANIMATION = 1;
const EMPHASIZED = 2;
const SUBDUED = 3;

function blank(codepoint: number) {
  return codepoint === 0 || codepoint === SPACE;
}

function codepointAt(buffer: CellBuffer, x: number, y: number) {
  return buffer.buffers.char[y * buffer.width + x] ?? SPACE;
}

function setCodepoint(buffer: CellBuffer, x: number, y: number, codepoint: number) {
  buffer.buffers.char[y * buffer.width + x] = codepoint;
}

function displayAt(buffer: CellBuffer, x: number, y: number, resolved?: ResolvedCells) {
  const value = resolved?.[y]?.[x];
  if (value !== undefined) return value;
  const codepoint = codepointAt(buffer, x, y);
  if (blank(codepoint)) return " ";
  return codepoint > 0x10ffff ? "\0" : String.fromCodePoint(codepoint);
}

function blankAt(buffer: CellBuffer, x: number, y: number, resolved?: ResolvedCells) {
  return displayAt(buffer, x, y, resolved) === " ";
}

function contains(rect: PowerlineRect | undefined, x: number, y: number) {
  return Boolean(
    rect &&
    x >= rect.x &&
    x < rect.x + rect.width &&
    y >= rect.y &&
    y < rect.y + rect.height,
  );
}

function setColor(channels: Uint16Array, cell: number, color: Color) {
  const value = color.toInts();
  const offset = cell * 4;
  channels[offset] = value[0];
  channels[offset + 1] = value[1];
  channels[offset + 2] = value[2];
  channels[offset + 3] = value[3];
}

function paintCell(buffer: CellBuffer, x: number, y: number, foreground: Color, background: Color) {
  if (x < 0 || x >= buffer.width || y < 0 || y >= buffer.height) return;
  const cell = y * buffer.width + x;
  setColor(buffer.buffers.fg, cell, foreground);
  setColor(buffer.buffers.bg, cell, background);
}

function clampRect(buffer: CellBuffer, rect: PowerlineRect): PowerlineRect | undefined {
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const right = Math.min(buffer.width, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(buffer.height, Math.ceil(rect.y + rect.height));
  if (right <= x || bottom <= y) return undefined;
  return { x, y, width: right - x, height: bottom - y };
}

function trimEnd(buffer: CellBuffer, y: number, start: number, end: number, resolved?: ResolvedCells) {
  let value = end;
  while (value > start && blankAt(buffer, value - 1, y, resolved)) value -= 1;
  return value;
}

function rowSegments(
  buffer: CellBuffer,
  y: number,
  start: number,
  end: number,
  resolved?: ResolvedCells,
  location?: PowerlineRect,
): Segment[] {
  const segments: Segment[] = [];
  let before: Boundary | undefined;
  let cursor = start;

  while (cursor < end) {
    while (cursor < end && blankAt(buffer, cursor, y, resolved)) cursor += 1;
    if (cursor >= end) break;

    const segmentStart = cursor;
    let completed = false;
    while (cursor < end) {
      const character = displayAt(buffer, cursor, y, resolved);
      if (character === String.fromCodePoint(MIDDLE_DOT)) {
        if (contains(location, cursor, y)) {
          cursor += 1;
          continue;
        }
        const segmentEnd = trimEnd(buffer, y, segmentStart, cursor, resolved);
        if (segmentEnd > segmentStart) segments.push({ start: segmentStart, end: segmentEnd, before });
        const separator = cursor;
        cursor += 1;
        while (cursor < end && blankAt(buffer, cursor, y, resolved)) cursor += 1;
        before = { start: segmentEnd, end: cursor, separator, connected: true };
        completed = true;
        break;
      }

      if (character === " ") {
        const gapStart = cursor;
        while (cursor < end && blankAt(buffer, cursor, y, resolved)) cursor += 1;
        const gapLength = cursor - gapStart;
        const remainsInLocation = contains(location, segmentStart, y) && contains(location, cursor, y);
        if (remainsInLocation) continue;
        const leavesLocation =
          cursor < end &&
          location !== undefined &&
          y >= location.y &&
          y < location.y + location.height &&
          segmentStart >= location.x &&
          segmentStart < location.x + location.width &&
          cursor >= location.x + location.width;
        if (cursor < end && (gapLength >= 2 || leavesLocation)) {
          const segmentEnd = trimEnd(buffer, y, segmentStart, gapStart, resolved);
          if (segmentEnd > segmentStart) segments.push({ start: segmentStart, end: segmentEnd, before });
          before = {
            start: segmentEnd,
            end: cursor,
            separator: gapLength <= 3 ? gapStart + Math.ceil((gapLength - 1) / 2) : cursor - 2,
            connected: gapLength <= 3,
          };
          completed = true;
          break;
        }
        continue;
      }

      cursor += 1;
    }

    if (!completed) {
      const segmentEnd = trimEnd(buffer, y, segmentStart, end, resolved);
      if (segmentEnd > segmentStart) segments.push({ start: segmentStart, end: segmentEnd, before });
      break;
    }
  }

  return segments;
}

function segmentText(buffer: CellBuffer, y: number, segment: Segment, resolved?: ResolvedCells) {
  let value = "";
  for (let x = segment.start; x < segment.end; x += 1) {
    const character = displayAt(buffer, x, y, resolved);
    value += character === "\0" ? " " : character;
  }
  return value;
}

function overlaps(segment: Segment, rect: PowerlineRect | undefined, y: number) {
  if (!rect || y < rect.y || y >= rect.y + rect.height) return false;
  return segment.start < rect.x + rect.width && segment.end > rect.x;
}

function contextPercentage(text: string) {
  const parenthesized = text.match(/\((\d+(?:\.\d+)?)%\)/);
  if (parenthesized) return Number(parenthesized[1]);
  const plain = text.match(/(?:^|\s)(\d+(?:\.\d+)?)%(?:\s|$)/);
  return plain ? Number(plain[1]) : undefined;
}

function addLeadingPadding(
  buffer: CellBuffer,
  y: number,
  segment: Segment,
  resolved?: ResolvedCells,
): Segment {
  const boundary = segment.before;
  if (
    !boundary?.connected ||
    boundary.end - boundary.start !== 2 ||
    segment.end + 1 >= buffer.width ||
    !blankAt(buffer, segment.end, y, resolved) ||
    !blankAt(buffer, segment.end + 1, y, resolved)
  ) {
    return segment;
  }
  for (let x = segment.end - 1; x >= segment.start; x -= 1) {
    moveCell(buffer, x, x + 1, y);
  }
  setCodepoint(buffer, segment.start, y, SPACE);
  return { ...segment, end: segment.end + 2 };
}

/** Copies a cell's character and both colours, so a character keeps how OpenCode drew it when it moves. */
function moveCell(buffer: CellBuffer, from: number, to: number, y: number) {
  setCodepoint(buffer, to, y, codepointAt(buffer, from, y));
  const width = buffer.width;
  const { fg, bg } = buffer.buffers;
  for (let channel = 0; channel < 4; channel += 1) {
    fg[(y * width + to) * 4 + channel] = fg[(y * width + from) * 4 + channel];
    bg[(y * width + to) * 4 + channel] = bg[(y * width + from) * 4 + channel];
  }
}

/** Where the text starts in the running footer: OpenCode draws its working animation before `esc`. */
function animationEnd(buffer: CellBuffer, y: number, segment: Segment, resolved?: ResolvedCells) {
  for (let x = segment.start; x < segment.end; x += 1) {
    if (/[a-z0-9]/i.test(displayAt(buffer, x, y, resolved))) return x;
  }
  return segment.start;
}

function cellRole(
  buffer: CellBuffer,
  x: number,
  y: number,
  palette: PowerlinePalette,
  animationUntil: number,
  resolved?: ResolvedCells,
) {
  const codepoint = codepointAt(buffer, x, y);
  // Padding moves characters after `resolved` was taken, so a plain cell is judged by what it holds now; only
  // OpenCode's internal glyph encodings still need the map to know whether they are blank.
  if (blank(codepoint) || (codepoint >= 0x110000 && blankAt(buffer, x, y, resolved))) return BLANK;
  if (x < animationUntil) return ANIMATION;
  return sameColor(buffer.buffers.fg, y * buffer.width + x, palette.primary) ? EMPHASIZED : SUBDUED;
}

function paintSegment(
  buffer: CellBuffer,
  y: number,
  segment: Segment,
  background: Color,
  palette: PowerlinePalette,
  uniform: boolean,
  animated: boolean,
  resolved?: ResolvedCells,
) {
  const primary = palette.foreground(background);
  const secondary = uniform || !palette.secondary ? primary : palette.secondary(background);
  const animationUntil = animated ? animationEnd(buffer, y, segment, resolved) : segment.start;
  for (let x = segment.start; x < segment.end; x += 1) {
    const role = cellRole(buffer, x, y, palette, animationUntil, resolved);
    const color =
      role === SUBDUED
        ? secondary
        : role === ANIMATION && palette.animation
          ? palette.animation(cellColor(buffer.buffers.fg, y * buffer.width + x), background)
          : primary;
    paintCell(buffer, x, y, color, background);
  }
}

/**
 * OpenCode draws a hint with a subdued half, and a clickable item entirely in its emphasised colour while the
 * pointer is over it. A segment with nothing subdued is therefore a hovered one.
 */
function hoveredSegment(
  buffer: CellBuffer,
  y: number,
  segment: Segment,
  palette: PowerlinePalette,
  animated: boolean,
  resolved?: ResolvedCells,
) {
  if (!palette.hover || !palette.primary) return false;
  const animationUntil = animated ? animationEnd(buffer, y, segment, resolved) : segment.start;
  let text = 0;
  let emphasized = 0;
  for (let x = segment.start; x < segment.end; x += 1) {
    const role = cellRole(buffer, x, y, palette, animationUntil, resolved);
    if (role === EMPHASIZED) emphasized += 1;
    if (role === EMPHASIZED || role === SUBDUED) text += 1;
  }
  return text > 0 && text === emphasized;
}

function styleLocationSegment(
  buffer: CellBuffer,
  y: number,
  segment: Segment,
  location: PowerlineRect,
  palette: PowerlinePalette,
  resolved?: ResolvedCells,
): StyledSegment {
  // OpenCode draws the location in its emphasised colour while the pointer is over it.
  const hovered =
    Boolean(palette.hover && palette.primary) &&
    sameColor(buffer.buffers.fg, y * buffer.width + segment.start, palette.primary);
  const directoryColor = hovered && palette.hover ? palette.hover(palette.location) : palette.location;
  const branchColor = hovered && palette.hover ? palette.hover(palette.branch) : palette.branch;
  let colon = -1;
  for (let x = segment.end - 1; x > segment.start; x -= 1) {
    if (displayAt(buffer, x, y, resolved) === ":") {
      colon = x;
      break;
    }
  }

  if (colon < 0) {
    for (let x = segment.start; x < segment.end; x += 1) {
      paintCell(buffer, x, y, palette.foreground(directoryColor), directoryColor);
    }
    return { ...segment, kind: "location", background: directoryColor };
  }

  const directory = Array.from(
    { length: colon - segment.start },
    (_, index) => codepointAt(buffer, segment.start + index, y),
  );
  const branch = Array.from(
    { length: segment.end - colon - 1 },
    (_, index) => codepointAt(buffer, colon + 1 + index, y),
  );
  const paddedEnd = segment.end + 4;
  const canPad = paddedEnd < location.x + location.width;

  if (canPad) {
    let cursor = segment.start;
    const write = (codepoint: number, background: Color) => {
      setCodepoint(buffer, cursor, y, codepoint);
      paintCell(buffer, cursor, y, palette.foreground(background), background);
      cursor += 1;
    };
    write(SPACE, directoryColor);
    for (const codepoint of directory) write(codepoint, directoryColor);
    write(SPACE, directoryColor);
    paintJoint(buffer, cursor, y, palette, true, directoryColor, branchColor);
    cursor += 1;
    write(SPACE, branchColor);
    for (const codepoint of branch) write(codepoint, branchColor);
    write(SPACE, branchColor);
    return { ...segment, end: cursor, kind: "location", background: branchColor };
  }

  for (let x = segment.start; x < colon; x += 1) {
    paintCell(buffer, x, y, palette.foreground(directoryColor), directoryColor);
  }
  paintJoint(buffer, colon, y, palette, true, directoryColor, branchColor);
  for (let x = colon + 1; x < segment.end; x += 1) {
    paintCell(buffer, x, y, palette.foreground(branchColor), branchColor);
  }
  return { ...segment, kind: "location", background: branchColor };
}

function styleSegment(
  buffer: CellBuffer,
  y: number,
  segment: Segment,
  palette: PowerlinePalette,
  location: PowerlineRect | undefined,
  resolved?: ResolvedCells,
): StyledSegment {
  const text = segmentText(buffer, y, segment, resolved);
  const percentage = contextPercentage(text);
  if (overlaps(segment, location, y) && location) {
    return styleLocationSegment(buffer, y, segment, location, palette, resolved);
  }
  const value = (() => {
    // A second `esc` arms the interrupt, and OpenCode marks the wait with its warning colour.
    if (/\bagain\b/i.test(text)) {
      return { kind: "warning" as const, background: palette.warning ?? palette.activity };
    }
    if (/subagents?|shells?|interrupt|shell mode|worktree/i.test(text)) {
      return { kind: "activity" as const, background: palette.activity };
    }
    if (percentage !== undefined) {
      return { kind: "context" as const, background: palette.context(percentage) };
    }
    if (/[$€£¥]\s?\d/.test(text)) {
      return { kind: "cost" as const, background: palette.cost };
    }
    if (/\bcommands?\b/i.test(text)) {
      return { kind: "command" as const, background: palette.command };
    }
    return { kind: "neutral" as const, background: palette.neutral };
  })();
  const padded = value.kind === "command" ? addLeadingPadding(buffer, y, segment, resolved) : segment;
  const animated = /interrupt/i.test(text);
  const background =
    value.kind !== "warning" && palette.hover && hoveredSegment(buffer, y, padded, palette, animated, resolved)
      ? palette.hover(value.background)
      : value.background;

  paintSegment(buffer, y, padded, background, palette, value.kind === "warning", animated, resolved);
  return { ...padded, kind: value.kind, background };
}

function paintBoundary(
  buffer: CellBuffer,
  y: number,
  previous: StyledSegment,
  current: StyledSegment,
  palette: PowerlinePalette,
) {
  const boundary = current.before;
  if (!boundary) return;

  if (previous.kind === "location") {
    if (boundary.connected && boundary.end - boundary.start === 1) {
      paintJoint(buffer, boundary.separator, y, palette, true, previous.background, current.background);
      return;
    }
    const trailing = Math.min(boundary.end - 1, previous.end);
    paintCap(buffer, trailing, y, palette, true, previous.background);

    const leading = boundary.separator === trailing ? boundary.end - 1 : boundary.separator;
    paintCap(buffer, leading, y, palette, false, current.background);
    for (let x = leading + 1; x < boundary.end; x += 1) {
      paintCell(buffer, x, y, palette.foreground(current.background), current.background);
    }
    return;
  }

  if (boundary.connected) {
    for (let x = boundary.start; x < boundary.separator; x += 1) {
      paintCell(buffer, x, y, palette.foreground(previous.background), previous.background);
    }
    for (let x = boundary.separator + 1; x < boundary.end; x += 1) {
      paintCell(buffer, x, y, palette.foreground(current.background), current.background);
    }
  } else {
    if (boundary.separator > boundary.start) {
      paintCell(
        buffer,
        boundary.start,
        y,
        palette.foreground(previous.background),
        previous.background,
      );
    }
    for (let x = boundary.separator + 1; x < boundary.end; x += 1) {
      paintCell(buffer, x, y, palette.foreground(current.background), current.background);
    }
  }

  if (boundary.connected) {
    paintJoint(buffer, boundary.separator, y, palette, false, previous.background, current.background);
  } else {
    paintCap(buffer, boundary.separator, y, palette, false, current.background);
  }
}

export function stylePowerlineFooter(
  source: CellBuffer,
  rectValue: PowerlineRect,
  palette: PowerlinePalette,
  locationValue?: PowerlineRect,
  resolved?: ResolvedCells,
) {
  const buffer = frameBuffer(source);
  const rect = clampRect(buffer, rectValue);
  if (!rect) return 0;
  const location = locationValue ? clampRect(buffer, locationValue) : undefined;
  let count = 0;

  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    const segments = rowSegments(buffer, y, rect.x, rect.x + rect.width, resolved, location);
    if (segments.length === 0) continue;
    const styled = segments.map((segment) => styleSegment(buffer, y, segment, palette, location, resolved));

    for (let index = 1; index < styled.length; index += 1) {
      paintBoundary(buffer, y, styled[index - 1], styled[index], palette);
    }

    const first = styled[0];
    if (first.kind !== "location" && first.start > rect.x) {
      paintCap(buffer, first.start - 1, y, palette, false, first.background);
    }

    const last = styled.at(-1)!;
    if (last.kind === "location" && last.end < rect.x + rect.width) {
      paintCap(buffer, last.end, y, palette, true, last.background);
    } else if (
      last.kind !== "location" &&
      last.end < rect.x + rect.width &&
      blankAt(buffer, last.end, y, resolved)
    ) {
      paintCell(buffer, last.end, y, palette.foreground(last.background), last.background);
    }
    count += styled.length;
  }

  return count;
}

export function guardPowerlinePostProcess<T>(
  process: (value: T) => void,
  onFailure: (error: unknown) => void,
) {
  let enabled = true;
  return (value: T) => {
    if (!enabled) return;
    try {
      process(value);
    } catch (error) {
      enabled = false;
      onFailure(error);
    }
  };
}

export function resolvePowerlineCells(source: OptimizedBuffer): ResolvedCells {
  const buffer = frameBuffer(source);
  const continuationFlag = 0xc0000000 | 0;
  const flagMask = 0xc0000000 | 0;
  const text = new TextDecoder().decode(source.getRealCharBytes(true)).split("\n");
  const { width, height } = buffer;
  const { char } = buffer.buffers;
  return Array.from({ length: height }, (_, y) => {
    const characters = [...graphemeSegmenter.segment(text[y] ?? "")].map((item) => item.segment);
    let index = 0;
    return Array.from({ length: width }, (_, x) => {
      const codepoint = char[y * width + x];
      if ((codepoint & flagMask) === continuationFlag) return "\0";
      return characters[index++] ?? " ";
    });
  });
}

function rect(renderable: Renderable): PowerlineRect {
  return {
    x: renderable.screenX,
    y: renderable.screenY,
    width: renderable.width,
    height: renderable.height,
  };
}

export function promptFooterBeforeSidebar(sidebar: PowerlineRect): PowerlineRect | undefined {
  if (sidebar.x <= 0 || sidebar.height <= 0) return undefined;
  return { x: 0, y: sidebar.y, width: sidebar.x, height: sidebar.height };
}

/** The strings a text node holds, and those of the nodes inside it. It reads only. */
function wordsOf(node: { children?: unknown }): string {
  let text = "";
  if (!Array.isArray(node.children)) return text;
  for (const child of node.children) {
    if (typeof child === "string") text += child;
    else if (typeof child === "object" && child !== null) text += wordsOf(child as { children?: unknown });
  }
  return text;
}

/**
 * The text a footer's element shows, whitespace aside.
 *
 * A text that the interface filled in while running keeps what it shows in its text nodes, not in its content,
 * which is what it was created with. An element that holds no text of its own shows those of its children.
 */
export function footerText(node: Renderable): string {
  // The root text node is read as it is: asking for it would create one on a text that never had any.
  const textNode: unknown = (node as { rootTextNode?: unknown }).rootTextNode;
  if (typeof textNode === "object" && textNode !== null) return wordsOf(textNode as { children?: unknown });
  const content: unknown = (node as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (typeof content === "object" && content !== null && "chunks" in content && Array.isArray(content.chunks)) {
    return content.chunks
      .map((chunk: unknown) =>
        typeof chunk === "object" && chunk !== null && "text" in chunk && typeof chunk.text === "string"
          ? chunk.text
          : "",
      )
      .join("");
  }
  return node.getChildren()
    .map(footerText)
    .join("");
}

const WITHOUT_SPACE = /\s/g;
// How far on either side of an element its text is looked for: OpenCode sets some texts in from the edge of
// the element that holds them.
const TEXT_MARGIN = 6;

/**
 * Whether the frame shows, on these cells, the text that a footer's element says it holds.
 *
 * A panel opened over the interface leaves the bars in place under it, as far as they can tell, while the frame
 * shows the panel where they are drawn. So the frame is asked what is on show there, rather than the tree: only
 * the frame knows what a scroll box cut off, and that a layer above the bars covers none of their text. The text
 * is looked for anywhere among the cells, not only from the first: a text cut short by the edge of a panel is
 * no longer all there, and so is told from a whole one.
 */
export function showsOwnText(cells: readonly string[], expected: string): boolean {
  const text = expected.replace(WITHOUT_SPACE, "");
  if (text.length === 0) return true;
  return cells
    .join("")
    .replace(WITHOUT_SPACE, "")
    .includes(text);
}

/**
 * The elements through which a footer shows text, leftmost first: the text elements under it that hold some.
 *
 * While the agent works, the bars show no path: they show a spinner, which holds no text that can be read, and
 * `esc interrupt`, which does. These are what tells then whether the row is still the bars'.
 */
export function footerTexts(footer: Renderable | undefined): Renderable[] {
  if (!footer || footer.isDestroyed || !footer.visible) return [];
  const found: Renderable[] = [];
  const stack = [footer];
  while (stack.length > 0) {
    const node = stack.pop()!;
    for (const child of node.getChildren()) {
      if (child.isDestroyed || !child.visible) continue;
      const children = child.getChildren();
      if (children.length === 0) {
        if (footerText(child).trim().length > 0) found.push(child);
      } else {
        stack.push(child);
      }
    }
  }
  return found.sort((first, second) => first.screenX - second.screenX);
}

/**
 * Whether the frame no longer shows the text of this element around the cells it occupies, so that styling the
 * row would recolour what is on show there instead of the bar.
 */
function replaced(anchor: Renderable | undefined, cells: ResolvedCells): boolean {
  if (!anchor || anchor.isDestroyed || !anchor.visible) return false;
  const row = cells[anchor.screenY];
  if (row === undefined) return false;
  const from = Math.max(0, anchor.screenX - TEXT_MARGIN);
  const to = Math.min(row.length, anchor.screenX + anchor.width + TEXT_MARGIN);
  return !showsOwnText(row.slice(from, to), footerText(anchor));
}

/** Whether the frame shows something else where any of a footer's texts is drawn. */
function footerReplaced(footer: Renderable | undefined, cells: ResolvedCells): boolean {
  return footerTexts(footer).some((anchor) => replaced(anchor, cells));
}

// The running footer's hint, and what it becomes while a second `esc` would interrupt.
const RUNNING_HINTS = ["esc interrupt", "esc again to interrupt"] as const;

export function runningPromptFooter(source: CellBuffer): PowerlineRect | undefined {
  const buffer = frameBuffer(source);
  for (let y = buffer.height - 1; y >= 0; y -= 1) {
    for (const expected of RUNNING_HINTS) {
      let matched = 0;
      for (let x = 0; x < buffer.width; x += 1) {
        const codepoint = codepointAt(buffer, x, y);
        const character = codepoint <= 0x7f ? String.fromCodePoint(codepoint).toLowerCase() : "";
        matched = character === expected[matched] ? matched + 1 : character === expected[0] ? 1 : 0;
        if (matched === expected.length) return { x: 0, y, width: buffer.width, height: 1 };
      }
    }
  }
  return undefined;
}

function footerRow(renderable: Renderable) {
  let current = renderable;
  while (
    current.parent &&
    current.parent.visible &&
    current.parent.screenY === current.screenY &&
    current.parent.height === current.height
  ) {
    current = current.parent;
  }
  return current;
}

export function powerlinePalette(
  theme: Context["theme"],
  transparentBackground: boolean,
  style: PowerlineStyle = { separators: "classic", fill: "solid", contrast: LEGIBLE },
): PowerlinePalette {
  const hue = theme.hue;
  const surface = theme.background.base;
  const dark = luminance(surface) <= 0.5;
  const accent = vividScaleColor(hue.accent) ?? hue.accent[200];
  // Branch and cost share the first categorical hue, matching agent colours.
  const categorical = vividScaleColor(theme.categorical[0]) ?? accent;
  const feedback = theme.text.feedback;
  const target = style.contrast ?? LEGIBLE;
  // A mid-tone colour offers neither black nor white text enough contrast. It is moved just far enough toward the
  // side its text needs: the hue stays, only the lightness changes, and only where the theme colour is hard to read.
  const lifted = (color: Color): Color => {
    const text = readablePowerlineForeground(color, dark);
    if (powerlineContrast(color, text) >= target) return color;
    const towards = text === BLACK ? WHITE : BLACK;
    let tooLittle = 0;
    let enough = 0.6;
    for (let step = 0; step < 7; step += 1) {
      const amount = (tooLittle + enough) / 2;
      if (powerlineContrast(mix(color, towards, amount), text) >= target) enough = amount;
      else tooLittle = amount;
    }
    return mix(color, towards, enough);
  };
  // A soft segment is a tint of its colour on the theme surface, written in a readable shade of that colour.
  const inks = new Map<Color, Color>();
  const segment = (color: Color): Color => {
    if (style.fill === "solid") return color && lifted(color);
    const background = mix(surface, color, dark ? 0.28 : 0.18);
    inks.set(background, color);
    return background;
  };
  const inkFor = (background: Color, color: Color): Color => {
    let readable: Color | undefined;
    for (const amount of [0, 0.2, 0.35, 0.5, 0.65]) {
      const candidate = amount === 0 ? color : mix(color, dark ? WHITE : BLACK, amount);
      const contrast = powerlineContrast(background, candidate);
      if (contrast >= LEGIBLE) return candidate;
      if (contrast >= READABLE) readable = candidate;
    }
    // No shade of the colour reads well enough: fall back to plain black or white.
    return readable ?? readablePowerlineForeground(background, dark);
  };
  const foreground = (background: Color) => {
    const ink = inks.get(background);
    return ink ? inkFor(background, ink) : readablePowerlineForeground(background, dark);
  };
  // The palette is rebuilt every frame, so these caches only live for one frame.
  const subdued = new Map<Color, Color>();
  const tints = new Map<string, Color>();
  const emphasized = theme.text.base.toInts();
  const muted = theme.text.muted?.toInts();
  // Only a hint with a subdued half can tell a hover apart, so hover feedback needs a distinct muted colour.
  const hoverable =
    muted !== undefined && emphasized.slice(0, 3).some((channel, index) => Math.abs(channel - muted[index]) > 8);
  const highlight = dark ? WHITE : BLACK;
  // A soft tint is dark, and its text is a light shade of its colour: brightening the tint much would leave
  // that text without enough contrast, so a hovered soft segment changes less than a solid one.
  const hoverAmount = style.fill === "soft" ? 0.08 : 0.18;
  return {
    separators: style.separators,
    jointInk: style.fill === "soft",
    foreground,
    primary: { toInts: () => emphasized },
    secondary: (background) => {
      let value = subdued.get(background);
      if (!value) {
        value = dimPowerlineForeground(foreground(background), background);
        subdued.set(background, value);
      }
      return value;
    },
    animation: (original, background) => {
      const key = original.toInts().join();
      let value = tints.get(key);
      if (!value) {
        value = readablePowerlineTint(original, background);
        tints.set(key, value);
      }
      return value;
    },
    hover: hoverable
      ? (background) => {
          const hovered = mix(background, highlight, hoverAmount);
          // The hovered segment keeps being written in its own colour.
          const ink = inks.get(background);
          if (ink) inks.set(hovered, ink);
          return hovered;
        }
      : undefined,
    warning: segment(feedback.warning.base),
    transparent: transparentBackground
      ? RGBA.fromInts(0, 0, 0, 0)
      : surface,
    location: segment(feedback.info.base),
    branch: segment(categorical),
    activity: segment(accent),
    context: (percentage) =>
      segment(
        percentage >= 90
          ? feedback.error.base
          : percentage >= 80
            ? feedback.warning.base
            : feedback.success.base,
      ),
    cost: segment(categorical),
    command: segment(vividScaleColor(hue.interactive) ?? hue.interactive[200]),
    neutral: segment(hue.neutral[400]),
  };
}

export function installPowerline(context: Context) {
  let promptLocation: Renderable | undefined;
  let promptFooter: Renderable | undefined;
  let sidebarLocation: Renderable | undefined;
  // Options are fixed for the lifetime of the plugin: a change reloads it.
  const style = powerlineStyle(context.options);

  const processFrame = (buffer: OptimizedBuffer) => {
    if (context.keymap.mode.current() === "modal") return;
    const colors = powerlinePalette(context.theme, context.options.transparent === true, style);
    if (!promptLocation || promptLocation.isDestroyed) {
      promptLocation = context.renderer.root.findDescendantById("prompt.footer.location");
    }
    if (promptLocation?.visible && !promptLocation.isDestroyed) {
      promptFooter = footerRow(promptLocation);
    }
    if (promptFooter?.isDestroyed || !promptFooter?.visible) promptFooter = undefined;

    if (!sidebarLocation || sidebarLocation.isDestroyed) {
      sidebarLocation = context.renderer.root.findDescendantById("sidebar.footer.location");
    }
    const sidebarRect = sidebarLocation?.visible && !sidebarLocation.isDestroyed
      ? rect(sidebarLocation)
      : undefined;
    const promptRect = promptFooter
      ? rect(promptFooter)
      : sidebarRect
        ? promptFooterBeforeSidebar(sidebarRect)
        : runningPromptFooter(buffer);
    const resolved = promptRect || sidebarRect ? resolvePowerlineCells(buffer) : undefined;
    // A panel laid over the bars leaves them in place under it, so the frame shows the panel where they are
    // drawn, and styling those rows would recolour the panel's own text. Every text the bars show is looked
    // for, the spinner's `esc interrupt` while the agent works as much as the path while it rests.
    if (resolved && (footerReplaced(promptFooter, resolved) || footerReplaced(sidebarLocation, resolved))) return;
    if (promptRect) {
      stylePowerlineFooter(
        buffer,
        promptRect,
        colors,
        promptLocation?.visible && !promptLocation.isDestroyed ? rect(promptLocation) : undefined,
        resolved,
      );
    }

    if (sidebarRect) {
      stylePowerlineFooter(buffer, sidebarRect, colors, sidebarRect, resolved);
    }
  };
  let postProcess: (buffer: OptimizedBuffer) => void;
  postProcess = guardPowerlinePostProcess(processFrame, (error) => {
    console.error("Powerline footer styling disabled after a render failure", error);
    queueMicrotask(() => {
      context.renderer.removePostProcessFn(postProcess);
      context.renderer.requestRender();
    });
  });

  context.renderer.addPostProcessFn(postProcess);
  return () => {
    context.renderer.removePostProcessFn(postProcess);
    promptLocation = undefined;
    promptFooter = undefined;
    sidebarLocation = undefined;
  };
}
