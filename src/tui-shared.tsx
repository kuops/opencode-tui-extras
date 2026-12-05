/** @jsxImportSource @opentui/solid */
import type { RGBA } from "@opentui/core";
import { createMemo, createSignal, Show } from "solid-js";
import {
  BAR_INDENT,
  BAR_WIDTH,
  calculateUsage,
  COLUMN_WIDTH,
  formatCount,
  formatInteger,
  panelDivider,
  RULE_PADDING,
  SIDEBAR_CONTENT_WIDTH,
  type TokenUsage,
} from "./usage.js";
import type { JSX } from "solid-js";

// The rule between the two columns: one cell for each row of the band it runs down.
const columnRule = (rows: number) => Array.from({ length: rows }, () => "│").join("\n");

export interface ThemePalette {
  text: RGBA;
  textMuted: RGBA;
  info: RGBA;
  success: RGBA;
  error: RGBA;
  warning: RGBA;
  secondary: RGBA;
  accent: RGBA;
  border: RGBA;
}

export interface UsageSource {
  tokens: () => TokenUsage | undefined;
  contextLimit: () => unknown;
  cost: () => unknown;
}

export function ContextUsage(props: {
  palette: () => ThemePalette;
  source: UsageSource;
  /** Whether the detail is showing, and how that is changed. */
  open: () => boolean;
  onToggle: () => void;
}) {
  const theme = props.palette;
  const open = () => props.open();
  // The rule across the panel spans it; the exact width arrives with the first layout, so start from the sidebar's.
  const [panelWidth, setPanelWidth] = createSignal(SIDEBAR_CONTENT_WIDTH);
  let panel: any;
  const usage = createMemo(() =>
    calculateUsage(props.source.tokens(), props.source.contextLimit(), props.source.cost()),
  );

  // A line of the token detail: its symbol and name, then the count at the right edge of the column, a cell at
  // least away from the name. A count too long for the space beside its name is shortened, never run into the rule.
  const row = (
    label: string,
    value: number,
    color: RGBA,
    indent = false,
    symbol = "■",
  ) => {
    const room = COLUMN_WIDTH - (indent ? 2 : 0) - (symbol.length + 1 + label.length) - 1;
    return (
      <box flexDirection="row" width="100%" paddingLeft={indent ? 2 : 0}>
        <text flexShrink={0} fg={theme().textMuted}>
          <span style={{ fg: color }}>{symbol}</span> {label}
        </text>
        <box flexGrow={1} />
        <text flexShrink={0} fg={theme().textMuted}>
          {formatCount(value, room)}
        </text>
      </box>
    );
  };
  // A line of the gauges and the totals: its name, then the value at the right edge of the column.
  const line = (name: string, value: JSX.Element) => (
    <box flexDirection="row" width="100%">
      <text flexShrink={0} fg={theme().textMuted}>
        {name}
      </text>
      <box flexGrow={1} />
      <text flexShrink={0} fg={theme().textMuted}>
        {value}
      </text>
    </box>
  );
  const contextColor = () =>
    usage().contextUsage >= 90
      ? theme().error
      : usage().contextUsage >= 80
        ? theme().warning
        : theme().success;
  // A gauge in the right column: its name and percentage on one row, its bar on the next. Both gauges are drawn
  // this way, so their bars start in the same cell and are the same length. The bar is set in by its row's left
  // padding rather than by spaces: a text node stretched to the column's width wraps at its spaces as soon as its
  // content fills the column, which would put the bar on the row below the indent.
  const gauge = (name: string, color: RGBA, percent: string, bar: JSX.Element) => (
    <box flexDirection="column" width="100%">
      {line(name, <span style={{ fg: color }}>{percent}</span>)}
      <box flexDirection="row" width="100%" paddingLeft={BAR_INDENT}>
        <text flexShrink={0}>{bar}</text>
      </box>
    </box>
  );
  // A band of the two columns: rows of the token detail on the left, the rule, rows of the gauges on the right.
  // Both columns take the same number of rows, so the rule runs the full height of the band.
  const band = (rows: number, left: JSX.Element, right: JSX.Element) => (
    <box flexDirection="row" width="100%" gap={RULE_PADDING}>
      <box flexGrow={1} flexBasis={0} flexDirection="column">
        {left}
      </box>
      <text flexShrink={0} fg={theme().border}>
        {columnRule(rows)}
      </text>
      <box flexGrow={1} flexBasis={0} flexDirection="column">
        {right}
      </box>
    </box>
  );

  return (
    <box
      ref={panel}
      gap={0}
      width="100%"
      onSizeChange={() => {
        const width = Math.max(1, panel?.width ?? SIDEBAR_CONTENT_WIDTH);
        setPanelWidth((current) => (current === width ? current : width));
      }}
    >
      <box
        flexDirection="row"
        width="100%"
        gap={1}
        onMouseDown={() => props.onToggle()}
      >
        <text flexShrink={0} fg={theme().text}>
          {open() ? "▼" : "▶"}
        </text>
        <text fg={theme().text}>
          <b>Context</b>
          <Show when={!open()}>
            <span style={{ fg: contextColor() }}>
              {` (${usage().contextUsage.toFixed(1)}%)`}
            </span>
          </Show>
        </text>
      </box>
      <Show when={open()}>
        {band(
          4,
          <>
            {row("Input", usage().input, theme().info, false, "↓")}
            {row("Hit", usage().hit, theme().success, true)}
            {row("Miss", usage().miss, theme().error, true)}
            {row("Write", usage().write, theme().warning, true)}
          </>,
          <>
            {gauge(
              "Usage",
              contextColor(),
              `${usage().contextUsage.toFixed(1)}%`,
              <>
                <span style={{ fg: contextColor() }}>{"━".repeat(usage().contextWidth)}</span>
                <span style={{ fg: theme().border }}>
                  {"━".repeat(BAR_WIDTH - usage().contextWidth)}
                </span>
              </>,
            )}
            {gauge(
              "Cache hit",
              theme().success,
              `${usage().hitRate.toFixed(1)}%`,
              <>
                <span style={{ fg: theme().success }}>{"━".repeat(usage().hitWidth)}</span>
                <span style={{ fg: theme().warning }}>{"━".repeat(usage().writeWidth)}</span>
                <span style={{ fg: theme().error }}>{"━".repeat(usage().missWidth)}</span>
                <span style={{ fg: theme().border }}>{"━".repeat(usage().emptyWidth)}</span>
              </>,
            )}
          </>,
        )}
        {/* The rule across the panel: the input half of the detail and the gauges above it, the rest below. */}
        <text flexShrink={0} fg={theme().border}>
          {panelDivider(panelWidth())}
        </text>
        {band(
          3,
          <>
            {row("Output", usage().output, theme().secondary, false, "↑")}
            {row("Thinking", usage().thinking, theme().accent, true)}
            {row("Response", usage().response, theme().textMuted, true)}
          </>,
          <>
            {/* The context limit that the usage gauge is a share of; unknown when it cannot be looked up. On the
              row level with the output group's first row, it lets the totals end level with the detail. */}
            {line("Limit", usage().contextLimit > 0 ? formatInteger(usage().contextLimit) : "n/a")}
            {line("Used", formatInteger(usage().total))}
            {line(
              "Spent",
              <>
                <span style={{ fg: theme().warning }}>$</span>
                {usage().cost.toFixed(2)}
              </>,
            )}
          </>,
        )}
      </Show>
    </box>
  );
}
