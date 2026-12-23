package africa.venueflow;

import static africa.venueflow.Access.require;
import static java.lang.Math.*;
import java.util.*;

/** Metric chair centres match the transforms in web/src/model.ts. Drafts may be rearranged freely. */
final class Layout {
  record Point(double x,double z) {}
  static Point seat(EventData.Fixture f, int i) {
    double angle = 2*PI*i/f.capacity();
    double x=sin(angle)*(f.w()/2+.5), z=cos(angle)*(f.d()/2+.5);
    if (!Set.of("round","vip").contains(f.kind())) {
      int side=(f.capacity()+1)/2;
      x=(((i%side)+.5)/(i<side?side:f.capacity()-side)-.5)*f.w();
      z=(i<side?1:-1)*(f.d()/2+.45);
    }
    if(f.offsets()!=null) {
      var offset=f.offsets().get(""+(i+1));
      if(offset!=null){ x+=offset.get(0); z+=offset.get(1); }
    }
    double a=toRadians(f.angle());
    return new Point(f.x()+cos(a)*x-sin(a)*z,f.z()+sin(a)*x+cos(a)*z);
  }

  static boolean intersects(EventData.Fixture f,Point p) {
    double a=toRadians(f.angle()), dx=p.x-f.x(), dz=p.z-f.z();
    double u=abs(dx*cos(a)+dz*sin(a))/(f.w()/2+.245);
    double v=abs(dz*cos(a)-dx*sin(a))/(f.d()/2+.245);
    return switch(f.kind()){
      case "dance" -> false;
      case "round","vip","column","plant","tree" -> u*u+v*v < 1;
      default -> u<1 && v<1;
    };
  }

  static void check(EventData.Scene s) {
    var occupied=new HashMap<Integer,List<Point>>();
    for(var f:s.objects()) for(int i=0; i<f.capacity(); i++) {
      var p=seat(f,i);
      String name=f.label()+" · seat "+(i+1);
      require(p.x>=.28 && p.x<=s.width()-.28 && p.z>=.28 && p.z<=s.depth()-.28,
        name+" is outside the room.");
      for(var prop:s.objects()) if(intersects(prop,p))
        require(false,name+" overlaps "+prop.label());
      int col=(int)p.x,row=(int)p.z;
      for(int x=col-1;x<=col+1;x++) for(int z=row-1;z<=row+1;z++)
        for(Point other:occupied.getOrDefault(x*256+z,List.of()))
          require(hypot(p.x-other.x,p.z-other.z)>=.53,name+" overlaps another chair.");
      occupied.computeIfAbsent(col*256+row,k->new ArrayList<>()).add(p);
    }
  }
}
