-- Isolated calendar reminder campaign (calendar_reminder_v1).
-- Independent from profile_completion_reminder_*, listing_profile_completion_events,
-- role_selection_reminder_events, and email_campaigns.
-- Service-role only. Reminder 1 is the only sendable stage until later copy is approved.
-- Retry only failed_before_acceptance. Never auto-retry sending or outcome_unknown.

alter table public.profiles
  add column if not exists first_public_at timestamptz;

comment on column public.profiles.first_public_at is
  'First time this profile became public. Set by trigger; never guessed from registration.';

create or replace function public.touch_profile_first_public_at()
returns trigger
language plpgsql
as $$
begin
  if new.is_public is true and new.first_public_at is null then
    if tg_op = 'INSERT' or old.is_public is distinct from true then
      new.first_public_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_touch_first_public_at on public.profiles;
create trigger profiles_touch_first_public_at
  before insert or update of is_public
  on public.profiles
  for each row
  execute function public.touch_profile_first_public_at();

create table if not exists public.calendar_reminder_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id text not null default 'calendar_reminder_v1',
  email_role text not null check (email_role in ('pet_parent', 'pet_friend')),
  stage text not null check (stage in (
    'first',
    'second',
    'third',
    'recurring',
    'expired_calendar'
  )),
  unique_key text not null unique,
  status text not null check (status in (
    'pending',
    'sending',
    'sent',
    'skipped',
    'failed_before_acceptance',
    'outcome_unknown'
  )),
  skip_reason text,
  locale text,
  cohort text check (cohort in ('organic', 'historical')),
  scheduled_for timestamptz not null,
  claimed_at timestamptz,
  sent_at timestamptz,
  attempt_count integer not null default 0,
  last_error text,
  smtp_message_id text,
  smtp_response text,
  smtp_accepted_count integer,
  smtp_rejected_count integer,
  calendar_max_date date,
  calendar_empty_at timestamptz,
  attributed_care_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists calendar_reminder_events_status_idx
  on public.calendar_reminder_events (status, scheduled_for);

create index if not exists calendar_reminder_events_sent_at_idx
  on public.calendar_reminder_events (sent_at);

create index if not exists calendar_reminder_events_user_stage_idx
  on public.calendar_reminder_events (user_id, email_role, stage);

create table if not exists public.calendar_reminder_sequences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  campaign_id text not null default 'calendar_reminder_v1',
  first_public_at timestamptz,
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  last_stage text,
  last_email_role text,
  last_calendar_max_date date,
  last_care_request_id uuid,
  last_meaningful_activity_at timestamptz,
  calendar_populated_at timestamptz,
  paused_inactive_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.calendar_reminder_events enable row level security;
alter table public.calendar_reminder_sequences enable row level security;

revoke all on table public.calendar_reminder_events from anon, authenticated;
revoke all on table public.calendar_reminder_sequences from anon, authenticated;
