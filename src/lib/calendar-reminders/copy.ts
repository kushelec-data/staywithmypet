import type { ReminderEmailRole, ReminderLocale } from "@/lib/profile-completion-reminders/types";

export type CalendarReminderCopy = {
  subject: string;
  preheader: string;
  intro: string;
  noticed: string;
  heading: string;
  walk: string;
  browse: string;
  extra?: string;
  cta: string;
  closer: string;
  signOff: string[];
  tagline: string;
};

const PARENT_ET: CalendarReminderCopy = {
  subject: "Kas sinu lemmiku kalender on ajakohane? 🐾",
  preheader: "Uuenda kalendrit ja leia oma lemmikule uus sõber – kasvõi üheks jalutuskäiguks!",
  intro: "Kas oled juba mõelnud, millal sinu lemmik võiks vajada hoidmist, jalutuskäiku või lihtsalt toredat seltsi? 🐾",
  noticed:
    "Märkasime, et sinu lemmiku kalendris pole hetkel ühtegi hoiuvajadust märgitud. Kui lisad sinna sobivad päevad, on loomasõpradel lihtsam näha, millal sinu lemmik võiks nende seltsi vajada.",
  heading: "💙 Esimene samm ei pea olema suur!",
  walk: "Kui sa pole veel Stay With My Peti kaudu loomasõbraga kohtunud, võid alustuseks kokku leppida hoopis ühise jalutuskäigu. Nii saate rahulikult tutvuda ja näha, kuidas sinu lemmik uue inimesega klapib.",
  browse:
    "Ja mis kõige parem – sa ei pea ootama, kuni mõni loomasõber sinuga ühendust võtab! Võid ise sirvida loomasõprade profiile ja saata hoiutaotluse, kui leiad kellegi, kes võiks sinu lemmikule hästi sobida.",
  cta: "Uuenda oma lemmiku kalendrit",
  closer: "Võib-olla on sinu lemmiku järgmine hea sõber juba siinsamas ootamas! 🐶",
  signOff: ["Soojade tervitustega", "Stay With My Pet tiim 🩵"],
  tagline: "Rohkem armastust. Vähem üksindust. Nii lemmikloomadele kui inimestele.",
};

const PARENT_EN: CalendarReminderCopy = {
  subject: "Is your pet’s calendar up to date? 🐾",
  preheader: "Update your calendar and find your pet a new friend – even if it's just for a walk!",
  intro:
    "Have you thought about when your pet might need some care, a walk, or simply a little extra company? 🐾",
  noticed:
    "We noticed that there are currently no care dates marked in your pet's calendar. By adding the days when your pet might need some company, you'll make it easier for Pet Friends to see when they could lend a helping hand.",
  heading: "💙 The first step doesn't have to be a big one!",
  walk: "If you haven't met a Pet Friend through Stay With My Pet yet, why not start with a walk together? It's a relaxed way to get to know each other and see how your pet gets along with someone new.",
  browse:
    "And the best part? You don't have to wait for a Pet Friend to reach out to you! You can browse Pet Friend profiles and send a care request yourself when you find someone who might be a great match for your pet.",
  cta: "Update your pet's calendar",
  closer: "Your pet's next great friend might already be waiting right here! 🐶",
  signOff: ["Warm wishes,", "The Stay With My Pet Team 🩵"],
  tagline: "More love. Less loneliness. For pets and people.",
};

const FRIEND_ET: CalendarReminderCopy = {
  subject: "Millal sul oleks aega ühele karvasele sõbrale? 🐶",
  preheader: "Märgi kalendrisse vabad päevad ja astu esimene samm uue sõpruse suunas!",
  intro: "Kas sinu kalendris leidub mõni vaba päev, mille võiksid veeta neljajalgse sõbra seltsis? 🐾",
  noticed:
    "Märkasime, et sinu kalendris pole hetkel ühtegi vaba päeva märgitud. Nii ei tea loomaomanikud, millal sa oleksid valmis nende lemmikuga aega veetma.",
  heading: "🐶 Alustuseks piisab kasvõi ühest jalutuskäigust!",
  walk: "Kui sa pole veel Stay With My Peti kaudu ühegi lemmikuga kohtunud, ei pea sa kohe pikemat hoiukohustust võtma. Võid alustada hoopis lühikesest jalutuskäigust koos loomaomanikuga, et omavahel tutvuda ja näha, kas sobite.",
  browse:
    "Ja mis kõige parem – sa ei pea ootama, kuni mõni loomaomanik sinuga ühendust võtab! Võid ise sirvida lemmikute profiile ja saata hoiutaotluse, kui leiad kellegi, kellega sooviksid aega veeta.",
  extra:
    "Sa ei pea olema saadaval iga päev ega võtma vastu kõiki soove. Märgi kalendrisse lihtsalt need päevad, mil sul võiks olla aega ja tahtmist mõne lemmikuga tegeleda.",
  cta: "Märgi kalendrisse oma vabad päevad",
  closer: "Kes teab – võib-olla saab ühest jalutuskäigust alguse üks väga eriline sõprus! 🩵",
  signOff: ["Soojade tervitustega", "Stay With My Pet tiim"],
  tagline: "Rohkem armastust. Vähem üksindust. Nii lemmikloomadele kui inimestele.",
};

const FRIEND_EN: CalendarReminderCopy = {
  subject: "When could you make time for a furry friend? 🐶",
  preheader: "Add your available days and take the first step towards a new friendship!",
  intro: "Do you have a free day or two that you'd love to spend with a four-legged friend? 🐾",
  noticed:
    "We noticed that there are currently no available days marked in your calendar. This means Pet Parents can't see when you might be happy to spend some time with their pets.",
  heading: "🐶 Even a simple walk is a great way to start!",
  walk: "If you haven't met a pet through Stay With My Pet yet, there's no need to commit to a longer stay right away. Why not start with a short walk together with the Pet Parent? It's a lovely, relaxed way to get to know each other and see if you're a good match.",
  browse:
    "And the best part? You don't have to wait for a Pet Parent to contact you! You can browse pet profiles and send a care request yourself when you find a furry friend you'd love to spend time with.",
  extra:
    "You don't need to be available every day or accept every request. Simply mark the days when you might have some free time and would enjoy spending it with a pet.",
  cta: "Add your available days",
  closer: "Who knows? One little walk could be the beginning of a very special friendship! 🩵",
  signOff: ["Warm wishes,", "The Stay With My Pet Team"],
  tagline: "More love. Less loneliness. For pets and people.",
};

export const CALENDAR_REMINDER_1_COPY: Record<
  ReminderEmailRole,
  Record<ReminderLocale, CalendarReminderCopy>
> = {
  pet_parent: { et: PARENT_ET, en: PARENT_EN },
  pet_friend: { et: FRIEND_ET, en: FRIEND_EN },
};

export function calendarReminder1Copy(
  role: ReminderEmailRole,
  locale: ReminderLocale,
): CalendarReminderCopy {
  return CALENDAR_REMINDER_1_COPY[role][locale];
}

export function calendarReminderGreeting(
  locale: ReminderLocale,
  firstName: string | null,
): string {
  const token = firstName?.trim() ?? "";
  const lower = token.toLowerCase();
  if (!token || lower === "hi" || lower === "tere") {
    return locale === "et" ? "Tere!" : "Hi!";
  }
  return locale === "et" ? `Tere, ${token}!` : `Hi ${token}!`;
}
