package africa.venueflow;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class AssetsTest {

  @Test
  void onlyBoundedEmbeddedTriangles() {
    var bytes = ByteBuffer.allocate(36).order(ByteOrder.LITTLE_ENDIAN);
    for (float f : new float[] { 0, 0, 0, 1, 0, 0, 0, 1, 1 }) bytes.putFloat(f);
    String uri = "data:application/octet-stream;base64," + Base64.getEncoder().encodeToString(bytes.array());
    String source = """
    {"asset":{"version":"2.0"},"buffers":[{"uri":"%s","byteLength":36}],"bufferViews":[{"buffer":0,"byteLength":36}],
    "accessors":[{"componentType":5126,"type":"VEC3","count":3,"bufferView":0}],
    "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}]}
    """.formatted(uri);
    var json = new ObjectMapper();
    assertArrayEquals(new int[] { 0, 1, 2 }, Assets.load(source.getBytes(), json).indices());
    assertThrows(ResponseStatusException.class, () ->
      Assets.load(source.replace(uri, "https://example.test/mesh").getBytes(), json)
    );
    assertThrows(ResponseStatusException.class, () ->
      Assets.load(source.replace("36", "20").getBytes(), json)
    );
  }
}
