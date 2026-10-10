'use client';

import type { SessionEvaluation } from '@language-learner/api-client';
import { useState } from 'react';

type Run = NonNullable<SessionEvaluation['evaluation']>;
type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
const records = (value: unknown): RecordValue[] =>
  Array.isArray(value) ? value.map(object) : [];
const time = (value: unknown) => {
  const seconds = Math.floor(Number(value ?? 0) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
const stages = [
  ['text_discovery', 'Transcript evaluator', 'Find errors in the transcript'],
  ['audio_discovery', 'Realtime evaluator', 'Find errors in the audio'],
  ['linguistic_adjudication', 'Adjudicator', 'Reconcile the proposed errors'],
] as const;

function Json({ label, value }: { label: string; value: unknown }) {
  return (
    <details className="window-json">
      <summary>{label}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

export function SimpleWindowInspector({
  run,
  sessionId,
  versions,
  onSeek,
  onPlayWindow,
}: {
  run: Run;
  sessionId: string;
  versions: { id: string; version: number }[];
  onSeek(ms: number): void;
  onPlayWindow(startMs: number, endMs: number): void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const windows = records(
    run.stageTraces.find((t) => t.stage === 'evidence_preparation')?.output
      .windows,
  ).sort((a, b) => Number(a.startMs) - Number(b.startMs));
  const active = windows.find((w) => w.id === selected) ?? windows[0];
  const transcript = (w: RecordValue) =>
    run.transcript
      .filter((t) => Array.isArray(w.turnIds) && w.turnIds.includes(t.turnId))
      .map((t) => t.text)
      .join(' ');
  if (!active)
    return (
      <section className="card">
        <h2>Learner windows</h2>
        <p>No learner windows recorded yet.</p>
        <Json label="Available stage records" value={run.stageTraces} />
      </section>
    );
  const transcriptionRequests = records(
    run.stageTraces.find((t) => t.stage === 'transcription')?.output.windows,
  ).filter((entry) => entry.windowId === active.id);
  const findings = (run.simpleFindings ?? []).filter(
    (f) => f.windowId === active.id,
  );
  return (
    <section className="window-inspector">
      <nav className="card window-nav" aria-label="Learner windows">
        <h2>Learner windows</h2>
        <p>
          {windows.length} windows · v{run.version}
        </p>
        {windows.map((w, i) => {
          const count = (run.simpleFindings ?? []).filter(
            (f) => f.windowId === w.id,
          ).length;
          return (
            <button
              key={String(w.id)}
              aria-current={w.id === active.id ? 'true' : undefined}
              onClick={() => setSelected(String(w.id))}
            >
              <strong>
                {i + 1}. {time(w.startMs)}–{time(w.endMs)}
              </strong>
              <span>{transcript(w) || 'Transcript unavailable'}</span>
              <small>
                {count
                  ? `${count} finding${count === 1 ? '' : 's'}`
                  : 'No findings'}
              </small>
            </button>
          );
        })}
      </nav>
      <div className="window-content">
        <section className="card">
          <p className="eyebrow">
            Selected learner window · {time(active.startMs)}–
            {time(active.endMs)}
          </p>
          <h2>{transcript(active) || 'Transcript unavailable'}</h2>
          <button
            onClick={() =>
              onPlayWindow(Number(active.startMs), Number(active.endMs))
            }
          >
            Play window
          </button>{' '}
          <button onClick={() => onSeek(Number(active.startMs))}>
            Seek conversation to {time(active.startMs)}
          </button>
          <p className="muted">
            Machine transcript · audio disagreements do not change this text.
          </p>
          <Json label="Window boundaries and source turns" value={active} />
          {transcriptionRequests.length > 0 ? (
            <Json
              label="Transcription request and response"
              value={transcriptionRequests}
            />
          ) : null}
        </section>
        <div className="window-stages">
          {stages.map(([stage, title, purpose]) => {
            const trace = run.stageTraces.find((t) => t.stage === stage);
            const entries = records(trace?.output.windows).filter(
              (e) => e.windowId === active.id,
            );
            const attempts = entries.filter(
              (e) => e.request || e.replayed || e.error || e.skipped,
            );
            const summary = entries.find((e) => e.findings);
            return (
              <section className="card window-stage" key={stage}>
                <p className="eyebrow">{purpose}</p>
                <h3>{title}</h3>
                {attempts.length === 0 ? (
                  <p>
                    {summary?.skipped
                      ? 'Skipped: neither detector proposed an error.'
                      : 'No request recorded for this window.'}
                  </p>
                ) : (
                  attempts.map((entry, i) => {
                    const output = object(entry.parsed);
                    const errors = records(output.errors);
                    const replay = entry.replayed === true;
                    const source = versions.find(
                      (v) => v.id === entry.sourceEvaluationId,
                    );
                    return (
                      <article className="window-attempt" key={i}>
                        <strong>
                          {replay
                            ? 'Reused output'
                            : `Attempt ${entry.attempt ?? i + 1}`}{' '}
                          · {String(entry.status ?? 'recorded')}
                        </strong>
                        {replay ? (
                          <>
                            <p>
                              No detector request was made in this run. This
                              output was reused from an earlier evaluation.
                            </p>
                            <p>
                              {source ? (
                                <a
                                  href={`?sessionId=${sessionId}&version=${source.version}`}
                                >
                                  Open original inputs and outputs in v
                                  {source.version}
                                </a>
                              ) : (
                                'The source version was not recorded in this historical trace.'
                              )}
                            </p>
                            <Json
                              label="Source configuration"
                              value={entry.sourceConfiguration}
                            />
                          </>
                        ) : entry.request ? (
                          <Json
                            label="Input sent to this component"
                            value={entry.request}
                          />
                        ) : (
                          <p>
                            {entry.reason === 'empty_transcript'
                              ? 'Skipped: the window transcript is empty. Audio evaluation still runs.'
                              : 'No input recorded.'}
                          </p>
                        )}
                        {entry.error ? (
                          <p className="error-banner">{String(entry.error)}</p>
                        ) : null}
                        {Object.keys(output).length ? (
                          <div className="window-output">
                            <h4>{replay ? 'Reused output' : 'Output'}</h4>
                            {output.status ? (
                              <p className="window-status">
                                {String(output.status).replaceAll('_', ' ')}
                              </p>
                            ) : null}
                            {output.heardText !== undefined ? (
                              <>
                                <strong>Reported hearing</strong>
                                <p>
                                  {String(output.heardText) ||
                                    'No hearing account returned.'}
                                </p>
                              </>
                            ) : null}
                            {output.note ? (
                              <>
                                <strong>Evaluator note</strong>
                                <p>{String(output.note)}</p>
                              </>
                            ) : null}
                            {Array.isArray(output.errors) ? (
                              <>
                                <strong>
                                  Proposed errors · {errors.length}
                                </strong>
                                {errors.map((error, j) => (
                                  <div
                                    className="window-error"
                                    id={`candidate-${stage === 'text_discovery' ? 'text' : 'audio'}-${j + 1}`}
                                    key={j}
                                  >
                                    <q>{String(error.evidence)}</q>
                                    <p>{String(error.description)}</p>
                                    {error.suggested_correction ? (
                                      <p>
                                        <strong>Suggested correction:</strong>{' '}
                                        {String(error.suggested_correction)}
                                      </p>
                                    ) : null}
                                    {error.uncertainty ? (
                                      <p>
                                        <strong>Uncertain:</strong>{' '}
                                        {String(error.uncertainty)}
                                      </p>
                                    ) : null}
                                  </div>
                                ))}
                              </>
                            ) : null}
                            <Json label="Structured output" value={output} />
                          </div>
                        ) : null}
                        {entry.rawResponse ? (
                          <Json
                            label="Raw provider response"
                            value={entry.rawResponse}
                          />
                        ) : null}
                        {typeof entry.durationMs === 'number' ? (
                          <small>
                            {(entry.durationMs / 1000).toFixed(1)} seconds
                          </small>
                        ) : null}
                      </article>
                    );
                  })
                )}
                {stage === 'linguistic_adjudication' ? (
                  <div className="window-output">
                    <h4>Learning opportunities · {findings.length}</h4>
                    {findings.map((f) => (
                      <article
                        className={`window-error ${f.status}`}
                        key={f.id}
                      >
                        <strong>{f.status.replaceAll('_', ' ')}</strong>
                        <p>
                          <strong>Error:</strong> {f.evidence}
                        </p>
                        {f.description ? (
                          <p>
                            <strong>Suggested correction:</strong>{' '}
                            {f.description}
                          </p>
                        ) : null}
                        <p>{f.reason}</p>
                        {f.candidates.length > 0 ? (
                          <p>
                            Based on:{' '}
                            {f.candidates.map((c, i) => (
                              <span key={c.id}>
                                {i ? ', ' : ''}
                                <a href={`#candidate-${c.id}`}>
                                  {c.source} proposal {c.id.split('-').at(-1)}
                                </a>
                              </span>
                            ))}
                          </p>
                        ) : null}
                      </article>
                    ))}
                    {!findings.length && run.status !== 'completed' ? (
                      <p>Final findings are not available yet.</p>
                    ) : null}
                  </div>
                ) : null}
                {trace ? (
                  <Json
                    label="Component configuration"
                    value={trace.configuration}
                  />
                ) : null}
              </section>
            );
          })}
        </div>
        <details className="card">
          <summary>Complete run artifacts</summary>
          <p>Raw records for debugging; these are not all model inputs.</p>
          <Json label="Stage records" value={run.stageTraces} />
          <a href={`?sessionId=${sessionId}&version=${run.version}`}>
            Link to v{run.version}
          </a>
        </details>
      </div>
    </section>
  );
}
