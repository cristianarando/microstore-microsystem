"""Package the compiled standalone store using only runtime files."""
import json
import pathlib
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUTS = ROOT / "outputs"
README = """# Microstore runtime

Extract the ZIP to a private release directory. From that directory, run
`node scripts/setup-env.mjs` to generate credentials for a new business.
Choose the persistent data directory in `.env` before starting the server.

Follow the [installation guide](docs/guides/installation.md) for startup,
the first owner account and the public domain. For an existing business,
follow [backups, upgrades and recovery](docs/guides/maintenance-and-recovery.md).

The [field guide index](docs/guides/README.md) also includes the business
implementation guide and the daily user manual.
"""


def main():
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    manifest = {key: package[key] for key in ("name", "version", "private", "type", "engines")}
    manifest["scripts"] = {key: package["scripts"][key] for key in ("start", "setup:env", "db:migrate", "backup")}
    files = [
        "dist/server/index.js", "scripts/setup-env.mjs", "scripts/store-transfer.py",
        "docs/05-security-and-operations.md", "docs/reference/routes.json",
    ]
    for directory, pattern in (("dist/client", "**/*"), ("drizzle", "*.sql"), ("docs/guides", "*.md")):
        files.extend(path.relative_to(ROOT).as_posix() for path in sorted((ROOT / directory).glob(pattern)) if path.is_file())
    required = {
        "dist/client/index.html", "dist/client/offline-shell.html", "dist/client/sw.js",
        "dist/client/plantilla-catalogo.csv", "docs/guides/README.md",
        "docs/guides/installation.md", "docs/guides/new-business.md",
        "docs/guides/user-manual.md", "docs/guides/maintenance-and-recovery.md",
    }
    if not required.issubset(files) or not any(name.startswith("drizzle/") for name in files):
        raise RuntimeError("The runtime assets, guides or migrations are missing from the release.")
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
