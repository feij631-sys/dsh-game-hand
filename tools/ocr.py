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
TMP2 = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_ocr_text.png")
TESSDATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tessdata")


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
    return (out.stdout or "").strip()


def _ocr_cn(img, psm="6"):
    """读中文界面字（对决 / 选吧 / 就是它了 …）。中文包在插件目录 tessdata/ 下。"""
    img = img.convert("L")
    img = img.resize((img.width * 2, img.height * 2), Image.LANCZOS)
    img = ImageOps.autocontrast(img)
    img.save(TMP2)
    cmd = [TESS, TMP2, "stdout", "-l", "chi_sim+eng", "--psm", psm,
           "--tessdata-dir", TESSDATA]
    out = subprocess.run(cmd, capture_output=True, text=True)
    return (out.stdout or "").strip()


def read_phase_text(path):
    """在几个固定区域读界面字，用来判断现在是哪个阶段。"""
    im = Image.open(path)
    W, H = im.size
    parts = []
    regions = [
        (0.72, 0.60, 1.00, 0.95),   # 右下：对决 / 就是它了 / 更改
        (0.20, 0.78, 0.78, 0.98),   # 底部中间：选吧 / 提示
        (0.72, 0.10, 1.00, 0.40),   # 右上：TURN / 等级 / 轮
    ]
    for (x0, y0, x1, y1) in regions:
        crop = im.crop((int(W * x0), int(H * y0), int(W * x1), int(H * y1)))
        T = _ocr_cn(crop)
        if T:
            parts.append(T.replace("\n", ""))
    return " ".join(parts)


TPL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "templates")
# 一个阶段可以有多套模板（TURN 1 / TURN 2 的按钮位置就不一样），取误差最小的那套。
TPL_SPECS = [
    ("turn", "btn_confirm.png", (650, 370, 820, 420)),   # TURN 1 的「就是它了」
    ("turn", "turn2.png", (660, 395, 820, 450)),         # TURN 2 的「就是它了」
    ("cup", "btn_xuanba.png", (260, 435, 560, 475)),     # 「选吧」
    ("card", "btn_duel.png", (640, 400, 820, 460)),      # 「对决」（模板待补）
]


def detect_phase(path):
    """模板匹配：把截图缩到 820x550，在各按钮位置和模板比平均差，最小的就是当前阶段。"""
    import numpy as np
    im = Image.open(path).convert("RGB").resize((820, 550), Image.LANCZOS)
    arr = np.asarray(im, dtype=np.int16)
    scores = {}
    best_phase, best_score = None, None
    for phase, fname, box in TPL_SPECS:
        tpl_path = os.path.join(TPL_DIR, fname)
        if not os.path.exists(tpl_path):
            continue
        tpl = np.asarray(Image.open(tpl_path).convert("RGB"), dtype=np.int16)
        x0, y0, x1, y1 = box
        crop = arr[y0:y1, x0:x1]
        h = min(crop.shape[0], tpl.shape[0]); w = min(crop.shape[1], tpl.shape[1])
        if h <= 0 or w <= 0:
            continue
        sc = float(np.abs(crop[:h, :w] - tpl[:h, :w]).mean())
        scores[fname] = round(sc, 1)
        if best_score is None or sc < best_score:
            best_score, best_phase = sc, phase
    if not scores:
        return None, scores
    return best_phase, scores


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
    try:
        result["text"] = read_phase_text(path)
    except Exception as e:
        result["text"] = ""
        result["raw"]["text_error"] = str(e)
    try:
        phase, scores = detect_phase(path)
        result["phase"] = phase
        result["phase_scores"] = {k: round(v, 1) for k, v in scores.items()}
    except Exception as e:
        result["phase"] = None
        result["raw"]["phase_error"] = str(e)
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
