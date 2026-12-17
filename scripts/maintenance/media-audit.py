#!/usr/bin/env python3
"""Offline, read-only reconciliation of a PostgreSQL media inventory and private files."""
import argparse
import csv
import hashlib
import json
import os
import re
import stat
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

NAME = re.compile(r'^([0-9a-f]{32})\.bin(\.partial)?$')
HEX = re.compile(r'^[0-9a-f]{64}$')


def guid(value):
    parsed = uuid.UUID(value)
    if not parsed.int:
        raise ValueError('empty identifier')
    return parsed.hex


def read_inventory(path, workspace):
    rows = {}
    with open(path, encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        if set(reader.fieldnames or []) != {'workspace_id', 'media_id', 'state', 'size', 'sha256', 'created_at_utc'}:
            raise ValueError('invalid inventory columns')
        for row in reader:
            if guid(row['workspace_id']) != workspace:
                raise ValueError('inventory contains another workspace')
            key = guid(row['media_id'])
            size = int(row['size'])
            state = row['state']
            digest = row['sha256'].lower()
            created = datetime.fromisoformat(row['created_at_utc'])
            if key in rows or not 16 <= size <= 209715200 or state not in ('Ready', 'Pending', 'Deleting') or created.tzinfo is None or (digest and not HEX.fullmatch(digest)) or (state == 'Ready' and not digest):
                raise ValueError('invalid inventory row')
            rows[key] = (state, size, digest, created)
    return rows


def safe_directory(path):
    # Reject symlinks/reparse points in every existing component. Never create directories.
    for component in [*reversed(path.parents), path]:
        info = component.lstat()
        if not stat.S_ISDIR(info.st_mode) or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0):
            raise ValueError('unsafe storage directory')


def audit(root, workspace, inventory, verify_hash=False, now=None):
    now = now or datetime.now(timezone.utc)
    root = Path(os.path.abspath(root))
    safe_directory(root)
    folder = root / workspace
    findings = []
    def report(kind, name, **details):
        findings.append(dict(kind=kind, name=name, **details))
    files = {}
    # A missing workspace directory is legitimate for an empty inventory.
    if folder.exists() or folder.is_symlink():
        safe_directory(folder)
        for path in sorted(folder.iterdir()):
            info = path.lstat()
            match = NAME.fullmatch(path.name)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink > 1 or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0):
                report('unsafe_entry', path.name)
                continue
            if not match:
                report('unknown_entry', path.name)
                continue
            key, partial = match.groups()
            files[(key, bool(partial))] = info
            if key not in inventory:
                report('unregistered_file', path.name, bytes=info.st_size)
                continue
            state, size, digest, created = inventory[key]
            if partial:
                if state != 'Pending' or now - created >= timedelta(minutes=15):
                    report('stale_partial_candidate', path.name, bytes=info.st_size)
                continue
            if state == 'Ready':
                if info.st_size != size:
                    report('size_mismatch', path.name, expected=size, actual=info.st_size)
                elif verify_hash:
                    with path.open('rb') as stream:
                        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
                    if actual != digest:
                        report('hash_mismatch', path.name)
    for key, (state, size, digest, created) in sorted(inventory.items()):
        if state == 'Ready' and (key, False) not in files:
            report('missing_ready_file', key + '.bin')
        elif state == 'Pending' and now - created >= timedelta(minutes=15):
            report('expired_pending_reservation', key + '.bin', bytes=size)
        elif state == 'Deleting':
            report('deletion_not_finalized', key + '.bin', bytes=size)
    return {'version': 1, 'workspace': workspace, 'inventoryRows': len(inventory), 'hashVerified': verify_hash,
            'readOnly': True, 'findings': findings}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True)
    parser.add_argument('--workspace', required=True)
    parser.add_argument('--inventory', required=True)
    parser.add_argument('--verify-hash', action='store_true')
    args = parser.parse_args()
    try:
        workspace = guid(args.workspace)
        inventory = read_inventory(args.inventory, workspace)
        report = audit(args.root, workspace, inventory, args.verify_hash)
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        parser.exit(2, f'Audit failed: {error}\n')
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 1 if report['findings'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
