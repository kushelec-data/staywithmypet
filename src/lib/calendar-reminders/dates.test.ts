import { describe, expect, it } from "vitest";
import { classifyCalendarDates, maxCalendarDate, todayIsoInTimeZone } from "./dates";

describe("calendar date classification", () => {
  it("treats a missing selected_dates array as empty, not unknown", () => {
    expect(classifyCalendarDates([], "2026-11-21")).toBe("empty");
    expect(classifyCalendarDates(["2026-11-21", "2026-12-01"], "2026-11-21")).toBe("upcoming");
    expect(classifyCalendarDates(["2026-11-01"], "2026-11-21")).toBe("expired");
    expect(maxCalendarDate(["2026-11-01", "2026-10-02"])).toBe("2026-11-01");
  });

  it("uses Europe/Tallinn for today", () => {
    expect(todayIsoInTimeZone(new Date("2026-11-21T21:30:00.000Z"))).toBe("2026-11-21");
    expect(todayIsoInTimeZone(new Date("2026-11-21T22:30:00.000Z"))).toBe("2026-11-22");
  });
});
