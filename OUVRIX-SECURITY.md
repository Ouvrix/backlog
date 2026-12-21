# Ouvrix security fixes

This fork of [MrLesk/Backlog.md](https://github.com/MrLesk/Backlog.md) is pinned to upstream commit
`271918315740ffd54d4d4e486638420639ffef4d`. Upstream trusts everything in a checkout. Ouvrix treats a
checkout's files as data, so these eight changes apply. Tests: `bun test src/test/ouvrix-security-fixes.test.ts`.

A person who runs Backlog can opt in for one session with `OUVRIX_BACKLOG_TRUST_REPO_COMMANDS=1`.

| # | Fix | Where |
|---|---|---|
| 1 | A task file's `onStatusChange` is never read or run (it was a shell command run when the card moved). | `src/markdown/parser.ts` |
| 2 | The config's `onStatusChange` runs only with the opt-in. | `src/core/backlog.ts`, `src/utils/ouvrix-trust.ts` |
| 3 | `/assets/*` follows symbolic links first and refuses a file outside `backlog/assets` (a link could serve `~/.ssh`). | `src/server/record-routes.ts` |
| 4 | A non-loopback `browserHostname` from the config is ignored without the opt-in; `--host` still works. | `src/utils/ouvrix-trust.ts`, `src/cli.ts`, `src/server/index.ts` |
| 5 | `defaultEditor` from the config is ignored without the opt-in (`EDITOR` still works). | `src/utils/editor.ts` |
| 6 | Every served asset carries `X-Content-Type-Options: nosniff`. | `src/server/record-routes.ts` |
| 7 | An asset upload is refused when `backlog/assets` is a symbolic link. | `src/core/backlog.ts` |
| 8 | The status command runs with a small environment (PATH, HOME, locale), not the person's tokens and keys. | `src/utils/status-callback.ts` |

Upstream tests that relied on the old behaviour set the opt-in (or expect the task-file command to be ignored).
Two upstream tests fail on macOS before any change and still do: `server-project-files` "parent segment follows a
linked folder" and `docs-recursive` "exact filename returned on this filesystem".
