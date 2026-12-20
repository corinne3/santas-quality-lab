// Runs the browser elves (web/js/elves-local.js) on payloads given as JSON on stdin
// and prints their reports as JSON, so pytest can compare them with lab/analysis.py.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["spc.js", "art.js", "elves-local.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "web/js", f), "utf8"), ctx, { filename: f });
}
const payloads = JSON.parse(fs.readFileSync(0, "utf8"));
const out = [];
for (const p of payloads) out.push(await ctx.SQL.localElves.analyzeRound(p));
process.stdout.write(JSON.stringify(out));
