package africa.venueflow;

import static africa.venueflow.Access.*;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Events {

  final Access a;
  final JdbcTemplate db;
  final ObjectMapper json;

  final Updates updates;
  Events(Access a, ObjectMapper json, Updates updates) {
    this.updates=updates;
    this.a = a;
    db = a.db;
    this.json = json;
  }

  record Draft(
    UUID id,
    int revision,
    Integer published,
    boolean archived,
    String liveSlug,
    EventData data,
    List<UUID> checked
  ) {}

  record Change(int revision, EventData data) {}

  record Version(int revision) {}

  @GetMapping("/workspaces/{wid}/events")
  Object list(@PathVariable UUID wid) {
    a.role(wid);
    return db.queryForList(
      """
      select e.id,e.revision,e.published,e.archived,e.slug,d.document->>'name' as name,d.document->>'date' as date,
      d.document->>'venue' as venue,d.document->'scene'->>'theme' as theme,jsonb_array_length(d.document->'guests') as guests,
      (select count(*) from guests g where g.event=e.id and g.seat is not null) as seated
      from events e join revisions d on d.event=e.id and d.revision=e.revision where e.workspace=? and
      """ + VISIBLE + " order by updated_at desc",
      wid, a.user()
    );
  }

  EventData read(UUID id, int revision) {
    String source = db.queryForObject(
      "select document::text from revisions where event=? and revision=?",
      String.class,
      id,
      revision
    );
    try {
      return json.readValue(source, EventData.class);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  String encode(Object obj) {
    try {
      return json.writeValueAsString(obj);
    } catch (JsonProcessingException e) {
      throw new IllegalArgumentException(e);
    }
  }

  private EventData restrict(EventData data, String role) {
    if (!Set.of("Designer", "Viewer").contains(role)) return data;
    ObjectNode redacted = json.valueToTree(data);
    for (JsonNode node : redacted.withArray("guests")) {
      ObjectNode guest = (ObjectNode) node;
      guest
        .put("name", "Guest")
        .put("phone", "")
        .put("email", "")
        .put("group", "")
        .put("category", "")
        .put("notes", "")
        .put("intro", "")
        .put("accessibility", "")
        .put("optIn", false)
        .putNull("avoid")
        .putNull("code");
    }
    return json.convertValue(redacted, EventData.class);
  }

  @Transactional(readOnly = true)
  @GetMapping("/events/{id}")
  Draft draft(@PathVariable UUID id) {
    a.check(a.space(id), "Manager", "Designer", "Guest", "Viewer");
    var row = db.queryForMap("select * from events where id=?", id);
    int v = (int) row.get("revision");
    return new Draft(
      id,
      v,
      (Integer) row.get("published"),
      (boolean) row.get("archived"),
      (String) row.get("slug"),
      restrict(read(id, v), a.role((UUID) row.get("workspace"))),
      db.queryForList("select t.guest from attendance t join guests g on g.event=t.event and g.id=t.guest where t.event=?", UUID.class, id)
    );
  }

  void store(UUID id, int revision, EventData data) {
    require(data != null, "Missing event.");
    data.validate();
    var assets = data
      .scene()
      .objects()
      .stream()
      .map(EventData.Fixture::assetId)
      .filter(Objects::nonNull)
      .distinct()
      .toList();
    require(assets.size() <= 12, "Use at most 12 different custom models.");
    for (var asset : assets)
      require(
        Boolean.TRUE.equals(
          db.queryForObject(
            "select exists(select 1 from assets where id=? and state in ('Published','Archived'))",
            Boolean.class,
            asset
          )
        ),
        "Unknown asset."
      );
    Integer guestLimit = db.queryForObject(
      """
      select coalesce((select p.max_guests from subscriptions s join plans p on p.id=s.plan join events e on e.workspace=s.workspace
      where e.id=? and s.expires>now()),5000)
      """,
      Integer.class,
      id
    );
    require(data.guests().size() <= guestLimit, "Your plan guest limit has been reached.");
    String doc = encode(data);
    require(doc.length() <= 4000000, "This event exceeds the document limit.");
    db.update(
      "insert into revisions(event,revision,author,document) values(?,?,?,?::jsonb)",
      id,
      revision,
      a.user(),
      doc
    );
    db.update("delete from guests where event=?", id);
    if (!data.guests().isEmpty()) db.batchUpdate(
      "insert into guests(event,id,name,code,table_id,seat,details) values(?,?,?,?,?,?,?::jsonb)",
      data.guests(),
      200,
      (ps, g) -> {
        ps.setObject(1, id);
        ps.setObject(2, g.id());
        ps.setString(3, g.name().strip());
        ps.setObject(4, g.code());
        ps.setString(5, g.table());
        ps.setObject(6, g.seat());
        ps.setString(7, encode(g));
      }
    );
  }

  @Transactional
  @PostMapping("/workspaces/{wid}/events")
  Draft create(@PathVariable UUID wid, @RequestBody EventData data) {
    a.check(wid, "Manager");
    db.queryForObject("select id from workspaces where id=? for update", UUID.class, wid);
    checkPlan(wid);
    UUID id = db.queryForObject("insert into events(workspace) values(?) returning id", UUID.class, wid);
    db.update("insert into event_access select workspace,actor,? from members where workspace=? and actor=? and restricted",
      id,wid,a.user());
    store(id, 1, data);
    a.audit(wid, "Event created", id);
    return draft(id);
  }

  private void checkPlan(UUID wid){
    require(
      Boolean.TRUE.equals(
        db.queryForObject(
          """
          select not exists(select 1 from subscriptions s join plans p on p.id=s.plan where s.workspace=? and s.expires>now()
             and p.max_events <= (select count(*) from events e where e.workspace=s.workspace and not e.archived))
          """,
          Boolean.class,
          wid
        )
      ),
      "Your plan event limit has been reached."
    );
  }

  int lock(UUID id, int expected) {
    var current = db.queryForObject("select revision from events where id=? for update", Integer.class, id);
    if (current == null || current != expected) throw new ResponseStatusException(
      HttpStatus.CONFLICT,
      "A teammate changed this event. Reload to review their changes."
    );
    return current;
  }

  @Transactional
  @PutMapping("/events/{id}")
  Draft save(@PathVariable UUID id, @RequestBody Change change) {
    var wid = a.space(id);
    a.check(wid, "Manager", "Designer", "Guest");
    int current = lock(id, change.revision());
    EventData data = change.data();
    require(data != null, "Missing event.");
    String role = a.role(wid);
    if (role.equals("Designer") || role.equals("Guest")) {
      EventData original = read(id, current);
      ObjectNode before = json.valueToTree(restrict(original, role)),
        after = json.valueToTree(data);
      String granted = role.equals("Designer") ? "scene" : "guests";
      before.remove(granted);
      after.remove(granted);
      allow(before.equals(after));
      if (role.equals("Designer")) {
        ObjectNode merged = json.valueToTree(original);
        merged.set("scene", json.valueToTree(data.scene()));
        data = json.convertValue(merged, EventData.class);
      }
    }
    if (data.guests() != null) {
      var previous = read(id, current).guests();
      Map<UUID, EventData.Guest> prior = new HashMap<>();
      for (var guest : previous) prior.put(guest.id(), guest);
      for (var guest : data.guests()) {
        if (guest == null) continue;
        var old = prior.get(guest.id());
        if (old != null && old.locked() && guest.locked()) {
          require(
            Objects.equals(old.table(), guest.table()) && Objects.equals(old.seat(), guest.seat()),
            "Unlock the seat before reassigning."
          );
        }
      }
    }
    int version = current + 1;
    store(id, version, data);
    db.update("update events set revision=?,updated_at=now() where id=?", version, id);
    a.audit(wid, "Saved revision " + version, id);
    return draft(id);
  }

  @GetMapping("/events/{id}/history")
  Object history(@PathVariable UUID id) {
    a.check(a.space(id), "Manager", "Designer", "Guest", "Viewer");
    return db.queryForList(
      "select revision,saved_at,display_name from revisions join profiles on author=profiles.id where event=? order by revision desc limit 100",
      id
    );
  }

  @Transactional
  @PostMapping("/events/{id}/restore/{version}")
  Draft rollback(@PathVariable UUID id, @PathVariable int version, @RequestBody Version body) {
    a.check(a.space(id), "Manager");
    return save(id, new Change(body.revision(), read(id, version)));
  }

  @Transactional
  @PostMapping("/events/{id}/{action:publish|unpublish|archive|activate}")
  Draft publish(@PathVariable UUID id, @PathVariable String action, @RequestBody Version body) {
    UUID wid = a.space(id);
    a.check(wid, "Manager");
    if (action.equals("activate")) {
      db.queryForObject("select id from workspaces where id=? for update", UUID.class, wid);
      checkPlan(wid);
    }
    int v = lock(id, body.revision());
    boolean archived=Boolean.TRUE.equals(db.queryForObject("select archived from events where id=?",Boolean.class,id));
    require(archived==action.equals("activate"),"Check the current archive state.");
    db.update("delete from live_seats where event=?", id);
    if (action.equals("publish")) {
      EventData data = read(id, v);
      Layout.check(data.scene());
      require(
        data
          .scene()
          .objects()
          .stream()
          .anyMatch(o -> "entrance".equals(o.kind())),
        "Place an entrance on the floor plan before publishing."
      );
      db.update("update events set published=revision,slug=?,archived=false where id=?", data.slug(), id);
      db.update(
        """
        insert into live_seats(event,guest,name,code,table_id,seat,intro)
        select event,id,name,code,table_id,seat,case when ? and (details->>'consent')::boolean then details->>'intro' end
        from guests where event=?
        """,
        data.introductions(),
        id
      );
    } else {
      db.update(
        "update events set published=null,slug=null,archived=? where id=?",
        action.equals("archive"),
        id
      );
      db.update("update outbox set status='Cancelled' where event=? and status='Queued'", id);
    }
    updates.invalidate(id);
    a.audit(wid, "Event: " + action, id);
    return draft(id);
  }

  @Transactional
  @DeleteMapping("/events/{id}")
  void delete(@PathVariable UUID id, @RequestParam int revision) {
    UUID wid = a.space(id);
    a.check(wid);
    lock(id, revision);
    require(Boolean.FALSE.equals(db.queryForObject("select exists(select 1 from outbox where event=? and status in ('Review','Sending'))",Boolean.class,id)),
      "Reconcile pending messages before deleting the event.");
    require(
      db.update("delete from events where id=? and archived", id) == 1,
      "Archive the event before deletion."
    );
    a.audit(wid, "Event deleted", id);
  }

  @Transactional
  @PostMapping("/events/{id}/attendance/{guest}")
  void attendance(@PathVariable UUID id, @PathVariable UUID guest) {
    UUID wid = a.space(id);
    a.check(wid, "Manager", "Guest");
    db.update(
      "insert into attendance(event,guest) select event,id from guests where event=? and id=? on conflict do nothing",
      id,
      guest
    );
    a.audit(wid, "Guest check-in", guest);
  }
}
