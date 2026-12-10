"""Stage 3.4 fixtures: photos of paper pages seen at an angle, with a known corner layout."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# page corners inside the 1200x900 photo, as fractions (top-left, top-right, bottom-right, bottom-left)
QUAD = [(0.17, 0.10), (0.86, 0.17), (0.80, 0.90), (0.10, 0.83)]

def _coeffs(dst, src):
    A = []; B = []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B.append(v)
    return np.linalg.solve(np.array(A, float), np.array(B, float))

def photo_of_page(path, words, size=(1200, 900)):
    pw, ph = 800, 1100
    page = Image.new('RGB', (pw, ph), (248, 246, 240)); d = ImageDraw.Draw(page)
    try: f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 74)
    except Exception: f = ImageFont.load_default()
    for i, w in enumerate(words): d.text((60, 120 + i * 140), w, fill=(20, 20, 20), font=f)
    bg = Image.new('RGB', size, (58, 40, 30))
    dst = [(x * size[0], y * size[1]) for x, y in QUAD]
    src = [(0, 0), (pw, 0), (pw, ph), (0, ph)]
    c = _coeffs(dst, src)  # output pixel -> page pixel
    warped = page.transform(size, Image.PERSPECTIVE, tuple(c), Image.BICUBIC)
    mask = Image.new('L', (pw, ph), 255).transform(size, Image.PERSPECTIVE, tuple(c), Image.BILINEAR)
    bg.paste(warped, (0, 0), mask); bg.save(path, quality=92)
