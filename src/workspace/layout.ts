/**
 * Desk layout — size classes and a row packer over a 12-column grid.
 *
 * The desk's panel order IS the layout. Each panel has a size class:
 *   l = full row · m = half row · s = small.
 * Packing, in order:
 *   - l takes a row of its own;
 *   - two m share a row;
 *   - small panels next to an m stack in the other half (up to 3);
 *   - small panels with no m beside them sit four to a row.
 * Rows collapse to one column when the desk is narrow (container queries in style.css).
 */

export type PanelSize = 's' | 'm' | 'l';

export const PANEL_SIZES: PanelSize[] = ['s', 'm', 'l'];

export interface PanelRef {
  id: string;
  size: PanelSize;
}

/** One half (or the full width) of a row: a single panel, or a stack of small ones. */
export type Slot = { kind: 'panel'; id: string; size: PanelSize } | { kind: 'stack'; ids: string[] };

export interface Row {
  /** full: one l · halves: up to two half slots · quarters: up to four small panels */
  kind: 'full' | 'halves' | 'quarters';
  slots: Slot[];
}

const MAX_STACK = 3;

export function packRows(panels: PanelRef[]): Row[] {
  const rows: Row[] = [];
  let cur: Row | null = null;
  const flush = () => {
    if (cur && cur.slots.length) rows.push(cur);
    cur = null;
  };
  const halfCount = (r: Row) => r.slots.length;

  for (const p of panels) {
    if (p.size === 'l') {
      flush();
      rows.push({ kind: 'full', slots: [{ kind: 'panel', id: p.id, size: 'l' }] });
      continue;
    }
    if (p.size === 'm') {
      const row = cur as Row | null;
      if (row && row.kind === 'halves' && halfCount(row) < 2) {
        row.slots.push({ kind: 'panel', id: p.id, size: 'm' });
      } else if (row && row.kind === 'quarters' && row.slots.length <= 2) {
        // A medium after one or two small panels: those become a stack in the left half.
        const ids = row.slots.map((s) => (s.kind === 'panel' ? s.id : '')).filter(Boolean);
        cur = { kind: 'halves', slots: [{ kind: 'stack', ids }, { kind: 'panel', id: p.id, size: 'm' }] };
      } else {
        flush();
        cur = { kind: 'halves', slots: [{ kind: 'panel', id: p.id, size: 'm' }] };
      }
      if ((cur as Row).kind === 'halves' && halfCount(cur as Row) === 2) {
        const last = (cur as Row).slots[1]!;
        // Leave the row open only if the right half is a stack that can still take small panels.
        if (last.kind === 'panel') flush();
      }
      continue;
    }
    // small
    const row = cur as Row | null;
    if (row && row.kind === 'halves') {
      const last = row.slots[row.slots.length - 1]!;
      if (halfCount(row) === 1) {
        row.slots.push({ kind: 'stack', ids: [p.id] });
      } else if (last.kind === 'stack' && last.ids.length < MAX_STACK) {
        last.ids.push(p.id);
      } else {
        flush();
        cur = { kind: 'quarters', slots: [{ kind: 'panel', id: p.id, size: 's' }] };
      }
      if (cur) {
        const l2 = (cur as Row).slots[(cur as Row).slots.length - 1]!;
        if ((cur as Row).kind === 'halves' && l2.kind === 'stack' && l2.ids.length >= MAX_STACK) flush();
      }
      continue;
    }
    if (row && row.kind === 'quarters' && row.slots.length < 4) {
      row.slots.push({ kind: 'panel', id: p.id, size: 's' });
      if (row.slots.length === 4) flush();
      continue;
    }
    flush();
    cur = { kind: 'quarters', slots: [{ kind: 'panel', id: p.id, size: 's' }] };
  }
  flush();
  return rows;
}

/** Plain-words position of a panel, for tool results and the desk note. */
export function describePosition(rows: Row[], id: string, nameOf: (id: string) => string): string {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const rowNo = `row ${r + 1}`;
    for (let s = 0; s < row.slots.length; s++) {
      const slot = row.slots[s]!;
      const others = row.slots.filter((_, i) => i !== s);
      const neighbour = others
        .flatMap((o) => (o.kind === 'panel' ? [o.id] : o.ids))
        .map(nameOf)
        .join(' and ');
      if (slot.kind === 'panel' && slot.id === id) {
        if (row.kind === 'full') return `${rowNo}, full width`;
        if (row.kind === 'quarters') return `${rowNo}, small${neighbour ? `, beside ${neighbour}` : ''}`;
        return `${rowNo}, ${s === 0 ? 'left' : 'right'} half${neighbour ? `, beside ${neighbour}` : ''}`;
      }
      if (slot.kind === 'stack' && slot.ids.includes(id)) {
        const stackMates = slot.ids.filter((x) => x !== id).map(nameOf);
        return `${rowNo}, ${s === 0 ? 'left' : 'right'} half, stacked${stackMates.length ? ` with ${stackMates.join(' and ')}` : ''}${neighbour ? ` beside ${neighbour}` : ''}`;
      }
    }
  }
  return 'not on the desk';
}

export function rowOf(rows: Row[], id: string): number {
  return rows.findIndex((r) => r.slots.some((s) => (s.kind === 'panel' ? s.id === id : s.ids.includes(id))));
}

/** Where a new panel goes. Unset fields keep the defaults (kind's size, end of the desk). */
export interface Placement {
  size?: PanelSize;
  /** Panel id to sit right after (and beside, when sizes allow). */
  beside?: string;
  position?: 'top' | 'end';
}

export interface ArrangeChanges {
  /** Panel ids in the order they should come first; panels not listed keep their relative order after them. */
  order?: string[];
  sizes?: { panel: string; size: PanelSize }[];
  move?: { panel: string; dir: -1 | 1 };
}
