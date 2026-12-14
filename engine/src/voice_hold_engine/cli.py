"""Command line: `voice-hold-engine [serve|setup [--model NAME|--commands|--wake]|models|status [--verify]|transcribe FILE|interpret TEXT|apps|commands-serve|install-service|uninstall [--models]]`."""
import argparse
import asyncio
import os
import shutil
import sys
from pathlib import Path

from . import BUS_NAME, __version__, models
from .commands import BUS_NAME as COMMANDS_BUS_NAME

SERVICE_FILE = f'{BUS_NAME}.service'
COMMANDS_SERVICE_FILE = f'{COMMANDS_BUS_NAME}.service'


def service_dir():
    data = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local' / 'share'))
    return data / 'dbus-1' / 'services'


def service_exec():
    """The interpreter running `setup`, not whichever voice-hold-engine is
    first in PATH: with pipx or uv that is the venv's python, and
    `pipx reinstall` keeps the same path. Never resolve() it: a venv's
    python is a symlink to the system interpreter, which cannot import us."""
    return f'{launcher()} -m voice_hold_engine serve'


def launcher():
    """How to start this install's Python from a D-Bus service file. The
    extension's Installation page unpacks the engine beside the system
    Python and runs it through PYTHONPATH: a service file written from such
    a run must carry it, or the service could not import us."""
    path = os.environ.get('PYTHONPATH', '')
    if path and all(c not in path for c in ' \t\n"\'\\'):
        return f'/usr/bin/env PYTHONPATH={path} {sys.executable}'
    return sys.executable


def install_service(log=print):
    d = service_dir()
    d.mkdir(parents=True, exist_ok=True)
    path = d / SERVICE_FILE
    path.write_text(f'[D-BUS Service]\nName={BUS_NAME}\nExec={service_exec()}\n')
    log(f'D-Bus service installed: {path}')
    return path


def install_commands_service(log=print):
    """The helper behind the optional voice commands: its own bus name, so
    it starts only when the commands are used."""
    d = service_dir()
    d.mkdir(parents=True, exist_ok=True)
    path = d / COMMANDS_SERVICE_FILE
    path.write_text(f'[D-BUS Service]\nName={COMMANDS_BUS_NAME}\n'
                    f'Exec={launcher()} -m voice_hold_engine commands-serve\n')
    log(f'D-Bus service installed: {path}')
    return path


def cmd_setup(args):
    log = lambda s: (sys.stderr.write(s), sys.stderr.flush())
    base = models.models_dir()
    print(f'Models directory: {base}')
    if getattr(args, 'wake', False):
        # `setup --wake`: only the wake word model, for an install that already works.
        miss = models.setup_wake(base, log)
        if miss:
            print('Still missing: ' + ', '.join(miss), file=sys.stderr)
            return 1
        print('Wake word model ready. Switch the wake word on in the Voice Hold preferences.')
        return 0
    if args.commands:
        # `setup --commands`: the local LLM (llama.cpp and its model) and
        # the helper's D-Bus service, for an install that already works.
        from . import llamacpp
        print(f'LLM directory: {llamacpp.llm_dir()}')
        miss = llamacpp.setup(log=log)
        if miss:
            print('Still missing: ' + ', '.join(miss), file=sys.stderr)
            return 1
        install_commands_service()
        print('Voice commands ready. Switch them on in the Voice Hold preferences.')
        return 0
    name = None
    if getattr(args, 'model', None):
        name = models.resolve(args.model)
        if name not in models.OFFERED:
            print(f'Unknown speech model: {args.model}. Choose one of: '
                  + ', '.join(models.ASR_MODELS[n]['alias'] for n in models.OFFERED), file=sys.stderr)
            return 2
    miss = models.setup(base, log, name)
    if miss:
        print('Still missing: ' + ', '.join(miss), file=sys.stderr)
        return 1
    print(f'Models ready. Speech model: {models.asr_name(base)}')
    for name in models.remove_old_voices(base):
        print(f'Removed {name}: the engine no longer speaks.')
    install_service()
    install_commands_service()
    print('Done. Enable the Voice Hold extension and hold Ctrl+Space in a text field.')
    return 0


def cmd_status(args):
    base = models.models_dir()
    miss = models.missing(base)
    print(f'voice-hold-engine {__version__}')
    print(f'models: {base} ({"ready" if not miss else "missing: " + ", ".join(miss)})')
    print(f'speech model: {models.asr_name(base)}'
          f'{" (chosen)" if models.chosen(base) == models.asr_name(base) else ""}')
    if args.verify and not miss:
        bad = models.verify(base)
        print(f'checksums: {"all match" if not bad else "MISMATCH: " + ", ".join(bad)}')
        miss = miss or bad
    svc = service_dir() / SERVICE_FILE
    print(f'D-Bus service file: {svc} ({"present" if svc.exists() else "absent"})')
    print(f'pw-record: {shutil.which("pw-record") or "NOT FOUND"}')
    wake_miss = models.wake_missing(base)
    wake_state = 'ready' if not wake_miss else 'not installed (voice-hold-engine setup --wake)'
    if args.verify and not wake_miss:
        bad = models.wake_verify(base)
        wake_state = 'ready, checksums match' if not bad else 'CHECKSUM MISMATCH: ' + ', '.join(bad)
    print(f'wake word: {models.WAKE_NAME} {wake_state}')
    from . import llamacpp
    from .commands import jobs
    lm = llamacpp.missing()
    term = jobs.find_terminal()
    print(f'voice commands: LLM {llamacpp.MODEL_NAME} '
          f'{"ready" if not lm else "not installed (voice-hold-engine setup --commands)"}'
          f'{", server running" if llamacpp.healthy(0.3) else ""}; '
          f'terminal: {term[0] if term else "NOT FOUND"}')
    if models.upgrade_available(base) and not miss:
        print(f'this speech model is no longer maintained; the current one ({models.ASR_NAME}): voice-hold-engine setup')
    return 0 if not miss and svc.exists() else 1


def cmd_models(args):
    """The speech models: which are installed, which one is used."""
    base = models.models_dir()
    there = models.installed(base)
    used = models.asr_name(base)
    for name in models.OFFERED + tuple(n for n in models.RETIRED if n in there):
        spec = models.ASR_MODELS[name]
        state = 'in use' if name == used and name in there else 'installed' if name in there else 'not installed'
        print(f"{spec['alias']:9} {spec['archive_size'] // 1_000_000:4d} MB download, "
              f"~{spec['need_mb']} MB of memory  {state:13} {name}")
    if getattr(args, 'remove', None):
        name = models.resolve(args.remove)
        if not name or name not in there:
            print(f'Not installed: {args.remove}', file=sys.stderr)
            return 2
        if not models.remove(name, base):
            print(f'{args.remove} is the model in use: choose another one first (setup --model NAME).', file=sys.stderr)
            return 2
        print(f'Removed {name}')
    return 0


def cmd_interpret(args):
    import json
    from .commands.interpreter import Interpreter
    it = Interpreter(use_llm=not args.no_llm)
    if it.use_llm:
        from . import llamacpp
        llamacpp.ensure()
    print(json.dumps(it.interpret(' '.join(args.text)), ensure_ascii=False, indent=1))
    return 0


def cmd_apps(args):
    from .commands.apps import list_apps
    for a in list_apps(force=True):
        print(f"{a['id']:40} {a['name']}" + (f"  ({a['name_fr']})" if a['name_fr'] else ''))
    return 0


def cmd_commands_serve(args):
    from .commands.service import serve
    try:
        asyncio.run(serve())
    except KeyboardInterrupt:
        pass
    return 0


def cmd_transcribe(args):
    from .asr import Recognizer
    from .audio import FileSource
    rec = Recognizer()
    audio = FileSource.read(args.file)
    rec.load()
    print(f'[loaded in {rec.load_seconds:.1f}s]', file=sys.stderr)
    import time
    t0 = time.perf_counter()
    print(rec.transcribe(audio))
    dur = len(audio) / 16000
    print(f'[{dur:.1f}s audio decoded in {time.perf_counter() - t0:.2f}s]', file=sys.stderr)
    return 0


def cmd_serve(args):
    from .service import serve
    try:
        asyncio.run(serve())
    except KeyboardInterrupt:
        pass
    return 0


def cmd_uninstall(args):
    from . import llamacpp
    llamacpp.stop()
    for name in (SERVICE_FILE, COMMANDS_SERVICE_FILE):
        svc = service_dir() / name
        if svc.exists():
            svc.unlink()
            print(f'Removed {svc}')
    if args.models:
        for base in (models.models_dir(), llamacpp.llm_dir()):
            if base.exists():
                shutil.rmtree(base)
                print(f'Removed {base}')
    print('Now run: pipx uninstall voice-hold-engine  (or: uv tool uninstall voice-hold-engine)')
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(prog='voice-hold-engine', description=__doc__)
    p.add_argument('--version', action='version', version=__version__)
    sub = p.add_subparsers(dest='cmd')
    sub.add_parser('serve', help='run the D-Bus service (default)').set_defaults(fn=cmd_serve)
    se = sub.add_parser('setup', help='download the models and install the D-Bus service')
    se.add_argument('--commands', action='store_true', help='download the local LLM for the voice commands (llama.cpp, ~1.3 GB)')
    se.add_argument('--wake', action='store_true', help='download the wake word model (Kroko fr, ~55 MB)')
    se.add_argument('--model', metavar='NAME', help='the speech model to install and use: ultra (default, 25 European '
                    'languages, ~465 MB), light (English, German, Spanish, French, ~105 MB) or light-10 (those and '
                    'Belarusian, Croatian, Italian, Polish, Russian, Ukrainian, ~105 MB)')
    se.set_defaults(fn=cmd_setup)
    mo = sub.add_parser('models', help='list the speech models (installed, in use)')
    mo.add_argument('--remove', metavar='NAME', help='delete an installed model that is not the one in use')
    mo.set_defaults(fn=cmd_models)
    st = sub.add_parser('status', help='check models and service')
    st.add_argument('--verify', action='store_true', help='also check the SHA-256 of every model file')
    st.set_defaults(fn=cmd_status)
    sub.add_parser('install-service', help='(re)write the D-Bus service files').set_defaults(
        fn=lambda a: (install_service(), install_commands_service(), 0)[2])
    sub.add_parser('commands-serve', help='run the voice-command D-Bus service').set_defaults(fn=cmd_commands_serve)
    i = sub.add_parser('interpret', help='print what a spoken command would do, without doing it')
    i.add_argument('--no-llm', action='store_true')
    i.add_argument('text', nargs='+')
    i.set_defaults(fn=cmd_interpret)
    sub.add_parser('apps', help='list the applications the voice commands know').set_defaults(fn=cmd_apps)
    t = sub.add_parser('transcribe', help='transcribe a WAV file (debug)')
    t.add_argument('file')
    t.set_defaults(fn=cmd_transcribe)
    u = sub.add_parser('uninstall', help='remove the D-Bus service files (and models with --models)')
    u.add_argument('--models', action='store_true')
    u.set_defaults(fn=cmd_uninstall)
    args = p.parse_args(argv)
    fn = getattr(args, 'fn', cmd_serve)
    return fn(args)


if __name__ == '__main__':
    sys.exit(main())
