import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecipePickerDialog, { recipeCardText } from "@/components/MealieRecipe/RecipePickerDialog";
import type { Recipe } from "@/lib/mealie";
import { CARD_MAX_HEIGHT, type CardOp, layoutRecipeCard, type Measure, wrapText } from "@/lib/recipeCard";

const mocks = vi.hoisted(() => ({
  recipes: vi.fn(),
  recipe: vi.fn(),
  image: vi.fn(),
  draw: vi.fn(),
}));

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
}));
vi.mock("@/hooks/useMealieQueries", () => ({
  useMealieRecipes: (search: string, page: number, enabled: boolean) => mocks.recipes(search, page, enabled),
  useMealieRecipe: (slug: string | undefined) => mocks.recipe(slug),
}));
vi.mock("@/lib/mealie", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mealie")>()),
  getRecipeImage: mocks.image,
}));
vi.mock("@/lib/recipeCard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/recipeCard")>()),
  drawRecipeCard: mocks.draw,
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined }),
}));

/** Every character 8 pixels wide. */
const measure: Measure = (text) => [...text].length * 8;

const padThai: Recipe = {
  id: "0b7d3f8e-1c2a-4b5d-9e6f-7a8b9c0d1e2f",
  slug: "pad-thai",
  name: "Pad Thai",
  description: "Weeknight noodles",
  totalTime: "30 minutes",
  prepTime: "15 minutes",
  yield: "4",
  hasImage: true,
  ingredients: [{ title: "Sauce", text: "3 tbsp fish sauce" }, { text: "200 g rice noodles" }],
  steps: [{ text: "Soak the noodles." }, { text: "Fry everything." }],
  notes: [],
  link: "https://recipes.example.com/g/home/r/pad-thai",
};

const texts = (ops: CardOp[]) => ops.flatMap((op) => (op.kind === "text" ? [op.text] : []));

describe("recipe card", () => {
  it("wraps at spaces, and anywhere in a word too long for a line", () => {
    expect(wrapText("one two three four", "", 80, measure)).toEqual(["one two", "three four"]);
    expect(wrapText("abcdefghijklmnop", "", 40, measure)).toEqual(["abcde", "fghij", "klmno", "p"]);
    expect(wrapText("first\n\nsecond", "", 400, measure)).toEqual(["first", "second"]);
  });

  it("says the recipe's facts, sections and where it lives in the reader's language", () => {
    const t = ((key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)) as never;
    const text = recipeCardText(padThai, t);
    expect(text.meta).toEqual([
      'mealie.card.serves {"servings":"4"}',
      'mealie.card.prep {"time":"15 minutes"}',
      'mealie.card.total {"time":"30 minutes"}',
    ]);
    expect(text.sections.map((section) => [section.heading, section.numbered])).toEqual([
      ["mealie.card.ingredients", false],
      ["mealie.card.steps", true],
      ["mealie.card.notes", false],
    ]);
    expect(text.footer).toBe('mealie.card.footer {"link":"recipes.example.com/g/home/r/pad-thai"}');
    expect(recipeCardText({ ...padThai, yield: "2 loaves" }, t).meta[0]).toBe('mealie.card.makes {"yield":"2 loaves"}');
  });

  it("lays out the photo, title, bullets and numbered steps, and leaves out empty sections", () => {
    const t = ((key: string) => key) as never;
    const layout = layoutRecipeCard(recipeCardText(padThai, t), true, measure);
    expect(layout.ops[0]).toMatchObject({ kind: "photo", y: 0, height: 300 });
    expect(layout.cut).toBe(false);
    const words = texts(layout.ops);
    expect(words).toContain("Pad Thai");
    expect(words).toContain("MEALIE.CARD.INGREDIENTS");
    expect(words).toContain("Sauce");
    expect(words).toContain("•");
    expect(words).toContain("1.");
    expect(words).toContain("2.");
    expect(words).not.toContain("MEALIE.CARD.NOTES");
    // In the drawing's order: ingredients, then steps, then the small print.
    expect(words.indexOf("3 tbsp fish sauce")).toBeLessThan(words.indexOf("Soak the noodles."));
    expect(words.at(-1)).toBe("mealie.card.footer");

    const plain = layoutRecipeCard(recipeCardText(padThai, t), false, measure);
    expect(plain.ops.some((op) => op.kind === "photo")).toBe(false);
    expect(plain.height).toBe(layout.height - 300);
  });

  it("cuts a very long recipe short at a whole line, and says the rest is in Mealie", () => {
    const t = ((key: string) => key) as never;
    const long = { ...padThai, steps: Array.from({ length: 400 }, (_, i) => ({ text: `Step ${i + 1} of a long, slow braise.` })) };
    const layout = layoutRecipeCard(recipeCardText(long, t), true, measure);
    expect(layout.cut).toBe(true);
    expect(layout.height).toBeLessThanOrEqual(CARD_MAX_HEIGHT);
    expect(texts(layout.ops)).toContain("mealie.card.more");
  });
});

describe("RecipePickerDialog", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:card");
    URL.revokeObjectURL = vi.fn();
    mocks.recipes.mockReturnValue({
      data: {
        recipes: [{ id: padThai.id, slug: "pad-thai", name: "Pad Thai", totalTime: "30 minutes", hasImage: true }],
        page: 1,
        totalPages: 2,
        total: 30,
      },
      isLoading: false,
    });
    mocks.recipe.mockImplementation((slug?: string) => ({ data: slug === "pad-thai" ? padThai : undefined, isLoading: false }));
    mocks.image.mockResolvedValue(new Blob(["webp"]));
    mocks.draw.mockImplementation(async (_text, _photo, name: string) => new File(["png"], name, { type: "image/png" }));
  });
  afterEach(() => vi.clearAllMocks());

  it("finds a recipe, draws its card with its photo, and attaches it", async () => {
    const onPick = vi.fn();
    const onOpenChange = vi.fn();
    render(<RecipePickerDialog open onOpenChange={onOpenChange} onPick={onPick} />);

    expect(screen.getByText('mealie.page-of {"current":1,"total":2}')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "mealie.add" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Pad Thai/ }));

    expect(await screen.findByAltText("mealie.preview")).toHaveAttribute("src", "blob:card");
    expect(mocks.image).toHaveBeenCalledWith(padThai.id, "min", expect.any(AbortSignal));
    expect(mocks.draw.mock.calls.at(-1)?.[0]).toMatchObject({ title: "Pad Thai" });
    expect(mocks.draw.mock.calls.at(-1)?.[1]).toBeInstanceOf(Blob);

    fireEvent.click(screen.getByRole("button", { name: "mealie.add" }));
    expect(onPick).toHaveBeenCalledWith([expect.objectContaining({ name: "recipe-pad-thai.png" })]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("leaves the photo off when asked, and searches as you type", async () => {
    render(<RecipePickerDialog open onOpenChange={vi.fn()} onPick={vi.fn()} />);
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: /Pad Thai/ }));
    await waitFor(() => expect(mocks.draw).toHaveBeenCalled());
    expect(mocks.draw.mock.calls.at(-1)?.[1]).toBeUndefined();
    expect(mocks.image).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "noodles" } });
    await waitFor(() => expect(mocks.recipes).toHaveBeenCalledWith("noodles", 1, true));
  });
});
