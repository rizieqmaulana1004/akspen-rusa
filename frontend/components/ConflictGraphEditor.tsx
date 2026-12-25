"use client";

// Struktur Konflik canvas (Maulana, 2026-12-13; full-screen
// 2026-12-15): visual node tree/graph like MCP node diagrams —
// Konflik / Petunjuk / Peristiwa / Tokoh / Pengungkapan / Bab nodes
// connected by labeled lines (menyebabkan / mengarah ke / mengungkap
// / berhubungan), so mystery writers can see how conflicts and clues
// interconnect.
//
// The canvas fills the whole viewport, truly full-screen (no
// headbar, no side rail — Maulana 2026-12-16): tools float in one
// bottom-center toolbar (Simpul, Rapikan, Pas Layar, zoom
// −/100%/+), clear of the floating top row (daftar bab/judul/
// tersimpan/⋯ in WriteEditorClient) and of the selected
// node/edge editor, which floats over the canvas instead of
// shrinking it. Pan/zoom/fit math is in lib/conflictGraph.ts —
// wheel/pinch zoom keeps the point under the cursor/midpoint fixed,
// fit keeps every node inside with safe padding, and the first
// paint fits the graph so no node starts clipped by an edge.
// SVG-based, pointer events (mouse + touch): drag nodes, drag the
// background to pan, tap a node to select it and double-tap (or
// double-click) to open its edit panel — a single tap must not pop
// the panel up while the writer is trying to draw a line (Rizieq
// 2026-12-18) — drag from anywhere on
// a node's border to another node to draw a line that attaches at
// the nearest border point (Maulana 2026-12-15 — no fixed dot),
// or "Hubungkan" then tap a target; a selected line's endpoints
// can be dragged along the border or onto another node. Tap an
// edge to relabel or delete it. The floating toolbar reappears
// on a plain click/tap on empty canvas and hides while panning,
// moving a node, or drawing/editing a line, so it never covers
// the canvas mid-gesture (Rizieq 2026-12-18). Every change flows
// up through onChange for the shared autosave.
//
// Read-only mode (guest editor room, Rizieq 2026-12-21): the same
// unlimited pan/zoom/pinch canvas, but no Simpul/Rapikan, no node
// drag, no line drawing, no edit panel — a plain tap on a node or
// edge opens its comment modal instead. Dragging from a node pans
// the canvas, so the graph never feels boxed in.

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { Dict } from "@/lib/i18n";
import {
  GRAPH_EDGE_LABELS,
  GRAPH_NODE_TYPES,
  NODE_H,
  NODE_W,
  anchorPoint,
  autoLayoutGraph,
  centeredGraphView,
  dragGeometry,
  edgeGeometry,
  emptyGraphNode,
  facingAnchor,
  fitGraphView,
  graphId,
  nearestAnchor,
  pointInNode,
  zoomGraphViewAt,
  type ConflictGraph,
  type GraphAnchor,
  type GraphEdge,
  type GraphEdgeLabel,
  type GraphNode,
  type GraphNodeType,
  type GraphView,
} from "@/lib/conflictGraph";

interface Props {
  graph: ConflictGraph;
  t: Dict;
  onChange?: (next: ConflictGraph) => void;
  /** Guest editor room: unlimited canvas, comment-only. */
  readOnly?: boolean;
  onNodeClick?: (node: GraphNode) => void;
  onEdgeClick?: (edge: GraphEdge) => void;
  emptyLabel?: string;
}

// Flat fills per node type (ice-blue family + warm accents, no
// gradients). Text stays ink/navy for legibility in both themes;
// the type chip carries the color.
const NODE_FILL: Record<GraphNodeType, string> = {
  conflict: "#FEF3F2",
  clue: "#FAF3DF",
  event: "#F0F9FF",
  character: "#EEF1F4",
  revelation: "#E0F2FE",
  chapter: "#FFFFFF",
};
const NODE_STROKE: Record<GraphNodeType, string> = {
  conflict: "#E5736B",
  clue: "#C9A44C",
  event: "#38BDF8",
  character: "#94A3B8",
  revelation: "#2F9FD8",
  chapter: "#CBD5E1",
};

export function nodeTypeLabel(t: Dict, type: GraphNodeType): string {
  switch (type) {
    case "conflict":
      return t.wrNodeConflict;
    case "clue":
      return t.wrNodeClue;
    case "event":
      return t.wrNodeEvent;
    case "character":
      return t.wrNodeCharacter;
    case "revelation":
      return t.wrNodeRevelation;
    case "chapter":
      return t.wrNodeChapter;
  }
}

export function edgeLabelText(t: Dict, label: GraphEdgeLabel): string {
  switch (label) {
    case "causes":
      return t.wrEdgeCauses;
    case "leads":
      return t.wrEdgeLeads;
    case "reveals":
      return t.wrEdgeReveals;
    case "related":
      return t.wrEdgeRelated;
  }
}

const fieldClass = "aks-input";
const labelClass = "aks-label";
// z-40: above the floating graph toolbar (z-30), below the
// floating top row's ⋯ menu. Offset so it never overlaps the
// other floating controls: desktop card starts below the top
// pills (daftar bab/judul/tersimpan/⋯) and ends above the
// bottom toolbar; HP bottom sheet sits above that toolbar too.
const panelClass =
  "aks-fade-in absolute right-3 top-[calc(3.625rem+env(safe-area-inset-top))] z-40 max-h-[calc(100%-8.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[320px] max-w-[min(calc(100%-24px),calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-[24px] border border-ice-deep/15 bg-white/90 p-4 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite-surface/90 max-sm:inset-x-3 max-sm:top-auto max-sm:bottom-[calc(6.5rem+env(safe-area-inset-bottom))] max-sm:max-h-[min(55%,calc(100dvh-10.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] max-sm:w-auto";

function RailTool({
  label,
  title,
  primary = false,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  primary?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={title ?? label}
      title={title ?? label}
      onClick={onClick}
      className={`flex h-[54px] min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-full px-0.5 py-1 transition active:scale-95 ${
        primary
          ? "bg-ice-calm text-white hover:bg-ice-deep"
          : "text-ink/65 hover:bg-ice-soft hover:text-ice-deep dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-ice-bright"
      }`}
    >
      {/* Fixed icon slot + label line: every tool's icon and
          label sit on the same baseline row. */}
      <span aria-hidden="true" className="flex h-[18px] shrink-0 items-center justify-center">
        {children}
      </span>
      <span
        aria-hidden="true"
        className="block h-[13px] w-full whitespace-nowrap text-center text-[10px] font-semibold leading-[13px] max-[360px]:text-[9px]"
      >
        {label}
      </span>
    </button>
  );
}

function RailIcon({ path }: { path: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px] shrink-0"
    >
      {path}
    </svg>
  );
}

export function ConflictGraphEditor({
  graph,
  t,
  onChange: onChangeProp,
  readOnly = false,
  onNodeClick,
  onEdgeClick,
  emptyLabel,
}: Props) {
  const onChange = onChangeProp ?? (() => {});
  const [view, setView] = useState<GraphView>({ x: 0, y: 0, k: 1 });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  // Node whose edit panel is open — only via double click/tap (or a
  // freshly added node), never from a plain selecting tap.
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  // Floating toolbar: shown by a plain click/tap on empty canvas,
  // hidden while panning / moving a node / drawing or editing a
  // line. Starts visible so Simpul is discoverable.
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  // Live border-drag: line being pulled from a node's border.
  const [connectDrag, setConnectDrag] = useState<{
    fromId: string;
    fromAnchor: GraphAnchor;
    x: number;
    y: number;
    targetId: string | null;
    targetAnchor: GraphAnchor | null;
  } | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fittedRef = useRef(false);
  // Active pointers for drag/pan/pinch.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  // Last plain tap on a node, for double-tap detection (touch has
  // no reliable dblclick; pointer timing covers mouse too).
  const lastNodeTapRef = useRef<{
    id: string;
    time: number;
    x: number;
    y: number;
  } | null>(null);
  const dragRef = useRef<
    | {
        kind: "node";
        id: string;
        dx: number;
        dy: number;
        startX: number;
        startY: number;
        moved: boolean;
      }
    | {
        kind: "pan";
        startX: number;
        startY: number;
        viewX: number;
        viewY: number;
        moved: boolean;
        tapNodeId?: string;
      }
    | { kind: "pinch"; dist: number; view: GraphView }
    | { kind: "connect"; fromId: string; fromAnchor: GraphAnchor }
    | { kind: "edgeEnd"; edgeId: string; end: "from" | "to" }
    | null
  >(null);

  const editingNode = graph.nodes.find((n) => n.id === editingNodeId) ?? null;
  const selectedEdge = graph.edges.find((e) => e.id === selectedEdgeId) ?? null;

  // Track the canvas size so fit/center math uses the real viewport.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const apply = () =>
      setCanvasSize({ width: el.clientWidth, height: el.clientHeight });
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fit/center inside the safe band between the floating top row
  // (~56px) and the raised bottom toolbar (~100px incl. its lift
  // above the bottom edge), so Pas Layar/Rapikan
  // never park a node underneath a floating control.
  const fitViewFor = (nodes: readonly GraphNode[]): GraphView => {
    const view = fitGraphView(nodes, {
      width: canvasSize.width,
      height: Math.max(40, canvasSize.height - 156),
    });
    return { ...view, y: view.y + 56 };
  };

  // First paint (and first real graph after an empty one): fit every
  // node inside the viewport with safe padding — never start with a
  // node clipped by an edge. Later resizes/pans are the user's.
  useEffect(() => {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return;
    if (graph.nodes.length === 0) {
      fittedRef.current = false;
      return;
    }
    if (fittedRef.current) return;
    fittedRef.current = true;
    setView(fitViewFor(graph.nodes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasSize, graph.nodes]);

  const canvasPoint = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const toGraphCoords = (clientX: number, clientY: number) => {
    const point = canvasPoint(clientX, clientY);
    return {
      x: (point.x - view.x) / view.k,
      y: (point.y - view.y) / view.k,
    };
  };

  const updateNode = (id: string, patch: Partial<GraphNode>) =>
    onChange({
      ...graph,
      nodes: graph.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    });

  const updateEdge = (id: string, patch: Partial<GraphEdge>) =>
    onChange({
      ...graph,
      edges: graph.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });

  /** Topmost node under a graph point (generous pad for fingers). */
  const nodeAtPoint = (
    point: { x: number; y: number },
    excludeId?: string,
  ): GraphNode | null => {
    const pad = 16 / view.k;
    for (let i = graph.nodes.length - 1; i >= 0; i -= 1) {
      const node = graph.nodes[i];
      if (node.id !== excludeId && pointInNode(node, point, pad)) return node;
    }
    return null;
  };

  const createEdge = (
    fromId: string,
    toId: string,
    fromAnchor: GraphAnchor,
    toAnchor: GraphAnchor,
  ) => {
    const exists = graph.edges.some((e) => e.from === fromId && e.to === toId);
    if (exists || fromId === toId) return;
    const edge: GraphEdge = {
      id: graphId("e"),
      from: fromId,
      to: toId,
      label: "related",
      fromAnchor,
      toAnchor,
    };
    onChange({ ...graph, edges: [...graph.edges, edge] });
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
    setEditingNodeId(null);
  };

  const addNode = () => {
    const rect = svgRef.current?.getBoundingClientRect();
    const center = rect
      ? toGraphCoords(rect.left + rect.width / 2, rect.top + rect.height / 2)
      : { x: 200, y: 200 };
    const node = emptyGraphNode(
      "conflict",
      Math.round(center.x - NODE_W / 2 + (graph.nodes.length % 5) * 24),
      Math.round(center.y - NODE_H / 2 + (graph.nodes.length % 5) * 24),
    );
    onChange({ ...graph, nodes: [...graph.nodes, node] });
    setSelectedNodeId(node.id);
    // A brand-new node opens straight into editing so it can be
    // named right away.
    setEditingNodeId(node.id);
    setSelectedEdgeId(null);
  };

  const deleteNode = (id: string) => {
    onChange({
      nodes: graph.nodes.filter((n) => n.id !== id),
      edges: graph.edges.filter((e) => e.from !== id && e.to !== id),
    });
    setSelectedNodeId(null);
    setEditingNodeId(null);
    if (connectFromId === id) setConnectFromId(null);
  };

  const tidyTree = () => {
    const nodes = autoLayoutGraph(graph);
    onChange({ ...graph, nodes });
    // Refit so the tidied tree is fully visible, nothing clipped
    // or hidden under the floating controls.
    if (canvasSize.width > 0) setView(fitViewFor(nodes));
  };

  const fitView = () => {
    if (canvasSize.width > 0) setView(fitViewFor(graph.nodes));
  };

  const resetZoom = () => {
    if (canvasSize.width > 0) {
      const view = centeredGraphView(
        graph.nodes,
        {
          width: canvasSize.width,
          height: Math.max(40, canvasSize.height - 132),
        },
        1,
      );
      setView({ ...view, y: view.y + 56 });
    } else {
      setView({ x: 0, y: 0, k: 1 });
    }
  };

  const zoomBy = (factor: number) =>
    setView((v) =>
      zoomGraphViewAt(
        v,
        { x: canvasSize.width / 2, y: canvasSize.height / 2 },
        factor,
      ),
    );

  const startPinchIfTwoPointers = (): boolean => {
    if (pointersRef.current.size !== 2) return false;
    setToolbarVisible(false);
    const [a, b] = [...pointersRef.current.values()];
    dragRef.current = {
      kind: "pinch",
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      view,
    };
    return true;
  };

  const onNodePointerDown = (e: ReactPointerEvent, node: GraphNode) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (startPinchIfTwoPointers()) return;
    if (readOnly) {
      // Drag pans the unlimited canvas; a plain tap (no move)
      // opens the node's comment modal in endPointer.
      dragRef.current = {
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        viewX: view.x,
        viewY: view.y,
        moved: false,
        tapNodeId: node.id,
      };
      setSelectedNodeId(node.id);
      setSelectedEdgeId(null);
      return;
    }
    if (connectFromId && connectFromId !== node.id) {
      const source = graph.nodes.find((n) => n.id === connectFromId);
      if (source) {
        // Tap-to-connect attaches on the sides facing each other.
        createEdge(
          source.id,
          node.id,
          facingAnchor(source, node),
          facingAnchor(node, source),
        );
      }
      setConnectFromId(null);
      setToolbarVisible(false);
      return;
    }
    const pos = toGraphCoords(e.clientX, e.clientY);
    dragRef.current = {
      kind: "node",
      id: node.id,
      dx: pos.x - node.x,
      dy: pos.y - node.y,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    // Single tap only selects (highlight); the edit panel opens on
    // double tap, detected in endPointer.
    setSelectedNodeId(node.id);
    setEditingNodeId(null);
    setSelectedEdgeId(null);
  };

  // Grab anywhere on a node's border and pull: a line follows the
  // pointer and attaches to the nearest border point of the node
  // it is dropped on. No fixed dot to hunt for.
  const onBorderPointerDown = (e: ReactPointerEvent, node: GraphNode) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (startPinchIfTwoPointers()) return;
    const pos = toGraphCoords(e.clientX, e.clientY);
    const fromAnchor = nearestAnchor(node, pos);
    dragRef.current = { kind: "connect", fromId: node.id, fromAnchor };
    setConnectDrag({
      fromId: node.id,
      fromAnchor,
      x: pos.x,
      y: pos.y,
      targetId: null,
      targetAnchor: null,
    });
    setToolbarVisible(false);
    // Grabbing the border to draw a line closes any open edit
    // panel so it cannot cover the canvas mid-draw.
    setSelectedNodeId(node.id);
    setEditingNodeId(null);
    setSelectedEdgeId(null);
    setConnectFromId(null);
  };

  // Drag a selected line's endpoint along the border — or drop it
  // on another node to move the line there.
  const onEdgeEndPointerDown = (
    e: ReactPointerEvent,
    edge: GraphEdge,
    end: "from" | "to",
  ) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (startPinchIfTwoPointers()) return;
    dragRef.current = { kind: "edgeEnd", edgeId: edge.id, end };
    setToolbarVisible(false);
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
    setEditingNodeId(null);
  };

  const onBackgroundPointerDown = (e: ReactPointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (startPinchIfTwoPointers()) return;
    dragRef.current = {
      kind: "pan",
      startX: e.clientX,
      startY: e.clientY,
      viewX: view.x,
      viewY: view.y,
      moved: false,
    };
    setSelectedNodeId(null);
    setEditingNodeId(null);
    setSelectedEdgeId(null);
    setConnectFromId(null);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "pinch" && pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag.dist > 0) {
        // Zoom around the moving pinch midpoint, from the view the
        // pinch started with — the graph tracks the fingers.
        const mid = canvasPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
        setView(zoomGraphViewAt(drag.view, mid, dist / drag.dist));
      }
      return;
    }
    if (drag.kind === "pan") {
      // A real pan (past tap jitter) hides the toolbar; a plain
      // empty-canvas click shows it again in endPointer.
      if (
        Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6
      ) {
        drag.moved = true;
        setToolbarVisible(false);
      }
      setView((v) => ({
        ...v,
        x: drag.viewX + (e.clientX - drag.startX),
        y: drag.viewY + (e.clientY - drag.startY),
      }));
      return;
    }
    if (drag.kind === "node") {
      const pos = toGraphCoords(e.clientX, e.clientY);
      // Small jitter still counts as a tap, not a drag, so double
      // tap detection survives unsteady fingers.
      if (
        Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6
      ) {
        drag.moved = true;
        setToolbarVisible(false);
      }
      updateNode(drag.id, {
        x: Math.round(pos.x - drag.dx),
        y: Math.round(pos.y - drag.dy),
      });
      return;
    }
    if (drag.kind === "connect") {
      const pos = toGraphCoords(e.clientX, e.clientY);
      const target = nodeAtPoint(pos, drag.fromId);
      setConnectDrag({
        fromId: drag.fromId,
        fromAnchor: drag.fromAnchor,
        x: pos.x,
        y: pos.y,
        targetId: target?.id ?? null,
        targetAnchor: target ? nearestAnchor(target, pos) : null,
      });
      return;
    }
    if (drag.kind === "edgeEnd") {
      const edge = graph.edges.find((item) => item.id === drag.edgeId);
      if (!edge) return;
      const pos = toGraphCoords(e.clientX, e.clientY);
      const otherId = drag.end === "from" ? edge.to : edge.from;
      const hovered = nodeAtPoint(pos, otherId);
      const currentId = drag.end === "from" ? edge.from : edge.to;
      const anchorNode =
        hovered ?? graph.nodes.find((n) => n.id === currentId);
      if (!anchorNode) return;
      const anchor = nearestAnchor(anchorNode, pos);
      // Moving onto a different node re-homes the endpoint, unless
      // that would duplicate an existing line in the same direction.
      const nextFrom = drag.end === "from" ? anchorNode.id : edge.from;
      const nextTo = drag.end === "to" ? anchorNode.id : edge.to;
      const duplicate = graph.edges.some(
        (item) =>
          item.id !== edge.id && item.from === nextFrom && item.to === nextTo,
      );
      if (duplicate) return;
      updateEdge(
        edge.id,
        drag.end === "from"
          ? { from: nextFrom, fromAnchor: anchor }
          : { to: nextTo, toAnchor: anchor },
      );
    }
  };

  const endPointer = (e: ReactPointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    const drag = dragRef.current;
    if (drag?.kind === "connect" && e.type === "pointerup") {
      const pos = toGraphCoords(e.clientX, e.clientY);
      const target = nodeAtPoint(pos, drag.fromId);
      if (target) {
        createEdge(
          drag.fromId,
          target.id,
          drag.fromAnchor,
          nearestAnchor(target, pos),
        );
      }
    }
    if (drag?.kind === "connect") setConnectDrag(null);
    // Plain click/tap on empty canvas (pan that never moved)
    // brings the floating toolbar back.
    if (drag?.kind === "pan" && e.type === "pointerup" && !drag.moved) {
      setToolbarVisible(true);
      if (readOnly && drag.tapNodeId) {
        const node = graph.nodes.find((n) => n.id === drag.tapNodeId);
        if (node) onNodeClick?.(node);
      }
    }
    // Double click/tap on a node (two plain taps, same node, close
    // together, no drag in between) opens its edit panel. A single
    // tap only selects, so drawing lines stays unobstructed.
    if (drag?.kind === "node" && e.type === "pointerup" && !drag.moved) {
      const now = performance.now();
      const last = lastNodeTapRef.current;
      if (
        last &&
        last.id === drag.id &&
        now - last.time <= 400 &&
        Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 40
      ) {
        setEditingNodeId(drag.id);
        lastNodeTapRef.current = null;
      } else {
        lastNodeTapRef.current = {
          id: drag.id,
          time: now,
          x: e.clientX,
          y: e.clientY,
        };
      }
    } else if (drag?.kind === "node") {
      lastNodeTapRef.current = null;
    }
    if (pointersRef.current.size === 0) dragRef.current = null;
  };

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  return (
    <div className="relative h-full min-h-0 w-full">
      {/* Floating bottom-center toolbar: + Simpul / Rapikan /
          Pas Layar / zoom, reachable by thumb on HP and mouse on
          desktop, clear of the floating top row and node panel. */}
      <nav
        aria-label={t.wrGraphToolsLabel}
        aria-hidden={!toolbarVisible}
        inert={!toolbarVisible}
        style={{
          transform: toolbarVisible
            ? "translate(-50%, 0)"
            : "translate(-50%, 1rem)",
        }}
        className={`absolute bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 z-30 flex w-[min(430px,calc(100%-16px))] items-stretch gap-0.5 rounded-full border border-ice-deep/15 bg-white/85 p-1 shadow-lift backdrop-blur will-change-transform motion-safe:transition-[opacity,transform] motion-safe:duration-300 motion-safe:ease-out dark:border-white/10 dark:bg-graphite/85 ${
          toolbarVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        {!readOnly && (
          <>
            <RailTool label={t.wrGraphAddNode} primary onClick={addNode}>
              <RailIcon path={<path d="M12 5v14M5 12h14" />} />
            </RailTool>
            <RailTool
              label={t.wrGraphTidyShort}
              title={t.wrGraphAutoLayout}
              onClick={tidyTree}
            >
              <RailIcon
                path={
                  <>
                    <rect x="3" y="4" width="7" height="6" rx="1.5" />
                    <rect x="14" y="14" width="7" height="6" rx="1.5" />
                    <path d="M6.5 10v4a3 3 0 0 0 3 3H14" />
                  </>
                }
              />
            </RailTool>
          </>
        )}
        <RailTool label={t.wrGraphFit} onClick={fitView}>
          <RailIcon
            path={
              <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
            }
          />
        </RailTool>
        <span
          aria-hidden="true"
          className="mx-1 my-1.5 shrink-0 border-l border-ink/10 dark:border-white/10"
        />
        <RailTool
          label={t.wrGraphZoomOut}
          onClick={() => zoomBy(0.8)}
        >
          <RailIcon path={<path d="M5 12h14" />} />
        </RailTool>
        <RailTool
          label="1:1"
          title={`${t.wrGraphResetView} (${Math.round(view.k * 100)}%)`}
          onClick={resetZoom}
        >
          <span aria-hidden="true" className="text-[13px] font-bold leading-none tabular-nums">
            {`${Math.round(view.k * 100)}%`}
          </span>
        </RailTool>
        <RailTool label={t.wrGraphZoomIn} onClick={() => zoomBy(1.25)}>
          <RailIcon path={<path d="M12 5v14M5 12h14" />} />
        </RailTool>
      </nav>

      {/* Full-viewport canvas, edge to edge under the floating
          controls — nothing in flow shrinks it. */}
      <div
        ref={canvasRef}
        className="absolute inset-0 overflow-hidden bg-ice-soft/30 dark:bg-white/[0.02]"
      >
        <svg
          ref={svgRef}
          role="application"
          aria-label={t.wrDocStructure}
          className="absolute inset-0 block h-full w-full touch-none select-none"
          onPointerDown={onBackgroundPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onWheel={(e) => {
            setToolbarVisible(false);
            const point = canvasPoint(e.clientX, e.clientY);
            setView((v) =>
              zoomGraphViewAt(v, point, e.deltaY < 0 ? 1.1 : 0.9),
            );
          }}
        >
          <defs>
            <marker
              id="nv-graph-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#7CC7EA" />
            </marker>
            <filter id="nv-node-shadow" x="-20%" y="-20%" width="140%" height="160%">
              <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0F2C42" floodOpacity="0.12" />
            </filter>
            <pattern
              id="nv-graph-dots"
              width="28"
              height="28"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="1.3" fill="#38BDF8" opacity="0.16" />
            </pattern>
          </defs>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            {/* Dot grid pans/zooms with the graph */}
            <rect
              x="-20000"
              y="-20000"
              width="40000"
              height="40000"
              fill="url(#nv-graph-dots)"
            />
            {graph.edges.map((edge) => {
              const from = nodeById.get(edge.from);
              const to = nodeById.get(edge.to);
              if (!from || !to) return null;
              const geo = edgeGeometry(from, to, edge);
              const selected = edge.id === selectedEdgeId;
              return (
                <g key={edge.id}>
                  <path
                    d={geo.d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={22}
                    className="cursor-pointer"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (readOnly) {
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                        onEdgeClick?.(edge);
                        return;
                      }
                      setToolbarVisible(false);
                      setSelectedEdgeId(edge.id);
                      setSelectedNodeId(null);
                      setEditingNodeId(null);
                      setConnectFromId(null);
                    }}
                  />
                  <path
                    d={geo.d}
                    fill="none"
                    stroke={selected ? "#E5484D" : "#7CC7EA"}
                    strokeWidth={selected ? 2.5 : 1.5} strokeLinecap="round"
                    markerEnd="url(#nv-graph-arrow)"
                    pointerEvents="none"
                  />
                  <text
                    x={geo.labelX}
                    y={geo.labelY - 8}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={600}
                    fill={selected ? "#E5484D" : "#64748B"}
                    stroke="currentColor"
                    className="text-white dark:text-graphite"
                    strokeWidth={4}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {edgeLabelText(t, edge.label)}
                  </text>
                  {selected &&
                    !readOnly &&
                    (["from", "to"] as const).map((end) => (
                      <g key={end}>
                        <circle
                          cx={end === "from" ? geo.x1 : geo.x2}
                          cy={end === "from" ? geo.y1 : geo.y2}
                          r={16 / view.k}
                          fill="transparent"
                          className="cursor-grab active:cursor-grabbing"
                          onPointerDown={(e) =>
                            onEdgeEndPointerDown(e, edge, end)
                          }
                        />
                        <circle
                          cx={end === "from" ? geo.x1 : geo.x2}
                          cy={end === "from" ? geo.y1 : geo.y2}
                          r={6 / view.k}
                          fill="#FFFFFF"
                          stroke="#E5484D"
                          strokeWidth={2 / view.k}
                          pointerEvents="none"
                        />
                      </g>
                    ))}
                </g>
              );
            })}
            {connectDrag &&
              (() => {
                const source = nodeById.get(connectDrag.fromId);
                if (!source) return null;
                const target = connectDrag.targetId
                  ? nodeById.get(connectDrag.targetId)
                  : null;
                const geo =
                  target && connectDrag.targetAnchor
                    ? edgeGeometry(source, target, {
                        fromAnchor: connectDrag.fromAnchor,
                        toAnchor: connectDrag.targetAnchor,
                      })
                    : dragGeometry(source, connectDrag.fromAnchor, {
                        x: connectDrag.x,
                        y: connectDrag.y,
                      });
                return (
                  <path
                    d={geo.d}
                    fill="none"
                    stroke="#E5484D"
                    strokeWidth={2}
                    strokeDasharray="6 5"
                    markerEnd="url(#nv-graph-arrow)"
                    pointerEvents="none"
                  />
                );
              })()}
            {graph.nodes.map((node) => {
              const selected = node.id === selectedNodeId;
              const connectSource = node.id === connectFromId;
              const connectTarget = node.id === connectDrag?.targetId;
              const showHints =
                selected || connectSource || node.id === hoverNodeId;
              const title = node.title.trim() || nodeTypeLabel(t, node.type);
              const shown =
                title.length > 26 ? `${title.slice(0, 25)}…` : title;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x} ${node.y})`}
                  className={
                    readOnly
                      ? "cursor-pointer"
                      : "cursor-grab active:cursor-grabbing"
                  }
                  onPointerDown={(e) => onNodePointerDown(e, node)}
                  onPointerEnter={() => setHoverNodeId(node.id)}
                  onPointerLeave={() =>
                    setHoverNodeId((id) => (id === node.id ? null : id))
                  }
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={16}
                    filter="url(#nv-node-shadow)"
                    fill={NODE_FILL[node.type]}
                    stroke={
                      connectSource || connectTarget
                        ? "#E5484D"
                        : selected
                          ? "#2F9FD8"
                          : NODE_STROKE[node.type]
                    }
                    strokeWidth={
                      selected || connectSource || connectTarget ? 2 : 1
                    }
                  />
                  <text
                    x={14}
                    y={24}
                    fontSize={10.5}
                    fontWeight={600}
                    letterSpacing={0.8}
                    fill={NODE_STROKE[node.type]}
                  >
                    {nodeTypeLabel(t, node.type).toUpperCase()}
                  </text>
                  <text
                    x={14}
                    y={48}
                    fontSize={15}
                    fontWeight={600}
                    fill="#21262B"
                  >
                    {shown}
                  </text>
                  {/* Border grab area: pull a line from anywhere on
                      the border. Invisible, but the cursor changes
                      and hint dots appear on hover/selection. */}
                  {!readOnly && (
                    <rect
                      width={NODE_W}
                      height={NODE_H}
                      rx={16}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={Math.max(14, 18 / view.k)}
                      className="cursor-crosshair"
                      onPointerDown={(e) => onBorderPointerDown(e, node)}
                    />
                  )}
                  {!readOnly && showHints &&
                    (
                      [
                        { side: "top", t: 0.5 },
                        { side: "right", t: 0.5 },
                        { side: "bottom", t: 0.5 },
                        { side: "left", t: 0.5 },
                      ] as GraphAnchor[]
                    ).map((anchor) => {
                      const p = anchorPoint(
                        { ...node, x: 0, y: 0 },
                        anchor,
                      );
                      return (
                        <circle
                          key={anchor.side}
                          cx={p.x}
                          cy={p.y}
                          r={4.5 / view.k}
                          fill="#FFFFFF"
                          stroke="#2F9FD8"
                          strokeWidth={1.75 / view.k}
                          pointerEvents="none"
                        />
                      );
                    })}
                  {connectTarget && connectDrag?.targetAnchor && (
                    <circle
                      cx={
                        anchorPoint(
                          { ...node, x: 0, y: 0 },
                          connectDrag.targetAnchor,
                        ).x
                      }
                      cy={
                        anchorPoint(
                          { ...node, x: 0, y: 0 },
                          connectDrag.targetAnchor,
                        ).y
                      }
                      r={6 / view.k}
                      fill="#E5484D"
                      stroke="#FFFFFF"
                      strokeWidth={2 / view.k}
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        {graph.nodes.length === 0 && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 pb-20 pt-16 text-center font-reader text-lg font-medium text-ink/55 dark:text-white/55">
            {emptyLabel ?? t.wrGraphEmpty}
          </p>
        )}
        {(connectFromId || connectDrag) && (
          <p
            role="status"
            className="aks-toast-centered pointer-events-none absolute left-1/2 top-[calc(3.625rem+env(safe-area-inset-top))] z-40 max-w-[min(calc(100%-24px),calc(100vw-24px))] -translate-x-1/2 rounded-full border border-ice-deep/15 bg-white/85 px-4 py-2 text-center text-[13px] font-semibold text-ice-deep shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite/85 dark:text-ice-bright"
          >
            {connectDrag ? t.wrGraphDragHint : t.wrGraphConnectHint}
          </p>
        )}

        {!readOnly && editingNode && (
          <div className={`${panelClass} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <span className="aks-h3">{nodeTypeLabel(t, editingNode.type)}</span>
              <button
                type="button"
                aria-label={t.close}
                onClick={() => setEditingNodeId(null)}
                className="aks-icon-btn -mr-1 shrink-0"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-5 w-5"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="grid gap-3">
              <label className={labelClass}>
                {t.wrGraphNodeType}
                <select
                  value={editingNode.type}
                  onChange={(e) =>
                    updateNode(editingNode.id, {
                      type: e.target.value as GraphNodeType,
                    })
                  }
                  className={fieldClass}
                >
                  {GRAPH_NODE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {nodeTypeLabel(t, type)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                {t.wrGraphNodeTitle}
                <input
                  value={editingNode.title}
                  maxLength={120}
                  onChange={(e) =>
                    updateNode(editingNode.id, { title: e.target.value })
                  }
                  className={fieldClass}
                />
              </label>
            </div>
            <label className={labelClass}>
              {t.wrGraphNodeNote}
              <textarea
                value={editingNode.note}
                rows={3}
                onChange={(e) =>
                  updateNode(editingNode.id, { note: e.target.value })
                }
                className="aks-input resize-y leading-6"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setConnectFromId(editingNode.id);
                  // Close the panel so the target node is visible.
                  setEditingNodeId(null);
                }}
                className="aks-btn-primary flex-1 !rounded-full"
              >
                {t.wrGraphConnect}
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
              <button
                type="button"
                onClick={() => deleteNode(editingNode.id)}
                className="aks-btn-danger flex-1 !rounded-full"
              >
                {t.wrGraphDeleteNode}
              </button>
            </div>
          </div>
        )}

        {!readOnly && selectedEdge && (
          <div className={panelClass}>
            <div className="mb-2 flex items-center justify-end">
              <button
                type="button"
                aria-label={t.close}
                onClick={() => setSelectedEdgeId(null)}
                className="aks-icon-btn -mr-1 shrink-0"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-5 w-5"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <label className={labelClass}>
              {t.wrGraphEdgeLabel}
              <select
                value={selectedEdge.label}
                onChange={(e) =>
                  onChange({
                    ...graph,
                    edges: graph.edges.map((edge) =>
                      edge.id === selectedEdge.id
                        ? {
                            ...edge,
                            label: e.target.value as GraphEdgeLabel,
                          }
                        : edge,
                    ),
                  })
                }
                className={fieldClass}
              >
                {GRAPH_EDGE_LABELS.map((label) => (
                  <option key={label} value={label}>
                    {edgeLabelText(t, label)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                onChange({
                  ...graph,
                  edges: graph.edges.filter((e) => e.id !== selectedEdge.id),
                });
                setSelectedEdgeId(null);
              }}
              className="aks-btn-danger mt-3 w-full !rounded-full"
            >
              {t.wrGraphDeleteEdge}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
