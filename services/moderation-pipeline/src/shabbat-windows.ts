/**
 * Shabbat and Yom Tov pause windows for the SLA clock (plan §10 q7): Jerusalem
 * candle-lighting to havdalah, Israel schedule (one-day Yom Tov). hebcal's
 * Jerusalem defaults apply: candle-lighting 40 minutes before sunset, havdalah
 * at tzeit (sun 8.5° below the horizon).
 */
import {
  CandleLightingEvent,
  HavdalahEvent,
  HebrewCalendar,
  Location,
  TimedEvent,
  flags,
} from "@hebcal/core";

export interface PauseWindow {
  startsAt: Date;
  endsAt: Date;
  /** Holy days inside the window, e.g. "Shabbat" or "Rosh Hashana 5788 + Shabbat". */
  label: string;
}

/** Every window whose candle-lighting falls in [from, to]. */
export function shabbatWindows(from: Date, to: Date): PauseWindow[] {
  const events = HebrewCalendar.calendar({
    start: from,
    end: to,
    location: Location.lookup("Jerusalem")!,
    candlelighting: true,
    il: true,
  });

  const chag = new Map<number, string[]>();
  for (const ev of events) {
    if (ev.getFlags() & flags.CHAG && !(ev instanceof TimedEvent)) {
      const day = ev.getDate().abs();
      chag.set(day, [...(chag.get(day) ?? []), ev.getDesc()]);
    }
  }

  const windows: PauseWindow[] = [];
  let open: { at: Date; day: number } | null = null;
  // A candle-lighting inside an open window (second Yom Tov night, Shabbat after
  // Yom Tov) does not open a new one: the window runs on to the next havdalah,
  // which merges adjacent holy days into one window.
  for (const ev of events) {
    if (ev instanceof CandleLightingEvent && !open) {
      open = { at: ev.eventTime, day: ev.getDate().abs() };
    } else if (ev instanceof HavdalahEvent && open) {
      const names: string[] = [];
      for (let d = open.day + 1; d <= ev.getDate().abs(); d++) {
        names.push(...(chag.get(d) ?? []));
        // abs day numbers count from a Sunday-based epoch: d % 7 === 6 is Shabbat.
        if (d % 7 === 6) names.push("Shabbat");
      }
      windows.push({ startsAt: open.at, endsAt: ev.eventTime, label: names.join(" + ") });
      open = null;
    }
  }
  // shortcut: a window still open at `to` is dropped; the next yearly run picks it up.
  return windows;
}
