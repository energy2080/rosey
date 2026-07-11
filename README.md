# Rosey

A Jarvis-style engineering assistant that orchestrates restricted specialist
agents (repository, code review, test, security, QA, ops) behind a strict
permission model. See [ROSEY.md](ROSEY.md) for the full design.

Built in phases. **This is Phase 1: text-only, secure tool layer.** Voice
(Phase 2), GitHub (Phase 3), Website QA (Phase 4), and AWS ops (Phase 5) come
later. The rule from the design: *make the tool layer secure and reliable
before adding voice.*

## What Phase 1 gives you

- **Project registry** (`config/projects.yaml`) — Rosey can only touch paths listed here.
- **Command allowlist** (`config/commands.yaml`) — agents pick a command *id*, never raw shell text.
- **Permission levels** (`config/permissions.yaml`) — anything above `max_autonomous_level` needs an approval click.
- **Repository inspection** (read-only) and **worktree isolation** (work never touches your live tree).
- **Sandboxed command runner** with timeouts, output caps, a minimal env (no secrets), and full **audit logs** in `audit/`.
- **Text dashboard** — conversation, current task, agent status, project radar, approval buttons.

## Run it

```bash
npm install
npm run dev        # or: npm start
```

Open **http://127.0.0.1:4300**.

Try:
- `summarize changes in rosey`
- `review rosey`
- `run the tests for rosey`  → triggers an approval (level 3: creates a worktree)

## Register your real projects

Edit `config/projects.yaml`. Each project needs an absolute `path` to a git
working tree and a list of enabled `commands` (which must exist in
`config/commands.yaml`). Rosey refuses any project or command not listed.

## Layout

```
config/     projects.yaml, commands.yaml, permissions.yaml   (the security surface)
src/
  config.ts        load + validate config
  exec.ts          spawn without a shell, minimal env, timeout/output caps
  git.ts           inspectRepository, createWorktree  (repo tools)
  runner.ts        runApprovedCommand + audit logging
  agents.ts        reviewAgent (L1), testAgent (L2/L3)
  orchestrator.ts  parse intent -> route to agents, enforce the level gate
  server.ts        Fastify API + serves the dashboard
public/index.html  the command center UI
audit/             execution logs + audit.log (git-ignored)
```

## Security notes (Phase 1)

- Commands run **without a shell** (`spawn`, `shell:false`) — no globbing/piping/injection.
- Child processes get a **minimal env** — no AWS creds, SSH agent, or Rosey's own secrets.
- Timeouts (5 min) and output caps (2 MB) on every run.
- Server binds to **127.0.0.1 only**.
- Not yet added (later phases): Docker container isolation for runs, network
  restrictions, prompt-injection hardening for untrusted repo text.
