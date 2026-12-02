import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, GlassDialog } from "@/client/components/optic";
import {
  ProjectAccessPicker,
  projectAccessSchema,
} from "@/client/features/team/ProjectAccessPicker";
import { getErrorCode } from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import { isHostedClientAuthMode, usesBetterAuthClient } from "@/lib/auth-mode";
import { sendTeamInvitation } from "@/serverFunctions/organization";
import { copyText } from "@/client/lib/clipboard";

const inviteSchema = z.object({
  email: z.string().trim().email("有効なメールアドレスを入力してください。"),
  projectIds: projectAccessSchema,
});

export function inviteErrorMessage(error: Error) {
  const code = getErrorCode(error);
  if (code === "RATE_LIMITED") {
    return "本日の招待上限に達しました。明日もう一度お試しください。";
  }
  if (code === "UPSTREAM_UNAVAILABLE") {
    return "招待は保存されましたが、メールを送信できませんでした。時間をおいて「再送信」をお試しください。";
  }
  return "招待を送信できませんでした。";
}

// Without an email transport (the standalone Docker edition) the server hands
// back the invitation link for the inviter to pass on; with one, it was sent.
export function announceInvitation(
  result: { invitationId: string; inviteUrl?: string },
  sentMessage: string,
) {
  if (!result.inviteUrl) {
    toast.success(sentMessage);
    return;
  }
  const inviteUrl = result.inviteUrl;
  void copyText(inviteUrl).then(
    () => toast.success("Invitation link copied"),
    () =>
      toast.success("Invitation link", {
        description: inviteUrl,
        duration: 20000,
      }),
  );
}

export function InviteTeammateModal({
  onClose,
  onInvited,
}: {
  onClose: () => void;
  onInvited: () => void;
}) {
  // Server function (not authClient.inviteMember): it enforces the daily send
  // limits and fails visibly when the invite email doesn't send.
  const inviteMutation = useMutation({
    mutationFn: (data: { email: string; projectIds: string[] | null }) =>
      sendTeamInvitation({ data }),
    onSuccess: (result) => {
      captureClientEvent("team:invitation_send");
      announceInvitation(result, "招待を送信しました");
      onInvited();
      onClose();
    },
    onError: (error: Error) => {
      if (getErrorCode(error) === "CONFLICT") {
        form.setErrorMap({
          onSubmit: {
            fields: { email: "このメールアドレスはすでにメンバーです。" },
          },
        });
      } else {
        toast.error(inviteErrorMessage(error));
      }
      // An email-send failure still creates the pending row — show it.
      onInvited();
    },
  });

  const sharesLink = usesBetterAuthClient() && !isHostedClientAuthMode();

  const form = useAppForm({
    defaultValues: { email: "", projectIds: null as string[] | null },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: inviteSchema },
    onSubmit: ({ value }) =>
      inviteMutation.mutateAsync({
        email: value.email.trim(),
        projectIds: value.projectIds,
      }),
  });

  return (
    <GlassDialog
      title="メンバーを招待"
      description={
        sharesLink ? "You'll get a link to share with them." : undefined
      }
      busy={inviteMutation.isPending}
      onClose={onClose}
    >
      <form.AppForm>
        <form.Form>
          <div className="o-ws-fields">
            <form.AppField name="email">
              {(field) => (
                <field.TextField
                  label="メールアドレス"
                  type="email"
                  placeholder="teammate@company.com"
                  required
                  autoFocus
                />
              )}
            </form.AppField>
            <form.Field name="projectIds">
              {(field) => (
                <ProjectAccessPicker
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
          </div>
          <div className="o-dialog-actions">
            <Btn
              variant="quiet"
              onClick={onClose}
              disabled={inviteMutation.isPending}
            >
              キャンセル
            </Btn>
            <form.Subscribe
              selector={(state) => [
                state.values.projectIds?.length === 0,
                state.isSubmitting,
              ]}
            >
              {([noProjectsPicked, isSubmitting]) => (
                <Btn
                  type="submit"
                  variant="primary"
                  disabled={noProjectsPicked}
                  pending={isSubmitting}
                >
                  招待を送信
                </Btn>
              )}
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
    </GlassDialog>
  );
}
