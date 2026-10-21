# ADR 0029: Optional task keywords

## Decision

Store task vocabulary as bounded pairs of `target` and `meaning` strings, allowing
synonyms in either string without imposing a word taxonomy. Task creation accepts
an optional list stored on the task. Session snapshots preserve the task keywords
as they were when the session began. Keywords generated or added during a
conversation update the task, so they are available to later sessions and on the
Tasks page; existing session snapshots remain unchanged.

The authenticated API uses a backend provider interface and an OpenAI adapter for
list generation and single-meaning translation. Draft generation derives languages
from the learner profile; conversation generation uses the retained task
language pair. Task ownership is checked before provider work. A task row lock
merges concurrent additions without dropping words; a repeated list-generation
request reuses an existing list. Lists are limited to 50 pairs with
300-character strings. An empty list and provider failure never prevent task
creation or conversation. Migration 0030 moves existing session keywords onto
their parent tasks and removes the session keywords column.

The web client renders an initially collapsed box below completion goals. It
reuses dictionary text selection, passing the meaning as the default description
for new entries. Keywords have no effect on tutor tools or completion criteria.
Other clients can use the same API. Existing tasks and sessions default to empty
lists; historical snapshots without keywords remain valid.
