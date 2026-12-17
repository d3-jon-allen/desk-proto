import './style.css';
import './gallery.css';
import { renderCalcChipInBubble, renderReadoutChip } from './chip-render.ts';
import { ATTENTION, TREATIES, defaultViewState } from './data.ts';
import {
  cloneViewForTab,
  createSectionObject,
  createTableObject,
  type TableDeskObject,
} from './desk.ts';
import {
  commissionTrueUpInsight,
  residualInsightMetrics,
  residualInsightPeers,
  residualInsightTor,
  residualItdSumCalculation,
  residualTorCalculation,
  type InsightWidget,
} from './insight.ts';
import { renderInsightWidget } from './insight-render.ts';
import { renderAttentionCard } from './issue-render.ts';
import {
  renderObjectPartParentChip,
  renderObjectPartSectionChip,
  renderObjectPartThresholdChip,
  renderObjectPartViewTabs,
  renderObjectTableBody,
  renderObjectWidget,
} from './object-render.ts';
import { renderSectionObject } from './section-render.ts';
import { esc } from './util.ts';
import { modelView, phField, renderModelLegend } from './workspace/model-view.ts';
// Rebuilds the legacy treaty views from the canonical WAQS model (same data as the desk).
import './workspace/reinsurance.ts';

type GallerySectionId = 'issue' | 'object' | 'object-model' | 'object-parts' | 'insight' | 'chip';

interface GalleryStory {
  id: string;
  title: string;
  blurb: string;
  html: string;
}

interface GallerySection {
  id: GallerySectionId;
  label: string;
  lead: string;
  stories: GalleryStory[];
}

const TOR = TREATIES['tor-qs-2025']!;
const SAMPLE_ISSUE = ATTENTION.find((a) => a.id === 'tor-fix')!;

function objectSections(): TableDeskObject {
  const view = defaultViewState('tor-qs-2025');
  view.highlightDue = true;
  return createTableObject('tor-qs-2025', { id: 'gallery-sections', view });
}

function objectEmpty(): TableDeskObject {
  const view = defaultViewState('tor-qs-2025');
  view.section = 'B - UK';
  view.filtersByView.sections = {
    ...view.filtersByView.sections,
    status: new Set(['Open']),
  };
  return createTableObject('tor-qs-2025', { id: 'gallery-empty', view });
}

function objectSignedLines(): TableDeskObject {
  return createTableObject('tor-qs-2025', {
    id: 'gallery-signed',
    view: cloneViewForTab(defaultViewState('tor-qs-2025'), 'signed-lines'),
  });
}

function objectMultiTab(): TableDeskObject {
  const view = defaultViewState('tor-qs-2025');
  view.enabledViews = new Set(['sections', 'signed-lines', 'contracts']);
  view.highlightDue = true;
  return createTableObject('tor-qs-2025', { id: 'gallery-tabs', view });
}

function renderInsightStory(widget: InsightWidget): string {
  return renderInsightWidget(widget, { showRemove: false, interactiveLinks: false });
}

function renderObjectStory(table: TableDeskObject, extra?: Parameters<typeof renderObjectWidget>[2]): string {
  return renderObjectWidget(table, TOR, {
    showSettings: true,
    showRemove: false,
    showEmptyActions: true,
    ...extra,
  });
}

function sectionRow() {
  return TOR.sections.find((r) => r.section === 'A - EU')!;
}

/** Render with model view on or off (gallery stories are built as strings). */
function withModel<T>(on: boolean, fn: () => T): T {
  const prev = modelView.on;
  modelView.set(on);
  try {
    return fn();
  } finally {
    modelView.set(prev);
  }
}

/** Section card slots in model view: the card is a statement line (one section of a reinsurer's statement). */
function modelSlots() {
  if (!modelView.on) return undefined;
  return {
    title: phField('statement-line', 'section.name'),
    parent: `${phField('statement', 'name')} · ${phField('statement', 'period')}`,
    status: phField('statement-line', 'tieOut'),
    itd: phField('statement-line', 'itd'),
    previous: phField('statement-line', 'previous'),
    due: phField('statement-line', 'due'),
  };
}

function objectStories(model: boolean): GalleryStory[] {
  return withModel(model, () => [
      {
        id: 'object-top',
        title: 'Top-level · table',
        blurb: 'Entity card with treaty chrome and a collection table.',
        html: renderObjectStory(objectSections()),
      },
      {
        id: 'object-tabs',
        title: 'Top-level · multi-tab',
        blurb: 'Same top-level object with several recipes enabled.',
        html: renderObjectStory(objectMultiTab()),
      },
      {
        id: 'object-empty',
        title: 'Header only',
        blurb: 'Top-level chrome with no body — useful when the surface is empty.',
        html: renderObjectStory(objectEmpty(), { headerOnly: true }),
      },
      {
        id: 'object-sub',
        title: 'Sub-object',
        blurb: 'Scoped under a parent — upward chip situates it without full treaty chrome.',
        html: renderSectionObject(
          createSectionObject('tor-qs-2025', 'A - EU', { highlightDue: true }),
          TOR,
          sectionRow(),
          { slots: modelSlots() },
        ),
      },
      {
        id: 'object-sub-table',
        title: 'Sub-object · table',
        blurb: 'Same sub-object frame; body is a full table instead of a measure strip.',
        html: renderSectionObject(
          createSectionObject('tor-qs-2025', 'A - EU', { highlightDue: true }),
          TOR,
          sectionRow(),
          { bodyHtml: renderObjectTableBody(objectSignedLines(), TOR), slots: modelSlots() },
        ),
      },
  ]);
}

const SECTIONS: GallerySection[] = [
  {
    id: 'issue',
    label: 'Issue',
    lead: 'Attention home card — kind rail, copy, and open affordance.',
    stories: [
      {
        id: 'issue-default',
        title: 'Default',
        blurb: 'Kind label + title/detail + open arrow.',
        html: `<div class="gallery-issue-list">${renderAttentionCard(SAMPLE_ISSUE, { interactive: false })}</div>`,
      },
      {
        id: 'issue-no-kind',
        title: 'No kind rail',
        blurb: 'Same card without the kind column (wait / untyped).',
        html: `<div class="gallery-issue-list">${renderAttentionCard(
          { ...SAMPLE_ISSUE, id: 'issue-no-kind', kind: 'wait', title: 'Grouped wait items' },
          { interactive: false },
        )}</div>`,
      },
    ],
  },
  {
    id: 'object',
    label: 'Object',
    lead: 'Top-level entity vs sub-object — parent chip is what marks the scope step-down.',

    stories: objectStories(false),
  },
  {
    id: 'object-model',
    label: 'Object · model',
    lead: 'The same object stories, with each value shown as the object-model slot it comes from instead of sample data. Hover a slot for its object and field.',
    stories: [
      { id: 'object-model-legend', title: 'Field categories', blurb: 'From the reinsurance object model: identity, type, stage, status, attribute, measure, relationship.', html: renderModelLegend() },
      ...objectStories(true).map((st) => ({ ...st, id: `${st.id}-model` })),
    ],
  },
  {
    id: 'object-parts',
    label: 'Object parts',
    lead: 'Inner pieces of the object card — chips, tabs, and other chrome fragments.',
    stories: [
      {
        id: 'part-parent-chip',
        title: 'Parent chip',
        blurb: 'Upward context link on a sub-object.',
        html: `<div class="gallery-parts">${renderObjectPartParentChip(TOR.label)}</div>`,
      },
      {
        id: 'part-section-chip',
        title: 'Section chip',
        blurb: 'Scoped section filter in the table toolbar.',
        html: `<div class="gallery-parts">${renderObjectPartSectionChip('A - EU')}</div>`,
      },
      {
        id: 'part-threshold-chip',
        title: 'Threshold chip',
        blurb: 'Measure threshold applied as a filter chip.',
        html: `<div class="gallery-parts">${renderObjectPartThresholdChip('lossRatio > 10%')}</div>`,
      },
      {
        id: 'part-view-tabs',
        title: 'View tabs',
        blurb: 'Recipe switcher on a top-level object.',
        html: `<div class="gallery-parts">${renderObjectPartViewTabs([
          { id: 'sections', label: 'Tie-out', active: true },
          { id: 'signed-lines', label: 'Sections' },
          { id: 'contracts', label: 'Participations' },
        ])}</div>`,
      },
    ],
  },
  {
    id: 'insight',
    label: 'Insight',
    lead: 'Derived answer card — block types and subject layout, not scenario copy.',
    stories: [
      {
        id: 'insight-calc',
        title: 'Calculation',
        blurb: 'Single subject · equation block.',
        html: renderInsightStory(residualInsightTor()),
      },
      {
        id: 'insight-metrics',
        title: 'Metrics',
        blurb: 'Single subject · metrics strip (no formula).',
        html: renderInsightStory(residualInsightMetrics()),
      },
      {
        id: 'insight-calc-metrics',
        title: 'Calculation + metrics',
        blurb: 'One subject with both block types stacked.',
        html: renderInsightStory(commissionTrueUpInsight()),
      },
      {
        id: 'insight-peers',
        title: 'Subjects split',
        blurb: 'Two subjects side-by-side (`subjects-split` layout).',
        html: renderInsightStory(residualInsightPeers()),
      },
    ],
  },
  {
    id: 'chip',
    label: 'Readout chip',
    lead: 'Chat chips — layout and chrome, not the numbers inside.',
    stories: [
      {
        id: 'chip-calc-bubble',
        title: 'Calc in bubble',
        blurb: 'Row equation inside an agent bubble — default and menu-open states.',
        html: `<div class="gallery-chip-set">
          <div class="gallery-chip-variant">
            <p class="gallery-chip-variant-label">Default</p>
            <div class="gallery-chat">
              ${renderCalcChipInBubble(
                'Material enough to chase (tolerance €1).',
                residualTorCalculation(),
              )}
            </div>
          </div>
          <div class="gallery-chip-variant">
            <p class="gallery-chip-variant-label">Menu open</p>
            <div class="gallery-chat">
              ${renderCalcChipInBubble(
                'Residual / ITD for Torgus on A – EU.',
                residualTorCalculation(),
                { menuOpen: true },
              )}
            </div>
          </div>
        </div>`,
      },
      {
        id: 'chip-sum',
        title: 'Sum layout',
        blurb: 'Stacked addends → total (`layout: sum`).',
        html: `<div class="gallery-chat">
          ${renderCalcChipInBubble(
            'Section ITD across the five open lines rolls up to 6.20M.',
            residualItdSumCalculation(),
          )}
        </div>`,
      },
      {
        id: 'chip-value',
        title: 'Label + value',
        blurb: 'Simple readout chip (not a calculation).',
        html: renderReadoutChip({ label: 'Filter', value: 'LR > 10%' }),
      },
    ],
  },
];

/** Where the gallery lives: standalone page (`#issue`) or embedded in the desk (`#gallery/issue`). */
export interface GalleryMount {
  /** Hash prefix before the section id: '' standalone, 'gallery/' when embedded in the desk. */
  base: string;
  /** Href for the "← Desk" link. */
  backHref: string;
}

function activeSectionId(base: string): GallerySectionId {
  let hash = (location.hash || '#issue').replace(/^#/, '');
  if (hash.startsWith(base)) hash = hash.slice(base.length);
  hash = hash.split('/')[0] ?? '';
  if (SECTIONS.some((s) => s.id === hash)) return hash as GallerySectionId;
  return 'issue';
}

function renderRail(active: GallerySectionId, mount: GalleryMount): string {
  return `<nav class="gallery-rail" aria-label="Components">
    <a class="gallery-back" href="${esc(mount.backHref)}">← Desk</a>
    <p class="gallery-rail-label">Components</p>
    ${SECTIONS.map(
      (s) =>
        `<a class="gallery-rail-item${s.id === active ? ' is-active' : ''}" href="#${esc(mount.base + s.id)}">${esc(s.label)}</a>`,
    ).join('')}
  </nav>`;
}

function renderStory(story: GalleryStory): string {
  return `<article class="gallery-story" id="${esc(story.id)}">
    <header class="gallery-story-head">
      <h2>${esc(story.title)}</h2>
      <p>${esc(story.blurb)}</p>
    </header>
    <div class="gallery-canvas">${story.html}</div>
  </article>`;
}

function renderSection(section: GallerySection): string {
  return `<div class="gallery-main${section.id === 'chip' ? ' gallery-main--compact' : ''}">
    <header class="gallery-top">
      <h1>${esc(section.label)}</h1>
      <p class="gallery-lead">${esc(section.lead)}</p>
    </header>
    <div class="gallery-stories">${section.stories.map(renderStory).join('')}</div>
  </div>`;
}

/** The gallery's full-page markup for the section named in the URL hash. */
export function renderGallery(mount: GalleryMount): string {
  const active = activeSectionId(mount.base);
  const section = SECTIONS.find((s) => s.id === active) ?? SECTIONS[0]!;
  return `<div class="gallery-shell">
    ${renderRail(active, mount)}
    ${renderSection(section)}
  </div>`;
}
