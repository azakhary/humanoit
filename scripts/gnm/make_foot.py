"""Build the toed foot that replaces the GNM body below the ankle.

Inputs: Google GNM gnm_body.npz (Apache 2.0) for the ankle loop, the leg
above the malleoli and the joints, and Humanoit's lower-leg package
(BodyParts3D, CC BY 4.0) for the joints of the forefoot. No MetaHuman data is
read. foot_sculpt.py holds the shape. The topology, nail beds, weights and
pose correctives are made here.

    python scripts/gnm/make_foot.py gnm_body.npz lower-leg.bin src/gnm/foot-asset.json
"""
import json
import struct
import sys
import zlib
from collections import defaultdict

import numpy as np

from foot_sculpt import CAP, LEG, TOE, TOES, WEB, Sculpt, bell, bones, smooth, unit

# Body rings share the 36 vertices of the GNM ankle loop. Index 0 is the
# medial edge, 1..17 run over the instep and 19..35 return under the sole.
RING = 36
# Forefoot ring segments over each toe, and web vertices between toes.
SEGMENTS = (5, 3, 3, 3, 4)
WALLS = (3, 2, 2, 2)
# Body rings below the loop: centre a, h and the turn of the ring's front from
# forward to up, degrees.
STATIONS = ((52, 122, 3), (52, 111, 8), (52, 101, 14), (52.5, 91, 21), (54, 81, 28), (56.5, 71.5, 35),
            (60, 62.5, 42), (64.5, 54.5, 49), (70, 47.5, 56), (76.5, 41.5, 62.5), (84, 36.5, 68.5),
            (92, 32.5, 74), (101, 29, 79), (111, 26.5, 83), (121, 24.5, 86), (131, 23, 88), (141, 21.5, 90),
            (151, 20.5, 90), (161, 19.5, 90), (171, 18.5, 90), (180.5, 18, 90))
# Toe rings, in units of the stations of the sculpt.
RINGS = (2.35, 2.75, 3.25, 3.65, 4.0, 4.35, 4.75, 5.25, 5.75, 6.2, 6.6, 7.0)
HALLUX_RINGS = (2.3, 2.65, 3.0, 3.4, 3.7, 4.0, 4.3, 4.65, 5.0, 5.33, 5.67, 6.0)
CAP_ANGLES = (24, 47, 67)
# Nail beds: length, half width and how far the free edge stops behind the tip.
NAILS = ((15.0, 8.3, 2.6), (8.8, 5.0, 1.7), (8.2, 4.7, 1.7), (7.5, 4.4, 1.6), (6.0, 3.9, 1.6))
# The atlas foot against a standing GNM foot, and flesh behind the heel bone.
ATLAS_SCALE, HEEL_FLESH = 1.07, 6
# Direction of the foot in the GNM template, degrees outwards.
YAW = 7.5
# Poses that receive a corrective shape: bones, local axis, degrees.
FLEX, ROLL, TURN = 2, 1, 0
CORRECTIVES = (
    ('foot', FLEX, (-48, -24, 26)), ('foot', ROLL, (-20, 32)), ('foot', TURN, (-24, 30)),
    ('ball', FLEX, (-22, 24, 48)), ('_01', FLEX, (-24, 28, 56)), ('_02', FLEX, (-44, -22, 18)))


def read_leg(path):
    with open(path, 'rb') as file:
        raw = zlib.decompress(file.read(), -15)
    assert raw[:4] == b'LEG1', 'Unknown lower-leg package.'
    at, parts = 4, {}
    while at < len(raw):
        end = raw.index(0, at)
        name, at = raw[at:end].decode(), end + 1
        nv, ni = struct.unpack_from('<II', raw, at)
        at += 8
        parts[name] = np.frombuffer(raw, '<i2', nv * 3, at).reshape(-1, 3) / 32000.
        at += nv * 6 + ni * 2
    return parts


def ends(v):
    """Proximal and distal end of a long bone of the forefoot."""
    c = v.mean(0)
    axis = np.linalg.svd(v - c)[2][0]
    if axis[2] < 0:
        axis = -axis
    t = (v - c) @ axis
    return v[t < np.percentile(t, 8)].mean(0), v[t > np.percentile(t, 92)].mean(0)


def atlas_joints(parts):
    """How far forward each toe's two joints lie, heel to second toe."""
    heel = parts['calcaneus'][np.argmin(parts['calcaneus'][:, 2])]
    axis = ends(parts['distal2'])[1] - heel
    axis[1] = 0
    axis /= np.linalg.norm(axis)
    forward = lambda p: float((p - heel) @ axis) * 1000 * ATLAS_SCALE + HEEL_FLESH
    out = []
    for i in range(1, 6):
        base, head = ends(parts['proximal%d' % i])
        following = ends(parts['distal1' if i == 1 else 'middle%d' % i])[0]
        out.append((forward((ends(parts['metatarsal%d' % i])[1] + base) / 2), forward((head + following) / 2)))
    return out


def ankle_loop(quads, v):
    """The ordered left edge loop just above the malleoli."""
    faces = defaultdict(set)
    near = defaultdict(set)
    for i, f in enumerate(quads):
        for k in range(4):
            a, b = int(f[k]), int(f[(k + 1) % 4])
            faces[frozenset((a, b))].add(i)
            near[a].add(b)
            near[b].add(a)

    def walk(a, b):
        loop = [a, b]
        while len(loop) <= RING:
            p, c = loop[-2:]
            used = faces[frozenset((p, c))]
            step = [x for x in near[c] if x != p and not faces[frozenset((c, x))] & used]
            if len(step) != 1:
                return None
            if step[0] == loop[0]:
                return loop if len(loop) == RING else None
            loop.append(step[0])

    for a in range(len(v)):
        if v[a, 0] > 0 and .129 < v[a, 1] < .136:
            for b in sorted(near[a]):
                if abs(v[b, 1] - v[a, 1]) < .004:
                    loop = walk(a, b)
                    if loop and .128 < v[loop, 1].mean() < .139:
                        return loop
    raise SystemExit('The GNM ankle loop was not found.')


def order_loop(loop, v):
    """Start at the medial edge and run across the front first."""
    loop = list(loop)
    start = int(np.argmin(v[loop, 0]))
    loop = loop[start:] + loop[:start]
    if v[loop[RING // 4], 2] < v[loop[-RING // 4], 2]:
        loop = loop[:1] + loop[:0:-1]
    return loop


def below(loop, quads, v):
    """Faces and vertices of the GNM foot under the loop."""
    ring = set(loop)
    touching = defaultdict(list)
    for i, f in enumerate(quads):
        for a in f:
            touching[int(a)].append(i)
    seed = int(min((i for i in range(len(v)) if v[i, 0] > 0), key=lambda i: v[i, 1]))
    seen, verts, queue = set(), {seed}, [seed]
    while queue:
        a = queue.pop()
        for i in touching[a]:
            if i in seen:
                continue
            seen.add(i)
            for b in map(int, quads[i]):
                if b not in verts and b not in ring:
                    verts.add(b)
                    queue.append(b)
    assert max(v[i, 1] for i in verts) < .15, 'The loop does not close the foot.'
    return sorted(seen), sorted(verts)


class Frame:
    """Foot frame in millimetres against the GNM template in metres."""

    def __init__(self, heel):
        c, s = np.cos(np.radians(YAW)), np.sin(np.radians(YAW))
        # Columns: forward, lateral, up.
        self.axes = np.array([[s, c, 0], [0, 0, 1], [c, -s, 0]])
        self.origin = np.array([heel[0] + .0005, 0, heel[2]])

    def world(self, p):
        return np.asarray(p) @ self.axes.T / 1000 + self.origin

    def local(self, p):
        return (np.asarray(p) - self.origin) @ self.axes * 1000


def leg_surface(quads, points):
    """Radial distance to the published leg between the ankle and the calf."""
    centre = np.array(LEG)
    heights, turns = np.arange(84, 153, 3.), np.linspace(-np.pi, np.pi, 73)
    near = points[quads]
    near = near[(near[..., 2].min(1) < 156) & (near[..., 2].max(1) > 80) & (np.abs(near[..., 1] - LEG[1]).max(1) < 70)]
    a = np.concatenate([near[:, 0], near[:, 0]])
    e1 = np.concatenate([near[:, 1], near[:, 2]]) - a
    e2 = np.concatenate([near[:, 2], near[:, 3]]) - a
    table = np.empty((len(heights), len(turns)))
    for i, h in enumerate(heights):
        for j, t in enumerate(turns):
            d = np.array([np.cos(t), np.sin(t), 0])
            p = np.cross(d, e2)
            det = (e1 * p).sum(1)
            ok = np.abs(det) > 1e-12
            inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
            s = np.array([*centre, h]) - a
            u, q = (s * p).sum(1) * inv, np.cross(s, e1)
            w, r = (q @ d) * inv, (e2 * q).sum(1) * inv
            hit = ok & (u >= -1e-6) & (w >= -1e-6) & (u + w <= 1 + 1e-6) & (r > 0)
            assert hit.any(), 'A ray missed the GNM leg.'
            table[i, j] = r[hit].max()

    def distance(x):
        q = x[:, :2] - centre
        r, t = np.hypot(*q.T), np.arctan2(q[:, 1], q[:, 0])
        y = np.clip((x[:, 2] - heights[0]) / 3, 0, len(heights) - 1.001)
        z = (t + np.pi) / (2 * np.pi) * 72
        i, j = y.astype(int), np.minimum(z.astype(int), 71)
        f, g = y - i, z - j
        return r - ((table[i, j] * (1 - g) + table[i, j + 1] * g) * (1 - f)
                    + (table[i + 1, j] * (1 - g) + table[i + 1, j + 1] * g) * f)

    return distance


def shoot(sculpt, origin, directions, reach=130):
    """First crossing of the sculpt from the inside."""
    r = np.arange(2, reach, 2.)
    value = sculpt((origin + r[None, :, None] * directions[:, None]).reshape(-1, 3)).reshape(len(directions), -1)
    first = (value > 0).argmax(1)
    assert (value > 0).any(1).all(), 'A ray never left the sculpt.'
    hi, lo = r[first], np.where(first > 0, r[first - 1], 0)
    for _ in range(12):
        mid = (lo + hi) / 2
        out = sculpt(origin + mid[:, None] * directions) > 0
        hi, lo = np.where(out, mid, hi), np.where(out, lo, mid)
    return origin + hi[:, None] * directions


def catmull_clark(v, faces):
    """One subdivision step of an open polygon mesh."""
    v = np.asarray(v)
    centre = np.array([v[f].mean(0) for f in faces])
    edges = defaultdict(list)
    for i, f in enumerate(faces):
        for k in range(len(f)):
            edges[tuple(sorted((f[k], f[(k + 1) % len(f)])))].append(i)
    keys = list(edges)
    mid = np.array([v[list(e)].mean(0) for e in keys])
    n = len(v)
    index = {e: n + i for i, e in enumerate(keys)}
    out = []
    for i, f in enumerate(faces):
        c = n + len(keys) + i
        for k in range(len(f)):
            e1 = index[tuple(sorted((f[k], f[(k + 1) % len(f)])))]
            e0 = index[tuple(sorted((f[k - 1], f[k])))]
            out.append([f[k], e1, c, e0])
    # Positions settle on the sculpt afterwards, so the cage is only split.
    return np.vstack([v, mid, centre]), out, index


class Cage:
    """The authored topology: ankle to web rings, five toes and their webs."""

    def __init__(self, sculpt, loop):
        self.v, self.f, self.owner = [], [], []
        ring = [self.add(p) for p in loop]
        self.loop = ring
        cuts = np.cumsum((0,) + SEGMENTS)
        edge = self.toe_edges()
        # Where each vertex of a half ring sits across the forefoot.
        fore_l = np.interp(np.arange(cuts[-1] + 1), cuts, edge)
        share = (fore_l - fore_l[0]) / (fore_l[-1] - fore_l[0])
        for n, (a, h, psi) in enumerate(STATIONS):
            ring = self.bridge(ring, self.section(sculpt, a, h, np.radians(psi), n, share))
        top, bottom = self.web_line(cuts, fore_l)
        fore = top + bottom[-2:0:-1]
        ring = self.bridge(ring, fore)
        web = self.web_points()
        walls = []
        for i, count in enumerate(WALLS):
            hi, lo = self.v[top[cuts[i + 1]]], self.v[bottom[cuts[i + 1]]]
            walls.append([self.add(self.between(hi, lo, web[i], (k + 1) / (count + 1))) for k in range(count)])
        self.toes = []
        for i in range(5):
            a, b = cuts[i], cuts[i + 1]
            cell = top[a:b + 1] + (walls[i] if i < 4 else [])
            cell += [bottom[j] for j in range(b, a - 1, -1) if j not in (0, cuts[-1])]
            cell += walls[i - 1][::-1] if i else []
            self.toes.append(self.toe(sculpt.toes[i], i, cell))

    def add(self, p, owner=-1):
        self.v.append(np.asarray(p, float))
        self.owner.append(owner)
        return len(self.v) - 1

    def bridge(self, a, b):
        n = len(a)
        self.f += [[a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]] for k in range(n)]
        return b

    @staticmethod
    def toe_edges():
        rows = [toe[2] for toe in TOE]
        inner = [(a[1] + a[3] + b[1] - b[3]) / 2 for a, b in zip(rows, rows[1:])]
        return [rows[0][1] - rows[0][3] - 1.5, *inner, rows[4][1] + rows[4][3] + 1.5]

    @staticmethod
    def web_points():
        """Front of each web: a, l, h."""
        out = []
        for a, b, reach in zip(TOE, TOE[1:], WEB):
            m = (np.array(a[2][:3]) + np.array(b[2][:3])) / 2
            out.append(m + [3 + reach, 0, 0])
        return out

    @staticmethod
    def between(hi, lo, front, t):
        p = hi * (1 - t) + lo * t
        w = np.sin(np.pi * t)
        return np.array([p[0] * (1 - w) + front[0] * w, p[1], p[2]])

    def section(self, sculpt, a, h, psi, n, share):
        up = np.array([np.cos(psi), 0, np.sin(psi)])
        th = np.pi - 2 * np.pi * np.arange(180) / 180
        d = np.outer(np.cos(th), [0, 1, 0]) + np.outer(np.sin(th), up)
        # The forefoot rings lean back towards the little toe with the joints.
        lean = .36 * smooth(9, 19, n)
        d[:, 0] -= lean * d[:, 1]
        p = shoot(sculpt, np.array([a, -8 + 12 * smooth(3, 15, n), h]), unit(d))
        ids = []
        even = np.linspace(0, 1, RING // 2 + 1)
        wide = even + (share - even) * smooth(12, 20, n)
        for half in (np.arange(91), np.arange(180, 89, -1)):
            q = p[half % 180]
            arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
            by_angle, by_arc = np.linspace(0, 90, 19), np.interp(wide * arc[-1], arc, np.arange(91))
            at = by_angle + (by_arc - by_angle) * smooth(-1, 6, n)
            ids.append(np.stack([np.interp(at, np.arange(91), q[:, c]) for c in range(3)], 1))
        points = np.vstack([ids[0], ids[1][-2:0:-1]])
        return [self.add(x) for x in points]

    def web_line(self, cuts, fore_l):
        web = self.web_points()
        front = np.interp(fore_l, [fore_l[0], *(w[1] for w in web), fore_l[-1]],
                          [web[0][0] - 6, *(w[0] - 5 for w in web), web[3][0] - 15])
        axis = [toe[2] for toe in TOE]
        crown = np.interp(fore_l, [t[1] for t in axis], [t[2] + t[4] for t in axis])
        floor = np.interp(fore_l, [t[1] for t in axis], [t[2] - t[5] for t in axis])
        top, bottom = [], []
        for j, (l, a) in enumerate(zip(fore_l, front)):
            if j in (0, cuts[-1]):
                end = self.add([a, l, (crown[j] + floor[j]) / 2])
                top.append(end)
                bottom.append(end)
                continue
            dip = 3.5 if j in cuts else 0
            top.append(self.add([a, l, crown[j] - dip]))
            bottom.append(self.add([a, l, floor[j] + dip]))
        return top, bottom

    def toe(self, tube, i, cell):
        def frame(s):
            s = np.array([s])
            return [tube.at(s, t)[0] for t in (tube.p, tube.side, tube.above, tube.t, tube.size)]

        n = len(cell)
        # Start untwisted from the outline of the cell and even out along the toe.
        c, side, above, _, size = frame(tube.mark(2.0))
        q = np.array([self.v[j] for j in cell]) - c
        raw = np.unwrap(np.arctan2(q @ above / size[1], q @ side / size[0]))
        step = -2 * np.pi / n
        phase = np.mean(raw - step * np.arange(n))
        level = phase + step * np.arange(n)
        previous, loops = cell, [cell]

        def ring(at, grow, ahead, blend):
            ids = []
            for th in raw + (level - raw) * blend:
                x, y = np.cos(th), np.sin(th)
                c, side, above, along, size = frame(at(x))
                hgt = size[1] if y > 0 else size[2]
                r = grow * (abs(x / size[0]) ** tube.power + abs(y / hgt) ** tube.power) ** (-1 / tube.power)
                ids.append(self.add(c + ahead * along + r * (x * side + y * above), i))
            return ids

        # The webs lie on a slanted line. Rings start along it, just past the
        # web on either side, and turn square to the toe before its knuckle.
        marks = [tube.mark(u) for u in (HALLUX_RINGS if i == 0 else RINGS)]
        square = tube.mark(3.65)
        web = self.web_points()
        edge = [tube.nearest(web[j][None])[0] if 0 <= j < 4 else None for j in (i - 1, i)]
        edge = [e if e is not None else tube.mark(1.9) - (0 if i == 0 else 4) for e in edge]
        margin = 2.2 / np.linalg.norm(np.diff(tube.p, axis=0), axis=1).mean()

        def slanted(s, x):
            if s >= square:
                return s
            first = edge[0] + (edge[1] - edge[0]) * (np.clip(x, -1, 1) + 1) / 2 + margin
            return first + (s - marks[0]) / (square - marks[0]) * (square - first)

        for k, s in enumerate(marks):
            previous = self.bridge(previous, ring(lambda x, s=s: slanted(s, x), 1, 0, min(1, (k + 1) / 4)))
            loops.append(previous)
        for deg in CAP_ANGLES:
            e = np.radians(deg)
            previous = self.bridge(previous, ring(lambda x: len(tube.p) - 1, np.cos(e), CAP[i] * np.sin(e), 1))
            loops.append(previous)
        self.f.append(list(previous))
        return dict(loops=loops, tube=tube, mark=tube.mark)


class Surface:
    """The split cage and its neighbourhood."""

    def __init__(self, cage):
        base = len(cage.v)
        self.v, self.f, edges = catmull_clark(cage.v, cage.f)
        self.rim = []
        for k in range(RING):
            a, b = cage.loop[k], cage.loop[(k + 1) % RING]
            self.rim += [a, edges[tuple(sorted((a, b)))]]
        owner = np.full(len(self.v), -1)
        owner[:base] = cage.owner
        for (a, b), j in edges.items():
            owner[j] = max(cage.owner[a], cage.owner[b])
        for k, f in enumerate(cage.f):
            owner[base + len(edges) + k] = max(cage.owner[j] for j in f)
        self.owner = owner
        near = [set() for _ in self.v]
        for f in self.f:
            for k in range(4):
                near[f[k]].add(f[(k + 1) % 4])
                near[f[(k + 1) % 4]].add(f[k])
        self.count = np.array([len(s) for s in near])
        self.near = np.concatenate([sorted(s) for s in near])
        self.at = np.repeat(np.arange(len(near)), self.count)
        self.faces = np.array(self.f)
        self.free = np.ones(len(self.v), bool)
        self.free[self.rim] = False

    def mean(self, x):
        out = np.zeros_like(x)
        np.add.at(out, self.at, x[self.near])
        return out / self.count.reshape(-1, *[1] * (x.ndim - 1))

    def normals(self, v):
        f = self.faces
        n = np.zeros_like(v)
        each = np.cross(v[f[:, 2]] - v[f[:, 0]], v[f[:, 3]] - v[f[:, 1]])
        for k in range(4):
            np.add.at(n, f[:, k], each)
        return unit(n)

    def settle(self, sculpt, v, rounds, slide, active=None, target=None):
        """Bring vertices onto the sculpt while they slide to even spacing.

        slide is the share of the tangential pull per round. target holds
        offsets to the neighbours' mean that the spacing should keep.
        """
        v = v.copy()
        active = self.free if active is None else active & self.free
        ids = np.flatnonzero(active)
        owner = self.owner[ids]
        g = None
        for n in range(rounds):
            if n % 4 == 0 or n >= rounds - 2:
                value, g = sculpt.gradient(v[ids], owner)
            else:
                value = sculpt(v[ids], owner)
            square = np.maximum((g * g).sum(1), .04)
            v[ids] -= np.clip(value / square, -4, 4)[:, None] * g
            if n < rounds - 2:
                pull = self.mean(v) - v
                if target is not None:
                    pull = pull - target
                pull = pull[ids]
                axis = unit(g)
                pull -= (pull * axis).sum(1)[:, None] * axis
                v[ids] += slide[ids, None] * pull
        return v


def soften(surface, v, mask, rounds, amount=.5):
    for _ in range(rounds):
        for a in (amount, -amount * 1.02):
            v = v + (a * mask * surface.free)[:, None] * (surface.mean(v) - v)
    return v


def diffuse(surface, v, rounds):
    for _ in range(rounds):
        v = v + .5 * surface.free[:, None] * (surface.mean(v) - v)
    return v


def rest_frames(joints, knee):
    """Bone axes of the editor skeleton; see bindFrames in src/gnm/rig.js."""
    def frame(x, y):
        x = unit(x)
        z = unit(np.cross(x, y))
        return np.stack([x, np.cross(z, x), z], 1)

    up = np.array([0, 0, 1.])
    back = np.array([-np.cos(np.radians(YAW)), np.sin(np.radians(YAW)), 0])
    level = lambda p: unit(p * [1, 1, 0])
    out = {'foot': frame(knee - joints['foot'], back), 'ball': frame(level(joints['ball'] - joints['foot']), up)}
    for toe in TOES:
        ray = level(joints[toe + '_02'] - joints[toe + '_01'])
        out[toe + '_01'] = out[toe + '_02'] = frame(ray, up)
    return out


def turn(axis, degrees):
    r = np.radians(degrees)
    c, s = np.cos(r), np.sin(r)
    i, j = [(1, 2), (2, 0), (0, 1)][axis]
    m = np.eye(3)
    m[i, i] = m[j, j] = c
    m[i, j], m[j, i] = -s, s
    return m


def skin_weights(surface, v, joints, toes):
    """Weights from the joints: broad at the ankle, oblique at the ball."""
    a, l, h = v.T
    n = surface.normals(v)
    under = smooth(.25, -.45, n[:, 2]) * smooth(24, 10, h)
    front = smooth(58, 92, a)
    calf = smooth(54 + 14 * front, 119, h)
    mtp = np.array([joints[t + '_01'] for t in TOES])
    line = np.interp(l, mtp[:, 1], mtp[:, 0])
    ball = smooth(-17 + 7 * under, 9 + 6 * under, a - line) * (1 - calf)
    # The skin over the knuckles follows the nearest rays, blended at the webs.
    share = np.zeros((len(v), 5))
    second = np.zeros((len(v), 5))
    for i, toe in enumerate(toes):
        tube = toe['tube']
        s = tube.nearest(v)
        c, size = tube.at(s, tube.p), tube.at(s, tube.size)
        across = (v - c)[:, 1] / size[:, 0]
        share[:, i] = np.exp(-1.6 * across ** 2) + 1e-9
        step = np.linalg.norm(np.diff(tube.p, axis=0), axis=1).mean()
        along = (s - tube.mark(2.0)) * step
        own = np.where(surface.owner == i, smooth(-1, 7, along), 0)
        toe['own'] = own
        end = s >= len(tube.p) - 1.001
        beyond = np.where(end, 20, 0)
        second[:, i] = smooth(-5.5, 5.5, (s - tube.mark(4.0)) * step + beyond)
    share /= share.sum(1, keepdims=True)
    for i, toe in enumerate(toes):
        mine = surface.owner == i
        fade = toe['own'][mine][:, None]
        single = np.eye(5)[i]
        share[mine] = share[mine] * (1 - fade) + single * fade
    reach = a[:, None] - mtp[None, :, 0]
    first = share * smooth(-5 + 12 * under[:, None], 15 + 9 * under[:, None], reach)
    out = {'calf': calf}
    rest = 1 - calf - ball
    taken = first.sum(1)
    ball = ball * (1 - taken)
    rest = rest * (1 - taken)
    for i, toe in enumerate(TOES):
        both = first[:, i] * (1 - calf)
        out[toe + '_01'] = both * (1 - second[:, i])
        out[toe + '_02'] = both * second[:, i]
    out['ball'], out['foot'] = ball, rest
    keys = sorted(out)
    table = np.stack([out[k] for k in keys], 1)
    table = np.maximum(table, 0)
    table /= table.sum(1, keepdims=True)
    for _ in range(3):
        table = table * .5 + surface.mean(table) * .5
    table[table < .002] = 0
    return keys, table / table.sum(1, keepdims=True), share


def details(surface, v, joints, toes):
    """Tendons, knuckles and nail beds as small offsets along the normal."""
    n = surface.normals(v)
    a, l, h = v.T
    push = np.zeros(len(v))
    upward = np.clip(n[:, 2] * 1.4 - .2, 0, 1)
    # Extensor tendons fan from the ankle to the toe knuckles.
    root = ((104, -15), (108, -3), (108, 3), (106, 8), (102, 13))
    for i, toe in enumerate(TOES):
        p, q = np.array(root[i], float), joints[toe + '_01'][:2]
        d = q - p
        u = np.clip(((a - p[0]) * d[0] + (l - p[1]) * d[1]) / (d @ d), 0, 1)
        off = np.hypot(a - p[0] - u * d[0], l - p[1] - u * d[1])
        push += (.75, .38, .34, .3, .22)[i] * bell(off / 3.6) * upward * smooth(.05, .4, u) * smooth(1, .72, u)
    nails = {}
    for i, toe in enumerate(toes):
        tube, mine = toe['tube'], surface.owner == i
        last = len(tube.p) - 1
        s = tube.nearest(v)
        c = tube.at(s, tube.p)
        side, above = unit(tube.at(s, tube.side)), unit(tube.at(s, tube.above))
        q = v - c
        x, y = (q * side).sum(1), (q * above).sum(1)
        step = np.linalg.norm(np.diff(tube.p, axis=0), axis=1).mean()
        e = (s - last) * step + np.where(s >= last - 1e-6, (q @ tube.t[-1]), 0)
        length, half, back = NAILS[i]
        end = CAP[i] - back
        across, along = x / half, 2 * (e - (end - length)) / length - 1
        r = np.where(mine & (y > 0), (np.abs(across) ** 4 + np.abs(along) ** 4) ** .25, 9)
        size = 1 if i == 0 else .62
        # A plate with a shallow crown, sunk behind and at its sides.
        plate = smooth(1.05, .86, r)
        fold = bell((r - 1.16) / .15) * smooth(1.02, .7, along)
        push += size * (.42 * plate - .5 * fold + .28 * bell((r - 1.5) / .18) * smooth(.9, .3, along) * mine)
        nails[TOES[i]] = np.flatnonzero(r < .97)
        # Loose skin over the knuckle, pulled into two shallow folds.
        knuckle = (s - tube.mark(4.0)) * step
        cover = np.where(mine, smooth(.1, .8, y / tube.at(s, tube.size)[:, 1]), 0)
        for at in (-1.9, 1.9):
            push -= .2 * bell((knuckle - at) / 1.1) * cover
    return v + n * push[:, None], nails


def corrective_shapes(surface, base, joints, frames, keys, table, share, leg):
    """Rest-space offsets that put the skinned foot on the posed sculpt."""
    spacing = surface.mean(base) - base
    moving = {b: table[:, keys.index(b)] for b in keys}
    out = []
    for bone, axis, samples in CORRECTIVES:
        names = [t + bone for t in TOES] if bone[0] == '_' else [bone]
        beyond = {'foot': 1 - moving['calf'], 'ball': 1 - moving['calf'] - moving['foot'],
                  '_01': sum(moving[t + k] for t in TOES for k in ('_01', '_02')),
                  '_02': sum(moving[t + '_02'] for t in TOES)}[bone]
        # Only the blended belt around the joint can lose its shape.
        belt = (beyond > .003) & (beyond < .997)
        for _ in range(5):
            belt |= surface.mean(belt.astype(float)) > 0
        fade = belt.astype(float)
        for _ in range(4):
            fade = np.minimum(fade, .4 * fade + .6 * surface.mean(fade))
        for degrees in sorted(samples, key=abs):
            angles = {b: frames[b] @ turn(axis, degrees) @ frames[b].T for b in names}
            transforms = bones(angles, joints)
            r = np.einsum('vb,bij->vij', table, np.array([transforms[k][0] for k in keys]))
            t = table @ np.array([transforms[k][1] for k in keys])
            skinned = np.einsum('vij,vj->vi', r, base) + t
            sculpt = Sculpt(transforms, leg)
            slide = np.where(surface.owner >= 0, .16, .3)
            solid = surface.settle(sculpt, skinned, 18, slide, belt,
                                   np.einsum('vij,vj->vi', r, spacing))
            # Skin spreads a crease. Diffuse the posed shape, less what the
            # same diffusion would take off the resting one.
            # The skin over the heel cord folds deepest, on tiptoe.
            pointed = bone == 'foot' and axis == FLEX and degrees < 0
            rounds = 64 if pointed else 16 if bone == 'foot' else 4
            lost = np.einsum('vij,vj->vi', r, diffuse(surface, base, rounds) - base)
            solid = solid + fade[:, None] * (diffuse(surface, solid, rounds) - solid - lost)
            delta = np.linalg.solve(r, (solid - skinned)[..., None])[..., 0] * fade[:, None]
            size = np.linalg.norm(delta, axis=1)
            print('  %s axis %d %+d: moved up to %.1f mm, %d vertices' % (bone, axis, degrees, size.max(), (size > .05).sum()))
            for i, name in enumerate(names):
                part = delta * share[:, i:i + 1] if len(names) > 1 else delta
                out.append((name, axis, degrees, part))
    return out


def main(gnm_path, leg_path, out_path):
    gnm = np.load(gnm_path, allow_pickle=False)
    published = gnm['template_vertex_positions'].astype(float)
    quads = gnm['quads']
    names = [str(n) for n in gnm['joint_names']]
    joint = lambda n: gnm['template_joint_positions'][names.index(n)].astype(float)
    loop = order_loop(ankle_loop(quads, published), published)
    old_faces, old_verts = below(loop, quads, published)
    old = published[old_verts]
    low = old[(old[:, 1] > .02) & (old[:, 1] < .04)]
    frame = Frame(low[np.argmin(low[:, 2])])
    points = frame.local(published)
    leg = leg_surface(quads[(published[quads][..., 0] > 0).all(1)], points)

    sculpt = Sculpt(leg=leg)
    cage = Cage(sculpt, points[loop])
    surface = Surface(cage)
    toes = cage.toes
    v = surface.v
    for k in range(RING):
        v[surface.rim[2 * k + 1]] = (v[surface.rim[2 * k]] + v[surface.rim[(2 * k + 2) % (2 * RING)]]) / 2
    # Faces look away from the sculpt.
    sample = surface.normals(v)
    _, g = sculpt.gradient(v, surface.owner)
    if ((sample * g).sum(1) > 0).mean() < .5:
        surface.f = [f[::-1] for f in surface.f]
        surface.faces = np.array(surface.f)
    slide = np.where(surface.owner >= 0, .1, .45)
    v = surface.settle(sculpt, v, 40, slide)
    # Unions leave faint seams on the broad forms. Toes keep theirs.
    v = soften(surface, v, np.where(surface.owner >= 0, .15, 1), 6)

    atlas = atlas_joints(read_leg(leg_path))
    joints = {'foot': frame.local(joint('left_foot'))}
    for i, toe in enumerate(TOES):
        tube = toes[i]['tube']
        # Along the ray as in the atlas, centred in the flesh of the toe.
        metatarsal = np.array([np.interp(atlas[i][0], tube.p[:, 0], tube.p[:, c]) for c in range(3)])
        joints[toe + '_01'], joints[toe + '_02'] = metatarsal, tube.p[int(round(tube.mark(4.0)))].copy()
        joints[toe + '_03'] = tube.p[-1] + tube.t[-1] * (CAP[i] - 3)
        print('%-9s MTP %.1f mm from the heel, IP %.1f (atlas %.1f)' % (toe, metatarsal[0], joints[toe + '_02'][0], atlas[i][1]))
    joints['ball'] = np.mean([joints[t + '_01'] for t in TOES], 0) - [0, 0, 4]

    keys, table, share = skin_weights(surface, v, joints, toes)
    shaped, nails = details(surface, v, joints, toes)
    shaped[:, 2] = np.where(surface.free, np.maximum(shaped[:, 2], .3), shaped[:, 2])
    knee = frame.local(joint('left_knee'))
    shapes = corrective_shapes(surface, v, joints, rest_frames(joints, knee), keys, table, share, leg)

    # Order vertices: loop corners first, so consumers can find the seam.
    order = surface.rim[0::2] + surface.rim[1::2]
    order += sorted(set(range(len(v))) - set(order))
    remap = np.empty(len(v), int)
    remap[order] = np.arange(len(v))
    stored = np.array(order[RING:])
    fine = frame.world(shaped)
    turned = lambda d: d @ frame.axes.T
    records = []
    for bone, axis, degrees, delta in shapes:
        d = np.round(turned(delta[stored]) * 100).astype(int)
        ids = np.flatnonzero(np.abs(d).max(1) > 1)
        steps = np.diff(np.concatenate([[0], ids]))
        records.append(dict(bone=bone, axis=axis, degrees=degrees, steps=steps.tolist(), offsets=d[ids].ravel().tolist()))
    out = dict(
        format=2,
        license='MIT. The ankle loop and the leg above it follow Google GNM, Apache 2.0; '
                'joint positions follow BodyParts3D, CC BY 4.0.',
        side='left',
        loop=[int(i) for i in loop],
        removedFaces=[int(i) for i in old_faces],
        removedVertices=[int(i) for i in old_verts],
        positions=[round(float(x), 5) for x in fine[stored].ravel()],
        faces=[int(remap[j]) for f in surface.f for j in f],
        joints={k: [round(float(x), 6) for x in frame.world(p)] for k, p in joints.items() if k != 'foot'},
        weightBones=keys,
        weights=[[x for j in np.flatnonzero(row) for x in (int(j), round(float(row[j]), 3))] for row in table[stored]],
        nails={toe: sorted(int(remap[j]) - RING for j in ids) for toe, ids in nails.items()},
        # Offsets in hundredths of a millimetre at a joint angle, sparse by
        # the distance to the previous vertex.
        correctives=records,
    )
    text = json.dumps(out, separators=(',', ':'))
    with open(out_path, 'w', newline='\n') as file:
        file.write(text)
    print('vertices', len(v), 'faces', len(surface.f), 'bytes', len(text))


if __name__ == '__main__':
    main(*sys.argv[1:])
