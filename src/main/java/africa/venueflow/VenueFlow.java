package africa.venueflow;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication(
  exclude = org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration.class
)
@EnableScheduling
public class VenueFlow {

  public static void main(String[] args) {
    SpringApplication.run(VenueFlow.class, args);
  }
}
