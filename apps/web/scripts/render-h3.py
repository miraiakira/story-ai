import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import traceback


FPS = 24
WINDOW_SECONDS = 5
REFERENCE_SIZE = 512
FFMPEG = ('ffmpeg', '-nostdin', '-y', '-loglevel', 'error')


class Cancelled(Exception):
    pass


def check_cancel(job):
    if (job / 'cancel').exists():
        raise Cancelled


def update(job, status, **details):
    temporary = job / 'state.tmp'
    temporary.write_text(json.dumps({'id': job.name, 'status': status,
                                     'pid': os.getpid(), **details}), encoding='utf-8')
    temporary.replace(job / 'state.json')


def reference_is_readable(path):
    from PIL import Image

    try:
        with Image.open(path) as image:
            if max(image.size) > 4 * min(image.size):
                return False
            image.verify()
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return False
    return True


def segment_command(root, inputs, start, seconds, frame, output, reference=None):
    engine = root / 'engine'
    models = root / 'models' / 'models'
    adapter = root / 'models' / 'taomate-fast.safetensors'
    fast = adapter.is_file()
    frames = seconds * FPS
    width = inputs.get('width', 832)
    height = inputs.get('height', 480)
    # H3 requires multiples of 32. The final mux crops the extra rows.
    render_height = ((height + 31) // 32) * 32
    instruction = (
        f'Render only seconds {start}–{start + seconds} of this scene. '
        'Use the rest of the scene as context. Show only the actions and lines '
        'that belong to this interval, in order. Keep each character’s face, hair, '
        'costume and props consistent with their earlier appearance and the script.'
    )
    if start > 0:
        instruction += ' Continue from the incoming frame without repeating earlier actions or dialogue.'
    if reference is not None:
        picture = 2 if frame is not None else 1
        instruction += (
            f' Use <Picture {picture}> as the character appearance reference. Match the '
            'faces and hairstyles of the corresponding characters whenever they appear. '
            'Follow the script for who appears and how they are staged.'
        )
    prompt = f'{instruction}\n\n{inputs["prompt"]}'

    argv = [
        sys.executable, '-u', str(root / 'phosphene' / 'scripts' / 'h3_small' / 'run.py'),
        '--engine', str(engine),
        '--encoder-dir', str(models / 'h3-small-pack' / 'text-encoder-q4'), '--',
        str(engine / 'scripts' / 'generate_staged.py'), prompt,
        '--dit', str(models / 'h3-dit-q6'),
        '--compact-root', str(models / 'ddalcu-q8'),
        '--text-config', str(models / 'upstream-meta' / 'FL2VA' / 'text_encoder' / 'config.json'),
        '--width', str(width), '--height', str(render_height), '--frames', str(frames),
        '--chain-total-frames', str(frames),
        '--low-memory', 'auto', '--memory-gb', '18', '--wired-gb', '14',
        '--seed', str(secrets.randbelow(2**31)), '--steps', '4' if fast else '9',
        '--output', str(output),
        '--metrics', str(output.with_suffix('.json')),
    ]
    if frame is not None:
        argv += ['--first-frame', str(frame)]
    if reference is not None:
        argv += ['--reference', str(reference), '--reference-size', str(REFERENCE_SIZE)]
    if fast:
        argv += ['--sigma-subset', '50:0,16,33,49', '--lora', f'{adapter}:1.0']
    return argv


def terminate(renderer):
    try:
        os.killpg(renderer.pid, signal.SIGTERM)
        renderer.wait(timeout=8)
    except ProcessLookupError:
        pass
    except subprocess.TimeoutExpired:
        try:
            os.killpg(renderer.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        renderer.wait()


def run_process(root, job, lock, argv, on_line=None):
    check_cancel(job)
    log = job / 'render.log'
    with log.open('ab') as output, log.open('r', encoding='utf-8', errors='replace') as lines:
        lines.seek(0, os.SEEK_END)
        renderer = subprocess.Popen(argv, cwd=root / 'engine', stdout=output,
                                    stderr=subprocess.STDOUT, start_new_session=True,
                                    pass_fds=(lock.fileno(),))
        try:
            while renderer.poll() is None:
                check_cancel(job)
                if on_line is not None:
                    for line in lines:
                        on_line(line)
                time.sleep(0.5)
            check_cancel(job)
        finally:
            if renderer.poll() is None:
                terminate(renderer)
        return renderer.returncode


def mux_command(inputs, segments, output):
    width = inputs.get('width', 832)
    height = inputs.get('height', 480)
    argv = list(FFMPEG)
    filters = []
    labels = []
    for index, (segment, seconds) in enumerate(segments):
        argv.extend(['-i', str(segment)])
        filters.extend([
            f'[{index}:v]trim=end_frame={seconds * FPS},setpts=PTS-STARTPTS,'
            f'crop={width}:{height},setsar=1[v{index}]',
            f'[{index}:a]asetpts=N/SR/TB,apad=whole_dur={seconds},'
            f'atrim=duration={seconds}[a{index}]',
        ])
        labels.append(f'[v{index}][a{index}]')
    filters.append(f'{"".join(labels)}concat=n={len(segments)}:v=1:a=1[video][audio]')
    argv.extend([
        '-filter_complex', ';'.join(filters), '-map', '[video]', '-map', '[audio]',
        '-r', str(FPS), '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
        '-movflags', '+faststart', str(output),
    ])
    return argv


def render(root, job, inputs, lock, temporary):
    starts = range(0, inputs['duration'], WINDOW_SECONDS)
    first_frame = job / inputs['frame'] if inputs.get('frame') else None
    reference = job / inputs['reference'] if inputs.get('reference') else None
    if reference is not None and not reference_is_readable(reference):
        if reference != first_frame:
            update(job, 'failed', reason='reference')
            return
        (job / 'render.log').write_text(
            'The opening frame is outside H3’s supported character reference format.\n',
            encoding='utf-8',
        )
        reference = None
    segments = []
    for index, start in enumerate(starts):
        seconds = min(WINDOW_SECONDS, inputs['duration'] - start)
        segment = temporary / f'segment-{index + 1}.mp4'
        update(job, 'running', progress=2 + 94 * index // len(starts))

        def report(line):
            if match := re.match(r'step (\d+)/(\d+):', line):
                portion = 0.15 + 0.65 * int(match[1]) / int(match[2])
                update(job, 'running', progress=2 + int(94 * (index + portion) / len(starts)))

        segment_reference = reference if reference != first_frame else None
        argv = segment_command(root, inputs, start, seconds, first_frame, segment, segment_reference)
        result = run_process(root, job, lock, argv, report)
        if result in (76, 77):
            metrics = json.loads(segment.with_suffix('.json').read_text(encoding='utf-8'))
            admission = metrics['memory_plan']['admission']
            update(job, 'failed', reason='memory', need=admission['need_gib'],
                   available=admission['free_now_gib'])
            return
        if result != 0 or not segment.is_file() or segment.stat().st_size == 0:
            log = (job / 'render.log').read_text(encoding='utf-8', errors='replace').lower()
            update(job, 'failed', reason='memory' if 'out of memory' in log else 'render')
            return
        segments.append((segment, seconds))

        if index + 1 < len(starts):
            first_frame = temporary / f'last-frame-{index + 1}.png'
            last_frame = seconds * FPS - 1
            extract = [
                *FFMPEG, '-i', str(segment), '-vf', rf'select=eq(n\,{last_frame})',
                '-frames:v', '1', '-update', '1', str(first_frame),
            ]
            if run_process(root, job, lock, extract) != 0 or not first_frame.is_file():
                raise RuntimeError(f'Could not extract the last frame of segment {index + 1}')

    output = temporary / 'final.mp4'
    update(job, 'running', progress=97)
    if run_process(root, job, lock, mux_command(inputs, segments, output)) != 0:
        raise RuntimeError('Could not assemble the video and audio segments')
    check_cancel(job)
    output.replace(job / 'video.mp4')
    update(job, 'succeeded', progress=100)


def run(root, job):
    update(job, 'queued')
    try:
        inputs = json.loads((job / 'input.json').read_text(encoding='utf-8'))
        with (root / 'render.lock').open('a') as lock:
            while True:
                check_cancel(job)
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    time.sleep(1)
            check_cancel(job)
            with TemporaryDirectory(prefix='segments-', dir=job) as temporary:
                render(root, job, inputs, lock, Path(temporary))
    except Cancelled:
        update(job, 'cancelled')
    except Exception:
        traceback.print_exc()
        update(job, 'failed', reason='render')
    finally:
        for name in ('input.json', 'first-frame.png', 'first-frame.jpg', 'first-frame.webp',
                     'character-reference.png', 'character-reference.jpg', 'character-reference.webp'):
            (job / name).unlink(missing_ok=True)


if __name__ == '__main__':
    run(Path(sys.argv[1]), Path(sys.argv[2]))
