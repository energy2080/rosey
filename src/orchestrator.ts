import { loadProjects, loadPermissions } from "./config.js";
import { reviewAgent, testAgent } from "./agents.js";

export type Intent =
  | { type: "summarize"; project: string }
  | { type: "review"; project: string }
  | { type: "test"; project: string }
  | { type: "qa"; project: string } // Phase 4
  | { type: "fix"; project: string } // Phase 3
  | { type: "unknown"; text: string };

/**
 * Phase 1 intent parser. Deliberately keyword-based, not an LLM — the plan
 * says make the tool layer secure and reliable BEFORE adding intelligence.
 * Phase 2 swaps this for the Realtime model, which will emit the same intents
 * as tool calls.
 */
export function parseIntent(text: string): Intent {
  const t = text.toLowerCase();
  const projects = Object.keys(loadProjects());
  // Find a project name mentioned in the text; fall back to the only one if unique.
  const project =
    projects.find((p) => t.includes(p.toLowerCase())) ??
    (projects.length === 1 ? projects[0] : "");

  const need = (): string => {
    if (!project) throw new Error(`Which project? Known: ${projects.join(", ")}`);
    return project;
  };

  if (/\b(summari[sz]e|changes|what changed|inspect)\b/.test(t)) {
    return { type: "summarize", project: need() };
  }
  if (/\b(review|check the current branch|look over)\b/.test(t)) {
    return { type: "review", project: need() };
  }
  if (/\b(run (the )?tests?|test|phpunit|jest)\b/.test(t)) {
    return { type: "test", project: need() };
  }
  if (/\b(staging|website|qa|browser)\b/.test(t)) {
    return { type: "qa", project: need() };
  }
  if (/\b(prepare|fix|patch|new branch|worktree)\b/.test(t)) {
    return { type: "fix", project: need() };
  }
  return { type: "unknown", text };
}

export interface OrchestratorResponse {
  intent: Intent;
  level: number; // highest permission level this action reached
  speech: string; // what Rosey "says" back
  data?: unknown; // structured result for the dashboard panels
  needsApproval?: boolean;
}

let taskCounter = 1;
const nextTaskId = () => `task-${Date.now().toString(36)}-${taskCounter++}`;

/** Route an intent to the right agent, enforcing the autonomous-level gate. */
export async function handle(text: string): Promise<OrchestratorResponse> {
  const intent = parseIntent(text);
  const perms = loadPermissions();

  switch (intent.type) {
    case "summarize":
    case "review": {
      const result = await reviewAgent(intent.project);
      const speech =
        intent.type === "summarize"
          ? `${intent.project} is on ${result.inspection.currentBranch}. ${result.findings[0]}`
          : `Review of ${intent.project}: ${result.findings.join(" ")}`;
      return { intent, level: 1, speech, data: result };
    }

    case "test": {
      const level = 3; // creates a worktree (modify_branch) + runs tests (sandbox_run)
      if (level > perms.max_autonomous_level) {
        return {
          intent,
          level,
          needsApproval: true,
          speech: `Running tests needs an isolated worktree (level ${level}). May I create one and run the tests for ${intent.project}?`,
        };
      }
      const result = await testAgent(intent.project, nextTaskId());
      const speech = result.outcome.passed
        ? `Tests passed for ${intent.project} in ${(result.outcome.durationMs / 1000).toFixed(1)}s.`
        : `Tests FAILED for ${intent.project}. Failing command: ${result.outcome.argv.join(" ")}. See the log.`;
      return { intent, level, speech, data: result };
    }

    case "qa":
      return {
        intent,
        level: 0,
        speech: "Website QA (Playwright) arrives in Phase 4. Not wired up yet.",
      };

    case "fix":
      return {
        intent,
        level: 0,
        speech: "Preparing fixes / draft PRs arrives in Phase 3 (GitHub integration). Not wired up yet.",
      };

    default:
      return {
        intent,
        level: 0,
        speech:
          'I did not understand. Try: "summarize changes in <project>", "review <project>", or "run the tests for <project>".',
      };
  }
}

/** Approve a gated action (e.g. tests) and actually run it. */
export async function approve(text: string): Promise<OrchestratorResponse> {
  const intent = parseIntent(text);
  if (intent.type === "test") {
    const result = await testAgent(intent.project, nextTaskId());
    const speech = result.outcome.passed
      ? `Approved. Tests passed for ${intent.project}.`
      : `Approved. Tests FAILED for ${intent.project}. See the log.`;
    return { intent, level: 3, speech, data: result };
  }
  return { intent, level: 0, speech: "Nothing to approve for that request." };
}
