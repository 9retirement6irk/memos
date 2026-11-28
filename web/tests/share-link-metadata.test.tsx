import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLinkMetadata } from "@/hooks/useMemoQueries";
import { shareTokenFromPath } from "@/lib/shareLinkMetadata";

const api = vi.hoisted(() => ({ getLinkMetadata: vi.fn() }));
vi.mock("@/connect", () => ({ memoServiceClient: api }));

const LINK = "https://shop.example.com/products/book-fair?ref=abc";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe("link previews on a share link's page", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    api.getLinkMetadata.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("knows a share link's page by its path", () => {
    expect(shareTokenFromPath("/memos/shares/share-token-1")).toBe("share-token-1");
    expect(shareTokenFromPath("/memos/shares/share-token-1/")).toBe("share-token-1");
    expect(shareTokenFromPath("/memos/abc")).toBeUndefined();
    expect(shareTokenFromPath("/memos/shares/")).toBeUndefined();
    expect(shareTokenFromPath("/memos/shares/a/b")).toBeUndefined();
  });

  it("asks with the page's share token, not the signed-in API", async () => {
    window.history.replaceState(null, "", "/memos/shares/share-token-1");
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ url: LINK, title: "Book Fair", description: "A perfume", image: "https://shop.example.com/bottle.png" }),
      ),
    );
    const { result } = renderHook(() => useLinkMetadata(` ${LINK} `), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toMatchObject({ url: LINK, title: "Book Fair", description: "A perfume" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/memo-shares/share-token-1/link-metadata?url=${encodeURIComponent(LINK)}`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "omit" });
    expect(api.getLinkMetadata).not.toHaveBeenCalled();
  });

  it("leaves the link plain when the server gives no preview", async () => {
    window.history.replaceState(null, "", "/memos/shares/share-token-1");
    fetchMock.mockResolvedValue(new Response("{}", { status: 400 }));
    const { result } = renderHook(() => useLinkMetadata(LINK), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks the usual way on any other page", async () => {
    window.history.replaceState(null, "", "/memos/abc");
    api.getLinkMetadata.mockResolvedValue({ url: LINK, title: "Book Fair", description: "", image: "" });
    const { result } = renderHook(() => useLinkMetadata(LINK), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.getLinkMetadata).toHaveBeenCalledWith({ url: LINK });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
