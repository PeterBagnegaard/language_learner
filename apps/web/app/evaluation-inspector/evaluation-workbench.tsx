'use client';

import {
  createClient,
  getSessionEvaluation,
  listEvaluationPolicies,
  listSessionEvaluationVersions,
  rerunSessionEvaluation,
  saveEvaluationFeedback,
  setEvaluationHumanReview,
  type EvaluationPolicies,
  type EvaluationVersions,
  type SessionEvaluation,
} from '@language-learner/api-client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SimpleWindowInspector } from './simple-window-inspector';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const client = createClient({ baseUrl: apiUrl });

type EvaluationRun = NonNullable<SessionEvaluation['evaluation']>;
type PolicyKey = EvaluationPolicies['items'][number]['key'];
type StrategyKey =
  | 'transcript_first_v1'
  | 'realtime_audio_v1'
  | 'hybrid_audio_text_v1'
  | 'simple_audio_text_v1'
  | 'written_text_v1';
type FeedbackVerdict = 'useful' | 'correct_but_unimportant' | 'incorrect';

const stageLabels: Record<
  EvaluationRun['stageTraces'][number]['stage'],
  string
> = {
  transcription: '1. Evaluation transcription',
  evidence_preparation: '2. Evidence preparation',
  audio_discovery: '3. Audio discovery',
  text_discovery: '4. Transcript discovery',
  candidate_merge: '5. Candidate merge',
  linguistic_adjudication: '6. Linguistic adjudication',
  proposal_generation: '2. Proposal generation',
  audio_verification: '7. Targeted audio verification',
  adjudication: '8. Deterministic adjudication',
  recommendation_selection: '9. Recommendation selection',
};

export function EvaluationWorkbench({
  sessionId,
  evaluation,
  onSelectEvaluation,
  onSeek,
  onPlayWindow,
}: {
  sessionId: string;
  evaluation: SessionEvaluation;
  onSelectEvaluation(evaluation: SessionEvaluation): void;
  onSeek(milliseconds: number): void;
  onPlayWindow(startMs: number, endMs: number): void;
}) {
  const [versions, setVersions] = useState<EvaluationVersions['items']>([]);
  const [policies, setPolicies] = useState<EvaluationPolicies['items']>([]);
  const [policyKey, setPolicyKey] = useState<PolicyKey>(
    'communication_first_v1',
  );
  const [strategyKey, setStrategyKey] = useState<StrategyKey>(
    evaluation.evaluation?.strategyKey === 'written_text_v1'
      ? 'written_text_v1'
      : 'simple_audio_text_v1',
  );
  const [promptOverlay, setPromptOverlay] = useState('');
  const [replaySourceVersion, setReplaySourceVersion] = useState<number | null>(
    null,
  );
  const [compareVersion, setCompareVersion] = useState<number | null>(null);
  const [comparison, setComparison] = useState<SessionEvaluation | null>(null);
  const [busy, setBusy] = useState(false);
  const [pollingVersion, setPollingVersion] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [missedError, setMissedError] = useState('');
  const [reviewNote, setReviewNote] = useState('');

  const run = evaluation.evaluation;
  const isWritten = run?.strategyKey === 'written_text_v1';
  useEffect(() => {
    setStrategyKey((current) =>
      isWritten
        ? 'written_text_v1'
        : current === 'written_text_v1'
          ? 'simple_audio_text_v1'
          : current,
    );
  }, [isWritten]);

  const refreshOptions = useCallback(async () => {
    const [versionResult, policyResult] = await Promise.all([
      listSessionEvaluationVersions({ client, path: { sessionId } }),
      listEvaluationPolicies({ client, path: { sessionId } }),
    ]);
    if (versionResult.data) setVersions(versionResult.data.items);
    if (policyResult.data) setPolicies(policyResult.data.items);
  }, [sessionId]);

  useEffect(() => {
    void refreshOptions();
  }, [refreshOptions, run?.status, run?.version]);

  const selectVersion = useCallback(
    async (version: number) => {
      setBusy(true);
      setMessage(null);
      const result = await getSessionEvaluation({
        client,
        path: { sessionId },
        query: { version },
      });
      setBusy(false);
      if (result.error) {
        setMessage(result.error.error.message);
      } else {
        onSelectEvaluation(result.data);
      }
    },
    [onSelectEvaluation, sessionId],
  );

  useEffect(() => {
    if (compareVersion === null) {
      setComparison(null);
      return;
    }
    void getSessionEvaluation({
      client,
      path: { sessionId },
      query: { version: compareVersion },
    }).then((result) => setComparison(result.data ?? null));
  }, [compareVersion, sessionId]);

  const rerun = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const result = await rerunSessionEvaluation({
      client,
      path: { sessionId },
      body: {
        strategyKey,
        policyKey,
        promptOverlay: ['simple_audio_text_v1', 'written_text_v1'].includes(
          strategyKey,
        )
          ? null
          : promptOverlay.trim() || null,
        replaySourceVersion: [
          'hybrid_audio_text_v1',
          'simple_audio_text_v1',
        ].includes(strategyKey)
          ? replaySourceVersion
          : null,
      },
    });
    setBusy(false);
    if (result.error) {
      setMessage(result.error.error.message);
      return;
    }
    setMessage(
      `Evaluation v${result.data.evaluationVersion} queued. The worker will process it in the background.`,
    );
    await refreshOptions();
    setPollingVersion(result.data.evaluationVersion);
    void waitForEvaluation(
      sessionId,
      result.data.evaluationVersion,
      (snapshot, attempt) => {
        if (snapshot) onSelectEvaluation(snapshot);
        if (
          attempt === 10 &&
          (!snapshot?.evaluation || snapshot.evaluation.status === 'queued')
        ) {
          setMessage(
            `Evaluation v${result.data.evaluationVersion} is still queued. No worker has claimed it. Run only this job with: pnpm evaluation:run-session -- ${sessionId} ${result.data.evaluationVersion}`,
          );
        }
      },
    ).then((completed) => {
      setPollingVersion(null);
      if (!completed) {
        setMessage(
          `Stopped waiting for evaluation v${result.data.evaluationVersion}. Its saved status is still available after refreshing.`,
        );
        return;
      }
      onSelectEvaluation(completed);
      setMessage(
        completed.evaluation?.status === 'completed'
          ? `Evaluation v${result.data.evaluationVersion} completed.`
          : `Evaluation v${result.data.evaluationVersion} failed. Open its stage trace for details.`,
      );
      void refreshOptions();
    });
  }, [
    onSelectEvaluation,
    policyKey,
    promptOverlay,
    replaySourceVersion,
    refreshOptions,
    sessionId,
    strategyKey,
  ]);

  const saveFeedback = useCallback(
    async (
      evaluationId: string,
      proposalId: string | null,
      annotationId: string | null,
      verdict: FeedbackVerdict | 'missed_error',
      note: string | null = null,
    ) => {
      setBusy(true);
      const result = await saveEvaluationFeedback({
        client,
        path: { sessionId, evaluationId },
        body: { proposalId, annotationId, verdict, note },
      });
      setBusy(false);
      if (result.error) {
        setMessage(result.error.error.message);
        return;
      }
      setMessage('Feedback saved.');
      await selectVersion(run?.version ?? 1);
    },
    [run?.version, selectVersion, sessionId],
  );

  const saveHumanReview = useCallback(
    async (representative: boolean) => {
      if (!run) return;
      setBusy(true);
      const result = await setEvaluationHumanReview({
        client,
        path: { sessionId, evaluationId: run.id },
        body: {
          status: 'reviewed',
          representative,
          note: reviewNote.trim() || null,
        },
      });
      setBusy(false);
      if (result.error) {
        setMessage(result.error.error.message);
        return;
      }
      setMessage(
        representative
          ? 'Evaluation marked as a representative reviewed conversation.'
          : 'Evaluation marked as reviewed.',
      );
      await selectVersion(run.version);
    },
    [reviewNote, run, selectVersion, sessionId],
  );

  const traces = useMemo(
    () => new Map(run?.stageTraces.map((trace) => [trace.stage, trace])),
    [run],
  );

  if (!run) {
    return (
      <section className="card workbench">
        <p className="eyebrow">Evaluation workbench</p>
        <h2>No evaluation run yet</h2>
      </section>
    );
  }

  return (
    <section className="workbench">
      <section className="card workbench-controls">
        <div>
          <p className="eyebrow">Evaluation workbench</p>
          <h2>Evaluation version and runs</h2>
          <p>
            Select a saved version, then inspect each learner window and the
            three components that evaluated it.
          </p>
          <p className="policy-description">
            Reruns require the background worker, send retained learner audio to
            the configured evaluation providers, and may incur provider cost.
          </p>
        </div>
        <div className="version-controls">
          <label>
            Viewing version
            <select
              value={run.version}
              disabled={busy}
              onChange={(event) =>
                void selectVersion(Number(event.target.value))
              }
            >
              {versions.map((version) => (
                <option value={version.version} key={version.id}>
                  v{version.version} · {version.policyKey} · {version.status}
                  {version.representative ? ' · representative' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Compare with
            <select
              value={compareVersion ?? ''}
              onChange={(event) =>
                setCompareVersion(
                  event.target.value ? Number(event.target.value) : null,
                )
              }
            >
              <option value="">No comparison</option>
              {versions
                .filter(({ version }) => version !== run.version)
                .map((version) => (
                  <option value={version.version} key={version.id}>
                    v{version.version} · {version.policyKey}
                    {version.representative ? ' · representative' : ''}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <details>
          <summary>Run a new evaluation</summary>
          <div className="experiment-form">
            <label>
              Evaluation strategy
              <select
                value={strategyKey}
                onChange={(event) => {
                  setStrategyKey(event.target.value as StrategyKey);
                  setReplaySourceVersion(null);
                }}
              >
                {!isWritten && (
                  <>
                    <option value="transcript_first_v1">
                      Transcript first
                    </option>
                    <option value="realtime_audio_v1">
                      Realtime audio discovery (diagnostic)
                    </option>
                    <option value="simple_audio_text_v1">
                      Simple audio + transcript (errors only)
                    </option>
                    <option value="hybrid_audio_text_v1">
                      Hybrid audio + transcript (diagnostic)
                    </option>
                  </>
                )}
                {isWritten && (
                  <option value="written_text_v1">Written messages</option>
                )}
              </select>
            </label>
            <p className="policy-description">
              Reruns are diagnostic versions. They never replace the learner’s
              published conversation review.
            </p>
            {!['simple_audio_text_v1', 'written_text_v1'].includes(
              strategyKey,
            ) ? (
              <label>
                Policy
                <select
                  value={policyKey}
                  onChange={(event) =>
                    setPolicyKey(event.target.value as PolicyKey)
                  }
                >
                  {policies.map((policy) => (
                    <option value={policy.key} key={policy.key}>
                      {policy.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <p className="policy-description">
              {strategyKey === 'written_text_v1'
                ? 'Analyze original messages and return up to four useful findings. No audio or progress measurement.'
                : strategyKey === 'simple_audio_text_v1'
                  ? 'Detect all evidence-backed errors; retain uncertainty. No correction or priority filtering.'
                  : policies.find(({ key }) => key === policyKey)?.description}
            </p>
            {['hybrid_audio_text_v1', 'simple_audio_text_v1'].includes(
              strategyKey,
            ) ? (
              <label>
                Persisted evidence replay
                <select
                  value={replaySourceVersion ?? ''}
                  onChange={(event) =>
                    setReplaySourceVersion(
                      event.target.value ? Number(event.target.value) : null,
                    )
                  }
                >
                  <option value="">Fresh transcript and discovery</option>
                  {versions
                    .filter(
                      (version) =>
                        version.strategyKey === strategyKey &&
                        version.status === 'completed',
                    )
                    .map((version) => (
                      <option value={version.version} key={version.id}>
                        Replay transcript + candidates from v{version.version}
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            {!['simple_audio_text_v1', 'written_text_v1'].includes(
              strategyKey,
            ) ? (
              <label>
                Developer prompt overlay
                <textarea
                  rows={5}
                  maxLength={8_000}
                  value={promptOverlay}
                  onChange={(event) => setPromptOverlay(event.target.value)}
                  placeholder="Optional experiment instructions. These extend rather than replace the fixed evidence rules."
                />
              </label>
            ) : null}
            <button
              disabled={busy || pollingVersion !== null}
              onClick={() => void rerun()}
            >
              {busy
                ? 'Queuing…'
                : pollingVersion !== null
                  ? `Waiting for v${pollingVersion}…`
                  : 'Run new evaluation version'}
            </button>
          </div>
        </details>
        {message ? <p className="workbench-message">{message}</p> : null}
      </section>

      {comparison?.evaluation ? (
        <Comparison left={run} right={comparison.evaluation} />
      ) : null}

      {run.strategyKey === 'simple_audio_text_v1' ? (
        <SimpleWindowInspector
          key={run.version}
          run={run}
          onPlayWindow={onPlayWindow}
          versions={versions}
          sessionId={sessionId}
          onSeek={onSeek}
        />
      ) : null}
      {run.strategyKey !== 'simple_audio_text_v1' ? (
        <div className="stage-list">
          {Object.entries(stageLabels)
            .filter(
              ([stage]) =>
                (run?.strategyKey !== 'simple_audio_text_v1' &&
                  run?.strategyKey !== 'written_text_v1') ||
                traces.has(stage as keyof typeof stageLabels),
            )
            .map(([stage, label]) => {
              const trace = traces.get(stage as keyof typeof stageLabels);
              return (
                <details className="card stage-card" open key={stage}>
                  <summary>
                    <span>
                      {run.strategyKey === 'simple_audio_text_v1'
                        ? ((
                            {
                              transcription: 'Transcript preparation',
                              evidence_preparation: 'Learner windows',
                              text_discovery: 'Transcript evaluator',
                              audio_discovery: 'Realtime evaluator',
                              linguistic_adjudication: 'Adjudicator',
                            } as Record<string, string>
                          )[stage] ?? label)
                        : label}
                    </span>
                    <strong>{trace?.status ?? 'not recorded'}</strong>
                  </summary>
                  {trace ? (
                    <>
                      <StageSummary trace={trace} onSeek={onSeek} />
                      <details className="trace-json">
                        <summary>
                          Exact configuration and structured output
                        </summary>
                        <h4>Configuration</h4>
                        <pre>
                          {JSON.stringify(trace.configuration, null, 2)}
                        </pre>
                        <h4>Output</h4>
                        <pre>{JSON.stringify(trace.output, null, 2)}</pre>
                      </details>
                    </>
                  ) : (
                    <p>
                      This historical run predates explicit stage tracing, or
                      the stage was not reached.
                    </p>
                  )}
                </details>
              );
            })}
        </div>
      ) : null}

      <section className="card feedback-panel">
        <p className="eyebrow">Human review</p>
        <h2>Review utterance findings</h2>
        <p>
          {['simple_audio_text_v1', 'written_text_v1'].includes(run.strategyKey)
            ? 'Record missed errors or a review note for this evaluation version.'
            : 'Judge whether the utterance was correctly flagged, then assess each linguistic category independently.'}
        </p>
        <div className="feedback-proposals">
          {run.proposals.map((proposal) => {
            const findingFeedback = run.feedback.find(
              ({ proposalId, annotationId }) =>
                proposalId === proposal.id && annotationId === null,
            );
            return (
              <div className="finding-review" key={proposal.id}>
                <div className="finding-review-heading">
                  <span>
                    <strong>“{proposal.utterance}”</strong>
                    {' · '}
                    {proposal.assessment.replaceAll('_', ' ')}
                    {' · '}
                    {proposal.disposition}
                  </span>
                  <FeedbackSelect
                    value={findingFeedback?.verdict ?? ''}
                    disabled={busy}
                    onChange={(verdict) =>
                      void saveFeedback(run.id, proposal.id, null, verdict)
                    }
                  />
                </div>
                {proposal.intendedMeaning ? (
                  <p>Intended meaning: {proposal.intendedMeaning}</p>
                ) : null}
                <div className="finding-annotations">
                  {(proposal.annotations.length > 0
                    ? proposal.annotations
                    : [
                        {
                          id: null,
                          type: proposal.type,
                          classification: proposal.classification,
                          explanation: proposal.explanation,
                          confidence: proposal.confidence,
                        },
                      ]
                  ).map((annotation, index) => {
                    const annotationFeedback = annotation.id
                      ? run.feedback.find(
                          ({ annotationId }) => annotationId === annotation.id,
                        )
                      : null;
                    return (
                      <div
                        className="annotation-review"
                        key={annotation.id ?? index}
                      >
                        <span>
                          <code>
                            {phenomenonLabel(
                              annotation.classification.phenomenon,
                            )}
                          </code>
                          {' · '}
                          {annotation.type} ·{' '}
                          {Math.round(annotation.confidence * 100)}%
                        </span>
                        <p>{annotation.explanation}</p>
                        {annotation.classification.repair.expectedForms.length >
                        0 ? (
                          <p>
                            Internal repair hypothesis:{' '}
                            {annotation.classification.repair.expectedForms.join(
                              ' / ',
                            )}
                          </p>
                        ) : null}
                        {annotation.id ? (
                          <FeedbackSelect
                            value={annotationFeedback?.verdict ?? ''}
                            disabled={busy}
                            onChange={(verdict) =>
                              void saveFeedback(
                                run.id,
                                proposal.id,
                                annotation.id,
                                verdict,
                              )
                            }
                          />
                        ) : (
                          <small>
                            Historical finding: category-level feedback was not
                            yet available.
                          </small>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <label>
          Missed error or learning opportunity
          <textarea
            rows={3}
            value={missedError}
            onChange={(event) => setMissedError(event.target.value)}
          />
        </label>
        <button
          disabled={busy || !missedError.trim()}
          onClick={() => {
            void saveFeedback(
              run.id,
              null,
              null,
              'missed_error',
              missedError.trim(),
            );
            setMissedError('');
          }}
        >
          Save missed error
        </button>
        <hr />
        <label>
          Review note for this evaluation version
          <textarea
            rows={3}
            value={reviewNote}
            placeholder={
              run.humanReviewNote ??
              'What makes this run useful as a regression case?'
            }
            onChange={(event) => setReviewNote(event.target.value)}
          />
        </label>
        <div className="review-actions">
          <button disabled={busy} onClick={() => void saveHumanReview(false)}>
            Mark version reviewed
          </button>
          <button disabled={busy} onClick={() => void saveHumanReview(true)}>
            Mark reviewed + representative
          </button>
        </div>
        <p>
          Status: {run.humanReviewStatus}
          {run.representative ? ' · representative conversation' : ''}
        </p>
      </section>
    </section>
  );
}

function FeedbackSelect({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange(verdict: FeedbackVerdict): void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => {
        if (event.target.value) {
          onChange(event.target.value as FeedbackVerdict);
        }
      }}
    >
      <option value="">Not reviewed</option>
      <option value="useful">Correct and useful</option>
      <option value="correct_but_unimportant">Correct but unimportant</option>
      <option value="incorrect">Incorrect</option>
    </select>
  );
}

function StageSummary({
  trace,
  onSeek,
}: {
  trace: EvaluationRun['stageTraces'][number];
  onSeek(milliseconds: number): void;
}) {
  if (
    trace.configuration.strategyKey === 'simple_audio_text_v1' &&
    trace.stage !== 'transcription'
  ) {
    return (
      <div className="stage-items simple-stage-items">
        {arrayValue(trace.output.windows).map((entry, index) => {
          const request = simpleRecordValue(entry.request);
          const context = simpleRecordValue(request.context);
          const window = simpleRecordValue(context.window);
          const startMs =
            numberValue(entry.startMs) ?? numberValue(window.startMs);
          return (
            <section key={index}>
              <strong>
                {stringValue(entry.windowId) ??
                  stringValue(entry.id) ??
                  `Window ${index + 1}`}
              </strong>
              {startMs === null ? null : (
                <button onClick={() => onSeek(startMs)}>
                  Seek window · {formatTime(startMs)}
                </button>
              )}
              <p>
                {stringValue(entry.status)}
                {entry.attempt ? ` · attempt ${String(entry.attempt)}` : ''}
              </p>
              <details>
                <summary>Exact input</summary>
                <pre>
                  {JSON.stringify(
                    entry.request ?? 'No request recorded; see output below.',
                    null,
                    2,
                  )}
                </pre>
              </details>
              <details open>
                <summary>Output</summary>
                <pre>
                  {JSON.stringify(
                    entry.findings ?? entry.parsed ?? entry.error ?? entry,
                    null,
                    2,
                  )}
                </pre>
              </details>
              {entry.rawResponse ? (
                <details>
                  <summary>Raw provider response</summary>
                  <pre>{JSON.stringify(entry.rawResponse, null, 2)}</pre>
                </details>
              ) : null}
            </section>
          );
        })}
      </div>
    );
  }
  if (trace.stage === 'transcription') {
    const segments = arrayValue(trace.output.segments);
    return (
      <>
        <p>
          Source: {stringValue(trace.output.transcriptSource) ?? 'machine'}
          {stringValue(trace.output.overrideProvenance)
            ? ` · ${stringValue(trace.output.overrideProvenance)}`
            : ''}
        </p>
        <ol className="stage-items">
          {segments.map((segment, index) => (
            <li key={stringValue(segment.id) ?? index}>
              <button onClick={() => onSeek(numberValue(segment.startMs) ?? 0)}>
                {formatTime(numberValue(segment.startMs) ?? 0)}
              </button>
              <span>{stringValue(segment.speaker)}</span>
              <p>{stringValue(segment.text)}</p>
            </li>
          ))}
        </ol>
      </>
    );
  }
  if (trace.stage === 'candidate_merge') {
    const episodes = arrayValue(trace.output.episodes);
    return (
      <div className="stage-items compact">
        <strong>{episodes.length} evidence episode(s)</strong>
        {episodes.map((episode, index) => {
          const candidates = arrayValue(episode.candidates);
          const startMs = numberValue(episode.startMs) ?? 0;
          return (
            <div key={stringValue(episode.id) ?? index}>
              <button onClick={() => onSeek(Math.max(0, startMs - 750))}>
                {formatTime(startMs)}
              </button>
              <code>{stringValue(episode.id) ?? `episode ${index + 1}`}</code>
              <span>
                {candidates.length} candidate(s):{' '}
                {candidates
                  .map(({ source }) => stringValue(source))
                  .filter((source): source is string => source !== null)
                  .join(' + ')}
              </span>
            </div>
          );
        })}
      </div>
    );
  }
  const outputKey =
    trace.stage === 'evidence_preparation'
      ? 'windows'
      : trace.stage === 'audio_discovery' || trace.stage === 'text_discovery'
        ? 'candidates'
        : trace.stage === 'proposal_generation' ||
            trace.stage === 'linguistic_adjudication'
          ? 'proposals'
          : trace.stage === 'audio_verification'
            ? 'verifications'
            : trace.stage === 'adjudication'
              ? 'proposals'
              : 'observations';
  const items = arrayValue(trace.output[outputKey]);
  return (
    <div className="stage-items compact">
      <strong>{items.length} structured result(s)</strong>
      {items.map((item, index) => {
        const startMs = numberValue(item.startMs);
        return (
          <div
            key={stringValue(item.id) ?? stringValue(item.proposalId) ?? index}
          >
            {startMs === null ? null : (
              <button onClick={() => onSeek(Math.max(0, startMs - 750))}>
                {formatTime(startMs)}
              </button>
            )}
            <code>
              {stringValue(item.id) ??
                stringValue(item.proposalId) ??
                stringValue(item.sourceProposalId) ??
                `result ${index + 1}`}
            </code>
            <span>
              {stringValue(item.disposition) ??
                stringValue(item.selectionReason) ??
                stringValue(item.description) ??
                stringValue(item.status)}
            </span>
            {stringValue(item.heardText) ? (
              <q>Heard: {stringValue(item.heardText)}</q>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Comparison({
  left,
  right,
}: {
  left: EvaluationRun;
  right: EvaluationRun;
}) {
  const rows = [
    ['Strategy', left.strategyKey, right.strategyKey],
    ['Policy', left.policyKey, right.policyKey],
    ['Proposals', left.proposals.length, right.proposals.length],
    [
      'Accepted',
      left.proposals.filter(({ disposition }) => disposition === 'accepted')
        .length,
      right.proposals.filter(({ disposition }) => disposition === 'accepted')
        .length,
    ],
    [
      'Uncertain',
      left.proposals.filter(({ disposition }) => disposition === 'uncertain')
        .length,
      right.proposals.filter(({ disposition }) => disposition === 'uncertain')
        .length,
    ],
    [
      'Recommendations',
      left.observations.filter(({ recommendedForReview }) =>
        Boolean(recommendedForReview),
      ).length,
      right.observations.filter(({ recommendedForReview }) =>
        Boolean(recommendedForReview),
      ).length,
    ],
  ];
  return (
    <section className="card comparison-panel">
      <p className="eyebrow">Side-by-side</p>
      <h2>
        Evaluation v{left.version} versus v{right.version}
      </h2>
      <table>
        <thead>
          <tr>
            <th>Measure</th>
            <th>v{left.version}</th>
            <th>v{right.version}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, leftValue, rightValue]) => (
            <tr key={label}>
              <th>{label}</th>
              <td>{leftValue}</td>
              <td>{rightValue}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="comparison-columns">
        {[left, right].map((run) => (
          <section key={run.id}>
            <h3>
              v{run.version} · {run.policyKey}
            </h3>
            {run.proposals.length === 0 ? <p>No proposals.</p> : null}
            <ol>
              {run.proposals.map((proposal) => {
                const observation = run.observations.find(
                  ({ sourceProposalId }) => sourceProposalId === proposal.id,
                );
                return (
                  <li key={proposal.id}>
                    <strong>{proposal.utterance}</strong>
                    <span>
                      {(proposal.annotations.length > 0
                        ? proposal.annotations
                        : [{ classification: proposal.classification }]
                      )
                        .map(({ classification }) =>
                          phenomenonLabel(classification.phenomenon),
                        )
                        .join(' · ')}{' '}
                      · {proposal.disposition}
                      {observation?.recommendedForReview
                        ? ` · recommendation ${observation.priorityRank}`
                        : ''}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </section>
  );
}

function phenomenonLabel(
  phenomenon: EvaluationRun['proposals'][number]['classification']['phenomenon'],
): string {
  if (phenomenon.status === 'classified') return phenomenon.primaryId;
  if (phenomenon.status === 'ambiguous') {
    return `ambiguous: ${phenomenon.candidateIds.join(' / ')}`;
  }
  return 'unclassified';
}

function arrayValue(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' && item !== null,
      )
    : [];
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1_000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

async function waitForEvaluation(
  sessionId: string,
  version: number,
  onProgress: (evaluation: SessionEvaluation | null, attempt: number) => void,
): Promise<SessionEvaluation | null> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const result = await getSessionEvaluation({
      client,
      path: { sessionId },
      query: { version },
    });
    const snapshot = result.data ?? null;
    onProgress(snapshot, attempt);
    if (
      snapshot?.evaluation?.status === 'completed' ||
      snapshot?.evaluation?.status === 'failed'
    ) {
      return snapshot;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1_000));
  }
  return null;
}

function simpleRecordValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
