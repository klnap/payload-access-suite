"""Check packed identity and enforce the accepted distribution for the first release."""

import hashlib
import json
from pathlib import PurePosixPath
import sys
import tarfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check(archive, version):
    with tarfile.open(archive, "r:gz") as packed:
        members = {}
        for member in packed:
            path = PurePosixPath(member.name)
            if path.parts[:1] != ("package",) or ".." in path.parts:
                raise ValueError(f"Unexpected archive path: {member.name}")
            if member.isdir():
                continue
            if not member.isfile() or member.name in members:
                raise ValueError(f"Unexpected or duplicate archive member: {member.name}")
            members[member.name] = digest(packed.extractfile(member).read())

        manifest = json.load(packed.extractfile("package/package.json"))

    if (
        manifest["name"] != "@klnap/payload-access-suite"
        or manifest["version"] != version
        or manifest["repository"]["url"] != "git+https://github.com/klnap/payload-access-suite.git"
        or manifest["publishConfig"]
        != {"access": "public", "registry": "https://registry.npmjs.org/"}
        or manifest.get("private")
    ):
        raise ValueError("Packed manifest does not match the requested public release")

    def targets(value):
        if isinstance(value, str):
            yield value
        elif isinstance(value, dict):
            for item in value.values():
                yield from targets(item)

    for target in (*targets(manifest.get("exports", {})), *targets(manifest.get("bin", {}))):
        if f"package/{PurePosixPath(target)}" not in members:
            raise ValueError(f"Export or bin target is not in the archive: {target}")

    if version == "0.1.0":
        if manifest["scripts"].pop("changeset", None) != "changeset":
            raise ValueError("Missing or unexpected release preparation script")
        if manifest["devDependencies"].pop("@changesets/cli", None) != "3.0.3":
            raise ValueError("Missing or unexpected Changesets version")
        if manifest["workspaces"].pop(0) != ".":
            raise ValueError("Missing publishable root in the Changesets workspace")

        # Canonicalized manifest and member hashes from the reviewed 0.1.0 distribution.
        manifest_hash = digest(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode())
        if manifest_hash != "498c37d6373a8d0de30f691881e1bb189bed1716ac637f23ba8d7fc1b108afca":
            raise ValueError("Unexpected change to the accepted 0.1.0 manifest")

        del members["package/package.json"]
        member_hash = digest(
            "".join(f"{name} {value}\n" for name, value in sorted(members.items())).encode()
        )
        if member_hash != "a558414b8d5121b2e3778ec12c58035f2d11929d3437d42b13f9286374b35c42":
            raise ValueError("Unexpected change to the accepted 0.1.0 distribution")

    else:
        # No reviewed distribution exists for this version: fail closed rather than accept unpinned content.
        raise ValueError(
            f"No pinned distribution for version {version}; review the archive against the previous one, then pin it"
        )

    print(f"Verified packed {manifest['name']}@{version}")


if __name__ == "__main__":
    check(*sys.argv[1:])
