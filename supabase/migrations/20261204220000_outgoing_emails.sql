-- Centralized outgoing email log for admin Email History and IMAP Sent filing.
-- Independent from reminder event tables, email_events, and email_campaigns.
-- Service-role only. Do not backfill historical rows (admin UI unions legacy tables).
-- SMTP 250 / smtp_accepted is not inbox delivery. confirmed_delivered is reserved for
-- a future provider DSN/webhook and must never be set from SMTP acceptance.

create table if not exists public.outgoing_emails (
  id uuid primary key default gen_random_uuid(),
  unique_key text not null unique,
  source_table text not null,
  source_event_id uuid,
  category text not null,
  template_version text,
  user_id uuid references public.profiles (id) on delete set null,
  recipient_email text not null,
  recipient_name text,
  recipient_role text,
  locale text,
  audience text not null check (audience in ('customer', 'internal')),
  subject text,
  html_body text,
  text_body text,
  body_kind text not null default 'snapshot'
    check (body_kind in ('snapshot', 'reconstructed', 'none')),
  body_retain_until timestamptz,
  body_purged_at timestamptz,
  from_header text,
  smtp_message_id text,
  smtp_response text,
  smtp_accepted_count integer,
  smtp_rejected_count integer,
  delivery_status text not null check (delivery_status in (
    'scheduled',
    'attempted',
    'smtp_accepted',
    'failed',
    'outcome_unknown',
    'bounced',
    'confirmed_delivered'
  )),
  failure_reason text,
  sent_at timestamptz,
  archive_status text not null default 'not_attempted'
    check (archive_status in (
      'not_attempted',
      'provider_auto_filed',
      'appended',
      'duplicate_skipped',
      'failed',
      'disabled',
      'ineligible'
    )),
  archive_mailbox text,
  archive_error text,
  archived_at timestamptz,
  rfc822_sha256 text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists outgoing_emails_sent_at_idx
  on public.outgoing_emails (sent_at desc);

create index if not exists outgoing_emails_recipient_email_idx
  on public.outgoing_emails (recipient_email);

create index if not exists outgoing_emails_category_idx
  on public.outgoing_emails (category);

create index if not exists outgoing_emails_smtp_message_id_idx
  on public.outgoing_emails (smtp_message_id);

create index if not exists outgoing_emails_source_idx
  on public.outgoing_emails (source_table, source_event_id);

comment on table public.outgoing_emails is
  'Append-mostly outgoing mail log. Bodies retained 24 months then should be nulled. Never store password-reset or auth tokens. SMTP 250 is not delivery.';

comment on column public.outgoing_emails.delivery_status is
  'smtp_accepted means the SpaceMail SMTP server queued the message. confirmed_delivered requires a bounce/DSN/webhook, never SMTP 250.';

comment on column public.outgoing_emails.body_retain_until is
  'Full html/text snapshot retention. Default 24 months from insert. After this, hide and optionally null bodies.';

alter table public.outgoing_emails enable row level security;

revoke all on table public.outgoing_emails from anon, authenticated;
grant all on table public.outgoing_emails to service_role;
