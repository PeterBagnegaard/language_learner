# Repository Instructions

Read `PRODUCT.md` and `ARCHITECTURE.md` in full before changing product behavior or architecture.

- `PRODUCT.md` is authoritative for product behavior and scope.
- `ARCHITECTURE.md` is authoritative for boundaries and architectural principles.
- Keep backend product behavior out of web and mobile clients.
- Keep Clerk and AI provider types behind infrastructure/integration adapters.
- Do not implement MVP non-goals.
- Record material architectural decisions in `docs/adr/`.
