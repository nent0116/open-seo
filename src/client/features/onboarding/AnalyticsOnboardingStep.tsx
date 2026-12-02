import { useMutation } from "@tanstack/react-query";
import { ArrowRightIcon } from "@phosphor-icons/react";
import * as React from "react";
import { toast } from "sonner";
import { Btn, Switch } from "@/client/components/optic";
import {
  updatePrivacyChoices,
  usePrivacyChoices,
} from "@/client/components/PrivacyChoices";
import { WizardFooter } from "@/client/features/onboarding/WizardFooter";
import { useSession } from "@/lib/auth-client";
import { setProductUpdatesOptIn } from "@/serverFunctions/product-updates";
import type { PrivacyChoices } from "@/shared/privacy-choices";
import { PRIVACY_URL } from "@/shared/terms";

/** Onboarding step for usage analytics and product-update emails. Each switch
 *  starts from the current choice, which is the region default until the user
 *  picks. Continue saves both. */
export function AnalyticsOnboardingStep({
  onBack,
  onNext,
}: {
  onBack: () => void;
  onNext: () => void;
}) {
  const choices = usePrivacyChoices();
  const { data: session, refetch } = useSession();
  // Unset until the user flips a switch.
  const [analytics, setAnalytics] = React.useState<boolean>();
  const [productUpdates, setProductUpdates] = React.useState<boolean>();

  const save = useMutation({
    // The email choice is only sent when the switch was flipped: signup
    // already applied the region default.
    mutationFn: async (next: {
      privacy: PrivacyChoices;
      productUpdates: boolean | undefined;
    }) => {
      await Promise.all([
        updatePrivacyChoices(next.privacy, true),
        next.productUpdates === undefined
          ? null
          : setProductUpdatesOptIn({ data: { optIn: next.productUpdates } }),
      ]);
      // The session is served from a signed cookie cache, so bypass it for
      // Settings to show the saved email choice.
      await refetch({ query: { disableCookieCache: true } });
    },
    // A failed email sync shouldn't trap anyone in onboarding.
    onError: () =>
      toast.error(
        "メール配信の設定を保存できませんでした。「設定」から変更できます。",
      ),
    onSettled: onNext,
  });

  if (!choices) return null;
  const analyticsOn = analytics ?? choices.analytics;
  const productUpdatesOn =
    productUpdates ?? session?.user.productUpdatesOptIn === true;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="o-ob-title">OpenSEOの改善に協力する</h1>
        <p className="o-ob-lede">
          設定はいつでも変更できます。詳しくは以下をご確認ください：{" "}
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
            プライバシーポリシー
          </a>
          .
        </p>
      </div>
      <div className="o-ob-setting">
        <div>
          <p className="o-ob-setting-label">利用状況データ</p>
          <p className="o-ob-setting-desc">
            OpenSEOの改善のため、利用状況データとセッションリプレイを共有します。
          </p>
        </div>
        <Switch
          checked={analyticsOn}
          onCheckedChange={setAnalytics}
          aria-label="利用状況データを共有"
        />
      </div>
      <div className="o-ob-setting">
        <div>
          <p className="o-ob-setting-label">製品アップデート</p>
          <p className="o-ob-setting-desc">
            新機能や活用のヒントを不定期にメールでお届けします。いつでも配信を停止できます。
          </p>
        </div>
        <Switch
          checked={productUpdatesOn}
          onCheckedChange={setProductUpdates}
          aria-label="製品アップデートのメールを受け取る"
        />
      </div>
      <WizardFooter
        onBack={onBack}
        continueAction={
          <Btn
            variant="primary"
            pending={save.isPending}
            onClick={() =>
              save.mutate({
                privacy: { ...choices, analytics: analyticsOn },
                productUpdates,
              })
            }
          >
            続ける
            <ArrowRightIcon aria-hidden />
          </Btn>
        }
      />
    </div>
  );
}
