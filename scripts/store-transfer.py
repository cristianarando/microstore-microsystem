"""Read configuration from stdin. Download a snapshot to a new directory or restore a saved copy."""
import hashlib
import json
import os
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request


class DirectOnly(urllib.request.HTTPRedirectHandler):
    """A transfer authorization belongs to a single configured origin."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def secure_origin(value):
    origin = value.rstrip("/")
    url = urllib.parse.urlsplit(origin)
    if url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")):
        raise ValueError("Use HTTPS outside loopback.")
    if url.path or url.query or url.fragment or url.username is not None or not url.hostname:
        raise ValueError("Supply the store origin without a path or credentials.")
    return origin


def request(endpoint, path, payload=None, binary=False):
    origin = secure_origin(endpoint["url"])
    headers = {"Origin": origin, "X-Microstore-Operations": endpoint["operations_secret"]}
    if endpoint.get("site_token"):
        headers["OAI-Sites-Authorization"] = "Bearer " + endpoint["site_token"]
    data = None
    if payload is not None:
        if isinstance(payload, bytes):
            data, headers["Content-Type"] = payload, "application/octet-stream"
        else:
            data, headers["Content-Type"] = json.dumps(payload).encode(), "application/json"
    req = urllib.request.Request(origin + "/api/v1" + path, data=data, headers=headers)
    try:
        with urllib.request.build_opener(DirectOnly()).open(req, timeout=180) as response:
            contents = response.read()
            checksum = response.headers.get("X-Checksum-SHA256")
            if checksum and digest(contents) != checksum:
                raise ValueError("Remote checksum mismatch.")
            return contents if binary else json.loads(contents)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Transfer failed with HTTP {error.code} at {path.split('?')[0]}.") from None


def digest(contents):
    return hashlib.sha256(contents).hexdigest()


def media_path(directory, key):
    root = directory / "media"
    target = (root / key).resolve()
    if not target.is_relative_to(root) or target == root:
        raise ValueError("Invalid media key in manifest.")
    return target


def verify_media(entry, contents):
    if len(contents) != entry["size"] or digest(contents) != entry["checksum"]:
        raise ValueError("Incorrect media size or checksum.")


def save_file(path, contents):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with path.open("xb") as handle:
        os.chmod(path, 0o600)
        handle.write(contents)


def download(source, directory):
    directory.mkdir(mode=0o700, exist_ok=False)
    backup = request(source, "/operations/backup", {})
    prefix = "/operations/backups/" + backup["id"]
    snapshot = request(source, prefix + "/download", binary=True)
    if digest(snapshot) != backup["checksum"]:
        raise ValueError("Incorrect snapshot checksum.")
    manifest = request(source, prefix + "/manifest")
    manifest["snapshot_sha256"] = backup["checksum"]
    save_file(directory / "snapshot.enc", snapshot)
    for entry in manifest["media"]:
        key = urllib.parse.quote(entry["key"], safe="")
        contents = request(source, prefix + "/media?key=" + key, binary=True)
        verify_media(entry, contents)
        save_file(media_path(directory, entry["key"]), contents)
    # Publish the manifest last. An interrupted download is never accepted as complete.
    save_file(directory / "manifest.json", json.dumps(manifest, indent=2).encode())
    return backup["id"]


def restore(target, directory):
    snapshot = (directory / "snapshot.enc").read_bytes()
    manifest = json.loads((directory / "manifest.json").read_bytes())
    if manifest.get("snapshot_sha256") and digest(snapshot) != manifest["snapshot_sha256"]:
        raise ValueError("Invalid saved snapshot.")
    for entry in manifest["media"]:
        verify_media(entry, media_path(directory, entry["key"]).read_bytes())
    start = request(target, "/operations/restore/start", {
        "snapshot": snapshot.decode(), "expected_source": manifest["source_installation"],
        "supports_parts": True,
    })
    prefix = "/operations/restore/" + start["job_id"]
    print("Restore job " + start["job_id"], file=sys.stderr)
    for entry in start.get("parts", []) + start["media"]:
        contents = media_path(directory, entry["key"]).read_bytes()
        verify_media(entry, contents)
        request(target, prefix + "/media?key=" + urllib.parse.quote(entry["key"], safe=""), contents)
    while not request(target, prefix + "/step", {})["done"]:
        pass
    return request(target, prefix + "/finish", {})


def main():
    config = json.load(sys.stdin)
    source, target = config.get("source"), config.get("target")
    directory = pathlib.Path(config["directory"]).resolve()
    if not source and not target:
        raise ValueError("Supply a source to download, or a target to restore an existing directory.")
    if source and target and source["url"].rstrip("/") == target["url"].rstrip("/"):
        raise ValueError("Restore into a separate empty store.")
    outcome = {"directory": str(directory)}
    if source:
        outcome["backup_id"] = download(source, directory)
    if target:
        outcome["restoration"] = restore(target, directory)
    print(json.dumps(outcome, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit(str(error))
