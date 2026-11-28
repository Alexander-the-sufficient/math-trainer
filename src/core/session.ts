import { MAX_INPUT_DIGITS, ROUND_MS } from './config.ts';
import type { QuestionSource } from './generator.ts';
import { present } from './question.ts';
import { opIndex, type Answer, type Question, type Round } from './types.ts';

export type Phase = 'idle' | 'running' | 'hint' | 'done';
export type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type Key = Digit | 'back' | 'clear';

export interface AnsweredQuestion {
  readonly q: Question;
  readonly ms: number;
  readonly errors: number;
  /** drills only: not answered in time, so the hint showed the answer; ms is the hint threshold */
  readonly hinted?: true;
}

export interface SessionState {
  readonly phase: Phase;
  readonly question: Question | null;
  readonly questionText: string;
  readonly input: string;
  readonly score: number;
  readonly secondsLeft: number;
  readonly answered: readonly AnsweredQuestion[];
  /** the unanswered drill question whose method is being shown (phase 'hint') */
  readonly hint: AnsweredQuestion | null;
  /** true when the round was left early; such rounds are never saved */
  readonly aborted: boolean;
}

export interface SessionOptions {
  readonly source: QuestionSource;
  readonly durationMs?: number;
  /** drills only: once a question has gone unanswered this long, stop the clock and show its method */
  readonly hintAfterMs?: number | null;
}

/**
 * One timed round (PLAN.md 4.2, 4.3, 6.4). Pure state machine: every method takes
 * the timestamp explicitly and nothing here reads a clock or starts a timer.
 * Timestamps share one timebase (performance.now() / event.timeStamp in the app).
 */
export class RoundSession {
  private state: SessionState;
  private readonly listeners = new Set<() => void>();
  private readonly source: QuestionSource;
  private readonly durationMs: number;
  private readonly hintAfterMs: number | null;
  private deadline = 0;
  private questionStart = 0;
  private frozenRemaining = 0;
  private answerText = '';
  private errors = 0;

  constructor(opts: SessionOptions) {
    this.source = opts.source;
    this.durationMs = opts.durationMs ?? ROUND_MS;
    this.hintAfterMs = opts.hintAfterMs ?? null;
    this.state = {
      phase: 'idle',
      question: null,
      questionText: '',
      input: '',
      score: 0,
      secondsLeft: Math.ceil(this.durationMs / 1000),
      answered: [],
      hint: null,
      aborted: false,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SessionState => this.state;

  start(t: number): void {
    if (this.state.phase !== 'idle') return;
    this.deadline = t + this.durationMs;
    this.set({ phase: 'running', ...this.nextQuestion(t), secondsLeft: this.secondsAt(t) });
  }

  press(key: Key, t: number): void {
    if (this.state.phase !== 'running') return;
    if (this.advanceClock(t)) return;
    const { input } = this.state;
    if (key === 'back') {
      if (input) this.set({ input: input.slice(0, -1) });
      return;
    }
    if (key === 'clear') {
      if (input) this.set({ input: '' });
      return;
    }
    if (input.length >= MAX_INPUT_DIGITS) return;

    const next = input + key;
    if (this.answerText.startsWith(input) && !this.answerText.startsWith(next)) this.errors++;
    if (next !== this.answerText) {
      this.set({ input: next });
      return;
    }

    // Completed: this keystroke ends this question and starts the next one.
    const done: AnsweredQuestion = {
      q: this.state.question!,
      ms: Math.max(0, Math.round(t - this.questionStart)),
      errors: this.errors,
    };
    this.set({
      answered: [...this.state.answered, done],
      score: this.state.score + 1,
      ...this.nextQuestion(t),
      secondsLeft: this.secondsAt(t),
    });
  }

  /** Called by the UI timer. Ends the round at the deadline and, in drills, shows the hint when it is due. */
  tick(t: number): void {
    if (this.state.phase !== 'running') return;
    if (this.advanceClock(t)) return;
    const secondsLeft = this.secondsAt(t);
    if (secondsLeft !== this.state.secondsLeft) this.set({ secondsLeft });
  }

  /** Leaves the hint card; the clock resumes and the next question is timed from now. */
  dismissHint(t: number): void {
    if (this.state.phase !== 'hint') return;
    this.deadline = t + this.frozenRemaining;
    this.set({ phase: 'running', hint: null, ...this.nextQuestion(t), secondsLeft: this.secondsAt(t) });
  }

  /** Leaves the round early. Nothing from an aborted round is saved. */
  abort(): void {
    if (this.state.phase === 'done') return;
    this.set({ phase: 'done', aborted: true, hint: null });
  }

  /**
   * Applies whichever comes first and has passed by `t`: the round deadline or the drill hint.
   * Returns true when the round left the running phase.
   */
  private advanceClock(t: number): boolean {
    const hintAt = this.hintAfterMs === null ? Infinity : this.questionStart + this.hintAfterMs;
    if (this.deadline <= hintAt) {
      if (t < this.deadline) return false;
      this.finish();
      return true;
    }
    if (t < hintAt) return false;
    this.showHint(hintAt);
    return true;
  }

  /** The question went unanswered for hintAfterMs: log it at that time and show its method. */
  private showHint(at: number): void {
    const missed: AnsweredQuestion = { q: this.state.question!, ms: this.hintAfterMs!, errors: this.errors, hinted: true };
    // Timed from when the hint was due, not when the timer noticed, so the round stays exactly 120 s.
    this.frozenRemaining = this.deadline - at;
    this.set({
      phase: 'hint',
      hint: missed,
      answered: [...this.state.answered, missed],
      input: '',
      secondsLeft: this.secondsAt(at),
    });
  }

  private finish(): void {
    // The question on screen at the deadline is dropped.
    this.set({ phase: 'done', secondsLeft: 0, input: '' });
  }

  private nextQuestion(t: number): Pick<SessionState, 'question' | 'questionText' | 'input'> {
    const q = this.source.next();
    const p = present(q);
    this.answerText = String(p.answer);
    this.errors = 0;
    this.questionStart = t;
    return { question: q, questionText: p.text, input: '' };
  }

  private secondsAt(t: number): number {
    return Math.max(0, Math.ceil((this.deadline - t) / 1000));
  }

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

/** Builds the stored record for a finished, non-aborted round (PLAN.md 6.1). */
export function buildRound(args: {
  id: string;
  startedAt: number;
  deviceId: string;
  mode: 's' | 'd';
  answered: readonly AnsweredQuestion[];
}): Round {
  return {
    id: args.id,
    t: args.startedAt,
    d: args.deviceId,
    mode: args.mode,
    a: args.answered.map(({ q, ms, errors }): Answer => [opIndex(q.op), q.a, q.b, ms, errors]),
  };
}
