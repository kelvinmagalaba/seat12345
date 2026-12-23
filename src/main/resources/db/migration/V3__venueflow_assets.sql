create table venueflow.assets (
 id uuid primary key default gen_random_uuid(),
 name text not null, category text not null, version int not null check(version>0),
 state text not null default 'Draft' check(state in ('Draft','Published','Archived')),
 mesh jsonb not null, triangles int not null check(triangles between 1 and 20000),
 created timestamptz not null default now(), unique(name,version)
);
alter table venueflow.assets enable row level security;
revoke all on table venueflow.assets from public;
create index asset_catalog on venueflow.assets(category,name) where state='Published';
