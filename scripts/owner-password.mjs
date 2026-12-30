// Makes a random owner password, stores only its hash in .env, and shows the password once.
// Run it yourself: npm run owner-password
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hashPassword } from "../src/server/owner.ts";

const password = randomBytes(12).toString("base64url");
const line = `OWNER_PASSWORD_HASH=${hashPassword(password)}`;
const env = existsSync(".env") ? readFileSync(".env", "utf8") : "";
writeFileSync(
  ".env",
  /^OWNER_PASSWORD_HASH=.*$/m.test(env)
    ? env.replace(/^OWNER_PASSWORD_HASH=.*$/m, line)
    : `${env}${env && !env.endsWith("\n") ? "\n" : ""}${line}\n`,
);
console.log(`Owner password (shown once, save it in your password manager): ${password}`);
