// Syntax-checks every .js file and every inline <script> in every .html file.
// Run: node tests/check-syntax.mjs   (no dependencies)
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = new URL("..", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "nb-check-"));
let failures = 0;
const check = (label, file) => {
  try { execFileSync(process.execPath, ["--check", file], { stdio: "pipe" }); }
  catch (error) { failures++; console.error("✗", label, "\n", String(error.stderr).split("\n").slice(0, 5).join("\n")); }
};
const files = readdirSync(root);
for (const name of files.filter(f => f.endsWith(".js"))) check(name, join(root, name));
for (const name of files.filter(f => f.endsWith(".html"))) {
  const html = readFileSync(join(root, name), "utf8");
  const scripts = [...html.matchAll(/<script(?![^>]*\b(?:src=|type="application\/ld))[^>]*>([\s\S]*?)<\/script>/g)];
  scripts.forEach((match, index) => {
    const file = join(tmp, `${name}.${index}.js`);
    writeFileSync(file, match[1]);
    check(`${name} inline script #${index + 1}`, file);
  });
}
if (failures) { console.error(`${failures} file(s) failed the syntax check.`); process.exit(1); }
console.log("All scripts parse.");
