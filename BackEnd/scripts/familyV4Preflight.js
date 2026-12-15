const mongoose = require("mongoose");
const { assertMigrationAllowed, runFamilyV4Preflight } = require("./migrationPreflight");

async function main() {
  const connectionUri = process.env.MONGODB_URI;
  if (!connectionUri) throw new Error("Set MONGODB_URI explicitly for the intended migration environment.");
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  await mongoose.connect(connectionUri, { autoIndex: false, autoCreate: false });
  try {
    const db = mongoose.connection.db;
    if (apply) assertMigrationAllowed({ dbName: db.databaseName, connectionUri, allowProduction: args.includes("--allow-production"),
      confirmDb: args.find((arg) => arg.startsWith("--confirm-db="))?.slice("--confirm-db=".length) });
    const report = await runFamilyV4Preflight(db, { apply });
    console.log(JSON.stringify(report, null, 2));
    if (!report.supportsTransactions || report.blockers.length) process.exitCode = 2;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) main().catch((error) => {
  console.error("Family V4 preflight failed", error.codeName || error.name);
  process.exitCode = 1;
});
