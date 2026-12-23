create table venueflow.clients (
 workspace uuid references venueflow.workspaces on delete cascade,
 id uuid default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 120),
 contact text not null check(length(contact)<=250),
 primary key(workspace,id),unique(workspace,name)
);
alter table venueflow.clients enable row level security;
revoke all on table venueflow.clients from public;
alter table venueflow.events add column client uuid,
 add foreign key(workspace,client) references venueflow.clients(workspace,id);
create index events_by_client on venueflow.events(workspace,client);
create table venueflow.platform_settings (
 singleton boolean primary key default true check(singleton),
 allow_campaigns boolean not null default false,
 allow_purchases boolean not null default false,
 max_team int not null default 50 check(max_team between 1 and 10000)
);
alter table venueflow.platform_settings enable row level security;
revoke all on table venueflow.platform_settings from public;
insert into venueflow.platform_settings default values;
