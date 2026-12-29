import { useCallback, useEffect, useId, useState, type ComponentType } from "react";
import { useIntl } from "react-intl";
import {
  Box,
  ChevronDown,
  ChevronRight,
  Info,
  MessageSquareCode,
  Server,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useQuery } from "@/hooks/useQuery";
import { Loading } from "@/components/ui/loading";
import { createVirtualServer } from "@/api/virtualServers";
import { InlineNotification } from "@/components/ui/inline-notification";
import { STATUS_TONE_CLASS } from "@/lib/status";
import { cn } from "@/lib/utils";
import { useRouter } from "@/router";
import type { CreateServerDetails } from "@/components/gateways/types";
import type { Visibility } from "@/types/server";

interface ExposeComponentsFormProps {
  gatewayId: string;
  gatewayName: string;
  /** Set when the caller can return the user where they came from: offers Cancel instead of Skip. */
  onCancel?: () => void;
  onSubmittingChange?: (isSubmitting: boolean) => void;
  visibility?: Visibility;
  teamId?: string;
  fetchToolsNotification?: {
    type: "success" | "error";
    message: string;
  } | null;
  clearFetchToolsNotification?: () => void;
}

type ComponentKind = "tools" | "resources" | "prompts";

interface ExposableItem {
  id: string;
  name: string;
  displayName?: string;
  originalName?: string;
}

const SECTIONS: Array<{
  kind: ComponentKind;
  icon: ComponentType<{ className?: string }>;
  countId: string;
  labelId: string;
}> = [
  { kind: "tools", icon: Wrench, countId: "gateways.card.toolCount", labelId: "navigation.tools" },
  {
    kind: "resources",
    icon: Box,
    countId: "gateways.card.resourceCount",
    labelId: "navigation.resources",
  },
  {
    kind: "prompts",
    icon: MessageSquareCode,
    countId: "gateways.card.promptCount",
    labelId: "navigation.prompts",
  },
];

const CARD_CLASS =
  "mx-auto mt-6 w-full max-w-[728px] rounded-xl border border-neutral-200 bg-inherit p-0 shadow-sm dark:border-floating-border dark:inset-shadow-highlight";

function asItems(data: unknown): ExposableItem[] {
  return Array.isArray(data) ? data : [];
}

function ComponentTable({
  items,
  selected,
  onToggleAll,
  onToggleItem,
}: {
  items: ExposableItem[];
  selected: ReadonlySet<string>;
  onToggleAll: (checked: boolean) => void;
  onToggleItem: (id: string, checked: boolean) => void;
}) {
  const intl = useIntl();
  const idPrefix = useId();
  const selectedCount = items.filter((item) => selected.has(item.id)).length;
  const allChecked =
    selectedCount === 0 ? false : selectedCount === items.length ? true : "indeterminate";

  return (
    <div className="scrollbar-thin mb-5 ml-5 mr-2 max-h-80 overflow-y-auto pr-3">
      <table className="w-full text-left text-xsm">
        <thead className="sticky top-0 z-10 bg-main text-xs text-muted-foreground">
          <tr>
            <th className="w-8 py-1.5 font-normal">
              <Checkbox
                checked={allChecked}
                onCheckedChange={(value) => onToggleAll(value === true)}
                aria-label={intl.formatMessage({ id: "gateways.exposeComponents.selectAll" })}
              />
            </th>
            <th className="py-1.5 font-normal">
              {intl.formatMessage({ id: "gateways.exposeComponents.column.name" })}
            </th>
            <th className="py-1.5 font-normal">
              {intl.formatMessage({ id: "gateways.exposeComponents.column.identifier" })}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const label = item.displayName || item.originalName || item.name;
            const checkboxId = `${idPrefix}-${item.id}`;
            return (
              <tr key={item.id}>
                <td className="py-1">
                  <Checkbox
                    id={checkboxId}
                    checked={selected.has(item.id)}
                    onCheckedChange={(value) => onToggleItem(item.id, value === true)}
                    aria-label={intl.formatMessage(
                      { id: "gateways.source.selectSource" },
                      { name: label },
                    )}
                  />
                </td>
                <td className="py-1 pr-4 text-foreground">
                  <label htmlFor={checkboxId} className="cursor-pointer">
                    {label}
                  </label>
                </td>
                <td className="py-1 break-all text-muted-foreground">
                  <label htmlFor={checkboxId} className="cursor-pointer">
                    {item.name}
                  </label>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ExposeComponentsForm({
  gatewayId,
  gatewayName,
  onCancel,
  onSubmittingChange,
  visibility = "public",
  teamId,
  fetchToolsNotification,
  clearFetchToolsNotification,
}: ExposeComponentsFormProps) {
  const { navigate } = useRouter();
  const intl = useIntl();
  const [chosenSection, setChosenSection] = useState<ComponentKind | null | undefined>(undefined);
  const [selection, setSelection] = useState<Partial<Record<ComponentKind, Set<string>>>>({});
  const [requireOAuth, setRequireOAuth] = useState<boolean>(false);
  const [isCreating, setIsCreating] = useState(false);
  useEffect(() => onSubmittingChange?.(isCreating), [isCreating, onSubmittingChange]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [discoveryFailed, setDiscoveryFailed] = useState(false);
  useEffect(() => {
    if (fetchToolsNotification?.type === "error") setDiscoveryFailed(true);
  }, [fetchToolsNotification]);

  const queries = {
    tools: useQuery<ExposableItem[]>(`/tools?limit=0&gateway_id=${gatewayId}`),
    resources: useQuery<ExposableItem[]>(`/resources?limit=0&gateway_id=${gatewayId}`),
    prompts: useQuery<ExposableItem[]>(`/prompts?limit=0&gateway_id=${gatewayId}`),
  };

  const sections = SECTIONS.map((section) => {
    const query = queries[section.kind];
    // A timed-out request ends with neither data nor an error.
    const failed = Boolean(query.error) || (!query.isLoading && !Array.isArray(query.data));
    return { ...section, query, failed, items: asItems(query.data) };
  });
  const visibleSections = sections.filter(
    ({ query, failed, items }) => query.isLoading || failed || items.length > 0,
  );
  const isInitialLoad = sections.every(
    ({ query }) => query.isLoading && query.data === undefined && !query.error,
  );
  const settled = sections.every(({ query }) => !query.isLoading);
  const hasNoComponents = settled && visibleSections.length === 0;
  const firstNonEmpty = settled
    ? (sections.find(({ items }) => items.length > 0)?.kind ?? null)
    : undefined;
  const expandedSection = chosenSection === undefined ? firstNonEmpty : chosenSection;

  useEffect(() => {
    if (chosenSection === undefined && firstNonEmpty !== undefined) setChosenSection(firstNonEmpty);
  }, [chosenSection, firstNonEmpty]);

  // A list the user hasn't changed counts as fully selected.
  const selectedFor = (kind: ComponentKind, items: ExposableItem[]) =>
    selection[kind] ?? new Set(items.map((item) => item.id));

  const setSelected = useCallback((kind: ComponentKind, ids: Set<string>) => {
    setSelection((current) => ({ ...current, [kind]: ids }));
  }, []);

  const toggleSection = (kind: ComponentKind) =>
    setChosenSection(expandedSection === kind ? null : kind);

  const handleSkip = () => navigate("/app/gateways");

  const handleExposeComponents = async () => {
    setIsCreating(true);
    setCreateError(null);
    const ids = (kind: ComponentKind) => {
      const { items } = sections.find((section) => section.kind === kind)!;
      return Array.from(selectedFor(kind, items));
    };
    try {
      const serverDetails: CreateServerDetails = {
        name: gatewayName,
        visibility,
        teamId,
        oauthEnabled: requireOAuth,
        tags: [],
        description: undefined,
        associatedTools: ids("tools"),
        associatedResources: ids("resources"),
        associatedPrompts: ids("prompts"),
      };
      await createVirtualServer(serverDetails);
      navigate("/app/gateways");
    } catch (error) {
      setCreateError(
        error instanceof Error
          ? error.message
          : intl.formatMessage({ id: "gateways.createServer.errorFallback" }),
      );
    } finally {
      setIsCreating(false);
    }
  };

  if (isInitialLoad) {
    return (
      <div className={CARD_CLASS}>
        <div className="flex items-center justify-center p-12">
          <Loading />
        </div>
      </div>
    );
  }

  return (
    <div className={CARD_CLASS}>
      <div className="flex flex-col gap-6 p-6">
        {fetchToolsNotification && (
          <InlineNotification
            type={fetchToolsNotification.type}
            message={fetchToolsNotification.message}
            onDismiss={clearFetchToolsNotification}
            dismissLabel={intl.formatMessage({ id: "gateways.exposeComponents.dismissFetch" })}
          />
        )}

        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-tool-icon-bg text-neutral-950">
              <Server className="size-4" aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold text-foreground">
              {intl.formatMessage({ id: "gateways.exposeComponents.title" })}
            </h2>
          </div>
          <p className="text-xsm text-muted-foreground">
            {intl.formatMessage(
              { id: "gateways.exposeComponents.description" },
              {
                link: (chunks) => (
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => navigate("/app/gateways")}
                    className="inline h-auto p-0 text-xsm font-normal text-cyan-700 underline-offset-4 hover:text-cyan-800 dark:text-cyan-400 dark:hover:text-cyan-300"
                  >
                    {chunks}
                  </Button>
                ),
              },
            )}
          </p>
        </div>

        {hasNoComponents ? (
          <p className="rounded-xl border border-border p-6 text-xsm text-muted-foreground">
            {intl.formatMessage({ id: "gateways.exposeComponents.empty" })}
          </p>
        ) : (
          <div className="space-y-4">
            {visibleSections.map(({ kind, icon: Icon, countId, labelId, query, failed, items }) => {
              const isExpanded = expandedSection === kind;
              const regionId = `${kind}-region`;
              const errorLabel = intl.formatMessage({
                id: `gateways.exposeComponents.error.${kind}`,
              });
              return (
                <div key={kind} className="rounded-xl border border-border">
                  <button
                    type="button"
                    onClick={() => toggleSection(kind)}
                    aria-expanded={isExpanded}
                    aria-controls={regionId}
                    className="flex w-full items-center justify-between gap-4 rounded-xl p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex items-center gap-3">
                      <span className="flex size-8 items-center justify-center rounded-md bg-muted text-foreground">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span
                        className={cn(
                          "text-xsm font-semibold",
                          failed ? STATUS_TONE_CLASS.error : "text-muted-foreground",
                        )}
                      >
                        {query.isLoading
                          ? intl.formatMessage({ id: "common.loading" })
                          : failed
                            ? errorLabel
                            : intl.formatMessage({ id: countId }, { count: items.length })}
                      </span>
                    </span>
                    {isExpanded ? (
                      <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                    )}
                  </button>

                  {failed && (
                    <div className="px-5 pb-4">
                      <InlineNotification
                        type="error"
                        message={
                          query.error?.message
                            ? intl.formatMessage(
                                { id: `gateways.exposeComponents.error.${kind}WithDetail` },
                                { detail: query.error?.message },
                              )
                            : errorLabel
                        }
                        action={{
                          label: intl.formatMessage({ id: "common.button.retry" }),
                          onClick: () =>
                            query
                              .refetch()
                              .catch((err) => console.error(`Failed to refetch ${kind}:`, err)),
                        }}
                      />
                    </div>
                  )}

                  {isExpanded && items.length > 0 && (
                    <div
                      id={regionId}
                      role="region"
                      aria-label={intl.formatMessage({ id: labelId })}
                    >
                      <ComponentTable
                        items={items}
                        selected={selectedFor(kind, items)}
                        onToggleAll={(checked) =>
                          setSelected(
                            kind,
                            checked ? new Set(items.map((item) => item.id)) : new Set(),
                          )
                        }
                        onToggleItem={(id, checked) => {
                          const next = new Set(selectedFor(kind, items));
                          if (checked) next.add(id);
                          else next.delete(id);
                          setSelected(kind, next);
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-xsm font-medium text-foreground">
              {intl.formatMessage({ id: "gateways.createServer.oauthLabel" })}
            </h3>
            <Popover>
              <PopoverTrigger
                type="button"
                aria-label={intl.formatMessage({ id: "gateways.exposeComponents.oauthInfo" })}
                className="rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Info className="size-3.5" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent side="right" className="w-auto max-w-xs space-y-2 p-3 text-sm">
                <p>{intl.formatMessage({ id: "gateways.exposeComponents.oauthInfo.inbound" })}</p>
                <p>{intl.formatMessage({ id: "gateways.exposeComponents.oauthInfo.effect" })}</p>
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex items-start gap-3">
            <Switch
              id="oauth-toggle"
              checked={requireOAuth}
              onCheckedChange={setRequireOAuth}
              aria-label={intl.formatMessage({ id: "gateways.createServer.oauthLabel" })}
            />
            <Label
              htmlFor="oauth-toggle"
              className="cursor-pointer text-xsm font-normal text-muted-foreground"
            >
              {intl.formatMessage({ id: "gateways.createServer.oauthDescription" })}
            </Label>
          </div>
        </div>

        {createError && (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xsm text-destructive"
          >
            {createError}
          </p>
        )}

        <div className="flex items-center justify-end gap-3">
          {(!hasNoComponents || discoveryFailed) && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onCancel ?? handleSkip}
              disabled={isCreating}
            >
              {intl.formatMessage({
                id: onCancel ? "common.button.cancel" : "gateways.exposeComponents.skip",
              })}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            onClick={handleExposeComponents}
            disabled={isCreating || !settled}
          >
            {intl.formatMessage({
              id: isCreating
                ? "gateways.createServer.creating"
                : hasNoComponents
                  ? "gateways.createServer.continue"
                  : "gateways.exposeComponents.submit",
            })}
          </Button>
        </div>
      </div>
    </div>
  );
}
