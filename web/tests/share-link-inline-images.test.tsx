import { create } from "@bufbuild/protobuf";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MemoEditor } from "@/components/MemoEditor/MemoEditor";
import { withShareAttachmentLinks } from "@/hooks/useMemoShareQueries";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { MemoSchema } from "@/types/proto/api/memo_service_pb";

// A picture written into a memo's text is served from the memo's attachment. On a share link's
// page a visitor isn't signed in, so the picture loads only with the share token on its address.

const attachment = create(AttachmentSchema, { name: "attachments/abc123", filename: "ifish.png", type: "image/png" });
const memo = create(MemoSchema, {
  name: "memos/1",
  content: "- Hasbro iFish\n\n![image](/file/attachments/abc123/ifish.png)",
  attachments: [attachment],
});

vi.mock("@/hooks/useMemoQueries", () => ({
  useMemoByName: () => ({ data: memo }),
  useMemoRecord: () => memo,
  useUpdateMemo: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => undefined }));
vi.mock("@/hooks/useJournalQueries", () => ({ useJournalSettings: () => ({ settings: {} }) }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ userTagsSetting: undefined, userGeneralSetting: { theme: "default" } }),
}));
vi.mock("@/contexts/MemoFilterContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/contexts/MemoFilterContext")>()),
  useMemoFilterContext: () => ({ getFiltersByFactor: () => [], addFilter: vi.fn(), removeFilter: vi.fn() }),
}));
vi.mock("@/hooks/useDevicePreferences", () => ({ useDevicePreferences: () => ({ linkPreview: false, doubleClickEdit: false }) }));
vi.mock("@/contexts/MentionResolutionContext", () => ({ useResolvedMentionUsernames: () => new Set<string>() }));
vi.mock("@/hooks/useNavigateTo", () => ({ default: () => vi.fn() }));

const pictureSource = async (container: HTMLElement) => {
  await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
  return container.querySelector("img")?.getAttribute("src") ?? "";
};

it("loads a picture in the text with the share token on a share link's page", async () => {
  const shared = withShareAttachmentLinks([attachment], "share-token-1");
  const { container } = render(
    <MemoryRouter>
      <MemoEditor name="memos/1" attachments={shared} />
    </MemoryRouter>,
  );
  const source = await pictureSource(container);
  expect(source).toContain("/file/attachments/abc123/ifish.png");
  expect(source).toContain("share_token=share-token-1");
});

it("loads it from the stored memo's attachment anywhere else", async () => {
  const { container } = render(
    <MemoryRouter>
      <MemoEditor name="memos/1" />
    </MemoryRouter>,
  );
  const source = await pictureSource(container);
  expect(source).toContain("/file/attachments/abc123/ifish.png");
  expect(source).not.toContain("share_token");
});
