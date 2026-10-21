'use client';

import {
  createClient,
  listDictionary,
  createDictionaryEntry,
  updateDictionaryEntry,
  deleteDictionaryEntry,
  lookupDictionary,
  previewDictionaryPattern,
  type DictionaryEntry,
  type DictionaryListItem,
  type DictionaryInput,
  type DictionaryMatches,
} from '@language-learner/api-client';
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from 'react';

const client = createClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
});
const DictionaryContext = createContext<{
  refresh: () => Promise<void>;
  version: number;
  enabled: boolean;
}>({ refresh: async () => {}, version: 0, enabled: true });
type DictionaryLookupMatches = DictionaryMatches & {
  entries: DictionaryListItem[];
};
export function DictionaryProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(async () => {
    setVersion((value) => value + 1);
  }, []);
  return (
    <DictionaryContext.Provider value={{ refresh, version, enabled }}>
      {children}
    </DictionaryContext.Provider>
  );
}

export function DictionaryEditor({
  entry,
  language,
  suggestedName,
  context = '',
  defaultDescription,
  embedded = false,
  hasChildren = false,
  parentName = '',
  onOpenEntry,
  onClose,
}: {
  entry?: DictionaryListItem | undefined;
  language: string;
  suggestedName?: string;
  context?: string;
  defaultDescription?: string | undefined;
  embedded?: boolean;
  hasChildren?: boolean;
  parentName?: string;
  onOpenEntry?: (entry: DictionaryListItem) => void;
  onClose: () => void;
}) {
  const { refresh } = useContext(DictionaryContext);
  const [parentId, setParentId] = useState(entry?.parentId ?? null);
  const [baseWordQuery, setBaseWordQuery] = useState('');
  const [baseWordSearchOpen, setBaseWordSearchOpen] = useState(false);
  const [selectedBaseWordName, setSelectedBaseWordName] = useState(parentName);
  const [baseWordOptions, setBaseWordOptions] = useState<DictionaryListItem[]>(
    [],
  );
  const [childEntries, setChildEntries] = useState<DictionaryListItem[]>([]);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [name, setName] = useState(entry?.name ?? suggestedName ?? '');
  const entryLanguage = entry?.language ?? language;
  const editorId = useId();
  const [description, setDescription] = useState(
    entry?.description ??
      defaultDescription ??
      (context ? `Example: ${context}` : ''),
  );
  const [forms, setForms] = useState(() => [
    ...(entry?.forms.map((form) => ({
      pattern: form.parts.join(' … '),
      maxGap: form.maxGap ?? 8,
    })) ?? []),
  ]);
  const [previewText, setPreviewText] = useState(context);
  const [preview, setPreview] = useState<DictionaryMatches | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matchingBaseWords = baseWordOptions.filter(
    (candidate) => candidate.id !== entry?.id,
  );
  const baseWordSelectionPending = Boolean(baseWordQuery.trim()) && !parentId;
  const entryHasChildren = hasChildren;
  useEffect(() => {
    if (!entry || !entryHasChildren) {
      setChildEntries([]);
      setChildrenLoading(false);
      return;
    }
    let cancelled = false;
    setChildrenLoading(true);
    void listDictionary({
      client,
      query: {
        page: 0,
        limit: 100,
        language: entry.language,
        parentId: entry.id,
      },
    })
      .then((result) => {
        if (cancelled) return;
        if (result.error) {
          setError(result.error.error.message);
          setChildEntries([]);
          setChildrenLoading(false);
          return;
        }
        setChildEntries(result.data.items);
        setChildrenLoading(false);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'Could not load alternatives',
          );
          setChildEntries([]);
          setChildrenLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [entry, entryHasChildren]);
  useEffect(() => {
    if (!baseWordSearchOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void listDictionary({
        client,
        query: {
          q: baseWordQuery,
          page: 0,
          limit: 10,
          language: entryLanguage,
          rootOnly: 'true',
        },
      })
        .then((result) => {
          if (cancelled) return;
          if (result.error) {
            setError(result.error.error.message);
            setBaseWordOptions([]);
            return;
          }
          setBaseWordOptions(result.data.items);
        })
        .catch((caught: unknown) => {
          if (cancelled) return;
          setError(
            caught instanceof Error
              ? caught.message
              : 'Could not search base words',
          );
          setBaseWordOptions([]);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [baseWordQuery, baseWordSearchOpen, entryLanguage]);
  const input = (): DictionaryInput => ({
    language: entryLanguage,
    parentId,
    name,
    description,
    forms: forms.map((form) => ({
      parts: form.pattern.split(/…|\.{3}/u).map((part) => part.trim()),
      maxGap: form.maxGap ?? 8,
    })),
  });
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = entry
        ? await updateDictionaryEntry({
            client,
            path: { id: entry.id },
            body: { ...input(), revision: entry.revision },
          })
        : await createDictionaryEntry({ client, body: input() });
      if (result.error) throw new Error(result.error.error.message);
      await refresh();
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not save entry',
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let cancelled = false;
    const nameParts = name.trim()
      ? name
          .trim()
          .split(/…|\.\.\./u)
          .map((part) => part.trim())
      : [];
    const previewForms = [
      ...(nameParts.length && nameParts.every(Boolean)
        ? [{ parts: nameParts, maxGap: nameParts.length > 1 ? 8 : 0 }]
        : []),
      ...forms.flatMap((form) => {
        const parts = form.pattern
          .split(/…|\.\.\./u)
          .map((part) => part.trim());
        return parts.every(Boolean)
          ? [{ parts, maxGap: form.maxGap ?? 8 }]
          : [];
      }),
    ];

    setPreview(null);
    if (!previewText.trim() || !previewForms.length) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await previewDictionaryPattern({
            client,
            body: {
              language: entryLanguage,
              text: previewText,
              forms: previewForms,
            },
          });
          if (cancelled) return;
          if (result.error) throw new Error(result.error.error.message);
          setPreview(result.data);
          setError('');
        } catch (caught) {
          if (!cancelled) {
            setError(
              caught instanceof Error ? caught.message : 'Could not preview',
            );
          }
        }
      })();
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [entryLanguage, forms, name, previewText]);
  return (
    <form
      className={`dictionary-editor ${embedded ? 'dictionary-editor-embedded' : ''}`}
      onSubmit={save}
    >
      {!embedded && (
        <>
          {/* I fucking HATE css, this stupid edge took me AGES!!! */}
          <button
            className="dictionary-editor-cancel"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <h3>{entry ? 'Edit dictionary entry' : 'New dictionary entry'}</h3>
        </>
      )}
      <div className="dictionary-field">
        <label className="sr-only" htmlFor={`${editorId}-name`}>
          Entry name
        </label>
        <input
          id={`${editorId}-name`}
          required
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {forms.map((form, index) => (
          <div className="dictionary-form-row" key={index}>
            <input
              required
              aria-label={`Alternative phrasing ${index + 1}`}
              value={form.pattern}
              onChange={(event) => {
                setForms(
                  forms.map((item, i) =>
                    i === index
                      ? { ...item, pattern: event.target.value }
                      : item,
                  ),
                );
              }}
            />
            <button
              type="button"
              onClick={() => setForms(forms.filter((_, i) => i !== index))}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="dictionary-add-phrasing-row">
          <button
            type="button"
            className="dictionary-add-phrasing"
            disabled={!name.trim()}
            onClick={() => setForms([...forms, { pattern: '', maxGap: 8 }])}
          >
            Add alternative phrasing
          </button>
          <FieldHelp
            label="Add alternative phrasing"
            text="Add another form of this word, such as a plural or conjugation. Use … between words to match phrases even when other words come between them. For example, “habe … gesehen” also matches “habe die Sonne gesehen.”"
          />
        </div>
      </div>
      <div className="dictionary-field">
        <div className="dictionary-field-title">
          <label htmlFor={`${editorId}-description`}>
            Description and notes
          </label>
          <FieldHelp
            label="Description and notes"
            text="Add a translation, explanation, or example. A new entry from a transcript starts with its source sentence; you can change or remove it."
          />
        </div>
        <textarea
          id={`${editorId}-description`}
          rows={3}
          required
          maxLength={100000}
          value={description}
          onInvalid={(event) => {
            if (!description.trim()) {
              event.currentTarget.setCustomValidity(
                'Please fill in this field.',
              );
            }
          }}
          onChange={(event) => {
            const value = event.target.value;
            setDescription(value);
            event.currentTarget.setCustomValidity(
              value.trim() ? '' : 'Please fill in this field.',
            );
          }}
        />
      </div>
      <div className="dictionary-field">
        {entryHasChildren ? (
          <div className="dictionary-field-title">
            <label htmlFor={`${editorId}-children`}>Child words</label>
            <FieldHelp
              label="Child words"
              text="These are separate dictionary entries linked to this base word. Each child word can have its own notes. Choose one to open it."
            />
          </div>
        ) : (
          <div className="dictionary-field-title">
            <label htmlFor={`${editorId}-parent`}>Base word</label>
            <FieldHelp
              label="Base word"
              text="Choose the base word this phrase comes from, or leave this empty for an independent entry. Base words can have alternative phrases."
            />
          </div>
        )}
        {entryHasChildren ? (
          <select
            id={`${editorId}-children`}
            aria-label="Child words"
            value=""
            onChange={(event) => {
              const child = childEntries.find(
                (candidate) => candidate.id === event.target.value,
              );
              if (child) onOpenEntry?.(child);
            }}
          >
            <option value="" disabled>
              {childrenLoading
                ? 'Loading child words…'
                : childEntries.length
                  ? 'Choose a child word'
                  : 'No child words found'}
            </option>
            {childEntries.map((child) => (
              <option key={child.id} value={child.id}>
                {child.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="dictionary-base-word-picker">
            <input
              id={`${editorId}-parent`}
              type="search"
              role="combobox"
              aria-label="Base word"
              aria-autocomplete="list"
              aria-expanded={baseWordSearchOpen && !entryHasChildren}
              aria-controls={`${editorId}-base-word-results`}
              placeholder="Search for a base word"
              value={
                baseWordSearchOpen
                  ? baseWordQuery
                  : parentId
                    ? selectedBaseWordName
                    : baseWordQuery
              }
              disabled={entryHasChildren}
              onFocus={() => {
                setBaseWordQuery(parentId ? selectedBaseWordName : '');
                setBaseWordSearchOpen(true);
              }}
              onBlur={() => setBaseWordSearchOpen(false)}
              onChange={(event) => {
                const value = event.target.value;
                setBaseWordQuery(value);
                setParentId(null);
                setSelectedBaseWordName('');
                setBaseWordSearchOpen(true);
              }}
            />
            {baseWordSearchOpen && !entryHasChildren && (
              <div
                className="dictionary-base-word-results"
                id={`${editorId}-base-word-results`}
                role="listbox"
                aria-label="Base word results"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={!parentId && !baseWordQuery.trim()}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setParentId(null);
                    setSelectedBaseWordName('');
                    setBaseWordQuery('');
                    setBaseWordSearchOpen(false);
                  }}
                >
                  No base word (independent entry)
                </button>
                {matchingBaseWords.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    role="option"
                    aria-selected={parentId === candidate.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setParentId(candidate.id);
                      setSelectedBaseWordName(candidate.name);
                      setBaseWordQuery(candidate.name);
                      setBaseWordSearchOpen(false);
                    }}
                  >
                    {candidate.name}
                  </button>
                ))}
                {matchingBaseWords.length === 0 && baseWordQuery.trim() && (
                  <p>No matching base words.</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {baseWordSelectionPending ? (
        <p role="status">
          Select a base word from the results, or clear the search for an
          independent entry.
        </p>
      ) : parentId ? (
        <p>This phrasing shares notes with its base word.</p>
      ) : null}
      <div className="dictionary-field">
        <div className="dictionary-field-title">
          <label htmlFor={`${editorId}-preview`}>Test sentence</label>
          <FieldHelp
            label="Test sentence"
            text="Try a sentence to see which words your forms will match. This test text is not saved."
          />
        </div>
        <HighlightedTextarea
          id={`${editorId}-preview`}
          value={previewText}
          ranges={preview?.matches.flatMap((match) => match.ranges) ?? []}
          onChange={setPreviewText}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="dictionary-actions">
        <button type="submit" disabled={busy || baseWordSelectionPending}>
          {busy ? 'Saving…' : 'Save entry'}
        </button>
      </div>
    </form>
  );
}

function HighlightedTextarea({
  id,
  value,
  onChange,
  ranges,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  ranges: { start: number; end: number }[];
}) {
  const backdrop = useRef<HTMLDivElement>(null);
  const points = [
    ...new Set([
      0,
      value.length,
      ...ranges.flatMap((range) => [range.start, range.end]),
    ]),
  ].sort((a, b) => a - b);
  return (
    <div className="dictionary-highlight-editor">
      <div
        className="dictionary-highlight-backdrop"
        ref={backdrop}
        aria-hidden="true"
      >
        {points
          .slice(0, -1)
          .map((start, index) =>
            ranges.some(
              (range) => range.start <= start && range.end > start,
            ) ? (
              <mark key={start}>{value.slice(start, points[index + 1])}</mark>
            ) : (
              <span key={start}>{value.slice(start, points[index + 1])}</span>
            ),
          )}
        {!value && '\u200b'}
      </div>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event) => {
          if (backdrop.current) {
            backdrop.current.scrollTop = event.currentTarget.scrollTop;
            backdrop.current.scrollLeft = event.currentTarget.scrollLeft;
          }
        }}
        spellCheck
      />
    </div>
  );
}

export function DictionaryText({
  text,
  language,
  defaultDescription,
}: {
  text: string;
  language: string;
  defaultDescription?: string | undefined;
}) {
  const { version, enabled } = useContext(DictionaryContext);
  const lookupId = useId();
  const [result, setResult] = useState<DictionaryLookupMatches | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [editor, setEditor] = useState<{
    entry?: DictionaryListItem;
    suggestedName?: string;
  } | null>(null);
  const closeLookup = () => {
    setSelected([]);
    setActive(null);
    setEditor(null);
  };
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    setSelected([]);
    setActive(null);
    if (!enabled) return;
    void lookupDictionary({
      client,
      body: { text, language },
      signal: controller.signal,
    })
      .then((response) => {
        if (!controller.signal.aborted) setResult(response);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setError(
            caught instanceof Error
              ? caught.message
              : 'Dictionary lookup unavailable',
          );
      });
    return () => controller.abort();
  }, [text, language, version, enabled, retry]);
  useEffect(() => {
    if (!result || !selected.length) return;
    const selectedStarts = selected.map((index) => result.tokens[index]!.start);
    const hasSavedMatch = result.matches.some((match) =>
      match.ranges.some((range) => selectedStarts.includes(range.start)),
    );
    if (hasSavedMatch) return;
    const tokens = [...selected].sort((a, b) => a - b);
    const suggestedName = tokens
      .map(
        (index, position) =>
          `${position ? (index === tokens[position - 1]! + 1 ? ' ' : ' … ') : ''}${result.tokens[index]!.text}`,
      )
      .join('');
    setEditor({ suggestedName });
  }, [result, selected]);
  if (!result)
    return (
      <>
        <p>{text}</p>
        {enabled &&
          (error ? (
            <div role="alert">
              <small>{error}</small>{' '}
              <button onClick={() => setRetry((value) => value + 1)}>
                Retry dictionary lookup
              </button>
            </div>
          ) : (
            <small role="status">Looking up known words…</small>
          ))}
      </>
    );
  const entries = result.entries;
  const selectedStarts = selected.map((index) => result.tokens[index]!.start);
  const related = result.matches
    .map((match, index) => ({ ...match, index }))
    .filter((match) =>
      match.ranges.some((range) => selectedStarts.includes(range.start)),
    );
  const linked = related.find((match) => match.index === active) ?? related[0];
  const selectedEntry = entries.find((entry) => entry.id === linked?.entryId);
  const parentEntry = entries.find(
    (entry) => entry.id === selectedEntry?.parentId,
  );
  const selectedTokens = [...selected].sort((a, b) => a - b);
  const selectedPattern = selectedTokens
    .map(
      (index, position) =>
        `${position ? (index === selectedTokens[position - 1]! + 1 ? ' ' : ' … ') : ''}${result.tokens[index]!.text}`,
    )
    .join('');
  const tokenIndexByStart = new Map(
    result.tokens.map((token, index) => [token.start, index]),
  );
  const tokenIndexByEnd = new Map(
    result.tokens.map((token, index) => [token.end, index]),
  );
  const selectionAlreadyExists = related.some((match) => {
    const matchedTokens = new Set<number>();
    for (const range of match.ranges) {
      const start = tokenIndexByStart.get(range.start);
      const end = tokenIndexByEnd.get(range.end);
      if (start === undefined || end === undefined) continue;
      for (let index = start; index <= end; index++) matchedTokens.add(index);
    }
    return (
      matchedTokens.size === selectedTokens.length &&
      selectedTokens.every((index) => matchedTokens.has(index))
    );
  });
  const sourceExample = [
    ...new Set(selectedTokens.map((index) => result.tokens[index]!.sentence)),
  ]
    .map((sentenceIndex) => result.sentences[sentenceIndex])
    .filter((sentence) => sentence !== undefined)
    .map((sentence) => text.slice(sentence.start, sentence.end).trim())
    .filter(Boolean)
    .join('\n');
  const knownByStart = new Map<number, Map<string, DictionaryEntry>>();
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  for (const match of result.matches) {
    const entry = entriesById.get(match.entryId);
    if (!entry) continue;
    for (const range of match.ranges) {
      const known =
        knownByStart.get(range.start) ?? new Map<string, DictionaryEntry>();
      known.set(entry.id, entry);
      knownByStart.set(range.start, known);
    }
  }
  return (
    <div className="dictionary-text">
      <p className="dictionary-words">
        {result.tokens.map((token, index) => (
          <span key={token.start}>
            {text.slice(index ? result.tokens[index - 1]!.end : 0, token.start)}
            <button
              type="button"
              aria-pressed={selected.includes(index)}
              title={
                knownByStart.has(token.start)
                  ? [...knownByStart.get(token.start)!.values()]
                      .map((entry) =>
                        [entry.name, entry.description]
                          .filter(Boolean)
                          .join(' — '),
                      )
                      .join('\n\n')
                  : undefined
              }
              className={`dictionary-word ${knownByStart.has(token.start) ? 'known' : ''} ${linked?.ranges.some((range) => range.start === token.start) ? 'linked' : ''} ${selected.includes(index) ? 'selected' : ''}`}
              onClick={(event) => {
                setSelected((previous) =>
                  event.shiftKey
                    ? previous.includes(index)
                      ? previous.filter((value) => value !== index)
                      : [...previous, index]
                    : previous.includes(index)
                      ? []
                      : [index],
                );
                setActive(null);
                setEditor(null);
              }}
            >
              {text.slice(token.start, token.end)}
            </button>
          </span>
        ))}
        {text.slice(result.tokens.at(-1)?.end ?? 0)}
      </p>
      {!!selected.length && (
        <aside className="dictionary-lookup" aria-label="Dictionary lookup">
          {related.length > 0 && (
            <div className="dictionary-lookup-tabsbar">
              <div
                className="dictionary-tabs"
                role="tablist"
                aria-label="Matching dictionary entries"
              >
                {related.map((match, position) => {
                  const entry = entries.find(
                    (item) => item.id === match.entryId,
                  );
                  const parent = entries.find(
                    (item) => item.id === entry?.parentId,
                  );
                  const matchLabel = (formIndex: number) =>
                    formIndex < 0
                      ? (entry?.name ?? '')
                      : (entry?.forms[formIndex]?.parts.join(' … ') ??
                        entry?.name ??
                        '');
                  const label = matchLabel(match.formIndex);
                  const ambiguous = related.some((other) => {
                    if (other.entryId === match.entryId) return false;
                    const otherEntry = entries.find(
                      (item) => item.id === other.entryId,
                    );
                    return other.formIndex < 0
                      ? otherEntry?.name === label
                      : otherEntry?.forms[other.formIndex]?.parts.join(
                          ' … ',
                        ) === label;
                  });
                  return (
                    <button
                      type="button"
                      role="tab"
                      key={match.index}
                      id={`${lookupId}-tab-${match.index}`}
                      aria-controls={`${lookupId}-panel`}
                      aria-selected={linked?.index === match.index}
                      tabIndex={linked?.index === match.index ? 0 : -1}
                      onClick={() => {
                        setActive(match.index);
                        setEditor(null);
                      }}
                      onKeyDown={(event) => {
                        const next =
                          event.key === 'ArrowRight'
                            ? (position + 1) % related.length
                            : event.key === 'ArrowLeft'
                              ? (position + related.length - 1) % related.length
                              : event.key === 'Home'
                                ? 0
                                : event.key === 'End'
                                  ? related.length - 1
                                  : null;
                        if (next === null) return;
                        event.preventDefault();
                        setActive(related[next]!.index);
                        setEditor(null);
                        document
                          .getElementById(
                            `${lookupId}-tab-${related[next]!.index}`,
                          )
                          ?.focus();
                      }}
                    >
                      {label}
                      {ambiguous ? ` · ${parent?.name ?? entry?.name}` : ''}
                    </button>
                  );
                })}
              </div>
              {!selectionAlreadyExists && (
                <button
                  type="button"
                  className="dictionary-lookup-add"
                  onClick={() => setEditor({ suggestedName: selectedPattern })}
                >
                  Add
                </button>
              )}
            </div>
          )}
          {editor && !editor.entry && (
            <DictionaryEditor
              key={`new:${editor.suggestedName ?? ''}:${sourceExample}`}
              suggestedName={editor.suggestedName ?? ''}
              language={language}
              context={defaultDescription === undefined ? sourceExample : ''}
              defaultDescription={defaultDescription}
              onClose={closeLookup}
            />
          )}
          {selectedEntry && linked && (
            <div
              role="tabpanel"
              id={`${lookupId}-panel`}
              aria-labelledby={`${lookupId}-tab-${linked.index}`}
            >
              <DictionaryLookupEntryCard
                entry={selectedEntry}
                language={language}
                context={sourceExample}
                editing={editor?.entry?.id === selectedEntry.id}
                onEdit={() => setEditor({ entry: selectedEntry })}
                onCancel={closeLookup}
              />
              {parentEntry && (
                <div className="dictionary-parent-card" key={parentEntry.id}>
                  <small>Base word</small>
                  <DictionaryLookupEntryCard
                    entry={parentEntry}
                    language={language}
                    context={sourceExample}
                    editing={editor?.entry?.id === parentEntry.id}
                    onEdit={() => setEditor({ entry: parentEntry })}
                    onCancel={closeLookup}
                  />
                </div>
              )}
            </div>
          )}
          <small className="dictionary-selection-hint">
            Hold down shift to select multiple words
          </small>
        </aside>
      )}
    </div>
  );
}

function DictionaryEntrySummary({
  entry,
  onEdit,
}: {
  entry: DictionaryListItem;
  onEdit: () => void;
}) {
  return (
    <>
      {!!entry.childCount && (
        <span
          className="dictionary-parent-star"
          aria-label="Has alternative entries"
          title="Has alternative entries"
        >
          ★
        </span>
      )}
      <h2 className="dictionary-entry-phrases" aria-label={entry.name}>
        {entry.forms.length ? (
          entry.forms.map((form, index) => (
            <span key={index}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              {index === 0 ? (
                <strong>{form.parts.join(' … ')}</strong>
              ) : (
                form.parts.join(' … ')
              )}
            </span>
          ))
        ) : (
          <strong>{entry.name}</strong>
        )}
      </h2>
      <hr className="dictionary-entry-divider" />
      <p className="dictionary-notes dictionary-entry-notes">
        {entry.description}
      </p>
      <button
        type="button"
        className="dictionary-card-edit dictionary-entry-edit"
        onClick={onEdit}
      >
        Edit
      </button>
    </>
  );
}

function DictionaryLookupEntryCard({
  entry,
  language,
  context,
  editing,
  onEdit,
  onCancel,
}: {
  entry: DictionaryListItem;
  language: string;
  context: string;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
}) {
  return (
    <article
      className={`card dictionary-entry-card ${entry.childCount ? 'has-alternatives' : ''} ${editing ? 'is-editing' : ''}`}
    >
      {editing ? (
        <>
          <div className="dictionary-card-heading">
            <h2>{entry.name}</h2>
            <button className="dictionary-card-edit" onClick={onCancel}>
              Cancel
            </button>
          </div>
          <DictionaryEditor
            key={entry.id}
            entry={entry}
            language={language}
            context={context}
            embedded
            hasChildren={entry.childCount > 0}
            parentName={entry.parentName ?? ''}
            onClose={onCancel}
          />
        </>
      ) : (
        <DictionaryEntrySummary entry={entry} onEdit={onEdit} />
      )}
    </article>
  );
}

export function DictionaryManager({ language }: { language: string }) {
  const { refresh, version } = useContext(DictionaryContext);
  const [entries, setEntries] = useState<DictionaryListItem[]>([]);
  const [query, setQuery] = useState('');
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const listRequest = useRef(0);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<DictionaryListItem | null>(null);
  const pendingScrollEntry = useRef<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const requestId = ++listRequest.current;
    let cancelled = false;
    setLoading(true);
    setListError('');
    const timer = window.setTimeout(
      () => {
        void listDictionary({
          client,
          query: { q: query, language, page: 0, limit: 50 },
        })
          .then((result) => {
            if (cancelled || requestId !== listRequest.current) return;
            if (result.error) throw new Error(result.error.error.message);
            setEntries(result.data.items);
            setNextPage(result.data.nextPage);
          })
          .catch((caught: unknown) => {
            if (cancelled || requestId !== listRequest.current) return;
            setListError(
              caught instanceof Error
                ? caught.message
                : 'Could not load entries',
            );
            setEntries([]);
            setNextPage(null);
          })
          .finally(() => {
            if (!cancelled && requestId === listRequest.current)
              setLoading(false);
          });
      },
      query ? 250 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [language, query, version]);
  const edit = (entry: DictionaryListItem) => {
    setAdding(false);
    setEditing(entry);
    setDeleteId(null);
    setError('');
    setQuery('');
  };
  const openChild = (entry: DictionaryListItem) => {
    pendingScrollEntry.current = entry.id;
    edit(entry);
  };
  useEffect(() => {
    const entryId = pendingScrollEntry.current;
    if (!entryId || editing?.id !== entryId) return;
    const card = document.getElementById(`dictionary-entry-${entryId}`);
    if (!card) return;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    pendingScrollEntry.current = null;
  }, [editing, entries]);
  const closeEdit = () => {
    setEditing(null);
    setDeleteId(null);
    setError('');
  };
  async function loadMore() {
    if (nextPage === null || loading) return;
    const requestId = listRequest.current;
    setLoading(true);
    setListError('');
    try {
      const result = await listDictionary({
        client,
        query: { q: query, language, page: nextPage, limit: 50 },
      });
      if (requestId !== listRequest.current) return;
      if (result.error) throw new Error(result.error.error.message);
      setEntries((current) => [...current, ...result.data.items]);
      setNextPage(result.data.nextPage);
    } catch (caught) {
      if (requestId === listRequest.current) {
        setListError(
          caught instanceof Error
            ? caught.message
            : 'Could not load more entries',
        );
      }
    } finally {
      if (requestId === listRequest.current) setLoading(false);
    }
  }
  async function remove(id: string) {
    if (deleting) return;
    setDeleting(true);
    try {
      const result = await deleteDictionaryEntry({ client, path: { id } });
      if (result.error) throw new Error(result.error.error.message);
      await refresh();
      closeEdit();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not delete entry',
      );
    } finally {
      setDeleting(false);
    }
  }
  return (
    <main className="dictionary-shell">
      <h1 className="dictionary-title">
        <span className="dictionary-title-mark" aria-hidden="true">
          Aa<span>✦</span>
        </span>
        <span>
          Your <em>dictionary</em>
        </span>
      </h1>
      <div className={`dictionary-compose ${adding ? 'is-open' : ''}`}>
        <div className="dictionary-toolbar">
          <input
            type="search"
            aria-label="Search dictionary"
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {adding ? (
            <span className="dictionary-toolbar-slot" aria-hidden="true" />
          ) : (
            <button className="dictionary-add" onClick={() => setAdding(true)}>
              Add
            </button>
          )}
        </div>
        {adding && (
          <DictionaryEditor
            key={`new-${language}`}
            language={language}
            onClose={() => setAdding(false)}
          />
        )}
      </div>
      {listError && <p role="alert">{listError}</p>}
      {!loading && !entries.length && (
        <p>
          {query
            ? 'No entries match your search.'
            : 'Your dictionary is empty. Add an entry here or select words in a conversation review.'}
        </p>
      )}
      <div className="dictionary-grid">
        {entries.map((entry) => (
          <article
            id={`dictionary-entry-${entry.id}`}
            tabIndex={-1}
            className={`card dictionary-entry-card ${entry.childCount ? 'has-alternatives' : ''} ${editing?.id === entry.id ? 'is-editing' : ''}`}
            key={entry.id}
          >
            {!!entry.childCount && (
              <span
                className="dictionary-parent-star"
                aria-label="Has child words"
                title="Has child words"
              >
                ★
              </span>
            )}
            {editing?.id === entry.id && (
              <div className="dictionary-card-heading">
                <h2>{entry.name}</h2>
                <button
                  disabled={deleting}
                  className="dictionary-card-edit"
                  onClick={closeEdit}
                >
                  Cancel
                </button>
              </div>
            )}
            {editing?.id === entry.id ? (
              <>
                <DictionaryEditor
                  key={entry.id}
                  entry={editing}
                  language={language}
                  embedded
                  hasChildren={entry.childCount > 0}
                  parentName={entry.parentName ?? ''}
                  onOpenEntry={openChild}
                  onClose={closeEdit}
                />
                <div className="dictionary-delete-area">
                  {deleteId !== entry.id ? (
                    <button
                      className="dictionary-delete"
                      onClick={() => setDeleteId(entry.id)}
                    >
                      Delete
                    </button>
                  ) : (
                    <div
                      className="dictionary-delete-confirm"
                      role="group"
                      aria-label="Confirm deletion"
                    >
                      <p>
                        Are you sure you want to delete “{entry.name}” and its
                        forms?
                      </p>
                      <button
                        disabled={deleting}
                        className="dictionary-delete"
                        onClick={() => void remove(entry.id)}
                      >
                        {deleting ? 'Deleting…' : 'Yes, delete'}
                      </button>
                      <button
                        disabled={deleting}
                        onClick={() => setDeleteId(null)}
                      >
                        Keep entry
                      </button>
                    </div>
                  )}
                  {error && <p role="alert">{error}</p>}
                </div>
              </>
            ) : (
              <DictionaryEntrySummary
                entry={entry}
                onEdit={() => edit(entry)}
              />
            )}
          </article>
        ))}
      </div>
      {(loading || nextPage !== null) && (
        <button
          className="dictionary-load-more"
          disabled={loading}
          onClick={() => void loadMore()}
        >
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </main>
  );
}

function FieldHelp({ label, text }: { label: string; text: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  return (
    <span
      className="dictionary-field-help"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) setOpen(false);
      }}
    >
      <button
        type="button"
        className="dictionary-info"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setPinned(false);
        }}
        onClick={() => {
          setPinned(!pinned);
          setOpen(!pinned);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setOpen(false);
            setPinned(false);
          }
        }}
      >
        i
      </button>
      {open && (
        <span id={id} role="tooltip" className="dictionary-help-text">
          {text}
        </span>
      )}
    </span>
  );
}
