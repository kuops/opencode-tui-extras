import assert from "node:assert/strict";
import test from "node:test";
import {
  BAR_INDENT,
  BAR_WIDTH,
  calculateUsage,
  COLUMN_WIDTH,
  formatCount,
  latestV2UsageIndex,
  panelDivider,
  RULE_PADDING,
  tokenTotal,
  SIDEBAR_CONTENT_WIDTH,
} from "../dist/usage.js";

test("calculates the token breakdown and rates", () => {
  const tokens = {
    input: 200,
    output: 150,
    reasoning: 50,
    cache: { read: 700, write: 100 },
  };
  const usage = calculateUsage(tokens, 2_000, 0.125);

  assert.equal(tokenTotal(tokens), 1_200);
  assert.equal(usage.input, 1_000);
  assert.equal(usage.output, 200);
  assert.equal(usage.total, 1_200);
  assert.equal(usage.hitRate, 70);
  assert.equal(usage.contextUsage, 60);
  assert.equal(usage.cost, 0.125);
  assert.equal(usage.hitWidth + usage.writeWidth + usage.missWidth, BAR_WIDTH);
});

test("handles missing usage without NaN values", () => {
  const usage = calculateUsage(undefined, undefined, undefined);

  assert.equal(usage.total, 0);
  assert.equal(usage.hitRate, 0);
  assert.equal(usage.contextUsage, 0);
  assert.equal(usage.contextWidth, 0);
  assert.equal(usage.emptyWidth, BAR_WIDTH);
});

test("caps an overflowing context bar", () => {
  const usage = calculateUsage(
    { input: 150, output: 100, reasoning: 0, cache: { read: 0, write: 0 } },
    100,
    0,
  );

  assert.equal(usage.contextUsage, 250);
  assert.equal(usage.contextWidth, BAR_WIDTH);
});

test("keeps the two columns inside the sidebar", () => {
  // 42 cells, less 2 cells of padding on each side, less the cell the sidebar keeps for its scrollbar.
  assert.equal(SIDEBAR_CONTENT_WIDTH, 42 - 2 * 2 - 1);
  // Two equal columns, one on each side of the rule that divides them.
  const shared = SIDEBAR_CONTENT_WIDTH - RULE_PADDING * 2 - 1;
  assert.equal(shared % 2, 0);
  const column = shared / 2;
  assert.equal(COLUMN_WIDTH, column);
  // A gauge bar, set in from its column, runs to the column's right edge.
  assert.equal(BAR_INDENT + BAR_WIDTH, column);
  // A column holds the token detail's longest label beside a six-digit count, and its longest name beside a
  // percentage or the cost.
  assert.ok("  ■ Write".length + "999,999".length <= column);
  assert.ok("Cache hit".length + "100.0%".length <= column);
  assert.ok("Spent".length + "$9999.99".length <= column);
});

test("crosses the column rule where the layout puts it", () => {
  // The left column is 17 cells and the padding after it 1, so the rule between the columns is the 19th cell.
  assert.equal(panelDivider(SIDEBAR_CONTENT_WIDTH), `${"─".repeat(18)}┼${"─".repeat(18)}`);
  // A narrower or wider panel keeps the crossing in the middle; the left side takes the extra cell.
  assert.equal(panelDivider(15), `${"─".repeat(7)}┼${"─".repeat(7)}`);
  assert.equal(panelDivider(16), `${"─".repeat(8)}┼${"─".repeat(7)}`);
  // The rule spans the panel exactly, whatever its width.
  for (const width of [1, 2, 3, 16, 37, 60]) assert.equal([...panelDivider(width)].length, width);
});

test("writes a count in the cells its line has", () => {
  // In full, with thousands separators, as long as that fits.
  assert.equal(formatCount(492, 4), "492");
  assert.equal(formatCount(9_999, 5), "9,999");
  assert.equal(formatCount(1_234_567, 9), "1,234,567");
  // Otherwise in thousands or millions, with as many decimals as fit.
  assert.equal(formatCount(1_000, 4), "1.0K");
  assert.equal(formatCount(1_340, 4), "1.3K");
  assert.equal(formatCount(12_500, 4), "13K");
  assert.equal(formatCount(12_345, 5), "12.3K");
  assert.equal(formatCount(134_000, 4), "134K");
  assert.equal(formatCount(1_250_000, 4), "1.3M");
  // A count that rounds up to the next unit takes that unit's name.
  assert.equal(formatCount(999_600, 4), "1.0M");
  assert.equal(formatCount(999_600_000, 4), "1.0B");
  assert.equal(formatCount(2_500_000_000, 4), "2.5B");
  // Never longer than its line, never negative, never NaN.
  const values = [
    0, 999, 1_000, 9_999, 12_345, 99_999, 134_000, 999_600, 1_250_000, 123_456_789, 2_500_000_000, -5, Number.NaN,
  ];
  for (const room of [4, 5, 9]) {
    for (const value of values) assert.ok(formatCount(value, room).length <= room, `${value} in ${room}`);
  }
  assert.equal(formatCount(-5, 4), "0");
  assert.equal(formatCount(Number.NaN, 4), "0");
});

test("fills the cache bar exactly at every ratio", () => {
  // [cache hit, cache write, cache miss] in tokens; rounding must never leave a cell out or add one.
  const ratios = [
    [0, 0, 0],
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
    [999, 1, 0],
    [1, 999, 0],
    [0, 1, 999],
    [3, 3, 3],
    [1, 1, 1],
  ];
  for (const [hit, write, miss] of ratios) {
    const usage = calculateUsage({ input: miss, cache: { read: hit, write } }, 0, 0);
    const widths = [usage.hitWidth, usage.writeWidth, usage.missWidth, usage.emptyWidth];
    assert.deepEqual(
      widths.reduce((sum, width) => sum + width, 0),
      BAR_WIDTH,
      `hit ${hit}, write ${write}, miss ${miss}`,
    );
    for (const width of widths) assert.ok(width >= 0 && width <= BAR_WIDTH);
    // An empty cache bar is the track alone; otherwise the three parts share it.
    assert.equal(usage.emptyWidth > 0, hit + write + miss === 0);
  }
});

test("normalizes invalid and negative provider values", () => {
  const usage = calculateUsage(
    {
      input: -10,
      output: Number.NaN,
      reasoning: Number.POSITIVE_INFINITY,
      cache: { read: 5, write: -2 },
    },
    -100,
    -1,
  );

  assert.equal(usage.total, 5);
  assert.equal(usage.input, 5);
  assert.equal(usage.contextLimit, 0);
  assert.equal(usage.cost, 0);
});

test("selects v2 usage after compaction and before a revert boundary", () => {
  const tokens = (input) => ({ input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });
  const messages = [
    { id: "a", type: "assistant", tokens: tokens(10) },
    { id: "compact", type: "compaction", status: "completed" },
    { id: "b", type: "assistant", tokens: tokens(20) },
    { id: "c", type: "assistant", tokens: tokens(30) },
  ];

  assert.equal(latestV2UsageIndex(messages), 3);
  assert.equal(latestV2UsageIndex(messages, "c"), 2);
  assert.equal(latestV2UsageIndex(messages, "missing"), -1);
  assert.equal(latestV2UsageIndex(messages, "b"), -1);
});
