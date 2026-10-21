'use client';

import {
  addTaskKeywords,
  createClient,
  getTask,
  generateTaskKeywords,
  listTasks,
  updateTask,
  type Task,
} from '@language-learner/api-client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useLearnerLanguage } from '../i18n/learner-language-provider';

const client = createClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
});
const taskLevels = [
  'beginner',
  'elementary',
  'intermediate',
  'upper_intermediate',
  'advanced',
] as const;
type GoalDraft = { description: string; required: boolean };

export default function TasksPage() {
  const {
    learner,
    loading: learnerLoading,
    error: learnerError,
  } = useLearnerLanguage();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!learner) {
      setLoading(learnerLoading);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    void listTasks({ client })
      .then((result) => {
        if (cancelled) return;
        if (result.error) throw new Error(result.error.error.message);
        setTasks(result.data.items);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(
          caught instanceof Error ? caught.message : 'Could not load tasks.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [learner, learnerLoading, retry]);

  const languageTasks = learner
    ? tasks.filter((task) => task.targetLanguage === learner.targetLanguage)
    : [];

  return (
    <main className="tasks-page">
      <header className="tasks-page-heading">
        <div>
          <h1>Tasks</h1>
          <p>Choose a roleplay and review its helpful phrases.</p>
        </div>
        <Link className="button-link task-create-button" href="/tasks/create">
          <span className="task-create-button-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none">
              <path d="M10 4v12M4 10h12" />
            </svg>
          </span>
          <span>Create task</span>
          <span className="task-create-button-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      </header>

      {learnerLoading || loading ? (
        <p role="status">Loading tasks…</p>
      ) : learnerError ? (
        <p className="error-banner" role="alert">
          {learnerError}
        </p>
      ) : !learner ? (
        <p className="error-banner" role="alert">
          Create a learner profile first.
        </p>
      ) : error ? (
        <div className="tasks-page-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : languageTasks.length === 0 ? (
        <section className="card tasks-empty-state">
          <h2>No {displayLanguage(learner.targetLanguage)} tasks yet</h2>
          <p>Create a task for your current target language to get started.</p>
          <Link className="button-link" href="/tasks/create">
            Create task
          </Link>
        </section>
      ) : (
        <section className="tasks-grid" aria-label="Your tasks">
          {languageTasks.map((task) => (
            <TaskOverviewCard
              key={task.id}
              task={task}
              onSaved={(updated) =>
                setTasks((current) =>
                  current.map((item) => (item.id === task.id ? updated : item)),
                )
              }
            />
          ))}
        </section>
      )}
    </main>
  );
}

function TaskOverviewCard({
  task,
  onSaved,
}: {
  task: Task;
  onSaved: (task: Task) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [title, setTitle] = useState(task.title);
  const [scenario, setScenario] = useState(task.scenario);
  const [learnerRole, setLearnerRole] = useState(task.learnerRole);
  const [tutorRole, setTutorRole] = useState(task.tutorRole);
  const [objective, setObjective] = useState(task.objective);
  const [approximateLevel, setApproximateLevel] = useState<
    (typeof taskLevels)[number]
  >(task.approximateLevel as (typeof taskLevels)[number]);
  const [criteria, setCriteria] = useState<GoalDraft[]>(
    task.criteria.map(({ description, required }) => ({
      description,
      required,
    })),
  );
  const [keywords, setKeywords] = useState(task.keywords ?? []);
  const [newKeywordMeaning, setNewKeywordMeaning] = useState('');
  const [translatingKeyword, setTranslatingKeyword] = useState(false);
  const [manualKeywordTarget, setManualKeywordTarget] = useState('');
  const [enteringKeywordManually, setEnteringKeywordManually] = useState(false);
  const [keywordError, setKeywordError] = useState('');
  const [generatingPhrases, setGeneratingPhrases] = useState(false);
  const [phraseError, setPhraseError] = useState('');

  function reset() {
    setTitle(task.title);
    setScenario(task.scenario);
    setLearnerRole(task.learnerRole);
    setTutorRole(task.tutorRole);
    setObjective(task.objective);
    setApproximateLevel(task.approximateLevel as (typeof taskLevels)[number]);
    setCriteria(
      task.criteria.map(({ description, required }) => ({
        description,
        required,
      })),
    );
    setKeywords(task.keywords ?? []);
    setNewKeywordMeaning('');
    setManualKeywordTarget('');
    setEnteringKeywordManually(false);
    setKeywordError('');
    setError('');
  }

  async function translateKeyword() {
    const meaning = newKeywordMeaning.trim();
    if (!meaning || translatingKeyword || keywords.length >= 50) return;
    setTranslatingKeyword(true);
    setKeywordError('');
    try {
      const result = await generateTaskKeywords({
        client,
        body: {
          title,
          scenario,
          objective,
          learnerRole,
          tutorRole,
          meaning,
        },
      });
      if (result.error) throw new Error(result.error.error.message);
      setKeywords((current) => {
        const combined = [...current];
        for (const item of result.data.items) {
          if (
            !combined.some(
              (existing) =>
                existing.target === item.target &&
                existing.meaning === item.meaning,
            )
          ) {
            combined.push(item);
          }
        }
        return combined.slice(0, 50);
      });
      setNewKeywordMeaning('');
    } catch (caught) {
      setKeywordError(
        caught instanceof Error
          ? caught.message
          : 'Could not translate this word.',
      );
    } finally {
      setTranslatingKeyword(false);
    }
  }

  function addManualKeyword() {
    const meaning = newKeywordMeaning.trim();
    const target = manualKeywordTarget.trim();
    if (!meaning || !target || keywords.length >= 50) return;
    setKeywords((current) =>
      current.some((item) => item.target === target && item.meaning === meaning)
        ? current
        : [...current, { target, meaning }],
    );
    setNewKeywordMeaning('');
    setManualKeywordTarget('');
    setEnteringKeywordManually(false);
    setKeywordError('');
  }

  async function generateHelpfulPhrases() {
    if (generatingPhrases) return;
    setGeneratingPhrases(true);
    setPhraseError('');
    let generatedItems: Task['keywords'] | undefined;
    try {
      const generated = await addTaskKeywords({
        client,
        path: { taskId: task.id },
        body: {},
      });
      if (generated.error) throw new Error(generated.error.error.message);
      generatedItems = generated.data.items;
      setKeywords(generated.data.items);

      const refreshed = await getTask({ client, path: { taskId: task.id } });
      if (refreshed.error) throw new Error(refreshed.error.error.message);
      onSaved(refreshed.data);
    } catch (caught) {
      if (generatedItems) {
        onSaved({
          ...task,
          keywords: generatedItems,
          version: task.version + 1,
        });
      } else {
        setPhraseError(
          caught instanceof Error
            ? caught.message
            : 'Could not generate helpful phrases.',
        );
      }
    } finally {
      setGeneratingPhrases(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const taskCriteria = criteria
      .filter((item) => item.description.trim())
      .map((item) => ({ ...item, description: item.description.trim() }));
    if (!taskCriteria.length) {
      setError('Add at least one completion goal.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await updateTask({
        client,
        path: { taskId: task.id },
        body: {
          version: task.version,
          title,
          scenario,
          learnerRole,
          tutorRole,
          objective,
          approximateLevel,
          criteria: taskCriteria,
          keywords,
        },
      });
      if (result.error) throw new Error(result.error.error.message);
      onSaved(result.data);
      setEditing(false);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not update task.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="card task-overview-card">
      <div className="task-overview-heading">
        <div>{editing ? <h2>Edit task</h2> : <h2>{task.title}</h2>}</div>
        <button
          type="button"
          className="secondary task-edit-button"
          onClick={() => {
            if (editing) reset();
            setEditing(!editing);
          }}
        >
          {editing ? 'Cancel' : 'Edit'}
        </button>
      </div>

      {editing ? (
        <form className="task-edit-form" onSubmit={(event) => void save(event)}>
          <label>
            Task name
            <input
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Scenario
            <textarea
              required
              minLength={10}
              maxLength={1000}
              rows={4}
              value={scenario}
              onChange={(event) => setScenario(event.target.value)}
            />
          </label>
          <div className="task-edit-fields">
            <label>
              Your role
              <input
                required
                minLength={2}
                maxLength={120}
                value={learnerRole}
                onChange={(event) => setLearnerRole(event.target.value)}
              />
            </label>
            <label>
              Tutor’s role
              <input
                required
                minLength={2}
                maxLength={120}
                value={tutorRole}
                onChange={(event) => setTutorRole(event.target.value)}
              />
            </label>
          </div>
          <label>
            Objective
            <textarea
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={objective}
              onChange={(event) => setObjective(event.target.value)}
            />
          </label>
          <label>
            Level
            <select
              value={approximateLevel}
              onChange={(event) =>
                setApproximateLevel(
                  event.target.value as (typeof taskLevels)[number],
                )
              }
            >
              {taskLevels.map((level) => (
                <option key={level} value={level}>
                  {displayRole(level)}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="task-edit-goals">
            <legend>Completion goals</legend>
            {criteria.map((criterion, index) => (
              <div
                className="task-edit-list-row task-edit-criterion-row"
                key={index}
              >
                <input
                  aria-label={`Completion goal ${index + 1}${criterion.required ? ' (required)' : ' (optional)'}`}
                  required={criterion.required}
                  minLength={3}
                  maxLength={300}
                  value={criterion.description}
                  onChange={(event) =>
                    setCriteria((current) =>
                      current.map((item, position) =>
                        position === index
                          ? { ...item, description: event.target.value }
                          : item,
                      ),
                    )
                  }
                />
                <button
                  className="task-goal-toggle"
                  type="button"
                  aria-label={`Make goal ${index + 1} ${criterion.required ? 'optional' : 'required'}`}
                  onClick={() =>
                    setCriteria((current) =>
                      current.map((item, position) =>
                        position === index
                          ? { ...item, required: !item.required }
                          : item,
                      ),
                    )
                  }
                >
                  {criterion.required ? 'Make optional' : 'Make required'}
                </button>
                {criteria.length > 1 && (
                  <button
                    className="task-edit-remove"
                    type="button"
                    aria-label={`Remove completion goal ${index + 1}`}
                    onClick={() =>
                      setCriteria((current) =>
                        current.filter((_, position) => position !== index),
                      )
                    }
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {criteria.length < 8 && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setCriteria((current) => [
                    ...current,
                    { description: '', required: true },
                  ])
                }
              >
                + Add goal
              </button>
            )}
          </fieldset>
          <fieldset className="task-edit-goals">
            <legend>Helpful phrases</legend>
            {keywords.length === 0 && (
              <div className="task-edit-keyword-add">
                <button
                  type="button"
                  className="secondary"
                  disabled={generatingPhrases}
                  onClick={() => void generateHelpfulPhrases()}
                >
                  {generatingPhrases
                    ? 'Making phrases…'
                    : 'Make many helpful phrases'}
                </button>
                {phraseError && (
                  <p className="error-banner" role="alert">
                    {phraseError}
                  </p>
                )}
              </div>
            )}
            {keywords.map((item, index) => (
              <div className="task-edit-fields task-edit-keyword" key={index}>
                <input
                  aria-label={`Meaning in ${displayLanguage(task.primaryLanguage)}`}
                  required
                  maxLength={300}
                  value={item.meaning}
                  onChange={(event) =>
                    setKeywords((current) =>
                      current.map((word, position) =>
                        position === index
                          ? { ...word, meaning: event.target.value }
                          : word,
                      ),
                    )
                  }
                />
                <input
                  aria-label={`Word in ${displayLanguage(task.targetLanguage)}`}
                  required
                  maxLength={300}
                  value={item.target}
                  onChange={(event) =>
                    setKeywords((current) =>
                      current.map((word, position) =>
                        position === index
                          ? { ...word, target: event.target.value }
                          : word,
                      ),
                    )
                  }
                />
                <button
                  className="task-edit-remove"
                  type="button"
                  aria-label="Remove helpful phrase"
                  onClick={() =>
                    setKeywords((current) =>
                      current.filter((_, position) => position !== index),
                    )
                  }
                >
                  ×
                </button>
              </div>
            ))}
            {keywords.length < 50 && (
              <div className="task-edit-keyword-add">
                <label>
                  New helpful phrase
                  <input
                    maxLength={300}
                    value={newKeywordMeaning}
                    onChange={(event) =>
                      setNewKeywordMeaning(event.target.value)
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void translateKeyword();
                      }
                    }}
                  />
                </label>
                <div className="task-edit-keyword-controls">
                  {enteringKeywordManually ? (
                    <>
                      <input
                        autoFocus
                        aria-label={`Translation in ${displayLanguage(task.targetLanguage)}`}
                        placeholder={`Write in ${displayLanguage(task.targetLanguage)}`}
                        maxLength={300}
                        value={manualKeywordTarget}
                        onChange={(event) =>
                          setManualKeywordTarget(event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addManualKeyword();
                          }
                          if (event.key === 'Escape') {
                            setEnteringKeywordManually(false);
                            setManualKeywordTarget('');
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="secondary task-keyword-add-button"
                        aria-label="Add helpful phrase"
                        disabled={
                          !newKeywordMeaning.trim() ||
                          !manualKeywordTarget.trim() ||
                          keywords.length >= 50
                        }
                        onClick={addManualKeyword}
                      >
                        ✓
                      </button>
                      <button
                        type="button"
                        className="task-keyword-manual-toggle"
                        aria-label="Cancel manual translation"
                        onClick={() => {
                          setEnteringKeywordManually(false);
                          setManualKeywordTarget('');
                        }}
                      >
                        ×
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="secondary"
                        disabled={
                          !newKeywordMeaning.trim() ||
                          translatingKeyword ||
                          keywords.length >= 50
                        }
                        onClick={() => void translateKeyword()}
                      >
                        {translatingKeyword
                          ? 'Translating…'
                          : `Translate to ${displayLanguage(task.targetLanguage)}`}
                      </button>
                      <button
                        type="button"
                        className="task-keyword-manual-toggle"
                        aria-label={`Enter ${displayLanguage(task.targetLanguage)} translation yourself`}
                        title="Enter translation yourself"
                        disabled={
                          !newKeywordMeaning.trim() || keywords.length >= 50
                        }
                        onClick={() => setEnteringKeywordManually(true)}
                      >
                        ✎
                      </button>
                    </>
                  )}
                </div>
                {keywordError && (
                  <p className="error-banner" role="alert">
                    {keywordError}
                  </p>
                )}
              </div>
            )}
          </fieldset>
          {error && (
            <p className="error-banner" role="alert">
              {error}
            </p>
          )}
          <div className="task-card-actions task-card-actions-edit">
            <button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="task-overview-scenario">{task.scenario}</p>
          <dl className="task-overview-details">
            <div>
              <dt>Your role</dt>
              <dd>{displayRole(task.learnerRole)}</dd>
            </div>
            <div>
              <dt>Tutor’s role</dt>
              <dd>{displayRole(task.tutorRole)}</dd>
            </div>
            <div>
              <dt>Objective</dt>
              <dd>{task.objective}</dd>
            </div>
          </dl>
          <div className="task-overview-goals">
            <h3>Completion goals</h3>
            <ul>
              {task.criteria.map((criterion) => (
                <li key={criterion.id}>
                  {criterion.description}
                  {!criterion.required && (
                    <small className="task-goal-optional-label">Optional</small>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className="task-overview-keywords">
            <h3>Helpful phrases</h3>
            {task.keywords?.length ? (
              <>
                <div className="task-keyword-table-header" aria-hidden="true">
                  <span>{displayLanguage(task.primaryLanguage)}</span>
                  <span>{displayLanguage(task.targetLanguage)}</span>
                </div>
                <ul>
                  {task.keywords.map((item, index) => (
                    <li key={`${item.target}:${item.meaning}:${index}`}>
                      <span>{item.meaning}</span>
                      <strong>{item.target}</strong>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">No helpful phrases added yet.</p>
            )}
          </div>
          <div className="task-card-actions">
            <Link
              className="task-practise-link"
              href={`/practice?taskId=${encodeURIComponent(task.id)}`}
            >
              Practise <span aria-hidden="true">→</span>
            </Link>
          </div>
        </>
      )}
    </article>
  );
}

function displayRole(role: string) {
  return role.replaceAll('_', ' ');
}

function displayLanguage(code: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
