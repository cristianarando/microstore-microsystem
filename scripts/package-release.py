"""Package the compiled standalone store using only runtime files."""
import json
import pathlib
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUTS = ROOT / "outputs"
README = """# Microstore runtime

Requires Node.js 24.10 or newer. Extract to a private directory and run from that directory.

For a new installation, run `pnpm setup:env`, select a persistent DATA_DIR
in .env, then run `pnpm start`. The installer opens at http://127.0.0.1:3000/admin.
The application and its dependencies are already compiled. The optional backup
CLI uses Python 3.9 or newer.

For an existing installation, preserve the original keys and data directory.
Stop the previous service, take a complete recovery copy, and run the new
release against an isolated copy before switching the live service. The process
applies pending database migrations at startup. Set PUBLIC_ORIGIN to your public
HTTPS origin and run behind the TLS reverse proxy before opening to shoppers.

For migration and recovery see docs/05-security-and-operations.md.
"""


def main():
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    manifest = {key: package[key] for key in ("name", "version", "private", "type", "engines")}
    manifest["scripts"] = {key: package["scripts"][key] for key in ("start", "setup:env", "db:migrate", "backup")}
    files = [
        "dist/server/index.js", "scripts/setup-env.mjs", "scripts/store-transfer.py",
        "docs/05-security-and-operations.md", "docs/reference/routes.json",
    ]
    for directory, pattern in (("dist/client", "**/*"), ("drizzle", "*.sql")):
        files.extend(path.relative_to(ROOT).as_posix() for path in sorted((ROOT / directory).glob(pattern)) if path.is_file())
    required = {"dist/client/index.html", "dist/client/offline-shell.html", "dist/client/sw.js"}
    if not required.issubset(files) or not any(name.startswith("drizzle/") for name in files):
        raise RuntimeError("Build the store and include its migrations before packaging.")
    OUTPUTS.mkdir(exist_ok=True)
    destination = OUTPUTS / "microstore-self-hosted.zip"
    with tempfile.NamedTemporaryFile(dir=OUTPUTS, delete=False, suffix=".tmp") as handle:
        temporary = pathlib.Path(handle.name)
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("README.md", README)
            archive.writestr("package.json", json.dumps(manifest, indent=2) + "\n")
            for name in files:
                if name == "docs/05-security-and-operations.md":
                    guide = (ROOT / name).read_text(encoding="utf-8").replace("reference/routes.md", "reference/routes.json")
                    archive.writestr(name, guide)
                else:
                    archive.write(ROOT / name, name)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    print(destination)


if __name__ == "__main__":
    main()
