import { describe, expect, it } from "vitest";
import { CALENDAR_FRIEND_CTA_PATH, CALENDAR_PARENT_CTA_PATH, CALENDAR_REMINDER_INTERNAL_TEST_SUBJECT_PREFIX } from "./config";
import { CALENDAR_REMINDER_1_COPY, calendarReminderGreeting } from "./copy";
import { buildCalendarReminder1Email, markCalendarInternalTestEmail } from "./templates";

describe("calendar reminder greetings", () => {
  it("uses Hi! and Tere! when the first name is missing", () => {
    expect(calendarReminderGreeting("en", null)).toBe("Hi!");
    expect(calendarReminderGreeting("et", null)).toBe("Tere!");
    expect(calendarReminderGreeting("en", "Hi")).toBe("Hi!");
    expect(calendarReminderGreeting("et", "Tere")).toBe("Tere!");
  });

  it("does not duplicate Hi or Tere", () => {
    expect(calendarReminderGreeting("en", "Alex")).toBe("Hi Alex!");
    expect(calendarReminderGreeting("et", "Mari")).toBe("Tere, Mari!");
  });
});

describe("calendar Reminder 1 templates", () => {
  it("preserves approved Pet Parent Estonian copy and calendar CTA", () => {
    const email = buildCalendarReminder1Email({ role: "pet_parent", locale: "et", firstName: "Mari" });
    const copy = CALENDAR_REMINDER_1_COPY.pet_parent.et;
    expect(email.subject).toBe(copy.subject);
    expect(email.html).toContain(copy.preheader);
    expect(email.html).toContain("Tere, Mari!");
    expect(email.html).toContain(copy.cta);
    expect(email.html).toContain(`https://www.staywithmypet.ee${CALENDAR_PARENT_CTA_PATH}`);
    expect(email.html).not.toContain("https://www.staywithmypet.ee</a>");
    expect(email.html).not.toContain('href="https://www.staywithmypet.ee/"');
  });

  it("preserves approved Pet Parent English copy", () => {
    const email = buildCalendarReminder1Email({ role: "pet_parent", locale: "en", firstName: "Alex" });
    const copy = CALENDAR_REMINDER_1_COPY.pet_parent.en;
    expect(email.subject).toBe(copy.subject);
    expect(email.html).toContain("Hi Alex!");
    expect(email.html).toContain(copy.cta);
    expect(email.html).toContain(`https://www.staywithmypet.ee${CALENDAR_PARENT_CTA_PATH}`);
    expect(email.html).not.toContain("Hi Hi!");
  });

  it("preserves approved Pet Friend Estonian copy and friend calendar CTA", () => {
    const email = buildCalendarReminder1Email({ role: "pet_friend", locale: "et", firstName: null });
    const copy = CALENDAR_REMINDER_1_COPY.pet_friend.et;
    expect(email.subject).toBe(copy.subject);
    expect(email.html).toContain(">Tere!</");
    expect(email.html).not.toContain("Tere, Tere!");
    expect(email.html).toContain(copy.cta);
    expect(email.html).toContain(`https://www.staywithmypet.ee${CALENDAR_FRIEND_CTA_PATH}`);
    expect(email.html).toContain("sa ei pea ootama, kuni mõni loomaomanik sinuga ühendust võtab!");
  });

  it("preserves approved Pet Friend English copy", () => {
    const email = buildCalendarReminder1Email({ role: "pet_friend", locale: "en", firstName: null });
    const copy = CALENDAR_REMINDER_1_COPY.pet_friend.en;
    expect(email.subject).toBe(copy.subject);
    expect(email.html).toContain(">Hi!</");
    expect(email.html).toContain(copy.cta);
    expect(email.html).toContain(`https://www.staywithmypet.ee${CALENDAR_FRIEND_CTA_PATH}`);
    expect(email.text).toContain(copy.extra);
  });

  it("marks internal tests without changing the calendar CTA", () => {
    const customer = buildCalendarReminder1Email({ role: "pet_parent", locale: "en", firstName: "Kush" });
    const internal = markCalendarInternalTestEmail(customer);
    expect(internal.subject.startsWith(CALENDAR_REMINDER_INTERNAL_TEST_SUBJECT_PREFIX)).toBe(true);
    expect(internal.html).toContain("INTERNAL TEST ONLY");
    expect(internal.html).toContain(`https://www.staywithmypet.ee${CALENDAR_PARENT_CTA_PATH}`);
  });
});
