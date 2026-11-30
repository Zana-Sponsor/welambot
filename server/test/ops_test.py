"""The server's backup helper (server/deploy/bin/ops.py) against stand-ins: the backup and restore scripts are
small fakes, Contabo is a local HTTP server. Each test writes requests as the API does and reads the state the
console is shown.

run: python3 server/test/ops_test.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
OPS = os.path.join(HERE, '..', 'deploy', 'bin', 'ops.py')
HOST = '203.0.113.7'


def iso(moment):
    return moment.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')


class FakeContabo:
    """Contabo's sign-in and the few compute routes the helper uses, with one server and its images."""

    def __init__(self):
        self.images = []
        self.calls = []
        self.refuse_rollback = False
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def reply(self, status, body=None):
                data = json.dumps(body if body is not None else {}).encode()
                self.send_response(status)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_POST(self):
                length = int(self.headers.get('Content-Length') or 0)
                body = self.rfile.read(length).decode() if length else ''
                fake.calls.append(('POST', self.path))
                if self.path == '/token':
                    return self.reply(200, {'access_token': 'token-1'}) if 'client_secret=secret' in body else self.reply(401)
                if self.headers.get('Authorization') != 'Bearer token-1' or not self.headers.get('x-request-id'):
                    return self.reply(401)
                if self.path == '/v1/compute/instances/4242/snapshots':
                    if len(fake.images) >= 2:
                        return self.reply(409, {'message': 'no free slot'})
                    data = json.loads(body)
                    fake.images.append({'snapshotId': f'snap{len(fake.calls)}', 'name': data['name'], 'createdDate': iso(datetime.now(timezone.utc)), 'autoDeleteDate': iso(datetime.now(timezone.utc) + timedelta(days=30))})
                    return self.reply(201, {'data': [fake.images[-1]]})
                if self.path.startswith('/v1/compute/instances/4242/snapshots/') and self.path.endswith('/rollback'):
                    image_id = self.path.split('/')[-2]
                    if fake.refuse_rollback or not any(item['snapshotId'] == image_id for item in fake.images):
                        return self.reply(409, {'message': 'snapshot not ready'})
                    return self.reply(200, {'data': []})
                return self.reply(404)

            def do_GET(self):
                fake.calls.append(('GET', self.path))
                if self.headers.get('Authorization') != 'Bearer token-1':
                    return self.reply(401)
                if self.path.startswith('/v1/compute/instances?'):
                    return self.reply(200, {'data': [{'instanceId': 1, 'ipConfig': {'v4': {'ip': '198.51.100.1'}}}, {'instanceId': 4242, 'ipConfig': {'v4': {'ip': HOST}}}]})
                if self.path.startswith('/v1/compute/instances/4242/snapshots'):
                    return self.reply(200, {'data': list(fake.images)})
                if self.path == '/v1/compute/instances/4242':
                    return self.reply(200, {'data': [{'instanceId': 4242, 'status': 'running'}]})
                return self.reply(404)

            def do_DELETE(self):
                fake.calls.append(('DELETE', self.path))
                image_id = self.path.split('/')[-1]
                fake.images = [item for item in fake.images if item['snapshotId'] != image_id]
                return self.reply(204)

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.url = f'http://127.0.0.1:{self.server.server_address[1]}'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class OpsTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='welambot-ops-')
        self.root = os.path.join(self.dir, 'ops')
        self.backups = os.path.join(self.dir, 'backups')
        self.bin = os.path.join(self.dir, 'bin')
        for path in (os.path.join(self.root, 'requests'), os.path.join(self.root, 'state'), self.backups, self.bin):
            os.makedirs(path)
        # The server's scripts, as small fakes: a backup is a file; a restore leaves a note of what it restored.
        self.script('backup.sh', f'f="{self.backups}/$1-$(date -u +%Y%m%d-%H%M%S).archive.gz"; echo data >"$f"; echo "backup: $(basename "$f")"')
        self.script('restore.sh', f'echo "$1" >>"{self.dir}/restored"; echo "restore: back to $1"')
        self.contabo = FakeContabo()
        self.env_file = os.path.join(self.dir, 'contabo.env')
        with open(self.env_file, 'w', encoding='utf-8') as handle:
            handle.write(f'CONTABO_CLIENT_ID=id\nCONTABO_CLIENT_SECRET=secret\nCONTABO_API_USER=user@example.com\nCONTABO_API_PASSWORD=pw\nVPS_HOST={HOST}\n')

    def tearDown(self):
        self.contabo.close()
        shutil.rmtree(self.dir, ignore_errors=True)

    def script(self, name, body):
        path = os.path.join(self.bin, name)
        with open(path, 'w', encoding='utf-8') as handle:
            handle.write(f'#!/usr/bin/env bash\nset -e\n{body}\n')
        os.chmod(path, 0o755)

    def run_ops(self, command='run', contabo=True):
        env = {
            **os.environ,
            'WELAMBOT_OPS_ROOT': self.root,
            'WELAMBOT_BACKUPS': self.backups,
            'WELAMBOT_BIN': self.bin,
            'WELAMBOT_CONTABO_ENV': self.env_file if contabo else os.path.join(self.dir, 'missing.env'),
            'CONTABO_AUTH_URL': self.contabo.url + '/token',
            'CONTABO_API_URL': self.contabo.url,
        }
        result = subprocess.run([sys.executable, OPS, command], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn('secret', result.stdout + result.stderr)
        with open(os.path.join(self.root, 'state', 'state.json'), encoding='utf-8') as handle:
            return json.load(handle)

    def ask(self, action, target=None, at=None, name=None):
        request = {'id': str(uuid.uuid4()), 'action': action, 'target': target, 'by': 'usr_0123abcd', 'at': iso(at or datetime.now(timezone.utc))}
        path = os.path.join(self.root, 'requests', name or f'{int(time.time() * 1000)}-{request["id"]}.json')
        with open(path, 'w', encoding='utf-8') as handle:
            json.dump(request, handle)
        time.sleep(0.002)
        return request

    def backup_file(self, name):
        with open(os.path.join(self.backups, name), 'w', encoding='utf-8') as handle:
            handle.write('x' * 10)

    def test_lists_backups_images_and_disk(self):
        self.backup_file('daily-20261129-003000.archive.gz')
        self.backup_file('pre-deploy-20261130-120000.archive.gz')
        self.backup_file('notes.txt')
        self.contabo.images = [{'snapshotId': 'snap1', 'name': 'auto-20261130-0445', 'createdDate': '2026-11-30T01:45:00.000Z', 'autoDeleteDate': '2026-12-30T01:45:00.000Z'}]
        state = self.run_ops('refresh')
        self.assertEqual([item['name'] for item in state['backups']], ['pre-deploy-20261130-120000.archive.gz', 'daily-20261129-003000.archive.gz'])
        self.assertEqual(state['backups'][0]['kind'], 'pre-deploy')
        self.assertEqual(state['backups'][1]['at'], '2026-11-29T00:30:00.000Z')
        self.assertEqual(state['images']['items'], [{'id': 'snap1', 'name': 'auto-20261130-0445', 'kind': 'auto', 'at': '2026-11-30T01:45:00.000Z', 'expiresAt': '2026-12-30T01:45:00.000Z'}])
        self.assertTrue(state['images']['ready'])
        self.assertEqual(state['images']['server'], 'running')
        self.assertGreater(state['disk']['total'], 0)
        self.assertIsNone(state['running'])

    def test_backup_now(self):
        request = self.ask('backup')
        state = self.run_ops()
        self.assertTrue(state['last']['ok'], state['last'])
        self.assertEqual(state['last']['id'], request['id'])
        self.assertEqual(state['last']['by'], 'usr_0123abcd')
        self.assertTrue(state['last']['result'].startswith('manual-'))
        self.assertEqual(state['backups'][0]['name'], state['last']['result'])
        self.assertEqual(os.listdir(os.path.join(self.root, 'requests')), [])

    def test_restore_a_backup(self):
        self.backup_file('daily-20261129-003000.archive.gz')
        self.ask('restore-backup', 'daily-20261129-003000.archive.gz')
        state = self.run_ops()
        self.assertTrue(state['last']['ok'], state['last'])
        with open(os.path.join(self.dir, 'restored'), encoding='utf-8') as handle:
            self.assertEqual(handle.read().strip(), 'daily-20261129-003000.archive.gz')

    def test_a_backup_that_is_not_there_is_not_restored(self):
        self.ask('restore-backup', 'daily-20200101-000000.archive.gz')
        state = self.run_ops()
        self.assertFalse(state['last']['ok'])
        self.assertEqual(state['last']['error'], 'not_found')
        self.assertFalse(os.path.exists(os.path.join(self.dir, 'restored')))

    def test_a_failing_backup_says_so(self):
        self.script('backup.sh', 'echo "::error::the database is not running"; exit 1')
        self.ask('backup')
        state = self.run_ops()
        self.assertFalse(state['last']['ok'])
        self.assertEqual(state['last']['error'], 'failed')
        self.assertIn('database is not running', state['last']['detail'])

    def test_full_image_makes_room_by_removing_the_oldest_automatic_one(self):
        self.contabo.images = [
            {'snapshotId': 'snapA', 'name': 'auto-20261129-0445', 'createdDate': '2026-11-29T01:45:00.000Z'},
            {'snapshotId': 'snapB', 'name': 'auto-20261130-0445', 'createdDate': '2026-11-30T01:45:00.000Z'},
        ]
        self.ask('image')
        state = self.run_ops()
        self.assertTrue(state['last']['ok'], state['last'])
        self.assertEqual(state['last']['removed'], ['auto-20261129-0445'])
        self.assertTrue(state['last']['result'].startswith('admin-'))
        names = [item['name'] for item in state['images']['items']]
        self.assertEqual(names, [state['last']['result'], 'auto-20261130-0445'])
        self.assertEqual(state['images']['items'][0]['kind'], 'admin')

    def test_images_made_by_hand_are_never_removed(self):
        self.contabo.images = [
            {'snapshotId': 'snapA', 'name': 'before-upgrade', 'createdDate': '2026-11-29T01:45:00.000Z'},
            {'snapshotId': 'snapB', 'name': 'keep-me', 'createdDate': '2026-11-30T01:45:00.000Z'},
        ]
        self.ask('image')
        state = self.run_ops()
        self.assertFalse(state['last']['ok'])
        self.assertEqual(state['last']['error'], 'slots_full')
        self.assertEqual(len(self.contabo.images), 2)
        self.assertNotIn('DELETE', [call[0] for call in self.contabo.calls])

    def test_restore_the_whole_server_to_an_image(self):
        self.contabo.images = [{'snapshotId': 'snapA', 'name': 'auto-20261129-0445', 'createdDate': '2026-11-29T01:45:00.000Z'}]
        self.ask('restore-image', 'snapA')
        state = self.run_ops()
        self.assertTrue(state['last']['ok'], state['last'])
        self.assertEqual(state['last']['result'], 'auto-20261129-0445')
        self.assertIn(('POST', '/v1/compute/instances/4242/snapshots/snapA/rollback'), self.contabo.calls)

    def test_an_image_still_being_made_is_not_ready(self):
        just_now = iso(datetime.now(timezone.utc) - timedelta(minutes=2))
        self.contabo.images = [{'snapshotId': 'snapA', 'name': 'admin-20261130-2100', 'createdDate': just_now}]
        self.contabo.refuse_rollback = True
        self.ask('restore-image', 'snapA')
        state = self.run_ops()
        self.assertEqual(state['last']['error'], 'not_ready')

    def test_an_image_that_is_not_there_is_not_restored(self):
        self.ask('restore-image', 'snapZ')
        state = self.run_ops()
        self.assertEqual(state['last']['error'], 'not_found')
        self.assertFalse(any(call[1].endswith('/rollback') for call in self.contabo.calls))

    def test_without_the_contabo_keys_images_are_off(self):
        self.ask('image')
        state = self.run_ops(contabo=False)
        self.assertEqual(state['last']['error'], 'images_off')
        self.assertEqual(state['images'], {'ready': False, 'problem': 'not_set_up', 'slots': 2, 'items': []})
        self.assertEqual(self.contabo.calls, [])

    def test_wrong_keys_are_a_contabo_problem_and_no_secret_is_shown(self):
        with open(self.env_file, 'w', encoding='utf-8') as handle:
            handle.write(f'CONTABO_CLIENT_ID=id\nCONTABO_CLIENT_SECRET=wrong\nCONTABO_API_USER=u\nCONTABO_API_PASSWORD=pw\nVPS_HOST={HOST}\n')
        self.ask('image')
        state = self.run_ops()
        self.assertEqual(state['last']['error'], 'contabo')
        self.assertNotIn('wrong', json.dumps(state))
        self.assertEqual(state['images']['problem'], 'contabo')

    def test_odd_requests_are_dropped_without_doing_anything(self):
        self.backup_file('daily-20261129-003000.archive.gz')
        self.ask('restore-backup', '../../etc/passwd')
        self.ask('wipe')
        self.ask('backup', at=datetime.now(timezone.utc) - timedelta(hours=2))
        self.ask('backup', name='not-a-request.json')
        os.symlink('/etc/hostname', os.path.join(self.root, 'requests', f'{int(time.time() * 1000)}-{uuid.uuid4()}.json'))
        with open(os.path.join(self.root, 'requests', f'{int(time.time() * 1000) + 5}-{uuid.uuid4()}.json'), 'w', encoding='utf-8') as handle:
            json.dump({'id': str(uuid.uuid4()), 'action': 'backup', 'target': None, 'by': 'x', 'at': iso(datetime.now(timezone.utc)), 'extra': 1}, handle)
        state = self.run_ops()
        self.assertEqual(os.listdir(os.path.join(self.root, 'requests')), [])
        self.assertIsNone(state.get('last'))
        self.assertEqual([item['name'] for item in state['backups']], ['daily-20261129-003000.archive.gz'])
        self.assertFalse(os.path.exists(os.path.join(self.dir, 'restored')))

    def test_requests_are_done_one_after_another_oldest_first(self):
        self.backup_file('daily-20261128-003000.archive.gz')
        self.backup_file('daily-20261129-003000.archive.gz')
        self.ask('restore-backup', 'daily-20261129-003000.archive.gz')
        self.ask('refresh')
        self.ask('restore-backup', 'daily-20261128-003000.archive.gz')
        state = self.run_ops()
        with open(os.path.join(self.dir, 'restored'), encoding='utf-8') as handle:
            self.assertEqual(handle.read().split(), ['daily-20261129-003000.archive.gz', 'daily-20261128-003000.archive.gz'])
        self.assertEqual(state['last']['target'], 'daily-20261128-003000.archive.gz')
        self.assertEqual(os.listdir(os.path.join(self.root, 'requests')), [])

    def test_a_task_cut_short_by_a_restart_is_closed(self):
        made = datetime.now(timezone.utc)
        with open(os.path.join(self.root, 'state', 'state.json'), 'w', encoding='utf-8') as handle:
            json.dump({'running': {'id': str(uuid.uuid4()), 'action': 'image', 'target': None, 'by': 'usr_1', 'at': iso(made), 'startedAt': iso(made), 'result': 'admin-20261130-2100'}}, handle)
        self.contabo.images = [{'snapshotId': 'snapA', 'name': 'admin-20261130-2100', 'createdDate': iso(made)}]
        state = self.run_ops('refresh')
        self.assertIsNone(state['running'])
        self.assertTrue(state['last']['ok'])
        self.assertEqual(state['last']['result'], 'admin-20261130-2100')
        with open(os.path.join(self.root, 'state', 'state.json'), 'w', encoding='utf-8') as handle:
            json.dump({'running': {'id': str(uuid.uuid4()), 'action': 'restore-backup', 'target': 'daily-20261129-003000.archive.gz', 'by': 'usr_1', 'at': iso(made), 'startedAt': iso(made)}}, handle)
        state = self.run_ops('refresh')
        self.assertFalse(state['last']['ok'])
        self.assertEqual(state['last']['error'], 'interrupted')


if __name__ == '__main__':
    unittest.main(verbosity=2)
