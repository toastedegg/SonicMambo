"""Build the small, self-hosted drum bank from the pinned AVL Drumkits archive.

Run with Python 3.11+, imageio-ffmpeg, numpy, soundfile and a local copy of the source ZIP.
The archive URL and sample attribution are in public/band/LICENSE.txt.
"""
import argparse
import hashlib
import io
import numpy as np
import soundfile as sf
from pathlib import Path
import subprocess
import zipfile

import imageio_ffmpeg

ARCHIVE = "7f967f1d256f2f289c4b2e0cac256db4b92e58e19d7b6c251c6b2346a9a244db"
# Key, source kit piece and maximum ring time in seconds.
PIECES = {
    36: ("36-Ludwig26Kick", 1.15),
    38: ("38-PearlSnare", 1.0),
    40: ("38-PearlSnare2", 1.2),
    41: ("41-Ludwig16FloorTom", 1.8),
    42: ("42-SabianRockHatClosed", 0.35),
    45: ("45-Ludwig14Tom", 1.27),
    46: ("46-SabianRockHatSemiOpen", 0.60),
    49: ("49-SabianAA16Crash", 3.25),
    51: ("51-SabianAAX20Ride", 3.25),
}
# Keep the existing primary, alternate and soft file names compatible.
LAYERS = ("t", "s", "m", "", "b")

# Apply the same EQ to all dynamics of a drum. Leave headroom for the
# sampler, which restores the requested velocity after decoding.
EQ = {
    36: "highpass=f=37,equalizer=f=100:t=q:w=1:g=-2.5,equalizer=f=3400:t=q:w=0.8:g=4",
    38: "highpass=f=90,equalizer=f=210:t=q:w=1:g=2",
    40: "highpass=f=90,equalizer=f=210:t=q:w=1:g=2",
    41: "highpass=f=54",
    45: "highpass=f=70",
    42: "highpass=f=390",
    46: "highpass=f=390",
    49: "highpass=f=260",
    51: "highpass=f=260",
}


def room(audio):
    """Give the snare and toms a common short room without a runtime effect."""
    data, rate = sf.read(io.BytesIO(audio))
    # A small pre-delay separates the stick transient from the diffuse tail.
    t = np.arange(round(0.48 * rate)) / rate
    response = np.random.default_rng(42).normal(size=len(t))
    response *= np.exp(-16 * t) * (t > 0.012)
    response /= np.linalg.norm(response)
    size = len(data) + len(response) - 1
    wet = np.fft.irfft(np.fft.rfft(data, size) * np.fft.rfft(response, size), size)
    mixed = data + 0.28 * wet[:len(data)]
    result = io.BytesIO()
    sf.write(result, mixed, rate, format="WAV", subtype="FLOAT")
    return result.getvalue()


def build(archive, output):
    with archive.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != ARCHIVE:
            raise ValueError("Use the pinned AVL Drumkits revision.")
    output.mkdir(exist_ok=True, parents=True)
    with zipfile.ZipFile(archive) as z:
        files = {Path(path).name: path for path in z.namelist()}
        for key, (piece, length) in PIECES.items():
            for layer, suffix in enumerate(LAYERS, 1):
                path = output / f"kit{key}{suffix}.mp3"
                audio = z.read(files[f"{piece}-{layer}.flac"])
                if key in {38, 40, 41, 45}:
                    audio = room(audio)
                subprocess.run([
                    imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y",
                    "-i", "pipe:0", "-t", str(length), "-map_metadata", "-1",
                    "-af", f"volume=-6dB,{EQ[key]},afade=t=out:st={length * .86}:d={length * .14}",
                    "-ac", "1", "-ar", "44100", "-b:a", "160k", str(path),
                ], input=audio, check=True)
        (output / "AVL-LICENSE.txt").write_bytes(z.read(files["LICENSE"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.archive, args.output)
