import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  dimPowerlineForeground,
  footerText,
  guardPowerlinePostProcess,
  powerlineContrast,
  powerlinePalette,
  powerlineStyle,
  promptFooterBeforeSidebar,
  readablePowerlineForeground,
  readablePowerlineTint,
  resolvePowerlineCells,
  footerTexts,
  runningPromptFooter,
  showsOwnText,
  stylePowerlineFooter,
} from "../dist/powerline.js";

const RIGHT_SEPARATOR = "";
const LEFT_SEPARATOR = "";

function color(id) {
  return { toInts: () => [id, 0, 0, 255] };
}

const rgba = (red, green, blue, alpha = 255) => ({ toInts: () => [red, green, blue, alpha] });

// Draws `part` of the fixture line the way OpenCode would: `id` is the red channel of its foreground colour.
function draw(buffer, line, part, id) {
  for (let from = line.indexOf(part); from >= 0; from = line.indexOf(part, from + part.length)) {
    for (let offset = 0; offset < part.length; offset += 1) buffer.buffers.fg[(from + offset) * 4] = id;
  }
  return buffer;
}

function fixture(text) {
  const width = [...text].length;
  const char = new Uint32Array(width);
  const fg = new Uint16Array(width * 4);
  [...text].forEach((value, index) => {
    char[index] = value.codePointAt(0);
    fg[index * 4] = 42;
    fg[index * 4 + 3] = 255;
  });
  return {
    width,
    height: 1,
    buffers: {
      char,
      fg,
      bg: new Uint16Array(width * 4),
    },
  };
}

function character(buffer, index) {
  return String.fromCodePoint(buffer.buffers.char[index]);
}

function background(buffer, index) {
  return buffer.buffers.bg[index * 4];
}

function foreground(buffer, index) {
  return buffer.buffers.fg[index * 4];
}

function palette(separators) {
  return {
    separators,
    foreground: () => color(1),
    // OpenCode draws a hint's emphasised half in the theme's `text.base`; fixtures draw everything else in another colour.
    primary: color(60),
    secondary: () => color(12),
    animation: (original) => original,
    hover: () => color(99),
    warning: color(11),
    transparent: color(0),
    location: color(2),
    branch: color(3),
    activity: color(4),
    context: (percentage) => color(percentage >= 90 ? 7 : percentage >= 80 ? 6 : 5),
    cost: color(8),
    command: color(9),
    neutral: color(10),
  };
}

test("styles the existing footer as theme-driven Powerline segments", () => {
  const location = "~/repo:main";
  const line = `${location}          ↓ 1 subagent · 217.5K (22%) · $280.34  ctrl+p commands`;
  const buffer = fixture(line);

  const count = stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    { x: 0, y: 0, width: location.length, height: 1 },
  );

  assert.equal(count, 5);
  const colon = line.indexOf(":");
  assert.equal(character(buffer, colon), RIGHT_SEPARATOR);
  assert.equal(background(buffer, 0), 2);
  assert.equal(background(buffer, colon + 1), 3);
  assert.equal(character(buffer, location.length), RIGHT_SEPARATOR);

  const activity = line.indexOf("↓");
  assert.equal(character(buffer, activity - 2), LEFT_SEPARATOR);
  assert.equal(background(buffer, activity - 1), 4);
  assert.equal(background(buffer, activity), 4);
  // The fixture draws the text subdued, the way OpenCode draws a hint's second half.
  assert.equal(foreground(buffer, activity), 12);

  const context = line.indexOf("217.5K");
  const cost = line.indexOf("$280.34");
  const command = line.indexOf("ctrl+p");
  assert.equal(background(buffer, context), 5);
  assert.equal(background(buffer, cost), 8);
  assert.equal(background(buffer, command), 9);
  assert.equal(character(buffer, line.indexOf("·")), LEFT_SEPARATOR);
});

test("uses warning and error context colors at the documented thresholds", () => {
  for (const [percentage, expected] of [[80, 6], [89.9, 6], [90, 7]]) {
    const line = `${percentage}%`;
    const buffer = fixture(line);
    stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());
    assert.equal(background(buffer, 0), expected);
  }
});

test("writes in pure black or white, whichever reads best on the segment", () => {
  const ints = (color) => color.toInts();
  // A light segment takes black and a dark one white, whatever the theme.
  assert.deepEqual(ints(readablePowerlineForeground(rgba(97, 175, 239), true)), [0, 0, 0, 255]);
  assert.deepEqual(ints(readablePowerlineForeground(rgba(97, 175, 239), false)), [0, 0, 0, 255]);
  assert.deepEqual(ints(readablePowerlineForeground(rgba(40, 90, 160), false)), [255, 255, 255, 255]);
  // A mid-tone reads about as well either way: the text stays on the theme's side.
  const rose = rgba(200, 70, 100);
  assert.ok(Math.abs(powerlineContrast(rose, rgba(0, 0, 0)) - powerlineContrast(rose, rgba(255, 255, 255))) < 0.5);
  assert.deepEqual(ints(readablePowerlineForeground(rose, false)), [0, 0, 0, 255]);
  assert.deepEqual(ints(readablePowerlineForeground(rose, true)), [255, 255, 255, 255]);
  // The theme's side is not followed where it would not read: black reaches only 4.4 on this red.
  assert.deepEqual(ints(readablePowerlineForeground(rgba(209, 56, 61), false)), [255, 255, 255, 255]);
  // Reading wins over the theme's side: on this grey, white (4.9) beats black (4.3) in a light theme too.
  assert.deepEqual(ints(readablePowerlineForeground(rgba(106, 113, 124), false)), [255, 255, 255, 255]);
  // The light theme's grey chip (#b5b5b5) takes black: 10.2 against 2.0 for white.
  assert.deepEqual(ints(readablePowerlineForeground(rgba(181, 181, 181), false)), [0, 0, 0, 255]);
  assert.deepEqual(ints(readablePowerlineForeground(rgba(181, 181, 181), true)), [0, 0, 0, 255]);
  // The dark theme's grey chip (#474747) takes white.
  assert.deepEqual(ints(readablePowerlineForeground(rgba(71, 71, 71), true)), [255, 255, 255, 255]);
});

test("uses the theme surface outside segments unless transparency is enabled", () => {
  const rgba = (red, green, blue, alpha = 255) => ({ toInts: () => [red, green, blue, alpha] });
  const background = rgba(40, 44, 52);
  const theme = {
    background: { base: background },
    text: {
      base: rgba(171, 178, 191),
      feedback: {
        info: { base: rgba(0, 0, 0) },
        success: { base: rgba(0, 0, 0) },
        warning: { base: rgba(0, 0, 0) },
        error: { base: rgba(0, 0, 0) },
      },
    },
    hue: { accent: {}, interactive: {}, neutral: {} },
    categorical: [],
  };
  assert.deepEqual(powerlinePalette(theme, false).transparent.toInts(), [40, 44, 52, 255]);
  assert.deepEqual(powerlinePalette(theme, true).transparent.toInts(), [0, 0, 0, 0]);
});

test("ignores OpenTUI internal glyph encodings outside the Unicode range", () => {
  const buffer = fixture("A B");
  buffer.buffers.char[1] = 0x110000;
  assert.doesNotThrow(() =>
    stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette()),
  );
});

test("uses OpenTUI-resolved text to split internally encoded separators", () => {
  const line = "10% · $2.00";
  const buffer = fixture(line);
  const separator = line.indexOf("·");
  buffer.buffers.char[separator] = 0x110000;
  const count = stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    undefined,
    [[...line]],
  );
  assert.equal(count, 2);
  assert.equal(character(buffer, separator), LEFT_SEPARATOR);
  assert.equal(background(buffer, line.indexOf("10%")), 5);
  assert.equal(background(buffer, line.indexOf("$2.00")), 8);
});

test("decodes OpenTUI internal glyphs and wide-cell continuations", () => {
  const width = 5;
  const buffer = {
    width,
    height: 1,
    buffers: {
      char: new Uint32Array(["A".codePointAt(0), 0x110000, 0x110001, 0xc0000000, "B".codePointAt(0)]),
      fg: new Uint16Array(width * 4),
      bg: new Uint16Array(width * 4),
    },
    getRealCharBytes: () => new TextEncoder().encode("A·🙂B\n"),
  };
  assert.deepEqual(resolvePowerlineCells(buffer), [["A", "·", "🙂", "\0", "B"]]);
});

test("adds balanced trailing padding without moving native footer text", () => {
  const content = "10% · $2.00";
  const buffer = fixture(`${content}  `);
  stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());
  assert.equal(background(buffer, content.length), 8);
  assert.equal(character(buffer, content.length), " ");
  assert.equal(background(buffer, content.length + 1), 0);
});

test("keeps one colored trailing space after cost and command text", () => {
  const location = "~/repo:main";
  const line = `$390.16  ctrl+p commands    ${location}`;
  const buffer = fixture(line);
  stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    { x: line.indexOf(location), y: 0, width: location.length, height: 1 },
  );

  const costEnd = line.indexOf("  ");
  const commandEnd = line.indexOf("    ", costEnd + 2);
  assert.equal(character(buffer, costEnd), " ");
  assert.equal(background(buffer, costEnd), 8);
  assert.equal(character(buffer, costEnd + 1), LEFT_SEPARATOR);
  assert.equal(character(buffer, costEnd + 2), " ");
  assert.equal(character(buffer, costEnd + 3), "c");
  assert.equal(background(buffer, commandEnd + 1), 9);
});

test("keeps one colored trailing space after the interrupt status", () => {
  const line = "esc interrupt      10%";
  const buffer = fixture(line);
  stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());

  const statusEnd = line.indexOf("      ");
  assert.equal(character(buffer, statusEnd), " ");
  assert.equal(background(buffer, statusEnd), 4);
  assert.equal(background(buffer, statusEnd + 1), 0);
});

test("preserves separators and repeated spaces inside the native location", () => {
  const location = "~/two  spaces·dot:main";
  const line = `${location}  10%`;
  const buffer = fixture(line);
  const count = stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    { x: 0, y: 0, width: location.length, height: 1 },
  );
  assert.equal(count, 2);
  assert.equal(character(buffer, location.indexOf("·")), "·");
  assert.equal(character(buffer, location.indexOf("  ")), " ");
  assert.equal(character(buffer, location.indexOf("  ") + 1), " ");
});

test("separates directory and branch with balanced padding when location space allows", () => {
  const value = "~/repo:main";
  const buffer = fixture(`${value}      `);
  stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    { x: 0, y: 0, width: buffer.width, height: 1 },
  );

  assert.equal(character(buffer, 0), " ");
  assert.equal(background(buffer, 0), 2);
  assert.equal(character(buffer, 7), " ");
  assert.equal(character(buffer, 8), RIGHT_SEPARATOR);
  assert.equal(character(buffer, 9), " ");
  assert.equal(background(buffer, 9), 3);
  assert.equal(character(buffer, 14), " ");
  assert.equal(background(buffer, 14), 3);
  assert.equal(character(buffer, 15), RIGHT_SEPARATOR);
});

test("keeps location and status distinct across a one-cell responsive gap", () => {
  const location = "~/repo:main";
  const line = `${location} 10%`;
  const buffer = fixture(line);
  const count = stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    { x: 0, y: 0, width: location.length, height: 1 },
  );
  assert.equal(count, 2);
  assert.equal(character(buffer, location.length), RIGHT_SEPARATOR);
  assert.equal(background(buffer, line.indexOf("10%")), 5);
});

test("disables Powerline processing after the first render failure", () => {
  let attempts = 0;
  const failures = [];
  const process = guardPowerlinePostProcess(
    () => {
      attempts += 1;
      throw new Error("broken frame");
    },
    (error) => failures.push(error),
  );

  process({});
  process({});
  assert.equal(attempts, 1);
  assert.equal(failures.length, 1);
  assert.match(failures[0].message, /broken frame/);
});

test("infers the main footer row when a continued session starts with the sidebar open", () => {
  assert.deepEqual(promptFooterBeforeSidebar({ x: 120, y: 38, width: 40, height: 1 }), {
    x: 0,
    y: 38,
    width: 120,
    height: 1,
  });
  assert.equal(promptFooterBeforeSidebar({ x: 0, y: 38, width: 40, height: 1 }), undefined);
});

test("finds the native running footer after the sidebar closes", () => {
  const buffer = fixture("◼ esc interrupt          47.3K (5%) · $385.87");
  assert.deepEqual(runningPromptFooter(buffer), {
    x: 0,
    y: 0,
    width: buffer.width,
    height: 1,
  });
  assert.equal(runningPromptFooter(fixture("esc to interrupt this example")), undefined);
  const armed = fixture("███ esc again to interrupt      10%");
  assert.deepEqual(runningPromptFooter(armed), { x: 0, y: 0, width: armed.width, height: 1 });
});

test("keeps OpenCode's two-tone hints on the segment", () => {
  const line = "ctrl+p commands";
  const buffer = draw(fixture(line), line, "ctrl+p", 60);
  stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());

  assert.equal(background(buffer, 0), 9);
  assert.equal(foreground(buffer, 0), 1);
  assert.equal(foreground(buffer, line.indexOf("commands")), 12);
});

test("keeps the agent colour of the native working animation", () => {
  const line = "▄▀█ esc interrupt";
  const buffer = draw(fixture(line), line, "esc", 60);
  for (let x = 0; x < 3; x += 1) {
    buffer.buffers.fg[x * 4] = 200;
    buffer.buffers.fg[x * 4 + 1] = 50;
    buffer.buffers.fg[x * 4 + 2] = 120;
  }
  stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());

  assert.deepEqual([...buffer.buffers.fg.slice(0, 4)], [200, 50, 120, 255]);
  assert.equal(background(buffer, 0), 4);
  assert.equal(foreground(buffer, line.indexOf("esc")), 1);
  assert.equal(foreground(buffer, line.indexOf("interrupt")), 12);
});

test("keeps the agent colour when the animation uses OpenCode's internal glyph encoding", () => {
  const line = "⬝■ esc interrupt";
  const buffer = fixture(line);
  for (let x = 0; x < 2; x += 1) {
    buffer.buffers.char[x] = 0x110000;
    buffer.buffers.fg[x * 4] = 198;
    buffer.buffers.fg[x * 4 + 1] = 120;
    buffer.buffers.fg[x * 4 + 2] = 221;
  }
  stylePowerlineFooter(
    buffer,
    { x: 0, y: 0, width: buffer.width, height: 1 },
    palette(),
    undefined,
    [[...line]],
  );

  assert.deepEqual([...buffer.buffers.fg.slice(0, 8)], [198, 120, 221, 255, 198, 120, 221, 255]);
  assert.equal(background(buffer, 0), 4);
});

test("turns the armed interrupt into a warning segment", () => {
  const line = "███ esc again to interrupt      10%";
  const buffer = draw(fixture(line), line, "esc", 60);
  const count = stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());

  assert.equal(count, 2);
  assert.equal(background(buffer, 0), 11);
  assert.equal(background(buffer, line.indexOf("again")), 11);
  // OpenCode draws the whole armed hint in one colour.
  assert.equal(foreground(buffer, line.indexOf("esc")), 1);
  assert.equal(foreground(buffer, line.indexOf("again")), 1);
  assert.equal(background(buffer, line.indexOf("10%")), 5);
});

test("highlights a clickable segment while the pointer is over it", () => {
  const line = "ctrl+g 2 subagents      10%";
  const rect = (buffer) => ({ x: 0, y: 0, width: buffer.width, height: 1 });
  const idle = fixture(line);
  stylePowerlineFooter(idle, rect(idle), palette());
  assert.equal(background(idle, line.indexOf("2")), 4);

  const hovered = draw(fixture(line), line, "ctrl+g 2 subagents", 60);
  stylePowerlineFooter(hovered, rect(hovered), palette());
  assert.equal(background(hovered, line.indexOf("2")), 99);
  assert.equal(foreground(hovered, line.indexOf("2")), 1);
  assert.equal(background(hovered, line.indexOf("10%")), 5);
});

test("highlights the location while the pointer is over it", () => {
  const location = "~/repo:main";
  const line = `${location}  10%`;
  const rect = (buffer) => ({ x: 0, y: 0, width: buffer.width, height: 1 });
  const area = { x: 0, y: 0, width: location.length, height: 1 };
  const idle = fixture(line);
  stylePowerlineFooter(idle, rect(idle), palette(), area);
  assert.equal(background(idle, 0), 2);
  assert.equal(background(idle, 9), 3);

  const hovered = draw(fixture(line), line, location, 60);
  stylePowerlineFooter(hovered, rect(hovered), palette(), area);
  assert.equal(background(hovered, 0), 99);
  assert.equal(background(hovered, 9), 99);
});

test("moves each character's colours with it when a command hint is padded", () => {
  const line = "$1.00  ctrl+p commands    ";
  const buffer = draw(fixture(line), line, "ctrl+p", 60);
  stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette());

  const shortcut = line.indexOf("ctrl+p") + 1;
  assert.equal(character(buffer, shortcut), "c");
  assert.equal(foreground(buffer, shortcut), 1);
  assert.equal(foreground(buffer, line.indexOf("commands") + 1), 12);
});

test("keeps the subdued half subdued when a padded hint is read through the resolved cell map", () => {
  // The TUI always passes the map of displayed characters, taken before the hint moves one cell to the right.
  const line = "$1.00  ctrl+p commands    ";
  const buffer = draw(fixture(line), line, "ctrl+p", 60);
  stylePowerlineFooter(buffer, { x: 0, y: 0, width: buffer.width, height: 1 }, palette(), undefined, [[...line]]);

  // Every letter of the label keeps the subdued colour, including the one that moved into a native blank.
  for (let offset = 0; offset < "commands".length; offset += 1) {
    assert.equal(character(buffer, line.indexOf("commands") + 1 + offset), "commands"[offset]);
    assert.equal(foreground(buffer, line.indexOf("commands") + 1 + offset), 12);
  }
});

test("dims the subdued half of a hint only as far as stays comfortable to read", () => {
  const background = rgba(40, 44, 52);
  const bright = rgba(245, 245, 245);
  const dim = dimPowerlineForeground(bright, background);
  assert.ok(powerlineContrast(dim, background) >= 7);
  assert.ok(powerlineContrast(dim, background) < powerlineContrast(bright, background));

  // Reading it matters more than keeping two tones: a text that cannot be dimmed to 7 is left as it is.
  const faint = rgba(120, 120, 120);
  assert.equal(dimPowerlineForeground(faint, background), faint);
  const moderate = rgba(173, 173, 173);
  assert.ok(powerlineContrast(moderate, background) >= 4.5 && powerlineContrast(moderate, background) < 7);
  assert.equal(dimPowerlineForeground(moderate, background), moderate);
});

test("pulls the animation colour toward black or white only when it cannot be read", () => {
  const background = rgba(40, 44, 52);
  const readable = rgba(220, 80, 140);
  assert.equal(readablePowerlineTint(readable, background), readable);

  const tint = readablePowerlineTint(rgba(45, 47, 51), background);
  assert.ok(powerlineContrast(tint, background) >= 3);
  assert.notDeepEqual(tint.toInts(), [45, 47, 51, 255]);
});

test("registers Powerline only when the v2 option is enabled", async () => {
  const source = await readFile(new URL("../src/tui-v2.tsx", import.meta.url), "utf8");
  assert.match(source, /context\.options\.powerline === true/);
  assert.match(source, /installPowerline\(context\)/);
  assert.match(source, /disposePowerline\?\.\(\)/);
});

test("styles native footer frames without registering layout claims", async () => {
  const source = await readFile(new URL("../src/powerline.tsx", import.meta.url), "utf8");
  assert.match(source, /root\.findDescendantById\("prompt\.footer\.location"\)/);
  assert.match(source, /root\.findDescendantById\("sidebar\.footer\.location"\)/);
  assert.match(source, /addPostProcessFn\(postProcess\)/);
  assert.doesNotMatch(source, /context\.ui\.slot|<Marker|width=\{0\}|height=\{0\}/);
});

test("reads the style options and falls back to the defaults", () => {
  assert.deepEqual(powerlineStyle({}), { separators: "classic", fill: "solid", contrast: 7 });
  assert.deepEqual(powerlineStyle({ powerlineSeparators: "angled", powerlineFill: "soft", powerlineContrast: 4.5 }), {
    separators: "angled",
    fill: "soft",
    contrast: 4.5,
  });
  assert.deepEqual(powerlineStyle({ powerlineSeparators: "arrow", powerlineFill: 3, powerlineContrast: "7" }), {
    separators: "classic",
    fill: "solid",
    contrast: 7,
  });
  // Text is never allowed less contrast than 4.5, whatever is asked for.
  assert.equal(powerlineStyle({ powerlineContrast: 2 }).contrast, 4.5);
  assert.equal(powerlineStyle({ powerlineContrast: 99 }).contrast, 21);
});

test("draws the chosen separator glyphs", () => {
  const location = "~/repo:main";
  const line = `${location}          ↓ 1 subagent · 217.5K (22%) · $280.34  ctrl+p commands`;
  const area = { x: 0, y: 0, width: location.length, height: 1 };
  // [right glyph, left glyph] for the classic arrows, the rounded caps and the leaning edges.
  for (const [separators, right, left] of [
    [undefined, 0xe0b0, 0xe0b2],
    ["rounded", 0xe0b4, 0xe0b6],
    ["angled", 0xe0b8, 0xe0be],
  ]) {
    const buffer = fixture(line);
    const count = stylePowerlineFooter(
      buffer,
      { x: 0, y: 0, width: buffer.width, height: 1 },
      palette(separators),
      area,
    );
    assert.equal(count, 5);
    assert.equal(character(buffer, location.indexOf(":")).codePointAt(0), right, `${separators}: directory into branch`);
    assert.equal(character(buffer, location.length).codePointAt(0), right, `${separators}: the location closes`);
    assert.equal(character(buffer, line.indexOf("·")).codePointAt(0), left, `${separators}: between status segments`);
    assert.equal(character(buffer, line.indexOf("↓") - 2).codePointAt(0), left, `${separators}: a status segment opens`);
  }
});

test("flat style gives each joint to the segment that follows and draws no caps", () => {
  const rect = (buffer) => ({ x: 0, y: 0, width: buffer.width, height: 1 });
  const line = "10% · $2.00  ";
  const buffer = fixture(line);
  stylePowerlineFooter(buffer, rect(buffer), palette("flat"));

  const separator = line.indexOf("·");
  assert.equal(character(buffer, separator), " ");
  assert.equal(background(buffer, separator), 8);
  assert.equal(background(buffer, separator - 1), 5);

  const leading = fixture("  10%");
  stylePowerlineFooter(leading, rect(leading), palette("flat"));
  assert.equal(character(leading, 1), " ");
  assert.equal(background(leading, 1), 0);

  const location = "~/repo:main";
  // A location area exactly as wide as its text keeps the layout without the extra padding.
  const area = { x: 0, y: 0, width: location.length, height: 1 };
  const closing = fixture(`${location}      `);
  stylePowerlineFooter(closing, rect(closing), palette("flat"), area);
  assert.equal(character(closing, location.length), " ");
  assert.equal(background(closing, location.length), 0);

  // Between directory and branch the flat joint is the first cell of the branch.
  const split = fixture(`${location}      `);
  stylePowerlineFooter(split, rect(split), palette("flat"), area);
  const colon = location.indexOf(":");
  assert.equal(character(split, colon), " ");
  assert.equal(background(split, colon), 3);
  assert.equal(character(split, colon + 1), "m");
});

test("soft fill tints the surface and writes in a readable shade of the segment colour", () => {
  const theme = {
    background: { base: rgba(40, 44, 52) },
    text: {
      base: rgba(171, 178, 191),
      muted: rgba(131, 137, 149),
      feedback: {
        info: { base: rgba(209, 154, 102) },
        success: { base: rgba(152, 195, 121) },
        warning: { base: rgba(229, 192, 123) },
        error: { base: rgba(224, 108, 117) },
      },
    },
    hue: {
      accent: { 400: rgba(86, 182, 194) },
      interactive: { 400: rgba(97, 175, 239) },
      neutral: { 400: rgba(106, 113, 124) },
    },
    categorical: [{ 400: rgba(198, 120, 221) }],
  };
  const surface = theme.background.base;
  const soft = powerlinePalette(theme, true, { separators: "classic", fill: "soft" });
  const solid = powerlinePalette(theme, true);
  const segments = [
    ["location", soft.location, solid.location],
    ["branch", soft.branch, solid.branch],
    ["activity", soft.activity, solid.activity],
    ["command", soft.command, solid.command],
    ["neutral", soft.neutral, solid.neutral],
    ["warning", soft.warning, solid.warning],
    ["context 10%", soft.context(10), solid.context(10)],
    ["context 85%", soft.context(85), solid.context(85)],
    ["context 95%", soft.context(95), solid.context(95)],
  ];
  for (const [name, tint, vivid] of segments) {
    // A tint sits between the surface and the full-strength colour.
    assert.ok(powerlineContrast(tint, surface) > 1.05, `${name}: tinted away from the surface`);
    assert.ok(powerlineContrast(tint, surface) < powerlineContrast(vivid, surface), `${name}: softer than solid`);
    assert.ok(powerlineContrast(soft.foreground(tint), tint) >= 4.5, `${name}: text reads`);
    assert.ok(powerlineContrast(soft.secondary(tint), tint) >= 4.5, `${name}: subdued text reads`);
  }
  // The text keeps the colour of its segment where that stays readable: the blue segment is written in blue.
  const ink = soft.foreground(soft.command).toInts();
  assert.ok(ink[2] > ink[0] && ink[2] > ink[1]);
  // A hovered segment is visibly lighter and is still written in its own colour, with enough contrast.
  const hovered = soft.hover(soft.command);
  assert.ok(powerlineContrast(hovered, soft.command) > 1.02);
  const hoverInk = soft.foreground(hovered).toInts();
  assert.ok(hoverInk[2] > hoverInk[0] && hoverInk[2] > hoverInk[1]);
  assert.ok(powerlineContrast(soft.foreground(hovered), hovered) >= 4.5);
  // Solid fill is unchanged: the theme colours themselves.
  assert.equal(solid.command, theme.hue.interactive[400]);
  assert.deepEqual(solid.location.toInts(), [209, 154, 102, 255]);
  assert.equal(solid.separators, "classic");
  assert.equal(solid.jointInk, false);
  assert.equal(soft.jointInk, true);
});

test("draws joints in the subdued text colour only when asked", () => {
  const rect = (buffer) => ({ x: 0, y: 0, width: buffer.width, height: 1 });
  const line = "10% · $2.00  ";
  const separator = line.indexOf("·");
  // A backward glyph is filled by the segment it opens, here the cost, on the colour of the segment it leaves.
  const plain = fixture(line);
  stylePowerlineFooter(plain, rect(plain), palette());
  assert.equal(foreground(plain, separator), 8);
  assert.equal(background(plain, separator), 5);

  const inked = fixture(line);
  stylePowerlineFooter(inked, rect(inked), { ...palette(), jointInk: true });
  assert.equal(foreground(inked, separator), 12);
  assert.equal(background(inked, separator), 5);
});

// A text element as OpenTUI has it: what it was created with in its content, and what the interface filled in
// while it ran in its root text node, as strings and nodes inside one another.
const createdEmpty = { content: { chunks: [{ text: "" }] }, getChildren: () => [] };
const filledWith = (...children) => ({ ...createdEmpty, rootTextNode: { children } });
const box = (...children) => ({ getChildren: () => children });

test("reads the text a footer element shows: filled in, created with it, or held by a child", () => {
  // Filled in while running, which is where the bars' path comes from.
  assert.equal(footerText(filledWith("~/opencode")), "~/opencode");
  assert.equal(footerText(filledWith("58", { children: [".3", { children: ["%"] }] })), "58.3%");
  // Created with its text, in chunks, in order and whatever their styles.
  assert.equal(
    footerText({ content: { chunks: [{ text: "58" }, { text: ".3" }, { text: "%" }] }, getChildren: () => [] }),
    "58.3%",
  );
  assert.equal(footerText({ content: "plain", getChildren: () => [] }), "plain");
  // A box that holds texts.
  assert.equal(footerText(box({ ...createdEmpty, rootTextNode: { children: ["main"] } }, filledWith(" "))), "main ");
  // Nothing shown is nothing, and does not throw.
  assert.equal(footerText(box()), "");
  assert.equal(footerText(createdEmpty), "");
});

test("the frame shows a footer's text when it is somewhere among its cells, spaces aside", () => {
  const path = "/tmp/opencode/powerline-diag/work";
  const cells = [...path];
  // The path alone, with the cells around it blank.
  assert.equal(showsOwnText([" ", ...cells, " ", " "], path), true);
  // Followed by more of the bar, a hint that shares its row.
  assert.equal(showsOwnText([...cells, " ", "c", "t", "r", "l"], path), true);
  // Preceded by other cells: OpenCode sets a text in from the edge of its element.
  assert.equal(showsOwnText(["1", "1", ".", "8", "K", " ", ...cells], path), true);
  // Something else where the text should be: a panel's own row.
  assert.equal(showsOwnText([..."Address"], path), false);
  // Blank cells where the text should be: a panel that draws nothing there.
  assert.equal(showsOwnText([" ", " ", " "], path), false);
  // Cut short by the edge of a panel, with the panel's text after it.
  assert.equal(showsOwnText([..."/tmp/opencode"], path), false);
  assert.equal(showsOwnText([..."/tmp/opencode/powerli", "[", "]", "Turn"], path), false);
  // Nothing to look for is nothing to find missing.
  assert.equal(showsOwnText([" ", " "], ""), true);
  assert.equal(showsOwnText(["Address"], "   "), true);
});

// A footer's row while the agent works, as the tree has it: a spinner that holds no text one can read, the
// hint, and the texts on the right.
function workingRow() {
  const at = (x, extra) => ({ screenX: x, visible: true, isDestroyed: false, getChildren: () => [], ...extra });
  const spinner = at(3, {});
  const hint = at(12, filledWith("esc interrupt"));
  const value = at(91, filledWith("11.8K (6%)"));
  const commands = at(103, filledWith("ctrl+p commands"));
  const branch = at(38, filledWith("main"));
  const left = { screenX: 2, visible: true, isDestroyed: false, getChildren: () => [spinner, hint, branch] };
  const right = { screenX: 91, visible: true, isDestroyed: false, getChildren: () => [value] };
  const footer = { screenX: 2, visible: true, isDestroyed: false, getChildren: () => [left, right, commands] };
  return { footer, left, right, spinner, hint, branch, value, commands };
}

test("lists the texts a footer shows, leftmost first, and nothing that holds no text", () => {
  const tree = workingRow();
  // The spinner is passed over: it shows a frame of an animation, which cannot be read and compared.
  assert.deepEqual(
    footerTexts(tree.footer).map((node) => footerText(node)),
    ["esc interrupt", "main", "11.8K (6%)", "ctrl+p commands"],
  );
  // Only the footer's own part of the row.
  assert.deepEqual(
    footerTexts(tree.left).map((node) => footerText(node)),
    ["esc interrupt", "main"],
  );
  // Hidden and destroyed elements are not shown, and neither is a footer that is.
  tree.hint.visible = false;
  tree.branch.isDestroyed = true;
  assert.deepEqual(footerTexts(tree.footer).map((node) => footerText(node)), ["11.8K (6%)", "ctrl+p commands"]);
  tree.footer.visible = false;
  assert.deepEqual(footerTexts(tree.footer), []);
  assert.deepEqual(footerTexts(undefined), []);
});
