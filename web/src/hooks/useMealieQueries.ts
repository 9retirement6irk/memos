import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import useCurrentUser from "@/hooks/useCurrentUser";
import {
  deleteMealieConnection,
  getMealieConnection,
  getRecipe,
  type MealieConnection,
  saveMealieConnection,
  searchRecipes,
} from "@/lib/mealie";

export const mealieKeys = {
  all: ["mealie"] as const,
  connection: (user: string) => [...mealieKeys.all, "connection", user] as const,
  recipes: (user: string, search: string, page: number) => [...mealieKeys.all, "recipes", user, search, page] as const,
  recipe: (user: string, slug: string) => [...mealieKeys.all, "recipe", user, slug] as const,
};

/** The signed-in user's Mealie connection, without its token. */
export const useMealieConnection = () => {
  const user = useCurrentUser();
  return useQuery({
    queryKey: mealieKeys.connection(user?.name ?? ""),
    queryFn: getMealieConnection,
    enabled: Boolean(user),
    staleTime: 5 * 60 * 1000,
  });
};

export const useUpdateMealieConnection = () => {
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const onSuccess = (connection: MealieConnection) => {
    queryClient.setQueryData(mealieKeys.connection(user?.name ?? ""), connection);
    void queryClient.invalidateQueries({ queryKey: [...mealieKeys.all, "recipes"] });
    void queryClient.invalidateQueries({ queryKey: [...mealieKeys.all, "recipe"] });
  };
  const save = useMutation({
    mutationFn: ({ url, token }: { url: string; token: string }) => saveMealieConnection(url, token),
    onSuccess,
  });
  const remove = useMutation({ mutationFn: deleteMealieConnection, onSuccess });
  return { save, remove };
};

/** One page of the user's recipes matching `search`; the last page stays while the next loads. */
export const useMealieRecipes = (search: string, page: number, enabled: boolean) => {
  const user = useCurrentUser();
  return useQuery({
    queryKey: mealieKeys.recipes(user?.name ?? "", search.trim(), page),
    queryFn: () => searchRecipes(search, page),
    enabled: enabled && Boolean(user),
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });
};

/** One recipe, with its ingredients and steps. */
export const useMealieRecipe = (slug: string | undefined) => {
  const user = useCurrentUser();
  return useQuery({
    queryKey: mealieKeys.recipe(user?.name ?? "", slug ?? ""),
    queryFn: () => getRecipe(slug ?? ""),
    enabled: Boolean(slug) && Boolean(user),
    staleTime: 60 * 1000,
  });
};
