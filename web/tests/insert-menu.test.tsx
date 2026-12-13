import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { createInitialState, EditorProvider } from "@/components/MemoEditor/edit/state";
import { EditorToolbar } from "@/components/MemoEditor/edit/Toolbar/EditorToolbar";
import InsertMenu from "@/components/MemoEditor/edit/Toolbar/InsertMenu";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => undefined }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userGeneralSetting: undefined }) }));
vi.mock("@/hooks/useSpaceQueries", () => ({ useSpaces: () => ({ data: [] }) }));
vi.mock("@/contexts/SpaceContext", () => ({ useSpaceContext: () => ({ selectedSpaceName: undefined }) }));
vi.mock("@/components/map/useReverseGeocoding", () => ({ useReverseGeocoding: () => ({ data: undefined }) }));
const immich = vi.hoisted(() => ({ connection: { configured: false, url: "" } }));
vi.mock("@/hooks/useImmichQueries", () => ({ useImmichConnection: () => ({ data: immich.connection }) }));
vi.mock("@/components/ImmichPicker/ImmichPickerDialog", () => ({ default: () => null }));
const dawarich = vi.hoisted(() => ({ connection: { configured: false, url: "" } }));
vi.mock("@/hooks/useDawarichQueries", () => ({ useDawarichConnection: () => ({ data: dawarich.connection }) }));
vi.mock("@/components/DawarichRoute/RoutePickerDialog", () => ({ default: () => null }));
const mealie = vi.hoisted(() => ({ connection: { configured: false, url: "" } }));
vi.mock("@/hooks/useMealieQueries", () => ({ useMealieConnection: () => ({ data: mealie.connection }) }));
vi.mock("@/components/MealieRecipe/RecipePickerDialog", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="recipe-picker" /> : null),
}));
const journal = vi.hoisted(() => ({ scents: { wearing: "", fragrances: "", rooms: [] as { entity: string; label: string }[] } }));
vi.mock("@/hooks/useJournalQueries", () => ({ useJournalSettings: () => ({ settings: { scents: journal.scents }, isLoaded: true }) }));
vi.mock("@/components/ScentCard/ScentCardDialog", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="scent-card" /> : null),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

const richMode = { isSourceMode: false, onToggle: vi.fn() };

const renderMenu = (onInsertImages = vi.fn(), isSaving = false, sourceMode = richMode, onAttachFiles?: (files: File[]) => void) =>
  render(
    <EditorProvider>
      <InsertMenu
        isSaving={isSaving}
        onAttachFiles={onAttachFiles}
        onLocationChange={vi.fn()}
        onInsertImages={onInsertImages}
        onAudioRecorderClick={vi.fn()}
        sourceMode={sourceMode}
      />
    </EditorProvider>,
  );

describe("InsertMenu", () => {
  test("offers Immich photos only once the user has connected Immich", () => {
    renderMenu(vi.fn(), false, richMode, vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "common.add" }));
    expect(screen.queryByRole("menuitem", { name: "immich.insert" })).not.toBeInTheDocument();
  });

  test("puts Immich photos beside device images under Insert image when connected", async () => {
    immich.connection = { configured: true, url: "http://immich.example.com" };
    try {
      const onInsertImages = vi.fn();
      renderMenu(onInsertImages, false, richMode, vi.fn());
      fireEvent.click(screen.getByRole("button", { name: "common.add" }));
      expect(screen.queryByRole("menuitem", { name: "immich.insert" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("menuitem", { name: "editor.insert-menu.insert-image" }));
      expect(await screen.findByRole("menuitem", { name: "editor.drawing.image-from-device" })).toBeInTheDocument();
      expect(screen.getByRole("menuitem", { name: "immich.insert" })).toBeInTheDocument();
    } finally {
      immich.connection = { configured: false, url: "" };
    }
  });

  test("offers Add route, then Add recipe, right after Add location once Dawarich and Mealie are connected", async () => {
    immich.connection = { configured: true, url: "http://immich.example.com" };
    dawarich.connection = { configured: true, url: "http://dawarich.example.com" };
    mealie.connection = { configured: true, url: "http://mealie.example.com" };
    try {
      renderMenu(vi.fn(), false, richMode, vi.fn());
      fireEvent.click(screen.getByRole("button", { name: "common.add" }));
      const labels = screen.getAllByRole("menuitem").map((item) => item.textContent);
      const location = labels.indexOf("editor.insert-menu.add-location");
      expect(labels.slice(location, location + 3)).toEqual(["editor.insert-menu.add-location", "dawarich.route.insert", "mealie.insert"]);

      fireEvent.click(screen.getByRole("menuitem", { name: "mealie.insert" }));
      expect(await screen.findByTestId("recipe-picker")).toBeInTheDocument();
    } finally {
      immich.connection = { configured: false, url: "" };
      dawarich.connection = { configured: false, url: "" };
      mealie.connection = { configured: false, url: "" };
    }
  });

  test("offers no recipes until Mealie is connected", () => {
    renderMenu(vi.fn(), false, richMode, vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "common.add" }));
    expect(screen.queryByRole("menuitem", { name: "mealie.insert" })).not.toBeInTheDocument();
  });

  test("offers Add scents, after the recipes, once the settings say where the scents are", () => {
    const { unmount } = renderMenu(vi.fn(), false, richMode, vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "common.add" }));
    expect(screen.queryByRole("menuitem", { name: "scents.insert" })).not.toBeInTheDocument();
    unmount();

    journal.scents = { wearing: "input_text.wearing_now", fragrances: "", rooms: [] };
    try {
      renderMenu(vi.fn(), false, richMode, vi.fn());
      fireEvent.click(screen.getByRole("button", { name: "common.add" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "scents.insert" }));
      expect(screen.getByTestId("scent-card")).toBeInTheDocument();
    } finally {
      journal.scents = { wearing: "", fragrances: "", rooms: [] };
    }
  });

  test("shows attachment and inline-image actions in the intended order", () => {
    renderMenu();
    const trigger = screen.getByRole("button", { name: "common.add" });
    expect(trigger).toHaveAttribute("tabindex", "0");

    fireEvent.click(trigger);

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "editor.insert-menu.add-attachment",
      "editor.insert-menu.insert-image",
      "editor.audio-recorder.trigger",
      "editor.insert-menu.link-memo",
      "editor.insert-menu.add-location",
    ]);
  });

  test("offers focus mode above Markdown mode in Add and omits the standalone toolbar button", () => {
    const onExpand = vi.fn();
    render(
      <EditorProvider>
        <EditorToolbar onSave={vi.fn()} onAudioRecorderClick={vi.fn()} onExpand={onExpand} sourceMode={richMode} onInsertImages={vi.fn()} />
      </EditorProvider>,
    );

    expect(screen.queryByRole("button", { name: "editor.focus-mode" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "common.add" }));
    const item = screen.getByRole("menuitem", { name: "editor.focus-mode" });
    expect(item.nextElementSibling).toBe(screen.getByRole("menuitemcheckbox", { name: "editor.markdown-mode" }));
    fireEvent.click(item);
    expect(onExpand).toHaveBeenCalledOnce();
  });

  test("keeps Markdown mode available when expansion is unavailable", () => {
    renderMenu();

    fireEvent.click(screen.getByRole("button", { name: "common.add" }));

    const labels = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(labels).not.toContain("editor.focus-mode");
    expect(screen.getByRole("menuitemcheckbox", { name: "editor.markdown-mode" })).toBeInTheDocument();
  });

  test.each([false, true])("shows source mode as a checkbox item that toggles it (on: %s)", (isSourceMode) => {
    const onToggle = vi.fn();
    renderMenu(vi.fn(), false, { isSourceMode, onToggle });

    fireEvent.click(screen.getByRole("button", { name: "common.add" }));
    const item = screen.getByRole("menuitemcheckbox", { name: "editor.markdown-mode" });
    expect(item).toHaveAttribute("aria-checked", String(isSourceMode));

    fireEvent.click(item);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  test("uses separate unrestricted and multi-image file inputs", () => {
    const onInsertImages = vi.fn();
    const { container } = renderMenu(onInsertImages);
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    const attachmentInput = inputs.find((input) => input.accept === "");
    const inlineImageInput = inputs.find((input) => input.accept === "image/*");

    expect(attachmentInput).toBeDefined();
    expect(attachmentInput).toHaveAttribute("multiple");
    expect(inlineImageInput).toBeDefined();
    expect(inlineImageInput).toHaveAttribute("multiple");

    const image = new File(["image"], "photo.png", { type: "image/png" });
    fireEvent.change(inlineImageInput!, { target: { files: [image] } });
    expect(onInsertImages).toHaveBeenCalledWith([image]);
  });

  test("disables insertion controls while saving", () => {
    const { container } = renderMenu(vi.fn(), true);

    expect(screen.getByRole("button", { name: "common.add" })).toBeDisabled();
    for (const input of container.querySelectorAll('input[type="file"]')) {
      expect(input).toBeDisabled();
    }
  });

  test("keeps the blocked Save focusable so its tooltip can say why", () => {
    const state = createInitialState();
    state.content = "memo";
    state.ui.pendingInlineImageInsertions = 1;

    render(
      <EditorProvider initialEditorState={state}>
        <EditorToolbar onSave={vi.fn()} onAudioRecorderClick={vi.fn()} sourceMode={richMode} onInsertImages={vi.fn()} />
      </EditorProvider>,
    );

    const save = screen.getByRole("button", { name: "editor.save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).not.toHaveAttribute("tabindex", "-1");
    expect(save).toHaveAccessibleDescription("editor.validation.resolve-image-uploads");
  });
});
