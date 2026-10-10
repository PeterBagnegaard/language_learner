import type { EvaluationTurn } from './evaluation.js';

export type LearnerEvidenceWindow = {
  id: string;
  turns: readonly EvaluationTurn[];
  turnIds: readonly string[];
  startMs: number;
  endMs: number;
  boundaryUncertain: boolean;
  boundaryReasons: readonly string[];
};

export type EvidenceWindowOptions = {
  maximumFragmentGapMs?: number;
  maximumWindowDurationMs?: number;
};

/**
 * Groups recording fragments that belong to one learner contribution without
 * using language-specific grammar heuristics. Source turn identities and
 * timing are retained so downstream evidence can always be traced back.
 */
export function learnerEvidenceWindows(
  turns: readonly EvaluationTurn[],
  options: EvidenceWindowOptions = {},
): LearnerEvidenceWindow[] {
  const maximumFragmentGapMs = options.maximumFragmentGapMs ?? 1_500;
  const maximumWindowDurationMs = options.maximumWindowDurationMs ?? 15_000;
  const chronological = [...turns].sort(
    (left, right) =>
      left.startedAtMs - right.startedAtMs ||
      left.endedAtMs - right.endedAtMs ||
      left.id.localeCompare(right.id),
  );
  const learners = chronological.filter(({ speaker }) => speaker === 'learner');
  const windows: LearnerEvidenceWindow[] = [];

  for (const learner of learners) {
    const previous = windows.at(-1);
    if (
      !previous ||
      !canMerge(
        previous,
        learner,
        chronological,
        maximumFragmentGapMs,
        maximumWindowDurationMs,
      )
    ) {
      windows.push(toWindow(learner, chronological));
      continue;
    }

    const turnsInWindow = [...previous.turns, learner];
    const boundary = boundaryEvidence(
      chronological,
      previous.endMs,
      learner.startedAtMs,
      learner.endedAtMs,
    );
    windows[windows.length - 1] = {
      id: `learner-window:${turnsInWindow.map(({ id }) => id).join(':')}`,
      turns: turnsInWindow,
      turnIds: turnsInWindow.map(({ id }) => id),
      startMs: previous.startMs,
      endMs: Math.max(previous.endMs, learner.endedAtMs),
      boundaryUncertain: previous.boundaryUncertain || boundary.uncertain,
      boundaryReasons: unique([
        ...previous.boundaryReasons,
        ...boundary.reasons,
      ]),
    };
  }

  return windows;
}

function canMerge(
  previous: LearnerEvidenceWindow,
  next: EvaluationTurn,
  allTurns: readonly EvaluationTurn[],
  maximumGapMs: number,
  maximumDurationMs: number,
): boolean {
  const gapMs = next.startedAtMs - previous.endMs;
  if (gapMs < -500 || gapMs > maximumGapMs) return false;
  if (next.endedAtMs - previous.startMs > maximumDurationMs) return false;

  // A completed tutor contribution between fragments is a real conversational
  // boundary. Tutor audio that begins only after the learner has resumed is
  // overlap/interruption uncertainty, not proof of a new learner contribution.
  return !allTurns.some(
    (turn) =>
      turn.speaker === 'tutor' &&
      turn.startedAtMs >= previous.endMs &&
      turn.startedAtMs < next.startedAtMs,
  );
}

function toWindow(
  turn: EvaluationTurn,
  allTurns: readonly EvaluationTurn[],
): LearnerEvidenceWindow {
  const overlap = boundaryEvidence(
    allTurns,
    turn.startedAtMs,
    turn.startedAtMs,
    turn.endedAtMs,
  );
  return {
    id: `learner-window:${turn.id}`,
    turns: [turn],
    turnIds: [turn.id],
    startMs: turn.startedAtMs,
    endMs: turn.endedAtMs,
    boundaryUncertain: overlap.uncertain,
    boundaryReasons: overlap.reasons,
  };
}

function boundaryEvidence(
  turns: readonly EvaluationTurn[],
  boundaryStartMs: number,
  learnerStartMs: number,
  learnerEndMs: number,
): { uncertain: boolean; reasons: string[] } {
  const overlappingTutor = turns.some(
    (turn) =>
      turn.speaker === 'tutor' &&
      turn.startedAtMs < learnerEndMs &&
      turn.endedAtMs > learnerStartMs &&
      turn.startedAtMs >= boundaryStartMs,
  );
  return overlappingTutor
    ? { uncertain: true, reasons: ['overlapping_tutor_audio'] }
    : { uncertain: false, reasons: [] };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** Tutor boundaries, never pause/duration limits, define simple evaluator windows. */
export function contributionEvidenceWindows(
  turns: readonly EvaluationTurn[],
): LearnerEvidenceWindow[] {
  const chronological = [...turns].sort(
    (a, b) =>
      a.startedAtMs - b.startedAtMs ||
      a.endedAtMs - b.endedAtMs ||
      a.id.localeCompare(b.id),
  );
  const windows: LearnerEvidenceWindow[] = [];
  let current: LearnerEvidenceWindow | undefined;
  for (const turn of chronological) {
    if (turn.speaker === 'tutor') {
      current = undefined;
      continue;
    }
    if (!current) {
      current = toWindow(turn, chronological);
      windows.push(current);
    } else {
      current.turns = [...current.turns, turn];
      current.turnIds = [...current.turnIds, turn.id];
      current.endMs = Math.max(current.endMs, turn.endedAtMs);
      current.id = `learner-window:${current.turnIds.join(':')}`;
    }
    const overlap = chronological.some(
      (t) =>
        t.speaker === 'tutor' &&
        t.startedAtMs < turn.endedAtMs &&
        t.endedAtMs > turn.startedAtMs,
    );
    if (overlap) {
      current.boundaryUncertain = true;
      current.boundaryReasons = ['overlapping_tutor_audio'];
    }
  }
  return windows;
}
