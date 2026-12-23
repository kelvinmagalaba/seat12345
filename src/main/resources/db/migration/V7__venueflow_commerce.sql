alter table venueflow.orders add column payer uuid references venueflow.profiles,
  add column description text, add column paid_at timestamptz;
create index order_payer on venueflow.orders(payer);
alter table venueflow.outbox add column claimed_at timestamptz,
  add column started_at timestamptz, add column version int,
  add column variables jsonb not null default '{}'::jsonb;
create table venueflow.templates (
  event uuid references venueflow.events on delete cascade,
  name text check(length(btrim(name)) between 1 and 80),
  body text not null check(length(btrim(body)) between 1 and 1499),
  primary key(event,name)
);
alter table venueflow.templates enable row level security;
revoke all on table venueflow.templates from public;
create table venueflow.delivery_events (
  reference text primary key,
  status text not null check(status in ('Delivered','Failed')),
  received timestamptz not null default now()
);
alter table venueflow.delivery_events enable row level security;
revoke all on table venueflow.delivery_events from public;
create table venueflow.suppressions (
 phone text primary key check (phone ~ '^[0-9]{7,15}$'),
 created timestamptz not null default now()
);
alter table venueflow.suppressions enable row level security;
revoke all on table venueflow.suppressions from public;
