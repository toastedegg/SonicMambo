"""Make a small velocity and timing profile from drummer 7, session 2, take 27.
Input is the original Groove MIDI Dataset archive. See BACKING_TRACKS.md for attribution.
"""
import hashlib
import io
import json
import sys
import zipfile
from statistics import median

import mido

from measure import CHECKSUM


def performance(archive):
    with open(archive, 'rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != CHECKSUM:
            raise ValueError('Use groove-v1.0.0-midionly.zip')
    with zipfile.ZipFile(archive) as z:
        file = 'groove/drummer7/session2/27_rock_75_beat_4-4.mid'
        midi = mido.MidiFile(file=io.BytesIO(z.read(file)))
    beats = []
    for track in midi.tracks:
        tick = 0
        for msg in track:
            tick += msg.time
            if msg.type == 'note_on' and msg.velocity:
                beats.append((tick / midi.ticks_per_beat, msg.note, msg.velocity))

    profile = []
    for bar in [1, 9, 4, 12, 6, 10, 2, 13]:
        grid = [(round(t * 4) % 16, key, v, t - round(t * 4) / 4)
                for t, key, v in beats if round(t * 4) // 16 == bar]
        center = median(error for _, _, _, error in grid)
        lanes = {}
        for name, keys in [('hat', (42, 22, 46, 26)), ('snare', (38, 40))]:
            lane = [None] * 16
            for slot, key, v, error in grid:
                if key in keys and (lane[slot] is None or lane[slot][0] < v):
                    lane[slot] = [v, round(1000 * (error - center))]
            lanes[name] = lane
        profile.append(lanes)
    return profile


if __name__ == '__main__':
    print('[\n  ' + ',\n  '.join(json.dumps(bar) for bar in performance(sys.argv[1])) + '\n]')
