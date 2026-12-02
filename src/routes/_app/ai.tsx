import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { everyAppAccountQueryOptions } from "@/client/features/every-app/everyAppAccountQueries";
import { z } from "zod";
import { ArrowUpRightIcon } from "@phosphor-icons/react";
import { getClientAuthMode } from "@/lib/auth-mode";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  agentUpdatePrompt,
  getAgentSetupPrompt,
} from "@/client/features/ai-mcp/agentSetupPrompt";
import { AgentList } from "@/client/features/ai-mcp/AgentList";
import { CopyButton } from "@/client/components/optic";
import {
  NavSeg,
  navLinkActive,
  Note,
  Row,
  Section,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { pageHead } from "@/client/lib/pageHead";

const DOCS_URL = "https://openseo.so/docs/agent-setup";

const COACH_DOCS_URL = "https://openseo.so/docs/skills/seo-coach";
const SKILLS = [
  ["seo-coach", "現在の状況を整理し、次に取り組む施策を提案します。"],
  [
    "seo-project-setup",
    "目標、競合、重要ページを共有コンテキストとして保存します。",
  ],
  [
    "seo-audit",
    "今週取り組む施策を1つに絞った、1ページのサイト監査を作成します。",
  ],
  [
    "ai-visibility-audit",
    "AIの回答に引用されるための優先的な改善点を見つけます。",
  ],
  [
    "ai-prompt-research",
    "市場についてChatGPTで尋ねられる内容と、引用されるサイトを調べます。",
  ],
  ["keyword-research", "いくつかのテーマからキーワード機会を見つけます。"],
  [
    "keyword-clustering",
    "キーワードを検索意図ごとに分類し、対応するページを整理します。",
  ],
  ["competitive-landscape", "市場で優位な競合と、その理由を整理します。"],
  [
    "competitor-analysis",
    "競合1社のキーワード、コンテンツ、被リンクを分析します。",
  ],
  ["link-prospecting", "被リンク候補を見つけ、依頼文の下書きを作成します。"],
  [
    "local-seo",
    "GoogleビジネスプロフィールとGoogleマップでの露出を監査します。",
  ],
  ["seo-report", "上記の結果をレポートページへ保存します。"],
];

const aiSearchSchema = z.object({
  // Active tab. Omitted for the default "setup" tab.
  tab: z.enum(["skills"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/ai")({
  head: () => pageHead("AIエージェント設定"),
  validateSearch: aiSearchSchema,
  component: AiPage,
});

const everyApp = getClientAuthMode() === "everyapp";

function AiPage() {
  const { tab = "setup" } = Route.useSearch();

  return (
    <WorkspacePage
      title="AIエージェント設定"
      description="OpenSEOは、普段お使いのAIエージェントから利用すると最大限に活用できます。一度設定すれば、あとは自由に依頼できます。"
      nav={
        <NavSeg label="Agent setup sections">
          <Link
            to="/ai"
            search={{}}
            replace
            activeOptions={{ exact: true, includeSearch: true }}
            activeProps={navLinkActive}
          >
            AIエージェントを設定
          </Link>
          <Link
            to="/ai"
            search={{ tab: "skills" }}
            replace
            activeOptions={{ exact: true, includeSearch: true }}
            activeProps={navLinkActive}
          >
            スキル
          </Link>
        </NavSeg>
      }
    >
      {tab === "skills" ? (
        <SkillsList />
      ) : everyApp ? (
        <EveryAppAgentSetup />
      ) : (
        <AgentSetup />
      )}
    </WorkspacePage>
  );
}

function CoachTip() {
  return (
    <p className="o-ws-foot-note">
      連携後、AIエージェントに次のスキルを使うよう依頼できます：{" "}
      <a
        href={COACH_DOCS_URL}
        target="_blank"
        rel="noreferrer"
        className="o-ws-link"
      >
        SEOコーチ
      </a>{" "}
      。次に取り組む施策の選定を支援します。
    </p>
  );
}

function AgentSetup() {
  const origin = window.location.origin;
  const mcpUrl = `${origin}/mcp`;
  const prompt = getAgentSetupPrompt(origin);
  return (
    <>
      <Section
        title="Connect your agent"
        description="Paste the setup prompt into your agent to connect OpenSEO and install its SEO skills. It will guide you through any manual steps."
        footer={<CoachTip />}
      >
        <div className="o-ws-agent-setup">
          <AgentList />
          <div className="o-ws-agent-actions">
            <CopyButton
              variant="primary"
              size="lg"
              value={prompt}
              label="セットアップ用プロンプトをコピー"
              successMessage="セットアップ用プロンプトをコピーしました"
              onCopy={() => captureClientEvent("mcp:setup_prompt_copy")}
            />
            <a
              href={`${DOCS_URL}#set-up-your-agent`}
              target="_blank"
              rel="noreferrer"
              className="o-btn o-btn-quiet"
            >
              セットアップ手順
              <ArrowUpRightIcon aria-hidden />
            </a>
          </div>
        </div>
      </Section>

      <Section
        title="Update your skills"
        description="Already connected? Paste the update prompt into your agent to get the latest OpenSEO skills while preserving your connection settings and personal edits."
      >
        <div className="o-ws-agent-actions o-ws-agent-update">
          <CopyButton
            size="md"
            value={agentUpdatePrompt}
            label="更新用プロンプトをコピー"
            successMessage="更新用プロンプトをコピーしました"
            onCopy={() => captureClientEvent("mcp:update_prompt_copy")}
          />
          <a
            href={`${DOCS_URL}#update-your-skills`}
            target="_blank"
            rel="noreferrer"
            className="o-btn o-btn-quiet"
          >
            更新手順
            <ArrowUpRightIcon aria-hidden />
          </a>
        </div>
      </Section>

      <Section title="Connection details">
        <Row label="MCP server URL">
          <div className="o-ws-url">
            <code>{mcpUrl}</code>
            <CopyButton
              value={mcpUrl}
              successMessage="MCP URLをコピーしました"
              label="Copy MCP URL"
              variant="quiet"
              iconOnly
              onCopy={() => captureClientEvent("mcp:setup_url_copy")}
            />
          </div>
        </Row>
        {getClientAuthMode() === "cloudflare_access" ? (
          <div className="o-ws-row-note">
            <Note>
              This instance is behind Cloudflare Access, so MCP clients connect
              through Managed OAuth on your Access application. If a client gets
              a login page instead of connecting, check that Managed OAuth is
              on.{" "}
              <a
                href="https://github.com/every-app/open-seo/blob/main/docs/SELF_HOSTING_CLOUDFLARE_OPERATIONS.md#through-cloudflare-access"
                target="_blank"
                rel="noreferrer"
              >
                セットアップガイド
              </a>
            </Note>
          </div>
        ) : null}
      </Section>
    </>
  );
}

function SkillsList() {
  return (
    <Section
      title="Skills"
      count={SKILLS.length}
      description={
        <>
          {everyApp ? (
            <>
              Install them with <code>npx skills add every-app/open-seo</code>.
            </>
          ) : (
            "The setup prompt installs these."
          )}{" "}
          Run one by name when you want a full report instead of a quick answer.
        </>
      }
      flush
    >
      <ul className="o-ws-skills">
        {SKILLS.map(([name, blurb]) => (
          <li key={name}>
            <a
              href={`https://openseo.so/docs/skills/${name}`}
              target="_blank"
              rel="noreferrer"
            >
              <code>/{name}</code>
              <span>{blurb}</span>
              <ArrowUpRightIcon aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const EVERY_APP_SKILLS_COMMAND = "npx skills add every-app/open-seo";

/**
 * Behind Every App the agent connects to the gateway's MCP address, which
 * covers every app on it; OpenSEO serves no MCP of its own here. The skills
 * install on their own.
 */
function EveryAppAgentSetup() {
  const gatewayUrl = useQuery(everyAppAccountQueryOptions()).data?.gatewayUrl;
  return (
    <>
      <Section
        title="Connect your agent to Every App"
        description="Every App has one address for your agent, and it covers OpenSEO and your other apps. Connect it once."
      >
        {gatewayUrl ? (
          <Row label="MCP server URL">
            <div className="o-ws-url">
              <code>{gatewayUrl}/mcp</code>
              <CopyButton
                value={`${gatewayUrl}/mcp`}
                successMessage="MCP URLをコピーしました"
                label="Copy MCP URL"
                variant="quiet"
                iconOnly
              />
            </div>
          </Row>
        ) : null}
      </Section>

      <Section
        title="Install the SEO skills"
        description="Run this in a terminal to add OpenSEO's skills to your agent. They use OpenSEO through your Every App connection."
        footer={<CoachTip />}
      >
        <Row label="Command">
          <div className="o-ws-url">
            <code>{EVERY_APP_SKILLS_COMMAND}</code>
            <CopyButton
              value={EVERY_APP_SKILLS_COMMAND}
              successMessage="コマンドをコピーしました"
              label="コマンドをコピー"
              variant="quiet"
              iconOnly
            />
          </div>
        </Row>
      </Section>
    </>
  );
}
