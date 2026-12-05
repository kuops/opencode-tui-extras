/** @jsxImportSource @opentui/solid */
import type { Context } from "@opencode/plugin/tui/plugin";
import { createMemo } from "solid-js";
import { ContextUsage, type ThemePalette } from "./tui-shared.js";
import { installTransparency } from "./transparency.js";
import { latestV2UsageIndex } from "./usage.js";
import { McpSidebar } from "./mcp-sidebar.js";
import { installPowerline } from "./powerline.js";
import { vividScaleColor } from "./theme-scale.js";
import { installWorkingDirectoryMenu } from "./working-directory.js";
import { installSidebarScrollbar } from "./sidebar-scrollbar.js";
import {
  currentSkillsLocation,
  installNativeSkillCatalogRefresh,
  openSkillsManager,
  SkillsSidebar,
} from "./skills-sidebar.js";

function V2ContextUsage(props: { context: Context; sessionID: string }) {
  const messages = createMemo(() => props.context.data.session.message.list(props.sessionID));
  const session = createMemo(() => props.context.data.session.get(props.sessionID));
  const last = createMemo(() => {
    const list = messages();
    const index = latestV2UsageIndex(list, session()?.revert?.messageID);
    const message = list[index];
    return message?.type === "assistant" ? message : undefined;
  });
  const location = () => session()?.location ?? props.context.location ?? props.context.data.location.default();
  // Whether the detail is open is kept, so the panel comes back as it was left.
  const [view, updateView] = props.context.storage.store("context", { initial: { open: true } });

  const palette = (): ThemePalette => {
    const theme = props.context.theme;
    const categorical = theme.categorical[0];
    const accent = vividScaleColor(theme.hue.accent) ?? theme.hue.accent[200];
    return {
      text: theme.text.base,
      textMuted: theme.text.muted,
      info: theme.text.feedback.info.base,
      success: theme.text.feedback.success.base,
      error: theme.text.feedback.error.base,
      warning: theme.text.feedback.warning.base,
      secondary: vividScaleColor(categorical) ?? categorical[200],
      accent,
      border: theme.border.base,
    };
  };

  return (
    <ContextUsage
      palette={palette}
      open={() => view.open}
      onToggle={() => {
        void updateView((draft) => {
          draft.open = !draft.open;
        }).catch((error) => console.error("Failed to persist the Context panel state", error));
      }}
      source={{
        tokens: () => last()?.tokens,
        contextLimit: () => {
          const message = last();
          if (!message) return 0;
          return props.context.data.location.model
            .list(location())
            ?.find(
              (model) =>
                model.providerID === message.model.providerID && model.id === message.model.id,
            )?.limit.context;
        },
        cost: () => props.context.data.session.cost(props.sessionID),
      }}
    />
  );
}

export function setupV2(context: Context) {
  const disposeContext = context.options.context !== false
    ? context.ui.slot({
        prepend: "sidebar.content",
        render: (props) => <V2ContextUsage context={context} sessionID={props.sessionID} />,
      })
    : undefined;
  const disposeSidebarScrollbar = context.options.sidebarScrollbar === false
    ? installSidebarScrollbar(context)
    : undefined;
  const disposeTransparency = context.options.transparent === true
    ? installTransparency(context)
    : undefined;
  const disposeMcp = context.options.mcp === true
    ? context.ui.slot({
        append: "sidebar.content",
        render: (props) => <McpSidebar context={context} sessionID={props.sessionID} />,
      })
    : undefined;
  const disposeSkills = context.options.skills === true
    ? context.ui.slot({
        append: "sidebar.content",
        render: (props) => <SkillsSidebar context={context} sessionID={props.sessionID} />,
      })
    : undefined;
  const disposeSkillCatalogRefresh = context.options.skills === true
    ? installNativeSkillCatalogRefresh(context)
    : undefined;
  if (context.options.skills === true) {
    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "opencode-tui-extras.skills.manage",
          title: "Skills: Manage",
          description: "Enable or disable Skills for the current project",
          group: "Skills",
          palette: true,
          slash: { name: "skills-settings" },
          run: () => openSkillsManager(context, currentSkillsLocation(context)),
        },
      ],
    }));
  }
  const disposePowerline = context.options.powerline === true
    ? installPowerline(context)
    : undefined;
  const disposeWorkingDirectory = context.options.vscode === true
    ? installWorkingDirectoryMenu(context)
    : undefined;

  return () => {
    disposeSidebarScrollbar?.();
    disposeWorkingDirectory?.();
    disposePowerline?.();
    disposeTransparency?.();
    disposeContext?.();
    disposeSkillCatalogRefresh?.();
    disposeSkills?.();
    disposeMcp?.();
  };
}
