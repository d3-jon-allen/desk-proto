/**
 * Claude in the artifact. Inside a published Claude artifact,
 * `claude.use('sample')` answers on the viewer's own Claude account
 * (no API key). Elsewhere it resolves null and the scripted replies run.
 */

import { ENTITY_TYPES } from '../workspace/entity.ts';
import type { Scope } from '../workspace/scope.ts';

export interface SampleTool {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  execute(input: Record<string, unknown>): unknown;
}

export type SampleTurn = { role: 'user' | 'assistant'; content: string };

export type SampleFn = (
  input: SampleTurn[],
  opts: {
    cache: false;
    modelTier?: 'quick' | 'default' | 'complex';
    tools?: SampleTool[];
    onText?: (u: { text: string }) => void;
  },
) => Promise<{ text: string }>;

export interface SampleError {
  code?: string;
  text?: string;
}

/** Codes that mean "this view can't use Claude" — fall back to scripted replies. */
export const PERMANENT_SAMPLE_ERRORS = [
  'not_granted',
  'sampling_disabled',
  'not_declared',
  'capability_disabled',
  'capability_removed',
  'tools_unavailable',
];

export function loadSample(onReady: (fn: SampleFn | null) => void): void {
  (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude
    ?.use('sample')
    .then((s) => onReady((s as SampleFn | null) ?? null))
    .catch(() => onReady(null));
}

/** Standing instructions: role, operating rules, and the scope's entity catalog. */
export function agentRules(scope: Scope, userName: string, today: string): string {
  const catalog = scope.entityTypes
    .map((id) => {
      const t = ENTITY_TYPES[id]!;
      const fields = t.fields
        .map((f) => (f.link ? `${f.key} (→ ${f.link})` : `${f.key} (${f.role}${f.derived ? ', computed' : ''})`))
        .join(', ');
      return `- ${t.id}: ${t.describe} Fields: ${fields}.`;
    })
    .join('\n');
  const metrics = scope.metrics.map((m) => `- ${m.name} on ${m.entityTypes.join(' / ')}: ${m.describe}`).join('\n');
  return `You are the agent inside a "${scope.label}" workspace prototype. The user is ${userName}; today is ${today}. You operate the workspace for them: the desk shows panels, and you choose which panels show and with what parameters. The data source fills every panel.

How to work:
- Act through your tools. The desk is the answer: prefer showing an entity, a field, a list or a widget over describing it.
- Never invent or compute figures yourself. Numbers come from tool results or from widgets the data source fills. If you don't have a value, say so.
- Each user message ends with a [Desk now: …] note listing the panels on screen. "This policy", "this section" and "this list" refer to those panels; use their ids directly.
- Change the desk only to do what the user asked. To look something up (an id, a value, a count), use find_entities or get_entity, which never change the desk. Use list_entities only when the user wants to see a list.
- Do exactly the asked action, no extras: "show me X" means a list, not opening the first item; drafting a message adds a draft, not a list.
- Replies appear in a narrow chat rail. Write one or two plain sentences, no markdown, no lists. Say what you put on the desk or what you found. Don't repeat numbers a chip or widget already shows.
- draft_message is the only place you write content: a short, factual message for the user to review and send. It never sends anything.
- Joins: fields marked "→ type" link to another entity. Use related_to to get entities joined to one entity (the join path is found for you), or a link path like "member.region" in filters, sort and segment_by. get_entity also reports what's connected to an entity. Before saying something isn't in the data, check whether a join gets you there.
- If a request is outside your tools or the data, say so briefly and offer the nearest thing you can do.

Domain notes:
${scope.rules}

Entity types in scope ("→ type" marks a link):
${catalog}

Metrics for add_widget type "calculation":
${metrics}`;
}
