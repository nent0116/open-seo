import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ONE_CLICK_INSTALLS } from "@/client/features/ai-mcp/agentInstalls";
import { getAgentSetupPrompt } from "@/client/features/ai-mcp/agentSetupPrompt";
import {
  AGENT_SETUP_DESCRIPTION,
  AGENT_SETUP_DOCS_URL,
} from "@/client/features/ai-mcp/AgentSetupPanel";
import { CreateProjectModal } from "@/client/features/projects/CreateProjectModal";
import { InviteTeammateModal } from "@/client/features/team/InviteTeammateModal";
import { Collapsible } from "@base-ui/react/collapsible";
import { CaretRightIcon } from "@phosphor-icons/react";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { hasOrgPermission } from "@/lib/org-permissions";
import { listMcpConnections } from "@/serverFunctions/mcp-connections";
import type { DashboardSetupStep } from "@/types/schemas/dashboard";
import { parseResearchTarget } from "@/shared/researchScope";
import { CopyButton } from "@/client/components/optic";

const projectPrompt = `OpenSEOを使って、以下のWebサイトごとに個別のプロジェクトを設定してください。最初に既存のプロジェクト一覧を確認し、一致するものがあれば再利用して重複を避けてください。各サイトに国と言語を設定し、不足している情報があれば質問してください。

この一覧を自分のWebサイトに置き換えてください：
- プロジェクト名 — Webサイト — 国 — 言語`;

export function DashboardSetupAction({
  step,
  projectId,
  domain,
  onComplete,
}: {
  step: DashboardSetupStep;
  projectId: string;
  domain: string | null;
  onComplete: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [showModal, setShowModal] = useState(false);
  const org = useQuery(organizationContextQueryOptions());
  // Research steps open the page with the user's input already applied, so
  // the research runs on arrival and completes the step.
  if (step === "competitor")
    return (
      <StepInputForm
        description="競合ドメインを調べ、上位表示されているトピックやリンク元サイトを確認します。"
        label="競合サイト"
        placeholder="competitor.com"
        submitLabel="競合を調査"
        validate={validateDomain}
        onSubmit={(value) => {
          onComplete();
          void navigate({
            to: "/p/$projectId/domain",
            params: { projectId },
            search: { domain: parseDomain(value) },
          });
        }}
      />
    );
  if (step === "keywords")
    return (
      <StepInputForm
        description="商品やサービスを表すキーワードを1つ入力すると、関連キーワードの検索ボリュームと難易度を確認できます。"
        label="起点キーワード"
        placeholder="例：ランニングシューズ"
        submitLabel="キーワード候補を探す"
        validate={(value) =>
          value.trim() ? undefined : "起点となるキーワードを入力してください"
        }
        onSubmit={(value) => {
          onComplete();
          void navigate({
            to: "/p/$projectId/keywords",
            params: { projectId },
            search: { q: value.trim() },
          });
        }}
      />
    );
  if (step === "audit")
    return (
      <StepInputForm
        description="サイトをクロールし、リンク切れ、タグの不足、検索エンジンが登録できないページを検出します。開始前にクロール規模を調整できます。"
        label="サイトURL"
        placeholder="https://example.com"
        defaultValue={domain ? `https://${domain}` : ""}
        submitLabel="監査を設定"
        validate={validateDomain}
        onSubmit={(value) => {
          onComplete();
          void navigate({
            to: "/p/$projectId/audit",
            params: { projectId },
            search: { url: value.trim() },
          });
        }}
      />
    );
  if (step === "mcp")
    return (
      <div className="o-dash-action">
        <p>{AGENT_SETUP_DESCRIPTION}</p>
        <div className="o-dash-action-row">
          <CopyButton
            variant="primary"
            value={getAgentSetupPrompt(
              typeof window === "undefined"
                ? "https://app.openseo.so"
                : window.location.origin,
            )}
            label="セットアップ用プロンプトをコピー"
            successMessage="セットアップ用プロンプトをコピーしました"
            onCopy={() =>
              captureClientEvent("onboarding:setup_prompt_copy", {
                source: "dashboard",
              })
            }
          />
          <a
            className="o-btn o-btn-quiet o-sm"
            href={AGENT_SETUP_DOCS_URL}
            target="_blank"
            rel="noreferrer"
          >
            手動セットアップ
          </a>
        </div>
      </div>
    );
  if (step === "skills") return <DashboardSkillsAction domain={domain} />;

  const canManage =
    org.data &&
    hasOrgPermission(
      org.data.role,
      step === "project" ? { project: ["create"] } : { invitation: ["create"] },
    );
  if (!canManage)
    return (
      <div className="o-dash-action">
        <p>
          {org.isPending
            ? "Checking workspace permissions…"
            : org.isError
              ? getStandardErrorMessage(org.error)
              : "Ask an organization owner or admin to help with this step."}
        </p>
      </div>
    );
  if (step === "project")
    return (
      <div className="o-dash-action">
        <p>
          サイトごとに調査、順位、連携情報をプロジェクトへ分けて管理できます。サイドバーのプロジェクト切替から、いつでも新しいプロジェクトを作成できます。
        </p>
        <div className="o-dash-action-row">
          <button
            type="button"
            className="o-btn o-btn-primary o-sm"
            onClick={() => setShowModal(true)}
          >
            別のプロジェクトを作成
          </button>
        </div>
        <Collapsible.Root className="o-dash-disclose o-dash-boxed">
          <Collapsible.Trigger className="o-dash-disclose-t">
            <CaretRightIcon className="o-chev" aria-hidden />
            複数サイトの一覧がある場合は、AIエージェントに設定を任せられます。
          </Collapsible.Trigger>
          <Collapsible.Panel className="o-dash-disclose-body">
            <p>
              <Link to="/ai" className="o-dash-inline-link">
                AIエージェントを連携
              </Link>
              し、サイト一覧と一緒にこのプロンプトを貼り付けてください。
            </p>
            <pre className="o-dash-prompt">{projectPrompt}</pre>
            <div className="o-dash-action-row">
              <CopyButton
                value={projectPrompt}
                label="プロジェクト作成用プロンプトをコピー"
                successMessage="プロジェクト作成用プロンプトをコピーしました"
              />
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
        {showModal && (
          <CreateProjectModal onClose={() => setShowModal(false)} />
        )}
      </div>
    );
  return (
    <div className="o-dash-action">
      <p>
        メンバーをワークスペースへ招待し、プロジェクト、調査、結果を共有できます。
      </p>
      <div className="o-dash-action-row">
        <button
          type="button"
          className="o-btn o-btn-primary o-sm"
          onClick={() => setShowModal(true)}
        >
          メンバーを招待
        </button>
      </div>
      {showModal && (
        <InviteTeammateModal
          onClose={() => setShowModal(false)}
          onInvited={() => {
            void queryClient.invalidateQueries({
              queryKey: ["organization-team"],
            });
            void queryClient.invalidateQueries({
              queryKey: ["dashboardActivation"],
            });
          }}
        />
      )}
    </div>
  );
}

function getSkillsSetupPrompt(domain: string | null) {
  const site = domain ? ` for ${domain}` : "";
  return `Check whether I have the OpenSEO skills set up in this agent. If not, walk me through installing them using https://openseo.so/docs/skills/setup. Then recommend the single most useful OpenSEO skill to try first${site} and show me how to run it.`;
}

function DashboardSkillsAction({ domain }: { domain: string | null }) {
  const connections = useQuery({
    queryKey: ["mcpConnections"],
    queryFn: () => listMcpConnections(),
    enabled: usesBetterAuthClient(),
  });
  const grants = connections.data ?? [];
  const chats = ONE_CLICK_INSTALLS.filter(({ agent }) =>
    grants.some((grant) => grant.webChat === agent),
  );
  const prompt = getSkillsSetupPrompt(domain);

  return (
    <div className="o-dash-action o-wide">
      <p>
        Skills guide your agent through complete SEO workflows and save results
        as reports.{" "}
        {chats.length > 0
          ? "Open a chat to check your skills setup and pick one to try."
          : "Paste this prompt into your agent to check your skills setup and pick one to try."}
      </p>
      <pre className="o-dash-prompt">{prompt}</pre>
      <div className="o-dash-action-row">
        {chats.map(({ agent, name, newChatUrl, Icon }) => (
          <a
            key={agent}
            className={
              chats.length === 1
                ? "o-btn o-btn-primary o-sm"
                : "o-btn o-btn-secondary o-sm"
            }
            href={newChatUrl(prompt)}
            target="_blank"
            rel="noreferrer"
            onClick={() =>
              captureClientEvent("dashboard:skills_open_in_agent_click", {
                agent,
              })
            }
          >
            <Icon aria-hidden />
            Open in {name}
          </a>
        ))}
        <CopyButton
          value={prompt}
          label="プロンプトをコピー"
          successMessage="Prompt copied"
          variant={chats.length === 0 ? "primary" : "secondary"}
          onCopy={() => captureClientEvent("dashboard:skills_prompt_copy")}
        />
        <Link
          to="/ai"
          search={{ tab: "skills" }}
          className="o-btn o-btn-quiet o-sm"
        >
          Browse skills
        </Link>
      </div>
    </div>
  );
}

function validateDomain(value: string) {
  const parsed = parseResearchTarget(value);
  return parsed.ok ? undefined : parsed.message;
}

function parseDomain(value: string) {
  const parsed = parseResearchTarget(value);
  return parsed.ok ? parsed.target.hostname : value.trim();
}

function StepInputForm({
  description,
  label,
  placeholder,
  defaultValue = "",
  submitLabel,
  validate,
  onSubmit,
}: {
  description: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
  submitLabel: string;
  validate: (value: string) => string | undefined;
  onSubmit: (value: string) => void;
}) {
  const form = useForm({
    defaultValues: { value: defaultValue },
    onSubmit: ({ value }) => onSubmit(value.value),
  });
  const id = `step-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <form
      className="o-dash-action"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <p>{description}</p>
      <form.Field
        name="value"
        validators={{
          // Stay quiet while the user is still typing; validate on submit, and
          // keep validating live after the first attempt.
          onChange: ({ value, fieldApi }) =>
            fieldApi.form.state.submissionAttempts > 0
              ? validate(value)
              : undefined,
        }}
      >
        {(field) => {
          const error = field.state.meta.errors.join(", ");
          return (
            <div className="o-dash-form">
              <label htmlFor={id} className="o-dash-label">
                {label}
              </label>
              <div className="o-dash-form-row">
                <div className="o-dash-form-field">
                  <span
                    className="o-field o-dash-input"
                    data-invalid={error ? "" : undefined}
                  >
                    <input
                      id={id}
                      type="text"
                      maxLength={255}
                      autoComplete="off"
                      placeholder={placeholder}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${id}-error` : undefined}
                    />
                  </span>
                  {error ? (
                    <p className="o-dash-field-error" id={`${id}-error`}>
                      {error}
                    </p>
                  ) : null}
                </div>
                <form.Subscribe selector={(state) => state.canSubmit}>
                  {(canSubmit) => (
                    <button
                      type="submit"
                      className="o-btn o-btn-primary"
                      disabled={!canSubmit}
                    >
                      {submitLabel}
                    </button>
                  )}
                </form.Subscribe>
              </div>
            </div>
          );
        }}
      </form.Field>
    </form>
  );
}
