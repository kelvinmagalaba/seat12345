package africa.venueflow;

import static africa.venueflow.Access.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/workspaces/{wid}/clients")
class Clients {
  private final Access a;
  private final JdbcTemplate db;
  Clients(Access a){this.a=a;db=a.db;}

  private void admin(UUID wid){
    a.check(wid);
    allow(!"Personal".equals(db.queryForObject("select kind from workspaces where id=?",String.class,wid)));
  }

  @GetMapping
  Object data(@PathVariable UUID wid){
    admin(wid);
    return Map.of("clients",db.queryForList("select id,name,contact from clients where workspace=? order by name",wid),
      "report",db.queryForList("""
        select e.id,e.client,c.name as client_name,r.document->>'name' as name,r.document->>'date' as date,
          count(g.id) as guests,count(g.seat) as seated,count(t.guest) as arrived,
          count(*) filter (where g.details->>'rsvp'='Confirmed') as confirmed
        from events e left join clients c on c.workspace=e.workspace and c.id=e.client
        join revisions r on r.event=e.id and r.revision=e.revision
        left join guests g on g.event=e.id left join attendance t on t.event=e.id and t.guest=g.id
        where e.workspace=? and not e.archived group by e.id,c.name,r.event,r.revision order by date desc
        """,wid));
  }

  record Client(UUID id,String name,String contact) {}
  @PostMapping
  @Transactional
  void save(@PathVariable UUID wid,@RequestBody Client input){
    admin(wid);
    if(input.id()==null) db.update("insert into clients(workspace,name,contact) values(?,?,?)",wid,input.name(),input.contact());
    else require(db.update("update clients set name=?,contact=? where workspace=? and id=?",input.name(),input.contact(),wid,input.id())==1,
      "Client unavailable.");
    a.audit(wid,"Saved client",input.id());
  }

  @DeleteMapping("/{id}")
  @Transactional
  void delete(@PathVariable UUID wid,@PathVariable UUID id){
    admin(wid);
    db.update("update events set client=null where workspace=? and client=?",wid,id);
    require(db.update("delete from clients where workspace=? and id=?",wid,id)==1,"Client unavailable.");
    a.audit(wid,"Removed client",id);
  }

  record Assignment(UUID client) {}
  @PutMapping("/events/{id}")
  @Transactional
  void assign(@PathVariable UUID wid,@PathVariable UUID id,@RequestBody Assignment input){
    admin(wid);
    require(db.update("update events set client=? where workspace=? and id=?",input.client(),wid,id)==1,"Unknown event.");
    a.audit(wid,"Client assignment",id);
  }
}
