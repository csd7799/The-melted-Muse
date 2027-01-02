"""Converts PNG product photos to JPEG in place. Run from the repository root."""
import glob
import os
from PIL import Image

before = after = 0
for path in glob.glob('apps/storefront/public/products/*.png'):
    target = path[:-4] + '.jpg'
    if os.path.exists(target):
        raise SystemExit(f'{target} already exists; not overwriting')
    before += os.path.getsize(path)
    Image.open(path).convert('RGB').save(target, quality=88, optimize=True, progressive=True)
    after += os.path.getsize(target)
    os.remove(path)
print(f'{before/1e6:.0f} MB -> {after/1e6:.0f} MB')
