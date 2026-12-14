"""Exercise the packed CLI on the fixture's disposable database before seeding."""

import json
import os
from pathlib import Path
import pty
import select
import subprocess
import tempfile
import time


def run_interactively(command, password):
    prompts = (b'Super Admin password:', b'Confirm password:')
    output = bytearray()
    sent = 0
    master, slave = pty.openpty()
    try:
        process = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave)
    finally:
        os.close(slave)
    try:
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and select.select(
            [master], [], [], max(0, deadline - time.monotonic())
        )[0]:
            try:
                chunk = os.read(master, 8192)
            except OSError:
                break  # Linux returns EIO when the slave closes.
            if not chunk:
                break
            output.extend(chunk)
            if sent < len(prompts) and prompts[sent] in output:
                os.write(master, password + b'\n')
                sent += 1
        status = process.wait(timeout=5)
    finally:
        os.close(master)
        if process.poll() is None:
            process.kill()
            process.wait()
    transcript = bytes(output)
    if password in transcript:
        raise RuntimeError('The packed command echoed the fixture password')
    if status or sent != len(prompts):
        raise RuntimeError(transcript.decode(errors='replace'))
    return transcript


def main():
    database = os.environ.get('PAS_TEST_DATABASE_URL')
    if not database or os.environ.get('DATABASE_URL') != database:
        raise RuntimeError('The fixture requires its disposable PostgreSQL database')
    command = [
        'node_modules/.bin/payload-access-suite', 'create-super-admin',
        '--email', 'e2e-super-admin@example.test',
        '--first-name', 'Qualification',
        '--last-name', 'Super Admin',
    ]
    rejected = subprocess.run(command + ['--password'], capture_output=True, check=False)
    if rejected.returncode == 0 or b'Do not pass --password' not in rejected.stderr:
        raise RuntimeError('The packed command did not refuse the password argument')
    with tempfile.TemporaryDirectory(prefix='pas-bootstrap-cli-') as scratch:
        if os.environ.get('PAS_FIXTURE_MINIMAL_USERS') != '1':
            profile = Path(scratch) / 'profile.json'
            profile.write_text(json.dumps({'jobTitle': 'CLI Qualification', 'department': 'operations'}))
            command += ['--data-file', str(profile)]
        fixture_password = b'E2e-SuperAdmin-9x!Secure'
        if b'Super Admin: role=' not in run_interactively(command, fixture_password):
            raise RuntimeError('The packed command did not report initial setup')
        if b'already exists' not in run_interactively(command, fixture_password):
            raise RuntimeError('Repeating the packed command did not reuse the existing setup')
    print('Packed bootstrap CLI passed.')


if __name__ == '__main__':
    main()
