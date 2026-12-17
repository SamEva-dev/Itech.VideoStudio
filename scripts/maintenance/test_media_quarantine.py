import csv
import importlib.util
import os
import tempfile
import time
import unittest
import uuid
from pathlib import Path

spec = importlib.util.spec_from_file_location('quarantine', Path(__file__).with_name('media-quarantine.py'))
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)

class QuarantineTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup)
        base=Path(t.name).resolve(); self.root=base/'media';self.dest=base/'quarantine';self.workspace=uuid.uuid4().hex
        self.folder=self.root/self.workspace;self.folder.mkdir(parents=True);self.dest.mkdir()
        self.inv=base/'inventory.csv';self.name=uuid.uuid4().hex+'.bin';self.file=self.folder/self.name
        self.file.write_bytes(b'original');os.utime(self.file,(time.time()-90000,)*2)
        self.inventory()
    def inventory(self, rows=()):
        with self.inv.open('w',newline='') as f:
            w=csv.writer(f);w.writerow(['workspace_id','media_id','state','size','sha256','created_at_utc']);w.writerows(rows)
    def runq(self, **kw):
        return q.quarantine(self.root,self.workspace,self.inv,self.dest,[self.name],**kw)
    def test_preview_then_move_preserves_bytes(self):
        self.assertFalse(self.runq()['applied']);self.assertTrue(self.file.exists());self.assertEqual([],list(self.dest.iterdir()))
        r=self.runq(apply=True,confirm=self.workspace);batch=Path(r['batch'])
        self.assertTrue(r['applied']);self.assertFalse(self.file.exists());self.assertEqual(b'original',(batch/self.name).read_bytes());self.assertTrue((batch/'manifest.json').exists())
    def test_reject_wrong_confirmation(self):
        with self.assertRaises(ValueError):self.runq(apply=True,confirm='wrong')
        self.assertTrue(self.file.exists())
    def test_reject_registered(self):
        self.inventory([[self.workspace,self.name[:32],'Pending',32,'','2026-01-01T00:00:00+00:00']])
        with self.assertRaises(ValueError):self.runq()
    def test_reject_fresh_file_and_stale_inventory(self):
        os.utime(self.file,None)
        with self.assertRaises(ValueError):self.runq()
        os.utime(self.inv,(time.time()-1000,)*2)
        with self.assertRaises(ValueError):self.runq()
    def test_reject_hardlink(self):
        os.link(self.file,self.folder/'other')
        with self.assertRaises(ValueError):self.runq()
    def test_reject_destination_in_media(self):
        with self.assertRaises(ValueError):q.quarantine(self.root,self.workspace,self.inv,self.folder,[self.name])

if __name__=='__main__':unittest.main()
