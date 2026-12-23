"""Extract Maygi workbook buff Uptime factors for matched local potentials.

Output: assets/data/maygi-uptime.json
Exports positive AND zero/inactive rows (annotated) so zero is never mistaken
for "no effect". Talent rows are exported under chars[cid].talents[N].
"""
import json
import os
import re
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOK = r"C:\Users\yizhishanzzz\Downloads\Maygi's Stella Sora Damage Calculator.xlsx"


def norm(s):
    s = re.sub(r"\s*\([^)]*\)\s*$", "", str(s or "")).strip().lower()
    return re.sub(r"[^a-z0-9]+", "", s)


ALIAS = {"peakperformance": "peakcondition"}

ref = json.load(open(os.path.join(ROOT, "assets/data/maygi-ref.json"), encoding="utf-8"))
raw = json.load(open(os.path.join(ROOT, "tools/ss-data/character.json"), encoding="utf-8"))
site = json.load(open(os.path.join(ROOT, "assets/data/characters.json"), encoding="utf-8"))["characters"]
wb = openpyxl.load_workbook(BOOK, data_only=True)
out = {"source": "Maygi workbook Potential Data Uptime (column N)", "chars": {}}
matched = 0
for cid, rec in ref["chars"].items():
    ws = wb[rec["sheet"]]
    by_name = {}
    talent_rows = {}
    for r in range(92, 191):
        name = ws.cell(r, 6).value
        if not name:
            continue
        name = str(name).strip()
        upt = ws.cell(r, 14).value
        if name.lower().startswith("talent"):
            tm = re.match(r"Talent\s*(\d+)", name, re.I)
            if tm and isinstance(upt, (int, float)) and upt > 0:
                talent_rows.setdefault(str(int(tm.group(1))), {"rows": []})["rows"].append({
                    "row": r, "name": name, "uptime": float(upt),
                    "type": ws.cell(r, 8).value, "subtype": ws.cell(r, 9).value, "subtype2": ws.cell(r, 10).value,
                    "value": str(ws.cell(r, 11).value)[:140] if ws.cell(r, 11).value is not None else None,
                    "activeLevel": ws.cell(r, 16).value,
                })
            continue
        typ = ws.cell(r, 8).value
        if typ and "buff" in str(typ).lower() and isinstance(upt, (int, float)):
            lv = ws.cell(r, 16).value
            by_name.setdefault(norm(name), []).append({
                "row": r, "name": name, "uptime": float(upt),
                "subtype": ws.cell(r, 9).value, "subtype2": ws.cell(r, 10).value,
                "value": str(ws.cell(r, 11).value)[:140] if ws.cell(r, 11).value is not None else None,
                "activeLevel": lv,
                "kind": "positive" if float(upt) > 0 else ("zero-inactive" if not lv else "zero-condition-or-build"),
            })
    c = next((x for x in site if x["id"] == cid), None)
    if not c:
        continue
    rr = raw.get(str(c["sid"]), {})
    pots = {}
    fuzzy_alias = {}
    raw_keys = {}
    for arr0 in (list((rr.get("potential") or {}).values()) if isinstance(rr.get("potential"), dict) else []):
        if isinstance(arr0, dict):
            arr0 = list(arr0.values())
        for p0 in arr0 or []:
            if isinstance(p0, dict) and p0.get("name"):
                raw_keys.setdefault(norm(p0.get("name")), []).append(p0.get("name"))
    for key0 in raw_keys:
        k0 = ALIAS.get(key0, key0)
        if k0 in by_name or len(k0) < 5:
            continue
        cands = [rk for rk in by_name if len(rk) >= 5 and (rk in k0 or k0 in rk)]
        if cands:
            fuzzy_alias[k0] = max(cands, key=len)
    pg = rr.get("potential") or {}
    vals = list(pg.values()) if isinstance(pg, dict) else pg
    for arr in vals:
        if isinstance(arr, dict):
            arr = list(arr.values())
        if not isinstance(arr, list):
            continue
        for p in arr:
            if not isinstance(p, dict):
                continue
            key = norm(p.get("name"))
            key = ALIAS.get(key, key)
            used_fuzzy = False
            if key not in by_name and key in fuzzy_alias:
                key = fuzzy_alias[key]
                used_fuzzy = True
            if key in by_name:
                pots[str(p.get("id"))] = {"rawName": p.get("name"), "nameCN": p.get("nameCN"), "rows": by_name[key], "match": "fuzzy-substring" if used_fuzzy else "exact-normalized"}
                matched += 1
    out["chars"][cid] = {"sheet": rec["sheet"], "potentials": pots, "talents": talent_rows}
out["meta"] = {"matchedPotentials": matched, "characters": len(out["chars"])}
os.makedirs(os.path.join(ROOT, "assets/data"), exist_ok=True)
json.dump(out, open(os.path.join(ROOT, "assets/data/maygi-uptime.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("maygi-uptime: matched", matched, "potentials across", len(out["chars"]), "characters")
