import { apiJSON } from "./journal/api";

/** One of the signed-in user's share links, with enough of its memo to tell which one it is. */
export interface OwnMemoShare {
  /** The share's resource name, `memos/{memo}/shares/{token}`, which revoking it takes. */
  name: string;
  /** The shared memo's resource name. */
  memo: string;
  /** The start of the memo's text. */
  snippet: string;
  /** The memo is archived, so the link shows nothing for now. */
  memoArchived: boolean;
  createTime: string;
  /** Absent for a link that never expires. */
  expireTime?: string;
}

/** Every share link the signed-in user has made, newest first (the fork's `GET /api/memo-shares`). */
export const listOwnMemoShares = async (): Promise<OwnMemoShare[]> =>
  (await apiJSON<{ shares: OwnMemoShare[] }>("/api/memo-shares")).shares ?? [];

/** The address a share link is opened at. */
export const ownMemoShareUrl = (share: Pick<OwnMemoShare, "name">): string =>
  `${window.location.origin}/memos/shares/${share.name.split("/").pop() ?? ""}`;
