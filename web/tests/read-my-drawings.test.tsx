import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReadMyDrawings from "@/components/TextExtraction/ReadMyDrawings";

const mocks = vi.hoisted(() => ({
  status: { enabled: true, readDrawings: true },
  user: { name: "users/will" } as { name: string } | undefined,
  drawings: undefined as { older: boolean; pending: number } | undefined,
  asked: [] as boolean[],
  readOlder: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/utils/i18n", () => ({
  useTranslate: () => (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
}));
vi.mock("@/hooks/useTextExtractionQueries", () => ({
  useTextExtractionStatus: () => mocks.status,
  useDrawingsStatus: (enabled: boolean) => {
    mocks.asked.push(enabled);
    return { data: enabled ? mocks.drawings : undefined };
  },
  useReadOlderDrawings: () => ({ mutate: mocks.readOlder, isPending: false }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => mocks.user }));
vi.mock("@/lib/toast", () => ({ showErrorToast: mocks.toast }));

beforeEach(() => {
  mocks.status = { enabled: true, readDrawings: true };
  mocks.user = { name: "users/will" };
  mocks.drawings = { older: false, pending: 0 };
  mocks.asked = [];
  mocks.readOlder.mockReset();
  mocks.toast.mockReset();
});

describe("ReadMyDrawings", () => {
  it("is hidden, and asks nothing, unless drawings are read as they're saved", () => {
    mocks.status = { enabled: true, readDrawings: false };
    const { container } = render(<ReadMyDrawings />);
    expect(container).toBeEmptyDOMElement();
    expect(mocks.asked).toEqual([false]);
  });

  it("asks the server to read the older drawings", () => {
    render(<ReadMyDrawings />);
    expect(screen.getByRole("status")).toHaveTextContent("text-extraction.read-my-drawings-description");
    fireEvent.click(screen.getByRole("button", { name: "text-extraction.read-drawings-action" }));
    expect(mocks.readOlder).toHaveBeenCalledTimes(1);

    // The server couldn't take the request: its own words are shown.
    const [, options] = mocks.readOlder.mock.calls[0] as [undefined, { onError: (error: Error) => void }];
    options.onError(new Error("reading drawings is turned off"));
    expect(mocks.toast).toHaveBeenCalledWith("reading drawings is turned off");
  });

  it("shows how many drawings still wait, new ones included", () => {
    mocks.drawings = { older: false, pending: 2 };
    render(<ReadMyDrawings />);
    expect(screen.getByRole("status")).toHaveTextContent('text-extraction.drawings-pending {"count":2}');
    expect(screen.getByRole("button", { name: "text-extraction.read-drawings-action" })).toBeInTheDocument();
  });

  it("has nothing left to ask once the older drawings were asked for", () => {
    mocks.drawings = { older: true, pending: 3 };
    const { rerender } = render(<ReadMyDrawings />);
    expect(screen.getByRole("status")).toHaveTextContent('text-extraction.drawings-pending {"count":3}');
    expect(screen.queryByRole("button")).toBeNull();

    mocks.drawings = { older: true, pending: 0 };
    rerender(<ReadMyDrawings />);
    expect(screen.getByRole("status")).toHaveTextContent("text-extraction.drawings-done");
  });
});
