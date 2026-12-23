FROM maven:3.9-eclipse-temurin-21 AS compiler
WORKDIR /src
COPY pom.xml .
COPY src src
RUN mvn -B -DskipTests package
FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
COPY --from=compiler /src/target/venueflow-*.jar app.jar
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java","-Djava.awt.headless=true","-jar","app.jar"]
