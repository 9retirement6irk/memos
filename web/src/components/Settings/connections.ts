/**
 * The apps of the user's own that Memos connects to, each a tab of Settings > Connections.
 * A tab's address is `#connections/<key>`; `#connections` alone opens the first.
 */
export const CONNECTION_KEYS = ["immich", "dawarich", "mealie", "home-assistant"] as const;

export type ConnectionKey = (typeof CONNECTION_KEYS)[number];

export const CONNECTIONS_SECTION = "connections";

export const DEFAULT_CONNECTION: ConnectionKey = CONNECTION_KEYS[0];

const isConnectionKey = (value: string): value is ConnectionKey => (CONNECTION_KEYS as readonly string[]).includes(value);

/** The settings hash (without `#`) that opens a connection's tab. */
export const connectionHash = (key: ConnectionKey): string => `${CONNECTIONS_SECTION}/${key}`;

/**
 * What a settings hash (without `#`) names: the section, and the connection's tab when it is one.
 * Immich, Dawarich and Mealie were sections of their own, so their old addresses still open them.
 */
export const parseSettingHash = (hash: string): { section: string; connection?: ConnectionKey } => {
  const [section, tab = ""] = hash.split("/");
  if (section === CONNECTIONS_SECTION) return { section, connection: isConnectionKey(tab) ? tab : DEFAULT_CONNECTION };
  if (isConnectionKey(section)) return { section: CONNECTIONS_SECTION, connection: section };
  return { section };
};
