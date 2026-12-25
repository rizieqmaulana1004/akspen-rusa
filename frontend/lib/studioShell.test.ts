// Unit tests for lib/studioShell.ts —
// run: node --test lib/studioShell.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isWritingEditorPath,
  STUDIO_ROLE_HREFS,
  STUDIO_SECTIONS,
  hubLegacyRedirect,
  resolveStudioSection,
  type StudioRole,
} from "./studioShell.ts";

test("taxonomy: four sections, profil di Pengaturan, canonical order, both languages", () => {
  assert.deepEqual(
    STUDIO_SECTIONS.map((s) => s.key),
    ["queue", "workspace", "jobs", "earnings"],
  );
  assert.deepEqual(
    STUDIO_SECTIONS.map((s) => s.labelId),
    ["Antrean", "Ruang Kerja", "Lowongan", "Penghasilan"],
  );
  for (const section of STUDIO_SECTIONS) {
    assert.ok(section.labelEn.length > 0);
  }
});

test("every role has its own studio route, writer included", () => {
  assert.deepEqual(STUDIO_ROLE_HREFS, {
    writer: "/studio/writer",
    editor: "/studio/editor",
    translator: "/studio/translator",
    illustrator: "/studio/illustrator",
    voice: "/studio/voice",
  });
});

test("canonical sections pass through for every role", () => {
  const roles: StudioRole[] = [
    "writer",
    "editor",
    "translator",
    "illustrator",
    "voice",
  ];
  for (const role of roles) {
    for (const section of STUDIO_SECTIONS) {
      assert.equal(resolveStudioSection(role, section.key), section.key);
    }
    assert.equal(resolveStudioSection(role, null), "queue");
    assert.equal(resolveStudioSection(role, "nonsense"), "queue");
  }
});

test("legacy per-role sections land on their canonical home", () => {
  assert.equal(resolveStudioSection("editor", "tools"), "workspace");
  assert.equal(resolveStudioSection("editor", "panel"), "workspace");
  assert.equal(resolveStudioSection("translator", "portfolio"), "workspace");
  assert.equal(resolveStudioSection("editor", "profile"), "workspace");
  assert.equal(resolveStudioSection("voice", "profile"), "workspace");
  assert.equal(resolveStudioSection("illustrator", "myjobs"), "jobs");
  assert.equal(resolveStudioSection("illustrator", "panel"), "workspace");
  assert.equal(resolveStudioSection("voice", "room"), "workspace");
  assert.equal(resolveStudioSection("voice", "projects"), "queue");
  assert.equal(resolveStudioSection("voice", "post"), "jobs");
  assert.equal(resolveStudioSection("writer", "comments"), "queue");
});

test("hub is Ringkasan murni: role sections redirect to their studio", () => {
  assert.equal(hubLegacyRedirect("writer", null), "/studio/writer");
  assert.equal(hubLegacyRedirect("editor", null), null); // removed studio: stay on gateway
  assert.equal(hubLegacyRedirect("translator", null), null); // removed studio: stay on gateway
  assert.equal(hubLegacyRedirect("illustrator", null), null); // removed studio: stay on gateway
  assert.equal(hubLegacyRedirect("voice", null), null); // removed studio: stay on gateway
  assert.equal(
    hubLegacyRedirect(null, "comments"),
    "/studio/writer?section=queue&view=comments",
  );
  assert.equal(
    hubLegacyRedirect(null, "dashboard"),
    "/studio/writer?section=workspace",
  );
  assert.equal(hubLegacyRedirect("summary", null), null);
  assert.equal(hubLegacyRedirect("earnings", null), null);
  assert.equal(hubLegacyRedirect(null, null), null);
});

test("writing editor path is segment-exact, writer studio keeps the shell", () => {
  assert.equal(isWritingEditorPath("/studio/write"), true);
  assert.equal(isWritingEditorPath("/studio/write/hujan/1"), true);
  assert.equal(isWritingEditorPath("/studio/writer"), false);
  assert.equal(isWritingEditorPath("/studio"), false);
  assert.equal(isWritingEditorPath(null), false);
  assert.equal(isWritingEditorPath(undefined), false);
});
