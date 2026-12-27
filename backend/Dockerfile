FROM maven:3.9.16-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY pom.xml .
RUN mvn -q -DskipTests dependency:go-offline
COPY src src
RUN mvn -q package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 10001 monitor
COPY --from=build /workspace/target/*.jar app.jar
USER monitor
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
