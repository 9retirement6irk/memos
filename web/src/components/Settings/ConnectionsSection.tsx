import { Tabs } from "@usememos/ui";
import { ChefHatIcon, HouseIcon, ImagesIcon, type LucideIcon, RouteIcon } from "lucide-react";
import type { ComponentType } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ROUTES } from "@/router/routes";
import { useTranslate } from "@/utils/i18n";
import { CONNECTION_KEYS, type ConnectionKey, connectionHash, DEFAULT_CONNECTION, parseSettingHash } from "./connections";
import DawarichSection from "./DawarichSection";
import HomeAssistantSection from "./HomeAssistantSection";
import ImmichSection from "./ImmichSection";
import MealieSection from "./MealieSection";

const CONNECTIONS: Record<ConnectionKey, { icon: LucideIcon; component: ComponentType }> = {
  immich: { icon: ImagesIcon, component: ImmichSection },
  dawarich: { icon: RouteIcon, component: DawarichSection },
  mealie: { icon: ChefHatIcon, component: MealieSection },
  "home-assistant": { icon: HouseIcon, component: HomeAssistantSection },
};

/**
 * The user's own connections to other apps, one tab each. The open tab is part of the page's
 * address, so a link can point at one and Back returns to the tab before.
 */
const ConnectionsSection = () => {
  const t = useTranslate();
  const location = useLocation();
  const navigate = useNavigate();
  const current = parseSettingHash(location.hash.slice(1)).connection ?? DEFAULT_CONNECTION;

  return (
    <Tabs.Root
      value={current}
      onValueChange={(next) => navigate(`${ROUTES.SETTING}#${connectionHash(next as ConnectionKey)}`)}
      className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-4"
    >
      <Tabs.List aria-label={t("setting.connections.label")} className="max-w-full overflow-x-auto">
        {CONNECTION_KEYS.map((key) => {
          const Icon = CONNECTIONS[key].icon;
          return (
            // Names stay on one line; on a narrow screen the row scrolls sideways instead.
            <Tabs.Tab key={key} value={key} icon={<Icon />} className="shrink-0 whitespace-nowrap">
              {t(`setting.${key}.label`)}
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
      {CONNECTION_KEYS.map((key) => {
        const Connection = CONNECTIONS[key].component;
        return (
          <Tabs.Panel key={key} value={key}>
            <Connection />
          </Tabs.Panel>
        );
      })}
    </Tabs.Root>
  );
};

export default ConnectionsSection;
