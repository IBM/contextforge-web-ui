import { useCallback, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { ChevronRight, Server } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { useQuery } from "@/hooks/useQuery";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { TagInput } from "@/components/ui/tag-input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  useCreateServerForm,
  type CreateServerFormInitialValues,
} from "@/hooks/useCreateServerForm";
import { useTeamScope } from "@/hooks/useTeams";
import { useTagSuggestions } from "@/hooks/useTagSuggestions";
import { MAX_TAGS } from "@/utils/tags";
import type { CreateServerDetails } from "@/components/gateways/types";
import type { Visibility, VirtualServersResponse } from "@/types/server";
import { TeamSelect } from "@/components/common/TeamSelect";
import { VisibilityInfoPopover } from "@/components/common/VisibilityInfoPopover";
import { STATUS_ICON } from "@/lib/status";

const EXISTING_SERVERS_PATH = "/v1/virtual-servers?limit=1000&include_inactive=true";

const visibilityOptions: Array<{
  value: Visibility;
  labelId: string;
}> = [
  {
    value: "public",
    labelId: "common.visibility.internal",
  },
  {
    value: "team",
    labelId: "common.visibility.team",
  },
  {
    value: "private",
    labelId: "common.visibility.private",
  },
];

export function CreateServerForm({
  initialValues,
  onCancel,
  onSuccess,
  title,
  description: formDescription,
  submitLabel,
  isSubmitting = false,
  submitError,
  nameError,
  checkNameInUse = false,
  children,
}: {
  initialValues?: CreateServerFormInitialValues;
  onCancel: () => void;
  onSuccess: (details: CreateServerDetails) => void;
  title?: string;
  description?: string;
  submitLabel?: string;
  isSubmitting?: boolean;
  submitError?: string | null;
  nameError?: string | null;
  /** Checks the name against the servers the caller already owns before submitting. */
  checkNameInUse?: boolean;
  children?: ReactNode;
}) {
  const intl = useIntl();
  const { user } = useAuth();
  const [dismissedNameError, setDismissedNameError] = useState<string | null>(null);
  const [nameInUse, setNameInUse] = useState(false);
  const { data: existingServers } = useQuery<VirtualServersResponse>(EXISTING_SERVERS_PATH, {
    enabled: checkNameInUse,
  });
  const [optionalOpen, setOptionalOpen] = useState(
    Boolean(initialValues?.tags?.length || initialValues?.description),
  );
  const {
    name,
    visibility,
    oauthEnabled,
    tags,
    description,
    teamId,
    errors,
    setName,
    setVisibility,
    setOAuthEnabled,
    setTags,
    setDescription,
    setTeamId,
    validateField,
    handleSubmit,
  } = useCreateServerForm(initialValues);
  const { teams, onTeamChange } = useTeamScope({
    visibility,
    teamId,
    onTeamIdChange: setTeamId,
    recordTeamId: initialValues?.teamId,
  });
  const tagSuggestions = useTagSuggestions();
  const resolvedTitle = title ?? intl.formatMessage({ id: "gateways.createServer.title" });
  const resolvedDescription =
    formDescription ?? intl.formatMessage({ id: "gateways.createServer.description" });
  const resolvedSubmitLabel =
    submitLabel ?? intl.formatMessage({ id: "gateways.createServer.continue" });
  const displayedSubmitError = submitError ?? errors.submit;
  const activeNameError = nameError && nameError !== dismissedNameError ? nameError : undefined;
  const displayedNameError =
    errors.name ??
    activeNameError ??
    (nameInUse ? intl.formatMessage({ id: "gateways.createServer.nameInUse" }) : undefined);

  // Mirrors the backend's uniqueness rule: name, owner and team together.
  const isNameInUse = useCallback(
    (candidate: string) => {
      if (!checkNameInUse) return false;
      const ownerEmail = user?.email;
      if (!ownerEmail) return false;
      const scopedTeamId = visibility === "team" && teamId ? teamId : null;
      return (existingServers?.servers ?? []).some(
        (server) =>
          server.name === candidate.trim() &&
          server.ownerEmail === ownerEmail &&
          (server.teamId ?? null) === scopedTeamId,
      );
    },
    [checkNameInUse, existingServers?.servers, teamId, user?.email, visibility],
  );

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    handleSubmit(event, (details) => {
      if (isNameInUse(details.name)) {
        setNameInUse(true);
        return;
      }
      onSuccess(details);
    });
  };

  return (
    <form className="rounded-xl border border-border bg-card p-6" onSubmit={onSubmit} noValidate>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-[#f554ff] text-black">
            <Server className="size-4" aria-hidden="true" />
          </span>
          <h1 className="text-base font-semibold leading-6 text-foreground">{resolvedTitle}</h1>
        </div>

        <p className="text-xsm text-muted-foreground">{resolvedDescription}</p>
      </div>

      {displayedSubmitError && (
        <div
          className="mt-6 flex gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xsm text-destructive"
          role="alert"
          aria-live="assertive"
        >
          <STATUS_ICON.error className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{displayedSubmitError}</p>
        </div>
      )}

      <div className="mt-6 grid gap-6">
        <fieldset className="space-y-2.5">
          <legend className="flex items-center gap-1.5 text-xsm font-medium text-foreground">
            {intl.formatMessage({ id: "gateways.createServer.visibility" })}
            <VisibilityInfoPopover />
          </legend>
          <div
            className="grid h-10 grid-cols-3 rounded-md bg-muted p-1"
            role="radiogroup"
            aria-label={intl.formatMessage({ id: "gateways.createServer.visibility" })}
          >
            {visibilityOptions.map((option) => {
              const selected = visibility === option.value;
              return (
                <div key={option.value} className="min-w-0">
                  <input
                    type="radio"
                    id={`server-visibility-${option.value}`}
                    name="visibility"
                    value={option.value}
                    checked={selected}
                    onChange={(event) => {
                      const nextVisibility = event.target.value as Visibility;
                      setVisibility(nextVisibility);
                      validateField("visibility", nextVisibility);
                    }}
                    className="sr-only peer"
                  />
                  <label
                    htmlFor={`server-visibility-${option.value}`}
                    className="flex h-full cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium text-muted-foreground transition hover:text-foreground peer-checked:bg-background peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background"
                  >
                    {intl.formatMessage({ id: option.labelId })}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>

        <Field
          id="server-name"
          required
          error={displayedNameError}
          label={intl.formatMessage({ id: "gateways.createServer.name" })}
          labelProps={{ className: "text-xsm" }}
        >
          {(controlProps) => (
            <Input
              {...controlProps}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setDismissedNameError(nameError ?? null);
                setNameInUse(false);
                if (errors.name) validateField("name", event.target.value);
              }}
              onBlur={(event) => {
                validateField("name", event.target.value);
                setNameInUse(isNameInUse(event.target.value));
              }}
              placeholder={intl.formatMessage({ id: "gateways.createServer.namePlaceholder" })}
              maxLength={100}
              className="shadow-none"
            />
          )}
        </Field>

        {visibility === "team" && (
          <TeamSelect
            id="server-team"
            teams={teams}
            value={teamId || undefined}
            onChange={(nextTeamId) => {
              onTeamChange(nextTeamId);
              if (errors.teamId) validateField("teamId", nextTeamId);
            }}
            error={errors.teamId}
          />
        )}

        <Field
          id="oauth-enabled"
          label={intl.formatMessage({ id: "gateways.createServer.oauthLabel" })}
          labelProps={{ className: "text-xsm" }}
        >
          {(controlProps) => (
            <div className="flex items-center gap-3">
              <Switch
                {...controlProps}
                checked={oauthEnabled}
                onCheckedChange={(checked) => {
                  setOAuthEnabled(checked);
                  validateField("oauthEnabled", checked);
                }}
                aria-describedby="oauth-enabled-description"
              />
              <p id="oauth-enabled-description" className="text-xsm text-muted-foreground">
                {intl.formatMessage({ id: "gateways.createServer.oauthDescription" })}
              </p>
            </div>
          )}
        </Field>

        <Button
          type="button"
          variant="ghost"
          onClick={() => setOptionalOpen((current) => !current)}
          className="flex h-10 w-full items-center justify-start gap-2 rounded-md border border-border px-3 text-left text-xsm font-medium text-muted-foreground hover:bg-transparent hover:text-muted-foreground aria-expanded:bg-transparent dark:hover:bg-transparent"
          aria-expanded={optionalOpen}
          aria-controls="optional-server-configuration"
        >
          <ChevronRight
            className={`size-3.5 transition-transform ${optionalOpen ? "rotate-90" : ""}`}
            aria-hidden="true"
          />
          {intl.formatMessage({ id: "gateways.createServer.optionalConfiguration" })}
        </Button>

        {optionalOpen && (
          <div id="optional-server-configuration" className="grid gap-6">
            <Field
              id="server-tags"
              error={errors.tags}
              label={intl.formatMessage({ id: "gateways.createServer.tags" })}
              labelProps={{ className: "text-xsm" }}
            >
              {(controlProps) => (
                <TagInput
                  {...controlProps}
                  value={tags}
                  onChange={(next) => {
                    setTags(next);
                    if (errors.tags) validateField("tags", next);
                  }}
                  suggestions={tagSuggestions}
                  maxTags={MAX_TAGS}
                  placeholder={intl.formatMessage({
                    id: "gateways.createServer.tagsPlaceholder",
                  })}
                />
              )}
            </Field>

            <Field
              id="server-description"
              error={errors.description}
              label={intl.formatMessage({ id: "gateways.createServer.descriptionLabel" })}
              labelProps={{ className: "sr-only" }}
            >
              {(controlProps) => (
                <Textarea
                  {...controlProps}
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value);
                    if (errors.description) validateField("description", event.target.value);
                  }}
                  onBlur={(event) => validateField("description", event.target.value)}
                  placeholder={intl.formatMessage({
                    id: "gateways.createServer.descriptionPlaceholder",
                  })}
                  maxLength={500}
                  className="min-h-15 px-3 py-2 shadow-none focus-visible:ring-1 focus-visible:ring-offset-0"
                />
              )}
            </Field>
          </div>
        )}
      </div>

      {children && <div className="mt-6">{children}</div>}

      <div className="mt-6 flex items-center justify-end gap-3">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="text-xs">
          {intl.formatMessage({ id: "common.button.cancel" })}
        </Button>
        <Button type="submit" size="sm" disabled={isSubmitting} className="text-xs">
          {resolvedSubmitLabel}
        </Button>
      </div>
    </form>
  );
}
