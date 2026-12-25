// Unit tests for components/StudioQueueLogic.ts —
// run: node --test lib/hubQueue.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeHubSections,
  hubQueueCounts,
  prefixedText,
} from "../components/StudioQueueLogic.ts";

test("active sections: capabilities alone activate worker roles (post-login user has no roles yet)", () => {
  const active = activeHubSections({
    roles: ["reader"],
    capabilities: ["translator", "editor", "illustrator", "voice_over"],
    hasNovels: false,
  });
  assert.deepEqual(active, {
    writer: false,
    editor: true,
    translator: true,
    illustrator: true,
    voice: true,
  });
});

test("active sections: roles alone, novels for writer, fresh reader none", () => {
  assert.equal(
    activeHubSections({ roles: ["author"], capabilities: [], hasNovels: false })
      .writer,
    true,
  );
  assert.equal(
    activeHubSections({ roles: ["reader"], capabilities: [], hasNovels: true })
      .writer,
    true,
  );
  assert.deepEqual(
    activeHubSections({ roles: ["reader"], capabilities: [], hasNovels: false }),
    {
      writer: false,
      editor: false,
      translator: false,
      illustrator: false,
      voice: false,
    },
  );
});

test("queue counts: worker side only, open statuses, disputed flagged", () => {
  const queues = hubQueueCounts({
    userId: "me",
    contracts: [
      { type: "translation", status: "active", worker: { id: "me" } },
      { type: "translation", status: "disputed", worker: { id: "me" } },
      { type: "translation", status: "completed", worker: { id: "me" } },
      { type: "editor", status: "active", worker: { id: "other" } },
      { type: "editor", status: "cancelled", worker: { id: "me" } },
    ],
    coverContracts: [
      { status: "delivered", illustrator: { id: "me" } },
      { status: "active", illustrator: { id: "other" } },
    ],
    audiobookProjects: [
      { status: "active", voiceActor: { id: "me" } },
      { status: "completed", voiceActor: { id: "me" } },
    ],
  });
  assert.deepEqual(queues.translator, { open: 2, disputed: 1 });
  assert.deepEqual(queues.editor, { open: 0, disputed: 0 });
  assert.deepEqual(queues.illustrator, { open: 1, disputed: 0 });
  assert.deepEqual(queues.voice, { open: 1, disputed: 0 });
});

test("prefixedText: hub2/prof2 fallback, vars, dictionary override", () => {
  assert.equal(
    prefixedText({}, "id", "hub2", "openStudio", "Buka {studio}", "Open {studio}", {
      studio: "Studio Editor",
    }),
    "Buka Studio Editor",
  );
  assert.equal(
    prefixedText({}, "en", "prof2", "hireLogin", "Masuk untuk merekrut", "Log in to hire"),
    "Log in to hire",
  );
  assert.equal(
    prefixedText({ hub2OpenStudio: "Buka {studio}!" }, "en", "hub2", "openStudio", "x", "y", {
      studio: "S",
    }),
    "Buka S!",
  );
  assert.equal(
    prefixedText({ prof2: { hireLogin: "Login dulu" } }, "en", "prof2", "hireLogin", "x", "y"),
    "Login dulu",
  );
});
