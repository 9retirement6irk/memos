import { apiJSON, apiRequest } from "./api";
import type { ScentSettings } from "./settings";

/** One fragrance worn on a day. */
export interface PersonalScent {
  name: string;
  brand: string;
  /** When it was put on; null when only the day is known. */
  at: string | null;
  /** The query that fetches its picture; empty when it has none. */
  picture: string;
}

/** One scent a room had on a day. */
export interface HomeScent {
  /** The entity it was read from, which the settings have a room name for. */
  entity: string;
  name: string;
  /** "#rrggbb", or empty. */
  color: string;
  picture: string;
}

/** A day's scents: personal ones oldest first, so the most recent is last. */
export interface DayScents {
  personal: PersonalScent[];
  home: HomeScent[];
}

/** An entity that can be chosen in the scent settings. */
export interface ScentEntity {
  id: string;
  name: string;
}

const BASE = "/api/journal/scents";

/**
 * What the user's Home Assistant says they wore and the house smelled of on the local day from
 * `start` to `end`. `date` is that day as "2026-12-02", which the fragrance list's "last used" is compared with.
 */
export const getDayScents = (scents: ScentSettings, date: string, start: Date, end: Date) =>
  apiJSON<DayScents>(BASE, {
    method: "POST",
    body: JSON.stringify({
      date,
      start: start.toISOString(),
      end: end.toISOString(),
      wearing: scents.wearing.trim(),
      fragrances: scents.fragrances.trim(),
      home: [...new Set(scents.rooms.map((room) => room.entity.trim()).filter(Boolean))],
    }),
  });

/** A scent's picture, by the query its entry carries. Undefined when it can't be fetched. */
export const getScentPicture = async (picture: string, signal?: AbortSignal): Promise<Blob | undefined> => {
  if (!picture) return undefined;
  try {
    return await (await apiRequest(`${BASE}/picture?${picture}`, { signal })).blob();
  } catch {
    return undefined;
  }
};

/** The entities of the user's Home Assistant that can name a scent, and its to-do lists. */
export const listScentEntities = async () => (await apiJSON<{ entities: ScentEntity[] }>(`${BASE}/entities`)).entities;

/** What in the user's Home Assistant looks like it holds their scents: a guess from how the entities are named. */
export const detectScents = () => apiJSON<ScentSettings>(`${BASE}/detect`);
