import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppFrame, { packedGridWidth } from "@/components/AppFrame";
import { installExtensions, sampleTheme } from "./helpers/extensions";

const mocks = vi.hoisted(() => ({
  user: { username: "demo" } as { username: string } | undefined,
  signOut: vi.fn(),
  title: "",
  fullWidth: false,
}));

vi.mock("@/hooks/useCurrentUser", () => ({ default: () => mocks.user }));
vi.mock("@/hooks/useSignOut", () => ({ useSignOut: () => mocks.signOut }));
vi.mock("@/contexts/InstanceContext", () => ({
  useInstance: () => ({ generalSetting: { customProfile: { title: mocks.title } } }),
}));
vi.mock("@/contexts/ViewContext", () => ({ useView: () => ({ maxColumns: 1 }) }));
// Full width is a choice for this device (Settings → Preferences), since upstream moved it there.
vi.mock("@/hooks/useDevicePreferences", () => ({ useDevicePreferences: () => ({ fullWidth: mocks.fullWidth }) }));
// The fork's sign-out reaches the offline outbox, which loads i18n, whose loader asks findNearestMatchedLanguage.
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key, findNearestMatchedLanguage: () => "en" }));

const setTheme = (appearance: string) => document.documentElement.setAttribute("data-theme", appearance);

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppFrame>
        <p>page</p>
      </AppFrame>
    </MemoryRouter>,
  );

describe("AppFrame", () => {
  beforeEach(() => {
    installExtensions(sampleTheme);
    setTheme("sample-light");
    mocks.user = { username: "demo" };
    mocks.title = "";
    mocks.fullWidth = false;
    mocks.signOut.mockClear();
  });

  it("adds nothing around the page under a built-in theme", () => {
    setTheme("dark");
    const { container } = renderAt("/");
    expect(container.innerHTML).toBe("<p>page</p>");
  });

  it("adds nothing under a theme whose manifest asks for no frame", () => {
    installExtensions({ ...sampleTheme, manifest: { ...sampleTheme.manifest, appFrame: false } });
    const { container } = renderAt("/");
    expect(container.innerHTML).toBe("<p>page</p>");
  });

  it("adds nothing once the theme extension is removed", () => {
    installExtensions();
    const { container } = renderAt("/");
    expect(container.innerHTML).toBe("<p>page</p>");
  });

  it("frames the page in a window named after the instance", () => {
    mocks.title = "Notes";
    const { container } = renderAt("/setting");
    const win = container.querySelector("[data-app-window]");
    expect(win).toHaveAttribute("data-page", "settings");
    expect(win?.querySelector("[data-app-window-title]")).toHaveTextContent("Notes");
    expect(screen.getByText("page")).toBeInTheDocument();
  });

  it("calls the window Memos when the instance has no title", () => {
    renderAt("/");
    expect(document.querySelector("[data-app-window-title]")).toHaveTextContent("Memos");
  });

  it("signs out from the close button", () => {
    renderAt("/");
    fireEvent.click(screen.getByRole("button", { name: "common.sign-out" }));
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });

  it("has no close button for visitors who aren't signed in", () => {
    mocks.user = undefined;
    renderAt("/explore");
    expect(screen.queryByRole("button", { name: "common.sign-out" })).toBeNull();
  });

  it("fills the page when Full width is on for this device", () => {
    mocks.fullWidth = true;
    const { container } = renderAt("/");
    expect(container.querySelector<HTMLElement>("[data-app-window]")?.style.maxWidth).toBe("none");
  });

  it("keeps its usual width otherwise", () => {
    const { container } = renderAt("/");
    expect(container.querySelector<HTMLElement>("[data-app-window]")?.style.maxWidth).toBe("");
  });

  it("leaves the map unframed", () => {
    const { container } = renderAt("/map");
    expect(container.querySelector("[data-app-window]")).toBeNull();
  });
});

describe("packedGridWidth", () => {
  it("packs as many 260px+ columns as fit, each at most 420px", () => {
    // 1000px fits 3 columns of 325px with two 12px gaps.
    expect(packedGridWidth(1000, 0)).toBe(3 * 325 + 2 * 12);
    // 2000px fits 7 columns; capped at 420px they need less than all of it.
    expect(packedGridWidth(2000, 0)).toBeLessThanOrEqual(2000);
  });

  it("stops at the column ceiling and caps each column at 420px", () => {
    expect(packedGridWidth(2000, 2)).toBe(2 * 420 + 12);
  });

  it("is a fixed point: the packed width packs to itself", () => {
    for (const available of [600, 913, 1280, 1777]) {
      const packed = packedGridWidth(available, 0);
      expect(packedGridWidth(packed, 0)).toBe(packed);
    }
  });
});
