import csv
import hashlib
import importlib.util
import tempfile
import unittest
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

spec = importlib.util.spec_from_file_location('media_audit', Path(__file__).with_name('media-audit.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class MediaAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.workspace = uuid.uuid4().hex
        self.folder = self.root / self.workspace
        self.folder.mkdir()
        self.now = datetime.now(timezone.utc)
        self.content = b'x' * 32
        self.hash = hashlib.sha256(self.content).hexdigest()

    def test_ready_and_orphan_and_partial(self):
        ready, orphan, pending = (uuid.uuid4().hex for _ in range(3))
        (self.folder / (ready + '.bin')).write_bytes(self.content)
        (self.folder / (orphan + '.bin')).write_bytes(self.content)
        (self.folder / (pending + '.bin.partial')).write_bytes(b'123')
        inventory = {ready: ('Ready', 32, self.hash, self.now), pending: ('Pending', 32, '', self.now-timedelta(minutes=16))}
        report = module.audit(self.root, self.workspace, inventory, True, self.now)
        self.assertEqual({'unregistered_file', 'stale_partial_candidate', 'expired_pending_reservation'}, {f['kind'] for f in report['findings']})
        self.assertEqual(3, len(list(self.folder.iterdir())))

    def test_missing_and_corrupt_ready(self):
        missing, corrupt = uuid.uuid4().hex, uuid.uuid4().hex
        (self.folder / (corrupt + '.bin')).write_bytes(b'y'*32)
        report = module.audit(self.root, self.workspace, {k: ('Ready', 32, self.hash, self.now) for k in (missing, corrupt)}, True)
        self.assertEqual({'missing_ready_file', 'hash_mismatch'}, {f['kind'] for f in report['findings']})

    def test_live_reservation_not_flagged(self):
        key = uuid.uuid4().hex
        (self.folder / (key + '.bin.partial')).write_bytes(b'123')
        self.assertEqual([], module.audit(self.root, self.workspace, {key: ('Pending', 32, '', self.now)}, now=self.now)['findings'])

    def test_symlink_is_not_read(self):
        outside = self.root / 'outside'
        outside.write_bytes(b'private')
        link = self.folder / (uuid.uuid4().hex + '.bin')
        try:
            link.symlink_to(outside)
        except OSError:
            self.skipTest('symlinks unavailable')
        self.assertEqual('unsafe_entry', module.audit(self.root, self.workspace, {})['findings'][0]['kind'])
        self.assertEqual(b'private', outside.read_bytes())

    def test_inventory_rejects_other_workspace(self):
        path = self.root / 'inventory.csv'
        with path.open('w', newline='') as stream:
            writer = csv.writer(stream)
            writer.writerow(['workspace_id','media_id','state','size','sha256','created_at_utc'])
            writer.writerow([uuid.uuid4(),uuid.uuid4(),'Ready',32,self.hash,self.now.isoformat()])
        with self.assertRaises(ValueError):
            module.read_inventory(path,self.workspace)

    def test_valid_inventory_and_deletion(self):
        path = self.root / 'inventory.csv'
        key = uuid.uuid4().hex
        with path.open('w', newline='') as stream:
            writer = csv.writer(stream)
            writer.writerow(['workspace_id','media_id','state','size','sha256','created_at_utc'])
            writer.writerow([self.workspace,key,'Deleting',32,'',self.now.isoformat()])
        data = module.read_inventory(path,self.workspace)
        self.assertEqual('deletion_not_finalized',module.audit(self.root,self.workspace,data)['findings'][0]['kind'])


if __name__ == '__main__':
    unittest.main()
