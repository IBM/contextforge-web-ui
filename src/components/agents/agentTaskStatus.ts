/**
 * Agent task state -> what the row shows.
 *
 * The tone and glyph of a row come from the severity the response carries, through the same
 * record the Recent Activity feed uses. Only the two waiting states have their own glyph.
 */

import { MessageSquareMoreIcon } from "lucide-react";
import type { ComponentType } from "react";

import { ACTIVITY_STATUS_STYLE } from "@/components/dashboard/activityStatus";
import { AGENT_TASK_STATES } from "@/types/agentTask";
import type { AgentTask, AgentTaskSeverity, AgentTaskState } from "@/types/agentTask";
import { formatCompactDuration } from "@/utils/format";

import { interpretTestResult } from "./agentTestOutcome";

const ERROR_STATES: readonly AgentTaskState[] = ["failed", "rejected"];

const WAITING_STATES: readonly AgentTaskState[] = ["input-required", "auth-required"];

/** Waiting on the caller's answer: the Require input tab. */
export function isInputRequiredTask(task: AgentTask): boolean {
  return task.status.state === "input-required";
}

/**
 * The agent is waiting for an answer or sign-in. Only these tasks show
 * Dismiss: cancel does not notify the agent, so a running task would keep running.
 */
export function isAwaitingCaller(task: AgentTask): boolean {
  return WAITING_STATES.includes(task.status.state);
}

/** Waiting on a credential or authorization: the answer field is masked. */
export function isAuthRequiredTask(task: AgentTask): boolean {
  return task.status.state === "auth-required";
}

/** The severity the response carries, or none. */
export function taskSeverity(task: AgentTask): AgentTaskSeverity | undefined {
  return task.metadata?.severity;
}

/**
 * The severity a task is shown with. The response's own wins (#7796); a response that has
 * none yet is read from the state, so the Errors tab and the icons work before it does.
 */
function effectiveSeverity(task: AgentTask): AgentTaskSeverity {
  const given = taskSeverity(task);
  if (given) return given;
  const { state } = task.status;
  if (state === "completed") return "success";
  if (ERROR_STATES.includes(state)) return "error";
  if (state === "auth-required") return "warning";
  return "info";
}

export function isErrorTask(task: AgentTask): boolean {
  return effectiveSeverity(task) === "error";
}

/**
 * The Warnings tab. #7796 marks input-required as a warning too; those stay under Require
 * input only.
 */
export function isWarningTask(task: AgentTask): boolean {
  return !isInputRequiredTask(task) && effectiveSeverity(task) === "warning";
}

/**
 * The states each filter reads from the gateway. The Warnings tab reads the one state that is
 * always a warning; a task a response marks `warning` in another state shows there once it
 * is loaded in the All view.
 */
export const FILTER_STATES = {
  all: [],
  waiting: ["input-required"],
  error: ["failed", "rejected"],
  warning: ["auth-required"],
} as const satisfies Record<string, readonly AgentTaskState[]>;

export interface AgentTaskStyle {
  Icon: ComponentType<{ className?: string }>;
  className: string;
}

export function agentTaskStyle(task: AgentTask): AgentTaskStyle {
  if (WAITING_STATES.includes(task.status.state)) {
    return { Icon: MessageSquareMoreIcon, className: "text-status-icon" };
  }
  return ACTIVITY_STATUS_STYLE[effectiveSeverity(task)];
}

/** The agent's own words for the task, when the response carries any. */
export function agentTaskMessage(task: AgentTask): string {
  return (
    task.status.message?.parts
      ?.map((part) => part.text?.trim())
      .filter(Boolean)
      .join(" ") ?? ""
  );
}

/** When the task last changed state, when the response says. */
export function agentTaskTime(task: AgentTask): string | undefined {
  return task.status.timestamp;
}

/** How long a finished task ran. */
export function agentTaskDuration(task: AgentTask): string | null {
  const { createdAt, completedAt } = task.metadata ?? {};
  if (!createdAt || !completedAt) return null;
  const start = Date.parse(createdAt);
  const end = Date.parse(completedAt);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return formatCompactDuration(end - start);
}

const SEVERITIES: readonly AgentTaskSeverity[] = ["success", "info", "warning", "error"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The severity the reply's own task document carries, wherever the protocol version puts it. */
function replySeverity(reply: unknown): AgentTaskSeverity | undefined {
  const documents = [reply, isRecord(reply) ? reply.result : undefined];
  for (const document of [...documents, ...documents.map((d) => (isRecord(d) ? d.task : null))]) {
    if (!isRecord(document) || !isRecord(document.metadata)) continue;
    const severity = document.metadata.severity;
    if (SEVERITIES.includes(severity as AgentTaskSeverity)) return severity as AgentTaskSeverity;
  }
  return undefined;
}

/**
 * The task as the agent's reply to a follow-up message leaves it. The reply is the agent's own
 * document, so a reply that names no task state leaves the task as it was, and so does one for
 * another task: the continuation leaves the task being answered unchanged then.
 *
 * The row takes the state, the message and the severity the reply gives, and no time: the
 * response carries none for the change. On an auth-required task the message is left empty,
 * because an agent can repeat the credential it was given. `masked` says whether the turn that
 * was answered asked for a credential; it defaults to the state `task` holds.
 */
export function taskAfterReply(
  task: AgentTask,
  reply: unknown,
  masked: boolean = isAuthRequiredTask(task),
): AgentTask {
  const outcome = interpretTestResult(reply);
  if (outcome.kind === "empty" || !outcome.task?.state) return task;
  if (outcome.task.id && outcome.task.id !== task.id) return task;
  const state = outcome.task.state === "cancelled" ? "canceled" : outcome.task.state;
  if (!AGENT_TASK_STATES.includes(state as AgentTaskState)) return task;
  // A waiting task's message is its question; artifacts are not part of it.
  const reported =
    outcome.kind === "failure"
      ? outcome.message
      : outcome.kind === "waiting"
        ? outcome.statusText
        : outcome.text;
  const text = masked ? null : reported;
  const severity = replySeverity(reply);
  return {
    ...task,
    status: {
      state: state as AgentTaskState,
      message: text ? { role: "agent", parts: [{ text }] } : undefined,
    },
    // The severity of the earlier state no longer applies; the reply's own does.
    metadata: severity ? { severity } : undefined,
  };
}
