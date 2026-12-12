"""
把游戏画面里的关键数字读出来（给 auto-play.mjs 用）。

用法：
  python tools/ocr.py <截图.png>
输出 JSON：
  {"ok":true,"turn":9,"femme":20,"you":8,"femme_max":78,"you_max":24,"raw":"..."}

做法：只在已知的 UI 区域裁小块 → 灰度 → 放大 3 倍 → 二值化 → tesseract --psm 6。
不做全图 OCR（花背景会把结果搅成乱码）。
"""
import json
import os
import re
import subprocess
import sys

from PIL import Image, ImageOps

TESS = os.environ.get("TESSERACT", r"C:\Program Files\Tesseract-OCR\tesseract.exe")
TMP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_ocr.png")


def _ocr(img, psm="6", whitelist="0123456789"):
    img = img.convert("L")
    img = img.resize((img.width * 4, img.height * 4), Image.LANCZOS)
    img = ImageOps.autocontrast(img)
    img = img.point(lambda p: 255 if p > 140 else 0)
    img.save(TMP)
    cmd = [TESS, TMP, "stdout", "-l", "eng", "--psm", psm]
    if whitelist:
        cmd += ["-c", f"tessedit_char_whitelist={whitelist}"]
    out = subprocess.run(cmd, capture_output=True, text=True)
    return out.stdout.strip()


def read(path):
    im = Image.open(path)
    W, H = im.size
    result = {"ok": True, "turn": None, "femme": None, "you": None,
              "femme_max": None, "you_max": None, "raw": {}}

    # ① TURN 数字：右侧偏上那块
    turn_box = (int(W * 0.775), int(H * 0.285), int(W * 0.900), int(H * 0.335))
    turn_txt = _ocr(im.crop(turn_box), "7")
    result["raw"]["turn"] = turn_txt
    m = re.search(r"\d+", turn_txt)
    if m:
        result["turn"] = int(m.group())

    # ② 双方醉度：右侧面板，FEMME / YOU 两列分开读（合起来读会把数字粘成一串）
    x0, x1 = int(W * 0.672), int(W * 0.796)
    mid = (x0 + x1) // 2
    top, bottom = int(H * 0.435), int(H * 0.600)
    cols = {"femme": (x0, mid), "you": (mid + 4, x1)}
    for key, (cx0, cx1) in cols.items():
        txt = _ocr(im.crop((cx0, top, cx1, bottom)), "6")
        result["raw"][key] = txt
        nums = [int(v) for v in re.findall(r"\d+", txt)]
        if len(nums) >= 2:
            result[key], result[key + "_max"] = nums[0], nums[1]
        elif len(nums) == 1:
            result[key] = nums[0]

    if all(result[k] is None for k in ("turn", "femme", "you")):
        result["ok"] = False
    return result


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "usage: ocr.py <shot.png>"}, ensure_ascii=False))
        sys.exit(2)
    print(json.dumps(read(sys.argv[1]), ensure_ascii=False))



