import { absoluteUrl, ctaButton, escapeHtml, paragraph, wrapEmail } from "@/lib/emails/layout";
import type { EmailTemplate } from "@/lib/emails/types";
import { INTERNAL_TEST_BANNER } from "@/lib/profile-completion-reminders/templates";
import type { ReminderEmailRole, ReminderLocale } from "@/lib/profile-completion-reminders/types";
import { CALENDAR_REMINDER_INTERNAL_TEST_SUBJECT_PREFIX, calendarReminderCtaPath } from "./config";
import { calendarReminder1Copy, calendarReminderGreeting } from "./copy";

function headingHtml(text: string): string {
  return `<p style="margin:20px 0 12px;font-size:16px;line-height:1.5;color:#1a6b5c;font-weight:700;"><strong>${escapeHtml(text)}</strong></p>`;
}

export function calendarReminderCtaUrl(role: ReminderEmailRole): string {
  return absoluteUrl(calendarReminderCtaPath(role));
}

export function buildCalendarReminder1Email(input: {
  role: ReminderEmailRole;
  locale: ReminderLocale;
  firstName: string | null;
}): EmailTemplate {
  const copy = calendarReminder1Copy(input.role, input.locale);
  const greeting = calendarReminderGreeting(input.locale, input.firstName);
  const ctaHref = calendarReminderCtaUrl(input.role);
  const boldNeedle = "sa ei pea ootama, kuni mõni loomaomanik sinuga ühendust võtab!";
  const browseHtml = copy.browse.includes(boldNeedle)
    ? paragraph(
        escapeHtml(copy.browse).replace(escapeHtml(boldNeedle), `<strong>${escapeHtml(boldNeedle)}</strong>`),
      )
    : paragraph(escapeHtml(copy.browse));

  const parts: string[] = [
    paragraph(escapeHtml(greeting)),
    paragraph(escapeHtml(copy.intro)),
    paragraph(escapeHtml(copy.noticed)),
    headingHtml(copy.heading),
    paragraph(escapeHtml(copy.walk)),
    browseHtml,
  ];
  if (copy.extra) parts.push(paragraph(escapeHtml(copy.extra)));
  parts.push(ctaButton(copy.cta, ctaHref));
  parts.push(paragraph(escapeHtml(copy.closer)));
  const signature = copy.signOff
    .map((line) => (line === "Stay With My Pet tiim" ? `<strong>${escapeHtml(line)}</strong>` : escapeHtml(line)))
    .join("<br />");
  parts.push(`<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:#666;">${signature}</p>`);
  parts.push(
    `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#666;font-style:italic;">${escapeHtml(copy.tagline)}</p>`,
  );

  const html = wrapEmail(parts.join(""), copy.subject, {
    includeFooter: false,
    preheader: copy.preheader,
  });

  const text = [
    greeting,
    "",
    copy.intro,
    "",
    copy.noticed,
    "",
    copy.heading,
    copy.walk,
    copy.browse,
    copy.extra,
    "",
    `${copy.cta}: ${ctaHref}`,
    "",
    copy.closer,
    "",
    ...copy.signOff,
    copy.tagline,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  return { subject: copy.subject, html, text };
}

export function markCalendarInternalTestEmail(template: EmailTemplate): EmailTemplate {
  const bannerHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td bgcolor="#fff3cd" style="background-color:#fff3cd;padding:12px 16px;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;line-height:1.4;color:#664d03;font-weight:700;">${escapeHtml(INTERNAL_TEST_BANNER)}</td></tr></table>`;
  return {
    subject: `${CALENDAR_REMINDER_INTERNAL_TEST_SUBJECT_PREFIX} ${template.subject}`,
    html: template.html.replace(/<body([^>]*)>/i, `<body$1>${bannerHtml}`),
    text: `${INTERNAL_TEST_BANNER}\n\n${template.text}`,
  };
}
