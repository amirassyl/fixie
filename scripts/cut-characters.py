"""Cuts the two original drawings (art/source) into transparent, movable parts (art/parts).

Every part keeps its position in the drawing: parts.json holds the crop offset and the joint it
turns around. Run: python3 scripts/cut-characters.py   (needs Pillow)
"""
import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "art"
SCALE = 0.6  # sharp at about 2.5x the size shown on a page
DRAWINGS = {}


def without_background(path):
    img = Image.open(path).convert("RGB")
    w, h = img.size
    # Flood from a white border, so white areas inside the drawing survive.
    framed = Image.new("RGB", (w + 4, h + 4), "white")
    framed.paste(img, (2, 2))
    key = (255, 0, 255)
    ImageDraw.floodfill(framed, (0, 0), key, thresh=60)
    diff = ImageChops.difference(framed, Image.new("RGB", framed.size, key)).convert("L")
    alpha = diff.point(lambda v: 255 if v else 0).crop((2, 2, w + 2, h + 2))
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    out = img.convert("RGBA")
    out.putalpha(alpha)
    return out


def polygon(size, points):
    big = Image.new("L", (size[0] * 3, size[1] * 3), 0)
    ImageDraw.Draw(big).polygon([(x * 3, y * 3) for x, y in points], fill=255)
    return big.resize(size, Image.LANCZOS)


def keep(img, mask):
    out = img.copy()
    out.putalpha(ImageChops.multiply(img.getchannel("A"), mask))
    return out


def largest(layer, seed):
    """Drops scraps: keeps only what is connected to the seed point."""
    solid = layer.getchannel("A").point(lambda v: 255 if v > 40 else 0)
    ImageDraw.floodfill(solid, seed, 128)
    mask = solid.point(lambda v: 255 if v == 128 else 0).filter(ImageFilter.MaxFilter(3))
    return keep(layer, mask)


def bundle(name, folder, meta):
    """Keeps small WebP copies for the extension; coordinates stay those of the drawing."""
    parts = {}
    for part, p in meta["parts"].items():
        img = Image.open(folder / f"{part}.png")
        small = img.resize((max(1, round(p["w"] * SCALE)), max(1, round(p["h"] * SCALE))), Image.LANCZOS)
        out = io.BytesIO()
        small.save(out, "WEBP", quality=88, method=6)
        parts[part] = {**p, "data": base64.b64encode(out.getvalue()).decode()}
    DRAWINGS[name] = {"width": meta["width"], "height": meta["height"], "parts": parts}


def cut(name, parts, seeds, body_fix, middle):
    """parts: {name: (outline, joint, outline removed from the body or None)}"""
    img = without_background(ART / "source" / f"{name}.jpg")
    body = img.copy()
    meta = {"width": img.width, "height": img.height, "parts": {}}
    layers = {}
    for part, (outline, joint, hole) in parts.items():
        layers[part] = (largest(keep(img, polygon(img.size, outline)), seeds[part]), joint)
        if hole:
            body = keep(body, ImageChops.invert(polygon(img.size, hole)))
    layers["body"] = (largest(body_fix(body, img), middle), (img.width / 2, img.height / 2))
    folder = ART / "parts" / name
    folder.mkdir(parents=True, exist_ok=True)
    for part, (layer, joint) in layers.items():
        box = layer.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
        layer.crop(box).save(folder / f"{part}.png", optimize=True)
        meta["parts"][part] = {"x": box[0], "y": box[1], "w": box[2] - box[0],
                               "h": box[3] - box[1], "joint": joint}
    (folder / "parts.json").write_text(json.dumps(meta, indent=2) + "\n")
    bundle(name, folder, meta)


def frog_body(body, img):
    # Paint belly where the near front leg used to cover it.
    under = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(under)
    belly = [(176, 262), (222, 240), (236, 300), (232, 312), (205, 330), (186, 338)]
    d.polygon(belly, fill=(190, 160, 52, 255))
    d.line([(178, 262), (222, 238)], fill=(47, 40, 18, 255), width=4)
    d.line([(184, 340), (206, 331), (234, 311)], fill=(47, 40, 18, 255), width=4)
    return Image.alpha_composite(under, body)


def fish_body(body, img):
    # Close the outline where the legs were attached.
    ImageDraw.Draw(body).line([(243, 262), (285, 266), (325, 263), (362, 254)],
                              fill=(38, 82, 92, 255), width=7, joint="curve")
    return body


WINGS = [(0, 130), (60, 100), (90, 0), (240, 0), (236, 60), (196, 158), (166, 167), (132, 187),
         (104, 211), (60, 228), (0, 228)]
cut("fairy-frog", {
    "wings": (WINGS, (138, 188), WINGS),
    "legBack": ([(30, 320), (48, 300), (97, 300), (93, 350), (84, 460), (118, 560), (118, 617), (30, 617)], (76, 318),
                [(30, 345), (110, 345), (118, 617), (30, 617)]),
    "legMid": ([(100, 338), (152, 330), (200, 560), (170, 590), (118, 560)], (126, 346),
               [(100, 350), (144, 345), (200, 560), (170, 590), (112, 560)]),
    "legFront": ([(170, 246), (222, 206), (234, 300), (262, 450), (300, 500), (292, 560), (236, 540),
                  (228, 440), (192, 330)], (203, 250),
                 [(176, 262), (222, 240), (236, 300), (262, 450), (300, 500), (292, 560), (236, 540),
                  (228, 440), (186, 338)]),
    "armWand": ([(246, 290), (272, 262), (300, 292), (372, 246), (384, 120), (469, 120), (469, 300),
                 (380, 300), (300, 340), (262, 322)], (268, 284),
                [(253, 296), (278, 264), (300, 292), (372, 246), (384, 120), (469, 120), (469, 300),
                 (380, 300), (300, 340), (262, 322)]),
}, {"wings": (120, 90), "legBack": (65, 400), "legMid": (130, 420), "legFront": (220, 380),
    "armWand": (330, 285)}, frog_body, (140, 220))

cut("walking-fish", {
    "tail": ([(548, 150), (566, 120), (661, 70), (661, 270), (570, 240), (548, 225)], (560, 182),
             [(566, 120), (661, 70), (661, 270), (570, 240)]),
    "legA": ([(248, 215), (298, 215), (300, 276), (290, 300), (290, 556), (145, 556), (145, 480),
              (222, 480), (236, 300)], (272, 250),
             [(243, 264), (300, 268), (300, 300), (290, 556), (145, 556), (145, 470), (222, 470)]),
    "legB": ([(296, 215), (352, 215), (360, 262), (385, 350), (520, 400), (520, 535), (400, 535),
              (410, 455), (340, 380), (298, 290)], (326, 248),
             [(299, 268), (362, 257), (385, 350), (520, 400), (520, 535), (400, 535), (340, 400),
              (298, 300)]),
}, {"tail": (610, 170), "legA": (260, 330), "legB": (345, 310)}, fish_body, (200, 190))

(ROOT / "src/character/characters/drawings.ts").write_text(
    "/** Generated by scripts/cut-characters.py from art/source. Do not edit. */\n"
    "export interface DrawingPart {\n  x: number;\n  y: number;\n  w: number;\n  h: number;\n"
    "  /** The point it turns around. */\n  joint: [number, number];\n  /** WebP, base64. */\n  data: string;\n}\n\n"
    "export interface Drawing {\n  width: number;\n  height: number;\n  parts: Record<string, DrawingPart>;\n}\n\n"
    f"export const DRAWINGS: Record<string, Drawing> = {json.dumps(DRAWINGS, indent=2)};\n"
)
