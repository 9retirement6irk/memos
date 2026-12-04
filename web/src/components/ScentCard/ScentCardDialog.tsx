import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, Field, Input, Spinner, Toggle, ToggleGroup } from "@usememos/ui";
import { useEffect, useMemo, useState } from "react";
import { dayRange, dayValue } from "@/components/DawarichRoute/RoutePickerDialog";
import { useJournalSettings } from "@/hooks/useJournalQueries";
import i18n from "@/i18n";
import { type DayScents, getDayScents, getScentPicture } from "@/lib/journal/scents";
import type { ScentRoom } from "@/lib/journal/settings";
import { drawScentCard, type ScentCardText } from "@/lib/scentCard";
import { useTranslate } from "@/utils/i18n";

/** Which scents a card shows. */
export type ScentShow = "both" | "personal" | "home";
const SHOWS: ScentShow[] = ["both", "personal", "home"];
const SHOW_KEY = "memos-scent-card-show";

/** The choice last made on this device; both to begin with. */
export const storedScentShow = (): ScentShow => {
  try {
    const stored = localStorage.getItem(SHOW_KEY);
    return SHOWS.includes(stored as ScentShow) ? (stored as ScentShow) : "both";
  } catch {
    return "both";
  }
};

const storeScentShow = (show: ScentShow) => {
  try {
    localStorage.setItem(SHOW_KEY, show);
  } catch {
    // Without storage the choice lasts as long as the dialog.
  }
};

interface CardWords {
  heading: string;
  wearing: string;
  home: string;
  date: string;
  time: (at: Date) => string;
}

/**
 * What the card says for the day's scents, and the pictures it needs, each once. What was worn
 * comes first, oldest first, so the most recent is at the bottom of its section; a section with
 * nothing in it is left out.
 */
export const scentCardText = (
  scents: DayScents,
  rooms: readonly ScentRoom[],
  show: ScentShow,
  words: CardWords,
): { text: ScentCardText; pictures: string[] } => {
  const pictures: string[] = [];
  const pictureOf = (query: string): number | undefined => {
    if (!query) return undefined;
    const known = pictures.indexOf(query);
    return known >= 0 ? known : pictures.push(query) - 1;
  };
  const sections: ScentCardText["sections"] = [];
  if (show !== "home" && scents.personal.length > 0) {
    sections.push({
      heading: words.wearing,
      rows: scents.personal.map((scent) => ({
        name: scent.name,
        detail: scent.brand,
        time: scent.at ? words.time(new Date(scent.at)) : "",
        color: "",
        picture: pictureOf(scent.picture),
      })),
    });
  }
  if (show !== "personal" && scents.home.length > 0) {
    sections.push({
      heading: words.home,
      rows: scents.home.map((scent) => ({
        name: scent.name,
        detail: rooms.find((room) => room.entity.trim() === scent.entity)?.label.trim() ?? "",
        time: "",
        color: scent.color,
        picture: pictureOf(scent.picture),
      })),
    });
  }
  return { text: { heading: words.heading, date: words.date, sections }, pictures };
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The day to start on, like the memo's own date. Today when absent. */
  day?: Date;
  /** Receives the drawn card as a PNG file. */
  onPick: (files: File[]) => void;
}

/**
 * Pick a day, and whether to show what you wore, what the house smelled of, or both, and attach
 * the day's scents as a picture. They are read from the user's own Home Assistant, from the
 * entities chosen in the settings.
 */
const ScentCardDialog = ({ open, onOpenChange, day, onPick }: Props) => {
  const t = useTranslate();
  const { settings } = useJournalSettings();
  const [dayText, setDayText] = useState(() => dayValue(day ?? new Date()));
  const [show, setShow] = useState<ScentShow>(storedScentShow);
  const [preview, setPreview] = useState<{ file: File; url: string } | undefined>();
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    if (open) setDayText(dayValue(day ?? new Date()));
  }, [open, day]);

  const range = dayRange(dayText);
  const scentsQuery = useQuery({
    queryKey: ["journal", "scents", dayText, settings.scents],
    queryFn: () => getDayScents(settings.scents, dayText, range?.start ?? new Date(0), range?.end ?? new Date(1)),
    enabled: open && Boolean(range),
    staleTime: 60 * 1000,
    retry: false,
  });

  const language = i18n.language || undefined;
  // As text, so the card is drawn again only when what it says changes.
  const heading = t("scents.card.heading");
  const wearing = t("scents.card.wearing");
  const home = t("scents.card.home");
  const card = useMemo(() => {
    if (!scentsQuery.data || !range) return undefined;
    const time = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" });
    const date = new Intl.DateTimeFormat(language, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const made = scentCardText(scentsQuery.data, settings.scents.rooms, show, {
      heading,
      wearing,
      home,
      date: date.format(range.start),
      time: (at) => time.format(at),
    });
    return made.text.sections.length > 0 ? made : undefined;
  }, [scentsQuery.data, range?.start.getTime(), settings.scents.rooms, show, language, heading, wearing, home]);

  useEffect(() => {
    if (!open || !card) {
      setPreview(undefined);
      return;
    }
    const controller = new AbortController();
    setDrawing(true);
    void Promise.all(card.pictures.map((picture) => getScentPicture(picture, controller.signal)))
      .then((pictures) => drawScentCard(card.text, pictures, `scents-${dayText}.png`))
      .then((file) => {
        if (controller.signal.aborted) return;
        setPreview(file ? { file, url: URL.createObjectURL(file) } : undefined);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDrawing(false);
      });
    return () => controller.abort();
  }, [open, card, dayText]);

  // Each preview's object URL is let go when the next replaces it.
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview.url) : undefined), [preview]);

  const failure = scentsQuery.error;
  const empty = !scentsQuery.isLoading && !failure && !card;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Popup className="sm:max-w-xl" closeLabel={t("common.close")}>
        <Dialog.Title>{t("scents.title")}</Dialog.Title>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <Field.Root className="w-44">
              <Field.Label>{t("dawarich.route.day")}</Field.Label>
              <Input type="date" required max={dayValue(new Date())} value={dayText} onChange={(event) => setDayText(event.target.value)} />
            </Field.Root>
            <ToggleGroup
              aria-label={t("scents.show")}
              value={[show]}
              // One choice always stays made: pressing the chosen item again keeps it.
              onValueChange={([next]) => {
                if (!next) return;
                setShow(next as ScentShow);
                storeScentShow(next as ScentShow);
              }}
            >
              <Toggle value="both">{t("scents.show-both")}</Toggle>
              <Toggle value="personal">{wearing}</Toggle>
              <Toggle value="home">{home}</Toggle>
            </ToggleGroup>
          </div>

          {scentsQuery.isLoading ? (
            <div className="flex h-40 items-center justify-center">
              <Spinner />
            </div>
          ) : failure ? (
            <p className="mu-body text-mu-danger">{failure.message}</p>
          ) : empty ? (
            <p className="mu-body text-mu-text-secondary">{t("scents.empty")}</p>
          ) : (
            <div className="flex min-h-40 max-h-[55vh] items-start justify-center overflow-y-auto rounded-mu-md bg-mu-well p-2">
              {preview ? (
                <img src={preview.url} alt={t("scents.preview")} className="w-full max-w-sm rounded-mu-sm" data-scent-preview />
              ) : (
                drawing && <Spinner />
              )}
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
            {t("dawarich.route.add")}
          </Button>
        </Dialog.Footer>
      </Dialog.Popup>
    </Dialog.Root>
  );
};

export default ScentCardDialog;
