import { randomBytes, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
const variables = [
  "HOST=127.0.0.1", "PORT=3000", "DATA_DIR=./data",
  "# Set PUBLIC_ORIGIN=https://your-domain before exposing the server.",
  "INSTALLATION_ID=" + randomUUID(),
  "TRACKING_RETENTION_DAYS=90",
  ...["SETUP_TOKEN","TRACKING_SECRET","AUTH_SECRET","BACKUP_SECRET","OPERATIONS_SECRET"]
    .map(name => name + "=" + randomBytes(32).toString("hex")),
];
try {
  await writeFile(".env", variables.join("\n") + "\n", { flag: "wx", mode: 0o600 });
  console.log("Created .env. Use its SETUP_TOKEN to create the first owner. Keep a separate protected copy of the keys.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.error(".env already exists. Existing credentials were preserved.");
  process.exitCode = 1;
}
