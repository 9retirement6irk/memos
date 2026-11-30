import { apiJSON, apiRequest } from "./journal/api";

/** What the server shares about the user's Mealie connection: never the API token. */
export interface MealieConnection {
  configured: boolean;
  url: string;
}

/** One recipe in a list. */
export interface RecipeSummary {
  id: string;
  slug: string;
  name: string;
  description?: string;
  totalTime?: string;
  /** How much it makes, like "4" servings or "2 loaves". */
  yield?: string;
  hasImage: boolean;
}

export interface RecipePage {
  recipes: RecipeSummary[];
  page: number;
  totalPages: number;
  total: number;
}

/** One ingredient, step or note; a title starts a section, like "For the sauce". */
export interface RecipeLine {
  title?: string;
  text: string;
}

export interface Recipe extends RecipeSummary {
  prepTime?: string;
  cookTime?: string;
  ingredients: RecipeLine[];
  steps: RecipeLine[];
  notes: RecipeLine[];
  /** The page the recipe came from, when Mealie kept it. */
  source?: string;
  /** The recipe's page in Mealie. */
  link: string;
}

const BASE = "/api/mealie";

export const getMealieConnection = () => apiJSON<MealieConnection>(`${BASE}/connection`);

/** Saves the connection; the server checks it first. An empty token keeps the saved one. */
export const saveMealieConnection = (url: string, token: string) =>
  apiJSON<MealieConnection>(`${BASE}/connection`, { method: "PUT", body: JSON.stringify({ url, token }) });

export const deleteMealieConnection = () => apiJSON<MealieConnection>(`${BASE}/connection`, { method: "DELETE" });

/** The user's recipes matching `search` (all of them when empty), by name, a page at a time from 1. */
export const searchRecipes = (search: string, page: number) =>
  apiJSON<RecipePage>(`${BASE}/recipes?${new URLSearchParams({ search: search.trim(), page: String(page) })}`);

export const getRecipe = (slug: string) => apiJSON<Recipe>(`${BASE}/recipes/${encodeURIComponent(slug)}`);

/** A recipe's photo: "tiny" for a list, "min" for a card. */
export const getRecipeImage = async (id: string, size: "tiny" | "min", signal?: AbortSignal): Promise<Blob> =>
  (await apiRequest(`${BASE}/images/${encodeURIComponent(id)}?size=${size}`, { signal })).blob();
