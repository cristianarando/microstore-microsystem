import { spawn } from "node:child_process";
export async function transfer(input: object) {
  const windows = process.platform === "win32";
  const child = spawn(
    windows ? "py" : "python3",
    [...(windows ? ["-3"] : []), "scripts/store-transfer.py"],
    { windowsHide: true },
  );
  let out = "",
    errors = "";
  child.stdout.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const result = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(errors)),
    );
  });
  child.stdin.end(JSON.stringify(input));
  await result;
  return JSON.parse(out);
}
