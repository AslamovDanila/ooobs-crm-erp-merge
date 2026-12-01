import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildResult } from "../lib/aggregate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const output = join(__dirname, "..", "public", "result.json");

const result = await buildResult();
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(result, null, 2) + "\n", "utf8");
console.log(`wrote ${output}`);
