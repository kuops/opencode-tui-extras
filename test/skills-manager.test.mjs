import assert from "node:assert/strict";
import test from "node:test";
import { dialogRowCommands, openSkillsManager } from "../dist/skills-sidebar.js";

const location = { directory: "/repo" };

function skill(id, extra = {}) {
  return { id, name: id.toUpperCase(), path: `/skills/${id}/SKILL.md`, disabled: false, ...extra };
}

// Drives openSkillsManager with a fake client, dialog and toast API. The
// dialog promise is settled by the test, like Enter or Escape would.
function harness(skills, { failList = false, failSet = false, failSync = false } = {}) {
  const state = {
    skills: skills.map((item) => ({ ...item })),
    setCalls: [],
    toasts: [],
    alerts: [],
    selects: [],
    syncs: 0,
    invalidates: 0,
    dispatched: [],
    frameListeners: [],
    available: ["dialog.select.home", "dialog.select.next"],
  };
  let settle;
  const dialog = new Promise((resolve) => {
    settle = resolve;
  });
  const context = {
    client: {
      rpc: () => ({
        list: async () => {
          if (failList) throw new Error("no handler");
          return { skills: state.skills.map((item) => ({ ...item })) };
        },
        setDisabled: async ({ id, disabled }) => {
          state.setCalls.push({ id, disabled });
          if (failSet) throw new Error("boom");
          state.skills = state.skills.map((item) => (item.id === id ? { ...item, disabled } : item));
          return { skills: state.skills.map((item) => ({ ...item })) };
        },
      }),
    },
    ui: {
      toast: { show: (toast) => state.toasts.push(toast) },
      dialog: {
        select: (config) => {
          state.selects.push(config);
          return dialog;
        },
        alert: async (config) => {
          state.alerts.push(config);
        },
      },
    },
    data: {
      location: {
        skill: {
          invalidate: () => {
            state.invalidates += 1;
          },
          sync: async () => {
            state.syncs += 1;
            if (failSync) throw new Error("sync failed");
          },
        },
      },
    },
    keymap: {
      commands: () => state.available.map((id) => ({ id })),
      dispatch: (id) => state.dispatched.push(id),
    },
    renderer: {
      once: (_event, listener) => {
        state.frameListeners.push(listener);
      },
    },
  };
  return { context, state, close: (value) => settle(value) };
}

async function settle() {
  for (let index = 0; index < 12; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

async function open(harnessValue, initial) {
  const run = openSkillsManager(harnessValue.context, location, initial);
  await settle();
  // Wrap the promise: returning it from an async function would make the
  // caller wait for the manager itself to finish.
  return { run };
}

test("toggles rows in place without reopening the dialog or toasting", async () => {
  const fake = harness([skill("a"), skill("b"), skill("c", { autoinvoke: false })]);
  const { run } = await open(fake, "a");

  assert.equal(fake.state.selects.length, 1);
  const config = fake.state.selects[0];
  // No "current" row: it would be marked with a dot that never follows.
  assert.equal(config.current, undefined);
  assert.deepEqual(fake.state.dispatched, ["dialog.select.home"]);
  assert.deepEqual(
    config.options.map((option) => option.footer),
    ["Enabled ✓", "Enabled ✓", "Manual →"],
  );
  assert.equal(config.actions[0].bind, "space");
  const toggle = config.actions[0].onTrigger;

  toggle("a");
  await settle();
  assert.deepEqual(fake.state.setCalls, [{ id: "a", disabled: true }]);
  assert.equal(config.options[0].footer, "Disabled ○");
  assert.equal(fake.state.syncs, 1);
  assert.equal(fake.state.invalidates, 1);

  toggle("a");
  await settle();
  toggle("b");
  await settle();
  assert.deepEqual(fake.state.setCalls, [
    { id: "a", disabled: true },
    { id: "a", disabled: false },
    { id: "b", disabled: true },
  ]);
  assert.deepEqual(
    config.options.map((option) => option.footer),
    ["Enabled ✓", "Disabled ○", "Manual →"],
  );
  assert.deepEqual(
    config.options.map((option) => option.value),
    ["a", "b", "c"],
  );

  // The dialog was opened once and nothing was announced while toggling.
  assert.equal(fake.state.selects.length, 1);
  assert.equal(fake.state.toasts.length, 0);

  fake.close(undefined);
  await run;
  assert.equal(fake.state.setCalls.length, 3);
});

test("Enter toggles the submitted row once and closes the dialog", async () => {
  const fake = harness([skill("a"), skill("b")]);
  const { run } = await open(fake);

  fake.close("b");
  await run;
  assert.deepEqual(fake.state.setCalls, [{ id: "b", disabled: true }]);
  assert.equal(fake.state.selects.length, 1);
  assert.equal(fake.state.toasts.length, 0);
});

test("queues rapid toggles so each one builds on the previous result", async () => {
  const fake = harness([skill("a")]);
  const { run } = await open(fake);
  const toggle = fake.state.selects[0].actions[0].onTrigger;

  toggle("a");
  toggle("a");
  fake.close("a");
  await run;

  assert.deepEqual(fake.state.setCalls, [
    { id: "a", disabled: true },
    { id: "a", disabled: false },
    { id: "a", disabled: true },
  ]);
  assert.equal(fake.state.selects[0].options[0].footer, "Disabled ○");
  assert.equal(fake.state.toasts.length, 0);
});

test("announces failures only", async () => {
  const missing = harness([skill("a")], { failList: true });
  await open(missing);
  assert.equal(missing.state.selects.length, 0);
  assert.equal(missing.state.toasts[0].title, "Skills unavailable");
  assert.match(missing.state.toasts[0].message, /server plugin/);

  const empty = harness([]);
  await open(empty);
  assert.equal(empty.state.alerts[0].title, "Manage Skills");
  assert.equal(empty.state.selects.length, 0);

  const failing = harness([skill("a")], { failSet: true });
  const { run: failingRun } = await open(failing);
  failing.state.selects[0].actions[0].onTrigger("a");
  await settle();
  assert.equal(failing.state.selects[0].options[0].footer, "Enabled ✓");
  assert.equal(failing.state.toasts.length, 1);
  assert.equal(failing.state.toasts[0].title, "Could not update Skill");
  failing.close(undefined);
  await failingRun;

  const stale = harness([skill("a")], { failSync: true });
  const { run: staleRun } = await open(stale);
  stale.state.selects[0].actions[0].onTrigger("a");
  await settle();
  assert.equal(stale.state.selects[0].options[0].footer, "Disabled ○");
  assert.equal(stale.state.toasts.length, 1);
  assert.equal(stale.state.toasts[0].title, "Skill disabled");
  assert.equal(stale.state.toasts[0].variant, "warning");
  stale.close(undefined);
  await staleRun;
});

test("moves the highlight onto the clicked row instead of marking it as current", async () => {
  const clicked = harness([skill("a"), skill("b"), skill("c")]);
  const { run } = await open(clicked, "c");
  assert.equal(clicked.state.selects[0].current, undefined);
  assert.deepEqual(clicked.state.dispatched, ["dialog.select.home", "dialog.select.next", "dialog.select.next"]);
  clicked.close(undefined);
  await run;

  // Nothing to move to when no row was clicked or the row is gone.
  const plain = harness([skill("a")]);
  const plainRun = await open(plain);
  assert.deepEqual(plain.state.dispatched, []);
  plain.close(undefined);
  await plainRun.run;

  const gone = harness([skill("a")]);
  const goneRun = await open(gone, "missing");
  assert.deepEqual(gone.state.dispatched, []);
  assert.equal(gone.state.frameListeners.length, 0);
  gone.close(undefined);
  await goneRun.run;
});

test("waits for the dialog's navigation commands before moving the highlight", async () => {
  const late = harness([skill("a"), skill("b")]);
  late.state.available = [];
  const { run } = await open(late, "b");
  assert.deepEqual(late.state.dispatched, []);

  late.state.available = ["dialog.select.home", "dialog.select.next"];
  const listeners = [...late.state.frameListeners];
  for (const listener of listeners) listener();
  assert.deepEqual(late.state.dispatched, ["dialog.select.home", "dialog.select.next"]);

  // Later frames must not move the highlight again.
  for (const listener of listeners) listener();
  assert.equal(late.state.dispatched.length, 2);

  late.close(undefined);
  await run;
});

test("builds navigation commands from a row index", () => {
  assert.deepEqual(dialogRowCommands(-1), []);
  assert.deepEqual(dialogRowCommands(1.5), []);
  assert.deepEqual(dialogRowCommands(0), ["dialog.select.home"]);
  assert.deepEqual(dialogRowCommands(2), ["dialog.select.home", "dialog.select.next", "dialog.select.next"]);
});
