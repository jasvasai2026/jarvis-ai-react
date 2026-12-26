import { createHmac, randomBytes } from "node:crypto";
import process from "node:process";

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("Run this command in a local interactive terminal.");
  process.exit(1);
}

process.stdout.write("Create a random high-entropy owner passphrase (minimum 20 characters): ");
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding("utf8");
let password = "";
const finish = () => {
  process.stdin.setRawMode(false);
  process.stdin.pause();
  process.stdout.write("\n");
};
process.stdin.on("data", (chunk) => {
  for (const char of chunk) {
    if (char === "\u0003") { finish(); process.exit(130); }
    if (char === "\r" || char === "\n") {
      finish();
      if (password.length < 20 || password.length > 1024) {
        password = "";
        console.error("Passphrase length must be between 20 and 1024 characters.");
        process.exit(1);
      }
      const pepper = randomBytes(32);
      const salt = randomBytes(16);
      const message = Buffer.concat([salt, Buffer.from(password, "utf8")]);
      const verifier = createHmac("sha256", pepper).update(message).digest();
      password = "";
      console.log("Set these as encrypted Cloudflare Worker secrets (never commit them):");
      console.log("JARVIS_AUTH_PEPPER=" + pepper.toString("base64"));
      console.log("JARVIS_OWNER_PASSWORD_HASH=hmac-sha256$" + salt.toString("base64") + "$" + verifier.toString("base64"));
      process.exit(0);
    }
    if (char === "\u007f" || char === "\b") password = password.slice(0, -1);
    else if (char >= " ") password += char;
  }
});
