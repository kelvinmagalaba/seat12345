package africa.venueflow;

import static africa.venueflow.Access.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.*;
import java.util.*;

record EventData(
  String name,
  String slug,
  String category,
  String date,
  String start,
  String end,
  String venue,
  String location,
  String host,
  String description,
  String cover,
  String zone,
  String currency,
  String country,
  int capacity,
  Scene scene,
  List<Guest> guests,
  List<Item> menu,
  List<Item> program,
  boolean privateSearch,
  boolean gallery,
  boolean introductions,
  String announcement
) {
  record Fixture(
    String id,
    String kind,
    String label,
    double x,
    double z,
    double w,
    double d,
    double angle,
    int capacity,
    String color,
    Map<String, List<Double>> offsets,
    UUID assetId
  ) {}

  record Scene(double width, double depth, String theme, String floor, List<Fixture> objects) {}

  record Guest(
    UUID id,
    String name,
    String phone,
    String email,
    String group,
    String category,
    String notes,
    String rsvp,
    String accessibility,
    String table,
    Integer seat,
    boolean locked,
    boolean consent,
    String intro,
    boolean optIn,
    Set<String> avoid,
    UUID code
  ) {}

  record Item(
    String title,
    String detail,
    String category,
    String start,
    String end,
    String image,
    boolean hidden
  ) {}

  static final Set<String> TABLES = Set.of("round", "rectangle", "vip", "square", "head");
  static final Set<String> PROPS = Set.of(
    "stage",
    "dance",
    "entrance",
    "exit",
    "wall",
    "column",
    "desk",
    "tree",
    "chair",
    "screen",
    "lamp",
    "checkpoint",
    "stairs",
    "window",
    "plant",
    "asset"
  );

  static boolean validImage(String url) {
    return url == null || url.isBlank() || url.matches("https://[^\\s]{1,1500}");
  }

  void validate() {
    require(
      name != null &&
        !name.isBlank() &&
        name.length() <= 120 &&
        slug != null &&
        slug.matches("[a-z0-9][a-z0-9-]{2,89}"),
      "Enter an event name and URL with at least three letters or numbers."
    );
    require(
      date != null &&
        zone != null &&
        currency != null &&
        capacity > 0 &&
        capacity <= 5000 &&
        validImage(cover),
      "Check date, capacity and cover URL."
    );
    LocalDate.parse(date);
    ZoneId.of(zone);
    Currency.getInstance(currency);
    if (start != null && !start.isBlank()) LocalTime.parse(start);
    if (end != null && !end.isBlank()) LocalTime.parse(end);
    require(
      scene != null &&
        scene.width >= 6 &&
        scene.width <= 150 &&
        scene.depth >= 6 &&
        scene.depth <= 150 &&
        (scene.floor==null || scene.floor.matches("#[0-9a-fA-F]{6}")) &&
        scene.objects != null &&
        scene.objects.size() <= 600,
      "Check room dimensions and object count."
    );
    Map<String, Fixture> objects = new HashMap<>();
    int chairs = 0;
    for (Fixture f : scene.objects) {
      require(
        f != null &&
          f.id != null &&
          f.id.matches("[a-zA-Z0-9_-]{1,64}") &&
          objects.putIfAbsent(f.id, f) == null &&
          f.label != null && f.label.length()<=100 && Double.isFinite(f.angle) &&
          (f.color==null || f.color.matches("#[0-9a-fA-F]{6}")) &&
          f.kind != null &&
          (TABLES.contains(f.kind) || PROPS.contains(f.kind)),
        "Invalid object or duplicate ID."
      );
      double cos = Math.abs(Math.cos(Math.toRadians(f.angle))),
        sin = Math.abs(Math.sin(Math.toRadians(f.angle)));
      double dx = (cos * f.w + sin * f.d) / 2,
        dz = (cos * f.d + sin * f.w) / 2;
      require(
        f.w >= .1 &&
          f.d >= .1 &&
          f.x >= dx - .001 &&
          f.x + dx <= scene.width + .001 &&
          f.z >= dz - .001 &&
          f.z + dz <= scene.depth + .001,
        f.label + " must be inside the venue."
      );
      require(
        TABLES.contains(f.kind) ? f.capacity >= 1 && f.capacity <= 30 : f.capacity == 0,
        "Check the table capacity."
      );
      require("asset".equals(f.kind) == (f.assetId != null), "Use a valid published asset.");
      chairs += f.capacity;
      if (f.offsets != null) for (var pair : f.offsets.values())
        require(pair!=null && pair.size() == 2 && pair.stream().allMatch(n -> n!=null && Math.abs(n) <= 2), "Check chair positions.");
    }
    require(
      chairs <= 5000 && guests != null && guests.size() <= capacity,
      "The guest list or seating exceeds capacity."
    );
    Set<String> seats = new HashSet<>();
    Set<UUID> ids = new HashSet<>();
    Set<UUID> codes = new HashSet<>();
    for (Guest g : guests) {
      require(
        g != null &&
          g.id != null &&
          g.code != null &&
          ids.add(g.id) &&
          codes.add(g.code) &&
          g.name != null &&
          !g.name.isBlank() &&
          g.name.length() <= 160,
        "Check guest names and invitation IDs."
      );
      if (g.table == null) {
        require(g.seat == null, "Choose a table first.");
        continue;
      }
      require(g.avoid == null || !g.avoid.contains(g.table), "This guest cannot sit at the selected table.");
      var t = objects.get(g.table);
      require(
        t != null && g.seat != null && g.seat > 0 && g.seat <= t.capacity,
        "Move " + g.name + " before removing this chair."
      );
      require(seats.add(g.table + "/" + g.seat), "Two guests cannot share a seat.");
    }
    require(
      menu != null && program != null && menu.size() + program.size() <= 500,
      "Check menu and program."
    );
    for (var items : List.of(menu, program))
      for (var item : items)
        require(
          item != null && item.title != null && !item.title.isBlank() && validImage(item.image),
          "Each item needs a title and any image must use HTTPS."
        );
  }

  ObjectNode publicView(ObjectMapper mapper) {
    ObjectNode view = mapper.valueToTree(this);
    view.remove("guests");
    view.set(
      "menu",
      mapper.valueToTree(
        menu
          .stream()
          .filter(i -> !i.hidden)
          .toList()
      )
    );
    view.set(
      "program",
      mapper.valueToTree(
        program
          .stream()
          .filter(i -> !i.hidden)
          .toList()
      )
    );
    return view;
  }
}
