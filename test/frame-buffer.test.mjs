import assert from "node:assert/strict";
import test from "node:test";
import {
  clearModalDecorations,
  clearOutsideRect,
  clearPromptShadow,
  transparentSurface,
} from "../dist/transparency.js";
import {
  resolvePowerlineCells,
  runningPromptFooter,
  stylePowerlineFooter,
} from "../dist/powerline.js";

const color = (red, green, blue, alpha = 255) => ({
  toInts: () => [red, green, blue, alpha],
});

// In the TUI, width, height and buffers are getters that call into the native
// renderer. Reading them per cell costs tens of milliseconds per frame.
test("full-screen passes read the frame size and cells once, not once per cell", () => {
  const width = 40;
  const height = 30;
  const reads = { width: 0, height: 0, buffers: 0 };
  const cells = {
    char: new Uint32Array(width * height).fill("x".codePointAt(0)),
    fg: new Uint16Array(width * height * 4).fill(200),
    bg: new Uint16Array(width * height * 4),
    attributes: new Uint32Array(width * height),
  };
  const buffer = {
    get width() {
      reads.width += 1;
      return width;
    },
    get height() {
      reads.height += 1;
      return height;
    },
    get buffers() {
      reads.buffers += 1;
      return cells;
    },
    getRealCharBytes: () => new TextEncoder().encode(""),
  };
  const rect = { x: 5, y: 5, width: 20, height: 10 };
  const palette = {
    foreground: () => color(1),
    transparent: color(0),
    location: color(2),
    branch: color(3),
    activity: color(4),
    context: () => color(5),
    cost: color(6),
    command: color(7),
    neutral: color(8),
  };

  clearPromptShadow(buffer, color(10, 10, 10));
  clearOutsideRect(buffer, rect, transparentSurface(color(0, 0, 0), color(255, 255, 255), "dark"), true);
  clearModalDecorations(buffer, rect);
  assert.equal(runningPromptFooter(buffer), undefined);
  stylePowerlineFooter(buffer, rect, palette);
  resolvePowerlineCells(buffer);

  // One read per pass for each of the six passes.
  assert.deepEqual(reads, { width: 6, height: 6, buffers: 6 });
});
