# -*- coding: utf-8 -*-
"""生成广开智能答题助手的应用图标（1024 母版 → 512 / 192 / maskable / apple-touch-icon）。"""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else r'C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant\public\icons'
os.makedirs(OUT, exist_ok=True)

SIZE = 1024
BLUE_TOP = (10, 132, 255)
BLUE_BOTTOM = (0, 99, 214)


def vgrad(size, top, bottom):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        t = y / (size - 1)
        r = int(top[0] + (bottom[0] - top[0]) * t)
        g = int(top[1] + (bottom[1] - top[1]) * t)
        b = int(top[2] + (bottom[2] - top[2]) * t)
        for x in range(size):
            px[x, y] = (r, g, b)
    return img


def draw_icon(size, safe_ratio=1.0, label=True):
    """safe_ratio < 1 时，把内容缩到中心（用于 maskable 图标的安全区）。"""
    img = vgrad(size, BLUE_TOP, BLUE_BOTTOM).convert('RGBA')
    d = ImageDraw.Draw(img)
    s = size
    c = s / 2
    unit = s * safe_ratio * 0.36  # 内容半径

    # 白色圆角卡片（对话气泡 + 书页感）
    card_w = unit * 2.1
    card_h = unit * 1.5
    x0 = c - card_w / 2
    y0 = c - card_h / 2 - unit * 0.12
    radius = unit * 0.42
    d.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=radius, fill=(255, 255, 255, 250))
    # 气泡小尾巴
    tail = [(c - unit * 0.55, y0 + card_h - 2), (c - unit * 0.75, y0 + card_h + unit * 0.42), (c - unit * 0.1, y0 + card_h - 2)]
    d.polygon(tail, fill=(255, 255, 255, 250))

    if label:
        font_paths = [
            r'C:\Windows\Fonts\msyhbd.ttc',
            r'C:\Windows\Fonts\msyhbd.ttf',
            r'C:\Windows\Fonts\simhei.ttf',
        ]
        font = None
        for fp in font_paths:
            if os.path.exists(fp):
                try:
                    font = ImageFont.truetype(fp, int(unit * 0.95))
                    break
                except Exception:
                    pass
        if font is None:
            font = ImageFont.load_default()
        text = '广'
        bbox = d.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        tx = c - tw / 2 - bbox[0]
        ty = y0 + card_h / 2 - th / 2 - bbox[1]
        d.text((tx, ty), text, font=font, fill=(0, 110, 235, 255))

        # 右下角小对勾徽章
        bx, by = c + card_w * 0.36, y0 + card_h * 0.86
        br = unit * 0.36
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=(52, 199, 89, 255), outline=(255, 255, 255, 255), width=int(unit * 0.07))
        ck = [(bx - br * 0.45, by - br * 0.02), (bx - br * 0.1, by + br * 0.36), (bx + br * 0.48, by - br * 0.32)]
        d.line(ck, fill=(255, 255, 255, 255), width=int(unit * 0.14), joint='curve')

    return img


img1024 = draw_icon(1024)
img1024.save(os.path.join(OUT, '..', 'icon-master-1024.png'))

img512 = draw_icon(512)
img512.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'icon-512.png'))
img192 = draw_icon(192)
img192.save(os.path.join(OUT, 'icon-192.png'))
mask = draw_icon(512, safe_ratio=0.82)
mask.save(os.path.join(OUT, 'icon-512-maskable.png'))
apple = draw_icon(180)
apple.save(os.path.join(OUT, '..', 'apple-touch-icon.png'))
fav = draw_icon(64)
fav.save(os.path.join(OUT, '..', 'favicon.png'))
print('icons written to', OUT, os.listdir(OUT))
