import type { ConnectError } from "@connectrpc/connect";
import { Button, Skeleton, Tooltip } from "@usememos/ui";
import copy from "copy-to-clipboard";
import { CheckIcon, CopyIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useDeleteMemoShare, useOwnMemoShares } from "@/hooks/useMemoShareQueries";
import { type OwnMemoShare, ownMemoShareUrl } from "@/lib/memoShares";
import { showErrorToast, toast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import SettingSection from "./SettingSection";

/** When a link stops working, in words: never, on a date, or already. */
const expiryText = (share: OwnMemoShare, t: ReturnType<typeof useTranslate>): { text: string; expired: boolean } => {
  if (!share.expireTime) return { text: t("memo.share.never-expires"), expired: false };
  const date = new Date(share.expireTime);
  if (date.getTime() <= Date.now()) return { text: t("setting.share-links.expired"), expired: true };
  return { text: t("memo.share.expires-on", { date: date.toLocaleDateString() }), expired: false };
};

const ShareLinkRow = ({ share }: { share: OwnMemoShare }) => {
  const t = useTranslate();
  const [copied, setCopied] = useState(false);
  const deleteShare = useDeleteMemoShare();
  const url = ownMemoShareUrl(share);
  const expiry = expiryText(share, t);
  const dead = expiry.expired || share.memoArchived;

  const handleCopy = async () => {
    if (!(await copy(url))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRevoke = async () => {
    try {
      await deleteShare.mutateAsync({ name: share.name, memoName: share.memo });
      toast.add({ title: t("memo.share.revoked"), type: "success" });
    } catch (error) {
      showErrorToast((error as ConnectError).message || t("memo.share.revoke-failed"));
    }
  };

  return (
    <li className="flex items-start justify-between gap-3 rounded-mu-md border border-mu-line p-3" data-share-link={share.name}>
      <div className="flex min-w-0 flex-col gap-1">
        {/* The memo it shares, by the start of its text; the link opens the memo itself. */}
        <Link to={`/${share.memo}`} className="truncate mu-label text-mu-text hover:underline" viewTransition>
          {share.snippet || share.memo}
        </Link>
        <span className={`truncate font-mono mu-caption text-mu-text-secondary ${dead ? "line-through" : ""}`}>{url}</span>
        <p className={`mu-caption ${expiry.expired ? "text-mu-danger" : "text-mu-text-secondary"}`}>
          {expiry.text}
          {share.memoArchived && ` · ${t("setting.share-links.memo-archived")}`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCopy}
                aria-label={t("memo.share.copy")}
                icon={copied ? <CheckIcon /> : <CopyIcon />}
              />
            }
          />
          <Tooltip.Popup>{t("memo.share.copy")}</Tooltip.Popup>
        </Tooltip.Root>
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Button
                variant="ghost"
                size="sm"
                onClick={handleRevoke}
                loading={deleteShare.isPending}
                aria-label={t("memo.share.revoke")}
                icon={<Trash2Icon />}
              />
            }
          />
          <Tooltip.Popup>{t("memo.share.revoke")}</Tooltip.Popup>
        </Tooltip.Root>
      </div>
    </li>
  );
};

/**
 * Every share link the signed-in user has made, across memos: which memo each one shows, when it
 * stops working, and a way to copy or revoke it. Stock Memos lists share links one memo at a time,
 * in that memo's share panel; this reads the fork's list (lib/memoShares). New links are still
 * made on a memo, from Share in its menu.
 */
const ShareLinksSection = () => {
  const t = useTranslate();
  const { data: shares, isLoading, isError } = useOwnMemoShares();

  return (
    <SettingSection title={t("setting.share-links.label")} description={t("setting.share-links.description")}>
      {isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label={t("editor.blocks.loading")}>
          <Skeleton height={64} />
          <Skeleton height={64} />
        </div>
      ) : isError ? (
        <p className="mu-body text-mu-danger">{t("setting.share-links.load-failed")}</p>
      ) : !shares || shares.length === 0 ? (
        <p className="mu-body text-mu-text-secondary">{t("setting.share-links.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={t("setting.share-links.label")}>
          {shares.map((share) => (
            <ShareLinkRow key={share.name} share={share} />
          ))}
        </ul>
      )}
    </SettingSection>
  );
};

export default ShareLinksSection;
