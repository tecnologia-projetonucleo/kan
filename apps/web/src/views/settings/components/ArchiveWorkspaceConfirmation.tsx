import { useRouter } from "next/navigation";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

import Button from "~/components/Button";
import { useModal } from "~/providers/modal";
import { usePopup } from "~/providers/popup";
import { useWorkspace } from "~/providers/workspace";
import { api } from "~/utils/api";

/** Hides the workspace from every member's list; the data is kept. */
export function ArchiveWorkspaceConfirmation() {
  const { closeModal } = useModal();
  const { workspace, switchWorkspace, availableWorkspaces } = useWorkspace();
  const { showPopup } = usePopup();
  const router = useRouter();
  const utils = api.useUtils();

  const archiveWorkspace = api.workspace.setArchived.useMutation({
    onSuccess: async () => {
      closeModal();
      showPopup({
        header: t`Workspace archived`,
        message: t`The workspace no longer appears for its members.`,
        icon: "success",
      });

      await utils.workspace.all.refetch();

      const others = availableWorkspaces.filter(
        (ws) => ws.publicId !== workspace.publicId,
      );
      if (others[0]) switchWorkspace(others[0]);
      else router.push("/");
    },
    onError: () => {
      closeModal();
      showPopup({
        header: t`Error archiving workspace`,
        message: t`Please try again later, or contact customer support.`,
        icon: "error",
      });
    },
  });

  return (
    <div className="p-5">
      <div className="flex w-full flex-col justify-between pb-4">
        <h2 className="text-md pb-4 font-medium text-neutral-900 dark:text-dark-1000">
          <Trans>Archive the workspace {workspace.name}?</Trans>
        </h2>
        <p className="text-sm text-light-900 dark:text-dark-900">
          {t`It disappears for every member, including you. Boards, cards and comments are kept and the workspace can be restored later.`}
        </p>
      </div>
      <div className="mt-5 flex justify-end space-x-2 sm:mt-6">
        <Button variant="secondary" onClick={() => closeModal()}>
          {t`Cancel`}
        </Button>
        <Button
          onClick={() =>
            archiveWorkspace.mutate({
              workspacePublicId: workspace.publicId,
              archived: true,
            })
          }
          isLoading={archiveWorkspace.isPending}
        >
          {t`Archive workspace`}
        </Button>
      </div>
    </div>
  );
}
