package africa.venueflow;

import static africa.venueflow.Access.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.scheduling.annotation.Scheduled;

@RestController
@RequestMapping("/api/v1")
class Support {
  final Access access;
  Support(Access access){ this.access=access; }
  record Contact(String email,String message) {}

  @PostMapping("/public/contact")
  void submit(@RequestBody Contact c) {
    require(c.email()!=null && c.email().length()<=254 && c.email().matches("[^ @]+@[^ @]+[.][^ @]+") &&
      c.message()!=null && c.message().strip().length()>=5 && c.message().length()<=1500,"Check your email and message.");
    access.db.update("insert into enquiries(email,message) values(?,?)",c.email(),c.message().strip());
  }
  @GetMapping("/admin/contact")
  Object inbox(){
    allow(access.isAdmin());
    return access.db.queryForList("select * from enquiries order by created limit 100");
  }
  @DeleteMapping("/admin/contact/{id}")
  @Transactional
  void resolve(@PathVariable UUID id){
    allow(access.isAdmin());
    require(access.db.update("delete from enquiries where id=?",id)==1,"Message unavailable.");
    access.audit(null,"Resolved support enquiry",id);
  }
  @Scheduled(fixedDelay=86400000)
  void expire(){access.db.update("delete from enquiries where created<now()-interval '90 days'");}
}
