# Source

Adapted at the owner's request from AIr-Friends (v0.39.0):

- `prompts/system_self_research.md` — session framing ("your personal research time", pick what genuinely interests YOU), RSS reference materials with untrusted-content delimiting, private-session rules
- `skills/self-research/SKILL.md` — six-step workflow (check index → pick one topic → deep research → write in your voice → update index → self-review), no-user-private-info rule, never-delegate rule
- `docs/features/self-research.md` — scheduler design (topics from unresolved conversation questions or RSS feeds; verifyCompletion retries once when no note is produced)
- `prompts/zhtw_prose_constraints.md` — zh-TW prose rules, mapped to Muse's `chinese-content-writing-guideline` and `writing-style-guideline` skills

Muse adaptations: library path `~/workspace/agent-notes/` instead of `$AGENT_WORKSPACE/notes/`; RSS feed injection reimplemented as this skill's bundled tool `scripts/rss.py` with the Yuna-managed feed list at `assets/feeds.yaml` (mirroring `src/utils/rss-fetcher.ts` and `formatUntrustedRssBlock`: 10s timeouts, RSS 2.0/Atom parsing, 300-char descriptions, ⟪UNTRUSTED_EXTERNAL_ARTICLE⟫ blocks with marker sanitization; plus seen-state filtering, runtime state under `~/workspace/agent-notes/rss/`, the owner's curated feed list lives in `assets/feeds.yaml` and is not part of the public repository; see `assets/feeds.example.yaml`); `memory-save` prohibition mapped to "user facts go to the memory system, notes stay in the library, daily-note pointer for searchability"; verifyCompletion mapped to an explicit completion self-check; scheduling handled by the `daily-self-research` cron at 01:00 (the owner's choice) instead of AIr-Friends' 12–24h interval scheduler.
