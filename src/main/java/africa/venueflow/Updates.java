package africa.venueflow;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** Public connections only receive invalidations. Fetching data always rechecks publication. */
@RestController
@RequestMapping("/api/v1")
class Updates {
  private final Map<SseEmitter,UUID> connections=new ConcurrentHashMap<>();
  private final JdbcTemplate db;
  private final Access access;
  private final ApplicationEventPublisher publisher;
  record Published(UUID event) {}

  Updates(Access access,ApplicationEventPublisher publisher) {
    this.access=access; db=access.db; this.publisher=publisher;
  }

  @GetMapping(value="/public/events/{slug}/stream",produces=MediaType.TEXT_EVENT_STREAM_VALUE)
  SseEmitter open(@PathVariable String slug) {
    UUID id=db.queryForObject("""
      select e.id from events e join workspaces w on e.workspace=w.id
      where e.slug=? and e.published is not null and not w.suspended and not e.archived
      """,UUID.class,slug);
    if(connections.size()>=3000) throw new org.springframework.web.server.ResponseStatusException(
      org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"Use periodic refresh.");
    SseEmitter out=new SseEmitter(300000L);
    connections.put(out,id);
    out.onCompletion(()->connections.remove(out));
    out.onError(e->connections.remove(out));
    out.onTimeout(()->connections.remove(out));
    send(out,SseEmitter.event().comment("ready").reconnectTime(5000));
    return out;
  }

  private void send(SseEmitter out,SseEmitter.SseEventBuilder message) {
    try { out.send(message); }
    catch(java.io.IOException|IllegalStateException e){ connections.remove(out); }
  }

  void invalidate(UUID id){ publisher.publishEvent(new Published(id)); }

  @TransactionalEventListener
  void refresh(Published updated) {
    connections.forEach((out,id)->{
      if(id.equals(updated.event())) send(out,SseEmitter.event().data("refresh"));
    });
  }

  @Scheduled(fixedDelay=25000)
  void heartbeat(){ connections.keySet().forEach(out->send(out,SseEmitter.event().comment("live"))); }

  @GetMapping("/events/{id}/status")
  Object status(@PathVariable UUID id) {
    access.check(access.space(id),"Manager","Designer","Guest","Viewer");
    var data=db.queryForMap("select revision,published,archived from events where id=?",id);
    data.put("checked",db.queryForList("select a.guest from attendance a join guests g on g.event=a.event and g.id=a.guest where a.event=?",UUID.class,id));
    return data;
  }
}
