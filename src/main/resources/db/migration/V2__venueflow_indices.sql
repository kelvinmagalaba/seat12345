create index event_draft_revision on venueflow.events(id,revision);
create index event_live_revision on venueflow.events(id,published);
create index orders_plan on venueflow.orders(plan);
create index subscriptions_plan on venueflow.subscriptions(plan);
create index revisions_author on venueflow.revisions(author);
create index outbox_history on venueflow.outbox(event,due desc);
create table venueflow.channel_rates(
 channel text not null check(channel in ('SMS','WhatsApp','Email')),
 currency char(3) not null, price numeric(16,2) not null check(price>=0),
 enabled boolean not null default false, primary key(channel,currency)
);
alter table venueflow.channel_rates enable row level security;
revoke all on table venueflow.channel_rates from public;
