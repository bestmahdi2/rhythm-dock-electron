import importlib.util
import os
from pathlib import Path
import tempfile
import sys
import unittest
from unittest import mock

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('port_alignment', Path(__file__).parents[1] / 'deploy/align-vps-ports.py')
alignment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(alignment)


class PortAlignmentTests(unittest.TestCase):
    @unittest.skipUnless(hasattr(os, 'fchown'), 'POSIX rollback test runs on the VPS')
    def test_readiness_failure_rolls_back_only_own_configuration(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve() / 'project'
            (root / 'backups').mkdir(parents=True)
            (root / 'state').mkdir()
            (root / 'state/rooms.json').write_text('{"rooms":[]}')
            config = root / '.env'
            original_env = 'HOST=127.0.0.1\nPORT=8420\nTOKEN=private-fixture\n'
            config.write_text(original_env)
            config.chmod(0o600)
            site = root / 'music.conf'
            original_proxy = 'server_name music.alibadiee.ir;\nproxy_pass http://127.0.0.1:8420;\n'
            site.write_text(original_proxy)
            with mock.patch.multiple(alignment, ROOT=root, SITE=site), \
                    mock.patch.object(alignment.os, 'geteuid', return_value=0), \
                    mock.patch.object(alignment, 'preflight', return_value=(original_env, original_proxy)), \
                    mock.patch.object(alignment, 'other_nginx_hashes', return_value={}), \
                    mock.patch.object(alignment, 'run', return_value='') as commands, \
                    mock.patch.object(alignment, 'healthy', side_effect=RuntimeError('fixture readiness failure')), \
                    mock.patch('builtins.print'):
                with self.assertRaises(RuntimeError):
                    alignment.apply()
            self.assertEqual(config.read_text(), original_env)
            self.assertEqual(config.stat().st_mode & 0o777, 0o600)
            self.assertEqual(site.read_text(), original_proxy)
            self.assertEqual((root / 'state/rooms.json').read_text(), '{"rooms":[]}')
            self.assertTrue(all(call.args[2] in {'rythm-dock.service', 'nginx'}
                                for call in commands.call_args_list if call.args[0] == 'systemctl'))
            backup = next((root / 'backups').iterdir())
            self.assertEqual(backup.stat().st_mode & 0o777, 0o700)
            self.assertEqual((backup / 'private.env').stat().st_mode & 0o777, 0o600)

    @unittest.skipUnless(hasattr(os, 'fchown'), 'POSIX file ownership test runs on the VPS')
    def test_atomic_update_and_restore_keep_private_permissions(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder).resolve() / 'private.env'
            original = 'HOST=127.0.0.1\nPORT=8420\nTOKEN=private-fixture\n'
            path.write_text(original)
            path.chmod(0o600)
            owner = (path.stat().st_uid, path.stat().st_gid)
            alignment.atomic_write(path, alignment.aligned_env(original))
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual((path.stat().st_uid, path.stat().st_gid), owner)
            alignment.atomic_write(path, original)
            self.assertEqual(path.read_text(), original)
            self.assertEqual(len(list(Path(folder).iterdir())), 1)

    @unittest.skipUnless(hasattr(os, 'fchown'), 'POSIX symlink test runs on the VPS')
    def test_atomic_update_refuses_symlink(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder).resolve() / 'target'
            target.write_text('unchanged')
            link = target.with_name('redirect')
            link.symlink_to(target)
            with self.assertRaises(ValueError):
                alignment.atomic_write(link, 'changed')
            self.assertEqual(target.read_text(), 'unchanged')

    def test_private_values_and_state_paths_are_unchanged(self):
        original = 'HOST=127.0.0.1\nPORT=8420\nTELEGRAM_BOT_TOKEN=private-fixture\nCREATE_SECRET=opaque-8420\nROOM_STATE_FILE=/own/state\n'
        expected = original.replace('PORT=8420\n', 'PORT=8111\n')
        self.assertEqual(alignment.aligned_env(original), expected)
        self.assertEqual(alignment.aligned_env(expected), expected)

    def test_conflicting_or_unknown_private_config_is_rejected(self):
        for text in ('HOST=0.0.0.0\nPORT=8420\n', 'HOST=127.0.0.1\nPORT=8301\n',
                     'HOST=127.0.0.1\nPORT=8420\nPORT=8111\n', 'PORT=8420\n'):
            with self.assertRaises(ValueError):
                alignment.aligned_env(text)

    def test_proxy_changes_only_the_own_upstream(self):
        original = (Path(__file__).parents[1] / 'deploy/music.alibadiee.ir.conf').read_text().replace(':8111;', ':8420;')
        updated = alignment.aligned_proxy(original)
        self.assertEqual(updated.replace(':8111;', ':8420;'), original)
        self.assertEqual(alignment.aligned_proxy(updated), updated)

    def test_other_domains_and_unknown_upstreams_are_rejected(self):
        for text in ('server_name music.alibadiee.ir other.example;\nproxy_pass http://127.0.0.1:8420;',
                     'server_name other.example;\nproxy_pass http://127.0.0.1:8420;',
                     'server_name music.alibadiee.ir;\nproxy_pass http://127.0.0.1:8301;'):
            with self.assertRaises(ValueError):
                alignment.aligned_proxy(text)


if __name__ == '__main__':
    unittest.main()
