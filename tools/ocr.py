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

    # ② 双方醉度：记分板在不同场景会上下飘，所以在候选偏移里**自己找位置**
    #    评分规则：两列都要读出 2 个数字、当前值 ≤ 上限、上限像个上限（≥10）
    best = None
    for dy in (0.0, -0.04, -0.08, -0.12, -0.16, -0.20, -0.24, 0.04, 0.08):
        cand = _read_panel(im, W, H, dy)
        if cand is None:
            continue
        score = cand.pop("_score")
        if best is None or score > best["_score"]:
            best = dict(cand, _score=score)
        if score >= 3:          # 已经确认是记分板，不用再扫
            break
    if best:
        best.pop("_score", None)
        result.update({k: best[k] for k in ("femme", "you", "femme_max", "you_max")})
        result["raw"].update(best["raw"])

    if all(result[k] is None for k in ("turn", "femme", "you")):
        result["ok"] = False
    return result


def _read_panel(im, W, H, dy):
    """按给定上下偏移读一次记分板；读不成样子就返回 None。"""
    x0, x1 = int(W * 0.672), int(W * 0.796)
    mid = (x0 + x1) // 2
    top = int(H * (0.435 + dy))
    bottom = int(H * (0.600 + dy))
    if top < 0 or bottom > H:
        return None
    out = {"femme": None, "you": None, "femme_max": None, "you_max": None, "raw": {}}
    score = 0
    for key, (cx0, cx1) in {"femme": (x0, mid), "you": (mid + 4, x1)}.items():
        txt = _ocr(im.crop((cx0, top, cx1, bottom)), "6")
        out["raw"][key] = txt
        nums = [int(v) for v in re.findall(r"\d+", txt)]
        if len(nums) >= 2:
            cur, mx = nums[0], nums[1]
            out[key], out[key + "_max"] = cur, mx
            if 0 <= cur <= mx and mx >= 10:
                score += 1
        elif len(nums) == 1:
            out[key] = nums[0]
    if out["femme"] is None or out["you"] is None:
        return None
    out["_score"] = score
    return out


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "usage: ocr.py <shot.png>"}, ensure_ascii=False))
        sys.exit(2)
    print(json.dumps(read(sys.argv[1]), ensure_ascii=False))




