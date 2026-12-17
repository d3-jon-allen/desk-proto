/** Chat thread message model — shared by the desk and the agent tools. */

import type { DeskOp } from './desk.ts';
import type { CalculationBlock } from './insight.ts';

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'calc'; calc: CalculationBlock; apply?: DeskOp }
  | { type: 'chip'; label: string; value: string; apply?: DeskOp };

export interface Message {
  role: 'agent' | 'user';
  parts: MessagePart[];
}
