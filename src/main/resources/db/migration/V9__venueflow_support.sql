create table venueflow.enquiries (
 id uuid primary key default gen_random_uuid(),
 email text not null check(length(email) between 5 and 254),
 message text not null check(length(btrim(message)) between 5 and 1500),
 created timestamptz not null default now()
);
alter table venueflow.enquiries enable row level security;
revoke all on table venueflow.enquiries from public;
create index enquiries_recent on venueflow.enquiries(created desc);
