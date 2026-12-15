FROM maven:3.9.9-eclipse-temurin-17 AS build
WORKDIR /workspace
COPY pom.xml .
COPY .mvn ./.mvn
COPY src ./src
# -s routes Maven Central through Google's mirror (see .mvn/settings.xml):
# Render builds failed resolving the Spring Boot parent POM from
# repo.maven.apache.org although the artifact exists there.
RUN mvn -B -s .mvn/settings.xml -DskipTests package

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /workspace/target/library-management-1.0.0.jar app.jar
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "java -Dserver.port=${PORT:-8080} -jar /app/app.jar"]
