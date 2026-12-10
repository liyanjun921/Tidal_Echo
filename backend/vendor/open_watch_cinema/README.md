# Open Watch Cinema — Émoi runtime source

The checked-in directory is a local-development fallback pinned to `6154eec6ef8f8d2a1831169b2f54952ccab71bea`.

The Émoi Docker build replaces this directory with the pinned source from:
- Repository: https://github.com/liyanjun921/open-watch-cinema
- Branch: `feature/shared-cinema-bridge-2026-12-10`
- Commit: `3b5f49e9fd0f3021b08777a952ca7a57728594bd`
- Upstream base: `af0e243b09df4e26b47b745fafddc1b0adfd6585`

The fork adds idempotent room-message nonce handling for safe retries. See the upstream repository for the complete documentation and tests.
