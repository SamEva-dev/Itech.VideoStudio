#!/usr/bin/env python3
"""Offline quarantine of explicitly selected, unregistered media files. Never deletes bytes."""
import argparse
import importlib.util
import json
import os
import stat
import uuid
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location('media_audit', Path(__file__).with_name('media-audit.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def regular(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0):
        raise ValueError('unsafe file')
    return info


def fingerprint(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_mode, info.st_nlink)

def quarantine(root, workspace, inventory_path, destination, names, apply=False, confirm=None, now=None):
    now = now or datetime.now(timezone.utc).timestamp()
    workspace = audit.guid(workspace)
    root, destination, inventory_path = (Path(os.path.abspath(p)) for p in (root, destination, inventory_path))
    audit.safe_directory(root)
    folder = root / workspace
    audit.safe_directory(folder)
    audit.safe_directory(destination)
    audit.safe_directory(inventory_path.parent)
    if root == destination or root in destination.parents or destination in root.parents:
        raise ValueError('quarantine must be outside storage root, not its ancestor')
    if folder.stat().st_dev != destination.stat().st_dev:
        raise ValueError('quarantine must be on the same filesystem')
    inv_stat = regular(inventory_path)
    if not 0 <= now - inv_stat.st_mtime <= 900:
        raise ValueError('export a fresh offline inventory (maximum 15 minutes old)')
    inventory = audit.read_inventory(inventory_path, workspace)
    if not names or len(names) > 100 or len(names) != len(set(names)):
        raise ValueError('select 1 to 100 distinct file names')
    entries = []
    for name in names:
        match = audit.NAME.fullmatch(name)
        if not match or match[1] in inventory:
            raise ValueError('only unregistered media names are eligible')
        info = regular(folder / name)
        if now - info.st_mtime < 86400:
            raise ValueError('file must be at least 24 hours old')
        entries.append((name, info))
    report = {'version': 1, 'workspace': workspace, 'source': str(folder), 'files': [{'name': n, 'bytes': s.st_size, 'mtimeNs': s.st_mtime_ns} for n,s in entries], 'applied': False}
    if not apply:
        return report
    if confirm != workspace:
        raise ValueError('explicit offline confirmation required: workspace UUID without hyphens')
    # Re-check all sources and inventory immediately before moving. Offline exclusive access is required.
    if fingerprint(regular(inventory_path)) != fingerprint(inv_stat) or audit.read_inventory(inventory_path, workspace) != inventory:
        raise ValueError('inventory changed')
    for name, info in entries:
        if fingerprint(regular(folder / name)) != fingerprint(info):
            raise ValueError('source changed')
    batch = destination / (workspace + '-' + uuid.uuid4().hex)
    batch.mkdir(mode=0o700)
    report['batch'] = str(batch)
    # Write recovery plan before the first move. A partially completed batch remains recoverable.
    with (batch / 'manifest.json').open('x', encoding='utf-8') as out:
        json.dump(report, out, indent=2)
        out.flush()
        os.fsync(out.fileno())
    for name, info in entries:
        if fingerprint(regular(folder / name)) != fingerprint(info) or (batch / name).exists():
            raise ValueError('source or destination changed; inspect quarantine manifest')
        os.rename(folder / name, batch / name)
    report['applied'] = True
    with (batch / 'complete.json').open('x', encoding='utf-8') as out:
        json.dump(report, out, indent=2)
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ('root', 'workspace', 'inventory', 'destination'):
        p.add_argument('--' + arg, required=True)
    p.add_argument('--name', action='append', required=True)
    p.add_argument('--apply', action='store_true')
    p.add_argument('--confirm-offline')
    a = p.parse_args()
    try:
        print(json.dumps(quarantine(a.root, a.workspace, a.inventory, a.destination, a.name, a.apply, a.confirm_offline), indent=2))
    except (OSError, ValueError, TypeError, KeyError) as e:
        p.exit(2, f'Quarantine stopped: {e}. If a batch was created, inspect its manifest before restarting.\n')

if __name__ == '__main__':
    main()
