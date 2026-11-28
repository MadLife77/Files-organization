# -*- coding: utf-8 -*-
"""生成用于验证的测试照片集 devserver/testphotos/
预期结果（用于和站点在线版对照）:
  - 重复照片: trip1/a_sharp.jpg 与 a_sharp copy.jpg、dup2/a_sharp_copy2.jpg 字节级相同 -> 1 组 3 张
  - 相似照片: a_sharp 与 b_similar(重编码+提亮)、c_similar(缩放重编码) dHash 距离 <= 阈值
  - 模糊排序: e_blurheavy (最模糊) < d_blurlight < 清晰照片
  - 低质: f_tiny.jpg (60x40, max边 < 640), g_tinybytes.png (体积 < 60KB)
  - 大文件: h_big.jpg (噪声图, 多 MB)
  - 多格式: webp / gif / bmp / tiff / png 各一张
"""
import os, random, sys
from PIL import Image, ImageDraw, ImageFilter

random.seed(42)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'testphotos')

def fresh_dir(p):
    os.makedirs(p, exist_ok=True)
    return p

def make_base(w=1600, h=1200):
    img = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):  # 天空渐变
        d.line([(0, y), (w, y)], fill=(60 + 90 * y // h, 120 + 90 * y // h, 200 - 60 * y // h))
    d.ellipse([w - 340, 120, w - 160, 300], fill=(255, 224, 130))  # 太阳
    # 山（多层）
    for (x0, x1, peak, c) in [(-100, 500, 500, (70, 90, 110)), (300, 900, 620, (90, 110, 130)),
                              (700, 1400, 480, (60, 80, 105)), (1100, 1750, 700, (110, 125, 140))]:
        d.polygon([(x0, h), (x0 + (x1 - x0) // 2, peak), (x1, h)], fill=c)
    d.rectangle([0, h - 260, w, h], fill=(96, 128, 72))  # 草地
    for i in range(2600):  # 高频细节（保证拉普拉斯方差不低）
        x, y = random.randrange(w), random.randrange(h)
        s = random.randrange(1, 5)
        d.rectangle([x, y, x + s, y + s], fill=(random.randrange(256),) * 3 if random.random() < .2 else
                    (random.randrange(60, 180), random.randrange(90, 170), random.randrange(40, 110)))
    return img

def utime(p, y, m=6, day=15, hh=10):
    import time
    ts = time.mktime((y, m, day, hh, 0, 10, 0, 1, -1))
    os.utime(p, (ts, ts))

def main():
    fresh_dir(ROOT)
    for sub in ('trip1', 'trip2', 'dup2'):
        fresh_dir(os.path.join(ROOT, sub))

    base = make_base()

    sharp = os.path.join(ROOT, 'trip1', 'a_sharp.jpg')
    base.save(sharp, 'JPEG', quality=92)

    dup1 = os.path.join(ROOT, 'trip1', 'a_sharp copy.jpg')
    with open(sharp, 'rb') as f: raw = f.read()
    with open(dup1, 'wb') as f: f.write(raw)

    dup2 = os.path.join(ROOT, 'dup2', 'a_sharp_copy2.jpg')
    with open(dup2, 'wb') as f: f.write(raw)

    b = base.copy()
    from PIL import ImageEnhance
    ImageEnhance.Brightness(b).enhance(1.08).save(os.path.join(ROOT, 'trip1', 'b_similar.jpg'), 'JPEG', quality=84)

    c = base.resize((1440, 1080), Image.LANCZOS)
    c.save(os.path.join(ROOT, 'trip1', 'c_similar.jpg'), 'JPEG', quality=86)

    base.filter(ImageFilter.GaussianBlur(2)).save(os.path.join(ROOT, 'trip2', 'd_blurlight.jpg'), 'JPEG', quality=92)
    base.filter(ImageFilter.GaussianBlur(9)).save(os.path.join(ROOT, 'trip2', 'e_blurheavy.jpg'), 'JPEG', quality=92)

    tiny = base.resize((60, 40), Image.LANCZOS)
    tiny.save(os.path.join(ROOT, 'trip2', 'f_tiny.jpg'), 'JPEG', quality=80)

    Image.new('RGB', (220, 160), (120, 160, 200)).save(os.path.join(ROOT, 'trip2', 'g_tinybytes.png'))

    # 大文件：噪声图（JPEG 对噪声压缩率低，2~4MB）
    noise = Image.new('RGB', (2400, 1800))
    nd = noise.load()
    for y in range(0, 1800, 2):
        for x in range(0, 2400, 2):
            v = (random.randrange(256), random.randrange(256), random.randrange(256))
            nd[x, y] = v
            if x + 1 < 2400: nd[x + 1, y] = v
            if y + 1 < 1800:
                nd[x, y + 1] = v
                if x + 1 < 2400: nd[x + 1, y + 1] = v
    noise.save(os.path.join(ROOT, 'trip2', 'h_big.jpg'), 'JPEG', quality=95)

    # 动图 GIF
    frames = [base.resize((400, 300), Image.LANCZOS),
              base.resize((400, 300), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.5)),
              base.resize((400, 300), Image.LANCZOS).transpose(Image.FLIP_LEFT_RIGHT)]
    frames[0].save(os.path.join(ROOT, 'trip2', 'i_anim.gif'), save_all=True, append_images=frames[1:], duration=200, loop=0)

    # 多格式
    base.resize((800, 600), Image.LANCZOS).save(os.path.join(ROOT, 'root_photo.png'))
    base.resize((800, 600), Image.LANCZOS).save(os.path.join(ROOT, 'root_photo.webp'), 'WEBP', quality=85)
    base.resize((800, 600), Image.LANCZOS).save(os.path.join(ROOT, 'trip2', 'j_pic.bmp'))
    base.resize((800, 600), Image.LANCZOS).save(os.path.join(ROOT, 'trip2', 'k_pic.tiff'))
    base.resize((640, 480), Image.LANCZOS).save(os.path.join(ROOT, 'trip1', 'l_pic.bmp'))
    base.resize((640, 480), Image.LANCZOS).save(os.path.join(ROOT, 'trip1', 'm_pic.webp'), 'WEBP', quality=80)

    # 可控 mtime：a_sharp 最早（重复组默认保留它），其余依次推后
    utime(sharp, 2023, 6, 10, 9)
    utime(dup1, 2024, 6, 10, 10)
    utime(dup2, 2025, 6, 10, 11)
    for f, y, d in [('b_similar.jpg', 2023, 12), ('c_similar.jpg', 2024, 3),
                    ('d_blurlight.jpg', 2024, 7), ('e_blurheavy.jpg', 2024, 8)]:
        utime(os.path.join(ROOT, 'trip1' if f in ('b_similar.jpg', 'c_similar.jpg') else 'trip2', f), y, d, 12, 12)

    print('test photos at', ROOT)
    for dirpath, _, files in os.walk(ROOT):
        for f in sorted(files):
            p = os.path.join(dirpath, f)
            print('%10d  %s' % (os.path.getsize(p), os.path.relpath(p, ROOT)))

if __name__ == '__main__':
    main()
