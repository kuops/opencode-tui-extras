// The sidebar is 42 cells wide with 2 cells of padding on each side, and the slot that holds this panel keeps one
// more cell free on the right for the scrollbar, so the panel is 37 cells wide.
export const SIDEBAR_CONTENT_WIDTH = 37;
// The panel is two equal columns divided by a vertical rule, with this many blank cells on each side of the rule.
export const RULE_PADDING = 1;
// A gauge bar sits in the right column: set in two cells from the column's left edge, it runs to its right edge.
export const BAR_INDENT = 2;
export const BAR_WIDTH = 15;
// Each of the two columns.
export const COLUMN_WIDTH = (SIDEBAR_CONTENT_WIDTH - RULE_PADDING * 2 - 1) / 2;

/** The rule across a panel `width` cells wide, crossing the rule between the columns where the layout puts it. */
export function panelDivider(width: number): string {
  // The rule between the columns stands one padding cell right of the left column. Of an odd number of cells for
  // the two columns to share, the layout gives the extra one to the left column.
  const cross = RULE_PADDING + Math.ceil((width - RULE_PADDING * 2 - 1) / 2);
  const line = (cells: number) => "─".repeat(Math.max(0, cells));
  return `${line(cross)}┼${line(width - cross - 1)}`;
}

const INTEGER_FORMAT = new Intl.NumberFormat("en-US");
// Thousands, millions and billions, named the way token counts usually are.
const UNITS = ["", "K", "M", "B", "T"];

/** The count rounded and written with thousands separators; never negative and never `NaN`. */
export function formatInteger(value: number): string {
  return INTEGER_FORMAT.format(rounded(value));
}

/**
 * The count written in at most `room` cells: in full, with thousands separators, as long as that fits; otherwise
 * in thousands, millions and so on, with as many decimals as fit. A line of the panel is never too long for its
 * column.
 */
export function formatCount(value: number, room: number): string {
  const count = rounded(value);
  const full = INTEGER_FORMAT.format(count);
  if (full.length <= room) return full;
  for (let unit = 1; unit < UNITS.length; unit += 1) {
    for (let decimals = 2; decimals >= 0; decimals -= 1) {
      const number = (count / 1000 ** unit).toFixed(decimals);
      const text = number + UNITS[unit];
      // A count below its unit would read "0.1M"; the smaller unit, rounded up if need be, is the one to use.
      if (text.length <= room && Number(number) >= 1) return text;
    }
  }
  return "0";
}

function rounded(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

export interface TokenUsage {
  input?: unknown;
  output?: unknown;
  reasoning?: unknown;
  cache?: {
    read?: unknown;
    write?: unknown;
  };
}

export interface UsageBreakdown {
  total: number;
  input: number;
  hit: number;
  miss: number;
  write: number;
  output: number;
  thinking: number;
  response: number;
  hitRate: number;
  contextLimit: number;
  contextUsage: number;
  contextWidth: number;
  hitWidth: number;
  writeWidth: number;
  missWidth: number;
  emptyWidth: number;
  cost: number;
}

interface V2MessageMarker {
  id: string;
  type: string;
  status?: string;
  tokens?: TokenUsage;
}

export function safeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function tokenTotal(tokens: TokenUsage | undefined): number {
  return (
    safeNumber(tokens?.input) +
    safeNumber(tokens?.output) +
    safeNumber(tokens?.reasoning) +
    safeNumber(tokens?.cache?.read) +
    safeNumber(tokens?.cache?.write)
  );
}

export function latestV2UsageIndex(
  messages: ReadonlyArray<V2MessageMarker>,
  boundary?: string,
): number {
  const boundaryIndex = boundary
    ? messages.findIndex((message) => message.id === boundary)
    : -1;
  if (boundary && boundaryIndex === -1) return -1;
  const end = boundaryIndex === -1 ? messages.length : boundaryIndex;
  let compactionIndex = -1;
  for (let index = end - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.type === "compaction" && message.status === "completed") {
      compactionIndex = index;
      break;
    }
  }
  for (let index = end - 1; index > compactionIndex; index--) {
    const message = messages[index];
    if (message.type === "assistant" && message.tokens && tokenTotal(message.tokens) > 0) {
      return index;
    }
  }
  return -1;
}

export function calculateUsage(
  tokens: TokenUsage | undefined,
  contextLimitValue: unknown,
  costValue: unknown,
): UsageBreakdown {
  const miss = safeNumber(tokens?.input);
  const hit = safeNumber(tokens?.cache?.read);
  const write = safeNumber(tokens?.cache?.write);
  const response = safeNumber(tokens?.output);
  const thinking = safeNumber(tokens?.reasoning);
  const input = miss + hit + write;
  const output = response + thinking;
  const total = input + output;
  const hitRate = input > 0 ? (hit / input) * 100 : 0;
  const contextLimit = safeNumber(contextLimitValue);
  const contextUsage = contextLimit > 0 ? (total / contextLimit) * 100 : 0;
  const contextWidth = Math.min(
    BAR_WIDTH,
    Math.round((Math.max(0, contextUsage) / 100) * BAR_WIDTH),
  );
  const hitWidth = Math.min(BAR_WIDTH, Math.round((hit / Math.max(input, 1)) * BAR_WIDTH));
  const writeWidth = Math.min(
    BAR_WIDTH - hitWidth,
    Math.round((write / Math.max(input, 1)) * BAR_WIDTH),
  );
  const missWidth = input > 0 ? BAR_WIDTH - hitWidth - writeWidth : 0;

  return {
    total,
    input,
    hit,
    miss,
    write,
    output,
    thinking,
    response,
    hitRate,
    contextLimit,
    contextUsage,
    contextWidth,
    hitWidth,
    writeWidth,
    missWidth,
    emptyWidth: input > 0 ? 0 : BAR_WIDTH,
    cost: safeNumber(costValue),
  };
}
