import { useId } from "react";
import { useIntl } from "react-intl";
import { AgentIcon } from "@/components/icons/AgentIcon";
import { CardTag } from "@/components/ui/card-tag";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AgentSkillDetail } from "./agentSkills";

interface SkillDetailsDialogProps {
  /** The skill to show; the dialog is closed while this is null. */
  skill: AgentSkillDetail | null;
  onOpenChange: (open: boolean) => void;
  /** Redirect focus when the dialog closes: the opener is a plain button, not a DialogTrigger. */
  onCloseAutoFocus?: (event: Event) => void;
}

/** Read-only view of one agent skill: its description, tags and example prompts. */
export function SkillDetailsDialog({
  skill,
  onOpenChange,
  onCloseAutoFocus,
}: SkillDetailsDialogProps) {
  const intl = useIntl();
  const tagsHeadingId = useId();
  const examplesHeadingId = useId();

  return (
    <Dialog open={skill !== null} onOpenChange={onOpenChange}>
      {skill && (
        <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
          <DialogHeader>
            <div className="flex items-center gap-2 pr-6">
              <span className="flex size-6 shrink-0 items-center justify-center rounded bg-agent-icon-bg">
                <AgentIcon className="size-4 text-black" aria-hidden="true" />
              </span>
              <DialogTitle className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                {skill.name}
              </DialogTitle>
            </div>
            <DialogDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {skill.description ||
                intl.formatMessage({ id: "agents.skills.details.noDescription" })}
            </DialogDescription>
          </DialogHeader>

          {skill.tags.length > 0 && (
            <section aria-labelledby={tagsHeadingId}>
              <h3 id={tagsHeadingId} className="mb-2 text-xs">
                {intl.formatMessage({ id: "agents.skills.details.tags" })}
              </h3>
              <ul className="flex flex-wrap gap-2">
                {skill.tags.map((tag, index) => (
                  <li
                    key={`${tag}-${index}`}
                    className="min-w-0 max-w-full [overflow-wrap:anywhere]"
                  >
                    <CardTag variant="neutral">{tag}</CardTag>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {skill.examples.length > 0 && (
            <section aria-labelledby={examplesHeadingId}>
              <h3 id={examplesHeadingId} className="mb-2 text-xs">
                {intl.formatMessage({ id: "agents.skills.details.examples" })}
              </h3>
              <ul className="space-y-2.5">
                {skill.examples.map((example, index) => (
                  <li
                    key={`${example}-${index}`}
                    className="rounded-[3px] bg-muted p-1 text-[10px] font-medium leading-[14px] whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]"
                  >
                    {example}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
