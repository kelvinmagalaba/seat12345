package africa.venueflow;

import static africa.venueflow.Access.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class Workspaces {

  private final Access a;
  private final JdbcTemplate db;

  Workspaces(Access access) {
    a = access;
    db = a.db;
  }

  @GetMapping("/me")
  Map<String, Object> me() {
    return Map.of(
      "email",
      a.actor().email(),
      "id",
      a.user(),
      "admin",
      a.isAdmin(),
      "name",
      db.queryForObject("select display_name from profiles where id=?", String.class, a.user()),
      "workspaces",
      db.queryForList(
        "select w.id,name,kind,country,currency,zone,role,restricted from workspaces w join members m on m.workspace=w.id where m.actor=? and not w.suspended order by created_at",
        a.user()
      ),
      "invites",
      db.queryForList(
        "select i.id,w.name,i.role from invitations i join workspaces w on w.id=i.workspace where i.email=? and expires>now()",
        a.actor().email()
      )
    );
  }

  @PutMapping("/me")
  void rename(@RequestBody Map<String, String> input) {
    String name = input.getOrDefault("name", "").strip();
    require(!name.isBlank() && name.length() < 100, "Enter your name.");
    db.update("update profiles set display_name=? where id=?", name, a.user());
  }

  @Transactional
  @PostMapping("/workspaces")
  Map<String, UUID> create(@RequestBody ObjectNode input) {
    String name = input.path("name").asText("").strip(),
      zone = input.path("zone").asText(),
      country = input.path("country").asText(),
      currency = input.path("currency").asText();
    require(
      !name.isBlank() && name.length() < 120 && country.length() >= 2 && input.toString().length() < 3000,
      "Enter workspace details."
    );
    Currency.getInstance(currency);
    ZoneId.of(zone);
    UUID id = db.queryForObject(
      "insert into workspaces(name,kind,country,currency,zone,contact) values(?,?,?,?,?,?::jsonb) returning id",
      UUID.class,
      name,
      input.path("kind").asText(),
      country,
      currency,
      zone,
      input.toString()
    );
    db.update("insert into members values(?,?,'Owner')", id, a.user());
    a.audit(id, "Workspace created", id);
    return Map.of("id", id);
  }

  @GetMapping("/workspaces/{id}/team")
  Map<String, Object> team(@PathVariable UUID id) {
    a.check(id);
    return Map.of(
      "members",
      db.queryForList(
        "select p.email,p.id,m.role,m.restricted from members m join profiles p on p.id=m.actor where workspace=?",
        id
      ),
      "invites",
      db.queryForList("select email,role,id from invitations where workspace=? and expires>now()", id),
      "grants",
      db.queryForList("select actor,event from event_access where workspace=?", id),
      "activity",
      db.queryForList(
        "select p.email,a.action,a.at from audit a left join profiles p on p.id=a.actor where workspace=? order by a.at desc limit 50",
        id
      )
    );
  }

  record Invitation(String email, String role, boolean restricted) {}

  @Transactional
  @PostMapping("/workspaces/{id}/team")
  void invite(@PathVariable UUID id, @RequestBody Invitation invitation) {
    a.check(id);
    String email = invitation.email().strip().toLowerCase(Locale.ROOT);
    require(
      email.matches("[^ @]+@[^ @]+[.][^ @]+") && !email.equals(a.actor().email()),
      "Choose another valid email."
    );
    require(
      !"Personal".equals(db.queryForObject("select kind from workspaces where id=?", String.class, id)),
      "Team seats require a business or venue workspace."
    );
    db.update(
      "insert into invitations(workspace,email,role,restricted) values(?,?,?,?) on conflict(workspace,email) do update set role=excluded.role,restricted=excluded.restricted,expires=now()+interval '7 days'",
      id,
      email,
      invitation.role(), invitation.restricted()
    );
    a.audit(id, "Team invitation", id);
  }

  @Transactional
  @PostMapping("/invitations/{id}/{decision:accept|reject}")
  void respond(@PathVariable UUID id, @PathVariable String decision) {
    var row = db.queryForMap(
      "delete from invitations where id=? and email=? and expires>now() returning workspace,role,restricted",
      id,
      a.actor().email()
    );
    UUID wid = (UUID) row.get("workspace");
    if ("accept".equals(decision)) {
      db.queryForObject("select id from workspaces where id=? and not suspended for update",UUID.class,wid);
      require(Boolean.TRUE.equals(db.queryForObject(
        "select (select count(*) from members where workspace=?)<max_team from platform_settings",Boolean.class,wid)),
        "The workspace has reached its team limit.");
      db.update(
      "insert into members(workspace,actor,role,restricted) values(?,?,?,?) on conflict do nothing",
      wid,
      a.user(),
      row.get("role"),row.get("restricted")
    );
    }
    a.audit(wid, "Invitation " + decision, id);
  }

  @Transactional
  @PutMapping("/workspaces/{id}/members/{actor}")
  void member(@PathVariable UUID id, @PathVariable UUID actor, @RequestBody Map<String, String> body) {
    a.check(id);
    String role = body.get("role");
    allow(!"Owner".equals(role) && !actor.equals(a.user()));
    if ("Remove".equals(role)) db.update(
      "delete from members where workspace=? and actor=? and role<>'Owner'",
      id,
      actor
    );
    else db.update(
      "update members set role=? where workspace=? and actor=? and role<>'Owner'",
      role,
      id,
      actor
    );
    a.audit(id, "Member role: " + role, actor);
  }

  record Scope(boolean restricted, Set<UUID> events) {}

  @Transactional
  @PutMapping("/workspaces/{id}/members/{actor}/access")
  void scope(@PathVariable UUID id, @PathVariable UUID actor, @RequestBody Scope input) {
    a.check(id);
    allow(!actor.equals(a.user()));
    require(input.events()!=null && input.events().size()<=1000, "Select up to 1000 events.");
    allow(db.update("""
      update members set restricted=? where workspace=? and actor=?
       and role in ('Manager','Designer','Guest','Viewer')
      """, input.restricted(),id,actor)==1);
    db.update("delete from event_access where workspace=? and actor=?",id,actor);
    if (input.restricted()) for (UUID event : input.events()) {
      require(db.update("insert into event_access select workspace,?,id from events where workspace=? and id=?",
        actor,id,event)==1, "Choose an event in this workspace.");
    }
    a.audit(id, input.restricted() ? "Scoped to " + input.events().size() + " events" : "Workspace-wide access", actor);
  }

  @Transactional
  @DeleteMapping("/workspaces/{id}/invitations/{invitation}")
  void revoke(@PathVariable UUID id,@PathVariable UUID invitation) {
    a.check(id);
    require(db.update("delete from invitations where workspace=? and id=?",id,invitation)==1, "Invitation unavailable.");
    a.audit(id,"Invitation revoked",invitation);
  }

  @GetMapping("/public/health")
  Map<String, Boolean> health() {
    return Map.of("ready", db.queryForObject("select 1", Integer.class) == 1);
  }

  @GetMapping("/public/plans")
  Object plans() {
    return db.queryForList("select * from plans where active order by currency,price");
  }
}
