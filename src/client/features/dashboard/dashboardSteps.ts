import {
  TerminalWindowIcon,
  ClipboardTextIcon,
  FolderPlusIcon,
  GlobeIcon,
  LightbulbIcon,
  SparkleIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import type { DashboardActivation } from "@/server/features/dashboard/services/DashboardService";
import type { DashboardSetupStep } from "@/types/schemas/dashboard";

export const setupSteps: {
  id: DashboardSetupStep;
  label: string;
  detail: string;
  icon: typeof GlobeIcon;
  skipLabel: string;
}[] = [
  {
    id: "competitor",
    label: "競合を調査",
    detail: "参考にすべきトピックやリンクを見つけます。",
    icon: GlobeIcon,
    skipLabel: "今はスキップ",
  },
  {
    id: "keywords",
    label: "キーワード候補を探す",
    detail: "1つのキーワードから、実際に検索されている語句を調べます。",
    icon: LightbulbIcon,
    skipLabel: "今はスキップ",
  },
  {
    id: "audit",
    label: "サイトを監査",
    detail:
      "リンク切れ、タグ不足、インデックス登録の問題をクロールで検出します。",
    icon: ClipboardTextIcon,
    skipLabel: "今はスキップ",
  },
  {
    id: "mcp",
    label: "AIエージェントを連携",
    detail: "Claudeなど、普段お使いのAIエージェントからOpenSEOを利用します。",
    icon: TerminalWindowIcon,
    skipLabel: "今はスキップ",
  },
  {
    id: "skills",
    label: "Try OpenSEO skills",
    detail: "Give your agent repeatable SEO workflows.",
    icon: SparkleIcon,
    skipLabel: "閉じる",
  },
  {
    id: "team",
    label: "メンバーを招待",
    detail: "共同作業するメンバーを招待します。ひとりのままでも利用できます。",
    icon: UsersIcon,
    skipLabel: "スキップ",
  },
  {
    id: "project",
    label: "複数のサイトを運用していますか？",
    detail:
      "別のプロジェクトを作成するか、AIエージェントにサイト一覧を設定してもらいます。",
    icon: FolderPlusIcon,
    skipLabel: "I only need one project",
  },
];

export function isAgentConnected(activation: DashboardActivation) {
  return (
    activation.mcp.authorizedAt !== null ||
    activation.mcp.firstToolCallAt !== null
  );
}

export function getVisibleSteps(
  activation: DashboardActivation,
  includeTeam: boolean,
) {
  return setupSteps.filter((step) => {
    if (step.id === "team") return includeTeam;
    if (step.id === "skills") return isAgentConnected(activation);
    return true;
  });
}

export function getStepStatus(
  activation: DashboardActivation,
  step: DashboardSetupStep,
): "done" | "skipped" | "todo" {
  const completed: Record<DashboardSetupStep, boolean> = {
    competitor: activation.competitorResearchedAt !== null,
    keywords: activation.keywordsResearchedAt !== null,
    audit: activation.hasAudit,
    mcp: isAgentConnected(activation),
    skills: activation.hasSkillReport,
    team: activation.hasTeammate,
    project: activation.hasMultipleProjects,
  };
  if (completed[step]) return "done";
  if (!activation.dismissedSteps.includes(step)) return "todo";
  return completeWhenSkipped.has(step) ? "done" : "skipped";
}

// Skipping these marks them complete, so they never wait in "saved for later".
const completeWhenSkipped = new Set<DashboardSetupStep>([
  "skills",
  "team",
  "project",
]);
