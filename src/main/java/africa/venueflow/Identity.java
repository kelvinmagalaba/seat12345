package africa.venueflow;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.annotation.*;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.*;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;

record Actor(UUID id, String email) {}

interface Identity {
  Actor verify(String token);
}

@org.springframework.stereotype.Component
@Profile("!local")
class HostedIdentity implements Identity {

  private final RestClient client;

  HostedIdentity(@Value("${supabase.url}") String url, @Value("${supabase.key}") String key) {
    if (!url.startsWith("https://") || key.isBlank()) throw new IllegalStateException(
      "Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY"
    );
    var factory = new org.springframework.http.client.SimpleClientHttpRequestFactory();
    factory.setConnectTimeout(4000);
    factory.setReadTimeout(5000);
    client = RestClient.builder()
      .requestFactory(factory)
      .baseUrl(url + "/auth/v1")
      .defaultHeader("apikey", key)
      .build();
  }

  public Actor verify(String token) {
    try {
      JsonNode user = client
        .get()
        .uri("/user")
        .headers(h -> h.setBearerAuth(token))
        .retrieve()
        .body(JsonNode.class);
      if (user == null || !user.hasNonNull("email_confirmed_at") || !user.hasNonNull("email")) return null;
      return new Actor(
        UUID.fromString(user.get("id").asText()),
        user.get("email").asText().toLowerCase(Locale.ROOT)
      );
    } catch (RestClientException | IllegalArgumentException ex) {
      return null;
    }
  }
}

@Configuration
class ApiSecurity {

  private final Map<String, AtomicInteger> counts = new ConcurrentHashMap<>();
  private long minute;

  private synchronized boolean throttle(String ip, String path) {
    long now = System.currentTimeMillis() / 60000;
    if (now != minute) {
      counts.clear();
      minute = now;
    }
    int max = path.endsWith("/contact") && path.contains("/public/") ? 5 : path.endsWith("/photos")
      ? 12
      : path.endsWith("/find-seat") || path.contains("/local/") || path.endsWith("/check-in")
        ? 25
        : 500;
    return counts.computeIfAbsent(ip + "-" + max, k -> new AtomicInteger()).incrementAndGet() > max;
  }

  @Bean
  SecurityFilterChain chain(HttpSecurity http, Identity identity, JdbcTemplate db) throws Exception {
    // No cookie-based authentication. The client explicitly supplies a bearer token.
    return http
      .csrf(c -> c.disable())
      .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
      .authorizeHttpRequests(auth ->
        auth
          .requestMatchers("/api/v1/public/**", "/api/v1/local/**", "/error")
          .permitAll()
          .requestMatchers("/api/**")
          .authenticated()
          .anyRequest()
          .permitAll()
      )
      .exceptionHandling(e -> e.authenticationEntryPoint((r, s, ex) -> s.sendError(401)))
      .addFilterBefore(
        new OncePerRequestFilter() {
          protected void doFilterInternal(HttpServletRequest r, HttpServletResponse s, FilterChain next)
            throws ServletException, IOException
          {
            String path = r.getRequestURI();
            if (path.startsWith("/api/") && throttle(r.getRemoteAddr(), path)) {
              s.sendError(429);
              return;
            }
            String h = r.getHeader("Authorization");
            if (
              path.startsWith("/api/") &&
              !path.startsWith("/api/v1/public/") &&
              h != null &&
              h.startsWith("Bearer ")
            ) {
              Actor a = identity.verify(h.substring(7));
              if (a != null) {
                db.update(
                  "insert into profiles(id,email) values(?,?) on conflict(id) do update set email=excluded.email where profiles.email<>excluded.email",
                  a.id(),
                  a.email()
                );
                if (
                  Boolean.TRUE.equals(
                    db.queryForObject("select suspended from profiles where id=?", Boolean.class, a.id())
                  )
                ) {
                  s.sendError(403);
                  return;
                }
                SecurityContextHolder.getContext().setAuthentication(
                  new UsernamePasswordAuthenticationToken(a, null, List.of())
                );
              }
            }
            next.doFilter(r, s);
          }
        },
        AnonymousAuthenticationFilter.class
      )
      .build();
  }
}

@Profile("local")
@RestController
@RequestMapping("/api/v1/local")
class LocalAccounts implements Identity {

  record Credentials(String email, String password) {}

  record Access(Actor actor, Instant expiry) {}

  private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
  private final Map<String, Access> sessions = new ConcurrentHashMap<>();
  private final JdbcTemplate db;

  LocalAccounts(JdbcTemplate db) {
    this.db = db;
    db.execute(
      "create table if not exists local_credentials(id uuid primary key default gen_random_uuid(),email text unique,hash text not null)"
    );
    db.execute("alter table local_credentials enable row level security");
  }

  public Actor verify(String token) {
    Access access = sessions.get(token);
    return access != null && access.expiry().isAfter(Instant.now()) ? access.actor() : null;
  }

  @PostMapping("/logout")
  void logout(@RequestHeader("Authorization") String header) {
    if (header.startsWith("Bearer ")) sessions.remove(header.substring(7));
  }

  @PostMapping("/{mode:login|register}")
  Map<String, String> access(@PathVariable String mode, @RequestBody Credentials data) {
    africa.venueflow.Access.require(data.email()!=null && data.password()!=null, "Enter email and password.");
    sessions.entrySet().removeIf(e -> !e.getValue().expiry().isAfter(Instant.now()));
    String email = data.email().trim().toLowerCase(Locale.ROOT);
    if (
      !email.matches("[^ @]+@[^ @]+[.][^ @]+") ||
      data.password().length() < 8 ||
      data.password().length() > 70
    ) throw new ResponseStatusException(
      HttpStatus.BAD_REQUEST,
      "Enter a valid email and an 8–70 character password."
    );
    if (mode.equals("register")) db.update(
      "insert into local_credentials(email,hash) values (?,?)",
      email,
      encoder.encode(data.password())
    );
    var rows = db.queryForList("select id,hash from local_credentials where email=?", email);
    if (
      rows.isEmpty() || !encoder.matches(data.password(), (String) rows.getFirst().get("hash"))
    ) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Check your email and password.");
    var token = UUID.randomUUID().toString();
    sessions.put(
      token,
      new Access(new Actor((UUID) rows.getFirst().get("id"), email), Instant.now().plusSeconds(43200))
    );
    return Map.of("token", token);
  }
}
