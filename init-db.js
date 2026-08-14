require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

async function main() {
  const host = process.env.DB_HOST || "localhost";
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || "root";
  const password = process.env.DB_PASSWORD || "";

  console.log(`Connecting to MySQL at ${host}:${port} as ${user}...`);

  let connection;
  try {
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      multipleStatements: true
    });
  } catch (err) {
    console.error("\n❌ Failed to connect to MySQL.");
    console.error("Error Detail:", err.message);
    console.error("\n💡 Please update DB_PASSWORD in backend/.env with your MySQL root password and run 'npm run init-db' again.");
    process.exit(1);
  }

  try {
    console.log("📖 Reading schema.sql...");
    const schemaSql = fs.readFileSync(path.join(__dirname, "..", "database", "schema.sql"), "utf8");
    console.log("⚡ Executing schema.sql...");
    await connection.query(schemaSql);
    console.log("✅ Database and tables created successfully.");

    console.log("📖 Reading seed.sql...");
    const seedSql = fs.readFileSync(path.join(__dirname, "..", "database", "seed.sql"), "utf8");
    console.log("⚡ Executing seed.sql...");
    await connection.query(seedSql);
    console.log("✅ Database seeded successfully.");

    console.log("\n🎉 Database initialization complete! You can now start the server using 'npm start' or 'npm run dev'.");
  } catch (err) {
    console.error("❌ Error executing SQL scripts:", err.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

main();
