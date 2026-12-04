import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import ConnectionsSection from "@/components/Settings/ConnectionsSection";
import { connectionHash, parseSettingHash } from "@/components/Settings/connections";
import { isSettingSectionKey, SETTINGS_SECTIONS } from "@/components/Settings/settingSections";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
vi.mock("@/components/Settings/ImmichSection", () => ({ default: () => <p>immich settings</p> }));
vi.mock("@/components/Settings/DawarichSection", () => ({ default: () => <p>dawarich settings</p> }));
vi.mock("@/components/Settings/MealieSection", () => ({ default: () => <p>mealie settings</p> }));
vi.mock("@/components/Settings/HomeAssistantSection", () => ({ default: () => <p>home assistant settings</p> }));

const Where = () => <output>{useLocation().hash}</output>;

const renderAt = (hash: string) =>
  render(
    <MemoryRouter initialEntries={[`/setting${hash}`]}>
      <ConnectionsSection />
      <Where />
    </MemoryRouter>,
  );

describe("settings addresses", () => {
  it("name a section, and a connection's tab after a slash", () => {
    expect(parseSettingHash("journal")).toEqual({ section: "journal" });
    expect(parseSettingHash("")).toEqual({ section: "" });
    expect(parseSettingHash("connections")).toEqual({ section: "connections", connection: "immich" });
    expect(parseSettingHash("connections/home-assistant")).toEqual({ section: "connections", connection: "home-assistant" });
    expect(parseSettingHash("connections/nonsense")).toEqual({ section: "connections", connection: "immich" });
    expect(connectionHash("mealie")).toBe("connections/mealie");
  });

  it("still open Immich, Dawarich and Mealie from the addresses they had as sections", () => {
    expect(parseSettingHash("immich")).toEqual({ section: "connections", connection: "immich" });
    expect(parseSettingHash("dawarich")).toEqual({ section: "connections", connection: "dawarich" });
    expect(parseSettingHash("mealie")).toEqual({ section: "connections", connection: "mealie" });
  });

  it("list Connections once, in place of the three sections it holds", () => {
    const keys = SETTINGS_SECTIONS.map((section) => section.key as string);
    expect(keys.filter((key) => key === "connections")).toHaveLength(1);
    expect(keys.indexOf("connections")).toBe(keys.indexOf("journal") - 1);
    for (const old of ["immich", "dawarich", "mealie"]) {
      expect(keys).not.toContain(old);
      expect(isSettingSectionKey(old)).toBe(false);
    }
    expect(SETTINGS_SECTIONS.find((section) => section.key === "connections")).toMatchObject({ scope: "basic" });
  });
});

describe("ConnectionsSection", () => {
  it("has a tab for each connection and opens the first", () => {
    renderAt("#connections");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "setting.immich.label",
      "setting.dawarich.label",
      "setting.mealie.label",
      "setting.home-assistant.label",
    ]);
    expect(screen.getByRole("tab", { name: "setting.immich.label" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("immich settings")).toBeInTheDocument();
    expect(screen.queryByText("mealie settings")).not.toBeInTheDocument();
  });

  it("opens the tab its address names, old addresses included", () => {
    const { unmount } = renderAt("#connections/home-assistant");
    expect(screen.getByRole("tab", { name: "setting.home-assistant.label" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("home assistant settings")).toBeInTheDocument();
    unmount();

    renderAt("#mealie");
    expect(screen.getByRole("tab", { name: "setting.mealie.label" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("mealie settings")).toBeInTheDocument();
  });

  it("puts the chosen tab in the address", () => {
    renderAt("#connections");
    fireEvent.click(screen.getByRole("tab", { name: "setting.dawarich.label" }));
    expect(screen.getByRole("status")).toHaveTextContent("#connections/dawarich");
    expect(screen.getByText("dawarich settings")).toBeInTheDocument();
    expect(screen.queryByText("immich settings")).not.toBeInTheDocument();
  });
});
