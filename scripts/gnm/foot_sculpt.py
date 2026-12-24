"""The sculpted surface of the GNM foot as an implicit function.

Every form is a tube through a few stations with an elliptical section:
metatarsal rays, tarsus, heel, tendons, fat pads and toes. The tubes are
joined with smooth unions. Lengths are millimetres in a foot frame: a runs
forward from the back of the heel, l is lateral and h is up from the floor.
Stations belong to bones, so the same sculpt can be posed.
"""
import numpy as np

TOES = ('bigtoe', 'indextoe', 'middletoe', 'ringtoe', 'littletoe')

# Station: a, l, h, half width, height above the axis, height below it, bone.
# The bone is a name or a pair of names that share the station.
TOE = (
    # Hallux: narrow behind the knuckle, broad and flat at the pulp.
    [(170, -27.8, 21.6, 14.2, 14.0, 14.0, 'ball'),
     (186, -28.4, 20.0, 12.9, 13.4, 13.4, ('ball', '01')),
     (200, -27.6, 17.4, 12.2, 12.0, 12.6, '01'),
     (210, -26.2, 15.4, 11.9, 11.0, 11.2, '01'),
     (219, -24.6, 14.2, 12.6, 10.6, 11.8, ('01', '02')),
     (229.5, -22.7, 13.4, 13.4, 8.9, 12.4, '02'),
     (240, -20.9, 13.6, 12.4, 7.0, 11.9, '02')],
    [(174, -4.0, 24.0, 9.8, 10.5, 12.0, 'ball'),
     (190, -3.4, 22.6, 9.0, 9.8, 10.6, ('ball', '01')),
     (202, -2.9, 20.6, 7.6, 8.6, 9.0, '01'),
     (210, -2.4, 18.8, 7.2, 7.9, 7.9, '01'),
     (217.5, -2.0, 16.6, 8.1, 8.0, 7.4, ('01', '02')),
     (225, -1.7, 13.4, 7.6, 7.0, 7.4, '02'),
     (230.5, -1.5, 11.2, 8.0, 6.7, 8.2, '02'),
     (237, -1.4, 9.4, 8.1, 5.4, 8.5, '02')],
    [(168, 9.6, 22.5, 9.5, 10.0, 12.0, 'ball'),
     (184, 11.0, 21.2, 8.8, 9.4, 10.4, ('ball', '01')),
     (196, 12.8, 19.4, 6.9, 8.3, 8.8, '01'),
     (203, 13.9, 17.8, 6.6, 7.6, 7.7, '01'),
     (210, 14.8, 15.8, 7.4, 7.7, 7.3, ('01', '02')),
     (217, 15.3, 12.8, 6.9, 6.8, 7.1, '02'),
     (222.5, 15.4, 10.7, 7.2, 6.4, 7.9, '02'),
     (229, 15.2, 9.1, 7.2, 5.2, 8.1, '02')],
    [(160, 23.6, 20.5, 9.5, 9.6, 12.0, 'ball'),
     (174, 26.0, 19.4, 8.7, 9.0, 10.4, ('ball', '01')),
     (185, 28.3, 17.9, 6.9, 7.9, 8.8, '01'),
     (191, 29.6, 16.6, 6.6, 7.3, 7.8, '01'),
     (198, 30.6, 14.8, 7.3, 7.4, 7.2, ('01', '02')),
     (204.5, 30.9, 12.0, 6.9, 6.5, 7.0, '02'),
     (209.5, 30.7, 10.3, 7.1, 6.1, 7.8, '02'),
     (215.5, 30.1, 8.8, 7.1, 5.0, 7.9, '02')],
    [(149, 37.4, 18.0, 9.6, 9.6, 11.4, 'ball'),
     (161, 40.8, 17.0, 8.7, 8.9, 10.2, ('ball', '01')),
     (170.5, 43.6, 15.6, 7.3, 7.8, 8.9, '01'),
     (175.5, 45.0, 14.5, 7.0, 7.2, 8.0, '01'),
     (181.5, 46.2, 13.0, 7.5, 7.0, 7.5, ('01', '02')),
     (187.5, 46.6, 11.0, 7.2, 6.1, 7.3, '02'),
     (192, 46.3, 9.7, 7.3, 5.7, 7.6, '02'),
     (197, 45.6, 8.6, 7.1, 4.7, 7.5, '02')],
)
# How far each web reaches past the third station of its toes. The outer toes
# are short: a web that reaches their first knuckle tears when they bend.
WEB = (5, 4, 2, 0)
# Pulp beyond the last station.
CAP = (12.0, 8.2, 8.0, 7.7, 7.4)
# Turn of the section about the toe axis, degrees, at the root and the tip.
# The outer toes roll so that their nails face up and out.
ROLL = ((-4, -8), (0, 0), (0, 4), (2, 9), (6, 20))

BODY = {
    # Soft tissue that carries the arch of the instep over the bones.
    'dorsum': ([(72, -6.5, 50, 26, 28, 40, 'foot'), (100, -5, 43, 30, 27, 36, 'foot'),
                (130, -1, 33, 34, 25, 29, 'foot'), (158, 3, 23, 38, 19, 21, 'foot'),
                (176, 5, 18.5, 36, 16.5, 15, 'ball')], 17, 14),
    'plantar': ([(50, -4, 22, 24, 16, 22, 'foot'), (84, 1, 24, 28, 18, 24, 'foot'),
                 (120, 4, 20, 32, 16, 20, 'foot'), (160, 4, 14, 38, 12, 14, 'foot'),
                 (178, 4, 13, 36, 10, 13, 'ball')], 10, 14),
    'ray1': ([(84, -16, 52, 16, 17, 18, 'foot'), (112, -19.5, 49.5, 14, 14.5, 16, 'foot'),
              (145, -24.5, 39, 13, 13, 15, 'foot'), (166, -27, 29, 13.2, 13, 17, 'foot'),
              (181, -27.4, 22.4, 13, 13, 17, 'ball')], 15, 14),
    'ray2': ([(84, -3, 56, 15, 16, 20, 'foot'), (115, -3, 53.5, 12, 13, 17, 'foot'),
              (148, -3.4, 42, 11, 11.2, 16, 'foot'), (170, -3.8, 33, 10.6, 10.6, 15, 'foot'),
              (185, -3.6, 26, 10.4, 10.4, 14, 'ball')], 14, 14),
    'ray3': ([(84, 8, 53, 15, 16, 20, 'foot'), (112, 8.3, 48, 12, 12.6, 17, 'foot'),
              (144, 9, 38, 10.6, 10.6, 15, 'foot'), (165, 9.6, 29.6, 10.4, 10.2, 15, 'foot'),
              (179, 10.4, 23.8, 10, 10, 13, 'ball')], 14, 14),
    'ray4': ([(80, 16, 46, 14, 16, 18, 'foot'), (106, 17, 41, 12, 12.5, 16, 'foot'),
              (136, 20.4, 31, 11, 10.4, 15, 'foot'), (157, 23.4, 25, 10.4, 9.8, 14, 'foot'),
              (170, 25.2, 21, 10, 9.4, 13, 'ball')], 14, 14),
    'ray5': ([(62, 17, 30, 14, 16, 18, 'foot'), (88, 23, 27, 13, 13, 16, 'foot'),
              (122, 30, 22.5, 11.5, 11, 15, 'foot'), (145, 34.4, 19, 11.5, 10, 15, 'foot'),
              (160, 36.8, 17, 11, 9.6, 13, 'ball')], 14, 14),
    # The dome of the talus stays with the foot when the ankle bends.
    'talus': ([(60, -5.5, 76, 25, 24, 26, 'foot'), (78, -6, 71, 25, 22, 26, 'foot')], 22, 22),
    'tarsus': ([(72, -6.5, 60, 26.5, 21, 30, 'foot'), (96, -5.5, 52, 26, 19, 28, 'foot'),
                (118, -4, 45, 25, 18, 26, 'foot')], 18, 18),
    'heel': ([(34.5, -7.4, 32, 27.5, 34, 32, 'foot'), (46, -7, 33, 29.5, 37, 33, 'foot'),
              (66, -4, 34, 29.5, 32, 34, 'foot'), (90, 0, 28, 28, 24, 28, 'foot')], 32.5, 18),
    'abductor': ([(34, -14, 28, 8, 12, 14, 'foot'), (54, -19.5, 28, 10, 14, 16, 'foot'), (84, -24, 30, 10, 13, 13, 'foot'),
                  (120, -27, 25, 9.5, 11, 12, 'foot'), (158, -31, 17, 9, 10, 12, 'foot')], 10, 16),
    'border': ([(34, 2, 20, 10, 12, 14, 'foot'), (54, 13, 18, 12, 15, 16, 'foot'), (84, 24, 15, 12, 13, 14, 'foot'),
                (120, 33, 13.4, 10, 11, 12.5, 'foot'), (150, 39.4, 12.6, 9, 9.4, 11.4, 'foot')], 9, 16),
    'innerBall': ([(158, -27.4, 14, 12.4, 12, 13, 'foot'), (178, -27.4, 13.5, 13, 12, 13.2, 'ball')], 11, 14),
    'outerBall': ([(172, -8, 11, 13, 10, 11, 'ball'), (168, 12, 10.6, 13, 10, 10.6, 'ball'),
                   (156, 33, 10.4, 12, 9.5, 10.2, 'ball')], 12, 14),
}
# Upper leg forms. Both reach into the foot.
SHANK = {
    'medialMalleolus': ([(47, -25, 102, 8.5, 9, 9, 'calf'), (49, -27.4, 86, 8.6, 9, 9, 'calf')], 9.5, 18),
    'lateralMalleolus': ([(40, 7.4, 100, 8, 8, 8, 'calf'), (40, 11.4, 77, 8.2, 8, 8, 'calf')], 9.5, 18),
}
ACHILLES = [(31, -4, 142, 9, 8.5, 9, 'calf'), (30, -4, 122, 9, 8.5, 9, 'calf'),
            (26.5, -5, 98, 9.6, 8.5, 9.5, ('calf', 'foot')), (22.5, -6, 76, 12, 9.5, 11, 'foot'),
            (20.5, -6.5, 54, 16, 13, 15, 'foot')]
ACHILLES_CAP, ACHILLES_BLEND = 8, 20
# Tendons cross from the shin to the instep and fill the bend in front.
EXTENSORS = [(80, -4.5, 128, 13, 7, 12, 'calf'), (84.5, -5, 109, 15, 7, 13, 'calf'), (90.5, -5.5, 96.4, 17, 7, 14, ('calf', 'foot')),
             (98, -6, 85, 18.5, 7, 15, ('calf', 'foot')), (108.5, -6, 74.5, 19, 7, 16, 'foot'), (121.5, -5.5, 64, 19, 7, 16, 'foot'),
             (136, -5, 55, 18, 6, 15, 'foot')]
# Centre of the leg above the ankle: a, l.
LEG = (52, -4.5)
# Half axes of the leg column: h, a, l, half width, half depth.
COLUMN = [(150, 52, -4.5, 29.5, 38.5), (128, 52, -4.5, 28.6, 38), (112, 52.5, -4.5, 28, 38.8),
          (102, 53.5, -5, 27.4, 39.2), (92, 52, -5.4, 26.8, 37), (80, 47, -5.8, 26, 31), (66, 45, -6, 25, 26)]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x):
    return np.exp(-x * x)


def join(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def cut(a, b, k):
    return -join(-a, -b, k)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def resample(stations, count):
    """Centripetal spline through the stations, evenly spaced by arc."""
    s = np.asarray(stations, float)
    p = np.vstack([2 * s[0] - s[1], s, 2 * s[-1] - s[-2]])
    step = np.maximum(np.linalg.norm(np.diff(p[:, :3], axis=0), axis=1), 1e-6) ** .5
    knot = np.concatenate([[0], np.cumsum(step)])
    fine = []
    for i in range(1, len(p) - 2):
        t = np.linspace(knot[i], knot[i + 1], 24, endpoint=i == len(p) - 3)[:, None]
        k0, k1, k2, k3 = knot[i - 1:i + 3]
        a1 = (k1 - t) / (k1 - k0) * p[i - 1] + (t - k0) / (k1 - k0) * p[i]
        a2 = (k2 - t) / (k2 - k1) * p[i] + (t - k1) / (k2 - k1) * p[i + 1]
        a3 = (k3 - t) / (k3 - k2) * p[i + 1] + (t - k2) / (k3 - k2) * p[i + 2]
        b1 = (k2 - t) / (k2 - k0) * a1 + (t - k0) / (k2 - k0) * a2
        b2 = (k3 - t) / (k3 - k1) * a2 + (t - k1) / (k3 - k1) * a3
        fine.append((k2 - t) / (k2 - k1) * b1 + (t - k1) / (k2 - k1) * b2)
    fine = np.vstack(fine)
    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(fine[:, :3], axis=0), axis=1))])
    at = np.linspace(0, arc[-1], count)
    return np.stack([np.interp(at, arc, fine[:, c]) for c in range(fine.shape[1])], 1)


class Tube:
    """Signed distance to a swept ellipse with rounded ends."""

    def __init__(self, stations, cap, rotate, up=(0, 0, 1), roll=(0, 0), power=2.0, count=28, start=None):
        rows, ups = [], []
        for n, (a, l, h, w, top, bottom, bone) in enumerate(stations):
            p, r = rotate(np.array([a, l, h], float), bone)
            t = n / (len(stations) - 1)
            rows.append([*p, w, top, bottom, roll[0] + (roll[1] - roll[0]) * t])
            ups.append(r @ np.asarray(up, float))
        table = resample(np.hstack([rows, ups]), count)
        self.p, self.size, self.up = table[:, :3], np.maximum(table[:, 3:6], .5), table[:, 7:10]
        tangent = unit(np.gradient(self.p, axis=0))
        self.t = tangent
        side = unit(np.cross(self.up, tangent))
        above = np.cross(tangent, side)
        turn = np.radians(table[:, 6])[:, None]
        # Lateral, then up, turned together about the axis.
        self.side = side * np.cos(turn) + above * np.sin(turn)
        self.above = above * np.cos(turn) - side * np.sin(turn)
        self.cap, self.start, self.power = cap, cap if start is None else start, power
        self.stations = [self.nearest(row[None, :3])[0] for row in np.array(rows)]

    def mark(self, station):
        """Index into the resampled table of a fractional station."""
        return float(np.interp(station, np.arange(len(self.stations)), self.stations))

    def nearest(self, x):
        a, b = self.p[:-1], self.p[1:]
        d = b - a
        q = x[:, None] - a[None]
        u = np.clip((q * d).sum(2) / (d * d).sum(1), 0, 1)
        gap = ((q - u[..., None] * d) ** 2).sum(2)
        i = gap.argmin(1)
        return i + u[np.arange(len(x)), i]

    def at(self, s, table):
        i = np.minimum(s.astype(int), len(self.p) - 2)
        f = (s - i)[:, None]
        return table[i] * (1 - f) + table[i + 1] * f

    def __call__(self, x):
        s = self.nearest(x)
        q = x - self.at(s, self.p)
        size = self.at(s, self.size)
        side, above, along = (unit(self.at(s, m)) for m in (self.side, self.above, self.t))
        u, v, e = (q * side).sum(1), (q * above).sum(1), (q * along).sum(1)
        beyond = np.where(s <= 0, np.minimum(e, 0) / self.start,
                          np.where(s >= len(self.p) - 1, np.maximum(e, 0) / self.cap, 0))
        height = np.where(v > 0, size[:, 1], size[:, 2])
        rho = (np.abs(u / size[:, 0]) ** self.power + np.abs(v / height) ** self.power
               + np.abs(beyond) ** self.power) ** (1 / self.power)
        length = np.sqrt(u * u + v * v + np.where(beyond != 0, e, 0) ** 2)
        inner = np.minimum(size[:, 0], height)
        return np.where(length > 1e-6, length * (1 - 1 / np.maximum(rho, 1e-6)), -inner)


def bones(angles, joints):
    """Rigid transforms (rotation, translation) of every bone for a pose.

    angles holds rotation matrices about the bones' joints, applied in the
    order calf (fixed), foot, ball, toe_01, toe_02.
    """
    out = {'calf': (np.eye(3), np.zeros(3))}

    def add(name, parent):
        r0, t0 = out[parent]
        r = angles.get(name, np.eye(3))
        c = joints[name]
        out[name] = (r0 @ r, r0 @ (c - r @ c) + t0)

    add('foot', 'calf')
    add('ball', 'foot')
    for toe in TOES:
        add(toe + '_01', 'ball')
        add(toe + '_02', toe + '_01')
    return out


class Sculpt:
    def __init__(self, transforms=None, leg=None):
        self.transforms = transforms
        self.leg = leg
        place = self.place
        self.body = [(Tube(s, cap, place), k) for s, cap, k in BODY.values()]
        self.shank = [(Tube(s, cap, place), k) for s, cap, k in SHANK.values()]
        self.achilles = Tube(ACHILLES, ACHILLES_CAP, place, up=(-1, 0, 0))
        self.extensors = Tube(EXTENSORS, 10, place, up=(.8, 0, .6))
        self.toes = []
        for i, toe in enumerate(TOES):
            named = lambda bone, toe=toe: toe + '_' + bone if bone[0] == '0' else bone
            rows = [(*s[:6], tuple(map(named, s[6])) if isinstance(s[6], tuple) else named(s[6])) for s in TOE[i]]
            self.toes.append(Tube(rows, CAP[i], place, roll=ROLL[i], power=2.25, count=40, start=6))
        self.webs = []
        for i in range(4):
            a, b = (np.array(TOE[j][2][:3]) for j in (i, i + 1))
            back, inner, outer = (a + b) / 2 + [WEB[i], 0, 0], TOES[i] + '_01', TOES[i + 1] + '_01'
            depth = 4.5
            row = lambda da, dh, w, t, d, bone: (back[0] + da, back[1], back[2] + dh, w, t, d, bone)
            self.webs.append(Tube([row(-19, 1.5, 7, 9, 11, 'ball'), row(-6, 0, 5.5, 6, 8, ('ball', inner, outer)),
                                   row(-2, -.5, 4.5, 4, 6, (inner, outer))], depth, place, count=12))

    def place(self, p, bone):
        if self.transforms is None:
            return p, np.eye(3)
        names = bone if isinstance(bone, tuple) else (bone,)
        moved = np.mean([self.transforms[n][0] @ p + self.transforms[n][1] for n in names], 0)
        u, _, vt = np.linalg.svd(np.mean([self.transforms[n][0] for n in names], 0))
        return moved, u @ vt

    def local(self, x, bone):
        """Points carried back to where they were when the bone was at rest."""
        if self.transforms is None:
            return x
        r, t = self.transforms[bone]
        return (x - t) @ r

    @staticmethod
    def sole(x):
        """Height of the resting plantar surface."""
        a, l = x[:, 0], x[:, 1]
        inner = smooth(4, -30, l - .04 * (a - 90))
        arch = 13.5 * bell((a - 99) / 34) * inner + 3.2 * bell((a - 100) / 38) * smooth(30, 0, l)
        heel = -1.2 * bell((a - 36) / 22) * bell((l + 6) / 18)
        behind = 1.6 * bell((a - 142) / 9) * smooth(46, 20, np.abs(l - 4))
        # The groove that parts the ball from the toe pads.
        ball = np.interp(l, [-32, -4, 10, 24, 38], [203, 203, 197, 186, 172])
        groove = 5.5 * smooth(-15, 4, a - ball)
        return 1.6 + arch + heel + behind + groove

    def column(self, x):
        """The leg above the ankle."""
        h, a, l, w, d = np.array(COLUMN).T
        order = np.argsort(h)
        at = lambda c: np.interp(x[:, 2], h[order], c[order])
        u, v = (x[:, 1] - at(l)) / at(w), (x[:, 0] - at(a)) / at(d)
        rho = np.sqrt(u * u + v * v)
        length = np.hypot(x[:, 1] - at(l), x[:, 0] - at(a))
        inside = length * (1 - 1 / np.maximum(rho, 1e-6))
        return cut(inside, 58 - x[:, 2], 22)

    def base(self, x, details=True):
        """Foot and leg without the toes."""
        foot = None
        for tube, k in self.body:
            d = tube(x)
            foot = d if foot is None else join(foot, d, k)
        rest = self.local(x, 'foot')
        foot = cut(foot, self.sole(rest) - rest[:, 2], 7)
        calf = self.local(x, 'calf')
        leg = self.column(calf)
        for tube, k in self.shank:
            leg = join(leg, tube(x), k)
        out = join(join(foot, leg, 22), self.achilles(x), ACHILLES_BLEND)
        out = join(out, self.extensors(x), 18)
        if self.leg is not None:
            near = smooth(60, 48, np.hypot(calf[:, 0] - LEG[0], calf[:, 1] - LEG[1]))
            own = self.leg(calf)
            front = smooth(62, 78, calf[:, 0])
            out += (own - out) * smooth(98 + 7 * front, 122 + 6 * front, calf[:, 2]) * near
            # A heel pressed towards the calf folds under it, never pushes it out.
            away = smooth(94, 84, calf[:, 2]) + 1 - near + front
            slack = 1 + 12 * smooth(104, 92, calf[:, 2]) + 1000 * away
            out = cut(out, own - slack, 2)
        return out

    def __call__(self, x, toe=None):
        """Signed distance; toe limits the toes to one per point (-1: all)."""
        out = self.base(x)
        toe = np.full(len(x), -1) if toe is None else toe
        for i in range(4):
            use = (toe == -1) | (toe == i) | (toe == i + 1)
            if use.any():
                out[use] = join(out[use], self.webs[i](x[use]), 7)
        every = np.full(len(x), np.inf)
        for i, tube in enumerate(self.toes):
            use = (toe == -1) | (toe == i)
            if use.any():
                every[use] = join(every[use], tube(x[use]), 1.5)
        return join(out, every, 6.5)

    def gradient(self, x, toe=None, step=.05):
        value = self(x, toe)
        g = np.stack([(self(x + d, toe) - self(x - d, toe)) for d in np.eye(3) * step], 1) / (2 * step)
        return value, g
