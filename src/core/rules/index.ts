import type { Op } from '../types.ts';
import { ADD_RULES } from './add.ts';
import { DIV_RULES } from './div.ts';
import { MUL_RULES } from './mul.ts';
import { SUB_RULES } from './sub.ts';
import type { Rule } from './types.ts';

export type { Rule, RuleResult } from './types.ts';

export const RULES: Record<Op, readonly Rule[]> = {
  add: ADD_RULES,
  sub: SUB_RULES,
  mul: MUL_RULES,
  div: DIV_RULES,
};
