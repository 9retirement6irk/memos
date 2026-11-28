import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnMemoShare } from "@/lib/memoShares";

const mocks = vi.hoisted(() => ({
  query: { data: undefined as OwnMemoShare[] | undefined, isLoading: false, isError: false },
  revoke: vi.fn(),
  copy: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/utils/i18n", () => ({
  useTranslate: () => (key: string, values?: Record<string, string>) => (values ? `${key} ${Object.values(values).join(" ")}` : key),
}));
vi.mock("@/hooks/useMemoShareQueries", () => ({
  useOwnMemoShares: () => mocks.query,
  useDeleteMemoShare: () => ({ mutateAsync: mocks.revoke, isPending: false }),
}));
vi.mock("copy-to-clipboard", () => ({ default: mocks.copy }));
vi.mock("@/lib/toast", () => ({ showErrorToast: mocks.toast, toast: { add: vi.fn() } }));

const { default: ShareLinksSection } = await import("@/components/Settings/ShareLinksSection");

const share = (fields: Partial<OwnMemoShare>): OwnMemoShare => ({
  name: "memos/wish-list/shares/token-1",
  memo: "memos/wish-list",
  snippet: "Will's list:",
  memoArchived: false,
  createTime: "2026-11-28T16:00:00Z",
  ...fields,
});

const renderSection = () =>
  render(
    <MemoryRouter>
      <ShareLinksSection />
    </MemoryRouter>,
  );

describe("the Share links settings section", () => {
  beforeEach(() => {
    mocks.query = { data: [], isLoading: false, isError: false };
    for (const mock of [mocks.revoke, mocks.copy, mocks.toast]) mock.mockReset();
    mocks.revoke.mockResolvedValue("memos/wish-list");
    mocks.copy.mockReturnValue(true);
  });

  it("says so when there are none, and when they can't be loaded", () => {
    const { rerender } = renderSection();
    expect(screen.getByText("setting.share-links.empty")).toBeInTheDocument();
    mocks.query = { data: undefined, isLoading: false, isError: true };
    rerender(
      <MemoryRouter>
        <ShareLinksSection />
      </MemoryRouter>,
    );
    expect(screen.getByText("setting.share-links.load-failed")).toBeInTheDocument();
  });

  it("lists each link with its memo, its address and when it stops working", () => {
    mocks.query.data = [
      share({}),
      share({ name: "memos/recipe/shares/token-2", memo: "memos/recipe", snippet: "Soup", expireTime: "2999-01-02T00:00:00Z" }),
      share({ name: "memos/old/shares/token-3", memo: "memos/old", snippet: "", expireTime: "2020-01-02T00:00:00Z", memoArchived: true }),
    ];
    renderSection();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);

    expect(within(rows[0]).getByRole("link", { name: "Will's list:" })).toHaveAttribute("href", "/memos/wish-list");
    expect(within(rows[0]).getByText(`${window.location.origin}/memos/shares/token-1`)).toBeInTheDocument();
    expect(within(rows[0]).getByText("memo.share.never-expires")).toBeInTheDocument();

    expect(within(rows[1]).getByText(/memo\.share\.expires-on/)).toBeInTheDocument();

    // A memo with no text goes by its name; a dead link is struck through and says why.
    expect(within(rows[2]).getByRole("link", { name: "memos/old" })).toBeInTheDocument();
    expect(within(rows[2]).getByText(/setting\.share-links\.expired/)).toHaveTextContent("setting.share-links.memo-archived");
    expect(within(rows[2]).getByText(`${window.location.origin}/memos/shares/token-3`)).toHaveClass("line-through");
  });

  it("copies a link's address and revokes it", async () => {
    mocks.query.data = [share({})];
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: "memo.share.copy" }));
    expect(mocks.copy).toHaveBeenCalledWith(`${window.location.origin}/memos/shares/token-1`);

    fireEvent.click(screen.getByRole("button", { name: "memo.share.revoke" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith({ name: "memos/wish-list/shares/token-1", memoName: "memos/wish-list" }));
  });
});
