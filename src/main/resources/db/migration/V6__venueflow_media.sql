alter table venueflow.photos alter column jpeg drop not null,
 add column object_path text unique,
 add column thumbnail bytea,
 add constraint photo_source check ((jpeg is null) <> (object_path is null));
create index photo_transfer on venueflow.photos(uploaded) where object_path is null;
create table venueflow.media_cleanup (
 object_path text primary key,
 queued timestamptz not null default now()
);
alter table venueflow.media_cleanup enable row level security;
revoke all on table venueflow.media_cleanup from public;
create function venueflow.queue_cleanup() returns trigger language plpgsql set search_path='' as $$
begin
 if old.object_path is not null then
   insert into venueflow.media_cleanup(object_path) values(old.object_path) on conflict do nothing;
 end if;
 return old;
end;
$$;
revoke execute on function venueflow.queue_cleanup() from public;
create trigger photo_remove after delete on venueflow.photos for each row execute function venueflow.queue_cleanup();
