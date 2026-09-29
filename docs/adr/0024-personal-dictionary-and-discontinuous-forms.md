# ADR 0024: Personal dictionary and discontinuous forms

- Status: Accepted
- Date: 2026-09-23

## Decision

Store learner-owned entries with language, display name, shared notes, examples,
and structured forms. Each form is an ordered list of literal parts plus a
maximum gap in words (default eight, configurable zero through twenty). Store
forms and examples as validated JSON within an entry because they are edited
atomically and have no independent lifecycle. Distinct entries may share forms.

Backend Intl.Segmenter supplies language-aware word and sentence segmentation.
NFC normalization and locale-aware lowercasing affect comparisons only. Return
UTF-16 offsets into original strings for web and JS-native clients. Preserve
internal literal punctuation and accents. Gaps cannot cross sentence boundaries
or explicit sentence punctuation/newlines. Matches remain inside the submitted
transcript segment; cross-segment phrases are deferred. Segmentation is a practical
multilingual baseline, not a universal grammar, and depends on runtime ICU data.

Return overlapping and ambiguous candidates rather than choosing a grammatical
analysis. Gap words do not belong to the occurrence. Recompute occurrences on
demand, with bounded input, pattern size, matching work, and result count; disclose
truncation. UI ellipsis syntax maps to literal parts, never arbitrary user regex.
Entry revisions prevent lost edits. Authenticated ownership scopes all stored
entry operations. Matching accepts bounded text and does not retain it.

## Consequences

No conjugation database or AI call is required. The learner explicitly adds
forms and chooses their organization. Surface patterns can overmatch semantically;
highlights mean a dictionary candidate, not verified grammatical equivalence.
An entry is separate from an evaluation observation or mastery conclusion.
The first client is web conversation review plus a dictionary management page;
native mobile can adopt the same API later. Automatic handling of realtime
save-vocabulary events and per-occurrence dismissal are deferred.

## Extension: two-level entry relationships (2026-09-24)

Entries now have an optional parentId. A main entry has no parent and may have
children; a child has one main entry and no children. Both retain independent
notes, examples, and matching patterns. Existing entries become independent main
entries without changing their forms. Duplicate spellings remain valid.

Application mutations serialize per learner inside a database transaction and
validate ownership, language equality, no self-parenting, and no grandchildren.
A foreign key protects references. Deleting a parent is rejected until the learner
reassigns or detaches its children; detaching makes a child an independent main
entry. Account deletion continues to cascade the owner's entries.

Matching order is backend-owned: children first, then fewer participating tokens.
Only direct matches appear as lookup tabs. Parents are linked in the child panel
with expandable shared notes and examples. Parent notes are never copied. Web
practice and review share the same component; native clients receive parentId
and matching order through the same API.

## Extension: examples in descriptions (2026-09-24)

Example sentences are ordinary editable description text. Migration 0027 appends
legacy examples in order, increments affected entry revisions, and drops the
separate examples column; the API no longer exposes or accepts it. The description
limit is 100,000 characters to accommodate the previous maximum notes plus examples.
Backend matching returns sentence boundaries so clients can prefill a new entry
with the selected sentence (or passage for multi-sentence selections). Existing
entry descriptions are preserved when adding forms or changing parent relationships.
The editor provides hover, focus, and click/tap field guidance.

## Extension: optional alternative forms and implicit entry-name matching (2026-09-24)

An entry may be saved with no explicit alternative forms. Its display name is
always matched as an implicit contiguous form, and match results use `formIndex`
`-1` for that name; nonnegative indices continue to identify stored forms. The
preview editor applies the same matching algorithm to the unsaved name and
alternatives. Migration 0028 permits an empty forms array while preserving the
existing upper bound.

## Extension: server-side dictionary search and pagination (2026-09-24)

Dictionary management lists are queried from the API with server-side text and
language filters and bounded offset pagination. The default page size is 50 and
the maximum is 100. Results include parent names and child counts so list cards
do not need to fetch the full hierarchy. Transcript lookup returns details only
for matched entries and their direct parents; clients do not download the whole
dictionary to render matches. Parent selection and entry attachment use the
same searchable list API with smaller result limits.

## Extension: complete resumable transcript lookup (2026-09-25)

Browsing requires a language; both browsing and transcript lookup filter by the
server-resolved learner ID and canonical language in SQL. Lookup reads only IDs,
parent IDs, language, names, forms and revisions for matching; notes are fetched
only for this response's matches and their parents. Each lookup request uses a
repeatable-read transaction so matching metadata and returned notes are consistent.

The matcher indexes normalized transcript tokens by position and visits only
candidate positions for each literal part, preserving gap and sentence rules.
The work budget (10,000 traversal steps) and occurrence limit (100 per response)
now pause traversal rather than discard the remainder. The explicit traversal
stack can resume even inside a combinatorial multi-part form. Responses include
an opaque continuation token; null means complete. `truncated` remains for
compatibility and is true exactly when lookup has a continuation. Preview remains
a bounded, non-resumable sample and is not used to determine known words.

Continuation tokens contain validated traversal offsets and a versioned SHA-256
binding to learner, language, unchanged text, and ordered entry IDs/revisions.
They contain neither notes nor transcript text, require no server-side session,
and work across API processes. They are not authorization credentials: every
request independently enforces ownership and language. Malformed positions fail
with 400; changed inputs or dictionary contents fail with 409, requiring a fresh
lookup instead of merging incompatible pages. Direct database changes must honor
entry revisions, as all supported mutations already do.

The shared API-client helper loads all pages, deduplicates entry details, and
orders occurrences using backend-supplied numeric sort keys (children first,
then shorter occurrences). It supports cancellation and throws if any page fails;
no partial lookup is returned as complete. The shared web transcript component
shows a pending state and a retry action on failure, including dictionary edits
between pages. Web and native clients can use the same helper and API contract.

This supersedes the original lossy lookup truncation. It does not remove bounded
input/form sizes or cross-segment limitations. Matching metadata is still read
for the entire selected dictionary on each page; database candidate indexing or
revision-aware compiled caches remain possible performance improvements. Total
work/output can still be large for deliberately ambiguous patterns; matching
traversal and result pages stay bounded and cancellable without silently losing
valid occurrences.
