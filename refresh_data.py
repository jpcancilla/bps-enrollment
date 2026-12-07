"""Refresh the data files from the Massachusetts Education-to-Career open data API.

Usage (from the project folder):
    python scripts/refresh_data.py            # update data/district.json only
    python scripts/refresh_data.py --schools  # also save data/schools.json

data/district.json powers the district charts. If data/schools.json exists, the
site reads school records from it instead of calling the API in the browser.
Uses only the Python standard library.
"""
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://educationtocareer.data.mass.gov/resource/t8td-gens.json"
DISTRICT_CODE = "00350000"  # Boston
SCHOOL_START = 2016
GRADES = ["pk", "k"] + [f"g{i}" for i in range(1, 13)]
DATA = Path(__file__).resolve().parent.parent / "data"


def fetch(params):
    url = f"{API}?{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(url, timeout=60) as resp:
        return json.load(resp)


def main():
    DATA.mkdir(exist_ok=True)

    district_fields = ["sy", "total_cnt"] + [f"{g}_cnt" for g in GRADES] + [
        "sp_cnt", "el_cnt", "swd_cnt", "li_cnt", "hn_cnt",
        "as_pct", "baa_pct", "hl_pct", "wh_pct", "mnhl_pct",
    ]
    district = fetch({
        "$select": ",".join(district_fields),
        "org_code": DISTRICT_CODE,
        "$where": "sy >= '1994'",
        "$order": "sy",
    })
    (DATA / "district.json").write_text(json.dumps(district, indent=0))
    print(f"district.json: {len(district)} years ({district[0]['sy']}-{district[-1]['sy']})")

    if "--schools" in sys.argv:
        school_fields = ["sy", "dist_code", "org_code", "org_name", "total_cnt", "el_cnt", "swd_cnt", "hn_cnt"] + [
            f"{g}_cnt" for g in GRADES
        ]
        types = json.loads((DATA / "school_types.json").read_text())
        codes = [DISTRICT_CODE] + list(types.get("charter_districts", {}))
        code_list = ",".join(f"'{c}'" for c in codes)
        schools = fetch({
            "$select": ",".join(school_fields),
            "$where": f"dist_code in({code_list}) AND org_type='School' AND sy>='{SCHOOL_START}'",
            "$order": "sy,org_code",
            "$limit": "10000",
        })
        (DATA / "schools.json").write_text(json.dumps(schools, indent=0))
        print(f"schools.json: {len(schools)} school-year records")


if __name__ == "__main__":
    main()
