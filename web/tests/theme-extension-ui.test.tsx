import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AuthFooter from "@/components/AuthFooter";
import ExtensionsSettings from "@/components/Settings/ExtensionsSettings";
import { useThemeAppIcons } from "@/hooks/useThemeAppIcons";
import { installExtensions, otherTheme, samplePlugin, sampleTheme } from "./helpers/extensions";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), toast: vi.fn(), error: vi.fn() }));

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string, values?: Record<string, string>) => (values?.name ? `${key}:${values.name}` : key),
  loadLocale: vi.fn(),
}));
vi.mock("@/components/LocalePicker", () => ({ LocalePickerButton: () => null }));
vi.mock("@/lib/toast", () => ({ toast: { add: mocks.toast }, showErrorToast: mocks.error }));
vi.mock("@/lib/extensions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/extensions")>()),
  uploadExtension: mocks.upload,
  removeExtension: mocks.remove,
}));

beforeEach(() => {
  localStorage.clear();
  installExtensions();
  for (const mock of Object.values(mocks)) mock.mockReset();
});

afterEach(() => {
  localStorage.clear();
  installExtensions();
});

describe("the sign-in page's theme buttons", () => {
  it("offers only the built-in themes without a theme extension", () => {
    render(<AuthFooter />);
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "setting.preference.theme-system-short",
      "setting.preference.theme-light",
      "setting.preference.theme-dark",
    ]);
  });

  it("adds a button for the extension's theme marked for the sign-in page", () => {
    installExtensions(sampleTheme);
    localStorage.setItem("memos-theme", "default");
    render(<AuthFooter />);
    const added = screen.getByRole("button", { name: "Sample (system)" });
    fireEvent.click(added);
    expect(localStorage.getItem("memos-theme")).toBe("sample-system");
    expect(document.documentElement).toHaveAttribute("data-theme", "sample-light");
    expect(added).toHaveAttribute("aria-pressed", "true");
  });

  it.each(["sample", "sample-dark", "sample-system"])("lights that button for %s", (theme) => {
    installExtensions(sampleTheme);
    localStorage.setItem("memos-theme", theme);
    render(<AuthFooter />);
    expect(screen.getByRole("button", { name: "Sample (system)" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the button as soon as the extension arrives", () => {
    render(<AuthFooter />);
    expect(screen.queryByRole("button", { name: "Sample (system)" })).toBeNull();
    act(() => installExtensions(sampleTheme));
    expect(screen.getByRole("button", { name: "Sample (system)" })).toBeInTheDocument();
  });
});

describe("a theme's app icons", () => {
  it("replace the tab icon while the theme is on, and give it back after", () => {
    document.head.innerHTML += '<link rel="icon" type="image/svg+xml" href="/logo.svg" />';
    const icon = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    installExtensions(sampleTheme);
    document.documentElement.setAttribute("data-theme", "sample-light");
    const { unmount } = renderHook(() => useThemeAppIcons("Notes"));
    expect(icon).toHaveAttribute("href", "/api/extensions/theme/files/rev1/app/favicon.png");
    expect(icon).not.toHaveAttribute("type");
    unmount();
    expect(icon).toHaveAttribute("href", "/logo.svg");
    expect(icon).toHaveAttribute("type", "image/svg+xml");
    icon?.remove();
  });

  it("leave the tab icon alone under another theme", () => {
    document.head.innerHTML += '<link rel="icon" href="/logo.svg" />';
    const icon = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    installExtensions(sampleTheme);
    document.documentElement.setAttribute("data-theme", "paper");
    renderHook(() => useThemeAppIcons("Notes"));
    expect(icon).toHaveAttribute("href", "/logo.svg");
    icon?.remove();
  });
});

describe("Settings → System → Extensions", () => {
  const slot = (kind: string) => document.querySelector(`[data-extension-slot="${kind}"]`) as HTMLElement;

  it("lists what is installed of each kind", () => {
    installExtensions(sampleTheme, otherTheme);
    render(<ExtensionsSettings />);
    expect(Array.from(slot("theme").querySelectorAll("[data-extension]")).map((row) => row.textContent)).toEqual([
      "Sample 1.0.0setting.extensions.updatesetting.extensions.remove",
      "Other 0.1.0setting.extensions.updatesetting.extensions.remove",
    ]);
    expect(slot("plugin").querySelector("[data-extension-installed]")).toHaveTextContent("setting.extensions.none");
    // Each kind has one button to upload, and each extension one to update it and one to remove it.
    expect(slot("plugin").querySelectorAll("button")).toHaveLength(1);
    expect(slot("theme").querySelectorAll("button")).toHaveLength(5);
  });

  it("uploads the chosen zip into the slot it was chosen for", async () => {
    mocks.upload.mockResolvedValue(undefined);
    render(<ExtensionsSettings />);
    const file = new File(["zip"], "paint.zip", { type: "application/zip" });
    fireEvent.change(slot("plugin").querySelector("input") as HTMLInputElement, { target: { files: [file] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith("plugin", file, undefined));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: "setting.extensions.installed:paint.zip", type: "success" }));
  });

  it("uploads a newer zip as an update of the one whose Update was pressed", async () => {
    mocks.upload.mockResolvedValue(undefined);
    installExtensions(sampleTheme, otherTheme);
    render(<ExtensionsSettings />);
    const file = new File(["zip"], "other-2.zip", { type: "application/zip" });
    fireEvent.click(screen.getByRole("button", { name: "setting.extensions.update: Other 0.1.0" }));
    fireEvent.change(slot("theme").querySelector("input") as HTMLInputElement, { target: { files: [file] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith("theme", file, "other"));
    // The Upload button after that is a plain upload again.
    fireEvent.click(slot("theme").querySelector("button") as HTMLButtonElement);
    fireEvent.change(slot("theme").querySelector("input") as HTMLInputElement, { target: { files: [file] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenLastCalledWith("theme", file, undefined));
  });

  it("says why the server refused a zip", async () => {
    mocks.upload.mockRejectedValue(new Error("the zip has no manifest.json at its top level"));
    render(<ExtensionsSettings />);
    fireEvent.change(slot("theme").querySelector("input") as HTMLInputElement, { target: { files: [new File(["x"], "x.zip")] } });
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("the zip has no manifest.json at its top level"));
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("removes the one theme asked for, by its id", async () => {
    mocks.remove.mockResolvedValue(undefined);
    installExtensions(sampleTheme, otherTheme);
    render(<ExtensionsSettings />);
    fireEvent.click(screen.getByRole("button", { name: "setting.extensions.remove: Other 0.1.0" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("theme", "other"));
  });

  it("removes an extension", async () => {
    mocks.remove.mockResolvedValue(undefined);
    installExtensions(samplePlugin);
    render(<ExtensionsSettings />);
    fireEvent.click(screen.getByRole("button", { name: "setting.extensions.remove: Sample Paint 2.0.0" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("plugin", "sample-paint"));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith({ title: "setting.extensions.removed:Sample Paint 2.0.0", type: "success" }),
    );
  });
});
