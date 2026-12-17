#!/usr/bin/env python3
"""Генерация favicon/PWA-иконок SA Labs: чёрный скруглённый квадрат (#121317)
с белыми буквами SA по центру — как логотип на лендинге."""
from PIL import Image, ImageDraw, ImageFont

INK = (18, 19, 23, 255)        # #121317
WHITE = (255, 255, 255, 255)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def rounded_icon(size: int, radius_ratio: float = 0.23) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=INK)
    # «SA» по центру, оптическое смещение вверх на ~2% (компенсация базовой линии)
    f = ImageFont.truetype(FONT, int(size * 0.40))
    bbox = d.textbbox((0, 0), "SA", font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (size - w) / 2 - bbox[0]
    y = (size - h) / 2 - bbox[1] - size * 0.012
    d.text((x, y), "SA", font=f, fill=WHITE)
    return img


def maskable_icon(size: int) -> Image.Image:
    """Полная заливка (без прозрачных углов) — безопасная зона лаунчеров."""
    img = Image.new("RGBA", (size, size), INK)
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(FONT, int(size * 0.30))
    bbox = d.textbbox((0, 0), "SA", font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (size - w) / 2 - bbox[0]
    y = (size - h) / 2 - bbox[1]
    d.text((x, y), "SA", font=f, fill=WHITE)
    return img


out = "/home/z/my-project/SA-Labs/public/icons"
rounded_icon(192).save(f"{out}/icon-192.png")
rounded_icon(512).save(f"{out}/icon-512.png")
maskable_icon(512).save(f"{out}/icon-512-maskable.png")
print("ok")
