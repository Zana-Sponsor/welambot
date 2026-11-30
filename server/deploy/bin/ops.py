#!/usr/bin/env python3
"""Backups and full images for the admin console (welambot.com/admin/backups).

The API runs in its own locked-down container and cannot touch the server. When a super admin asks for a
backup, a full image or a restore, the API writes a small request file into /var/lib/welambot-ops/requests;
systemd starts this script for it as root (welambot-ops.path). The work is done with the server's own tools
(bin/backup.sh, bin/restore.sh) and Contabo's API for full images (the keys are in /opt/welambot/contabo.env,
root only; the API never sees them). What there is and what happened goes to
/var/lib/welambot-ops/state/state.json, which the API reads.

Only these requests are accepted, each checked again here whatever the API checked:
    refresh                  the lists again
    backup                   the database (customers' data and pictures) backed up now
    image                    a full image of the server (system, data, pictures) taken now
    restore-backup <name>    the database back to a backup (the current one is backed up first)
    restore-image <id>       the whole server back to a full image (Contabo restarts it)

usage: ops.py run        every waiting request, oldest first, then the lists
       ops.py refresh    the lists (every 15 minutes and after a start)
"""

import fcntl
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ROOT = os.environ.get('WELAMBOT_OPS_ROOT', '/var/lib/welambot-ops')
REQUESTS = os.path.join(ROOT, 'requests')
STATE_DIR = os.path.join(ROOT, 'state')
STATE = os.path.join(STATE_DIR, 'state.json')
LOCK = os.path.join(ROOT, 'agent.lock')
BACKUPS = os.environ.get('WELAMBOT_BACKUPS', '/var/backups/welambot')
BIN = os.environ.get('WELAMBOT_BIN', '/opt/welambot/bin')
CONTABO_ENV = os.environ.get('WELAMBOT_CONTABO_ENV', '/opt/welambot/contabo.env')
AUTH_URL = os.environ.get('CONTABO_AUTH_URL', 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token')
API_URL = os.environ.get('CONTABO_API_URL', 'https://api.contabo.com')
# How many full images the plan keeps (Cloud VPS: 2). The newest are kept; images made by hand in Contabo's
# panel are never removed from here.
SLOTS = int(os.environ.get('CONTABO_SNAPSHOT_SLOTS', '2'))
ERBIL = ZoneInfo('Asia/Baghdad')

BACKUP_NAME = re.compile(r'^(daily|pre-deploy|pre-restore|manual)-\d{8}-\d{6}\.archive\.gz$')
IMAGE_ID = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
REQUEST_FILE = re.compile(r'^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$')
PERSON = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
ACTIONS = ('refresh', 'backup', 'image', 'restore-backup', 'restore-image')
# A request older than this is dropped (say, one written just before the server went back to an image).
STALE = timedelta(hours=1)
REQUEST_BYTES_MAX = 4096
# Contabo accepts a restore once an image is complete; until then a refused restore means "not ready yet".
IMAGE_READY_AFTER = timedelta(minutes=20)


class OpsError(Exception):
    """A request that could not be done; `code` is what the console shows (it has words for each)."""

    def __init__(self, code, detail=''):
        super().__init__(code)
        self.code = code
        self.detail = detail


def now():
    return datetime.now(timezone.utc)


def iso(moment):
    return moment.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.') + f'{moment.microsecond // 1000:03d}Z'


def parse_time(text):
    try:
        return datetime.fromisoformat(str(text).replace('Z', '+00:00'))
    except ValueError:
        return None


def log(message):
    # journald keeps it (journalctl -u welambot-ops); never a secret, never a customer's data.
    print(message, flush=True)


# ---------------------------------------------------------------- the state the API reads
def read_state():
    try:
        with open(STATE, encoding='utf-8') as handle:
            state = json.load(handle)
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def write_state(state):
    state['version'] = 1
    state['updatedAt'] = iso(now())
    os.makedirs(STATE_DIR, exist_ok=True)
    temp = f'{STATE}.{os.getpid()}.tmp'
    with open(temp, 'w', encoding='utf-8') as handle:
        json.dump(state, handle, ensure_ascii=False, indent=1)
    os.chmod(temp, 0o644)
    os.replace(temp, STATE)


def booted_at():
    try:
        with open('/proc/uptime', encoding='ascii') as handle:
            seconds = float(handle.read().split()[0])
        return iso(now() - timedelta(seconds=seconds))
    except (OSError, ValueError, IndexError):
        return None


# ---------------------------------------------------------------- the database backups on this server
def list_backups():
    items = []
    try:
        names = os.listdir(BACKUPS)
    except OSError:
        return items
    for name in names:
        if not BACKUP_NAME.match(name):
            continue
        try:
            info = os.stat(os.path.join(BACKUPS, name))
        except OSError:
            continue
        stamp = re.search(r'(\d{8})-(\d{6})', name)
        # backup.sh names each file by the time in UTC.
        made = datetime.strptime(stamp.group(1) + stamp.group(2), '%Y%m%d%H%M%S').replace(tzinfo=timezone.utc)
        items.append({'name': name, 'kind': BACKUP_NAME.match(name).group(1), 'at': iso(made), 'bytes': info.st_size})
    items.sort(key=lambda item: item['at'], reverse=True)
    return items


def run_script(args, timeout):
    """Runs one of the server's own scripts; its last lines say what happened (they hold no secret)."""
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False)
    lines = [line.strip() for line in (result.stdout + '\n' + result.stderr).splitlines() if line.strip()]
    return result.returncode, lines


def take_backup():
    before = {item['name'] for item in list_backups()}
    code, lines = run_script([os.path.join(BIN, 'backup.sh'), 'manual'], 30 * 60)
    if code != 0:
        raise OpsError('failed', next((line for line in reversed(lines) if line.startswith('::error')), '')[:200])
    made = [item for item in list_backups() if item['name'] not in before and item['kind'] == 'manual']
    return {'result': made[0]['name'] if made else None}


def restore_backup(name):
    if not BACKUP_NAME.match(name or '') or not any(item['name'] == name for item in list_backups()):
        raise OpsError('not_found')
    code, lines = run_script([os.path.join(BIN, 'restore.sh'), name], 60 * 60)
    if code != 0:
        raise OpsError('failed', next((line for line in reversed(lines) if line.startswith('::error')), '')[:200])
    return {'result': name}


# ---------------------------------------------------------------- full images at Contabo
class Contabo:
    def __init__(self, settings):
        self.settings = settings
        self.token = None
        self.instance = None

    @staticmethod
    def load():
        """The keys from contabo.env, or None when they are not on this server (images are then off)."""
        settings = {}
        try:
            with open(CONTABO_ENV, encoding='utf-8') as handle:
                for line in handle:
                    key, _, value = line.rstrip('\r\n').partition('=')
                    if key and value:
                        settings[key.strip()] = value
        except OSError:
            return None
        needed = ('CONTABO_CLIENT_ID', 'CONTABO_CLIENT_SECRET', 'CONTABO_API_USER', 'CONTABO_API_PASSWORD', 'VPS_HOST')
        return Contabo(settings) if all(settings.get(key) for key in needed) else None

    def _sign_in(self):
        body = urllib.parse.urlencode({
            'client_id': self.settings['CONTABO_CLIENT_ID'],
            'client_secret': self.settings['CONTABO_CLIENT_SECRET'],
            'username': self.settings['CONTABO_API_USER'],
            'password': self.settings['CONTABO_API_PASSWORD'],
            'grant_type': 'password',
        }).encode()
        request = urllib.request.Request(AUTH_URL, data=body, method='POST', headers={'Content-Type': 'application/x-www-form-urlencoded'})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                self.token = json.load(response).get('access_token')
        except (urllib.error.URLError, ValueError, OSError) as error:
            raise OpsError('contabo', f'sign-in: {getattr(error, "code", type(error).__name__)}') from None
        if not self.token:
            raise OpsError('contabo', 'sign-in: no token')

    def call(self, method, path, body=None):
        if not self.token:
            self._sign_in()
        data = json.dumps(body).encode() if body is not None else None
        headers = {'Authorization': f'Bearer {self.token}', 'x-request-id': str(uuid.uuid4())}
        if data is not None:
            headers['Content-Type'] = 'application/json'
        request = urllib.request.Request(API_URL + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                text = response.read().decode('utf-8', 'replace')
        except urllib.error.HTTPError as error:
            raise OpsError('contabo', f'{method} {re.sub(r"[0-9]{5,}", "…", path)}: {error.code}') from None
        except (urllib.error.URLError, OSError) as error:
            raise OpsError('contabo', f'{method}: {type(error).__name__}') from None
        return json.loads(text) if text.strip() else {}

    def instance_id(self):
        if self.instance is None:
            host = self.settings['VPS_HOST'].strip()
            found = self.call('GET', '/v1/compute/instances?size=100').get('data', [])
            match = [item for item in found if (item.get('ipConfig') or {}).get('v4', {}).get('ip') == host or (item.get('ipConfig') or {}).get('v6', {}).get('ip') == host]
            if not match:
                raise OpsError('contabo', 'no server with this address in the Contabo account')
            self.instance = match[0]['instanceId']
        return self.instance

    def images(self):
        found = self.call('GET', f'/v1/compute/instances/{self.instance_id()}/snapshots?size=50').get('data', [])
        return sorted(found, key=lambda item: str(item.get('createdDate', '')))

    def create(self, name, description):
        self.call('POST', f'/v1/compute/instances/{self.instance_id()}/snapshots', {'name': name, 'description': description})

    def delete(self, image_id):
        self.call('DELETE', f'/v1/compute/instances/{self.instance_id()}/snapshots/{image_id}')

    def rollback(self, image_id):
        self.call('POST', f'/v1/compute/instances/{self.instance_id()}/snapshots/{image_id}/rollback', {})

    def server_status(self):
        found = self.call('GET', f'/v1/compute/instances/{self.instance_id()}').get('data', [])
        return str(found[0].get('status', 'unknown')) if found else 'unknown'


def image_kind(name):
    name = str(name)
    return 'auto' if name.startswith('auto-') else 'admin' if name.startswith('admin-') else 'manual'


def image_json(item):
    return {
        'id': str(item.get('snapshotId', '')),
        'name': str(item.get('name', '')),
        'kind': image_kind(item.get('name', '')),
        'at': iso(parse_time(item['createdDate'])) if parse_time(item.get('createdDate')) else None,
        'expiresAt': iso(parse_time(item['autoDeleteDate'])) if parse_time(item.get('autoDeleteDate')) else None,
    }


def flush_disks():
    # An image holds the disk, not memory: everything written so far goes to disk first.
    os.sync()
    time.sleep(2)
    os.sync()


def image_name():
    return f'admin-{now().astimezone(ERBIL).strftime("%Y%m%d-%H%M")}'


def take_image(contabo, name):
    images = contabo.images()
    removable = [item for item in images if image_kind(item.get('name')) != 'manual']
    free = SLOTS - len(images)
    removed = []
    while free < 1 and removable:
        oldest = removable.pop(0)
        contabo.delete(oldest['snapshotId'])
        removed.append(str(oldest.get('name')))
        free += 1
    if free < 1:
        raise OpsError('slots_full')
    flush_disks()
    contabo.create(name, 'Welambot: full image of the server, taken from the admin console')
    return {'result': name, 'removed': removed}


def restore_image(contabo, image_id):
    if not IMAGE_ID.match(image_id or ''):
        raise OpsError('not_found')
    image = next((item for item in contabo.images() if str(item.get('snapshotId')) == image_id), None)
    if not image:
        raise OpsError('not_found')
    flush_disks()
    try:
        contabo.rollback(image_id)
    except OpsError as error:
        made = parse_time(image.get('createdDate'))
        if made and now() - made < IMAGE_READY_AFTER:
            raise OpsError('not_ready', error.detail) from None
        raise
    return {'result': str(image.get('name'))}


# ---------------------------------------------------------------- requests from the API
def read_request(path):
    """One request file, checked: a plain small file, valid JSON, a known action and a well-formed target."""
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(descriptor)
        if not stat.S_ISREG(info.st_mode) or info.st_size > REQUEST_BYTES_MAX:
            raise OpsError('invalid', 'not a small file')
        raw = os.read(descriptor, REQUEST_BYTES_MAX + 1)
    finally:
        os.close(descriptor)
    try:
        request = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise OpsError('invalid', 'not JSON') from None
    if not isinstance(request, dict) or set(request) - {'id', 'action', 'target', 'by', 'at'}:
        raise OpsError('invalid', 'unknown fields')
    action, target, by = request.get('action'), request.get('target'), request.get('by')
    if action not in ACTIONS:
        raise OpsError('invalid', 'unknown action')
    if not isinstance(request.get('id'), str) or not re.match(r'^[0-9a-f-]{36}$', request['id']):
        raise OpsError('invalid', 'id')
    if by is not None and (not isinstance(by, str) or not PERSON.match(by)):
        raise OpsError('invalid', 'by')
    if action == 'restore-backup' and not (isinstance(target, str) and BACKUP_NAME.match(target)):
        raise OpsError('invalid', 'target')
    if action == 'restore-image' and not (isinstance(target, str) and IMAGE_ID.match(target)):
        raise OpsError('invalid', 'target')
    if action in ('refresh', 'backup', 'image') and target is not None:
        raise OpsError('invalid', 'target')
    at = parse_time(request.get('at'))
    if not at or at.tzinfo is None:
        raise OpsError('invalid', 'at')
    if now() - at > STALE:
        raise OpsError('stale')
    return {'id': request['id'], 'action': action, 'target': target, 'by': by, 'at': iso(at)}


def waiting_requests():
    try:
        names = sorted(name for name in os.listdir(REQUESTS) if name.endswith('.json'))
    except OSError:
        return []
    return [os.path.join(REQUESTS, name) for name in names]


def refresh(state, contabo):
    state['bootedAt'] = booted_at()
    state['backups'] = list_backups()
    usage = shutil.disk_usage(BACKUPS if os.path.isdir(BACKUPS) else '/')
    state['disk'] = {'free': usage.free, 'total': usage.total}
    if contabo is None:
        state['images'] = {'ready': False, 'problem': 'not_set_up', 'slots': SLOTS, 'items': []}
        return
    try:
        state['images'] = {'ready': True, 'problem': None, 'slots': SLOTS, 'items': [image_json(item) for item in reversed(contabo.images())], 'server': contabo.server_status()}
    except OpsError as error:
        log(f'images: {error.code} {error.detail}')
        # The images seen last stay listed; the console says they could not be read just now.
        previous = state.get('images') if isinstance(state.get('images'), dict) else {}
        state['images'] = {'ready': True, 'problem': error.code, 'slots': SLOTS, 'items': previous.get('items', [])}


def close_interrupted(state, contabo):
    """A task still marked as running when this starts was cut short (a restart, or the server went back to an
    image). An image counts as made if Contabo has it; a backup if its file is there."""
    running = state.get('running')
    if not isinstance(running, dict) or running.get('action') == 'refresh':
        state['running'] = None
        return
    ok, result = False, running.get('result')
    if running.get('action') == 'image' and contabo is not None and result:
        try:
            ok = any(str(item.get('name')) == result for item in contabo.images())
        except OpsError:
            ok = False
    elif running.get('action') == 'backup':
        started = running.get('startedAt') or ''
        made = [item for item in list_backups() if item['kind'] == 'manual' and item['at'] >= started[:19]]
        ok, result = bool(made), made[0]['name'] if made else None
    state['last'] = {**running, 'finishedAt': iso(now()), 'ok': ok, 'result': result, 'error': None if ok else 'interrupted'}
    state['running'] = None


def handle(request, contabo, planned):
    action = request['action']
    if action == 'refresh':
        return {}
    if action == 'backup':
        return take_backup()
    if action == 'restore-backup':
        return restore_backup(request['target'])
    if contabo is None:
        raise OpsError('images_off')
    if action == 'image':
        return take_image(contabo, planned)
    return restore_image(contabo, request['target'])


def run(only_refresh=False):
    os.makedirs(ROOT, exist_ok=True)
    with open(LOCK, 'a', encoding='ascii') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            # Another run is at work; it takes every waiting request before it stops.
            log('another run is at work')
            return 0
        contabo = Contabo.load()
        state = read_state()
        close_interrupted(state, contabo)
        done = 0
        while not only_refresh:
            paths = waiting_requests()
            if not paths:
                break
            path = paths[0]
            name = os.path.basename(path)
            try:
                if not REQUEST_FILE.match(name):
                    raise OpsError('invalid', 'file name')
                request = read_request(path)
            except (OpsError, OSError) as error:
                code = error.code if isinstance(error, OpsError) else 'invalid'
                log(f'request {name[:60]} dropped: {code}')
                os.unlink(path)
                continue
            # Marked as running before the request file goes, so the console never sees neither.
            planned = image_name() if request['action'] == 'image' else None
            state['running'] = {**request, 'startedAt': iso(now()), 'result': planned}
            write_state(state)
            os.unlink(path)
            log(f'{request["action"]} {request["target"] or ""} (by {request["by"]})')
            outcome = {'ok': True, 'error': None, 'detail': None}
            try:
                outcome.update(handle(request, contabo, planned))
            except OpsError as error:
                outcome.update(ok=False, error=error.code, detail=error.detail or None)
                log(f'{request["action"]}: {error.code} {error.detail}')
            except subprocess.TimeoutExpired:
                outcome.update(ok=False, error='timeout')
            if request['action'] != 'refresh':
                state['last'] = {**request, 'startedAt': state['running']['startedAt'], 'finishedAt': iso(now()), 'result': outcome.get('result'), 'removed': outcome.get('removed', []), 'ok': outcome['ok'], 'error': outcome['error'], 'detail': outcome['detail']}
            state['running'] = None
            # After a restore of the whole server Contabo stops it at any moment: the state says so first.
            refresh(state, contabo)
            write_state(state)
            done += 1
        if done == 0:
            refresh(state, contabo)
            write_state(state)
        log(f'{done} request(s) done; {len(state["backups"])} backups, {len(state["images"]["items"])} images')
        return 0


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else ''
    if command not in ('run', 'refresh'):
        print('usage: ops.py run|refresh', file=sys.stderr)
        return 2
    return run(only_refresh=command == 'refresh')


if __name__ == '__main__':
    sys.exit(main())
