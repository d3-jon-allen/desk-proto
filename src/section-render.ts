import type { SectionRow, TreatyObject } from './data.ts';
import type { SectionDeskObject } from './desk.ts';
import { esc } from './util.ts';
import { ui } from './workspace/model-view.ts';

export interface SectionRenderOptions {
  /** Flash / agent-touched state. */
  flash?: boolean;
  showRemove?: boolean;
  /**
   * Optional body under the sub-object head.
   * Default is the measure strip; pass markup for a table (or other) body.
   */
  bodyHtml?: string;
  /** Model view: HTML placeholders that replace the card's values (labels stay). */
  slots?: { title: string; parent: string; status: string; itd: string; previous: string; due: string };
}

function displaySectionName(section: string): string {
  return section.replace(' - ', ' – ');
}

function measure(
  label: string,
  value: string,
  opts?: { emphasis?: boolean; numeric?: boolean; html?: string },
): string {
  const classes = ['section-measure', opts?.emphasis ? 'is-emphasis' : '']
    .filter(Boolean)
    .join(' ');
  const valueClass = opts?.numeric ? 'section-measure-value num' : 'section-measure-value';
  return `<div class="${classes}">
    <span class="section-measure-label">${opts?.html !== undefined ? ui('label', label) : esc(label)}</span>
    <span class="${valueClass}">${opts?.html ?? esc(value)}</span>
  </div>`;
}

/**
 * Sub-object card — scoped under a parent entity.
 * Parent context is a single upward chip (not full treaty chrome).
 */
export function renderSectionObject(
  sectionObj: SectionDeskObject,
  treaty: TreatyObject,
  row: SectionRow,
  opts: SectionRenderOptions = {},
): string {
  const highlightDue = sectionObj.highlightDue || row.dueEmphasis;
  const flash = opts.flash ? ' agent-touched' : '';
  const remove = opts.showRemove
    ? `<button type="button" class="icon-btn" data-action="request-remove" data-table-id="${esc(sectionObj.id)}" aria-label="Remove">✕</button>`
    : '';

  const body =
    opts.bodyHtml ??
    `<div class="section-measures" role="group" aria-label="Section measures">
      ${measure('Status', row.status, { html: opts.slots?.status })}
      ${measure('ITD', row.itd, { numeric: true, html: opts.slots?.itd })}
      ${measure('Previously reported', row.previous, { numeric: true, html: opts.slots?.previous })}
      ${measure('Due', row.due === '0' ? '—' : row.due, {
        numeric: true,
        emphasis: highlightDue && row.due !== '0',
        html: opts.slots?.due,
      })}
    </div>`;

  return `<section class="section-object${flash}" data-section-id="${esc(sectionObj.id)}" data-table-id="${esc(sectionObj.id)}">
    <div class="section-object-head">
      <div>
        <h3>${opts.slots ? `${ui('label', 'Section')} ${opts.slots.title}` : `Section: ${esc(displaySectionName(row.section))}`}</h3>
        <div class="section-object-meta">
          <span class="parent-chip" title="Parent object">
            <span class="parent-chip-arrow" aria-hidden="true">↑</span>
            <span class="parent-chip-label">${opts.slots?.parent ?? esc(treaty.label)}</span>
          </span>
        </div>
      </div>
      ${remove ? `<div class="display-head-actions">${remove}</div>` : ''}
    </div>
    ${body}
  </section>`;
}
