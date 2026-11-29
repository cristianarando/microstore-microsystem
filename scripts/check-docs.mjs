import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const files = [
  "README.md",
  "CHANGELOG.md",
  "CONTRIBUTING.md",
];
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(filename);
    else if (entry.name.endsWith(".md")) files.push(filename.split(path.sep).join("/"));
  }
}
await collect("docs");
const failures = [];
let links = 0;
for (const filename of files) {
  const contents = await readFile(filename, "utf8");
  const prose = contents.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, "");
  for (const match of prose.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, "");
    if (/^(?:[a-z]+:|#|\/\/)/i.test(target)) continue;
    const pathname = decodeURIComponent(target.split("#")[0]);
    const resolved = path.resolve(path.dirname(filename), pathname);
    if (!resolved.startsWith(root + path.sep)) {
      failures.push(`${filename}: link escapes the project: ${target}`);
      continue;
    }
    try {
      await stat(resolved);
      links++;
    } catch {
      failures.push(`${filename}: missing target: ${target}`);
    }
  }
}
for (const required of [
  "docs/README.md",
  "docs/01-requirements.md",
  "docs/02-use-cases.md",
  "docs/03-c4-architecture.md",
  "docs/04-data-model.md",
  "docs/05-security-and-operations.md",
  "docs/reference/routes.md",
  "docs/reference/schema.md",
]) {
  if (!files.includes(required))
    failures.push("Missing handbook page: " + required);
}
if (failures.length) throw new Error(failures.join("\n"));
console.log(
  `Verified ${files.length} Markdown documents and ${links} local links.`,
);
