import assert from "node:assert/strict";
import test from "node:test";
import { powerlineContrast, powerlinePalette } from "../dist/powerline.js";
import { vividScaleColor } from "../dist/theme-scale.js";

function color(value) {
  const ints = [1, 3, 5].map((index) => Number.parseInt(value.slice(index, index + 2), 16));
  return { toInts: () => [...ints, 255] };
}

function hex(value) {
  return "#" + value.toInts().slice(0, 3).map((channel) => channel.toString(16).padStart(2, "0")).join("");
}

function scale(steps) {
  return Object.fromEntries(Object.entries(steps).map(([step, value]) => [step, color(value)]));
}

// one-dark as shipped with OpenCode 2.4.2: the full-strength colour sits at
// step 400, and 100-300 are low-chroma tints towards the text colour.
const ONE_DARK = {
  blue: { 100: "#a1a8ae", 200: "#748593", 300: "#566470", 400: "#61afef", 500: "#5886ad", 600: "#3d444e", 700: "#343942", 800: "#2e3339", 900: "#292d34" },
  cyan: { 100: "#a1a8aa", 200: "#748689", 300: "#556568", 400: "#56b6c2", 500: "#548a91", 600: "#3b454c", 700: "#333a40", 800: "#2d3338", 900: "#282e33" },
  purple: { 100: "#aba4ae", 200: "#8d7b92", 300: "#6b5c6f", 400: "#c678dd", 500: "#9667a4", 600: "#444250", 700: "#393843", 800: "#31313a", 900: "#2c2c34" },
  neutral: { 100: "#abb2bf", 200: "#838995", 300: "#5c6370", 400: "#6a717c", 500: "#40454f", 600: "#353a44", 700: "#2e3239", 800: "#2c3037", 900: "#282c34" },
};

function oneDarkTheme() {
  const feedback = (value) => ({ base: color(value) });
  return {
    hue: { accent: scale(ONE_DARK.cyan), interactive: scale(ONE_DARK.blue), neutral: scale(ONE_DARK.neutral) },
    categorical: [scale(ONE_DARK.purple)],
    background: { base: color("#282c34") },
    text: {
      base: color("#abb2bf"),
      feedback: {
        info: feedback("#d19a66"),
        success: feedback("#98c379"),
        warning: feedback("#e5c07b"),
        error: feedback("#e06c75"),
      },
    },
  };
}

test("picks the full-strength step of current one-dark scales", () => {
  assert.equal(hex(vividScaleColor(scale(ONE_DARK.blue))), "#61afef");
  assert.equal(hex(vividScaleColor(scale(ONE_DARK.cyan))), "#56b6c2");
  assert.equal(hex(vividScaleColor(scale(ONE_DARK.purple))), "#c678dd");
});

test("also picks the base step of older scales that keep it at 200", () => {
  const olderBlue = scale({
    100: "#a9d3f5",
    200: "#61afef",
    300: "#5886ad",
    400: "#3d444e",
    500: "#343942",
    600: "#2e3339",
    700: "#292d34",
    800: "#24272d",
    900: "#1f2226",
  });
  assert.equal(hex(vividScaleColor(olderBlue)), "#61afef");
});

test("keeps the documented base step for grey scales", () => {
  // Every grey step has near-zero chroma, so there is no "most saturated" one.
  assert.equal(hex(vividScaleColor(scale(ONE_DARK.neutral))), "#6a717c");
});

test("leaves the choice to the caller when a scale has no usable colour", () => {
  assert.equal(vividScaleColor(undefined), undefined);
  assert.equal(vividScaleColor({}), undefined);
  assert.equal(vividScaleColor({ 400: "not a colour" }), undefined);
});

test("resolves a scale once and reuses the result", () => {
  const blue = scale(ONE_DARK.blue);
  assert.strictEqual(vividScaleColor(blue), vividScaleColor(blue));
});

test("builds the Powerline palette from full-strength theme colours", () => {
  // A contrast of 4.5 leaves every theme colour exactly as it is.
  const palette = powerlinePalette(oneDarkTheme(), true, {
    separators: "classic",
    fill: "solid",
    contrast: 4.5,
  });

  assert.equal(hex(palette.location), "#d19a66");
  assert.equal(hex(palette.command), "#61afef");
  assert.equal(hex(palette.activity), "#56b6c2");
  assert.equal(hex(palette.branch), "#c678dd");
  assert.equal(hex(palette.cost), "#c678dd");
  assert.equal(hex(palette.neutral), "#6a717c");
  assert.equal(hex(palette.context(79.9)), "#98c379");
  assert.equal(hex(palette.context(80)), "#e5c07b");
  assert.equal(hex(palette.context(90)), "#e06c75");
  assert.deepEqual(palette.transparent.toInts(), [0, 0, 0, 0]);

  // Text is pure black or white, whichever reads best on each full-strength background. One Dark's segments are
  // all light enough to take black, including the purple one (black 7.1 against white 2.9).
  for (const background of [palette.location, palette.command, palette.activity, palette.branch]) {
    assert.equal(hex(palette.foreground(background)), "#000000");
  }
  assert.equal(hex(palette.foreground(color("#7b5bb6"))), "#ffffff");

  // The subdued text stays comfortable to read: 7 where the text allows it, otherwise as readable as the text.
  for (const background of [palette.command, palette.activity, palette.branch]) {
    const text = powerlineContrast(palette.foreground(background), background);
    const subdued = powerlineContrast(palette.secondary(background), background);
    assert.ok(subdued >= Math.min(7, text) - 1e-9, `${hex(background)}: subdued ${subdued.toFixed(2)} of ${text.toFixed(2)}`);
  }
});

test("lifts a segment colour just enough for its text to reach the default contrast", () => {
  const theme = oneDarkTheme();
  const tuned = powerlinePalette(theme, true);

  // Colours that already read well are the theme's own, untouched.
  assert.strictEqual(tuned.location, theme.text.feedback.info.base);
  assert.strictEqual(tuned.command, vividScaleColor(theme.hue.interactive));
  assert.strictEqual(tuned.branch, vividScaleColor(theme.categorical[0]));

  // One Dark's grey allows white only 4.9: it is darkened until white reads 7, keeping its hue.
  assert.ok(powerlineContrast(tuned.neutral, tuned.foreground(tuned.neutral)) >= 7);
  const [red, green, blue] = tuned.neutral.toInts();
  assert.ok(red < green && green < blue, `${hex(tuned.neutral)} keeps the bluish grey`);
  assert.ok(hex(tuned.neutral) !== "#6a717c");

  // Every segment reaches the default, and the subdued text with it.
  for (const background of [tuned.neutral, tuned.context(90), tuned.warning]) {
    assert.ok(powerlineContrast(background, tuned.foreground(background)) >= 7 - 1e-9, hex(background));
    assert.ok(powerlineContrast(background, tuned.secondary(background)) >= 7 - 1e-9, hex(background));
  }
});
