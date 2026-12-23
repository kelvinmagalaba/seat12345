package africa.venueflow;

import static africa.venueflow.Access.*;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.*;
import java.util.*;
import javax.imageio.ImageIO;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class GuestExperience {

  private final JdbcTemplate db;
  private final Events events;
  private final PhotoStore store;
  private final Updates updates;
  private final com.fasterxml.jackson.databind.ObjectMapper json;
  private final Access a;
  static final String PUBLIC = "/public/events/{slug}";

  GuestExperience(
    Events events, PhotoStore store, Updates updates,
    Access a,
    JdbcTemplate db,
    com.fasterxml.jackson.databind.ObjectMapper json
  ) {
    this.events = events;
    this.store = store;
    this.updates=updates;
    this.a = a;
    this.db = db;
    this.json = json;
  }

  record Published(UUID id, int v, EventData data) {}

  Published live(String slug) {
    var row = db.queryForMap(
      """
      select e.id,e.published from events e join workspaces w on e.workspace=w.id
      where e.slug=? and not w.suspended and e.published is not null and not e.archived
      """,
      slug
    );
    UUID id = (UUID) row.get("id");
    int v = (int) row.get("published");
    return new Published(id, v, events.read(id, v));
  }

  @GetMapping(PUBLIC)
  Object view(@PathVariable String slug) {
    var live = live(slug);
    return live.data.publicView(json).put("version", live.v);
  }

  @GetMapping(PUBLIC + "/{part:floor-plan|program|menu}")
  Object part(@PathVariable String slug, @PathVariable String part) {
    return live(slug)
      .data.publicView(json)
      .get(part.equals("floor-plan") ? "scene" : part);
  }

  record Search(String name, UUID code) {}

  @Transactional(isolation = Isolation.REPEATABLE_READ, readOnly = true)
  @PostMapping(PUBLIC + "/find-seat")
  Object find(@PathVariable String slug, @RequestBody Search query) {
    var p = live(slug);
    String name = Objects.toString(query.name(), "").strip().replaceAll("\\s+", " ");
    List<Map<String, Object>> rows;
    if (query.code() != null) {
      rows = db.queryForList(
        "select name,table_id,seat from live_seats where event=? and code=?",
        p.id,
        query.code()
      );
    } else {
      allow(!p.data.privateSearch());
      require(name.length() >= 3 && name.length() <= 160, "Enter at least three letters.");
      // Exact matches or full first name plus a surname prefix. Never allow wildcards.
      rows = db.queryForList(
        """
        select name,table_id,seat from live_seats where event=? and
        (lower(name)=lower(?) or (? and starts_with(lower(name),lower(?))))
        order by lower(name)=lower(?) desc,name limit 4
        """,
        p.id,
        name,
        name.contains(" ") && name.length() >= 5,
        name,
        name
      );
      require(rows.size() < 4, "Please use your full name or your invitation code.");
      for (var row : rows) {
        String full = (String) row.get("name");
        if (!name.equalsIgnoreCase(full)) {
          row.clear();
          row.put("name", full.substring(0, name.length()) + "…");
          row.put("partial", true);
        }
      }
    }
    var result = new HashMap<String, Object>();
    result.put("results", rows);
    result.put("version", p.v);
    if (query.code() != null && !rows.isEmpty()) {
      result.put(
        "checked",
        db.queryForObject(
          "select exists(select 1 from live_seats s join attendance t using(event,guest) where event=? and code=?)",
          Boolean.class,
          p.id,
          query.code()
        )
      );
      if (p.data.introductions() && rows.getFirst().get("table_id") != null) result.put(
        "tablemates",
        db.queryForList(
          "select name,intro from live_seats where event=? and table_id=? and code<>? and intro is not null",
          p.id,
          rows.getFirst().get("table_id"),
          query.code()
        )
      );
    }
    return result;
  }

  UUID verify(UUID event, UUID code) {
    var ids = db.queryForList(
      "select guest from live_seats where event=? and code=?",
      UUID.class,
      event,
      code
    );
    allow(ids.size() == 1);
    return ids.getFirst();
  }

  @Transactional
  @PostMapping(PUBLIC + "/check-in")
  void arrive(@PathVariable String slug, @RequestBody Search query) {
    UUID id = live(slug).id;
    db.update(
      "insert into attendance(event,guest) values(?,?) on conflict do nothing",
      id,
      verify(id, query.code())
    );
  }

  static byte[] encodePhoto(MultipartFile file) {
    try (
      var stream = ImageIO.createImageInputStream(file.getInputStream());
      var out = new ByteArrayOutputStream()
    ) {
      var readers = ImageIO.getImageReaders(stream);
      require(readers.hasNext(), "Choose a JPEG or PNG.");
      var reader = readers.next();
      try {
        require(
          Set.of("JPEG", "PNG").contains(reader.getFormatName().toUpperCase(Locale.ROOT)),
          "Choose a JPEG or PNG."
        );
        reader.setInput(stream);
        int w = reader.getWidth(0),
          h = reader.getHeight(0);
        require(
          w > 0 && h > 0 && w <= 8192 && h <= 8192 && (long) w * h <= 24000000,
          "Choose an image under 24 megapixels."
        );
        double scale = Math.min(1, 1600.0 / Math.max(w, h));
        BufferedImage target = new BufferedImage(
          Math.max(1, (int) (w * scale)),
          Math.max(1, (int) (h * scale)),
          BufferedImage.TYPE_INT_RGB
        );
        var g = target.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(reader.read(0), 0, 0, target.getWidth(), target.getHeight(), Color.WHITE, null);
        g.dispose();
        ImageIO.write(target, "jpeg", out);
        require(out.size() <= 3000000, "Use a smaller image.");
        return out.toByteArray();
      } finally {
        reader.dispose();
      }
    } catch (IOException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not read the photo.");
    }
  }

  static byte[] thumbnail(byte[] image) {
    try (var out=new ByteArrayOutputStream()) {
      var source=ImageIO.read(new ByteArrayInputStream(image));
      double ratio=Math.min(1,420.0/Math.max(source.getWidth(),source.getHeight()));
      var mini=new BufferedImage(Math.max(1,(int)(source.getWidth()*ratio)),Math.max(1,(int)(source.getHeight()*ratio)),BufferedImage.TYPE_INT_RGB);
      var graphics=mini.createGraphics();
      graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BILINEAR);
      graphics.drawImage(source,0,0,mini.getWidth(),mini.getHeight(),null);
      graphics.dispose();
      ImageIO.write(mini,"jpeg",out);
      return out.toByteArray();
    }catch(IOException e){ throw new IllegalArgumentException(e); }
  }

  @Transactional
  @PostMapping(value = PUBLIC + "/photos", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  void upload(
    @PathVariable String slug,
    @RequestHeader("X-Invite-Code") UUID code,
    @RequestParam MultipartFile photo
  ) {
    var p = live(slug);
    allow(p.data.gallery());
    UUID guest = verify(p.id, code);
    byte[] bytes = encodePhoto(photo);
    db.queryForObject("select id from events where id=? for update", UUID.class, p.id);
    require(
      db.queryForObject("select count(*) from photos where event=? and guest=?", Integer.class, p.id, guest) <
        15,
      "Upload limit reached."
    );
    allow(guest.equals(verify(p.id,code)) && live(slug).v()==p.v());
    db.update("insert into photos(event,guest,jpeg,thumbnail) values(?,?,?,?)", p.id, guest, bytes,thumbnail(bytes));
  }

  @GetMapping(PUBLIC + "/gallery")
  Object gallery(@PathVariable String slug) {
    var p = live(slug);
    allow(p.data.gallery());
    return db.queryForList(
      "select id,uploaded from photos where event=? and state='Approved' order by uploaded desc limit 250",
      p.id
    );
  }

  @GetMapping(value = PUBLIC + "/gallery/{photo}", produces = MediaType.IMAGE_JPEG_VALUE)
  byte[] image(@PathVariable String slug, @PathVariable UUID photo, @RequestParam(defaultValue="false") boolean thumbnail) {
    var p = live(slug);
    allow(p.data.gallery());
    return store.read(p.id,photo,true,thumbnail);
  }

  @GetMapping("/events/{id}/photos")
  Object photos(@PathVariable UUID id) {
    a.check(a.space(id), "Manager");
    return db.queryForList(
      "select id,state,uploaded from photos where event=? order by uploaded desc limit 250",
      id
    );
  }

  @GetMapping(value = "/events/{id}/photos/{photo}", produces = MediaType.IMAGE_JPEG_VALUE)
  byte[] review(@PathVariable UUID id, @PathVariable UUID photo) {
    a.check(a.space(id), "Manager");
    return store.read(id,photo,false,false);
  }

  @Transactional
  @PostMapping("/events/{id}/photos/{photo}/{action:Approved|Rejected|Delete}")
  void moderate(@PathVariable UUID id, @PathVariable UUID photo, @PathVariable String action) {
    var wid = a.space(id);
    a.check(wid, "Manager");
    if (action.equals("Delete")) db.update("delete from photos where event=? and id=?", id, photo);
    else db.update("update photos set state=? where event=? and id=?", action, id, photo);
    updates.invalidate(id);
    a.audit(wid, "Photo: " + action, photo);
  }
}
