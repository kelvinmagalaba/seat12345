package africa.venueflow;

import static africa.venueflow.Access.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Copy only the saved scene. Never copy a guest list, invite or client metadata. */
@RestController
@RequestMapping("/api/v1")
class Venues {
  final Events events;
  final Access a;
  final com.fasterxml.jackson.databind.ObjectMapper json;
  Venues(Events events,Access a,com.fasterxml.jackson.databind.ObjectMapper json) {
    this.events=events; this.a=a; this.json=json;
  }

  void authorized(UUID wid) {
    a.check(wid,"Manager","Designer");
    allow(Boolean.FALSE.equals(a.db.queryForObject(
      "select restricted from members where actor=? and workspace=?",Boolean.class,a.user(),wid)));
  }

  @GetMapping("/workspaces/{wid}/venues")
  Object list(@PathVariable UUID wid) {
    authorized(wid);
    return a.db.queryForList("select id,name,version,created from venues where workspace=? order by created desc",wid);
  }

  @GetMapping("/workspaces/{wid}/venues/{id}")
  JsonNode get(@PathVariable UUID wid,@PathVariable UUID id) throws java.io.IOException {
    authorized(wid);
    return json.readTree(a.db.queryForObject(
      "select scene::text from venues where workspace=? and id=?",String.class,wid,id));
  }

  record Save(String name,int revision) {}
  @Transactional
  @PostMapping("/events/{id}/venues")
  Object save(@PathVariable UUID id,@RequestBody Save input) {
    var wid=a.space(id);
    authorized(wid);
    String name=Objects.toString(input.name(),"").strip();
    require(!name.isEmpty() && name.length()<=100,"Enter a venue name of up to 100 characters.");
    a.db.queryForObject("select id from workspaces where id=? for update",UUID.class,wid);
    events.lock(id,input.revision());
    var row=a.db.queryForMap("""
      insert into venues(workspace,name,version,scene)
      select ?,?,coalesce((select max(version) from venues where workspace=? and name=?),0)+1,
      document->'scene' from revisions where event=? and revision=? returning id,name,version
      """,wid,name,wid,name,id,input.revision());
    a.audit(wid,"Saved venue version "+row.get("version"),(UUID)row.get("id"));
    return row;
  }

  @Transactional
  @DeleteMapping("/workspaces/{wid}/venues/{id}")
  void delete(@PathVariable UUID wid,@PathVariable UUID id) {
    a.check(wid);
    require(a.db.update("delete from venues where workspace=? and id=?",wid,id)==1,"Venue unavailable.");
    a.audit(wid,"Removed venue design",id);
  }

  @GetMapping("/events/{id}/guests/{guest}/seating")
  Object history(@PathVariable UUID id,@PathVariable UUID guest) {
    a.check(a.space(id),"Manager","Guest");
    return a.db.queryForList("""
      with positions as (
        select revision,saved_at,display_name,g->>'table' as tid,g->>'seat' as seat,
          (select t->>'label' from jsonb_array_elements(document->'scene'->'objects') t
             where t->>'id'=g->>'table') as label
        from revisions join profiles on profiles.id=author
        left join lateral jsonb_array_elements(document->'guests') g on g->>'id'=? where event=?
      ), changes as (
        select *, array[tid,seat] is distinct from lag(array[tid,seat]) over(order by revision) as changed from positions
      )
      select revision,saved_at,display_name,label,seat from changes where changed order by revision desc limit 100
      """,guest.toString(),id);
  }
}
