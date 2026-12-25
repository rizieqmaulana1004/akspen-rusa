// Unit tests: node --test lib/conflictGraph.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  autoLayoutGraph,
  graphWordCount,
  normalizeGraph,
  starterGraph,
  type ConflictGraph,
} from "./conflictGraph.ts";

test("starter graph: conflict -> clue -> revelation, labeled edges", () => {
  const graph = starterGraph({
    conflict: "Konflik utama",
    clue: "Petunjuk pertama",
    revelation: "Pengungkapan besar",
  });
  assert.deepEqual(
    graph.nodes.map((n) => n.type),
    ["conflict", "clue", "revelation"],
  );
  assert.deepEqual(
    graph.edges.map((e) => e.label),
    ["leads", "reveals"],
  );
  assert.equal(graph.edges[0].from, graph.nodes[0].id);
  assert.equal(graph.edges[1].to, graph.nodes[2].id);
});

test("normalize drops dangling/self edges and fixes bad types", () => {
  const graph = normalizeGraph({
    nodes: [
      { id: "a", type: "clue", title: "Kunci", x: 1, y: 2 },
      { id: "b", type: "aneh", title: "", note: "n" },
    ],
    edges: [
      { id: "e1", from: "a", to: "b", label: "reveals" },
      { id: "e2", from: "a", to: "hilang", label: "causes" },
      { id: "e3", from: "a", to: "a", label: "causes" },
      { id: "e4", from: "b", to: "a", label: "ngawur" },
    ],
  });
  assert.equal(graph.nodes[1].type, "event");
  assert.deepEqual(
    graph.edges.map((e) => e.id),
    ["e1", "e4"],
  );
  assert.equal(graph.edges[1].label, "related");
});

import {
  anchorPoint,
  edgeGeometry,
  facingAnchor,
  nearestAnchor,
  normalizeAnchor,
} from "./conflictGraph.ts";

test("anchors: any border point, nearest-anchor drag math", () => {
  const n = { id: "a", type: "conflict" as const, title: "", note: "", x: 100, y: 200 };
  // Grabbed near the top border, a quarter across.
  assert.deepEqual(nearestAnchor(n, { x: 100 + 44, y: 196 }), {
    side: "top",
    t: 0.25,
  });
  // Grabbed past the right border, near the bottom corner.
  const corner = nearestAnchor(n, { x: 100 + 176 + 30, y: 200 + 60 });
  assert.equal(corner.side, "right");
  assert.equal(corner.t, 60 / 68);
  // Inside point exits through the nearest border.
  assert.equal(nearestAnchor(n, { x: 110, y: 234 }).side, "left");
  // Anchor points land exactly on the border with outward normals.
  assert.deepEqual(anchorPoint(n, { side: "bottom", t: 0.5 }), {
    x: 188,
    y: 268,
    nx: 0,
    ny: 1,
  });
  // Facing anchor picks the side toward the other node (below here).
  const below = { ...n, id: "b", x: 100, y: 500 };
  assert.equal(facingAnchor(n, below).side, "bottom");
  assert.equal(facingAnchor(below, n).side, "top");
});

test("edge geometry honors stored anchors, defaults to right->left", () => {
  const a = { id: "a", type: "conflict" as const, title: "", note: "", x: 0, y: 0 };
  const b = { id: "b", type: "clue" as const, title: "", note: "", x: 400, y: 300 };
  const legacy = edgeGeometry(a, b, {});
  assert.equal(legacy.x1, 176);
  assert.equal(legacy.y1, 34);
  assert.equal(legacy.x2, 400);
  assert.equal(legacy.y2, 334);
  const custom = edgeGeometry(a, b, {
    fromAnchor: { side: "bottom", t: 0.25 },
    toAnchor: { side: "top", t: 0.75 },
  });
  assert.equal(custom.x1, 44);
  assert.equal(custom.y1, 68);
  assert.equal(custom.x2, 400 + 132);
  assert.equal(custom.y2, 300);
  assert.ok(custom.d.startsWith("M 44 68 C"));
});

test("normalize keeps valid anchors, drops invalid ones", () => {
  const graph = normalizeGraph({
    nodes: [
      { id: "a", type: "clue", title: "A", x: 0, y: 0 },
      { id: "b", type: "clue", title: "B", x: 300, y: 0 },
    ],
    edges: [
      {
        id: "e1",
        from: "a",
        to: "b",
        label: "leads",
        fromAnchor: { side: "bottom", t: 1.4 },
        toAnchor: { side: "atas", t: 0.5 },
      },
    ],
  });
  assert.deepEqual(graph.edges[0].fromAnchor, { side: "bottom", t: 1 });
  assert.equal(graph.edges[0].toAnchor, undefined);
  assert.equal(normalizeAnchor({ side: "left", t: "x" }), undefined);
  assert.equal(normalizeAnchor(null), undefined);
});

test("auto-layout arranges a tree left-to-right by depth", () => {
  const graph: ConflictGraph = {
    nodes: [
      { id: "root", type: "conflict", title: "R", note: "", x: 999, y: 999 },
      { id: "c1", type: "clue", title: "1", note: "", x: 0, y: 0 },
      { id: "c2", type: "clue", title: "2", note: "", x: 0, y: 0 },
      { id: "leaf", type: "revelation", title: "L", note: "", x: 0, y: 0 },
      { id: "alone", type: "event", title: "A", note: "", x: 0, y: 0 },
    ],
    edges: [
      { id: "e1", from: "root", to: "c1", label: "leads" },
      { id: "e2", from: "root", to: "c2", label: "leads" },
      { id: "e3", from: "c1", to: "leaf", label: "reveals" },
    ],
  };
  const placed = new Map(autoLayoutGraph(graph).map((n) => [n.id, n]));
  assert.ok(placed.get("root")!.x < placed.get("c1")!.x);
  assert.equal(placed.get("c1")!.x, placed.get("c2")!.x);
  assert.ok(placed.get("c1")!.x < placed.get("leaf")!.x);
  assert.notEqual(placed.get("c1")!.y, placed.get("c2")!.y);
  // Disconnected node still placed, below the main tree.
  assert.ok(placed.get("alone")!.y > placed.get("root")!.y);
  assert.equal(graphWordCount(graph), 5);
});

import {
  NODE_H,
  NODE_W,
  centeredGraphView,
  clampGraphZoom,
  fitGraphView,
  graphBounds,
  zoomGraphViewAt,
  type GraphNode,
} from "./conflictGraph.ts";

const node = (id: string, x: number, y: number): GraphNode => ({
  id,
  type: "conflict",
  title: id,
  note: "",
  x,
  y,
});

test("fitGraphView keeps every node inside the viewport with padding", () => {
  const nodes = [node("a", -800, -400), node("b", 1200, 900), node("c", 0, 0)];
  const viewport = { width: 1000, height: 700 };
  const view = fitGraphView(nodes, viewport, 48);
  for (const n of nodes) {
    const left = n.x * view.k + view.x;
    const top = n.y * view.k + view.y;
    const right = (n.x + NODE_W) * view.k + view.x;
    const bottom = (n.y + NODE_H) * view.k + view.y;
    assert.ok(left >= 47, `left ${left}`);
    assert.ok(top >= 47, `top ${top}`);
    assert.ok(right <= viewport.width - 47, `right ${right}`);
    assert.ok(bottom <= viewport.height - 47, `bottom ${bottom}`);
  }
  assert.ok(view.k <= 1);
});

test("fitGraphView centers a small graph at 100%, empty graph is origin", () => {
  const viewport = { width: 1200, height: 800 };
  const view = fitGraphView([node("a", 40, 160)], viewport);
  assert.equal(view.k, 1);
  assert.equal((40 + NODE_W / 2) * view.k + view.x, viewport.width / 2);
  assert.equal((160 + NODE_H / 2) * view.k + view.y, viewport.height / 2);
  assert.deepEqual(fitGraphView([], viewport), { x: 0, y: 0, k: 1 });
  assert.equal(graphBounds([]), null);
});

test("centeredGraphView (100% reset) centers instead of clipping to origin", () => {
  const nodes = [node("a", 2000, 1500)];
  const view = centeredGraphView(nodes, { width: 1000, height: 600 }, 1);
  assert.equal(view.k, 1);
  assert.equal((2000 + NODE_W / 2) + view.x, 500);
  assert.equal((1500 + NODE_H / 2) + view.y, 300);
});

test("zoomGraphViewAt keeps the graph point under the cursor fixed", () => {
  const view = { x: 120, y: -40, k: 0.8 };
  const cursor = { x: 430, y: 260 };
  const before = {
    x: (cursor.x - view.x) / view.k,
    y: (cursor.y - view.y) / view.k,
  };
  for (const factor of [1.25, 0.8, 3, 0.1]) {
    const next = zoomGraphViewAt(view, cursor, factor);
    const after = {
      x: (cursor.x - next.x) / next.k,
      y: (cursor.y - next.y) / next.k,
    };
    assert.ok(Math.abs(after.x - before.x) < 1e-9);
    assert.ok(Math.abs(after.y - before.y) < 1e-9);
    assert.equal(next.k, clampGraphZoom(view.k * factor));
  }
});
