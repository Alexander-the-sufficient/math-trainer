import type { Op, TagId } from './types.ts';

export interface TagInfo {
  readonly tag: TagId;
  readonly op: Op;
  /** short label for tables and chips */
  readonly label: string;
  /** one-line how-to for the drill start screen */
  readonly howTo: string;
}

const SPLIT_MUL = 'Split into tens and units, multiply each, add.';
const CHUNK_DIV = 'Take out the biggest multiple of ten, then divide what is left.';

/** All 35 trick types, grouped by operation (PLAN.md 5.5). */
export const CATALOG: readonly TagInfo[] = [
  { tag: 'add:round', op: 'add', label: '+ round number', howTo: 'One number is a multiple of ten: add the tens directly.' },
  { tag: 'add:no-carry', op: 'add', label: '+ no carry', howTo: 'Add tens to tens and units to units.' },
  { tag: 'add:compensate', op: 'add', label: '+ ending in 8 or 9', howTo: 'Round the 8 or 9 number up, add, take the extra off.' },
  { tag: 'add:carry', op: 'add', label: '+ with carry', howTo: 'Keep the larger number whole, add the tens of the other, then its units.' },

  { tag: 'sub:round', op: 'sub', label: '− round number', howTo: 'Subtract the tens directly.' },
  { tag: 'sub:no-borrow', op: 'sub', label: '− no borrow', howTo: 'Subtract the tens, then the units.' },
  { tag: 'sub:count-up', op: 'sub', label: '− count up', howTo: 'Count up from the smaller number through the round number.' },
  { tag: 'sub:compensate', op: 'sub', label: '− ending in 8 or 9', howTo: 'Subtract the round number above it, add the extra back.' },
  { tag: 'sub:borrow', op: 'sub', label: '− with borrow', howTo: 'Subtract the tens, then the units, crossing the ten.' },

  { tag: 'mul:fact', op: 'mul', label: '× table fact', howTo: 'Times-table recall.' },
  { tag: 'mul:tens', op: 'mul', label: '× round number', howTo: 'Multiply without the zero, then put the zero back.' },
  { tag: 'mul:near-round', op: 'mul', label: '× ends in 9 or 98', howTo: 'Multiply the round number above it, subtract the extra.' },
  { tag: 'mul:x2', op: 'mul', label: '×2', howTo: 'Double the number.' },
  { tag: 'mul:x3', op: 'mul', label: '×3', howTo: SPLIT_MUL },
  { tag: 'mul:x4', op: 'mul', label: '×4', howTo: 'Double twice.' },
  { tag: 'mul:x5', op: 'mul', label: '×5', howTo: 'Halve and multiply by ten (odd number: multiply by ten, then halve).' },
  { tag: 'mul:x6', op: 'mul', label: '×6', howTo: SPLIT_MUL },
  { tag: 'mul:x7', op: 'mul', label: '×7', howTo: SPLIT_MUL },
  { tag: 'mul:x8', op: 'mul', label: '×8', howTo: SPLIT_MUL },
  { tag: 'mul:x9', op: 'mul', label: '×9', howTo: 'Ten times the number, minus the number.' },
  { tag: 'mul:x11', op: 'mul', label: '×11', howTo: 'Ten times the number, plus the number.' },
  { tag: 'mul:x12', op: 'mul', label: '×12', howTo: 'Ten times the number, plus double the number.' },

  { tag: 'div:fact', op: 'div', label: '÷ table fact', howTo: 'Times-table recall in reverse.' },
  { tag: 'div:tens', op: 'div', label: '÷ round answer', howTo: 'Divide without the zero, then put the zero back.' },
  { tag: 'div:near-round', op: 'div', label: '÷ answer ends in 9 or 98', howTo: 'Round up to a multiple you know, divide, subtract the extra.' },
  { tag: 'div:d2', op: 'div', label: '÷2', howTo: 'Halve the number.' },
  { tag: 'div:d3', op: 'div', label: '÷3', howTo: CHUNK_DIV },
  { tag: 'div:d4', op: 'div', label: '÷4', howTo: 'Halve twice.' },
  { tag: 'div:d5', op: 'div', label: '÷5', howTo: 'Double, then divide by ten.' },
  { tag: 'div:d6', op: 'div', label: '÷6', howTo: CHUNK_DIV },
  { tag: 'div:d7', op: 'div', label: '÷7', howTo: CHUNK_DIV },
  { tag: 'div:d8', op: 'div', label: '÷8', howTo: 'Halve three times.' },
  { tag: 'div:d9', op: 'div', label: '÷9', howTo: CHUNK_DIV },
  { tag: 'div:d11', op: 'div', label: '÷11', howTo: CHUNK_DIV },
  { tag: 'div:d12', op: 'div', label: '÷12', howTo: CHUNK_DIV },
];

const BY_TAG = new Map(CATALOG.map((info) => [info.tag, info]));

export function tagInfo(tag: TagId): TagInfo {
  return BY_TAG.get(tag) ?? { tag, op: tag.split(':')[0] as Op, label: tag, howTo: '' };
}

export function isKnownTag(tag: TagId): boolean {
  return BY_TAG.has(tag);
}
