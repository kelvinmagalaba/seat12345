package africa.venueflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.math.BigDecimal;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest(
  properties = { "WEBHOOK_TOKEN=test-only-token-with-sufficient-length", "PUBLIC_URL=https://test.invalid" }
)
@AutoConfigureMockMvc
@ActiveProfiles("local")
@Transactional
class WorkflowTest {

  @Autowired
  MockMvc mvc;

  @Autowired
  JdbcTemplate db;

  @Autowired
  ObjectMapper json;

  @MockitoBean
  Gateway gateway;

  @Autowired
  Commerce commerce;
  @Autowired
  Access access;

  String auth = "";
  static final String ROOT = "/api/v1",
    HOOK = "test-only-token-with-sufficient-length";

  JsonNode call(String method, String path, Object data, int status) throws Exception {
    var req = request(org.springframework.http.HttpMethod.valueOf(method), ROOT + path)
      .contentType("application/json")
      .header("X-Webhook-Token", HOOK);
    if (!auth.isEmpty()) req.header("Authorization", "Bearer " + auth);
    if (data != null) req.content(json.writeValueAsString(data));
    var result = mvc.perform(req).andReturn().getResponse();
    assertEquals(status, result.getStatus(), result.getContentAsString());
    return json.readTree(result.getContentAsString());
  }

  String signUp() throws Exception {
    auth = "";
    auth = call(
      "POST",
      "/local/register",
      Map.of("email", UUID.randomUUID() + "@example.test", "password", "localTest1234"),
      200
    )
      .get("token")
      .asText();
    return auth;
  }

  String workspace() throws Exception {
    return (
      "/workspaces/" +
      call(
        "POST",
        "/workspaces",
        Map.of(
          "kind",
          "Business",
          "name",
          "Harbour",
          "zone",
          "Africa/Dar_es_Salaam",
          "country",
          "Tanzania",
          "currency",
          "TZS"
        ),
        200
      )
        .get("id")
        .asText()
    );
  }

  ObjectNode draft() throws Exception {
    ObjectNode d = (ObjectNode) json.readTree(
      """
       {"name":"Spring","slug":"event-test","date":"2027-03-15","capacity":10,"zone":"Africa/Dar_es_Salaam","currency":"TZS",
       "scene":{"width":12,"depth":12,"theme":"Blank venue","objects":[{"id":"door","label":"Arrival","kind":"entrance","x":5,"z":11,"d":1,"w":2},
       {"id":"t","label":"One","kind":"round","x":4,"z":4,"w":2,"d":2,"capacity":3}]},
       "guests":[],"program":[],"menu":[],"gallery":true}
      """
    );
    d.withArray("guests")
      .addObject()
      .put("id", UUID.randomUUID().toString())
      .put("code", UUID.randomUUID().toString())
      .put("name", "Asha Mushi")
      .put("table", "t")
      .put("seat", 1)
      .put("phone", "+255000000000")
      .put("optIn", true);
    d.put("slug", "test-" + UUID.randomUUID());
    return d;
  }

  @Test
  void isolationAndPublication() throws Exception {
    call("GET", "/me", null, 401);
    String owner = signUp(),
      w = workspace();
    call("GET", "/admin", null, 403);
    var d = draft();
    String path =
      "/events/" +
      call("POST", w + "/events", d, 200)
        .get("id")
        .asText();
    String pub = "/public/events/" + d.get("slug").asText();
    call("GET", pub, null, 404);
    signUp();
    call("GET", path, null, 403);
    call("GET", w + "/events", null, 403);
    call("GET", w + "/wallet", null, 403);
    String invitee = call("GET", "/me", null, 200).get("email").asText();
    String other = auth;
    String actor = call("GET","/me",null,200).path("id").asText();
    auth = owner;
    call("POST", w + "/team", Map.of("email", invitee, "role", "Viewer"), 200);
    auth = other;
    var invite = call("GET", "/me", null, 200).get("invites").get(0).get("id").asText();
    call("POST", "/invitations/" + invite + "/accept", Map.of(), 200);
    auth = owner;
    String access = w+"/members/"+actor+"/access";
    call("PUT",access,Map.of("restricted",true,"events",List.of()),200);
    auth = other;
    assertTrue(call("GET",w+"/events",null,200).isEmpty());
    call("GET",path,null,403);
    call("GET",path+"/history",null,403);
    call("PUT",access,Map.of("restricted",false,"events",List.of()),403);
    auth = owner;
    call("PUT",access,Map.of("restricted",true,"events",List.of(path.substring(8))),200);
    auth = other;
    assertEquals(1,call("GET",w+"/events",null,200).size());
    var view = call("GET", path, null, 200);
    assertTrue(view.at("/data/guests/0/code").isNull());
    assertFalse(view.toString().contains("Asha"));
    call("POST", path + "/publish", Map.of("revision", 1), 403);
    auth = owner;
    call("POST", path + "/publish", Map.of("revision", 1), 200);
    var guest = (ObjectNode) d.get("guests").get(0);
    guest.put("seat", 4);
    call("PUT", path, Map.of("revision", 1, "data", d), 400);
    guest.put("seat", 1);
    d.withArray("guests").add(
      guest.deepCopy().put("id", UUID.randomUUID().toString()).put("code", UUID.randomUUID().toString())
    );
    call("PUT", path, Map.of("revision", 1, "data", d), 400);
    d.withArray("guests").remove(1);
    d.put("name", "Unpublished");
    guest.put("seat", 2);
    call("PUT", path, Map.of("revision", 1, "data", d), 200);
    call("PUT", path, Map.of("revision", 1, "data", d), 409);
    auth = "";
    var publicData = call("GET", pub, null, 200);
    assertEquals("Spring", publicData.get("name").asText());
    assertFalse(publicData.has("guests"));
    assertFalse(publicData.toString().contains("Asha"));
    var seat = call("POST", pub + "/find-seat", Map.of("name", "Asha Mushi"), 200);
    assertEquals(1, seat.get("results").get(0).get("seat").asInt());
    assertFalse(seat.toString().contains("phone"));
    call("POST", pub + "/check-in", Map.of("code", UUID.randomUUID()), 403);
    call("POST", pub + "/check-in", Map.of("code", guest.get("code")), 200);
    auth = owner;
    call("POST", path + "/restore/1", Map.of("revision", 2), 200);
    call("POST", path + "/unpublish", Map.of("revision", 3), 200);
    call("GET", pub, null, 404);
  }

  @Test
  void businessReportsAndPlatformControls() throws Exception {
    String user=signUp();
    var me=call("GET","/me",null,200);
    String w=workspace();
    var event=call("POST",w+"/events",draft(),200);
    call("POST",w+"/clients",Map.of("name","Aisha","contact","private"),200);
    var client=call("GET",w+"/clients",null,200).at("/clients/0/id");
    call("PUT",w+"/clients/events/"+event.path("id").asText(),Map.of("client",client),200);
    var report=call("GET",w+"/clients",null,200).at("/report/0");
    assertEquals(1,report.path("seated").asInt());
    assertEquals("Aisha",report.path("client_name").asText());
    signUp();
    call("GET",w+"/clients",null,403);
    call("POST","/public/contact",Map.of("email","one@example.test","message","Test enquiry"),200);
    call("GET","/admin/contact",null,403);
    var settings=Map.of("max_team",3,"allow_purchases",false,"allow_campaigns",true);
    call("PUT","/admin/settings",settings,403);
    auth=user;
    String old=access.admin;
    try {
      access.admin=me.path("id").asText();
      var contact=call("GET","/admin/contact",null,200).at("/0/id").asText();
      assertFalse(contact.isBlank());
      call("DELETE","/admin/contact/"+contact,null,200);
      call("PUT","/admin/settings",settings,200);
      assertEquals(3,call("GET","/admin",null,200).at("/settings/max_team").asInt());
    } finally { access.admin=old; }
  }

  @Test
  void privateInvitesAndGalleryModeration() throws Exception {
    String owner=signUp();
    var d=draft().put("privateSearch",true);
    String id=call("POST",workspace()+"/events",d,200).path("id").asText();
    String event="/events/"+id;
    String pub="/public/events/"+d.path("slug").asText();
    call("POST",event+"/publish",Map.of("revision",1),200);
    auth="";
    call("POST",pub+"/find-seat",Map.of("name","Asha Mushi"),403);
    String code=d.at("/guests/0/code").asText();
    assertEquals(1,call("POST",pub+"/find-seat",Map.of("code",code),200).path("results").size());
    var png=new java.io.ByteArrayOutputStream();
    javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(500,100,1),"png",png);
    var file=new MockMultipartFile("photo","one.png","image/png",png.toByteArray());
    var response=mvc.perform(multipart(ROOT+pub+"/photos").file(file).header("X-Invite-Code",code)).andReturn().getResponse();
    assertEquals(200,response.getStatus());
    assertTrue(call("GET",pub+"/gallery",null,200).isEmpty());
    auth=owner;
    String photo=call("GET",event+"/photos",null,200).get(0).path("id").asText();
    call("POST",event+"/photos/"+photo+"/Approved",null,200);
    auth="";
    var thumb=mvc.perform(get(ROOT+pub+"/gallery/"+photo).param("thumbnail","true")).andReturn().getResponse();
    assertEquals(200,thumb.getStatus());
    assertEquals(420,javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(thumb.getContentAsByteArray())).getWidth());
  }

  @Test
  void blocksPublishingOverlappingChairs() throws Exception {
    signUp();
    String w=workspace();
    var d=draft();
    ((ObjectNode)d.at("/scene/objects/1")).put("capacity",30);
    String path="/events/"+call("POST",w+"/events",d,200).path("id").asText();
    call("POST",path+"/publish",Map.of("revision",1),400);
    assertTrue(call("GET",path,null,200).path("published").isNull());
  }

  @Test
  void layoutsAndSeatHistory() throws Exception {
    signUp();
    String w=workspace();
    var d=draft();
    String path="/events/"+call("POST",w+"/events",d,200).path("id").asText();
    var req=Map.of("name","Banquet","revision",1);
    String venue=w+"/venues/"+call("POST",path+"/venues",req,200).path("id").asText();
    assertEquals(2,call("POST",path+"/venues",req,200).path("version").asInt());
    var scene=call("GET",venue,null,200);
    assertFalse(scene.has("guests"));
    assertEquals(2,scene.path("objects").size());
    var guest=(ObjectNode)d.at("/guests/0");
    guest.putArray("avoid").add("t");
    call("PUT",path,Map.of("revision",1,"data",d),400);
    guest.remove("avoid");
    guest.put("seat",2);
    call("PUT",path,Map.of("revision",1,"data",d),200);
    var log=call("GET",path+"/guests/"+guest.path("id").asText()+"/seating",null,200);
    assertEquals(2,log.size());
    assertEquals(2,log.get(0).path("seat").asInt());
    signUp();
    call("GET",venue,null,403);
  }

  @Test
  void verifiedSubscriptionEnforcesEventLimit() throws Exception {
    when(gateway.enabled()).thenReturn(true);
    when(gateway.checkout(any())).thenReturn("https://test.invalid/checkout");
    signUp();
    String w=workspace();
    db.update("update platform_settings set allow_purchases=true");
    UUID plan=db.queryForObject("""
      insert into plans(name,currency,price,months,max_events,max_guests)
      values('Test','TZS',100,1,1,3) returning id
      """,UUID.class);
    var order=call("POST",w+"/orders",Map.of("request",UUID.randomUUID(),"plan",plan),200).path("id").asText();
    var receipt=json.createObjectNode().put("order",order).put("reference",UUID.randomUUID().toString())
      .put("currency","TZS").put("status","Paid").put("amount",100);
    when(gateway.payment(any())).thenReturn(receipt);
    call("POST","/public/gateway/payments/"+order,null,200);
    var wallet=call("GET",w+"/wallet",null,200);
    assertEquals(0,wallet.path("balance").asInt());
    assertEquals("Test",wallet.at("/subscription/0/name").asText());
    call("POST",w+"/events",draft(),200);
    call("POST",w+"/events",draft(),400);
  }

  @Test
  void relayClaimOnlyOnce() throws Exception {
    when(gateway.enabled()).thenReturn(true);
    signUp();
    String w=workspace();
    db.update("update platform_settings set allow_campaigns=true");
    db.update("insert into channel_rates values('WhatsApp','TZS',0,true)");
    var data=draft();
    String event=call("POST",w+"/events",data,200).path("id").asText();
    String path="/events/"+event;
    call("POST",path+"/publish",Map.of("revision",1),200);
    var campaign=Map.of("request",UUID.randomUUID(),"guests",List.of(data.at("/guests/0/id")),
      "template","Invitation","channel","WhatsApp");
    call("POST",path+"/campaigns",campaign,200);
    String id=db.queryForObject("update outbox set status='Sending' where event=? returning id",UUID.class,
      UUID.fromString(event)).toString();
    String claim="/public/gateway/claim/"+id;
    assertEquals(403,mvc.perform(post(ROOT+claim).header("X-Webhook-Token","invalid")).andReturn().getResponse().getStatus());
    assertEquals("WhatsApp",call("POST",claim,null,200).path("channel").asText());
    call("POST",claim,null,404);
    call("POST","/public/gateway/unsubscribe",Map.of("phone","255000000000"),200);
    call("POST",path+"/campaigns",campaign,400);
  }

  @Test
  void verifiedCreditAndMessageDebitOnce() throws Exception {
    when(gateway.enabled()).thenReturn(true);
    when(gateway.checkout(any())).thenReturn("https://test.invalid/checkout");
    signUp();
    String w = workspace();
    var request = Map.of("request", UUID.randomUUID(), "amount", 100);
    assertFalse(call("GET",w+"/wallet",null,200).get("enabled").asBoolean());
    call("POST",w+"/orders",request,400);
    db.update("update platform_settings set allow_purchases=true,allow_campaigns=true");
    String order = call("POST", w + "/orders", request, 200)
      .get("id")
      .asText();
    assertEquals(
      order,
      call("POST", w + "/orders", request, 200)
        .get("id")
        .asText()
    );
    String hook = "/public/gateway/payments/" + order;
    var receipt = json
      .createObjectNode()
      .put("order", order)
      .put("reference", UUID.randomUUID().toString())
      .put("currency", "TZS")
      .put("status", "Paid")
      .put("amount", 50);
    when(gateway.payment(any())).thenReturn(receipt);
    call("POST", hook, null, 400);
    receipt.put("amount", 100);
    call("POST", hook, null, 200);
    call("POST", hook, null, 200);
    assertEquals(
      100,
      call("GET", w + "/wallet", null, 200)
        .get("balance")
        .asInt()
    );
    var invoice=call("GET",w+"/orders/"+order+"/invoice",null,200);
    assertEquals("Communication credits",invoice.path("description").asText());
    assertEquals(100,invoice.path("amount").asInt());
    db.update("insert into channel_rates values('SMS','TZS',20,true)");
    var d = draft();
    String path =
      "/events/" +
      call("POST", w + "/events", d, 200)
        .get("id")
        .asText();
    call("POST", path + "/publish", Map.of("revision", 1), 200);
    var campaign = Map.of(
      "request",
      UUID.randomUUID(),
      "guests",
      List.of(d.get("guests").get(0).get("id")),
      "template",
      "Welcome {{guest_name}}",
      "channel",
      "SMS"
    );
    call("POST", path + "/campaigns", campaign, 200);
    call("POST", path + "/campaigns", campaign, 200);
    when(gateway.deliver(any())).thenReturn(UUID.randomUUID().toString());
    db.update("update outbox set due=now() where event=?", UUID.fromString(path.substring(8)));
    commerce.deliver();
    commerce.deliver();
    verify(gateway, times(1)).deliver(any());
    String reference=db.queryForObject("select provider_ref from outbox where event=?",String.class,UUID.fromString(path.substring(8)));
    call("POST","/public/gateway/delivery",Map.of("reference",reference,"status","Delivered"),200);
    call("POST","/public/gateway/delivery",Map.of("reference",reference,"status","Delivered"),200);
    assertEquals("Delivered",call("GET",path+"/campaigns",null,200).at("/history/0/status").asText());
    call("PUT",path+"/templates",Map.of("name","Hello","body","Hello {{guest_name}}"),200);
    assertEquals("Hello",call("GET",path+"/campaigns",null,200).at("/templates/0/name").asText());
    assertEquals(
      80,
      call("GET", w + "/wallet", null, 200)
        .get("balance")
        .asInt()
    );
  }
}
