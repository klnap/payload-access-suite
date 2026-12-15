"""Check packed identity and enforce the accepted distribution for each release."""

import hashlib
import json
from pathlib import PurePosixPath
import sys
import tarfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


PINS = {
    "0.1.0": (
        "498c37d6373a8d0de30f691881e1bb189bed1716ac637f23ba8d7fc1b108afca",
        "a3378732a971478c584c16976e47aab84f0453a7d696cfa4445f47360bdf797f",
    ),
    "0.1.1": (
        "13466eeb40f662edee00989e64328bbce55e075a0c106ca5b962e73c51df28bb",
        "97ea9e6d73125d2f7da3823cd14ba227aa5628a6c3634f109ce5e0315cb29d28",
    ),
}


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

    manifest_hash = digest(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode())
    del members["package/package.json"]
    member_hash = digest(
        "".join(f"{name} {value}\n" for name, value in sorted(members.items())).encode()
    )
    if version not in PINS:
        raise ValueError(
            f"No pinned distribution for {version}. Review all changes before adding pins. "
            f"Manifest: {manifest_hash}, members: {member_hash}"
        )
    if PINS[version] != (manifest_hash, member_hash):
        raise ValueError(f"Unexpected manifest or distribution for {version}")

    print(f"Verified packed {manifest['name']}@{version}")


if __name__ == "__main__":
    check(*sys.argv[1:])
