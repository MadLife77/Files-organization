# -*- coding: utf-8 -*-
"""生成应用图标 icons/icon.ico（主题色取自站点 manifest: #3b82f6）。"""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icon.ico')

def draw(size):
    S = 8
    n = size * S
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, n - 1, n - 1], radius=n * 0.22, fill=(59, 130, 246, 255))
    # 后面的照片卡（半透明）
    d.rounded_rectangle([n * 0.18, n * 0.22, n * 0.66, n * 0.72], radius=n * 0.05, fill=(255, 255, 255, 190))
    # 前面的照片卡
    d.rounded_rectangle([n * 0.34, n * 0.28, n * 0.82, n * 0.78], radius=n * 0.05, fill=(255, 255, 255, 255))
    # 太阳
    d.ellipse([n * 0.64, n * 0.34, n * 0.72, n * 0.42], fill=(255, 205, 90, 255))
    # 山
    d.polygon([(n * 0.40, n * 0.68), (n * 0.52, n * 0.50), (n * 0.61, n * 0.62),
               (n * 0.68, n * 0.54), (n * 0.76, n * 0.68)], fill=(59, 130, 246, 255))
    return img.resize((size, size), Image.LANCZOS)

if __name__ == '__main__':
    sizes = [16, 24, 32, 48, 64, 128, 256]
    imgs = [draw(s) for s in sizes]
    imgs[-1].save(OUT, sizes=[(s, s) for s in sizes])
    print('icon written:', OUT)
