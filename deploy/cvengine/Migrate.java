import org.flywaydb.core.Flyway;

class Migrate {
    public static void main(String[] args) {
        Flyway.configure()
            .dataSource("jdbc:postgresql://127.0.0.1:5432/cvereports", "cveowner", System.getenv("MIGRATION_PASSWORD"))
            .locations("filesystem:db")
            .cleanDisabled(true)
            .load().migrate();
    }
}
