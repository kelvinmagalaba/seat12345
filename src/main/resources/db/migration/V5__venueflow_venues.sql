create table venueflow.venues (
 id uuid primary key default gen_random_uuid(),
 workspace uuid not null references venueflow.workspaces on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 100),
 version int not null check(version>0),
 scene jsonb not null check(jsonb_typeof(scene)='object'),
 created timestamptz not null default now(),
 unique(workspace,name,version)
);
alter table venueflow.venues enable row level security;
revoke all on table venueflow.venues from public;
create index venues_by_creation on venueflow.venues(workspace,created desc);
