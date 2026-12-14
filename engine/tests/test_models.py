"""models: size/checksum pins, clean-up on failed downloads, setup on a tiny
fake archive served from memory."""
import hashlib
import io
import tarfile

import pytest

from voice_hold_engine import models


OLD = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8'
LIGHT = 'sherpa-onnx-nemo-fast-conformer-transducer-en-de-es-fr-14288-int8'


def _sha(data):
    return hashlib.sha256(data).hexdigest()


@pytest.fixture(autouse=True)
def no_pause(monkeypatch):
    monkeypatch.setattr(models, 'FETCH_PAUSE_S', 0)


@pytest.fixture
def pinned(monkeypatch, tmp_path):
    """Pin REQUIRED/archive constants to a small fake model set and serve
    the archive and the VAD from memory. Returns (base, served)."""
    files = {
        'encoder.int8.onnx': b'E' * 1000,
        'decoder.int8.onnx': b'D' * 200,
        'joiner.int8.onnx': b'J' * 100,
        'tokens.txt': b'<blk>\na\nb\n',
        'encoder.onnx': b'F' * 5000,          # fp32 bulk: must be dropped
    }
    def packed(name):
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode='w:bz2') as tar:
            for fname, data in files.items():
                ti = tarfile.TarInfo(f'{name}/{fname}')
                ti.size = len(data)
                tar.addfile(ti, io.BytesIO(data))
            ti = tarfile.TarInfo(f'{name}/test_wavs/en.wav')
            ti.size = 4
            tar.addfile(ti, io.BytesIO(b'RIFF'))
        return buf.getvalue()

    archives = {name: packed(name) for name in (models.ASR_NAME, LIGHT)}
    archive = archives[models.ASR_NAME]
    vad = b'V' * 300
    served = {models.RELEASES + name + '.tar.bz2': data for name, data in archives.items()}
    served[models.RELEASES + models.VAD_FILE] = vad

    monkeypatch.setattr(models, 'VAD_SIZE', len(vad))
    monkeypatch.setattr(models, 'VAD_SHA256', _sha(vad))
    spec = lambda name, alias, need: {
        'alias': alias, 'need_mb': need,
        'archive_size': len(archives.get(name, archive)), 'archive_sha256': _sha(archives.get(name, archive)),
        'files': {n: (len(files[n]), _sha(files[n]))
                  for n in ('encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt')},
    }
    monkeypatch.setattr(models, 'ASR_MODELS', {
        models.ASR_NAME: spec(models.ASR_NAME, 'ultra', 1200),
        OLD: spec(OLD, 'v3', 1200),
        LIGHT: spec(LIGHT, 'light', 600),
    })

    class Resp(io.BytesIO):
        headers = {'Content-Length': '0'}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            self.close()

    def urlopen(req, timeout=None):
        url = req.full_url
        if url not in served:
            raise OSError(f'404 {url}')
        return Resp(served[url])

    monkeypatch.setattr(models.urllib.request, 'urlopen', urlopen)
    base = tmp_path / 'models'
    return base, served


def test_setup_installs_verifies_and_prunes(pinned):
    base, _ = pinned
    log = []
    assert models.setup(base, log.append) == []
    assert models.missing(base) == []
    assert models.verify(base) == []
    d = base / models.ASR_NAME
    assert sorted(p.name for p in d.iterdir()) == ['decoder.int8.onnx', 'encoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt']
    assert not (d / 'test_wavs').exists()
    assert not list(base.glob('**/*.part'))
    assert not list(base.glob('tmp*')), 'temporary directory removed'


def test_missing_checks_exact_size(pinned):
    base, _ = pinned
    models.setup(base, lambda s: None)
    (base / models.VAD_FILE).write_bytes(b'V' * 301)
    assert models.missing(base) == [models.VAD_FILE]


def test_verify_detects_tampering(pinned):
    base, _ = pinned
    models.setup(base, lambda s: None)
    (base / models.ASR_NAME / 'tokens.txt').write_bytes(b'<blk>\nx\nb\n')   # same size
    assert models.missing(base) == []
    assert models.verify(base) == [f'{models.ASR_NAME}/tokens.txt']


def test_checksum_mismatch_leaves_nothing_behind(pinned, monkeypatch):
    base, served = pinned
    served[models.RELEASES + models.VAD_FILE] = b'W' * 300        # right size, wrong content
    monkeypatch.setitem(models.ASR_MODELS[models.ASR_NAME], 'archive_sha256', 'x' * 64)   # archive refused too
    with pytest.raises(RuntimeError, match='pinned checksum'):
        models.setup(base, lambda s: None)
    assert not list(base.glob('**/*.part'))
    assert not (base / models.ASR_NAME).exists()
    assert not list(base.glob('tmp*'))


def test_interrupted_download_removes_part(pinned, monkeypatch):
    base, _ = pinned
    base.mkdir()

    def broken(req, timeout=None):
        class R:
            headers = {}

            def __enter__(self):
                return self

            def __exit__(self, *a):
                pass

            def read(self, n):
                raise ConnectionResetError('reset')
        return R()
    monkeypatch.setattr(models.urllib.request, 'urlopen', broken)
    with pytest.raises(ConnectionResetError):
        models._fetch('http://x/' + models.VAD_FILE, base / models.VAD_FILE, lambda s: None, size=300, sha256='0' * 64)
    assert list(base.iterdir()) == []


def test_network_error_is_tried_again(pinned, monkeypatch):
    base, served = pinned
    base.mkdir()
    good = models.urllib.request.urlopen
    calls, said = [], []

    def flaky(req, timeout=None):
        calls.append(req.full_url)
        if len(calls) == 1:
            raise models.urllib.error.HTTPError(req.full_url, 618, 'jwt:expired', {}, None)
        return good(req, timeout)
    monkeypatch.setattr(models.urllib.request, 'urlopen', flaky)
    url = models.RELEASES + models.VAD_FILE
    models._fetch(url, base / models.VAD_FILE, said.append, size=models.VAD_SIZE, sha256=models.VAD_SHA256)
    assert len(calls) == 2
    assert (base / models.VAD_FILE).read_bytes() == served[url]
    assert any('trying again (2/3)' in s for s in said)


def test_network_error_gives_up_after_three_tries(pinned, monkeypatch):
    base, _ = pinned
    base.mkdir()
    calls = []

    def down(req, timeout=None):
        calls.append(1)
        raise models.urllib.error.URLError('unreachable')
    monkeypatch.setattr(models.urllib.request, 'urlopen', down)
    with pytest.raises(models.urllib.error.URLError):
        models._fetch('http://x/' + models.VAD_FILE, base / models.VAD_FILE, lambda s: None, size=300, sha256='0' * 64)
    assert len(calls) == models.FETCH_TRIES == 3
    assert list(base.iterdir()) == []


def test_checksum_mismatch_is_not_tried_again(pinned, monkeypatch):
    base, _ = pinned
    base.mkdir()
    good = models.urllib.request.urlopen
    calls = []

    def counted(req, timeout=None):
        calls.append(1)
        return good(req, timeout)
    monkeypatch.setattr(models.urllib.request, 'urlopen', counted)
    with pytest.raises(RuntimeError, match='pinned checksum'):
        models._fetch(models.RELEASES + models.VAD_FILE, base / models.VAD_FILE, lambda s: None,
                      size=models.VAD_SIZE, sha256='0' * 64)
    assert len(calls) == 1
    assert list(base.iterdir()) == []


def test_older_model_keeps_working_until_setup(pinned):
    base, _ = pinned
    assert models.setup(base, lambda s: None) == []
    (base / models.ASR_NAME).rename(base / OLD)          # an install from before the change
    assert models.asr_name(base) == OLD and models.missing(base) == []
    assert models.upgrade_available(base)
    assert OLD in models.asr_paths(base)['encoder']
    assert models.setup(base, lambda s: None) == []       # setup fetches the current one...
    assert models.asr_name(base) == models.ASR_NAME and not models.upgrade_available(base)
    assert not (base / OLD).exists()                      # ...and drops the old weights


def test_a_light_model_can_be_chosen_instead_of_the_default(pinned):
    base, _ = pinned
    assert models.setup(base, lambda s: None, LIGHT) == []
    assert models.chosen(base) == LIGHT and models.asr_name(base) == LIGHT
    assert models.installed(base) == [LIGHT], 'the default was never downloaded'
    assert LIGHT in models.asr_paths(base)['encoder']
    assert models.need_mb(base) == 600
    assert models.setup(base, lambda s: None) == [], 'setup alone keeps the choice'
    assert models.installed(base) == [LIGHT]


def test_switching_model_keeps_the_other_until_removed(pinned):
    base, _ = pinned
    assert models.setup(base, lambda s: None) == []
    assert models.chosen(base) == '' and models.asr_name(base) == models.ASR_NAME
    assert models.setup(base, lambda s: None, LIGHT) == []
    assert models.asr_name(base) == LIGHT
    assert set(models.installed(base)) == {models.ASR_NAME, LIGHT}
    assert not models.remove(LIGHT, base), 'the model in use stays'
    assert models.remove(models.ASR_NAME, base)
    assert models.installed(base) == [LIGHT]


def test_a_choice_that_is_not_installed_does_not_break_what_works(pinned):
    base, _ = pinned
    assert models.setup(base, lambda s: None) == []
    models.choose(LIGHT, base)                       # chosen, not downloaded yet
    assert models.asr_name(base) == models.ASR_NAME and models.missing(base) == []
    (base / models.CHOICE_FILE).write_text('no-such-model\n')
    assert models.chosen(base) == '' and models.asr_name(base) == models.ASR_NAME


def test_names_and_aliases_resolve():
    assert models.resolve('ultra') == models.ASR_NAME
    assert models.resolve('light').endswith('en-de-es-fr-14288-int8')
    assert models.resolve('light-10').endswith('20k-int8')
    assert models.resolve(models.ASR_NAME) == models.ASR_NAME
    assert models.resolve('whisper') is None
    assert models.ASR_NAME in models.OFFERED and OLD in models.RETIRED and OLD not in models.OFFERED


def test_real_pins_are_well_formed():
    assert len(models.VAD_SHA256) == 64
    assert models.ASR_NAME.endswith('ultra-int8')
    for name, spec in models.ASR_MODELS.items():
        assert len(spec['archive_sha256']) == 64 and spec['archive_size'] > 100_000_000, name
        assert spec['alias'] and spec['need_mb'] >= 500, name
        assert set(spec['files']) == {'encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'}
        for f, (size, sha) in spec['files'].items():
            assert size > 0 and len(sha) == 64, f


def test_remove_old_voices_deletes_only_the_piper_folders(tmp_path):
    from voice_hold_engine import models
    (tmp_path / 'vits-piper-fr_FR-siwis-medium').mkdir()
    (tmp_path / 'vits-piper-fr_FR-siwis-medium' / 'x.onnx').write_bytes(b'x')
    (tmp_path / 'sherpa-onnx-something').mkdir()
    assert models.remove_old_voices(tmp_path) == ['vits-piper-fr_FR-siwis-medium']
    assert not (tmp_path / 'vits-piper-fr_FR-siwis-medium').exists()
    assert (tmp_path / 'sherpa-onnx-something').is_dir()
    assert models.remove_old_voices(tmp_path / 'absent') == []
