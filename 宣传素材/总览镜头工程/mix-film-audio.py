"""Build the original cue track for PortfolioFilm. No external sound assets."""
from array import array
from math import exp, pi, sin
from pathlib import Path
import wave

RATE = 48000
FPS = 30
FRAMES = 2148
samples = array("f", [0]) * (RATE * FRAMES // FPS)

def tone(frame, hz, duration, gain, decay=4, overtone=0):
    start = frame * RATE // FPS
    count = int(duration * RATE)
    for i in range(min(count, len(samples) - start)):
        t = i / RATE
        env = min(1, i / 95) * exp(-decay * i / count) * min(1, (count - i) / 120)
        wave_sample = sin(2 * pi * hz * t) + overtone * sin(4 * pi * hz * t)
        samples[start + i] += wave_sample * gain * env

def click(frame):
    tone(frame, 355, .043, .033, overtone=.24)
    tone(frame + 1, 601, .022, .013)

tone(24, 523.25, .16, .055)
tone(27, 783.99, .28, .044)
for f in (97, 103, 110, 117, 126, 133, 139, 147, 155):
    click(f)
tone(165, 587.33, .20, .048, decay=3.1)
tone(169, 783.99, .21, .035, decay=3.2)

for frame, pitch in ((222, 185), (232, 246.9), (244, 329.6), (257, 369.99),
                     (267, 185), (277, 246.9), (288, 329.6), (301, 369.99),
                     (309, 185), (319, 246.9), (328, 290)):
    tone(frame - 1, pitch, .115, .064, overtone=.22)
tone(350, 109, .28, .082, decay=2.8, overtone=.16)
for f in (445, 494, 542, 568, 586, 605, 640, 659, 671, 690, 716, 742, 755, 781, 807):
    click(f)
for f, pitch in ((920, 523.25), (951, 587.33), (986, 659.25)):
    tone(f, pitch, .13, .064, overtone=.09)
for f in (1027, 1046, 1064, 1081):
    tone(f, 230, .074, .061, overtone=.26)
tone(1115, 493.88, .23, .061)
tone(1119, 659.25, .22, .052)
tone(1173, 700, .18, .085, decay=4.1)
click(1221)
for f, hz in ((1326, 415.3), (1339, 493.88), (1368, 554.37),
              (1392, 622.25), (1413, 659.25), (1440, 739.99)):
    tone(f, hz, .19, .048, decay=3.2)
for start in (1500, 1692, 1884):
    for offset, pitch in ((21, 415.3), (44, 493.88), (74, 554.37), (101, 622.25), (132, 659.25)):
        tone(start + offset, pitch, .18, .04, decay=3.2)
for f, hz in ((2087, 392), (2092, 523.25), (2099, 659.25)):
    tone(f, hz, .32, .055, decay=3)

with wave.open(str(Path(__file__).parent / "public/film/soundtrack.wav"), "wb") as output:
    output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
    output.writeframes(array("h", (round(max(-1, min(1, s)) * 32767) for s in samples)).tobytes())
