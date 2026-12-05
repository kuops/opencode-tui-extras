/** @jsxImportSource @opentui/solid */
import type { Context } from "@opencode/plugin/tui/plugin";
import { createEffect, createMemo, createResource, For, onCleanup, Show } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import {
  managedSkills,
  skillCounts,
  skillStatusLabel,
  type ManagedSkill,
  type SkillDescriptor,
} from "./skills-model.js";
import { SkillsRpc } from "./skills-rpc.js";

type Location = ReturnType<Context["data"]["location"]["default"]>;

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function sameLocation(left: Location | undefined, right: Location) {
  if (!left) return true;
  return left.directory === right.directory && left.workspaceID === right.workspaceID;
}

function skillDescriptor(skill: {
  id: unknown;
  name: unknown;
  description?: string;
  autoinvoke?: boolean;
  path: unknown;
}): SkillDescriptor {
  return {
    id: String(skill.id),
    name: String(skill.name),
    description: skill.description,
    autoinvoke: skill.autoinvoke,
    path: String(skill.path),
  };
}

async function rpcSkills(context: Context, location: Location) {
  const rpc = context.client.rpc(SkillsRpc);
  const result = await rpc.list({}, { location }) as { skills: ManagedSkill[] };
  return result.skills;
}

/**
 * Rows for the sidebar. The Skills come from the TUI's own catalog, the one the native `/skills` picker reads,
 * so the section shows what the agent sees. The server plugin removes disabled Skills from that catalog, so
 * it supplies their rows and says which Skills are disabled.
 */
export function sidebarSkills(visible: readonly SkillDescriptor[], server: readonly ManagedSkill[]) {
  const disabled = server.filter((skill) => skill.disabled);
  const removed = disabled.filter((skill) => !visible.some((item) => item.id === skill.id));
  return managedSkills([...visible, ...removed], disabled.map((skill) => skill.id));
}

/**
 * Like the native MCP sidebar: two rows or fewer are never folded away. A section that was folded when it had
 * more rows therefore opens by itself once it has fewer, instead of showing a summary above an open list.
 */
export function skillsFold(count: number, open: boolean) {
  const foldable = count > 2;
  return { foldable, expanded: !foldable || open };
}

export function skillDialogStatus(skill: ManagedSkill) {
  if (skill.disabled) return "Disabled ○";
  if (skill.autoinvoke === false) return "Manual →";
  return "Enabled ✓";
}

export function skillDialogOptions(skills: readonly ManagedSkill[]) {
  return skills.map((skill) => ({
    title: skill.name,
    value: skill.id,
    footer: skillDialogStatus(skill),
  }));
}

/** Key commands that move a dialog's highlight onto the row at `index`. */
export function dialogRowCommands(index: number) {
  if (!Number.isInteger(index) || index < 0) return [];
  return ["dialog.select.home", ...Array.from({ length: index }, () => "dialog.select.next")];
}

export async function syncNativeSkillCatalog(context: Context, location: Location) {
  context.data.location.skill.invalidate(location);
  await context.data.location.skill.sync(location);
}

export function installNativeSkillCatalogRefresh(context: Context) {
  return context.data.on("skill.updated", (event) => {
    // OpenCode's native data cache already handles location-scoped events. Skill
    // reloads currently emit a locationless event, which that cache ignores.
    if (event.location) return;
    void syncNativeSkillCatalog(context, currentSkillsLocation(context)).catch((error) => {
      console.warn("[opencode-tui-extras] Failed to refresh native Skill catalog:", error);
    });
  });
}

export async function openSkillsManager(context: Context, location: Location, initial?: string) {
  const rpc = context.client.rpc(SkillsRpc);
  let skills: ManagedSkill[];
  try {
    skills = await rpcSkills(context, location);
  } catch (error) {
    context.ui.toast.show({
      title: "Skills unavailable",
      message: `Load the server plugin to manage Skills: ${errorMessage(error)}`,
      variant: "error",
    });
    return;
  }

  if (skills.length === 0) {
    await context.ui.dialog.alert({ title: "Manage Skills", message: "No Skills were found for this project." });
    return;
  }

  // Like the native MCP dialog, the list stays open and its rows update in
  // place. Closing and reopening it for every toggle flashes the screen, and
  // a toast on every toggle is noise, so only failures are announced.
  const [options, setOptions] = createStore(skillDialogOptions(skills));
  let pending = Promise.resolve();
  const toggle = (id: string) => {
    // One toggle at a time, so each request builds on the previous result.
    pending = pending.then(async () => {
      const skill = skills.find((item) => item.id === id);
      if (!skill) return;
      try {
        const result = await rpc.setDisabled({ id: skill.id, disabled: !skill.disabled }, { location }) as { skills: ManagedSkill[] };
        skills = result.skills;
        setOptions(reconcile(skillDialogOptions(skills), { key: "value" }));
      } catch (error) {
        context.ui.toast.show({
          title: "Could not update Skill",
          message: errorMessage(error),
          variant: "error",
        });
        return;
      }
      try {
        await syncNativeSkillCatalog(context, location);
      } catch (error) {
        context.ui.toast.show({
          title: skill.disabled ? "Skill enabled" : "Skill disabled",
          message: `${skill.name} was updated, but /skills and @ completion could not refresh: ${errorMessage(error)}`,
          variant: "warning",
        });
      }
    });
    return pending;
  };

  // The dialog marks its `current` row with a dot that never follows the
  // highlight. Open without one and move the highlight onto the clicked row
  // instead, the same way the MCP sidebar does for the native MCP dialog.
  const commands = dialogRowCommands(skills.findIndex((item) => item.id === initial));
  let focused = false;
  const focus = () => {
    if (focused || commands.length === 0) return;
    const available = new Set(context.keymap.commands().map((command) => command.id));
    if (!commands.every((command) => available.has(command))) return;
    focused = true;
    for (const command of commands) context.keymap.dispatch(command);
  };
  if (commands.length > 0) {
    context.renderer.once("frame", focus);
    queueMicrotask(focus);
  }

  const selected = await context.ui.dialog.select<string>({
    title: "Skills",
    placeholder: "Search skills",
    options,
    actions: [{ bind: "space", title: "toggle", onTrigger: (value) => void toggle(value) }],
  });
  // Enter toggles the submitted row once and closes the dialog; Escape just closes it.
  if (selected !== undefined) await toggle(selected);
}

export function currentSkillsLocation(context: Context): Location {
  const route = context.ui.router.current();
  if (route.type === "session") {
    const location = context.data.session.get(route.sessionID)?.location;
    if (location) return location;
  }
  return context.location ?? context.data.location.default();
}

function statusColor(context: Context, skill: ManagedSkill) {
  if (skill.disabled) return context.theme.text.muted;
  if (skill.autoinvoke === false) return context.theme.text.feedback.warning.base;
  return context.theme.text.feedback.success.base;
}

export function SkillsSidebar(props: { context: Context; sessionID: string }) {
  const [view, updateView] = props.context.storage.store("skills-sidebar", { initial: { open: true } });
  const session = createMemo(() => props.context.data.session.get(props.sessionID));
  const location = () => session()?.location ?? props.context.location ?? props.context.data.location.default();
  // The server plugin's view: which Skills are disabled, and the rows it removed from the TUI's catalog.
  const [server, { refetch }] = createResource(location, (value) =>
    rpcSkills(props.context, value).catch(() => []),
  );
  const list = createMemo(() =>
    sidebarSkills(
      (props.context.data.location.skill.list(location()) ?? []).map(skillDescriptor),
      server() ?? [],
    ),
  );
  const counts = createMemo(() => skillCounts(list()));
  // Like the native `/skills` picker, read the catalog if it is not loaded yet for this location.
  createEffect(() => {
    if (props.context.data.location.skill.list(location())) return;
    void props.context.data.location.skill.sync(location()).catch(() => {});
  });
  // A plugin reload re-creates this section while the server is still registering its Skills again, so the
  // first read can miss some of them. Read once more once that has settled.
  const settled = setTimeout(() => void refetch(), 2000);
  onCleanup(() => clearTimeout(settled));
  const fold = createMemo(() => skillsFold(list().length, view.open));

  const stop = props.context.data.on("skill.updated", (event) => {
    if (!sameLocation(event.location, location())) return;
    void refetch();
  });
  onCleanup(stop);

  const openManager = (id?: string) => {
    void openSkillsManager(props.context, location(), id);
  };

  return (
    <Show when={list().length > 0}>
      <box>
        <box
          flexDirection="row"
          gap={1}
          onMouseDown={() => {
            if (!fold().foldable) return;
            void updateView((draft) => {
              draft.open = !draft.open;
            }).catch((error) => console.error("Failed to persist Skills sidebar state", error));
          }}
        >
          <Show when={fold().foldable}>
            <text fg={props.context.theme.text.base}>{view.open ? "▼" : "▶"}</text>
          </Show>
          <text fg={props.context.theme.text.base}>
            <b>Skills</b>
            <Show when={!fold().expanded}>
              <span style={{ fg: props.context.theme.text.muted }}>
                {` (${counts().enabled} on${counts().disabled ? `, ${counts().disabled} off` : ""})`}
              </span>
            </Show>
          </text>
        </box>
        <Show when={fold().expanded}>
          <For each={list()}>
            {(skill) => (
              <box flexDirection="row" gap={1} minWidth={0} onMouseUp={() => openManager(skill.id)}>
                <text flexShrink={0} fg={statusColor(props.context, skill)}>•</text>
                <text fg={props.context.theme.text.base} wrapMode="none" truncate flexGrow={1} flexShrink={1} minWidth={0}>
                  <b>{skill.name}</b>
                </text>
                <text fg={statusColor(props.context, skill)} wrapMode="none" flexShrink={0}>
                  {skillStatusLabel(skill)}
                </text>
              </box>
            )}
          </For>
        </Show>
      </box>
    </Show>
  );
}
