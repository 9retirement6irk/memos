import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, Field, Input, Spinner, Switch } from "@usememos/ui";
import { ChefHatIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useDebouncedEffect } from "@/hooks/useDebouncedEffect";
import { useMealieRecipe, useMealieRecipes } from "@/hooks/useMealieQueries";
import { getRecipeImage, type Recipe, type RecipeSummary } from "@/lib/mealie";
import { drawRecipeCard, type RecipeCardText } from "@/lib/recipeCard";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";

type Translate = ReturnType<typeof useTranslate>;

/** The recipe's page address without its scheme, for the card's small print. */
const shortLink = (link: string) => link.replace(/^https?:\/\//, "");

/** What the card says about the recipe, in the reader's language. */
export const recipeCardText = (recipe: Recipe, t: Translate): RecipeCardText => {
  const meta: string[] = [];
  if (recipe.yield) {
    meta.push(
      /^\d+(\.\d+)?$/.test(recipe.yield)
        ? t("mealie.card.serves", { servings: recipe.yield })
        : t("mealie.card.makes", { yield: recipe.yield }),
    );
  }
  if (recipe.prepTime) meta.push(t("mealie.card.prep", { time: recipe.prepTime }));
  if (recipe.cookTime) meta.push(t("mealie.card.cook", { time: recipe.cookTime }));
  if (recipe.totalTime) meta.push(t("mealie.card.total", { time: recipe.totalTime }));
  return {
    title: recipe.name,
    meta,
    description: recipe.description,
    sections: [
      { heading: t("mealie.card.ingredients"), numbered: false, lines: recipe.ingredients },
      { heading: t("mealie.card.steps"), numbered: true, lines: recipe.steps },
      { heading: t("mealie.card.notes"), numbered: false, lines: recipe.notes },
    ],
    more: t("mealie.card.more"),
    footer: t("mealie.card.footer", { link: shortLink(recipe.link) }),
  };
};

/** A recipe's small photo in the list, fetched through this server; a chef's hat without one. */
const RecipeThumb = ({ recipe }: { recipe: RecipeSummary }) => {
  const { data: url } = useQuery({
    queryKey: ["mealie", "thumb", recipe.id],
    queryFn: async ({ signal }) => URL.createObjectURL(await getRecipeImage(recipe.id, "tiny", signal)),
    enabled: recipe.hasImage,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 5 * 60 * 1000,
    retry: false,
  });
  return (
    <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-mu-sm bg-mu-well">
      {url ? (
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <ChefHatIcon aria-hidden="true" className="mu-icon text-mu-text-secondary" />
      )}
    </span>
  );
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Receives the recipe card as a PNG file. */
  onPick: (files: File[]) => void;
}

/**
 * Find one of the user's Mealie recipes and attach it as a card: its photo, ingredients and steps
 * drawn into a picture, with where it lives in Mealie in the small print, as a route from
 * Dawarich is attached as a map.
 */
const RecipePickerDialog = ({ open, onOpenChange, onPick }: Props) => {
  const t = useTranslate();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [slug, setSlug] = useState<string>();
  const [withPhoto, setWithPhoto] = useState(true);
  const [preview, setPreview] = useState<{ file: File; url: string } | undefined>();
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setQuery("");
    setPage(1);
    setSlug(undefined);
  }, [open]);

  useDebouncedEffect(
    () => {
      setQuery(search);
      setPage(1);
    },
    300,
    [search],
  );

  const recipesQuery = useMealieRecipes(query, page, open);
  const recipeQuery = useMealieRecipe(open ? slug : undefined);
  const recipe = recipeQuery.data;
  const text = useMemo(() => (recipe ? recipeCardText(recipe, t) : undefined), [recipe, t]);

  useEffect(() => {
    if (!open || !recipe || !text) {
      setPreview(undefined);
      return;
    }
    const controller = new AbortController();
    setDrawing(true);
    const photo = withPhoto && recipe.hasImage ? getRecipeImage(recipe.id, "min", controller.signal).catch(() => undefined) : undefined;
    void Promise.resolve(photo)
      .then((blob) => (controller.signal.aborted ? undefined : drawRecipeCard(text, blob, `recipe-${recipe.slug}.png`)))
      .then((file) => {
        if (controller.signal.aborted) return;
        setPreview(file ? { file, url: URL.createObjectURL(file) } : undefined);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDrawing(false);
      });
    return () => controller.abort();
  }, [open, recipe, text, withPhoto]);

  // Each preview's object URL is let go when the next replaces it.
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview.url) : undefined), [preview]);

  const recipes = recipesQuery.data?.recipes ?? [];
  const totalPages = recipesQuery.data?.totalPages ?? 1;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Popup closeLabel={t("common.close")} style={{ "--mu-dialog-width": "48rem" } as React.CSSProperties}>
        <Dialog.Title>{t("mealie.title")}</Dialog.Title>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <Field.Root className="min-w-48 flex-1">
              <Field.Label>{t("mealie.search")}</Field.Label>
              <Input type="search" autoComplete="off" value={search} onChange={(event) => setSearch(event.target.value)} />
            </Field.Root>
            <Field.Root>
              <Field.Label className="flex items-center gap-2">
                <Switch checked={withPhoto} onCheckedChange={setWithPhoto} />
                {t("mealie.photo")}
              </Field.Label>
            </Field.Root>
          </div>

          {recipesQuery.isLoading ? (
            <div className="flex h-40 items-center justify-center">
              <Spinner />
            </div>
          ) : recipesQuery.error ? (
            <p className="mu-body text-mu-danger">{recipesQuery.error.message}</p>
          ) : recipes.length === 0 ? (
            <p className="mu-body text-mu-text-secondary">{t("mealie.empty")}</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[minmax(0,16rem)_1fr]">
              <div className="flex min-w-0 flex-col gap-2">
                <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto" aria-label={t("mealie.recipes")}>
                  {recipes.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={slug === item.slug}
                        onClick={() => setSlug(item.slug)}
                        className={cn(
                          "mu-focus flex w-full items-center gap-2 rounded-mu-md border border-transparent p-1.5 text-start hover:bg-mu-hover",
                          slug === item.slug && "border-mu-line bg-mu-selected",
                        )}
                      >
                        <RecipeThumb recipe={item} />
                        <span className="flex min-w-0 flex-col">
                          <span className="mu-label truncate text-mu-text">{item.name}</span>
                          {item.totalTime && <span className="mu-caption truncate text-mu-text-secondary">{item.totalTime}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {totalPages > 1 && (
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<ChevronLeftIcon className="rtl:rotate-180" />}
                      aria-label={t("mealie.previous")}
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    />
                    <span className="mu-caption tabular-nums text-mu-text-secondary">
                      {t("mealie.page-of", { current: page, total: totalPages })}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<ChevronRightIcon className="rtl:rotate-180" />}
                      aria-label={t("mealie.next")}
                      disabled={page >= totalPages}
                      onClick={() => setPage(page + 1)}
                    />
                  </div>
                )}
              </div>
              <div className="relative flex max-h-[28rem] min-h-48 items-start justify-center overflow-y-auto rounded-mu-md bg-mu-well">
                {preview ? (
                  <img src={preview.url} alt={t("mealie.preview")} className="w-full" data-recipe-preview />
                ) : recipeQuery.error ? (
                  <p className="mu-body m-auto p-4 text-mu-danger">{recipeQuery.error.message}</p>
                ) : drawing || recipeQuery.isLoading ? (
                  <Spinner className="m-auto" />
                ) : (
                  <p className="mu-body m-auto p-4 text-center text-mu-text-secondary">{t("mealie.pick")}</p>
                )}
              </div>
            </div>
          )}
        </div>

        <Dialog.Footer>
          <Dialog.Close render={<Button variant="ghost">{t("common.cancel")}</Button>} />
          <Button
            variant="primary"
            disabled={!preview || drawing}
            onClick={() => {
              if (!preview) return;
              onPick([preview.file]);
              onOpenChange(false);
            }}
          >
            {t("mealie.add")}
          </Button>
        </Dialog.Footer>
      </Dialog.Popup>
    </Dialog.Root>
  );
};

export default RecipePickerDialog;
