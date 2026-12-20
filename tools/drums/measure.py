"""Measure eighth-note accents and placement in Google's Groove MIDI Dataset.

Use Python 3.11+, mido 1.3.3 and the original groove-v1.0.0-midionly.zip.
Prints robust statistics only. No MIDI files enter the application.
"""
import argparse
import csv
import hashlib
import io
from statistics import median
import zipfile

import mido

CHECKSUM = "651cbc524ffb891be1a3e46d89dc82a1cecb09a57c748c7b45b844c4841dcc1e"
VOICES = {"kick": {36}, "snare": {38, 40}, "hats": {42, 22, 46, 26}}


def measure(archive):
    with open(archive, "rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != CHECKSUM:
            raise ValueError("Unexpected MIDI archive revision")
    values = {name: [[] for _ in range(8)] for name in VOICES}
    count = 0
    with zipfile.ZipFile(archive) as z:
        rows = csv.DictReader(io.StringIO(z.read("groove/info.csv").decode()))
        for row in rows:
            if (row["style"] != "rock" or row["time_signature"] != "4-4"
                    or row["beat_type"] != "beat" or not 65 <= int(row["bpm"]) <= 130):
                continue
            midi = mido.MidiFile(file=io.BytesIO(z.read("groove/" + row["midi_filename"])))
            count += 1
            for track in midi.tracks:
                tick = 0
                for event in track:
                    tick += event.time
                    if event.type != "note_on" or not event.velocity:
                        continue
                    beat = tick / midi.ticks_per_beat
                    eighth = round(beat * 2)
                    error = beat - eighth / 2
                    if abs(error) > 0.08:
                        continue
                    for name, keys in VOICES.items():
                        if event.note in keys:
                            values[name][eighth % 8].append((event.velocity, error))
    print(count, "straight rock grooves")
    for name, slots in values.items():
        print(name, "counts", [len(slot) for slot in slots])
        print("velocity", [median(v for v, t in slot) for slot in slots])
        print("beat offset", [round(median(t for v, t in slot), 4) for slot in slots])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive")
    measure(parser.parse_args().archive)
