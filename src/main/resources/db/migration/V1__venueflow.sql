create schema if not exists venueflow;
revoke all on schema venueflow from public;
set local search_path = venueflow,pg_catalog;

create table profiles(
 id uuid primary key, email text not null unique, display_name text not null default '',
 suspended boolean not null default false, created_at timestamptz not null default now()
);
create table workspaces(
 id uuid primary key default gen_random_uuid(), name text not null, kind text not null check(kind in ('Personal','Business','Venue')),
 country text not null, currency char(3) not null, zone text not null, contact jsonb not null,
 suspended boolean not null default false, created_at timestamptz default now()
);
create table members(
 workspace uuid references workspaces on delete cascade,
 actor uuid references profiles on delete cascade, role text not null check(role in ('Owner','Admin','Manager','Designer','Guest','Finance','Viewer')),
 primary key(workspace,actor)
);
create index members_actor on members(actor);
create table invitations(
 id uuid primary key default gen_random_uuid(), workspace uuid references workspaces on delete cascade not null,
 email text not null, role text not null check(role in ('Admin','Manager','Designer','Guest','Finance','Viewer')),
 expires timestamptz default now()+interval '7 days', unique(workspace,email)
);
create index invitations_email on invitations(email);
create table events(
 id uuid primary key default gen_random_uuid(), workspace uuid references workspaces on delete cascade not null,
 revision int not null default 1, slug text unique, published int,
 archived boolean not null default false, updated_at timestamptz default now(),
 check (published is null or (not archived and slug is not null and published<=revision))
);
create index events_workspace on events(workspace,updated_at desc);
create table revisions(
 event uuid references events on delete cascade, revision int check(revision>0),
 author uuid references profiles, saved_at timestamptz not null default now(),
 document jsonb not null check(jsonb_typeof(document->'scene')='object'), primary key(event,revision)
);
alter table events add constraint live_version foreign key(id,published) references revisions(event,revision) deferrable initially deferred;
alter table events add constraint draft_version foreign key(id,revision) references revisions(event,revision) deferrable initially deferred;
create table guests(
 event uuid references events on delete cascade, id uuid, name text not null, code uuid not null,
 table_id text, seat int check(seat>0), details jsonb not null, primary key(event,id), unique(event,code),
 unique(event,table_id,seat), check((table_id is null)=(seat is null))
);
create table live_seats(
 event uuid references events on delete cascade, guest uuid, name text not null, code uuid not null, table_id text, seat int,
 intro text, primary key(event,guest), unique(event,code), unique(event,table_id,seat)
);
create index live_names on live_seats(event,lower(name) text_pattern_ops);
create table attendance(
 event uuid references events on delete cascade, guest uuid, checked_at timestamptz not null default now(), primary key(event,guest)
);
create table photos(
 id uuid primary key default gen_random_uuid(), event uuid references events on delete cascade not null,
 guest uuid not null, state text not null default 'Pending' check(state in ('Pending','Approved','Rejected')),
 jpeg bytea not null check(octet_length(jpeg)<=3000000), uploaded timestamptz not null default now()
);
create index photos_event on photos(event,state,uploaded desc);
create table audit(
 id bigint generated always as identity primary key, actor uuid, workspace uuid references workspaces on delete cascade,
 action text not null, subject uuid, at timestamptz not null default now()
);
create index audit_workspace on audit(workspace,at desc);
create table plans(
 id uuid primary key default gen_random_uuid(), name text unique not null, currency char(3) not null,
 price numeric(16,2) not null check(price>=0), months integer not null check(months in (1,12)),
 max_events int not null check(max_events>0), max_guests int not null check(max_guests>0), active boolean default true
);
create table orders(
 id uuid primary key default gen_random_uuid(), workspace uuid not null references workspaces,
 request uuid not null, plan uuid references plans, amount numeric(16,2) not null check(amount>0),
 currency char(3) not null, status text default 'Pending' check(status in ('Pending','Paid','Failed','Refunded')),
 provider_ref text unique, created timestamptz not null default now(), unique(workspace,request)
);
create table subscriptions(
 workspace uuid primary key references workspaces, plan uuid not null references plans, expires timestamptz not null
);
create table ledger(
 id bigint generated always as identity primary key, workspace uuid not null references workspaces,
 reference text unique not null, amount numeric(16,2) not null check(amount<>0), currency char(3) not null,
 reason text not null, created timestamptz default now()
);
create index ledger_workspace on ledger(workspace,created desc);
create table outbox(
 id uuid primary key default gen_random_uuid(), event uuid not null references events on delete cascade, guest uuid not null,
 channel text not null check(channel in ('SMS','WhatsApp','Email')), message text not null, destination text not null,
 cost numeric(16,2) not null check(cost>=0), currency char(3) not null, request uuid not null, due timestamptz not null,
 status text default 'Queued', provider_ref text unique, unique(event,request,guest,channel)
);
create index pending_messages on outbox(due) where status='Queued';
-- Only the server-side schema owner can access application tables. No Data API policies or grants.
do $$
declare item text;
begin
 for item in select tablename from pg_tables where schemaname='venueflow' and tablename<>'flyway_schema_history'
 loop
  execute format('alter table venueflow.%I enable row level security',item);
  execute format('revoke all on table venueflow.%I from public',item);
 end loop;
end $$;
