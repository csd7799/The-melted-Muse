"""Draws The Muse Studio logo set from the mark used on @thee_muse_studio.

Run from the repository root:  python marketing/scripts/brand.py
If the owner supplies the designer's original file, replace the outputs with it.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

CREAM, BROWN, TAUPE, GOLD, ROSE = '#F4EFE8', '#4A3427', '#8A7565', '#B39A7E', '#C08A72'
FONTS = 'C:/Windows/Fonts/'
OUT = 'apps/storefront/public/brand/'


def font(size, weight='regular'):
    names = {'regular': ['GaramondPremrPro.otf', 'AGaramondPro-Regular.otf', 'georgia.ttf'],
             'bold': ['GaramondPremrPro-Smbd.otf', 'AGaramondPro-Bold.otf', 'georgiab.ttf'],
             'italic': ['GaramondPremrPro-It.otf', 'AGaramondPro-Italic.otf', 'georgiai.ttf']}[weight]
    for name in names:
        if os.path.exists(FONTS + name):
            return ImageFont.truetype(FONTS + name, int(size))
    raise SystemExit('No serif font found')


def spaced_width(text, f, gap):
    return sum(f.getlength(c) for c in text) + gap * (len(text) - 1)


def spaced(d, cx, y, text, f, fill, gap=0):
    """Letterspaced text, centred on cx, baseline at y."""
    x = cx - spaced_width(text, f, gap) / 2
    for c in text:
        d.text((x, y), c, font=f, fill=fill, anchor='ls')
        x += f.getlength(c) + gap


def leaf(d, x, y, angle, length, width, fill):
    """A pointed leaf whose base is at (x, y)."""
    a = math.radians(angle)
    pts = []
    for side in (1, -1):
        rng = range(0, 21) if side == 1 else range(20, -1, -1)
        for i in rng:
            t = i / 20
            w = side * width / 2 * math.sin(math.pi * t ** 0.85)
            pts.append((x + math.cos(a) * length * t - math.sin(a) * w,
                        y + math.sin(a) * length * t + math.cos(a) * w))
    d.polygon(pts, fill=fill)


def sprig(d, x, y, s, fill):
    """Curved stem with paired leaves. (x, y) is the foot, s the height."""
    def at(t):
        return x - s * 0.30 * math.sin(t * math.pi / 2), y - s * 0.86 * t
    pts = [at(i / 40) for i in range(41)]
    d.line(pts, fill=fill, width=max(2, int(s * 0.016)), joint='curve')
    for i, t in enumerate((0.20, 0.36, 0.52, 0.68, 0.83)):
        px, py = at(t)
        size = s * (0.30 - 0.03 * i)
        leaf(d, px, py, -28 - 9 * i, size, size * 0.36, fill)
        leaf(d, px, py, -168 + 10 * i, size * 0.92, size * 0.34, fill)
    leaf(d, *at(1), -105, s * 0.19, s * 0.07, fill)


def sparkle(d, x, y, r, fill):
    k = r * 0.16
    d.polygon([(x, y - r), (x + k, y - k), (x + r, y), (x + k, y + k),
               (x, y + r), (x - k, y + k), (x - r, y), (x - k, y - k)], fill=fill)


def heart(d, cx, cy, s, fill):
    pts = []
    for i in range(121):
        t = 2 * math.pi * i / 120
        pts.append((cx + s / 32 * 16 * math.sin(t) ** 3,
                    cy - s / 32 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))))
    d.polygon(pts, fill=fill)


def arc_text(img, cx, cy, radius, text, f, fill, gap):
    """Text along the bottom inside of a circle, reading left to right."""
    total = spaced_width(text, f, gap)
    pos = -total / 2
    for c in text:
        w = f.getlength(c)
        theta = (pos + w / 2) / radius
        size = int(f.size * 2)
        glyph = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        ImageDraw.Draw(glyph).text((size / 2, size / 2), c, font=f, fill=fill, anchor='mm')
        glyph = glyph.rotate(math.degrees(theta), resample=Image.BICUBIC)
        img.alpha_composite(glyph, (int(cx + radius * math.sin(theta) - size / 2),
                                    int(cy + radius * math.cos(theta) - size / 2)))
        pos += w + gap


def wordmark(img, cx, cy, u, colour=BROWN, soft=TAUPE):
    d = ImageDraw.Draw(img)
    sprig(d, cx + u * 0.150, cy - u * 0.165, u * 0.195, GOLD)
    spaced(d, cx, cy - u * 0.105, 'THE', font(u * 0.085), soft, u * 0.018)
    spaced(d, cx, cy + u * 0.090, 'MUSE', font(u * 0.235, 'bold'), colour, u * 0.008)
    f = font(u * 0.072)
    spaced(d, cx, cy + u * 0.190, 'STUDIO', f, soft, u * 0.024)
    half = spaced_width('STUDIO', f, u * 0.024) / 2
    y = cy + u * 0.166
    for sign in (-1, 1):
        d.line([(cx + sign * (half + u * 0.025), y), (cx + sign * (half + u * 0.105), y)],
               fill=GOLD, width=max(2, int(u * 0.0035)))


def badge(size=2048):
    s = size * 2
    img = Image.new('RGBA', (s, s), (244, 239, 232, 0))
    d = ImageDraw.Draw(img)
    c = s / 2
    d.ellipse([2, 2, s - 2, s - 2], fill=CREAM)
    for r, w in ((0.430, 0.0055), (0.415, 0.0022)):
        d.ellipse([c - s * r, c - s * r, c + s * r, c + s * r], outline=GOLD, width=int(s * w))
    wordmark(img, c, c, s)
    sparkle(d, c - s * 0.215, c - s * 0.165, s * 0.020, GOLD)
    sparkle(d, c - s * 0.165, c - s * 0.215, s * 0.011, GOLD)
    heart(d, c, c + s * 0.255, s * 0.055, ROSE)
    arc_text(img, c, c, s * 0.372, 'MADE BY HAND. CHOSEN BY HEART', font(s * 0.026), TAUPE, s * 0.005)
    return img.resize((size, size), Image.LANCZOS)


def icon(size):
    """Tab icon: the badge's text is unreadable at 32px, so this is M and the sprig."""
    s = 1024
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([4, 4, s - 4, s - 4], fill=CREAM, outline=GOLD, width=26)
    sprig(d, s * 0.60, s * 0.34, s * 0.24, GOLD)
    d.text((s / 2, s * 0.78), 'M', font=font(s * 0.74, 'bold'), fill=BROWN, anchor='ms')
    return img.resize((size, size), Image.LANCZOS)


def horizontal():
    """Header lockup: sprig, then the name on one line. Transparent."""
    h = 240
    img = Image.new('RGBA', (1400, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    sprig(d, 110, 205, 185, GOLD)
    f, x = font(150, 'bold'), 190
    for c in 'The Muse Studio':
        d.text((x, 168), c, font=f, fill=BROWN, anchor='ls')
        x += f.getlength(c) + 2
    return img.crop(img.getbbox())


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    os.makedirs('marketing/instagram/profile', exist_ok=True)
    big = badge()
    big.save('marketing/instagram/profile/logo-2048.png')
    square = Image.new('RGB', (1080, 1080), CREAM)
    b = big.resize((1080, 1080), Image.LANCZOS)
    square.paste(b, (0, 0), b)
    square.save('marketing/instagram/profile/profile-picture-1080.png')
    big.resize((512, 512), Image.LANCZOS).save(OUT + 'logo.png', optimize=True)
    horizontal().save(OUT + 'wordmark.png', optimize=True)
    icon(192).save('apps/storefront/app/icon.png', optimize=True)
    flat = Image.new('RGB', (180, 180), CREAM)
    i = icon(180)
    flat.paste(i, (0, 0), i)
    flat.save('apps/storefront/app/apple-icon.png', optimize=True)
    print('logo set written')
    # Link preview for WhatsApp and Instagram: photo left, badge right.
    hero = Image.open('apps/storefront/public/hero/muse-studio-banner.jpg').convert('RGB')
    share = Image.new('RGB', (1200, 630), CREAM)
    hero = hero.resize((int(hero.width * 630 / hero.height), 630), Image.LANCZOS)
    share.paste(hero.crop((0, 0, 700, 630)), (0, 0))
    b = big.resize((440, 440), Image.LANCZOS)
    share.paste(b, (730, 55), b)
    spaced(ImageDraw.Draw(share), 950, 555, 'Candles · Crochet · Gift hampers', font(31), TAUPE, 1)
    share.save(OUT + 'share.jpg', quality=88, optimize=True)
