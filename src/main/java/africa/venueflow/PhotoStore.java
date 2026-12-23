package africa.venueflow;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

/** Originals stay in Postgres until a private upload succeeds. Never hand out storage credentials. */
@Component
class PhotoStore {
  final RestClient storage;
  final JdbcTemplate db;
  final TransactionTemplate tx;
  final int retention;
  static final String BUCKET="venueflow-photos";

  PhotoStore(JdbcTemplate db, TransactionTemplate tx,@Value("${supabase.url}") String url,
      @Value("${STORAGE_SECRET:}") String secret,@Value("${PHOTO_RETENTION_DAYS:0}") int days) {
    this.db=db; this.tx=tx; retention=days;
    if(secret.isBlank()){ storage=null; return; }
    if(!url.startsWith("https://") || !secret.startsWith("sb_secret_"))
      throw new IllegalStateException("Check storage server credentials");
    var factory=new org.springframework.http.client.SimpleClientHttpRequestFactory();
    factory.setConnectTimeout(3000); factory.setReadTimeout(7000);
    storage=RestClient.builder().baseUrl(url+"/storage/v1").requestFactory(factory)
      .defaultHeader("apikey",secret).build();
  }

  byte[] read(UUID event,UUID id,boolean approved,boolean small) {
    var row=db.queryForMap("""
      select case when ? and thumbnail is not null then thumbnail else jpeg end as bytes,object_path
      from photos where event=? and id=? and (not ? or state='Approved')
      """,small,event,id,approved);
    if(row.get("bytes")!=null) return (byte[])row.get("bytes");
    if(storage==null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Storage is offline.");
    return storage.get().uri("/object/authenticated/"+BUCKET+"/"+row.get("object_path"))
      .retrieve().body(byte[].class);
  }

  @Scheduled(fixedDelay=30000,initialDelay=15000)
  void transfer() {
    if(storage==null) return;
    try {
      var bucket=storage.get().uri("/bucket/"+BUCKET).retrieve().body(JsonNode.class);
      if(bucket==null || bucket.path("public").asBoolean(true)) throw new IllegalStateException();
      for(String path:db.queryForList("select object_path from media_cleanup order by queued limit 10",String.class)){
        storage.method(HttpMethod.DELETE).uri("/object/"+BUCKET).contentType(MediaType.APPLICATION_JSON)
          .body(Map.of("prefixes",List.of(path))).retrieve().toBodilessEntity();
        db.update("delete from media_cleanup where object_path=?",path);
      }
      for(int i=0;i<8;i++) if(!Boolean.TRUE.equals(tx.execute(status->{
        var rows=db.queryForList("""
          select p.id,p.event,w.workspace,p.jpeg from photos p join events w on w.id=p.event
          where p.object_path is null order by p.uploaded limit 1 for update of p skip locked
          """);
        if(rows.isEmpty()) return false;
        var p=rows.getFirst();
        String path=p.get("workspace")+"/"+p.get("event")+"/"+p.get("id")+".jpg";
        storage.post().uri("/object/"+BUCKET+"/"+path).header("x-upsert","true")
          .contentType(MediaType.IMAGE_JPEG).body(p.get("jpeg")).retrieve().toBodilessEntity();
        db.update("update photos set jpeg=null,object_path=? where id=?",path,p.get("id"));
        return true;
      }))) break;
    } catch(RuntimeException e) {
      LoggerFactory.getLogger(PhotoStore.class).warn("Check private photo storage. Transfer will retry ({})",e.getClass().getSimpleName());
    }
  }

  @Scheduled(fixedDelay=3600000)
  void expire() {
    if(retention>0) db.update("delete from photos where uploaded < now()-make_interval(days=>?)",retention);
  }
}
