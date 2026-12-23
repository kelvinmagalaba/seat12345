package africa.venueflow;

import static africa.venueflow.Access.*;

import com.fasterxml.jackson.databind.*;
import java.nio.*;
import java.util.*;
import org.springframework.http.MediaType;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** Extract a bounded triangle mesh. Never serve the original upload or resolve model URLs. */
@RestController
@RequestMapping("/api/v1")
class Assets {

  private final Access a;
  private final ObjectMapper json;

  Assets(Access a, ObjectMapper json) {
    this.a = a;
    this.json = json;
  }

  record Mesh(float[] positions, int[] indices) {}

  static final String ERROR =
    "Use a self-contained, uncompressed glTF 2 or GLB with one triangle mesh and no textures.";

  private static ByteBuffer slice(JsonNode root, JsonNode acc, byte[] bytes, int width) {
    int viewId = acc.path("bufferView").asInt(-1);
    JsonNode view = root.path("bufferViews").path(viewId);
    int offset = view.path("byteOffset").asInt(0),
      start = acc.path("byteOffset").asInt(0),
      length = view.path("byteLength").asInt();
    long total = (long) acc.path("count").asInt() * width;
    require(
      !acc.has("sparse") &&
        view.path("buffer").asInt(-1) == 0 &&
        offset >= 0 &&
        start >= 0 &&
        length > 0 &&
        view.path("byteStride").asInt(width) == width &&
        total > 0 &&
        start + total <= length &&
        (long) offset + length <= bytes.length,
      ERROR
    );
    return ByteBuffer.wrap(bytes, offset + start, (int) total).order(ByteOrder.LITTLE_ENDIAN);
  }

  static Mesh load(byte[] file, ObjectMapper json) {
    require(file.length >= 20 && file.length <= 4000000, ERROR);
    try {
      JsonNode root;
      byte[] bytes;
      ByteBuffer buf = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN);
      if (buf.getInt() == 0x46546c67) {
        require(buf.getInt() == 2 && buf.getInt() == file.length, ERROR);
        int length = buf.getInt();
        require(buf.getInt() == 0x4e4f534a && length > 0 && length <= buf.remaining() - 8, ERROR);
        root = json.readTree(file, buf.position(), length);
        buf.position(buf.position() + length);
        int bin = buf.getInt();
        require(buf.getInt() == 0x004e4942 && bin == buf.remaining(), ERROR);
        bytes = new byte[bin];
        buf.get(bytes);
        require(!root.at("/buffers/0").has("uri"), ERROR);
      } else {
        root = json.readTree(file);
        String uri = root.at("/buffers/0/uri").asText("");
        require(
          uri.startsWith("data:application/octet-stream;base64,") ||
            uri.startsWith("data:application/gltf-buffer;base64,"),
          ERROR
        );
        bytes = Base64.getDecoder().decode(uri.substring(uri.indexOf(',') + 1));
      }
      require(
        "2.0".equals(root.at("/asset/version").asText()) &&
          root.path("buffers").size() == 1 &&
          root.path("meshes").size() == 1 &&
          root.at("/meshes/0/primitives").size() == 1 &&
          !root.has("images") &&
          !root.has("extensionsRequired") &&
          !root.has("animations"),
        ERROR
      );
      var primitive = root.at("/meshes/0/primitives/0");
      require(primitive.path("mode").asInt(4) == 4 && !primitive.has("extensions"), ERROR);
      var pos = root.path("accessors").path(primitive.at("/attributes/POSITION").asInt(-1));
      int vertices = pos.path("count").asInt();
      require(
        "VEC3".equals(pos.path("type").asText()) &&
          pos.path("componentType").asInt() == 5126 &&
          vertices >= 3 &&
          vertices <= 60000,
        ERROR
      );
      var v = slice(root, pos, bytes, 12);
      float[] positions = new float[vertices * 3];
      for (int i = 0; i < positions.length; i++) {
        var n = v.getFloat();
        require(Float.isFinite(n) && Math.abs(n) < 100000, ERROR);
        positions[i] = n;
      }
      var idx = root.path("accessors").path(primitive.path("indices").asInt(-1));
      int count = primitive.has("indices") ? idx.path("count").asInt() : vertices;
      require(count > 0 && count % 3 == 0 && count <= 60000, ERROR);
      int[] indices = new int[count];
      if (primitive.has("indices")) {
        int width = switch (idx.path("componentType").asInt()) {
          case 5121 -> 1;
          case 5123 -> 2;
          case 5125 -> 4;
          default -> 0;
        };
        require(width > 0 && "SCALAR".equals(idx.path("type").asText()), ERROR);
        var in = slice(root, idx, bytes, width);
        for (int i = 0; i < count; i++) {
          int n =
            width == 1
              ? Byte.toUnsignedInt(in.get())
              : width == 2
                ? Short.toUnsignedInt(in.getShort())
                : in.getInt();
          require(n >= 0 && n < vertices, ERROR);
          indices[i] = n;
        }
      } else for (int i = 0; i < count; i++) indices[i] = i;
      return new Mesh(positions, indices);
    } catch (java.io.IOException | IllegalArgumentException | BufferUnderflowException ex) {
      throw new org.springframework.web.server.ResponseStatusException(
        org.springframework.http.HttpStatus.BAD_REQUEST,
        ERROR
      );
    }
  }

  @GetMapping("/public/assets")
  Object catalog() {
    return a.db.queryForList(
      "select id,name,category,version,triangles from assets where state='Published' order by category,name,version desc"
    );
  }

  @GetMapping(value = "/public/assets/{id}", produces = MediaType.APPLICATION_JSON_VALUE)
  String mesh(@PathVariable UUID id) {
    return a.db.queryForObject(
      "select mesh::text from assets where id=? and state<>'Draft'",
      String.class,
      id
    );
  }

  @GetMapping("/admin/assets")
  Object list() {
    allow(a.isAdmin());
    return a.db.queryForList(
      "select id,name,category,version,state,triangles from assets order by created desc"
    );
  }

  @Transactional
  @PostMapping(value = "/admin/assets", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  Object upload(
    @RequestParam String name,
    @RequestParam String category,
    @RequestParam MultipartFile model
  ) throws java.io.IOException {
    allow(a.isAdmin());
    require(
      !name.isBlank() && !category.isBlank() && name.length() < 100 && category.length() < 80,
      "Provide a name and category."
    );
    Mesh clean = load(model.getBytes(), json);
    UUID id = a.db.queryForObject(
      """
      insert into assets(name,category,version,mesh,triangles)
      select ?,?,coalesce(max(version),0)+1,?::jsonb,? from assets where name=? returning id
      """,
      UUID.class,
      name,
      category,
      json.writeValueAsString(clean),
      clean.indices.length / 3,
      name
    );
    a.audit(null, "Uploaded model", id);
    return Map.of("id", id);
  }

  @Transactional
  @PostMapping("/admin/assets/{id}/{status:Published|Archived}")
  void publish(@PathVariable UUID id, @PathVariable String status) {
    allow(a.isAdmin());
    require(
      a.db.update(
        "update assets set state=? where id=? and (state<>'Draft' or ?='Published')",
        status,
        id,
        status
      ) == 1,
      "Invalid state."
    );
    a.audit(null, "Model " + status, id);
  }
}
