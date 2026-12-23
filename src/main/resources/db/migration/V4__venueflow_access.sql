alter table venueflow.members add column restricted boolean not null default false,
  add constraint restricted_role check (not restricted or role in ('Manager','Designer','Guest','Viewer'));
alter table venueflow.invitations add column restricted boolean not null default false,
  add constraint restricted_invite check (not restricted or role in ('Manager','Designer','Guest','Viewer'));
alter table venueflow.events add unique (workspace,id);
create table venueflow.event_access (
  workspace uuid not null,
  actor uuid not null,
  event uuid not null,
  primary key(workspace,actor,event),
  foreign key(workspace,actor) references venueflow.members on delete cascade,
  foreign key(workspace,event) references venueflow.events(workspace,id) on delete cascade
);
create index access_by_event on venueflow.event_access(workspace,event);
alter table venueflow.event_access enable row level security;
revoke all on table venueflow.event_access from public;
