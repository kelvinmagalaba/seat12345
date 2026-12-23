package africa.venueflow;

import static africa.venueflow.Access.*;

import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/admin")
class Platform {

  private final Access a;
  private final JdbcTemplate db;

  Platform(Access a) {
    this.a = a;
    db = a.db;
  }

  @GetMapping
  Object stats(@RequestParam(defaultValue="") String search) {
    allow(a.isAdmin());
    return Map.of(
      "counts",
      db.queryForMap(
        """
        select (select count(*) from events) as events, (select count(*) from guests) as guests,
        (select count(*) from events where published is not null) as live,(select count(*) from profiles) as users,
        (select count(*) from workspaces where kind='Business') as businesses,
        (select count(*) from outbox where status='Review') as review,
        (select count(*) from workspaces) as workspaces,(select count(*) from outbox) as messages,
        (select count(*) from orders where status='Pending') as pending,(select count(*) from subscriptions where expires>now()) as subscriptions
        """
      ),
      "settings",db.queryForMap("select * from platform_settings"),
      "finance",db.queryForList("""
        select o.id,w.name,o.description,o.currency,o.amount,o.status,o.created,o.paid_at,o.provider_ref
        from orders o join workspaces w on w.id=o.workspace order by o.created desc limit 1000
        """),
      "channels",db.queryForList("""
        select channel,status,currency,count(*) as volume,sum(cost) as quoted from outbox group by channel,status,currency
        """),
      "activity",db.queryForList("select action,at from audit where workspace is null order by at desc limit 30"),
      "profiles",
      db.queryForList("select id,email as name,suspended from profiles where strpos(lower(email),lower(?))>0 order by created_at desc limit 100",search),
      "workspaces",
      db.queryForList("select id,name,suspended from workspaces where strpos(lower(name),lower(?))>0 order by created_at desc limit 100",search),
      "rates",
      db.queryForList("select * from channel_rates"),
      "plans",
      db.queryForList("select * from plans"),
      "revenue",
      db.queryForList(
        "select currency,sum(amount) as total from orders where status='Paid' group by currency"
      )
    );
  }

  @Transactional
  @PostMapping("/{type:profiles|workspaces}/{id}")
  void suspend(@PathVariable String type, @PathVariable UUID id, @RequestBody Map<String, Boolean> data) {
    allow(a.isAdmin() && !id.equals(a.user()));
    boolean suspend = Boolean.TRUE.equals(data.get("suspended"));
    db.update(
      type.equals("profiles")
        ? "update profiles set suspended=? where id=?"
        : "update workspaces set suspended=? where id=?",
      suspend,
      id
    );
    a.audit(null, suspend ? "Suspend " + type : "Restore " + type, id);
  }

  record Settings(boolean allow_campaigns,boolean allow_purchases,int max_team){}
  @PutMapping("/settings")
  @Transactional
  void settings(@RequestBody Settings s) {
    allow(a.isAdmin());
    require(s.max_team()>0 && s.max_team()<=10000,"Use a positive team limit up to 10,000.");
    db.update("update platform_settings set allow_campaigns=?,allow_purchases=?,max_team=?",
      s.allow_campaigns(),s.allow_purchases(),s.max_team());
    a.audit(null,"Platform "+s,null);
  }

  record Rate(String channel, String currency, BigDecimal price, boolean enabled) {}

  @Transactional
  @PutMapping("/rates")
  void rate(@RequestBody Rate data) {
    allow(a.isAdmin());
    Currency.getInstance(data.currency);
    db.update(
      "insert into channel_rates values(?,?,?,?) on conflict(channel,currency) do update set price=excluded.price,enabled=excluded.enabled",
      data.channel,
      data.currency,
      data.price,
      data.enabled
    );
    a.audit(null, "Rate " + data.channel + " " + data.currency + " " + data.price, null);
  }

  record Plan(
    String name,
    String currency,
    BigDecimal price,
    int months,
    int events,
    int guests,
    boolean active
  ) {}

  @Transactional
  @PutMapping("/plans")
  void plan(@RequestBody Plan p) {
    allow(a.isAdmin());
    Currency.getInstance(p.currency);
    var id = db.queryForObject(
      """
      insert into plans(name,currency,price,months,max_events,max_guests,active) values(?,?,?,?,?,?,?)
      on conflict(name) do update set price=excluded.price,active=excluded.active,max_events=excluded.max_events,max_guests=excluded.max_guests
      where plans.currency=excluded.currency and plans.months=excluded.months returning id
      """,
      UUID.class,
      p.name,
      p.currency,
      p.price,
      p.months,
      p.events,
      p.guests,
      p.active
    );
    a.audit(null, "Plan " + p.name + " " + p.currency + " " + p.price, id);
  }
}
