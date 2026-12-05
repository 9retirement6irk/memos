import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ScentCardDialog, { scentCardText, storedScentShow } from "@/components/ScentCard/ScentCardDialog";
import ScentSettings, { tidyScents } from "@/components/Settings/ScentSettings";
import type { DayScents } from "@/lib/journal/scents";
import { defaultJournalSettings, hasScents, NO_SCENTS, type ScentSettings as Scents, withDefaults } from "@/lib/journal/settings";
import type { Measure } from "@/lib/recipeCard";
import { layoutScentCard, type ScentOp } from "@/lib/scentCard";

const mocks = vi.hoisted(() => ({
  settings: { scents: { wearing: "", fragrances: "", rooms: [] as { entity: string; label: string }[] } },
  saveSettings: vi.fn(),
  reminder: { configured: true } as { configured: boolean } | undefined,
  dayScents: vi.fn(),
  picture: vi.fn(),
  entities: vi.fn(),
  detect: vi.fn(),
  draw: vi.fn(),
}));

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
vi.mock("@/hooks/useJournalQueries", () => ({
  useJournalSettings: () => ({ settings: mocks.settings, isLoaded: true }),
  useSaveJournalSettings: () => ({ mutate: mocks.saveSettings, isPending: false }),
  useJournalReminder: () => ({ data: mocks.reminder }),
}));
vi.mock("@/lib/journal/scents", () => ({
  getDayScents: mocks.dayScents,
  getScentPicture: mocks.picture,
  listScentEntities: mocks.entities,
  detectScents: mocks.detect,
}));
vi.mock("@/lib/scentCard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/scentCard")>()),
  drawScentCard: mocks.draw,
}));

/** Every character 8 pixels wide. */
const measure: Measure = (text) => [...text].length * 8;

const SCENTS: Scents = {
  wearing: "input_text.wearing_now",
  fragrances: "todo.fragrances",
  rooms: [
    { entity: "input_select.main_room_bar", label: "Main room" },
    { entity: "sensor.office_active", label: "Office" },
  ],
};

const DAY: DayScents = {
  personal: [
    { name: "Autumn Rendezvous", brand: "Dossier", at: "2026-12-02T20:17:42Z", picture: "" },
    { name: "Ambery Oakwood", brand: "Dossier", at: "2026-12-02T23:07:39Z", picture: "item=a&list=todo.fragrances" },
  ],
  home: [
    { entity: "input_select.main_room_bar", name: "Silver Spur", color: "", picture: "" },
    { entity: "sensor.office_active", name: "Chandelier", color: "#CCBB8E", picture: "entity=sensor.office_slot_2" },
    { entity: "sensor.unlisted", name: "Fern + Moss", color: "", picture: "entity=sensor.office_slot_2" },
  ],
};

const words = {
  heading: "Scents",
  wearing: "Wearing",
  home: "At home",
  date: "Wed, Dec 2, 2026",
  time: (at: Date) => at.toISOString().slice(11, 16),
};

const wrap = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

beforeEach(() => {
  localStorage.clear();
  mocks.settings = { scents: SCENTS };
  mocks.reminder = { configured: true };
  for (const mock of [mocks.saveSettings, mocks.dayScents, mocks.picture, mocks.entities, mocks.detect, mocks.draw]) mock.mockReset();
  mocks.detect.mockResolvedValue({ wearing: "", fragrances: "", rooms: [] });
  mocks.dayScents.mockResolvedValue(DAY);
  mocks.picture.mockResolvedValue(new Blob(["jpeg"]));
  mocks.entities.mockResolvedValue([{ id: "input_text.wearing_now", name: "Wearing Now" }]);
  mocks.draw.mockImplementation(async (_text, _pictures, name: string) => new File(["png"], name, { type: "image/png" }));
  URL.createObjectURL = vi.fn(() => "blob:card");
  URL.revokeObjectURL = vi.fn();
});

describe("scent settings in the journal settings", () => {
  it("start empty, and read back whole from what an older or odd document holds", () => {
    const defaults = defaultJournalSettings((id) => id);
    expect(defaults.scents).toEqual(NO_SCENTS);
    expect(hasScents(defaults.scents)).toBe(false);
    expect(withDefaults({}, defaults).scents).toEqual(NO_SCENTS);
    expect(withDefaults({ scents: SCENTS }, defaults).scents).toEqual(SCENTS);
    const odd = { scents: { wearing: 7, rooms: [{ entity: "sensor.a", label: "A" }, { entity: "sensor.b" }, null] } } as never;
    expect(withDefaults(odd, defaults).scents).toEqual({ wearing: "", fragrances: "", rooms: [{ entity: "sensor.a", label: "A" }] });
  });

  it("count as chosen once either what is worn or a room is named", () => {
    expect(hasScents({ ...NO_SCENTS, wearing: " input_text.wearing_now " })).toBe(true);
    expect(hasScents({ ...NO_SCENTS, rooms: [{ entity: "sensor.a", label: "" }] })).toBe(true);
    expect(hasScents({ ...NO_SCENTS, fragrances: "todo.fragrances", rooms: [{ entity: " ", label: "Office" }] })).toBe(false);
  });

  it("are saved trimmed, without rooms that name nothing", () => {
    expect(
      tidyScents({
        wearing: " a.b ",
        fragrances: "",
        rooms: [
          { entity: " sensor.x ", label: " Office " },
          { entity: "", label: "Hall" },
        ],
      }),
    ).toEqual({
      wearing: "a.b",
      fragrances: "",
      rooms: [{ entity: "sensor.x", label: "Office" }],
    });
  });
});

describe("scent card", () => {
  it("says what was worn, most recent last, then each room's scent with the room's name", () => {
    const { text, pictures } = scentCardText(DAY, SCENTS.rooms, "both", words);
    expect(text).toMatchObject({ heading: "Scents", date: "Wed, Dec 2, 2026" });
    expect(text.sections.map((section) => section.heading)).toEqual(["Wearing", "At home"]);
    expect(text.sections[0].rows).toEqual([
      { name: "Autumn Rendezvous", detail: "Dossier", time: "20:17", color: "", picture: undefined },
      { name: "Ambery Oakwood", detail: "Dossier", time: "23:07", color: "", picture: 0 },
    ]);
    expect(text.sections[1].rows).toEqual([
      { name: "Silver Spur", detail: "Main room", time: "", color: "", picture: undefined },
      { name: "Chandelier", detail: "Office", time: "", color: "#CCBB8E", picture: 1 },
      // A room the settings no longer name has no label; a picture two scents share is fetched once.
      { name: "Fern + Moss", detail: "", time: "", color: "", picture: 1 },
    ]);
    expect(pictures).toEqual(["item=a&list=todo.fragrances", "entity=sensor.office_slot_2"]);
  });

  it("shows only what was worn, or only the house, and leaves out a section with nothing in it", () => {
    expect(scentCardText(DAY, SCENTS.rooms, "personal", words).text.sections.map((section) => section.heading)).toEqual(["Wearing"]);
    const home = scentCardText(DAY, SCENTS.rooms, "home", words);
    expect(home.text.sections.map((section) => section.heading)).toEqual(["At home"]);
    expect(home.pictures).toEqual(["entity=sensor.office_slot_2"]);
    expect(scentCardText({ personal: [], home: DAY.home }, SCENTS.rooms, "both", words).text.sections).toHaveLength(1);
    expect(scentCardText({ personal: [], home: DAY.home }, SCENTS.rooms, "personal", words).text.sections).toEqual([]);
    // A fragrance marked for the day with no time shows none.
    const untimed = scentCardText({ personal: [{ name: "Karma", brand: "Lush", at: null, picture: "" }], home: [] }, [], "both", words);
    expect(untimed.text.sections[0].rows[0].time).toBe("");
  });

  it("lays out a tile, a name and a line under it for each scent, with the time at the far edge", () => {
    const { text } = scentCardText(DAY, SCENTS.rooms, "both", words);
    const layout = layoutScentCard(text, measure);
    const texts = layout.ops.flatMap((op) => (op.kind === "text" || op.kind === "text-end" ? [op.text] : []));
    expect(texts.slice(0, 3)).toEqual(["SCENTS", "Wed, Dec 2, 2026", "WEARING"]);
    expect(texts.indexOf("Autumn Rendezvous")).toBeLessThan(texts.indexOf("Ambery Oakwood"));
    expect(texts.indexOf("Ambery Oakwood")).toBeLessThan(texts.indexOf("AT HOME"));
    expect(texts).toContain("Main room");

    const tiles = layout.ops.filter((op): op is Extract<ScentOp, { kind: "tile" }> => op.kind === "tile");
    expect(tiles.map((tile) => [tile.letter, tile.picture, tile.color])).toEqual([
      ["A", undefined, "#f3ead8"],
      ["A", 0, "#f3ead8"],
      ["S", undefined, "#f3ead8"],
      ["C", 1, "#CCBB8E"],
      ["F", 1, "#f3ead8"],
    ]);
    // Rows don't overlap, and the card ends below the last.
    for (let index = 1; index < tiles.length; index++)
      expect(tiles[index].y).toBeGreaterThanOrEqual(tiles[index - 1].y + tiles[index - 1].size);
    expect(layout.height).toBeGreaterThan(tiles[tiles.length - 1].y + tiles[tiles.length - 1].size);
    const times = layout.ops.filter((op) => op.kind === "text-end" && op.text !== text.date);
    expect(times.map((op) => (op.kind === "text-end" ? [op.text, op.x] : []))).toEqual([
      ["20:17", 608],
      ["23:07", 608],
    ]);
  });

  it("wraps a long name and makes its row taller", () => {
    const long = {
      heading: "Scents",
      date: "",
      sections: [{ heading: "At home", rows: [{ name: "Tanzania ".repeat(12).trim(), detail: "Office", time: "", color: "" }] }],
    };
    const short = { ...long, sections: [{ heading: "At home", rows: [{ ...long.sections[0].rows[0], name: "Tanzania" }] }] };
    expect(layoutScentCard(long, measure).height).toBeGreaterThan(layoutScentCard(short, measure).height);
  });
});

describe("ScentCardDialog", () => {
  it("reads the memo's day, draws the card with its pictures, and attaches it", async () => {
    const onPick = vi.fn();
    const onOpenChange = vi.fn();
    render(wrap(<ScentCardDialog open onOpenChange={onOpenChange} day={new Date(2026, 11, 2, 21, 0)} onPick={onPick} />));

    expect(await screen.findByAltText("scents.preview")).toHaveAttribute("src", "blob:card");
    const [scents, date, start, end] = mocks.dayScents.mock.calls[0];
    expect(scents).toEqual(SCENTS);
    expect(date).toBe("2026-12-02");
    expect([start, end]).toEqual([new Date(2026, 11, 2), new Date(2026, 11, 3)]);
    expect(mocks.picture.mock.calls.map(([picture]) => picture)).toEqual(["item=a&list=todo.fragrances", "entity=sensor.office_slot_2"]);
    const [text, pictures, name] = mocks.draw.mock.calls.at(-1) ?? [];
    expect(text.sections.map((section: { heading: string }) => section.heading)).toEqual(["scents.card.wearing", "scents.card.home"]);
    expect(pictures).toHaveLength(2);
    expect(name).toBe("scents-2026-12-02.png");

    fireEvent.click(screen.getByRole("button", { name: "dawarich.route.add" }));
    expect(onPick).toHaveBeenCalledWith([expect.objectContaining({ name: "scents-2026-12-02.png" })]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows only what was worn when asked, and remembers the choice", async () => {
    render(wrap(<ScentCardDialog open onOpenChange={vi.fn()} onPick={vi.fn()} />));
    await screen.findByAltText("scents.preview");
    fireEvent.click(screen.getByRole("button", { name: "scents.card.wearing" }));
    await waitFor(() => expect(mocks.draw.mock.calls.at(-1)?.[0].sections).toHaveLength(1));
    expect(mocks.draw.mock.calls.at(-1)?.[0].sections[0].heading).toBe("scents.card.wearing");
    expect(storedScentShow()).toBe("personal");
  });

  it("says so when the day has no scents, or Home Assistant can't be read", async () => {
    mocks.dayScents.mockResolvedValue({ personal: [], home: [] });
    const { unmount } = render(wrap(<ScentCardDialog open onOpenChange={vi.fn()} onPick={vi.fn()} />));
    expect(await screen.findByText("scents.empty")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "dawarich.route.add" })).toBeDisabled();
    expect(mocks.draw).not.toHaveBeenCalled();
    unmount();

    mocks.dayScents.mockRejectedValue(new Error("Home Assistant did not answer."));
    render(wrap(<ScentCardDialog open onOpenChange={vi.fn()} onPick={vi.fn()} />));
    expect(await screen.findByText("Home Assistant did not answer.")).toBeInTheDocument();
  });
});

describe("ScentSettings", () => {
  it("shows what is chosen, offers Home Assistant's entities, and saves changes", async () => {
    render(wrap(<ScentSettings />));
    expect(screen.getByLabelText("scents.settings.wearing")).toHaveValue("input_text.wearing_now");
    expect(screen.getByLabelText("scents.settings.rooms 2")).toHaveValue("sensor.office_active");
    expect(screen.getByLabelText("scents.settings.room 2")).toHaveValue("Office");
    await waitFor(() => expect(document.querySelector("datalist option")).toHaveAttribute("value", "input_text.wearing_now"));
    const save = screen.getByRole("button", { name: "common.save" });
    expect(save).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "scents.settings.add-room" }));
    fireEvent.change(screen.getByLabelText("scents.settings.rooms 3"), { target: { value: " input_select.bedroom_bar " } });
    fireEvent.change(screen.getByLabelText("scents.settings.room 3"), { target: { value: "Bedroom" } });
    fireEvent.click(screen.getByRole("button", { name: "common.delete 1" }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(mocks.saveSettings.mock.calls[0][0].scents).toEqual({
      wearing: "input_text.wearing_now",
      fragrances: "todo.fragrances",
      rooms: [
        { entity: "sensor.office_active", label: "Office" },
        { entity: "input_select.bedroom_bar", label: "Bedroom" },
      ],
    });
  });

  it("says to connect Home Assistant first, and asks it nothing until then", () => {
    mocks.reminder = { configured: false };
    mocks.settings = { scents: NO_SCENTS };
    render(wrap(<ScentSettings />));
    expect(screen.getByText("scents.settings.needs-connection")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "scents.settings.detect" })).not.toBeInTheDocument();
    expect(mocks.entities).not.toHaveBeenCalled();
    expect(mocks.detect).not.toHaveBeenCalled();
  });

  it("finds the scents by itself while nothing is chosen, and saves nothing until told to", async () => {
    mocks.settings = { scents: NO_SCENTS };
    mocks.detect.mockResolvedValue({
      wearing: "input_text.wearing_now",
      fragrances: "todo.fragrances",
      rooms: [{ entity: "input_select.bedroom_scentsy_bar", label: "Bedroom" }],
    });
    render(wrap(<ScentSettings />));

    await waitFor(() => expect(screen.getByLabelText("scents.settings.wearing")).toHaveValue("input_text.wearing_now"));
    expect(screen.getByLabelText("scents.settings.fragrances")).toHaveValue("todo.fragrances");
    expect(screen.getByLabelText("scents.settings.rooms 1")).toHaveValue("input_select.bedroom_scentsy_bar");
    expect(screen.getByLabelText("scents.settings.room 1")).toHaveValue("Bedroom");
    expect(screen.getByRole("status")).toHaveTextContent("scents.settings.detected");
    expect(mocks.detect).toHaveBeenCalledTimes(1);
    expect(mocks.saveSettings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    expect(mocks.saveSettings.mock.calls[0][0].scents.rooms).toEqual([{ entity: "input_select.bedroom_scentsy_bar", label: "Bedroom" }]);
  });

  it("stays quiet when it looks unasked and finds nothing, and says so when asked", async () => {
    mocks.settings = { scents: NO_SCENTS };
    render(wrap(<ScentSettings />));
    await waitFor(() => expect(mocks.detect).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    fireEvent.click(screen.getByRole("button", { name: "scents.settings.detect" }));
    expect(await screen.findByText("scents.settings.detected-none")).toBeInTheDocument();
    expect(mocks.detect).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("scents.settings.wearing")).toHaveValue("");
  });

  it("leaves what is already chosen alone until asked to look again", async () => {
    mocks.detect.mockResolvedValue({ wearing: "input_text.other", fragrances: "", rooms: [] });
    render(wrap(<ScentSettings />));
    await waitFor(() => expect(mocks.entities).toHaveBeenCalled());
    expect(mocks.detect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "scents.settings.detect" }));
    await waitFor(() => expect(screen.getByLabelText("scents.settings.wearing")).toHaveValue("input_text.other"));
    // What was found replaces the form, rooms included, and is saved only by Save.
    expect(screen.queryByLabelText("scents.settings.rooms 1")).not.toBeInTheDocument();
    expect(mocks.saveSettings).not.toHaveBeenCalled();
  });
});
