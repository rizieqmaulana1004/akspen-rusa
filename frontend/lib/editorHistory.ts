// frontend/lib/editorHistory.ts — undo/redo history for the writing
// editor. The browser's native execCommand undo stack breaks as soon
// as the editor manipulates the DOM itself (block conversion,
// divider/token insertion, autoformat), which made the rail
// undo/redo icons silently do nothing. This keeps snapshots of the
// serialized body instead: deterministic on desktop and mobile.
// Pure logic, unit tested in lib/editorHistory.test.ts.

export interface EditorHistory {
  /** Record a new state (no-op when identical to the present). */
  push(state: string): void;
  /** Step back; returns the state to restore, or null at the start. */
  undo(): string | null;
  /** Step forward; returns the state to restore, or null at the end. */
  redo(): string | null;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Forget everything except the given state (chapter switch). */
  reset(state: string): void;
}

export function createEditorHistory(limit = 60): EditorHistory {
  let past: string[] = [];
  let present: string | null = null;
  let future: string[] = [];

  return {
    push(state: string) {
      if (state === present) return;
      if (present !== null) {
        past.push(present);
        if (past.length > limit) past = past.slice(past.length - limit);
      }
      present = state;
      future = [];
    },
    undo() {
      if (present === null || past.length === 0) return null;
      future.unshift(present);
      present = past.pop() as string;
      return present;
    },
    redo() {
      if (present === null || future.length === 0) return null;
      past.push(present);
      present = future.shift() as string;
      return present;
    },
    canUndo() {
      return past.length > 0;
    },
    canRedo() {
      return future.length > 0;
    },
    reset(state: string) {
      past = [];
      future = [];
      present = state;
    },
  };
}
