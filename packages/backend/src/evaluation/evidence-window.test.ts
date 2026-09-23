import { describe, expect, it } from 'vitest';
import type { EvaluationTurn } from './evaluation.js';
import { learnerEvidenceWindows } from './evidence-window.js';

const turn = (
  id: string,
  speaker: EvaluationTurn['speaker'],
  start: number,
  end: number,
  text: string,
): EvaluationTurn => ({
  id,
  speaker,
  startedAtMs: start,
  endedAtMs: end,
  detectedLanguage: null,
  liveTranscript: text,
  audioReferenceId: null,
  metadata: {},
});

describe('learner evidence windows', () => {
  it('groups adjacent learner recording fragments and preserves every source turn', () => {
    const first = turn(
      '10000000-0000-4000-8000-000000000001',
      'learner',
      1_000,
      1_350,
      'Das',
    );
    const second = turn(
      '10000000-0000-4000-8000-000000000002',
      'learner',
      1_900,
      3_200,
      'ist zu viel.',
    );
    const windows = learnerEvidenceWindows([first, second]);

    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      turnIds: [first.id, second.id],
      startMs: 1_000,
      endMs: 3_200,
    });
  });

  it('keeps a bounded three-fragment connected contribution together', () => {
    const first = turn(
      '10000000-0000-4000-8000-000000000001',
      'learner',
      1_000,
      3_000,
      'Das',
    );
    const second = turn(
      '10000000-0000-4000-8000-000000000002',
      'learner',
      3_600,
      11_800,
      'ist zu viel. Ich habe nur drei Euro. Ich habe Geld,',
    );
    const third = turn(
      '10000000-0000-4000-8000-000000000003',
      'learner',
      11_400,
      13_600,
      'aber nur drei Euro.',
    );

    const windows = learnerEvidenceWindows([first, second, third]);

    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      turnIds: [first.id, second.id, third.id],
      startMs: 1_000,
      endMs: 13_600,
    });
  });

  it('does not form an unbounded chain of adjacent learner fragments', () => {
    const first = turn(
      '10000000-0000-4000-8000-000000000001',
      'learner',
      1_000,
      8_000,
      'First contribution.',
    );
    const second = turn(
      '10000000-0000-4000-8000-000000000002',
      'learner',
      8_500,
      17_000,
      'Later contribution.',
    );

    expect(learnerEvidenceWindows([first, second])).toHaveLength(2);
  });

  it('does not cross a completed tutor contribution', () => {
    const first = turn(
      '10000000-0000-4000-8000-000000000001',
      'learner',
      1_000,
      1_500,
      'Ja.',
    );
    const tutor = turn(
      '10000000-0000-4000-8000-000000000003',
      'tutor',
      1_600,
      2_200,
      'Welche Größe?',
    );
    const second = turn(
      '10000000-0000-4000-8000-000000000002',
      'learner',
      2_300,
      3_200,
      'Zwei Kugeln.',
    );

    expect(learnerEvidenceWindows([first, tutor, second])).toHaveLength(2);
  });

  it('marks tutor audio overlapping a learner window as uncertain', () => {
    const learner = turn(
      '10000000-0000-4000-8000-000000000001',
      'learner',
      1_000,
      3_000,
      'Moment, ich meine ...',
    );
    const tutor = turn(
      '10000000-0000-4000-8000-000000000003',
      'tutor',
      2_500,
      3_200,
      'Okay',
    );

    expect(learnerEvidenceWindows([learner, tutor])[0]).toMatchObject({
      boundaryUncertain: true,
      boundaryReasons: ['overlapping_tutor_audio'],
    });
  });
});
