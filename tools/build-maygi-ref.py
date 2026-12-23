#!/usr/bin/env python3
"""Extract cached Maygi reference values into assets/data/maygi-ref.json.

Run (the interpreter needs openpyxl):
    C:\\Users\\yizhishanzzz\\AppData\\Local\\Programs\\Python\\Python314\\python.exe -X utf8 tools/build-maygi-ref.py

Optional:
    ... build-maygi-ref.py --workbook PATH --out PATH --data-dir DIR

The workbook is read with data_only=True: every number written here is the
cached result stored by the spreadsheet application, never a value computed by
this script. No source workbook or other site file is modified.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import openpyxl


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_WORKBOOK = Path(r"C:\Users\yizhishanzzz\Downloads\Maygi's Stella Sora Damage Calculator.xlsx")
DEFAULT_OUT = ROOT / "assets" / "data" / "maygi-ref.json"
DEFAULT_DATA_DIR = ROOT / "assets" / "data"
GENERATOR = "tools/build-maygi-ref.py"

# Workbook sheet title -> local site character id. Verified below against the
# cached Constants base stats and the local level-90 stats before any output.
SHEET_TO_LOCAL = {
    "Chitose": "qiandushi",
    "Teresa": "telisha",
    "Iris": "yuanwei",
    "Canace": "kanasi",
    "Chixia": "chixia",
    "Coronis": "keluonisi",
    "Cosette": "kesaite",
    "Firenze": "feilengcui",
    "Flora": "zijin",
    "Freesia": "canglan",
    "Donna": "duona",
    "Jinglin": "jinglin",
    "Kasimira": "kaximila",
    "Mistique": "wuyu",
    "Nanoha": "huayuan",
    "Nazuna": "xiaohe",
    "Ridge": "lingchuan",
    "Shia": "xiya",
    "Firefly": "huochui",
    "Tilia": "tiliya",
    "Minova": "mimiebo",
    "Ann": "xingzi",
    "Fuyuka": "dongxiang",
    "Nazuka": "xiahua",
    "Snowish Laru": "lalusy",
    "Springseek Coronis": "kelnxc",
    "Gerie": "gerui",
    "Wraith": "fengying",
    "Otoha": "yiye",
    "Sparkla": "sipakela",
    "Chaton": "maoyan",
    "Suntide Willow": "wlsh",
    "Karin": "hualing",
    "Eleanor": "ailinuo",
    "Allie": "allie",
    "Firstlight Noya": "firstlight-noya",
    "Leafia": "leafia",
    "Kaede": "kaede",
}

ELEMENT_MAP = {
    "Aqua": "water",
    "Ignis": "fire",
    "Umbra": "dark",
    "Lux": "light",
    "Ventus": "wind",
    "Terra": "earth",
}
ROLE_MAP = {"Vanguard": "vanguard", "Support": "support", "Versatile": "balanced"}

# Known differences between the workbook's cached Constants base HP and the
# local level-90 HP table (workbook minus local).
HP_OFFSETS = {
    "firstlight-noya": 5000,  # known patch: workbook 99662, local 94662
    "kanasi": 1,              # workbook 43963, local 43962
}

ROUND_DIGITS = 6

FINAL_HEADERS = ["DPS", "Auto", "Skill", "Ultimate", "Mark", "Minion", "Total"]
FINAL_KEYS = ["auto", "skill", "ultimate", "mark", "minion", "total"]
DERIVED_HEADERS = [
    "Def Multiplier",
    "Res Multiplier",
    "Mark Proc Rate",
    "Mark Gen Rate",
    "Attack Speed",
    "Field Time",
    "Role",
]
DERIVED_KEYS = [
    "defMultiplier",
    "resMultiplier",
    "markProcRate",
    "markGenRate",
    "attackSpeed",
    "fieldTime",
    "role",
]

# row -> (panel key, layout). Labels are always taken from column B.
# Layouts reflect the workbook's actual formulas/merged headers:
#   baseStat          rows 53-55: C=Total Base, D=Base, E=Total %, F=Minion %,
#                      H=All-Friendly Buff, I=Squad Buffs (C = D*(1+E)).
#   flat              rows 56-58: only C is a stat value; D:I belong to the
#                      inline "Subtypes" legend or are empty.
#   subtypeBreakdown  rows 59-69: C=total, D..H=per-subtype buff contributions
#                      (row 58: Auto, Skill, Ultimate, Mark, Minion), I="All"
#                      squad/global/role/slot contribution (row 52: Squad Buffs).
PANEL_ROWS = [
    (53, "hp", "baseStat"),
    (54, "atk", "baseStat"),
    (55, "def", "baseStat"),
    (56, "maxEnergy", "flat"),
    (57, "chargeMain", "flat"),
    (58, "chargeSupp", "flat"),
    (59, "critRate", "subtypeBreakdown"),
    (60, "critDmg", "subtypeBreakdown"),
    (61, "vulExploit", "subtypeBreakdown"),
    (62, "defPen", "subtypeBreakdown"),
    (63, "ignoreDefPct", "subtypeBreakdown"),
    (64, "elementDmg", "subtypeBreakdown"),
    (65, "elementPen", "subtypeBreakdown"),
    (66, "ignoreElementRes", "subtypeBreakdown"),
    (67, "dmgIncrease", "subtypeBreakdown"),
    (68, "dmgTaken", "subtypeBreakdown"),
    (69, "dmgMultiplier", "subtypeBreakdown"),
]
PANEL_COLUMNS = ["C", "D", "E", "F", "G", "H", "I"]
SUBTYPE_COLUMNS = [("D", "auto"), ("E", "skill"), ("F", "ultimate"), ("G", "mark"), ("H", "minion")]
# The only non-numeric cells intentionally present in the requested ranges:
# the merged "Subtypes" legend label and the five subtype column headers.
EXPECTED_TEXT_CELLS = ("D56", "D58", "E58", "F58", "G58", "H58")


def num(value, where: str, anomalies: list[str]):
    """Return a JSON number rounded to ROUND_DIGITS, or None.

    Empty cells and non-numeric strings (notably the inline 'Subtypes' legend
    that shares rows 56-58 with the panel columns) become None and are logged.
    Numeric strings, if any ever appear, are converted to numbers.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        anomalies.append(f"{where}: boolean {value!r} -> null")
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            anomalies.append(f"{where}: non-finite {value!r} -> null")
            return None
        rounded = round(value, ROUND_DIGITS)
        if rounded == 0:
            return 0
        if rounded == int(rounded) and abs(rounded) < 1e15:
            return int(rounded)
        return rounded
    if isinstance(value, str):
        text = value.strip().replace(",", "")
        if text:
            try:
                return num(float(text), where, anomalies)
            except ValueError:
                pass
    anomalies.append(f"{where}: non-numeric {type(value).__name__} {str(value)[:60]!r} -> null")
    return None


def plain(value):
    """Convert a cached hint cell to a JSON-safe raw scalar."""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        return round(value, ROUND_DIGITS)
    return str(value)


def load_local(data_dir: Path):
    with (data_dir / "characters.json").open(encoding="utf-8") as fh:
        roster = json.load(fh)["characters"]
    with (data_dir / "character-stats.json").open(encoding="utf-8") as fh:
        stats = json.load(fh)
    chars = {c["id"]: c for c in roster}
    level90 = {}
    for c in roster:
        rows = [r for r in stats.get(c["id"], []) if isinstance(r, list) and len(r) >= 4 and r[0] == 90]
        if not rows:
            raise ValueError(f"no level-90 row for local character {c['id']!r}")
        level90[c["id"]] = rows[-1]
    return roster, chars, level90


def read_constants(ws):
    out = {}
    for row in range(2, 44):
        # Column A holds the name on real rows; the four partial legacy rows
        # have no column-A name and only B (e.g. B6='Caramel') filled in.
        col_a = ws.cell(row, 1).value
        name = col_a if col_a is not None else ws.cell(row, 2).value
        out[row] = {
            "name": name,
            "element": ws.cell(row, 2).value,
            "hp": ws.cell(row, 3).value,
            "atk": ws.cell(row, 4).value,
            "role": ws.cell(row, 19).value,
        }
    return out


def verify_mapping(constants, roster, chars, level90):
    """Verify every mapped sheet against cached Constants and local level-90 stats."""
    full_rows = {
        r: v
        for r, v in constants.items()
        if isinstance(v["hp"], (int, float)) and isinstance(v["atk"], (int, float))
        and not isinstance(v["hp"], bool) and not isinstance(v["atk"], bool)
    }
    partial_rows = [
        {"row": r, "name": v["name"]}
        for r, v in constants.items()
        if r not in full_rows
    ]
    sheet_names = [v["name"] for v in full_rows.values()]
    if sorted(sheet_names) != sorted(SHEET_TO_LOCAL):
        raise ValueError(
            "Constants character rows do not match SHEET_TO_LOCAL: "
            f"only in Constants={sorted(set(sheet_names) - set(SHEET_TO_LOCAL))}, "
            f"only in mapping={sorted(set(SHEET_TO_LOCAL) - set(sheet_names))}"
        )

    checks = {}
    role_mismatches = []
    hp_offsets_observed = {}
    for r, v in sorted(full_rows.items()):
        sheet = v["name"]
        sid = SHEET_TO_LOCAL[sheet]
        local = chars[sid]
        hp_l, atk_l = level90[sid][1], level90[sid][2]
        wb_el = ELEMENT_MAP.get(v["element"])
        wb_role = ROLE_MAP.get(v["role"])
        if wb_el is None or wb_role is None:
            raise ValueError(f"{sheet}: unknown element/role {v['element']!r}/{v['role']!r}")
        hp_diff = float(v["hp"]) - float(hp_l)
        atk_diff = float(v["atk"]) - float(atk_l)
        expected_offset = HP_OFFSETS.get(sid, 0)
        if local["element"] != wb_el:
            raise ValueError(f"{sheet}->{sid}: element {v['element']} maps to {wb_el}, local is {local['element']}")
        if atk_diff != 0:
            raise ValueError(f"{sheet}->{sid}: ATK workbook {v['atk']} != local level-90 {atk_l}")
        if hp_diff != expected_offset:
            raise ValueError(
                f"{sheet}->{sid}: HP workbook {v['hp']} - local level-90 {hp_l} = {hp_diff}, expected offset {expected_offset}"
            )
        if hp_diff != 0:
            hp_offsets_observed[sid] = {
                "sheet": sheet,
                "workbookHP": num(v["hp"], "Constants", []),
                "localHP": hp_l,
                "workbookMinusLocal": num(hp_diff, "Constants", []),
            }
        local_role = local.get("role")
        if local_role is None:
            role_mismatches.append(
                {"sheet": sheet, "siteId": sid, "workbookRole": v["role"], "localRole": None,
                 "note": "local characters.json role is null; workbook role used for display"}
            )
        elif local_role != wb_role:
            role_mismatches.append(
                {"sheet": sheet, "siteId": sid, "workbookRole": v["role"], "localRole": local_role,
                 "note": "role text differs; HP/ATK/element still match exactly (local role kept in characters.json)"}
            )

        # Uniqueness check: same element + ATK, HP within 2 (or +5000 for the known Noya patch).
        tolerance = 5000 if sid == "firstlight-noya" else 2
        stat_candidates = []
        for other in roster:
            if other["element"] != wb_el:
                continue
            ohp, oatk = level90[other["id"]][1], level90[other["id"]][2]
            if float(oatk) == float(v["atk"]) and abs(float(ohp) - float(v["hp"])) <= tolerance:
                stat_candidates.append(other["id"])
        if sid not in stat_candidates:
            raise ValueError(f"{sheet}: {sid} not in stat candidates {stat_candidates}")
        role_candidates = [c for c in stat_candidates if chars[c].get("role") == wb_role]
        if len(stat_candidates) > 1 and role_candidates != [sid]:
            raise ValueError(
                f"{sheet}: ambiguous candidates {stat_candidates}; role-filtered {role_candidates} != [{sid}]"
            )
        checks[sid] = {
            "sheet": sheet,
            "constantsRow": r,
            "element": v["element"],
            "role": v["role"],
            "baseHP": num(v["hp"], "Constants", []),
            "baseATK": num(v["atk"], "Constants", []),
            "localLevel90HP": hp_l,
            "localLevel90ATK": atk_l,
            "hpDiffWorkbookMinusLocal": num(hp_diff, "Constants", []),
            "atkDiffWorkbookMinusLocal": num(atk_diff, "Constants", []),
            "statCandidates": stat_candidates,
            "roleMatchesLocal": chars[sid].get("role") == wb_role,
        }
    return full_rows, partial_rows, checks, role_mismatches, hp_offsets_observed


def extract_sheet(ws, total_time):
    anomalies: list[str] = []
    title = ws.title

    # ---- row 1/2 metadata --------------------------------------------------
    element_raw = ws["C1"].value
    role_raw = ws["C2"].value
    mark_type = ws["D2"].value if ws["D1"].value == "Mark Type" else None
    if element_raw not in ELEMENT_MAP:
        raise ValueError(f"{title}: unexpected element C1={element_raw!r}")
    if role_raw not in ROLE_MAP:
        raise ValueError(f"{title}: unexpected role C2={role_raw!r}")
    element = str(element_raw)
    role = str(role_raw)

    # ---- final damage: rows 46/47/48 --------------------------------------
    headers46 = [ws.cell(46, c).value for c in range(3, 10)]
    if headers46 != FINAL_HEADERS:
        raise ValueError(f"{title}: row46 headers changed: {headers46!r}")
    raw47 = {}
    for offset, col in enumerate(range(3, 10)):  # C..I
        letter = openpyxl.utils.get_column_letter(col)
        value = num(ws.cell(47, col).value, f"{title}!{letter}47", anomalies)
        if value is None:
            raise ValueError(f"{title}: final value {letter}47 is missing/non-numeric")
        raw47[letter] = value
    raw48 = {}
    for col in range(3, 10):  # C..I; C48 is intentionally empty in the workbook
        letter = openpyxl.utils.get_column_letter(col)
        raw48[letter] = num(ws.cell(48, col).value, f"{title}!{letter}48", anomalies)

    damages = {key: raw47[letter] for key, letter in zip(FINAL_KEYS, ["D", "E", "F", "G", "H", "I"])}
    ratios = {key: raw48[letter] for key, letter in zip(FINAL_KEYS, ["D", "E", "F", "G", "H", "I"])}
    if any(v is None for v in ratios.values()):
        raise ValueError(f"{title}: ratio row 48 has missing values: {ratios!r}")
    dps = raw47["C"]

    # ---- derived values: rows 73/74 ---------------------------------------
    headers73 = [ws.cell(73, c).value for c in range(2, 9)]  # B..H
    if headers73 != DERIVED_HEADERS:
        raise ValueError(f"{title}: row73 headers changed: {headers73!r}")
    raw74 = {}
    for col in range(2, 9):  # B..H
        letter = openpyxl.utils.get_column_letter(col)
        if col == 8:  # H74 "Role" is text: Main / Support / -
            raw74[letter] = None if ws.cell(74, col).value is None else str(ws.cell(74, col).value)
        else:
            value = num(ws.cell(74, col).value, f"{title}!{letter}74", anomalies)
            if value is None:
                raise ValueError(f"{title}: derived value {letter}74 is missing/non-numeric")
            raw74[letter] = value
    derived = {key: raw74[letter] for key, letter in zip(DERIVED_KEYS, ["B", "C", "D", "E", "F", "G", "H"])}

    # ---- panel: rows 53..69, columns C..I (G included raw for completeness) --
    panel = {}
    raw_panel_rows = {}
    for row, key, layout in PANEL_ROWS:
        label = ws.cell(row, 2).value
        if not isinstance(label, str) or not label.strip():
            raise ValueError(f"{title}: panel label B{row} missing: {label!r}")
        raw_row = {"B": label}
        for letter in PANEL_COLUMNS:
            col = openpyxl.utils.column_index_from_string(letter)
            raw_row[letter] = num(ws.cell(row, col).value, f"{title}!{letter}{row}", anomalies)
        raw_panel_rows[str(row)] = raw_row

        if layout == "baseStat":
            panel[key] = {
                "label": label,
                "row": row,
                "layout": layout,
                "totalBase": raw_row["C"],
                "total": raw_row["C"],
                "base": raw_row["D"],
                "totalPct": raw_row["E"],
                "minionPct": raw_row["F"],
                "allFriendly": raw_row["H"],
                "squad": raw_row["I"],
            }
        elif layout == "flat":
            panel[key] = {
                "label": label,
                "row": row,
                "layout": layout,
                "totalBase": raw_row["C"],
                "total": raw_row["C"],
                "base": None,
                "totalPct": None,
                "minionPct": None,
                "allFriendly": None,
                "squad": None,
            }
        elif layout == "subtypeBreakdown":
            entry = {
                "label": label,
                "row": row,
                "layout": layout,
                "total": raw_row["C"],
                "totalBase": raw_row["C"],
            }
            for letter, subkey in SUBTYPE_COLUMNS:
                entry[subkey] = raw_row[letter]
            entry["squad"] = raw_row["I"]
            panel[key] = entry
        else:  # pragma: no cover - defensive
            raise ValueError(f"unknown layout {layout}")

    # ---- build hints (heuristic only) -------------------------------------
    build_names = [
        ws.cell(r, 11).value
        for r in range(8, 29)
        if isinstance(ws.cell(r, 11).value, str) and ws.cell(r, 11).value.strip()
    ]
    build_hints = {
        "a17": plain(ws["A17"].value),
        "a19": plain(ws["A19"].value),
        "b19": plain(ws["B19"].value),
        "buildNames": build_names,
    }

    entry = {
        "sheet": title,
        "name": title,
        "element": element,
        "role": role,
        "elementId": ELEMENT_MAP[element],
        "roleId": ROLE_MAP[role],
        "markType": plain(mark_type),
        "final": {
            "totalTime": total_time,
            "damagePerSecond": dps,
            "totalDps": dps,
            **damages,
            "damage": damages,
            "ratios": ratios,
            "derived": derived,
        },
        "panel": panel,
        "buildHints": build_hints,
        "sheetRows": {
            "final": {
                "headerRow": 46,
                "valueRow": 47,
                "ratioRow": 48,
                "headers": dict(zip(["C", "D", "E", "F", "G", "H", "I"], headers46)),
                "values": raw47,
                "ratios": raw48,
            },
            "derived": {
                "headerRow": 73,
                "valueRow": 74,
                "headers": dict(zip(["B", "C", "D", "E", "F", "G", "H"], headers73)),
                "values": raw74,
            },
            "panel": {
                "headerRow": 52,
                "firstRow": 53,
                "lastRow": 69,
                "labelCol": "B",
                "valueCols": PANEL_COLUMNS,
                "rows": raw_panel_rows,
            },
            "meta": {
                "name": plain(ws["A1"].value),
                "element": element,
                "subtype": role,
                "markType": plain(mark_type),
            },
        },
    }
    return entry, anomalies


def build(workbook_path: Path, out_path: Path, data_dir: Path):
    roster, chars, level90 = load_local(data_dir)
    wb = openpyxl.load_workbook(workbook_path, data_only=True, read_only=False)
    try:
        workbook_sheet_count = len(wb.sheetnames)
        constants_ws = wb["Constants"]
        total_time = num(constants_ws["U5"].value, "Constants!U5", [])
        if total_time != 180:
            raise ValueError(f"Constants!U5 totalTime is {total_time!r}, expected 180")
        constants = read_constants(constants_ws)
        full_rows, partial_rows, checks, role_mismatches, hp_offsets_observed = verify_mapping(
            constants, roster, chars, level90
        )
        if len(full_rows) != 38 or len(SHEET_TO_LOCAL) != 38:
            raise ValueError(f"expected 38 mapped characters, got rows={len(full_rows)} mapping={len(SHEET_TO_LOCAL)}")

        missing_ids = [c["id"] for c in roster if c["id"] not in SHEET_TO_LOCAL.values()]
        missing_names = {c["id"]: c.get("name") for c in roster if c["id"] in missing_ids}

        version_ws = wb["Version Log"]
        calc_ws = wb["Calculator"]
        workbook_version = plain(version_ws["B1"].value)
        live_version = plain(version_ws["E1"].value)
        calculator_version = plain(calc_ws["G1"].value)

        character_sheets = [ws for ws in wb.worksheets if ws.title in SHEET_TO_LOCAL]
        sheet_titles = [ws.title for ws in character_sheets]
        if sorted(sheet_titles) != sorted(SHEET_TO_LOCAL):
            raise ValueError(
                "worksheet titles do not match mapping: "
                f"sheets only={sorted(set(sheet_titles) - set(SHEET_TO_LOCAL))}, "
                f"mapping only={sorted(set(SHEET_TO_LOCAL) - set(sheet_titles))}"
            )

        extracted = {}
        unexpected_anomalies = []
        for ws in character_sheets:
            sid = SHEET_TO_LOCAL[ws.title]
            entry, anomalies = extract_sheet(ws, total_time)
            # Cross-check cached final numbers against the sheet's own total time.
            expected_dps = float(entry["final"]["total"]) / float(total_time)
            if abs(float(entry["final"]["damagePerSecond"]) - expected_dps) > 0.01:
                raise ValueError(
                    f"{ws.title}: C47 {entry['final']['damagePerSecond']} != I47/{total_time} ({expected_dps})"
                )
            extracted[sid] = entry
            # Empty cells are expected. Ignore the six known legend strings;
            # anything else unexpected is surfaced in meta notes.
            flagged = [a for a in anomalies if "non-numeric" in a or "boolean" in a or "non-finite" in a]
            allowed_prefixes = tuple(f"{ws.title}!{addr}:" for addr in EXPECTED_TEXT_CELLS)
            unexpected_anomalies.extend(a for a in flagged if not a.startswith(allowed_prefixes))
    finally:
        wb.close()

    # Output chars in the local roster order for stable, readable diffs.
    ordered_chars = {c["id"]: extracted[c["id"]] for c in roster if c["id"] in extracted}
    if len(ordered_chars) != 38:
        raise ValueError(f"expected 38 extracted chars, got {len(ordered_chars)}")

    notes = [
        "All numbers are cached formula results read with openpyxl data_only=True; nothing is recalculated. Values are rounded to 6 decimals (integers stay integers); empty/non-numeric cells become null.",
        "final.totalTime=180 is Constants!U$5 (defined name totalTime). final.damagePerSecond (aliases totalDps) = row47 C = row47 Total I / 180. final.auto/skill/ultimate/mark/minion/total (also final.damage.*) are row47 D..I cumulative damage over 180s, NOT per-second values. final.ratios are row48 D..I (shares of the sum D47:H47; I48 cached 1.0; C48 is empty).",
        "final.derived = row74 B..H with row73 headers (defMultiplier, resMultiplier, markProcRate, markGenRate, attackSpeed, fieldTime, role). H74 'Role' is a slot label Main/Support/'-', not character role; top-level role is C2 (Vanguard/Support/Versatile), roleId normalized to vanguard/support/balanced. Top-level element is C1, elementId normalized to water/fire/dark/light/wind/earth. markType is D2 when D1='Mark Type', else null; sheetRows.meta holds raw values from A1/C1/C2/D2.",
        "PANEL LAYOUTS: rows53-55 hp/atk/def use layout='baseStat' (row52 headers): totalBase=C (alias total), base=D, totalPct=E, minionPct=F, allFriendly=H, squad=I; G is empty.",
        "Rows56-58 maxEnergy/chargeMain/chargeSupp use layout='flat': only C is numeric (totalBase); all other semantic fields are null. D56 is the merged 'Subtypes' legend and D58:G58/H58 are headers Auto/Skill/Ultimate/Mark/Minion; these 6 strings per sheet are stored as null in sheetRows.panel.rows.",
        "IMPORTANT: rows59-69 critRate..dmgMultiplier do NOT use Base/Total%/Minion%/All-Friendly columns. Layout='subtypeBreakdown': total=C (alias totalBase); auto=D, skill=E, ultimate=F, mark=G, minion=H are per-subtype buff contributions; squad=I is the 'All' global/role/slot contribution (row52 header 'Squad Buffs'). These entries have no base/totalPct/minionPct/allFriendly keys; see raw rows for every cached cell including G.",
        "Each of the 17 panel entries carries its raw B-row label and row number. elementDmg/elementPen/ignoreElementRes labels are element-specific (e.g. 'Lux DMG', 'Lux Pen', 'Ignore Lux Res').",
        "sheetRows keeps raw cached cells: final.headers/values/ratios (C..I rows46-48), derived.headers/values (B..H rows73-74), panel.rows keyed '53'..'69' with B..I (valueCols includes G).",
        "buildHints = raw A17/A19/B19 plus non-empty K8:K28 build-library names (K7='Build Details'). The active preset is not unambiguously identifiable from cached cells; these are hints only.",
        "Mapping verified: Constants rows2-43 cached base HP/ATK/element/role vs local character-stats.json level-90 and characters.json. 38/38 matched; caveats (HP offsets, local role differences, missing ids) are in meta.mappingCaveats/mappingChecks/missingLocalIds.",
        "Constants rows 6,16,20,24 are partial legacy rows with no HP/ATK (Caramel, Laru, Noya, unnamed) and no character sheets; ignored. Burst Window cols J..P and Damage Calcs rows below 74 are not extracted.",
    ]
    if unexpected_anomalies:
        notes.append("Unexpected non-numeric cells in requested ranges: " + "; ".join(unexpected_anomalies))

    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = {
        "meta": {
            "sourceWorkbook": workbook_path.name,
            "generatedAt": generated_at,
            "generator": GENERATOR,
            "workbookVersion": workbook_version,
            "liveVersion": live_version,
            "calculatorVersion": calculator_version,
            "sheetCount": len(character_sheets),
            "characterSheetCount": len(character_sheets),
            "workbookSheetCount": workbook_sheet_count,
            "mappedCount": len(ordered_chars),
            "missingLocalIds": missing_ids,
            "missingLocalNames": missing_names,
            "totalTime": total_time,
            "totalTimeCell": "Constants!U$5",
            "rounding": "6 decimals (round half to even via Python round)",
            "mappingCaveats": {
                "hpOffsetsWorkbookMinusLocal": hp_offsets_observed,
                "roleMismatches": role_mismatches,
                "notes": [
                    "firstlight-noya: workbook Constants HP 99662 vs local level-90 HP 94662 is the known +5000 patch; ATK 6966 and element Lux/light and role Vanguard/vanguard match.",
                    "kanasi (Canace): workbook HP 43963 vs local 43962 differs by 1; ATK 6385, element Ventus/wind and role Versatile/balanced match.",
                    "yuanwei (Iris): workbook C2/Constants role Support but local characters.json role is balanced; HP 43595, ATK 6333 and Aqua/water match exactly and the mapping is confirmed by the supplied table and unique stats.",
                    "leafia and kaede: local characters.json role is null; workbook C2 role is Versatile (normalized roleId balanced); HP/ATK/element uniquely identify both.",
                ],
            },
            "unmappedConstantsRows": partial_rows,
            "notes": notes,
        },
        "chars": ordered_chars,
    }
    out["meta"]["mappingChecks"] = checks
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(dump_readable(out))
        fh.write("\n")
    return out, out_path.stat().st_size


def _inline_path(path):
    """Paths whose objects/lists are rendered on one line for readability."""
    if not path:
        return False
    if path[0] == "meta":
        return len(path) >= 3
    if path[0] == "chars" and len(path) >= 3:
        rest = path[2:]
        if rest in {("final", "damage"), ("final", "ratios"), ("final", "derived"), ("buildHints",)}:
            return True
        if len(rest) == 2 and rest[0] == "panel":
            return True
        if rest in {("sheetRows", "derived"), ("sheetRows", "meta")}:
            return True
        if len(rest) == 3 and rest[:2] == ("sheetRows", "final"):
            return True
        if len(rest) == 4 and rest[:3] == ("sheetRows", "panel", "rows"):
            return True
    return False


def _compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(", ", ": "))


def _pretty(value, level=0, path=()):
    pad = " " * level
    if isinstance(value, dict):
        if not value:
            return "{}"
        if _inline_path(path):
            return _compact(value)
        items = []
        for key, item in value.items():
            items.append(" " * (level + 1) + json.dumps(str(key), ensure_ascii=False) + ": " + _pretty(item, level + 1, path + (str(key),)))
        return "{\n" + ",\n".join(items) + "\n" + pad + "}"
    if isinstance(value, list):
        if not value:
            return "[]"
        if path == ("meta", "notes"):
            items = [" " * (level + 1) + json.dumps(item, ensure_ascii=False) for item in value]
            return "[\n" + ",\n".join(items) + "\n" + pad + "]"
        if _inline_path(path) or all(not isinstance(item, (dict, list)) for item in value):
            return _compact(value)
        items = [" " * (level + 1) + _pretty(item, level + 1, path) for item in value]
        return "[\n" + ",\n".join(items) + "\n" + pad + "]"
    return json.dumps(value, ensure_ascii=False)


def dump_readable(data):
    return _pretty(data, 0, ())


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workbook", type=Path, default=DEFAULT_WORKBOOK)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    args = parser.parse_args(argv)
    out, size = build(args.workbook, args.out, args.data_dir)
    meta = out["meta"]
    print(f"wrote {args.out} ({size} bytes)")
    print(f"workbook={meta['sourceWorkbook']} version={meta['workbookVersion']} sheets={meta['workbookSheetCount']} characterSheets={meta['characterSheetCount']}")
    print(f"mapped={meta['mappedCount']} missingLocalIds={meta['missingLocalIds']}")
    for sid in ("firstlight-noya", "qiandushi"):
        c = out["chars"][sid]
        f = c["final"]
        print(f"sample {sid} ({c['sheet']}): DPS={f['damagePerSecond']} total={f['total']} ratios={f['ratios']}")


if __name__ == "__main__":
    main()
