# ADR 0030: Editing learner tasks

## Decision

Learners can edit their own published tasks. An edit creates a new task row with
the same stable key and the next version, then unpublishes the previous row. The
API rejects a save if the expected version is no longer current. This preserves
prior task definitions and prevents an older form from overwriting a more recent
edit or keyword addition.

Sessions and their completion events retain references to the task revision
captured when they started. Editing task details or completion goals therefore
changes future sessions while leaving existing evidence and review context
intact. Keyword updates increment the current revision's version counter. The
Tasks page displays only the published revision.
