'use client';

import { useEffect, useState } from 'react';
import {
  addTaskKeywords,
  createClient,
  getTaskKeywords,
  type Task,
} from '@language-learner/api-client';
import {
  DictionaryProvider,
  DictionaryText,
} from '../dictionary/dictionary-ui';

type Keyword = NonNullable<Task['keywords']>[number];
const client = createClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
});

export function KeywordBox({
  items,
  primaryLanguage,
  targetLanguage,
  onGenerate,
  onAdd,
  onRemove,
  busy = false,
  error = '',
  disabled = false,
  dictionary = true,
  initiallyOpen = false,
}: {
  items: Keyword[];
  primaryLanguage: string;
  targetLanguage: string;
  onGenerate: () => Promise<void>;
  onAdd: (meaning: string) => Promise<void>;
  onRemove?: (index: number) => void;
  busy?: boolean;
  error?: string;
  disabled?: boolean;
  dictionary?: boolean;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [adding, setAdding] = useState(false);
  const [meaning, setMeaning] = useState('');
  const primary = languageName(primaryLanguage);
  const target = languageName(targetLanguage);
  async function add() {
    if (!meaning.trim() || busy) return;
    try {
      await onAdd(meaning.trim());
      setMeaning('');
      setAdding(false);
    } catch {
      /* Parent displays the error; preserve input for retry. */
    }
  }
  return (
    <section className="card keyword-box">
      <button
        type="button"
        className="keyword-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          Helpful phrases{' '}
          <small>{items.length ? `(${items.length})` : 'Optional'}</small>
        </span>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="keyword-content">
          {!items.length && (
            <p className="muted">
              Useful words for this conversation, whenever you need them.
            </p>
          )}
          {items.length > 0 && (
            <>
              <p className="keyword-language-label">
                {primary} · {target}
              </p>
              <ul className="keyword-list">
                {items.map((item, index) => (
                  <li key={`${item.target}:${item.meaning}`}>
                    <p className="keyword-meaning">{item.meaning}</p>
                    {dictionary ? (
                      <DictionaryText
                        text={item.target}
                        language={targetLanguage}
                        defaultDescription={item.meaning}
                      />
                    ) : (
                      <strong>{item.target}</strong>
                    )}
                    {onRemove && (
                      <button
                        type="button"
                        className="keyword-remove"
                        aria-label={`Remove ${item.target}`}
                        disabled={busy}
                        onClick={() => onRemove(index)}
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {dictionary && (
                <p className="muted keyword-hint">
                  Click a word to save it to your dictionary.
                </p>
              )}
            </>
          )}
          <div className="keyword-actions">
            {!items.length && (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => void onGenerate()}
              >
                {busy ? 'Generating…' : 'Generate helpful phrases'}
              </button>
            )}
            <button
              type="button"
              className="secondary"
              aria-label="Add a keyword"
              aria-expanded={adding}
              disabled={busy || disabled || items.length >= 50}
              onClick={() => setAdding(!adding)}
            >
              + Add word
            </button>
          </div>
          {adding && (
            <div className="keyword-add">
              <label>
                Meaning in {primary}
                <input
                  value={meaning}
                  maxLength={300}
                  placeholder="e.g. ice cream cup"
                  disabled={busy}
                  onChange={(event) => setMeaning(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void add();
                    }
                  }}
                />
              </label>
              <button
                type="button"
                disabled={busy || !meaning.trim()}
                onClick={() => void add()}
              >
                {busy ? 'Translating…' : `Translate to ${target}`}
              </button>
            </div>
          )}
          {error && (
            <p className="error-banner" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function TaskKeywords({
  taskId,
  initialItems,
  primaryLanguage,
  targetLanguage,
}: {
  taskId: string;
  initialItems: Keyword[];
  primaryLanguage: string;
  targetLanguage: string;
}) {
  const [items, setItems] = useState(initialItems);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void getTaskKeywords({ client, path: { taskId } })
      .then((result) => {
        if (cancelled) return;
        if (result.error) throw new Error(result.error.error.message);
        setItems(result.data.items);
        setLoaded(true);
        setError('');
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(
            caught instanceof Error
              ? caught.message
              : 'Could not load keywords',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [taskId, retry]);
  async function generate(meaning?: string) {
    setBusy(true);
    setError('');
    try {
      const result = await addTaskKeywords({
        client,
        path: { taskId },
        body: meaning ? { meaning } : {},
      });
      if (result.error) throw new Error(result.error.error.message);
      setItems(result.data.items);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not generate keywords',
      );
      throw caught;
    } finally {
      setBusy(false);
    }
  }
  return (
    <DictionaryProvider>
      <KeywordBox
        items={items}
        primaryLanguage={primaryLanguage}
        targetLanguage={targetLanguage}
        onGenerate={() => generate().catch(() => {})}
        onAdd={generate}
        busy={busy}
        error={error}
        disabled={!loaded}
      />
      {!loaded && error && (
        <button type="button" onClick={() => setRetry((value) => value + 1)}>
          Retry loading keywords
        </button>
      )}
    </DictionaryProvider>
  );
}
function languageName(code: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
