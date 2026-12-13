"""Render the train characters (one per persona) with Blender's Python module.

Each persona in site/src/fun.ts has a toy-train character: the same chunky train body, with a colour and a
face that match its personality. Renders are transparent PNGs with a soft contact shadow; to_webp() then
writes the small WebP files the site serves from site/public/chars/.

Usage (Blender 5 runs on Python 3.11; renders on CPU, ~20 s per character):
    uv run --no-project --python 3.11 --with bpy --with pillow python art/characters.py [persona ...] [--webp-only]
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "art" / "out"
OUT = ROOT / "site" / "public" / "chars"
SIZE = 640  # render size; the site shows them at <= 200 css px (2x for retina)

# persona -> body colour, stripe colour, face
PERSONAS = {
    "dog": dict(body=(0.95, 0.94, 0.92), stripe=(0.15, 0.42, 0.85), eyes="sparkle", mouth="smile"),      # 성실한 모범생
    "sloth": dict(body=(0.78, 0.10, 0.08), stripe=(0.95, 0.94, 0.92), eyes="sleepy", mouth="frown", zzz=True),  # 지각대장
    "ghost": dict(body=(0.80, 0.84, 1.00), stripe=(0.60, 0.64, 1.00), eyes="open", mouth="o", ghost=True),  # 잠수왕
    "rocket": dict(body=(0.98, 0.45, 0.05), stripe=(0.20, 0.18, 0.22), eyes="angry", mouth="grit", puffs=True),  # 폭주기관차
    "rabbit": dict(body=(1.00, 0.80, 0.15), stripe=(0.90, 0.30, 0.25), eyes="sparkle", mouth="open", ears=True),  # 성격 급한 토끼
    "turtle": dict(body=(0.35, 0.68, 0.40), stripe=(0.95, 0.94, 0.85), eyes="closed", mouth="smile"),  # 느긋한 거북이
    "commuter": dict(body=(0.62, 0.70, 0.82), stripe=(0.25, 0.30, 0.45), eyes="open", mouth="flat"),  # 무난한 통근러
}


def mat(rgb, rough=0.45, sss=0.08, alpha=1.0, emit=0.0):
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Subsurface Weight"].default_value = sss
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = (*rgb, 1)
        b.inputs["Emission Strength"].default_value = emit
    return m


def smooth(o, bevel, sub):
    if bevel:
        bv = o.modifiers.new("b", "BEVEL")
        bv.width, bv.segments, bv.limit_method = bevel, 5, "NONE"
    sd = o.modifiers.new("s", "SUBSURF")
    sd.levels = sd.render_levels = sub
    for p in o.data.polygons:
        p.use_smooth = True


def box(loc, dims, m, bevel=0.2, sub=2, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = [d / 2 for d in dims]
    bpy.ops.object.transform_apply(scale=True)
    smooth(o, bevel, sub)
    o.data.materials.append(m)
    return o


def ball(loc, r, m, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(location=loc, radius=r, segments=48, ring_count=24)
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    return o


def arc(loc, r, thick, m, keep_lower, rot_y=0.0):
    """Half torus in the face plane: a smile (keep_lower) or a frown / closed eye."""
    bpy.ops.mesh.primitive_torus_add(location=loc, major_radius=r, minor_radius=thick,
                                     rotation=(math.radians(90), rot_y, 0))
    o = bpy.context.object
    o.data.materials.append(m)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in o.data.vertices:
        v.select = v.co.y > 0 if keep_lower else v.co.y < 0
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.delete(type="VERT")
    bpy.ops.object.mode_set(mode="OBJECT")
    return o


def train(p: dict) -> None:
    ghost = p.get("ghost", False)
    bm = mat(p["body"], 0.4, 0.0 if ghost else 0.1, alpha=0.55 if ghost else 1, emit=0.25 if ghost else 0)
    sm = mat(p["stripe"], 0.4, 0.05, alpha=0.6 if ghost else 1)
    glass = mat((0.05, 0.07, 0.12), 0.12, 0)
    white, black = mat((1, 1, 1), 0.2, 0), mat((0.03, 0.03, 0.05), 0.1, 0)
    blush, dark = mat((1, 0.42, 0.48), 0.6, 0), mat((0.18, 0.18, 0.22), 0.35, 0)

    box((0, 0.35, 1.0), (1.5, 2.6, 1.35), bm, 0.45, 3)                        # body
    ball((0, -0.95, 0.88), 0.82, bm, (0.92, 0.85, 0.82))                      # rounded nose
    box((0, 0.35, 0.55), (1.56, 2.62, 0.16), sm, 0.08, 2)                     # stripe
    box((0, -0.62, 1.38), (1.1, 0.5, 0.36), glass, 0.15, 2, (math.radians(-32), 0, 0))  # windshield
    for s in (-1, 1):                                                          # side windows, flush with the body
        box((s * 0.73, 0.55, 1.22), (0.04, 1.6, 0.3), glass, 0.015, 2)
    box((0, 0.6, 1.76), (0.5, 0.9, 0.12), dark, 0.05, 1)                      # roof unit + pantograph
    for y, a in ((0.4, 25), (0.8, -25)):
        bpy.ops.mesh.primitive_cylinder_add(location=(0, y, 1.98), radius=0.03, depth=0.42, rotation=(math.radians(a), 0, 0))
        bpy.context.object.data.materials.append(dark)
    box((0, 0.6, 2.17), (0.7, 0.08, 0.05), dark, 0.02, 1)
    for s in (-1, 1):                                                          # wheels
        for y in (-0.3, 0.6, 1.35):
            bpy.ops.mesh.primitive_cylinder_add(location=(s * 0.72, y, 0.24), radius=0.24, depth=0.16, rotation=(0, math.radians(90), 0))
            w = bpy.context.object
            w.data.materials.append(dark)
            smooth(w, 0.04, 1)

    ey, ez = -1.66, 0.95                                                       # face on the nose
    for s in (-1, 1):
        x = s * 0.3
        eyes = p["eyes"]
        if eyes == "closed":
            arc((x, ey - 0.05, ez), 0.1, 0.025, black, keep_lower=True)
        else:
            ball((x, ey, ez), 0.17, white, (1, 0.55, 1.15))
            if eyes == "sleepy":
                ball((x, ey - 0.02, ez + 0.06), 0.185, bm, (1.05, 0.62, 0.75))
                ball((x, ey - 0.09, ez - 0.07), 0.07, black, (1, 0.5, 0.7))
            else:
                big = 0.11 if eyes == "sparkle" else 0.095
                ball((x, ey - 0.08, ez - 0.02), big, black, (1, 0.6, 1.1))
                ball((x + 0.04, ey - 0.15, ez + 0.04), 0.035, white)
                if eyes == "sparkle":
                    ball((x - 0.03, ey - 0.16, ez - 0.05), 0.018, white)
                if eyes == "angry":                                              # slanted brows
                    box((x, ey - 0.08, ez + 0.2), (0.26, 0.05, 0.06), black, 0.02, 1, (0, s * math.radians(-22), 0))
        ball((s * 0.52, ey + 0.12, ez - 0.25), 0.1, blush, (1, 0.4, 0.6))

    mz = ez - 0.3
    mouth = p["mouth"]
    if mouth in ("smile", "frown"):
        arc((0, ey + 0.02, mz), 0.1, 0.022, black, keep_lower=mouth == "smile")
    elif mouth == "o":
        bpy.ops.mesh.primitive_torus_add(location=(0, ey + 0.02, mz), major_radius=0.06, minor_radius=0.02, rotation=(math.radians(90), 0, 0))
        bpy.context.object.data.materials.append(black)
    elif mouth == "open":
        ball((0, ey + 0.03, mz), 0.09, black, (1.2, 0.5, 0.8))
    elif mouth == "grit":
        box((0, ey - 0.02, mz), (0.24, 0.05, 0.09), white, 0.02, 1)
        box((0, ey - 0.04, mz), (0.26, 0.04, 0.012), black, 0.004, 1)
    elif mouth == "flat":
        box((0, ey - 0.02, mz), (0.16, 0.04, 0.035), black, 0.015, 1)

    if p.get("zzz"):                                                           # sleepy bubbles
        for dx, dz, r in ((0.55, 2.0, 0.09), (0.8, 2.3, 0.12), (1.1, 2.65, 0.15)):
            ball((dx, -0.6, dz), r, white)
    if p.get("puffs"):                                                         # steam puffs behind the roof
        for dx, dy, dz, r in ((-0.2, 1.4, 2.0, 0.22), (0.15, 1.75, 2.35, 0.28), (-0.1, 2.15, 2.75, 0.34)):
            ball((dx, dy, dz), r, mat((0.95, 0.95, 0.97), 0.8, 0))
    if p.get("ears"):                                                          # rabbit ears on the roof
        for s in (-1, 1):
            e = ball((s * 0.32, -0.15, 2.05), 0.16, bm, (0.7, 0.55, 2.3))
            e.rotation_euler = (math.radians(-12), s * math.radians(12), 0)
            i = ball((s * 0.32, -0.22, 2.05), 0.1, blush, (0.55, 0.3, 1.9))
            i.rotation_euler = e.rotation_euler


def render(name: str) -> Path:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    train(PERSONAS[name])
    bpy.ops.mesh.primitive_plane_add(size=30)
    bpy.context.object.is_shadow_catcher = True
    bpy.ops.object.camera_add(location=(4.3, -7.8, 4.2))
    cam = bpy.context.object
    sc.camera = cam
    tgt = bpy.data.objects.new("t", None)
    tgt.location = (0, 0.15, 1.05)
    sc.collection.objects.link(tgt)
    c = cam.constraints.new("TRACK_TO")
    c.target, c.track_axis, c.up_axis = tgt, "TRACK_NEGATIVE_Z", "UP_Y"
    cam.data.lens = 50
    for loc, e, size in (((-4, -6, 7), 1600, 6), ((6, -4, 4), 550, 4), ((0, 5, 6), 500, 5)):
        light = bpy.data.lights.new("l", "AREA")
        light.energy, light.size = e, size
        o = bpy.data.objects.new("l", light)
        o.location = loc
        sc.collection.objects.link(o)
        t = o.constraints.new("TRACK_TO")
        t.target, t.track_axis, t.up_axis = tgt, "TRACK_NEGATIVE_Z", "UP_Y"
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (1, 0.97, 0.92, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    sc.world = w
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = -1.1  # keep body colours saturated under the bright key light
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / f"{name}.png"
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    return path


def solid_mask(im):
    """Opaque parts of the train itself, which the edge fade must never cut."""
    return im.getchannel("A").point(lambda a: 255 if a > 200 else 0)


def edge_blur(im) -> int:
    return max(6, min(im.size) // 22)


def to_webp(png: Path) -> Path:
    from PIL import Image

    im = Image.open(png).convert("RGBA")
    # Crop to the train itself (alpha > 50%), not to the faint contact shadow that spans the frame.
    solid = im.getchannel("A").point(lambda a: 255 if a > 128 else 0).getbbox()
    pad = int(0.06 * max(solid[2] - solid[0], solid[3] - solid[1]))
    im = im.crop((max(0, solid[0] - pad), max(0, solid[1] - pad), min(im.width, solid[2] + pad), min(im.height, solid[3] + pad)))
    side = max(im.size)
    # Keep the contact shadow only right around the train: the shadow catcher also greys the whole floor a
    # little, which would show as a faint box on light backgrounds.
    from PIL import ImageChops, ImageFilter

    near = solid_mask(im).filter(ImageFilter.GaussianBlur(edge_blur(im))).point(lambda a: min(255, a * 3))
    im.putalpha(ImageChops.darker(im.getchannel("A"), ImageChops.lighter(near, solid_mask(im))))
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, side - im.height))
    sq = sq.resize((400, 400), Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{png.stem}.webp"
    sq.save(out, "WEBP", quality=82, method=6)
    return out


if __name__ == "__main__":
    names = [a for a in sys.argv[1:] if a in PERSONAS] or list(PERSONAS)
    webp_only = "--webp-only" in sys.argv  # re-encode art/out/*.png without rendering again
    for n in names:
        out = to_webp(RAW / f"{n}.png" if webp_only else render(n))
        print(f"{n}: {out.relative_to(ROOT)} {out.stat().st_size // 1024} KB")
