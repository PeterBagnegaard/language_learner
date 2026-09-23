# Repository Instructions

Read `PRODUCT.md` and `ARCHITECTURE.md` in full before changing product behavior or architecture.

- `PRODUCT.md` is authoritative for product behavior and scope.
- `ARCHITECTURE.md` is authoritative for boundaries and architectural principles.
- Keep backend product behavior out of web and mobile clients.
- Keep Clerk and AI provider types behind infrastructure/integration adapters.
- Do not implement MVP non-goals.
- Record material architectural decisions in `docs/adr/`.

When resuming evaluation-pipeline work, read
`docs/EVALUATION_PIPELINE_MEMORY.md` first for the latest review findings,
known limitations, evidence locations, and experiment workflow. This does not
require evaluator work when the current task concerns another part of the app.
