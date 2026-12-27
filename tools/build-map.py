"""Turns a raw OpenStreetMap (Overpass) export into campus-map.js.

usage: python3 tools/build-map.py <campus.json> > campus-map.js
Map data (c) OpenStreetMap contributors, ODbL.
"""
import json, math, sys, collections

LON0, LAT1, LON1, LAT0 = 41.2220, 39.9145, 41.2625, 39.8880
KX, KY = 111320 * math.cos(math.radians(39.9)), 110950
CAMPUS_WAY = 500762438
WALK = {'footway': 1, 'pedestrian': 1, 'path': 1, 'steps': 1.2, 'living_street': 1, 'cycleway': 1, 'track': 1.3,
        'service': 1.1, 'residential': 1.1, 'unclassified': 1.15, 'tertiary': 1.2, 'tertiary_link': 1.2,
        'secondary': 1.3, 'secondary_link': 1.3, 'primary': 2.5, 'primary_link': 2.5, 'trunk': 3, 'trunk_link': 3}
MAJOR = {'secondary', 'primary', 'trunk', 'tertiary', 'secondary_link', 'primary_link', 'trunk_link'}
FOOT = {'footway', 'pedestrian', 'path', 'steps'}

def xy(lon, lat): return round((lon - LON0) * KX), round((LAT1 - lat) * KY)
def inside_box(p): return -50 <= p[0] <= (LON1 - LON0) * KX + 50 and -50 <= p[1] <= (LAT1 - LAT0) * KY + 50
def line(e): return [xy(p['lon'], p['lat']) for p in e['geometry']]
def flat(pts): return [v for p in pts for v in p]
def area(p): return abs(sum(p[i-1][0]*p[i][1] - p[i][0]*p[i-1][1] for i in range(len(p)))) / 2

els = json.load(open(sys.argv[1]))['elements']
out = dict(w=round((LON1-LON0)*KX), h=round((LAT1-LAT0)*KY), lon0=LON0, lat1=LAT1, kx=round(KX, 1), ky=KY,
           campus=[], buildings=[], fields=[], greens=[], major=[], minor=[], foot=[])
ids, nodes, edges = {}, [], []
def nid(p):
    if p not in ids: ids[p] = len(nodes); nodes.append(p)
    return ids[p]

for e in els:
    t = e['tags']
    geoms = [e] if e['type'] == 'way' else [m for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    for g in geoms:
        if 'geometry' not in g: continue
        pts = line(g)
        if not any(map(inside_box, pts)): continue
        if e['id'] == CAMPUS_WAY: out['campus'] = flat(pts)
        elif 'building' in t:
            if area(pts) > 60: out['buildings'].append(flat(pts))
        elif t.get('leisure') in ('stadium', 'pitch', 'track'): out['fields'].append(flat(pts))
        elif t.get('leisure') in ('park', 'garden'): out['greens'].append(flat(pts))
        elif t.get('highway') in WALK:
            h = t['highway']
            out['major' if h in MAJOR else 'foot' if h in FOOT else 'minor'].append(flat(pts))
            for a, b in zip(pts, pts[1:]):
                if a != b and inside_box(a) and inside_box(b):
                    # split long segments so that a stand can stand anywhere along them
                    n = max(1, round(math.dist(a, b) / 45)); prev = nid(a)
                    for i in range(1, n + 1):
                        q = b if i == n else (round(a[0]+(b[0]-a[0])*i/n), round(a[1]+(b[1]-a[1])*i/n))
                        k = nid(q)
                        if k != prev: edges.append((prev, k, WALK[h]))
                        prev = k

# People cross streets and squares where OSM has no line: join nodes that are close but far apart on the network
import heapq
near = collections.defaultdict(list); wadj = collections.defaultdict(list); klass = {}
for i, (x, y) in enumerate(nodes): near[x // 32, y // 32].append(i)
for a, b, w in edges:
    d = math.dist(nodes[a], nodes[b]); wadj[a].append((b, d)); wadj[b].append((a, d))
    for q in (a, b): klass[q] = min(klass.get(q, 9), w)
def reach(s, limit):
    D, H = {s: 0}, [(0, s)]
    while H:
        d, u = heapq.heappop(H)
        if d > D[u]: continue
        for v, w in wadj[u]:
            if d + w < min(limit, D.get(v, 1e9)): D[v] = d + w; heapq.heappush(H, (d + w, v))
    return D
extra = 0
for i, (x, y) in enumerate(nodes):
    if klass.get(i, 9) >= 2.5: continue
    c = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j in near[x // 32 + dx, y // 32 + dy]
         if j > i and klass.get(j, 9) < 2.5 and math.dist(nodes[i], nodes[j]) <= 32]
    if not c: continue
    D = reach(i, 90)
    for j in sorted(c, key=lambda j: math.dist(nodes[i], nodes[j])):
        d = math.dist(nodes[i], nodes[j])
        if D.get(j, 1e9) > 2.6 * d + 8:
            edges.append((i, j, 1.4)); wadj[i].append((j, d)); wadj[j].append((i, d)); extra += 1; D = reach(i, 90)
print('crossings added', extra, file=sys.stderr)

adj = collections.defaultdict(list)
for a, b, w in edges: adj[a].append(b); adj[b].append(a)
seen, best = set(), []
for s in range(len(nodes)):
    if s in seen: continue
    comp, stack = [], [s]; seen.add(s)
    while stack:
        u = stack.pop(); comp.append(u)
        for v in adj[u]:
            if v not in seen: seen.add(v); stack.append(v)
    if len(comp) > len(best): best = comp
remap = {o: i for i, o in enumerate(sorted(best))}
out['nodes'] = flat([nodes[o] for o in sorted(best)])
out['edges'] = [v for a, b, w in edges if a in remap for v in (remap[a], remap[b], round(w * 100))]
print(f"graph {len(best)}/{len(nodes)} nodes, {len(out['edges'])//3} edges, {len(out['buildings'])} buildings", file=sys.stderr)
print('// Generated by tools/build-map.py. Map data (c) OpenStreetMap contributors, ODbL.')
print('globalThis.CAMPUS_MAP = ' + json.dumps(out, separators=(',', ':')) + ';')
