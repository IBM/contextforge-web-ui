import { useCallback, useMemo, useState } from "react";
import { useIntl } from "react-intl";

import { CodeBlock } from "@/components/ui/code-block";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ResourceRead } from "@/generated/types";

import { RESOURCE_SNIPPETS } from "./buildResourceSnippets";
import { parseUriTemplatePlaceholders, resolveUriTemplate } from "./parseUriTemplate";
import { ResourceArgsForm } from "./ResourceArgsForm";
import { ResourcePreviewButton } from "./ResourcePreviewButton";
import { ResourcePreviewResult } from "./ResourcePreviewResult";
import { useResourcePreview } from "./useResourcePreview";

const DEFAULT_LANGUAGE = "curl";
const SCOPED_READ_LABELS = {
  run: "resources.details.read.run",
  running: "resources.details.read.running",
  rerun: "resources.details.read.run",
} as const;

function seedArgs(placeholders: string[]): Record<string, string> {
  const seed: Record<string, string> = {};
  for (const name of placeholders) seed[name] = "";
  return seed;
}

export function ResourcePreviewPane({
  resource,
  serverId,
  unavailableReason,
}: {
  resource: Pick<NonNullable<ResourceRead>, "id" | "uri" | "uriTemplate">;
  serverId?: string;
  unavailableReason?: string;
}) {
  const intl = useIntl();
  const placeholders = useMemo(
    () => parseUriTemplatePlaceholders(resource.uriTemplate),
    [resource.uriTemplate],
  );
  const [args, setArgs] = useState<Record<string, string>>(() => seedArgs(placeholders));
  const [language, setLanguage] = useState<string>(DEFAULT_LANGUAGE);
  // Every placeholder is required (see ResourceArgsForm) — an unfilled one
  // can't produce a resolvable URI, so block Preview until all are filled.
  const hasUnfilledPlaceholder = placeholders.some((name) => !args[name]?.trim());

  const resolvedUri = useMemo(
    () => (resource.uriTemplate ? resolveUriTemplate(resource.uriTemplate, args) : resource.uri),
    [resource.uriTemplate, resource.uri, args],
  );

  const preview = useResourcePreview(resolvedUri, { serverId, enabled: !unavailableReason });

  // Switching languages clears the previous run so the Preview affordances
  // match the active snippet — same rule as PromptCodeTab.
  const handleLanguageChange = useCallback(
    (next: string) => {
      preview.reset();
      setLanguage(next);
    },
    [preview],
  );

  const rendered = useMemo(
    () =>
      RESOURCE_SNIPPETS.map((spec) => ({
        ...spec,
        text: spec.build({ uri: resolvedUri, serverId }),
      })),
    [resolvedUri, serverId],
  );

  return (
    <div className="space-y-6">
      <ResourceArgsForm args={args} placeholders={placeholders} onChange={setArgs} />

      <div className="space-y-4 pt-2">
        <Tabs value={language} onValueChange={handleLanguageChange}>
          <div className="mb-2 flex items-center justify-between gap-4">
            <TabsList>
              {RESOURCE_SNIPPETS.map((spec) => (
                <TabsTrigger key={spec.value} value={spec.value}>
                  {intl.formatMessage({ id: spec.labelId })}
                </TabsTrigger>
              ))}
            </TabsList>
            <ResourcePreviewButton
              preview={preview}
              disabled={hasUnfilledPlaceholder || Boolean(unavailableReason)}
              labels={serverId !== undefined ? SCOPED_READ_LABELS : undefined}
            />
          </div>

          {rendered.map((snippet) => (
            <TabsContent key={snippet.value} value={snippet.value}>
              <CodeBlock
                code={snippet.text}
                language={snippet.prismLanguage}
                copyLabel={intl.formatMessage(
                  { id: "resources.details.code.copyAriaLabel" },
                  { language: snippet.language },
                )}
              />
            </TabsContent>
          ))}
        </Tabs>

        {unavailableReason && (
          <p role="status" className="text-sm text-muted-foreground">
            {unavailableReason}
          </p>
        )}
        <ResourcePreviewResult preview={preview} />
      </div>
    </div>
  );
}
