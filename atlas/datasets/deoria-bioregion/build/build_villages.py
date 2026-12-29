#!/usr/bin/env python3
"""The 20 survey villages in 4 clusters -> villages.geojson + clusters.geojson.

The team's survey list (Dec 2026) names 20 villages across 4 colour-coded
clusters. Every one was matched by hand to the official village register
(Bharatlas' LGD_Villages parquet) and is pinned here by its `vil_lgd` code —
unique and stable, so a re-run cannot drift onto a same-named village
elsewhere. The register's own spelling travels with each row as `matched`,
and the three rows that needed a judgement call carry a `note` the card shows
under "To confirm".

  python3 build_villages.py [path/to/villages.parquet]

A cluster's outline is the union of its villages' own boundary polygons —
not a convex hull: cluster 2's Parsa Jangal sits among cluster 1's villages,
so hulls would overlap and say something untrue about who surveys where.
"""
import json
import sys
from pathlib import Path

import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

PARQUET = sys.argv[1] if len(sys.argv) > 1 else "villages.parquet"
OUT = Path(__file__).resolve().parent.parent
DTCODE = "190"          # Deoria district in the register
PRECISION = 6           # decimal places kept on every coordinate
CLOSE = 0.0015          # ~165 m: closes the slivers between adjoining villages
SIMPLIFY = 0.0003       # ~33 m: takes the register's stair-steps off the outline
GAP = 0.000002          # ~0.2 m: clearance kept between clusters, so rounding
                        # the written coordinates can never make them overlap

# display, cluster, block (the SHEET's block, title case), gram panchayat
# (the sheet's), area type, vil_lgd, note
TARGETS = [
    ("Badhya Buzurg",     1, "Deoria Sadar",    "Badhya Buzurg",    "Rural",      190733, None),   # Barhaya Buzurg
    ("Jangal Thakurahi",  1, "Deoria Sadar",    "Jangal Thakurahi", "Rural",      190341, None),   # Jungle Thakurahi
    ("Banki",             1, "Deoria Sadar",    "Banki",            "Semi Urban", 190333, None),   # Banki Khas
    ("Khorararam",        1, "Deoria Sadar",    "Khorararam",       "Semi Urban", 190336, None),   # Khoraram
    ("Parsa Jangal",      2, "Baitalpur",       "Parsa Jangal",     "Rural",      190715, None),   # Parsa Jungle
    ("Mishraulia",        2, "Baitalpur",       "Mishraulia",       "Rural",      190709, None),   # Misraulia
    ("Bodiya Anant",      2, "Baitalpur",       "Bodiya Anant",     "Semi Urban", 189972, None),   # Boria Anant
    ("Barari-I",          2, "Baitalpur",       "Barari-I",         "Urban",      189924,
     "The official record has several villages called Barari. The team's list gives Baitalpur block and Barari-I panchayat, which point to different ones; placed at the Barari in Baitalpur nearest the rest of this cluster. To be confirmed."),
    ("Aura-Chauri",       2, "Baitalpur",       "Aura-Chauri",      "Urban",      189963, None),   # Awara Chauri (Amara)
    ("Rucchapar",         2, "Baitalpur",       "Rucchapar",        "Urban",      189962, None),   # Ruciapar
    ("Dhanauti Rajdiha",  3, "Desai Deoria",    "Dhanauti Rajdiha", "Rural",      190036,
     "The official record has Dhanauti Rajdiha as a gram panchayat, not a village; placed at its recorded village, Sonadi. To be confirmed."),
    ("Tila Tali",         3, "Desai Deoria",    "Tila Tali",        "Rural",      190041, None),   # Tilatari
    ("Belwa Bazar",       3, "Desai Deoria",    "Belwa Bazar",      "Rural",      190028, None),   # Belwa
    ("Rampur Dullah",     3, "Desai Deoria",    "Rampur Dullah",    "Rural",      190022, None),   # Rampur Dullah
    ("Pipra Madan Gopal", 3, "Desai Deoria",    "Pipra Madan Gopal", "Rural",     190027, None),   # Pipra Madangopal
    ("Bindwaliya",        4, "Pathar Dewa",     "Bindwaliya",       "Semi Urban", 190172, None),   # Bindwalia
    ("Gorya Ghat",        4, "Pathar Dewa",     "Gorya Ghat",       "Semi Urban", 190171, None),   # Goraia
    ("Mauwapatan",        4, "Rampur Karkhana", "Mauwapatan",       "Urban",      190074,
     "The team's list puts this village in Rampur Karkhana block, but the only Mahuapatan on record is in Tarkalua block, about 16 km north of the rest of this cluster. To be confirmed."),
    ("Guddizor",          4, "Rampur Karkhana", "Guddizor",         "Rural",      190312, None),   # Guddijor
    ("Langada",           4, "Rampur Karkhana", "Bariyapur",        "Semi Urban", 190314, None),   # Lagra
]


def round_coords(obj):
    """Every coordinate in a GeoJSON geometry, rounded to PRECISION places."""
    if isinstance(obj, (list, tuple)):
        return [round_coords(x) for x in obj]
    if isinstance(obj, float):
        return round(obj, PRECISION)
    return obj


def main():
    table = pq.read_table(
        PARQUET,
        columns=["vilnam_soi", "vilname11", "vil_lgd", "gp_name", "block_name", "geometry"],
        filters=[("dtcode11", "=", DTCODE)],
    )
    rows = table.to_pylist()
    print(f"Deoria villages in the register: {len(rows)}")

    by_code = {}
    for r in rows:
        by_code.setdefault(str(r["vil_lgd"]), []).append(r)

    feats, shapes = [], {}
    for display, cluster, block, gp, area_type, lgd, note in TARGETS:
        hits = by_code.get(str(lgd), [])
        if len(hits) != 1:
            sys.exit(f"vil_lgd {lgd} ({display}): {len(hits)} rows in the register, expected exactly 1")
        r = hits[0]
        geom = wkb.loads(bytes(r["geometry"]))
        point = geom.representative_point()
        matched = r.get("vilname11") or r.get("vilnam_soi")
        props = {
            "name": display,
            "kind": "village",
            "cluster": cluster,
            "cluster_name": f"Cluster {cluster}",
            "cluster_label": f"Cluster {cluster} survey village",
            "block": block,
            "gram_panchayat": gp,
            "area_type": area_type,
            "matched": matched,
        }
        if note:
            props["note"] = note
        feats.append({
            "type": "Feature",
            "properties": props,
            "geometry": {"type": "Point",
                         "coordinates": [round(point.x, PRECISION), round(point.y, PRECISION)]},
        })
        shapes.setdefault(cluster, []).append(geom)
        print(f"  {cluster}  {display:18s} <- {matched!r:26s} {r['block_name']:16s} "
              f"{point.x:.6f},{point.y:.6f}")

    with open(OUT / "villages.geojson", "w") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh)
    print(f"villages.geojson: {len(feats)} villages")

    # A cluster is the ground its villages stand on, lightly closed so the
    # register's hairline gaps between neighbours don't show as cracks.
    raw = {c: unary_union(polys) for c, polys in shapes.items()}
    closed = {c: g.buffer(CLOSE).buffer(-CLOSE).simplify(SIMPLIFY) for c, g in raw.items()}

    # The closing is generous on purpose, and clusters 1 and 2 are interleaved
    # — Parsa Jangal belongs to cluster 2 and stands among cluster 1's
    # villages — so closing cluster 1 swallowed a strip of cluster 2's land
    # (0.07 km²) and the two outlines claimed the same ground. A cluster may
    # only ever be drawn over its own villages, so each one gives back any
    # land that is another cluster's village, and any remaining contested
    # in-between ground goes to the lower-numbered cluster. Nothing a village
    # itself occupies is ever taken away: the closing only adds.

    cluster_feats, geoms = [], {}
    taken = None
    for cluster in sorted(shapes):
        others = unary_union([raw[c] for c in raw if c != cluster])
        area = closed[cluster].difference(others.buffer(GAP))
        if taken is not None:
            area = area.difference(taken.buffer(GAP))
        taken = area if taken is None else unary_union([taken, area])
        drawn = round_coords(mapping(area))
        geoms[cluster] = shape(drawn)   # the outline as the file will hold it
        villages = [f for f in feats if f["properties"]["cluster"] == cluster]
        blocks = []
        for f in villages:
            if f["properties"]["block"] not in blocks:
                blocks.append(f["properties"]["block"])
        cluster_feats.append({
            "type": "Feature",
            "properties": {
                "name": f"Cluster {cluster}",
                "cluster": cluster,
                "district": "Deoria",
                "block": " · ".join(blocks),
                "villages": [f["properties"]["name"] for f in villages],
                "village_count": len(villages),
            },
            "geometry": drawn,
        })

    # Two clusters may touch, but a place belongs to one of them: no shared area.
    ids = sorted(geoms)
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            overlap = geoms[a].intersection(geoms[b]).area
            if overlap > 0:
                sys.exit(f"clusters {a} and {b} overlap by {overlap:.3e} square degrees")
    print(f"overlap check: no shared area between any two of the {len(ids)} clusters")

    with open(OUT / "clusters.geojson", "w") as fh:
        json.dump({"type": "FeatureCollection", "features": cluster_feats}, fh)
    counts = ", ".join(f"{f['properties']['name']}: {f['properties']['village_count']}"
                       for f in cluster_feats)
    print(f"clusters.geojson: {counts}")


if __name__ == "__main__":
    main()
