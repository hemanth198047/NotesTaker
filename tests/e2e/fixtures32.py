"""Test files for the Stage 3.2 flows: text picture, big picture, photo with GPS data, SVG, text file, and a one-page PDF."""
import os
from PIL import Image, ImageDraw, ImageFont


def make_fixtures(d):
    try: font = ImageFont.load_default(size=56)
    except TypeError: font = ImageFont.load_default()
    im = Image.new('RGB', (900, 260), 'white'); dr = ImageDraw.Draw(im)
    dr.text((30, 40), 'PHOTOSYNTHESIS', fill='black', font=font); dr.text((30, 140), 'CHLOROPLAST', fill='black', font=font)
    im.save(f'{d}/text.png')
    big = Image.new('RGB', (3000, 1000), (200, 220, 255)); big.save(f'{d}/big.png')
    # JPEG that carries camera data and a GPS block: it must not survive into storage.
    ex = Image.Exif(); ex[0x010F] = 'SecretCamCo'; ex[0x8825] = {1: 'N', 2: (12.0, 34.0, 56.0), 3: 'E', 4: (77.0, 12.0, 30.0)}
    Image.new('RGB', (400, 300), (255, 120, 0)).save(f'{d}/photo.jpg', exif=ex)
    open(f'{d}/vector.svg', 'w').write('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    open(f'{d}/notes.txt', 'w').write('plain text attachment')
    # A one-page PDF with a real text layer.
    stream = b'BT /F1 28 Tf 72 700 Td (Mitochondria produce ATP) Tj 0 -50 Td (Ribosomes build proteins) Tj ET'
    objs = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
            b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream', b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    out = b'%PDF-1.4\n'; offs = []
    for i, o in enumerate(objs, 1): offs.append(len(out)); out += b'%d 0 obj\n' % i + o + b'\nendobj\n'
    x = len(out); out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % o for o in offs)
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF' % (len(objs) + 1, x)
    open(f'{d}/lecture.pdf', 'wb').write(out)
