package africa.venueflow;

import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Component
class Access {

  final JdbcTemplate db;

  @Value("${platform.admin}")
  String admin;

  Access(JdbcTemplate db) {
    this.db = db;
  }

  static void require(boolean condition, String message) {
    if (!condition) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }

  static void allow(boolean condition) {
    if (!condition) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied.");
  }

  Actor actor() {
    return (Actor) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
  }

  UUID user() {
    return actor().id();
  }

  boolean isAdmin() {
    return user().toString().equals(admin);
  }

  String role(UUID workspace) {
    var rows = db.queryForList(
      "select m.role from members m join workspaces w on m.workspace=w.id where m.actor=? and m.workspace=? and not w.suspended",
      String.class,
      user(),
      workspace
    );
    allow(!rows.isEmpty());
    return rows.getFirst();
  }

  void check(UUID workspace, String... roles) {
    String role = role(workspace);
    allow(Set.of("Owner", "Admin").contains(role) || Arrays.asList(roles).contains(role));
  }

  static final String VISIBLE = """
    exists(select 1 from members m where m.workspace=e.workspace and m.actor=?
      and (not m.restricted or exists(select 1 from event_access g
        where g.workspace=m.workspace and g.actor=m.actor and g.event=e.id)))
    """;

  UUID space(UUID event) {
    var ids = db.queryForList("select e.workspace from events e where e.id=? and " + VISIBLE,
      UUID.class, event, user());
    allow(!ids.isEmpty());
    return ids.getFirst();
  }

  void audit(UUID workspace, String action, UUID subject) {
    db.update(
      "insert into audit(actor,workspace,action,subject) values(?,?,?,?)",
      user(),
      workspace,
      action,
      subject
    );
  }
}

@RestControllerAdvice
class Errors {

  @ExceptionHandler(ResponseStatusException.class)
  ResponseEntity<?> status(ResponseStatusException e) {
    return ResponseEntity.status(e.getStatusCode()).body(
      Map.of("message", Objects.toString(e.getReason(), "Request failed."))
    );
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<?> conflict() {
    return ResponseEntity.status(409).body(
      Map.of("message", "That value already exists or conflicts with another record.")
    );
  }

  @ExceptionHandler(EmptyResultDataAccessException.class)
  ResponseEntity<?> missing() {
    return ResponseEntity.status(404).body(Map.of("message", "This record is unavailable."));
  }

  @ExceptionHandler({
    java.time.DateTimeException.class,
    IllegalArgumentException.class,
    org.springframework.http.converter.HttpMessageNotReadableException.class,
  })
  ResponseEntity<?> invalid() {
    return ResponseEntity.badRequest().body(Map.of("message", "Check the information entered."));
  }
}
