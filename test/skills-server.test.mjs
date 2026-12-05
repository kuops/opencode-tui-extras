import assert from "node:assert/strict";
import test from "node:test";
import { disabledSkillsStorageKey, installSkillsServer } from "../dist/skills-server.js";

const skill = (id) => ({
  id,
  name: id.toUpperCase(),
  description: `${id} description`,
  path: `/skills/${id}/SKILL.md`,
  content: `# ${id}`,
});

// A stand-in for OpenCode's Skill pipeline: a base catalog plus transforms applied in registration order,
// where each transform sees the catalog as the transforms before it left it.
function fakeContext(initialDisabled = []) {
  const stored = new Map([[disabledSkillsStorageKey("project-1"), initialDisabled]]);
  const base = [skill("alpha"), skill("beta")];
  const transforms = [];
  const registrations = [];
  const events = [];
  let wake;
  let handlers;
  let rpcDisposed = false;

  const editor = (values) => ({
    list: () => [...values.values()],
    add: (item) => values.set(String(item.id), { ...item }),
    remove: (id) => values.delete(String(id)),
  });

  // A read rebuilds from the base catalog through every registered transform.
  const current = async () => {
    const values = new Map(base.map((item) => [item.id, { ...item }]));
    for (const { callback } of [...transforms]) await callback(editor(values));
    return [...values.values()];
  };

  const register = async (callback, tracked = true) => {
    const entry = { callback };
    transforms.push(entry);
    const record = { disposed: false };
    if (tracked) registrations.push(record);
    return {
      dispose: async () => {
        record.disposed = true;
        const index = transforms.indexOf(entry);
        if (index >= 0) transforms.splice(index, 1);
      },
    };
  };

  const context = {
    location: {
      directory: "/workspace",
      project: { id: "project-1", directory: "/workspace", canonical: "/workspace" },
    },
    storage: {
      get: async (key) => stored.get(key),
      set: async (key, value) => stored.set(key, value),
    },
    skill: {
      transform: register,
      list: async () => ({ data: await current() }),
      reload: async () => undefined,
    },
    rpc: {
      register: async (_definition, value) => {
        handlers = value;
        return { dispose: async () => { rpcDisposed = true; } };
      },
    },
    event: {
      subscribe: async function* ({ signal }) {
        while (!signal.aborted) {
          while (events.length) yield events.shift();
          if (signal.aborted) return;
          await new Promise((resolve) => {
            wake = resolve;
            signal.addEventListener("abort", resolve, { once: true });
          });
        }
      },
    },
  };

  return {
    context,
    stored,
    current,
    handlers: () => handlers,
    // Another plugin registering a transform behind ours, as a built-in plugin does after a reload.
    late: (callback) => register(callback, false),
    emit: (event) => {
      events.push(event);
      wake?.();
    },
    registrations: () => registrations.length,
    disposed: () => ({
      transform: registrations.length > 0 && registrations.every((record) => record.disposed),
      rpc: rpcDisposed,
    }),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

test("uses a project-scoped storage key for disabled Skills", () => {
  assert.equal(disabledSkillsStorageKey("project-1"), "skills.disabled:project-1");
});

test("persists disabled Skills and removes them from the live catalog", async () => {
  const fake = fakeContext(["beta"]);
  const dispose = await installSkillsServer(fake.context);
  const handlers = fake.handlers();

  const initial = await handlers.list({});
  assert.deepEqual(initial.skills.map((item) => [item.id, item.disabled]), [
    ["alpha", false],
    ["beta", true],
  ]);
  assert.deepEqual((await fake.current()).map((item) => item.id), ["alpha"]);

  const enabled = await handlers.setDisabled({ id: "beta", disabled: false });
  assert.equal(enabled.skills.find((item) => item.id === "beta")?.disabled, false);
  assert.deepEqual((await fake.current()).map((item) => item.id), ["alpha", "beta"]);
  assert.deepEqual(fake.stored.get(disabledSkillsStorageKey("project-1")), []);

  await handlers.setDisabled({ id: "alpha", disabled: true });
  assert.deepEqual((await fake.current()).map((item) => item.id), ["beta"]);
  assert.deepEqual(fake.stored.get(disabledSkillsStorageKey("project-1")), ["alpha"]);

  await dispose();
  assert.deepEqual(fake.disposed(), { transform: true, rpc: true });
});

test("moves its filter behind Skills that a later transform adds", async () => {
  const fake = fakeContext(["gamma"]);
  const dispose = await installSkillsServer(fake.context);
  const handlers = fake.handlers();

  assert.deepEqual((await handlers.list({})).skills.map((item) => item.id), ["alpha", "beta"]);
  // A change that adds nothing behind the filter leaves it where it is.
  fake.emit({ type: "skill.updated" });
  await settle();
  assert.equal(fake.registrations(), 1);

  // A built-in plugin registers again after a reload and lands behind the filter.
  await fake.late((editor) => editor.add(skill("gamma")));

  const listed = await handlers.list({});
  assert.deepEqual(listed.skills.map((item) => [item.id, item.disabled]), [
    ["alpha", false],
    ["beta", false],
    ["gamma", true],
  ]);
  assert.deepEqual((await fake.current()).map((item) => item.id), ["alpha", "beta"]);
  assert.equal(fake.registrations(), 2);

  await dispose();
  assert.deepEqual(fake.disposed(), { transform: true, rpc: true });
});

test("follows a later transform on its own when the Skills change", async () => {
  const fake = fakeContext(["gamma"]);
  const dispose = await installSkillsServer(fake.context);
  assert.deepEqual((await fake.handlers().list({})).skills.map((item) => item.id), ["alpha", "beta"]);

  await fake.late((editor) => editor.add(skill("gamma")));
  fake.emit({ type: "skill.updated" });
  await settle();

  // No list request was made: the change alone moved the filter, so the disabled late Skill is already gone.
  assert.deepEqual((await fake.current()).map((item) => item.id), ["alpha", "beta"]);
  assert.deepEqual(
    (await fake.handlers().list({})).skills.map((item) => [item.id, item.disabled]),
    [
      ["alpha", false],
      ["beta", false],
      ["gamma", true],
    ],
  );

  await dispose();
});
