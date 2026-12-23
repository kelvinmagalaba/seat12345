package africa.venueflow;

import static africa.venueflow.Access.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;

interface Gateway {
  boolean enabled();
  String checkout(UUID order);
  JsonNode payment(UUID order);
  String deliver(Map<String, Object> message);
}

/** The trusted relay owns vendor-specific credentials, checkout and delivery. */
@Component
class Relay implements Gateway {

  private final RestClient client;
  private final String base;

  Relay(@Value("${GATEWAY_URL:}") String url, @Value("${GATEWAY_TOKEN:}") String secret) {
    base = url.startsWith("https://") && secret.length() >= 32 ? url : "";
    var factory = new org.springframework.http.client.SimpleClientHttpRequestFactory();
    factory.setConnectTimeout(4000);
    factory.setReadTimeout(7000);
    client = RestClient.builder()
      .baseUrl(base)
      .defaultHeader("Authorization", "Bearer " + secret)
      .requestFactory(factory)
      .build();
  }

  public boolean enabled() {
    return !base.isBlank();
  }

  public String checkout(UUID order) {
    return base + "/checkout/" + order;
  }

  public JsonNode payment(UUID order) {
    return client.get().uri("/payments/{id}", order).retrieve().body(JsonNode.class);
  }

  public String deliver(Map<String, Object> message) {
    var body = client
      .post()
      .uri("/messages")
      .header("Idempotency-Key", message.get("id").toString())
      .body(message)
      .retrieve()
      .body(JsonNode.class);
    if (body == null || body.path("reference").asText().isBlank()) throw new IllegalStateException(
      "No provider reference"
    );
    return body.path("reference").asText();
  }
}

@RestController
@RequestMapping("/api/v1")
class Commerce {

  private final Access a;
  private final JdbcTemplate db;
  private final Gateway gateway;
  private final TransactionTemplate tx;

  @Value("${WEBHOOK_TOKEN:}")
  String hook;

  @Value("${PUBLIC_URL:}")
  String site;

  Commerce(Access a, Gateway gateway, TransactionTemplate tx) {
    this.a = a;
    db = a.db;
    this.gateway = gateway;
    this.tx = tx;
  }

  private void checkHook(String token) {
    allow(
      gateway.enabled() &&
        hook.length() >= 32 &&
        MessageDigest.isEqual(hook.getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8))
    );
  }

  private boolean ready() {
    return gateway.enabled() && hook.length() >= 32;
  }

  private boolean purchases(){
    return ready() && Boolean.TRUE.equals(db.queryForObject("select allow_purchases from platform_settings",Boolean.class));
  }
  private boolean campaignsEnabled(){
    return ready() && site.startsWith("https://") &&
      Boolean.TRUE.equals(db.queryForObject("select allow_campaigns from platform_settings",Boolean.class));
  }

  private String lock(UUID wid) {
    return db.queryForObject(
      "select currency from workspaces where id=? and not suspended for update",
      String.class,
      wid
    );
  }

  private BigDecimal balance(UUID wid) {
    return db.queryForObject(
      "select coalesce(sum(amount),0) from ledger where workspace=?",
      BigDecimal.class,
      wid
    );
  }

  private BigDecimal reserved(UUID wid) {
    return db.queryForObject(
      "select coalesce(sum(cost),0) from outbox o join events e on o.event=e.id where e.workspace=? and o.status in ('Queued','Sending','Review')",
      BigDecimal.class,
      wid
    );
  }

  @GetMapping("/workspaces/{wid}/wallet")
  Object wallet(@PathVariable UUID wid) {
    a.check(wid, "Finance");
    return Map.of(
      "balance",
      balance(wid),
      "reserved",
      reserved(wid),
      "enabled",
      purchases(),
      "transactions",
      db.queryForList("select * from ledger where workspace=? order by created desc limit 100", wid),
      "orders",
      db.queryForList(
        "select id,amount,currency,status,created,plan from orders where workspace=? order by created desc limit 100",
        wid
      ),
      "subscription",
      db.queryForList(
        "select p.name,s.expires from subscriptions s join plans p on s.plan=p.id where workspace=? and expires>now()",
        wid
      )
    );
  }

  record Purchase(UUID request, BigDecimal amount, UUID plan) {}

  @Transactional
  @PostMapping("/workspaces/{wid}/orders")
  Object order(@PathVariable UUID wid, @RequestBody Purchase p) {
    a.check(wid, "Finance");
    require(purchases(), "Payment gateway is not configured.");
    String currency = lock(wid);
    var amount =
      p.plan == null
        ? p.amount
        : db.queryForObject(
            "select price from plans where id=? and active and currency=?",
            BigDecimal.class,
            p.plan,
            currency
          );
    require(
      amount != null && amount.signum() > 0 && amount.scale() <= 2 && p.request != null,
      "Invalid amount or request."
    );
    db.update(
      "insert into orders(workspace,request,amount,currency,plan,payer,description) values(?,?,?,?,?,?,coalesce((select name from plans where id=?),'Communication credits')) on conflict(workspace,request) do nothing",
      wid,
      p.request,
      amount,
      currency,
      p.plan,a.user(),p.plan
    );
    var row = db.queryForMap("select * from orders where workspace=? and request=?", wid, p.request);
    require(
      amount.compareTo((BigDecimal) row.get("amount")) == 0 && Objects.equals(p.plan, row.get("plan")),
      "Request already used."
    );
    return Map.of("id", row.get("id"), "checkout", gateway.checkout((UUID) row.get("id")));
  }

  @GetMapping("/public/gateway/orders/{id}")
  Object details(@PathVariable UUID id, @RequestHeader("X-Webhook-Token") String token) {
    checkHook(token);
    allow(purchases());
    return db.queryForMap("""
      select o.id,o.amount,o.currency,o.status,p.email from orders o
      join profiles p on p.id=o.payer join workspaces w on w.id=o.workspace
      where o.id=? and not w.suspended and not p.suspended and o.created>now()-interval '1 day'
      """, id);
  }

  @PostMapping("/public/gateway/payments/{id}")
  void verify(@PathVariable UUID id, @RequestHeader("X-Webhook-Token") String token) {
    checkHook(token);
    JsonNode receipt = gateway.payment(id);
    require(
      receipt != null &&
        receipt.path("order").asText().equals(id.toString()) &&
        !receipt.path("reference").asText().isBlank(),
      "Invalid payment."
    );
    tx.executeWithoutResult(status -> {
      var row = db.queryForMap("select * from orders where id=? for update", id);
      if (Set.of("Paid","Refunded").contains(row.get("status"))) return;
      var amount = (BigDecimal) row.get("amount");
      var wid = (UUID) row.get("workspace");
      String currency = lock(wid);
      require(
        currency.equals(receipt.path("currency").asText()) &&
          amount.compareTo(receipt.path("amount").decimalValue()) == 0,
        "Payment did not match order."
      );
      if ("Failed".equals(receipt.path("status").asText())) {
        db.update("update orders set status='Failed' where id=?", id);
        return;
      }
      require("Paid".equals(receipt.path("status").asText()), "Confirmation pending.");
      db.update(
        "update orders set status='Paid',paid_at=now(),provider_ref=? where id=?",
        receipt.get("reference").asText(),
        id
      );
      if (row.get("plan") == null) db.update(
        "insert into ledger(workspace,reference,amount,currency,reason) values(?,?,?,?,'Purchase')",
        wid,
        "order:" + id,
        amount,
        currency
      );
      else db.update(
        """
        insert into subscriptions(workspace,plan,expires) select ?,id,now()+make_interval(months=>months) from plans where id=?
        on conflict(workspace) do update set plan=excluded.plan,expires=greatest(subscriptions.expires,now())+(excluded.expires-now())
        """,
        wid,
        row.get("plan")
      );
    });
  }

  @GetMapping("/workspaces/{wid}/orders/{id}/invoice")
  Object invoice(@PathVariable UUID wid,@PathVariable UUID id) {
    a.check(wid,"Finance");
    return db.queryForMap("""
      select o.id,o.currency,o.amount,o.paid_at,o.description,o.provider_ref,o.status,w.name
      from orders o join workspaces w on w.id=o.workspace
      where o.workspace=? and o.id=? and o.status in ('Paid','Refunded')
      """,wid,id);
  }

  record Template(String name,String body) {}
  @PutMapping("/events/{id}/templates")
  @Transactional
  void template(@PathVariable UUID id,@RequestBody Template template) {
    UUID wid=a.space(id); a.check(wid,"Manager");
    db.update("""
      insert into templates(event,name,body) values(?,?,?) on conflict(event,name)
      do update set body=excluded.body
      """,id,template.name(),template.body());
    a.audit(wid,"Saved message template",id);
  }

  @Transactional
  @PostMapping("/public/gateway/unsubscribe")
  void stop(@RequestHeader("X-Webhook-Token") String token,@RequestBody Map<String,String> data) {
    checkHook(token);
    String phone=data.getOrDefault("phone","");
    require(phone.matches("[0-9]{7,15}"),"Invalid phone.");
    db.update("insert into suppressions(phone) values(?) on conflict do nothing",phone);
    db.update("update outbox set status='Cancelled' where status='Queued' and channel='WhatsApp' and ltrim(destination,'+')=?",phone);
  }

  @Transactional
  @PostMapping("/public/gateway/claim/{id}")
  Object claim(@PathVariable UUID id,@RequestHeader("X-Webhook-Token") String token) {
    checkHook(token);
    allow(campaignsEnabled());
    return db.queryForMap("""
      update outbox o set claimed_at=now() from events e join workspaces w on w.id=e.workspace
        join guests g on g.event=e.id where o.event=e.id and g.id=o.guest and o.id=? and
        (o.channel<>'WhatsApp' or not exists(select 1 from suppressions where phone=ltrim(o.destination,'+'))) and
        o.status='Sending' and o.claimed_at is null and not w.suspended and e.published=o.version
        and (g.details->>'optIn')::boolean and o.destination=case when o.channel='Email' then
          g.details->>'email' else g.details->>'phone' end
      returning o.id,o.destination,o.message,o.channel,o.variables::text as variables
      """,id);
  }

  record Campaign(UUID request, String channel, List<UUID> guests, String template, Instant due) {}

  @GetMapping("/events/{id}/campaigns")
  Object campaigns(@PathVariable UUID id) {
    var wid = a.space(id);
    a.check(wid, "Manager", "Finance");
    return Map.of(
      "enabled",
      campaignsEnabled(),
      "templates",db.queryForList("select name,body from templates where event=? order by name",id),
      "rates",
      db.queryForList(
        "select channel,price from channel_rates where enabled and currency=(select currency from workspaces where id=?)",
        wid
      ),
      "history",
      db.queryForList(
        "select channel,cost,currency,status,due from outbox where event=? order by due desc limit 100",
        id
      )
    );
  }

  @Transactional
  @PostMapping("/events/{id}/campaigns")
  Object send(@PathVariable UUID id, @RequestBody Campaign c) {
    UUID wid = a.space(id);
    a.check(wid, "Manager");
    require(campaignsEnabled(), "Messaging gateway is not configured.");
    require(
      c.request != null &&
        c.template != null &&
        !c.template.isBlank() &&
        c.template.length() < 1500 &&
        c.guests != null &&
        !c.guests.isEmpty(),
      "Choose recipients and a message."
    );
    String currency = lock(wid);
    var event = db.queryForMap(
      """
      select e.slug,e.revision,r.document->>'name' as name,r.document->>'date' as date from events e
      join revisions r on r.event=e.id and r.revision=e.published where e.id=? and e.published=e.revision for update of e
      """,
      id
    );
    BigDecimal cost = db.queryForObject(
      "select price from channel_rates where channel=? and currency=? and enabled",
      BigDecimal.class,
      c.channel,
      currency
    );
    require(c.guests.size()<=5000, "Too many recipients.");
    int queued = 0;
    for (UUID guest : new HashSet<>(c.guests)) {
      var g = db.queryForMap(
        """
        select g.name,details->>'email' as email,details->>'phone' as phone,g.code,g.seat,
          (select o->>'label' from jsonb_array_elements(r.document->'scene'->'objects') o where o->>'id'=g.table_id) as label
        from guests g join events e on e.id=g.event join revisions r on r.event=e.id and r.revision=e.published
        where g.event=? and g.id=? and (details->>'optIn')::boolean
        """,
        id,
        guest
      );
      String dest = Objects.toString(g.get("Email".equals(c.channel) ? "email" : "phone"), "");
      require(!dest.isBlank(), "A selected guest is missing a destination.");
      if(!"Email".equals(c.channel)) require(dest.matches("[+][1-9][0-9]{6,14}"),"Use a phone number with international country code.");
      if("WhatsApp".equals(c.channel)) require(Boolean.FALSE.equals(db.queryForObject(
        "select exists(select 1 from suppressions where phone=ltrim(?,'+'))",Boolean.class,dest)),"A recipient opted out.");
      String link = site + "/e/" + event.get("slug") + "#invite=" + g.get("code");
      String body = ("WhatsApp".equals(c.channel) ?
        "{{guest_name}} · {{event_name}} · {{event_link}}" : c.template)
        .replace("{{guest_name}}", g.get("name").toString())
        .replace("{{event_name}}", event.get("name").toString())
        .replace("{{event_date}}", event.get("date").toString())
        .replace("{{event_link}}", link)
        .replace("{{table_number}}", Objects.toString(g.get("label"), ""))
        .replace("{{seat_number}}", Objects.toString(g.get("seat"), ""));
      queued += db.update(
        """
        insert into outbox(event,guest,channel,message,destination,cost,currency,request,due,version,variables)
        values(?,?,?,?,?,?,?,?,?,?,jsonb_build_array(?::text,?::text,?::text)) on conflict do nothing
        """,
        id,
        guest,
        c.channel,
        body,
        dest,
        cost,
        currency,
        c.request,
        java.sql.Timestamp.from(c.due == null ? Instant.now() : c.due),
        event.get("revision"),g.get("name"),event.get("name"),link
      );
    }
    require(balance(wid).compareTo(reserved(wid)) >= 0, "Insufficient wallet balance.");
    a.audit(wid, "Scheduled " + queued + " messages", id);
    return Map.of("queued", queued);
  }

  @Scheduled(fixedDelay = 5000)
  void deliver() {
    if (!campaignsEnabled()) return;
    db.update("update outbox set status='Review' where status='Sending' and started_at<now()-interval '10 minutes'");
    db.update("""
      update outbox o set status='Cancelled' where o.status='Queued' and not exists (
        select 1 from events e join guests g on g.event=e.id where e.id=o.event and g.id=o.guest
          and (g.details->>'optIn')::boolean and e.published=o.version
          and o.destination=case when o.channel='Email' then g.details->>'email' else g.details->>'phone' end)
      """);
    var rows = tx.execute(status ->
      db.queryForList(
        """
        update outbox set status='Sending',started_at=now() where id in (
         select o.id from outbox o join events e on e.id=o.event join workspaces w on w.id=e.workspace
         join guests g on g.id=o.guest and g.event=o.event
         where o.status='Queued' and o.due<=now() and not w.suspended and e.published=e.revision and e.published=o.version
         and (g.details->>'optIn')::boolean and o.destination=case when o.channel='Email' then g.details->>'email' else g.details->>'phone' end
         order by o.due limit 10 for update of o skip locked
        ) returning id,channel,message,destination
        """
      )
    );
    for (var row : Objects.requireNonNull(rows)) {
      try {
        String ref = gateway.deliver(row);
        tx.executeWithoutResult(status -> {
          var msg = db.queryForMap(
            "select e.workspace,o.* from outbox o join events e on e.id=o.event where o.id=? for update of o",
            row.get("id")
          );
          var wid = (UUID) msg.get("workspace");
          lock(wid);
          db.update("update outbox set status='Accepted',provider_ref=? where id=?", ref, row.get("id"));
          reconcile(ref);
          if (((BigDecimal) msg.get("cost")).signum() > 0) db.update(
            "insert into ledger(workspace,reference,amount,currency,reason) values(?,?,-?,?,'Message')",
            wid,
            "message:" + row.get("id"),
            msg.get("cost"),
            msg.get("currency")
          );
        });
      } catch (RuntimeException ex) {
        db.update("update outbox set status='Review' where id=? and status='Sending'", row.get("id"));
      }
    }
  }

  @Scheduled(fixedDelay=60000)
  void reconcileEarlyReceipts() {
    db.update("""
      update outbox o set status=d.status from delivery_events d
      where o.provider_ref=d.reference and o.status='Accepted'
      """);
  }

  private void reconcile(String ref) {
    db.update("""
      update outbox o set status=d.status from delivery_events d
      where o.provider_ref=d.reference and d.reference=? and o.status='Accepted'
      """,ref);
  }

  @Transactional
  @PostMapping("/public/gateway/delivery")
  void delivered(@RequestHeader("X-Webhook-Token") String token, @RequestBody Map<String, String> data) {
    checkHook(token);
    require(Set.of("Failed", "Delivered").contains(data.get("status")), "Unknown status.");
    var ref=data.get("reference");
    require(ref!=null && !ref.isBlank() && ref.length()<300,"Invalid reference.");
    db.update("insert into delivery_events(reference,status) values(?,?) on conflict do nothing",
      ref,data.get("status"));
    reconcile(ref);
  }
}
