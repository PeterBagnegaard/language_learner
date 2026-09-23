import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { goldenCaseSchema } from '@language-learner/backend';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { slicePcmWav } from './audio-evidence.js';

const directory = fileURLToPath(
  new URL('../../../tests/golden/evaluation/v1/', import.meta.url),
);

describe('evaluation golden fixtures', () => {
  it('contains schema-valid cases with playable, sliceable audio', async () => {
    const manifest = z
      .strictObject({
        version: z.number().int().positive(),
        description: z.string().min(1),
        cases: z.array(goldenCaseSchema).min(1),
      })
      .parse(JSON.parse(await readFile(`${directory}manifest.json`, 'utf8')));

    expect(manifest.cases.length).toBeGreaterThanOrEqual(7);
    for (const goldenCase of manifest.cases) {
      const audio = await readFile(`${directory}${goldenCase.audioFile}`);
      expect(audio.byteLength, goldenCase.id).toBeGreaterThan(44);
      const sample = slicePcmWav(
        audio,
        0,
        Math.min(500, goldenCase.durationMs),
      );
      expect(sample?.byteLength, goldenCase.id).toBeGreaterThan(44);
      for (const observation of goldenCase.expectedObservations) {
        expect(observation.endMs, goldenCase.id).toBeLessThanOrEqual(
          goldenCase.durationMs,
        );
      }
    }
  });
});
