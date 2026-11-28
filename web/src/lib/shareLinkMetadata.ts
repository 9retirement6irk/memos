import { create } from "@bufbuild/protobuf";
import { ROUTES } from "@/router/routes";
import { type LinkMetadata, LinkMetadataSchema } from "@/types/proto/api/memo_service_pb";

/**
 * Link previews on a share link's page.
 *
 * A visitor who isn't signed in can't ask the server for a link's preview on a private instance,
 * since the server would fetch whatever address a stranger names. The share page asks the fork's
 * own route instead (server/api/share_link_metadata_handler.go), which takes the page's share
 * token and fetches only a link written in the memo that token shares.
 */

/** The share token of a share link's page, from its path (`/memos/shares/<token>`), or undefined on any other page. */
export const shareTokenFromPath = (pathname: string): string | undefined => {
  const prefix = `${ROUTES.SHARED_MEMO}/`;
  if (!pathname.startsWith(prefix)) return undefined;
  const token = pathname.slice(prefix.length).replace(/\/+$/, "");
  return token && !token.includes("/") ? token : undefined;
};

/** The preview of a link in the memo `token` shares. Rejects when the server has none to give. */
export const fetchShareLinkMetadata = async (token: string, url: string, signal?: AbortSignal): Promise<LinkMetadata> => {
  const response = await fetch(`/api/memo-shares/${encodeURIComponent(token)}/link-metadata?url=${encodeURIComponent(url)}`, {
    signal,
    credentials: "omit",
  });
  if (!response.ok) throw new Error(`No preview for this link (${response.status})`);
  const preview = (await response.json()) as Partial<Record<"url" | "title" | "description" | "image", unknown>>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return create(LinkMetadataSchema, {
    url: text(preview.url) || url,
    title: text(preview.title),
    description: text(preview.description),
    image: text(preview.image),
  });
};
