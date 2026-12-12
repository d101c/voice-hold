"""Model files: where they live, how they are fetched and checked.

Downloads come from the `asr-models` release of sherpa-onnx, a rolling tag:
every file is pinned to a SHA-256 so a re-upload or a tampered download is
refused rather than installed. The pins were taken from the GitHub release
asset digests and checked against a download on 2026-11-03 (see README).
"""
import hashlib
import os
import shutil
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'
# Speech models. Parakeet TDT 0.6B "Ultra" is the default since 0.4.0: 25
# European languages, and it does not slip into English on spontaneous
# French as v3 did (bench of 2026-11-11: 10.6 % WER against 42.3 % on
# meeting speech). The two FastConformer models are the light choice since
# 0.8.0: a fifth of the download, less than half the memory and three times
# the speed, for fewer languages and more errors on spontaneous speech
# (same bench, i7-8565U, 4 threads; WER on meetings / read French / read
# English: Ultra 10.6 / 7.9 / 5.5 %, 4 languages 26.1 / 9.8 / 6.9 %,
# 10 languages 37.4 / 13.7 / 9.7 %). All are NeMo transducers with the same
# four files, read by the same code. v3 is no longer installed: an install
# that only has it keeps working until `setup` is run again.
#   alias    how `setup --model` names it
#   need_mb  free memory asked for before loading it (memory.py)
ASR_MODELS = {
    'sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8': {
        'alias': 'ultra',
        'need_mb': 1200,
        'archive_size': 487_134_290,
        'archive_sha256': 'd216b71d7f628b3f2f2a20ee7ead39ff0b075984959eb4bf6ddf8dc8da737c09',
        'files': {
            'encoder.int8.onnx': (652_282_345, 'b43072e1b721f18a3df03fcfeb763ff7c4debdf29843598a3aba2f703e2780a3'),
            'decoder.int8.onnx': (11_845_274, '1fab98fe6c12aded87d2da66272cc9e148d0a0044ce3850a12fe56302ec4a922'),
            'joiner.int8.onnx': (6_355_277, '8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2'),
            'tokens.txt': (93_939, 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d'),
        },
    },
    'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8': {
        'alias': 'v3',
        'need_mb': 1200,
        'archive_size': 487_170_055,
        'archive_sha256': '5793d0fd397c5778d2cf2126994d58e9d56b1be7c04d13c7a15bb1b4eafb16bf',
        'files': {
            'encoder.int8.onnx': (652_184_281, 'acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247'),
            'decoder.int8.onnx': (11_845_275, '179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e'),
            'joiner.int8.onnx': (6_355_277, '3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3'),
            'tokens.txt': (93_939, 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d'),
        },
    },
    # Pins of the two light models: sizes and SHA-256 of a download of
    # 2026-12-12.
    'sherpa-onnx-nemo-fast-conformer-transducer-en-de-es-fr-14288-int8': {
        'alias': 'light',
        'need_mb': 600,
        'archive_size': 106_902_947,
        'archive_sha256': '69416bd0845a8c1e78a110e7a6434fcf94af0c0c905d4d4d288e42d7b013af74',
        'files': {
            'encoder.int8.onnx': (131_113_682, '96239f9b95c3aa7cd142b33bb3accaaef9c47299354aa33911192ce0ec05ef6d'),
            'decoder.int8.onnx': (4_938_904, '035a047b0cbb3419ac3baa02ec9c15dee0fbc1954395c3f3d15602d8ee24d177'),
            'joiner.int8.onnx': (2_397_367, '769f5e03d0e76bf4c3a9caf2e31e4d815bd476ede8ffc73e07d145998c2004ac'),
            'tokens.txt': (24_057, '29effa220ddd8fcae96d2d6c78c2e24de4cd9dfaa4ceb86d54dc3d22259c1f93'),
        },
    },
    'sherpa-onnx-nemo-fast-conformer-transducer-be-de-en-es-fr-hr-it-pl-ru-uk-20k-int8': {
        'alias': 'light-10',
        'need_mb': 600,
        'archive_size': 106_546_673,
        'archive_sha256': '06072bad277f0f4c29cc866d7c62b0e47936da39afafeae453faa925025ccad6',
        'files': {
            'encoder.int8.onnx': (131_113_588, '0d7bdc422e47f2d6d0f441f1a9e3c555590c6d027c8a2ff5a47dceab8c4ea9b9'),
            'decoder.int8.onnx': (4_938_903, '5d4284672cf653c886e7272b56a62729d588d42151c49218a34f5042fded2049'),
            'joiner.int8.onnx': (2_397_368, '7c166500bfa503a26a0e8ac7245da12be07298a92aa5a4b565a334ee6109d166'),
            'tokens.txt': (24_057, 'bc7068b51c00a995dd9562385768b45a9f8ca41fffa5cb11137bdbcc04e7f6f0'),
        },
    },
}
ASR_NAME = next(iter(ASR_MODELS))      # the one `setup` installs when nothing was chosen
# No longer installed, only still read.
RETIRED = ('sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',)
OFFERED = tuple(n for n in ASR_MODELS if n not in RETIRED)
# The user's choice: the name of a model, in this file of the models folder
# (written by `setup --model` and by the extension's Installation page).
CHOICE_FILE = 'choice'
VAD_FILE = 'silero_vad.onnx'
VAD_SIZE = 643_854
VAD_SHA256 = '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'


def models_dir():
    base = os.environ.get('VOICE_HOLD_MODELS')
    if base:
        return Path(base)
    data = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local' / 'share'))
    return data / 'voice-hold' / 'models'


def _required(name):
    """Files of one speech model plus the VAD: {relative path: (size, sha256)}.
    Sizes are checked at every start (cheap), SHA-256 by setup and
    `status --verify`."""
    req = {f'{name}/{f}': v for f, v in ASR_MODELS[name]['files'].items()}
    req[VAD_FILE] = (VAD_SIZE, VAD_SHA256)
    return req


def _wrong_size(base, req):
    out = []
    for rel, (size, _sha) in req.items():
        p = base / rel
        if not p.is_file() or p.stat().st_size != size:
            out.append(rel)
    return out


def resolve(name):
    """The model a name or an alias ('ultra', 'light', 'light-10') stands
    for, or None."""
    if name in ASR_MODELS:
        return name
    for full, spec in ASR_MODELS.items():
        if spec['alias'] == name:
            return full
    return None


def chosen(base=None):
    """The model the user chose, '' when none was (or the file names one
    we do not know)."""
    try:
        name = ((base or models_dir()) / CHOICE_FILE).read_text().strip()
    except OSError:
        return ''
    return name if name in ASR_MODELS else ''


def choose(name, base=None):
    base = base or models_dir()
    base.mkdir(parents=True, exist_ok=True)
    (base / CHOICE_FILE).write_text(name + '\n')


def installed(base=None):
    """Speech models completely there, in catalogue order."""
    base = base or models_dir()
    return [name for name in ASR_MODELS
            if not any(rel.startswith(name) for rel in _wrong_size(base, _required(name)))]


def asr_name(base=None):
    """The speech model in use: the chosen one when it is completely
    installed, else the first installed one, else the one `setup` would
    install."""
    base = base or models_dir()
    there = installed(base)
    want = chosen(base)
    if want in there:
        return want
    if there:
        return there[0]
    return want or ASR_NAME


def need_mb(base=None):
    """Free memory to ask for before loading the model in use."""
    return ASR_MODELS[asr_name(base)]['need_mb']


def upgrade_available(base=None):
    """True when the model in use is one `setup` no longer installs."""
    return asr_name(base) in RETIRED


def missing(base=None):
    """Files absent or not of the expected size, for the model in use."""
    base = base or models_dir()
    return _wrong_size(base, _required(asr_name(base)))


def remove(name, base=None):
    """Delete an installed speech model. Not the one in use."""
    base = base or models_dir()
    if name not in ASR_MODELS or name == asr_name(base):
        return False
    shutil.rmtree(base / name, ignore_errors=True)
    return True


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for buf in iter(lambda: f.read(1 << 20), b''):
            h.update(buf)
    return h.hexdigest()


def verify(base=None, name=None):
    """Files whose content does not match the pinned SHA-256 (reads
    everything: ~650 MB)."""
    base = base or models_dir()
    out = []
    for rel, (size, sha) in _required(name or asr_name(base)).items():
        p = base / rel
        if not p.is_file() or p.stat().st_size != size or sha256_of(p) != sha:
            out.append(rel)
    return out


def asr_paths(base=None):
    base = base or models_dir()
    d = base / asr_name(base)
    return {
        'encoder': str(d / 'encoder.int8.onnx'),
        'decoder': str(d / 'decoder.int8.onnx'),
        'joiner': str(d / 'joiner.int8.onnx'),
        'tokens': str(d / 'tokens.txt'),
    }


def vad_path(base=None):
    return str((base or models_dir()) / VAD_FILE)


FETCH_TRIES = 3
FETCH_PAUSE_S = 3.0


def _fetch(url, dest, log, *, size, sha256):
    """Download `url` to `dest`, verified against its pinned size and
    SHA-256. A network error (a refused or cut connection, an HTTP error of
    the host) is tried again, FETCH_TRIES times in all; a file that does
    not match its checksum is not."""
    for attempt in range(1, FETCH_TRIES + 1):
        try:
            return _fetch_once(url, dest, log, size=size, sha256=sha256)
        except OSError as e:     # URLError, HTTPError, timeouts, cut connections
            if attempt == FETCH_TRIES:
                raise
            log(f'\n  {dest.name}: {e}; trying again ({attempt + 1}/{FETCH_TRIES})...\n')
            time.sleep(FETCH_PAUSE_S)


def _fetch_once(url, dest, log, *, size, sha256):
    """Download `url` to `dest` through a `.part` file, verify size and
    SHA-256, and leave nothing behind on failure."""
    tmp = dest.with_suffix(dest.suffix + '.part')
    req = urllib.request.Request(url, headers={'User-Agent': 'voice-hold-engine'})
    try:
        h = hashlib.sha256()
        with urllib.request.urlopen(req, timeout=60) as resp, open(tmp, 'wb') as f:
            total = int(resp.headers.get('Content-Length') or 0)
            done = 0
            while True:
                buf = resp.read(1 << 20)
                if not buf:
                    break
                f.write(buf)
                h.update(buf)
                done += len(buf)
                if total:
                    log(f'\r  {dest.name}: {done * 100 // total:3d}% ({done >> 20} MB)')
            log('\n')
        if done != size or h.hexdigest() != sha256:
            raise RuntimeError(
                f'{dest.name}: download does not match the pinned checksum '
                f'(got {done} bytes, sha256 {h.hexdigest()[:12]}…; expected {size} bytes, '
                f'{sha256[:12]}…). The upstream file may have changed; please report it.')
        tmp.replace(dest)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def _safe_extract(archive, dest):
    with tarfile.open(archive, 'r:bz2') as tar:
        tar.extractall(dest, filter='data')


def setup(base=None, log=None, name=None):
    """Download what is missing for the speech model `name` (else the
    chosen one, else the default) and the VAD. A `name` given becomes the
    choice. Returns the list of files still missing."""
    base = base or models_dir()
    log = log or (lambda s: (sys.stderr.write(s), sys.stderr.flush()))
    base.mkdir(parents=True, exist_ok=True)
    target = name or chosen(base) or ASR_NAME
    if target not in OFFERED:
        target = ASR_NAME
    spec = ASR_MODELS[target]
    if any(rel.startswith(target) for rel in _wrong_size(base, _required(target))):
        unpacked = sum(size for size, _sha in spec['files'].values())
        log(f'Downloading {target} (~{spec["archive_size"] // 1_000_000} MB, '
            f'{unpacked // 1_000_000} MB once unpacked)...\n')
        with tempfile.TemporaryDirectory(dir=base) as tmp:
            archive = Path(tmp) / (target + '.tar.bz2')
            _fetch(RELEASES + archive.name, archive, log, size=spec['archive_size'], sha256=spec['archive_sha256'])
            log('  extracting...\n')
            _safe_extract(archive, Path(tmp))
            archive.unlink()
            extracted = Path(tmp) / target
            # Only the files we use: no sample WAVs, no fp32 weights.
            shutil.rmtree(extracted / 'test_wavs', ignore_errors=True)
            for p in extracted.glob('*.onnx'):
                if '.int8.' not in p.name:
                    p.unlink()
            bad = [rel for rel in verify(Path(tmp), target) if rel.startswith(target)]
            if bad:
                raise RuntimeError(f'extracted files do not match the pinned checksums: {", ".join(bad)}')
            dest = base / target
            if dest.exists():
                shutil.rmtree(dest)
            extracted.rename(dest)
    if name:
        choose(target, base)
    # A retired model is 650 MB nobody reads any more.
    if target in installed(base):
        for old in RETIRED:
            shutil.rmtree(base / old, ignore_errors=True)
    if _wrong_size(base, {VAD_FILE: (VAD_SIZE, VAD_SHA256)}):
        log(f'Downloading {VAD_FILE}...\n')
        _fetch(RELEASES + VAD_FILE, base / VAD_FILE, log, size=VAD_SIZE, sha256=VAD_SHA256)
    return missing(base)


# -- leftovers ------------------------------------------------------------

def remove_old_voices(base=None):
    """The engine spoke answers aloud until 0.6: delete the Piper voices an
    older `setup --tts` left in the models folder (about 65 MB each).
    Returns the names removed."""
    base = base or models_dir()
    gone = []
    for d in sorted(base.glob('vits-piper-*')) if base.is_dir() else []:
        if d.is_dir():
            shutil.rmtree(d, ignore_errors=True)
            gone.append(d.name)
    return gone


# -- wake word -----------------------------------------------------------------
# The small streaming French recogniser behind the wake word (wakeword.py):
# Kroko fr 2025-08-06, a zipformer transducer from Banafo's community models
# (CC-BY-SA-4.0), in the `asr-models` release of sherpa-onnx. Installed by
# `setup --wake`. Pins: GitHub asset digest, checked against a download on
# 2026-11-23 (wake-word bench, ticket #16).
WAKE_NAME = 'sherpa-onnx-streaming-zipformer-fr-kroko-2025-08-06'
WAKE_MODEL = {
    'archive_size': 57_220_361,
    'archive_sha256': 'e6ffd3dc43725cd6c8137b05c739f15607d0df946b9b90eb141e10059efca024',
    'files': {
        'encoder.onnx': (70_092_599, 'e02facae1daf6f1f13da67ea3ace7c722516d0868d1768d78c0580bc22cc0c5b'),
        'decoder.onnx': (617_488, '6aed547570e3ab5afc05429a017cedd3a056c16df3baa5703f02461cefa25bac'),
        'joiner.onnx': (336_817, 'a51eec759bcdcaae2614686fa2a8b57417b2d420dd55a5a5558b388d35a9b2b6'),
        'tokens.txt': (5_415, 'fedfb9c844bfb2bf14171f8184863e3d617b815a8667bdd9fc9a3149fde73298'),
    },
}


def _wake_required():
    return {f'{WAKE_NAME}/{f}': v for f, v in WAKE_MODEL['files'].items()}


def wake_missing(base=None):
    """Wake word model files absent or not of the pinned size."""
    return _wrong_size(base or models_dir(), _wake_required())


def wake_verify(base=None):
    """Wake word model files whose SHA-256 does not match the pin."""
    base = base or models_dir()
    return [rel for rel, (size, sha) in _wake_required().items()
            if not (base / rel).is_file() or (base / rel).stat().st_size != size or sha256_of(base / rel) != sha]


def setup_wake(base=None, log=None):
    """Download and unpack the wake word model (~55 MB, 68 MB unpacked).
    Returns the list of files still missing."""
    base = base or models_dir()
    log = log or (lambda s: (sys.stderr.write(s), sys.stderr.flush()))
    if not wake_missing(base):
        return []
    base.mkdir(parents=True, exist_ok=True)
    log(f'Downloading the wake word model {WAKE_NAME} (~{WAKE_MODEL["archive_size"] >> 20} MB)...\n')
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        archive = Path(tmp) / (WAKE_NAME + '.tar.bz2')
        _fetch(RELEASES + archive.name, archive, log,
               size=WAKE_MODEL['archive_size'], sha256=WAKE_MODEL['archive_sha256'])
        log('  extracting...\n')
        _safe_extract(archive, Path(tmp))
        archive.unlink()
        extracted = Path(tmp) / WAKE_NAME
        shutil.rmtree(extracted / 'test_wavs', ignore_errors=True)
        bad = wake_verify(Path(tmp))
        if bad:
            raise RuntimeError(f'extracted files do not match the pinned checksums: {", ".join(bad)}')
        target = base / WAKE_NAME
        if target.exists():
            shutil.rmtree(target)
        extracted.rename(target)
    return wake_missing(base)
