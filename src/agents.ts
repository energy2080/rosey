import { inspectRepository, createWorktree, type RepoInspection } from "./git.js";
import { runApprovedCommand, type RunOutcome } from "./runner.js";
import { getProject } from "./config.js";

/**
 * Phase 1 ships two restricted specialist agents. They are plain async
 * functions for now; in a later phase these become OpenAI Agents-SDK agents
 * with handoffs, but the tool surface they call stays identical.
 */

export interface AgentStep {
  agent: string;
  level: number;
  detail: string;
}

export interface ReviewResult {
  kind: "review";
  inspection: RepoInspection;
  findings: string[];
  steps: AgentStep[];
}

/** Review Agent — Level 1 (read only). Summarizes the repo and surfaces observations. */
export async function reviewAgent(projectId: string): Promise<ReviewResult> {
  const steps: AgentStep[] = [
    { agent: "Repository Agent", level: 1, detail: `Inspecting ${projectId}` },
  ];
  const inspection = await inspectRepository(projectId);

  const findings: string[] = [];
  if (inspection.isDirty) {
    findings.push(
      `${inspection.changedFiles.length} uncommitted change(s): ${inspection.changedFiles.slice(0, 10).join(", ")}`
    );
  } else {
    findings.push("Working tree is clean.");
  }
  if (inspection.currentBranch === inspection.defaultBranch) {
    findings.push(
      `You are on the default branch (${inspection.defaultBranch}). Consider a feature branch before changes.`
    );
  }
  steps.push({
    agent: "Code Review",
    level: 1,
    detail: `Reviewed branch ${inspection.currentBranch}`,
  });

  return { kind: "review", inspection, findings, steps };
}

export interface TestResult {
  kind: "test";
  project: string;
  worktreePath: string;
  branch: string;
  outcome: RunOutcome;
  steps: AgentStep[];
}

/**
 * Test Agent — Levels 2+3. Creates an isolated worktree (never touches the
 * live working tree) and runs the allowlisted test command inside it.
 */
export async function testAgent(projectId: string, taskId: string): Promise<TestResult> {
  const project = getProject(projectId);
  const steps: AgentStep[] = [];

  steps.push({ agent: "Repository Agent", level: 3, detail: "Creating isolated worktree" });
  const wt = await createWorktree(projectId, taskId);

  // Pick the project's first test-ish command (test or php_test), else the first available.
  const commandId =
    project.commands.find((c) => c === "test" || c === "php_test") ?? project.commands[0];
  if (!commandId) throw new Error(`No commands enabled for project "${projectId}"`);

  steps.push({ agent: "Test Agent", level: 2, detail: `Running "${commandId}" in worktree` });
  const outcome = await runApprovedCommand(commandId, wt.path, {
    project: projectId,
    taskId,
  });

  return {
    kind: "test",
    project: projectId,
    worktreePath: wt.path,
    branch: wt.branch,
    outcome,
    steps,
  };
}
