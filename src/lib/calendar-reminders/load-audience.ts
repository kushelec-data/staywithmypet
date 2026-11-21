import { normalizeMarketingEmail } from "@/lib/email-campaigns/marketing-consent";
import { reminderLocaleFromMetadata } from "@/lib/profile-completion-reminders/locale";
import { needsRoleOnboarding, type ProfileRow } from "@/lib/profile-utils";
import type { ProfileRole } from "@/lib/profile-setup";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingRelationError, isPostgrestError } from "@/lib/supabase-errors";
import { classifyCalendarDates, friendCalendarDates, isPublishedPet, maxCalendarDate, petCalendarDates, todayIsoInTimeZone } from "./dates";
import type { CalendarDateClass, CalendarReminderUser } from "./types";

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

const PROFILE_SELECT =
  "id, display_name, role, active_mode, role_chosen_at, is_public, details, created_at, updated_at, first_public_at";
const PROFILE_SELECT_MIN =
  "id, display_name, role, active_mode, role_chosen_at, is_public, details, created_at, updated_at";
const PET_SELECT =
  "id, owner_id, name, availability_dates, details, is_public, is_active, created_at, updated_at";

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") return String((error as { message?: unknown }).message ?? error);
  return String(error);
}

async function paginateSelect(admin: AdminClient, table: string, select: string) {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from(table).select(select).range(from, from + 999);
    if (error) throw error;
    const batch = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  return rows;
}

async function listAuthUsers(admin: AdminClient) {
  const users: Array<{
    id: string;
    email: string | null;
    createdAt: string | null;
    banned: boolean;
    lastSignInAt: string | null;
    metadata: Record<string, unknown>;
  }> = [];
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const batch = data.users ?? [];
    for (const user of batch) {
      const bannedUntil = (user as { banned_until?: string | null }).banned_until;
      users.push({
        id: user.id,
        email: user.email?.trim() || null,
        createdAt: user.created_at ?? null,
        lastSignInAt: user.last_sign_in_at ?? null,
        banned: Boolean(bannedUntil && Date.parse(bannedUntil) > Date.now()),
        metadata: (user.user_metadata ?? {}) as Record<string, unknown>,
      });
    }
    if (batch.length < 1000) break;
    page += 1;
  }
  return users;
}

function stringMeta(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isParentRole(role: ProfileRole | null): boolean {
  return role === "pet_parent" || role === "both";
}
function isFriendRole(role: ProfileRole | null): boolean {
  return role === "pet_friend" || role === "both";
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function loadUnsubscribed(admin: AdminClient, emails: string[]): Promise<Set<string>> {
  const unique = [...new Set(emails.map(normalizeMarketingEmail).filter(Boolean))];
  const set = new Set<string>();
  if (unique.length === 0) return set;
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const { data, error } = await admin.from("email_marketing_unsubscribes").select("email").in("email", chunk);
    if (error) break;
    for (const row of data ?? []) {
      const email = normalizeMarketingEmail(String(row.email ?? ""));
      if (email) set.add(email);
    }
  }
  return set;
}

async function loadLastEngagement(admin: AdminClient): Promise<Map<string, Date>> {
  const map = new Map<string, Date>();
  const tables = [
    "profile_completion_reminder_events",
    "listing_profile_completion_events",
    "role_selection_reminder_events",
    "calendar_reminder_events",
  ];
  for (const table of tables) {
    const { data, error } = await admin.from(table).select("user_id, sent_at, status").eq("status", "sent");
    if (error) {
      if (isPostgrestError(error) && isMissingRelationError(error)) continue;
      continue;
    }
    for (const row of data ?? []) {
      const userId = String(row.user_id ?? "");
      const at = parseDate(row.sent_at);
      if (!userId || !at) continue;
      const prev = map.get(userId);
      if (!prev || at > prev) map.set(userId, at);
    }
  }
  return map;
}

async function loadLastActivity(admin: AdminClient): Promise<Map<string, Date>> {
  const map = new Map<string, Date>();
  const { data, error } = await admin.from("user_activity_events").select("user_id, created_at");
  if (error) return map;
  for (const row of data ?? []) {
    const userId = String(row.user_id ?? "");
    const at = parseDate(row.created_at);
    if (!userId || !at) continue;
    const prev = map.get(userId);
    if (!prev || at > prev) map.set(userId, at);
  }
  return map;
}

export function buildCalendarReminderUser(input: {
  userId: string;
  email: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
  banned: boolean;
  metadata: Record<string, unknown>;
  profile: Record<string, unknown> | null;
  pets: Record<string, unknown>[];
  unsubscribed: boolean;
  lastEngagementAt: Date | null;
  lastActivityAt: Date | null;
  todayIso: string;
}): CalendarReminderUser {
  const profile = (input.profile as ProfileRow | null) ?? null;
  const rolePending = needsRoleOnboarding(profile);
  const roleRaw = profile?.role;
  const role =
    roleRaw === "pet_parent" || roleRaw === "pet_friend" || roleRaw === "both" ? roleRaw : null;
  const activeMode =
    profile?.active_mode === "pet_parent" || profile?.active_mode === "pet_friend"
      ? profile.active_mode
      : null;
  const publishedPets = input.pets.filter(isPublishedPet);
  const parentDates = publishedPets.flatMap(petCalendarDates);
  const friendDates = friendCalendarDates(profile?.details);
  const parentCalendarClass: CalendarDateClass | "no_published_pet" =
    !isParentRole(role) || rolePending
      ? "empty"
      : publishedPets.length === 0
        ? "no_published_pet"
        : classifyCalendarDates(parentDates, input.todayIso);
  const friendCalendarClass = classifyCalendarDates(friendDates, input.todayIso);
  const needsParentReminder =
    !rolePending && isParentRole(role) && parentCalendarClass === "empty";
  const needsFriendReminder =
    !rolePending && isFriendRole(role) && friendCalendarClass === "empty";
  const firstPublicAt =
    parseDate((input.profile as { first_public_at?: unknown } | null)?.first_public_at) ?? null;
  const activityCandidates = [input.lastActivityAt, parseDate(input.lastSignInAt)].filter(
    (value): value is Date => Boolean(value),
  );
  const lastMeaningfulActivityAt =
    activityCandidates.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const registeredAt = new Date(
    input.createdAt || (typeof input.profile?.created_at === "string" ? input.profile.created_at : 0),
  );

  return {
    userId: input.userId,
    email: input.email,
    registeredAt: Number.isNaN(registeredAt.getTime()) ? new Date(0) : registeredAt,
    firstPublicAt,
    role,
    activeMode,
    displayName: profile ? String(profile.display_name ?? "").trim() || null : null,
    givenName: stringMeta(input.metadata, "given_name") ?? stringMeta(input.metadata, "first_name"),
    fullName: stringMeta(input.metadata, "full_name"),
    metadataName: stringMeta(input.metadata, "name"),
    locale: reminderLocaleFromMetadata(input.metadata),
    banned: input.banned,
    hasAccount: true,
    hasProfile: Boolean(profile),
    isPublic: profile?.is_public !== false,
    rolePending,
    unsubscribed: input.unsubscribed,
    lastEngagementAt: input.lastEngagementAt,
    lastMeaningfulActivityAt,
    publishedPetCount: publishedPets.length,
    parentCalendarClass,
    friendCalendarClass,
    parentCalendarMaxDate: maxCalendarDate(parentDates),
    friendCalendarMaxDate: maxCalendarDate(friendDates),
    needsParentReminder,
    needsFriendReminder,
  };
}

export async function recheckCalendarStillEligible(
  admin: AdminClient,
  user: CalendarReminderUser,
  emailRole: "pet_parent" | "pet_friend",
): Promise<"eligible" | "populated" | "private" | "unconfirmed" | "unsubscribed"> {
  let profileSelect = PROFILE_SELECT;
  let profileRes = await admin.from("profiles").select(profileSelect).eq("id", user.userId).maybeSingle();
  if (profileRes.error && /first_public_at/i.test(profileRes.error.message ?? "")) {
    profileSelect = PROFILE_SELECT_MIN;
    profileRes = await admin.from("profiles").select(profileSelect).eq("id", user.userId).maybeSingle();
  }
  if (profileRes.error) throw profileRes.error;

  const pets = await admin.from("pets").select(PET_SELECT).eq("owner_id", user.userId);
  if (pets.error) throw pets.error;

  let unsubscribed = user.unsubscribed;
  if (user.email) {
    const map = await loadUnsubscribed(admin, [user.email]);
    unsubscribed = map.has(normalizeMarketingEmail(user.email));
  }

  const refreshed = buildCalendarReminderUser({
    userId: user.userId,
    email: user.email,
    createdAt: user.registeredAt.toISOString(),
    lastSignInAt: user.lastMeaningfulActivityAt?.toISOString() ?? null,
    banned: user.banned,
    metadata: {},
    profile: (profileRes.data as Record<string, unknown> | null) ?? null,
    pets: (pets.data ?? []) as unknown as Record<string, unknown>[],
    unsubscribed,
    lastEngagementAt: user.lastEngagementAt,
    lastActivityAt: user.lastMeaningfulActivityAt,
    todayIso: todayIsoInTimeZone(),
  });
  if (unsubscribed) return "unsubscribed";
  if (!refreshed.isPublic) return "private";
  if (refreshed.rolePending) return "unconfirmed";
  if (emailRole === "pet_parent" && !refreshed.needsParentReminder) return "populated";
  if (emailRole === "pet_friend" && !refreshed.needsFriendReminder) return "populated";
  return "eligible";
}

export async function loadCalendarReminderAudience(): Promise<CalendarReminderUser[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const todayIso = todayIsoInTimeZone();

  let profileRows: Record<string, unknown>[] = [];
  try {
    profileRows = await paginateSelect(admin, "profiles", PROFILE_SELECT);
  } catch (error) {
    if (!/first_public_at|column/i.test(errorText(error))) throw error;
    profileRows = await paginateSelect(admin, "profiles", PROFILE_SELECT_MIN);
  }

  const [authUsers, petRows, lastEngagement, lastActivity] = await Promise.all([
    listAuthUsers(admin),
    paginateSelect(admin, "pets", PET_SELECT),
    loadLastEngagement(admin),
    loadLastActivity(admin),
  ]);
  const unsubscribed = await loadUnsubscribed(
    admin,
    authUsers.map((user) => user.email).filter((email): email is string => Boolean(email)),
  );

  const profiles = new Map(profileRows.map((row) => [String(row.id), row]));
  const petsByOwner = new Map<string, Record<string, unknown>[]>();
  for (const row of petRows) {
    const ownerId = String(row.owner_id ?? "");
    if (!ownerId) continue;
    const list = petsByOwner.get(ownerId) ?? [];
    list.push(row);
    petsByOwner.set(ownerId, list);
  }

  return authUsers.map((user) =>
    buildCalendarReminderUser({
      userId: user.id,
      email: user.email,
      createdAt: user.createdAt,
      lastSignInAt: user.lastSignInAt,
      banned: user.banned,
      metadata: user.metadata,
      profile: profiles.get(user.id) ?? null,
      pets: petsByOwner.get(user.id) ?? [],
      unsubscribed: user.email ? unsubscribed.has(normalizeMarketingEmail(user.email)) : false,
      lastEngagementAt: lastEngagement.get(user.id) ?? null,
      lastActivityAt: lastActivity.get(user.id) ?? null,
      todayIso,
    }),
  );
}
