import { pbkdf2Sync, randomBytes } from "node:crypto";
import process from "node:process";

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("Run this command in a local interactive terminal.");
  process.exit(1);
}

process.stdout.write("Create a strong owner password (minimum 14 characters): ");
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
      if (password.length < 14 || password.length > 1024) {
        console.error("Password length must be between 14 and 1024 characters.");
        process.exit(1);
      }
      const salt = randomBytes(16);
      const derived = pbkdf2Sync(password, salt, 600_000, 32, "sha256");
      password = "";
      console.log("JARVIS_OWNER_PASSWORD_HASH=pbkdf2-sha256$600000$" + salt.toString("base64") + "$" + derived.toString("base64"));
      process.exit(0);
    }
    if (char === "\u007f" || char === "\b") password = password.slice(0, -1);
    else if (char >= " ") password += char;
  }
});
