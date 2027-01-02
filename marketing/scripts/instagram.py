"""Builds the Instagram pack and the website film from the site's product photos.

Run from the repository root:  python marketing/scripts/instagram.py
Needs Pillow, and ffmpeg on PATH. Names and prices are read from the storefront
catalogue, so re-running after a price change refreshes every image and video.
"""
import os
import re
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(__file__))
from brand import BROWN, CREAM, GOLD, ROSE, TAUPE, badge, font, spaced, sprig  # noqa: E402

PHOTOS = 'apps/storefront/public/products/'
OUT = 'marketing/instagram/'
HANDLE = '@thee_muse_studio'
source = open('apps/storefront/lib/catalogue/static-catalogue.ts', encoding='utf8').read()
CATALOGUE = {slug: (name, int(price)) for slug, name, price in
             re.findall(r"slug: '([^']+)',\s+name: '([^']+)',\s+priceRupees: (\d+)", source)}
LOGO = badge(900)


def photo(slug, shot):
    return Image.open(f'{PHOTOS}{slug}{"-" + shot if shot else ""}.jpg').convert('RGB')


def cover(img, w, h, zoom=1.0, px=0.5, py=0.5):
    """Fill w x h, with sub-pixel zoom so slow moves do not judder."""
    scale = max(w / img.width, h / img.height) * zoom
    vw, vh = w / scale, h / scale
    x, y = (img.width - vw) * px, (img.height - vh) * py
    return img.transform((w, h), Image.AFFINE, (1 / scale, 0, x, 0, 1 / scale, y), Image.BICUBIC)


def fit(text, size, width, weight='bold'):
    while font(size, weight).getlength(text) > width:
        size -= 2
    return font(size, weight)


def label(slug, w, h):
    """Cream caption panel: product name, price and handle."""
    img = Image.new('RGBA', (w, h), CREAM)
    d = ImageDraw.Draw(img)
    name, price = CATALOGUE[slug]
    d.line([(w * .07, 0), (w * .93, 0)], fill=GOLD, width=3)
    d.text((w * .07, h * .46), name, font=fit(name, int(h * .30), w * .62), fill=BROWN, anchor='ls')
    d.text((w * .07, h * .78), f'Made to order  ·  {HANDLE}', font=font(h * .155), fill=TAUPE, anchor='ls')
    # Garamond has no rupee sign; Georgia Bold is the closest serif that does.
    from PIL import ImageFont
    rupee = ImageFont.truetype('C:/Windows/Fonts/cambriab.ttf', int(h * .32))
    d.text((w * .93, h * .60), f'₹{price}', font=rupee, fill=ROSE, anchor='rs')
    return img


def post(slug, shot, path):
    img = Image.new('RGB', (1080, 1350), CREAM)
    img.paste(cover(photo(slug, shot), 1080, 1140, py=.55), (0, 0))
    strip = label(slug, 1080, 210)
    img.paste(strip, (0, 1140), strip)
    img.save(path, quality=93)


def title_card(w, h, lines, logo=0.62, small=None):
    img = Image.new('RGB', (w, h), CREAM)
    size = int(w * logo)
    mark = LOGO.resize((size, size), Image.LANCZOS)
    top = int(h * .5 - size * (.72 if lines else .5))
    img.paste(mark, ((w - size) // 2, top), mark)
    d = ImageDraw.Draw(img)
    y = top + size + int(w * .09)
    for line in lines:
        d.text((w / 2, y), line, font=fit(line, int(w * .070), w * .84), fill=BROWN, anchor='ms')
        y += int(w * .088)
    if small:
        d.text((w / 2, y + w * .01), small, font=font(w * .042), fill=TAUPE, anchor='ms')
    return img


def story(slug, shot, heading, path):
    w, h = 1080, 1920
    img = cover(photo(slug, shot), w, h).convert('RGBA')
    shade = Image.new('L', (1, h), 0)
    for y in range(h):
        shade.putpixel((0, y), int(190 * max(0, 1 - y / 620)))
    img.paste(Image.new('RGBA', (w, h), BROWN), (0, 0), shade.resize((w, h)))
    d = ImageDraw.Draw(img)
    y = 360
    for line in heading:
        d.text((w / 2, y), line, font=fit(line, 104, 920), fill=CREAM, anchor='ms')
        y += 112
    panel = label(slug, 960, 210)
    img.alpha_composite(panel, (60, 1390))
    img.convert('RGB').save(path, quality=92)


def highlight(text, path):
    img = Image.new('RGB', (1080, 1080), CREAM)
    d = ImageDraw.Draw(img)
    d.ellipse([190, 190, 890, 890], outline=GOLD, width=8)
    sprig(d, 585, 480, 190, GOLD)
    d.text((540, 625), text, font=fit(text, 130, 560), fill=BROWN, anchor='ms')
    img.save(path, quality=93)


def encode(frames, w, h, fps, path, crf):
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}',
                          '-r', str(fps), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', str(crf),
                          '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path], stdin=subprocess.PIPE)
    for frame in frames:
        p.stdin.write(frame.tobytes())
    p.stdin.close()
    if p.wait():
        raise SystemExit(f'ffmpeg failed for {path}')


def film(scenes, w, h, fps=30, fade=0.5):
    """scenes: (seconds, render) with render(progress 0..1). Cross-fades between them."""
    n_fade = int(fps * fade)
    tail = []
    for index, (seconds, render) in enumerate(scenes):
        n = int(seconds * fps)
        last = index == len(scenes) - 1
        frames = [render(i / (n - 1)) if i < n_fade or i >= n - n_fade else None for i in range(n)]
        for i in range(n if last else n - n_fade):
            frame = frames[i] or render(i / (n - 1))
            if i < n_fade and tail:
                frame = Image.blend(tail[i], frame, (i + 1) / (n_fade + 1))
            yield frame
        tail = [] if last else frames[n - n_fade:]


def moving(slug, shot, w, h, caption=True, zoom_in=True):
    img = photo(slug, shot)
    panel = label(slug, int(w * .88), int(w * .19)) if caption else None

    def render(t):
        z = 1.02 + .10 * (t if zoom_in else 1 - t)
        frame = cover(img, w, h, z, .5, .5)
        if panel:
            # Clear of Instagram's own caption and buttons on a reel.
            frame.paste(panel, (int(w * .06), int(h * .70)), panel)
        return frame
    return render


def reel(name, intro, shots, outro, small):
    w, h = 1080, 1920
    first, end = title_card(w, h, intro), title_card(w, h, outro, .55, small)
    scenes = [(2.2, lambda t: first)]
    scenes += [(2.6, moving(s, k, w, h, zoom_in=i % 2 == 0)) for i, (s, k) in enumerate(shots)]
    scenes += [(3.2, lambda t: end)]
    encode(film(scenes, w, h), w, h, 30, f'{OUT}reels/{name}.mp4', 20)
    photo_cover = cover(photo(*shots[0]), w, h).filter(ImageFilter.GaussianBlur(2))
    Image.blend(photo_cover, first, .0 if not intro else .88).save(f'{OUT}reels/{name}-cover.jpg', quality=92)


if __name__ == '__main__':
    for folder in ('posts', 'stories', 'highlights', 'reels'):
        os.makedirs(OUT + folder, exist_ok=True)

    title_card(1080, 1350, ['The Melted Muse is now', 'The Muse Studio'], .66, 'Candles  ·  Crochet  ·  Gift hampers').save(
        OUT + 'posts/01-new-name.jpg', quality=93)
    for n, (slug, shot) in enumerate([
        ('heart-shaped-jar-candle', 'platter'), ('customised-heart-candle', 'platter'),
        ('heart-filled-glass-candle-pair', 'platter'), ('heart-bubble-candle', 'platter'),
        ('teddy-bear-candle', 'platter'), ('tulip-jar-candle', 'platter'),
        ('lotus-pond-jar-candle', 'platter'), ('daisy-and-pearl-scented-candle', 'platter'),
        ('scented-wax-sachets', 'platter'), ('blind-lady-sculptured-candle', 'platter'),
        ('cubid-bubble-candle', 'platter')], start=2):
        post(slug, shot, f'{OUT}posts/{n:02d}-{slug}.jpg')

    story('customised-heart-candle', 'lifestyle', ['Your words,', 'set in wax'], OUT + 'stories/01-customised.jpg')
    story('heart-shaped-jar-candle', 'lifestyle', ['For your', 'Valentine'], OUT + 'stories/02-valentine.jpg')
    story('heart-jar-candle', 'lifestyle', ['Pink or blue?'], OUT + 'stories/03-pink-or-blue.jpg')
    story('tulip-jar-candle', 'lifestyle', ['Too pretty', 'to burn?'], OUT + 'stories/04-too-pretty.jpg')
    for text in ('Candles', 'Crochet', 'Hampers', 'Reviews', 'Order'):
        highlight(text, f'{OUT}highlights/{text.lower()}.jpg')

    reel('01-meet-the-muse-studio', ['Made by hand,', 'chosen by heart'],
         [('daisy-and-pearl-scented-candle', 'lifestyle'), ('tulip-jar-candle', 'lifestyle'),
          ('lotus-pond-jar-candle', 'platter'), ('flower-embedded-candle-pair', 'platter'),
          ('teddy-bear-candle', 'platter'), ('cubid-bubble-candle', 'lifestyle')],
         ['DM to order'], HANDLE)
    reel('02-valentines', ['Valentine’s,', 'made by hand'],
         [('heart-shaped-jar-candle', 'platter'), ('customised-heart-candle', 'lifestyle'),
          ('heart-filled-glass-candle-pair', 'lifestyle'), ('heart-bubble-candle', 'platter'),
          ('heart-jar-candle', 'lifestyle')],
         ['DM to order early'], HANDLE)

    w, h = 864, 1080
    os.makedirs('apps/storefront/public/video', exist_ok=True)
    shots = [('tulip-jar-candle', 'lifestyle'), ('lotus-pond-jar-candle', 'platter'),
             ('heart-jar-candle', 'lifestyle'), ('daisy-and-pearl-scented-candle', 'platter'),
             ('flower-embedded-candle-pair', 'detail')]
    encode(film([(2.8, moving(s, k, w, h, False, i % 2 == 0)) for i, (s, k) in enumerate(shots)], w, h, 25, .6),
           w, h, 25, 'apps/storefront/public/video/muse-studio-film.mp4', 27)
    cover(photo(*shots[0]), w, h, 1.02).save('apps/storefront/public/video/muse-studio-film.jpg', quality=82, optimize=True)
    print('Instagram pack and website film written')
