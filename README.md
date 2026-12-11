# Are Boston's schools serving all students equitably?

**Boston Public Schools Enrollment & Facilities Explorer**

An interactive web app that puts three decades of Boston Public Schools (BPS) enrollment next to the buildings students learn in. It shows where enrollment is falling, which students are still enrolled, and how full each school building is now and may be in three years.

**Live site:** [jpcancilla.github.io/bps-enrollment](https://jpcancilla.github.io/bps-enrollment/)

## Why this project

BPS is planning for a smaller district. Enrollment has fallen from about 63,800 students in 1997–98 to about 44,400 in 2025–26, and the district has voted to close more schools. Decisions about buildings, staffing and budgets depend on knowing **where** enrollment is falling, **who** is still enrolled, and **how well each building's size fits its students**. This tool combines state enrollment data with BPS's own facilities planning metrics to show that in one place.

## Key findings

- **30% fewer students than in 1998, and 17% fewer than ten years ago** (53,530 in 2015–16 to 44,416 in 2025–26).
- **The early grades are shrinking fastest.** K2 through grade 6 is down about 19% since 2015–16, more than any other grade band. Smaller elementary classes now mean smaller middle and high school classes later.
- **Fewer students does not mean fewer students with disabilities.** While total enrollment fell 17%, the number of students with disabilities rose about 3% (10,555 to 10,832), which affects special education staffing, specialized classroom space and transportation.
- **Too many seats in some buildings, too few in others.** BPS buildings have about 50,700 seats for about 44,600 students (roughly 88% full). Even so, 40 buildings averaged over 100% utilization in the last five years, while 9 averaged under 60%.

## What's in the app

| Page / section | What it shows |
|---|---|
| **Main page** (`index.html`) | |
| Header | Empty seats, schools over capacity, schools under 60% utilized, enrollment change since the late 1990s |
| School explorer: do buildings fit their students? | Every open school, including in-district charters: seats vs. students, utilization now and in three years if its trend continues. Each school has a profile with color-coded utilization, building quality, special education space, and how its students compare with the district |
| Who serves students with disabilities? | One dot per school, colored by type, with a toggle for English language learners |
| **Enrollment history** (`trends.html`) | |
| Three decades of enrollment: who is enrolled | Total enrollment, students with disabilities and English learners since 1994 (English learners dashed before the state's 2010–11 definition change), with a 10-year view and a data table |
| Where the losses are: grade levels | Grade bands (K0–K1, K2–6, 7–8, 9–12) indexed to 2015–16 |

### School explorer

- **Headline numbers** for whatever is selected: seats, students, empty seats, and how full the buildings are now and projected, plus how many schools are under 60% or over 100% full.
- **Table:** school, grades, students, seats, and a color-coded "Building Utilization" bar, with a mark at 100% of capacity. Orange is under 60%, blue 60–100%, purple over 100%. Two sortable columns show each school's share of students with disabilities (% SWD) and multilingual learners (% ML), shaded by how far it is from the district share.
- **Filters** (choose more than one in each row; the rows work together). Open enrollment, special application and in-district charter are selected when the page opens, and the first school's profile opens with them.
  - **Grades Served:** grade bands K0–K1, K2–6, 7–8 and 9–12. A school counts under every band it enrolls.
  - **% Students Assigned:** under 60%, 60–85%, 85–100%, over 100%.
  - **Type:** open enrollment, special application (including the three exam schools), in-district charter, and day school.
- **Who serves students with disabilities?** A dot chart under the explorer: one dot per open school, placed by its share of students with disabilities (state count) and colored by school type, with each type's enrollment-weighted average. Selecting a dot opens the school's profile. Day schools are left out.
  A toggle switches the same chart to English language learners.
- **Scheduled closures:** schools the Boston School Committee has voted to close carry a "Closing June 2027" or "Closing June 2028" tag in the table and a note in their profile.
- **School profile:** current utilization, BPS's 5-year average and projected utilization; Building Experience Score; whether the building can serve all students (BPS's continuum-of-services rating); and the shares of students with disabilities, multilingual learners and students living nearby, each compared with the district or school-level average. Next to it, a chart of the school's last five years of state enrollment counts: total, students with disabilities and English learners.

## Data

| Data | Source | How it's used |
|---|---|---|
| District enrollment, 1994–present | Massachusetts DESE, *Enrollment: Grade, Race/Ethnicity, Gender, and Selected Populations* ([Education-to-Career data hub](https://educationtocareer.data.mass.gov/), dataset `t8td-gens`) | Stored in `data/district.json` |
| School enrollment, 2020–21–present | Same DESE dataset, for BPS and its six in-district (Horace Mann) charter schools | Loaded live from the state's open data API; used for each school's enrollment trend and profile chart |
| School enrollment used in the explorer | BPS Long-Term Facilities Planning decision-making metrics (October snapshot) | Stored in `data/facilities.json`; used for students, "current utilization" and the starting point of projections |
| Building capacity, utilization, Building Experience Score, continuum of services | BPS Long-Term Facilities Planning [decision-making metrics](https://www.bostonpublicschools.org/about-bps/capital-planning/ltfp/data), updated November 2, 2026 | Stored in `data/facilities.json`, matched to state school codes |
| School types | BPS high school choice list (special application and exam schools), BPS school types page (in-district charters), BPS special education day schools | Stored in `data/school_types.json` and editable |

### Methods and caveats

- **Years** are labeled by the spring year, so "2026" means the 2025–26 school year. Counts are as of October 1.
- **In-district charters** are part of BPS but report to the state as separate districts. The school explorer adds them back. District-level charts use the state's Boston district count, which does not include them.
- **Buildings vs. schools:** the facilities file lists buildings. Schools with more than one building (Eliot, Kilmer, Roosevelt, Shaw-Taylor, Kennedy Academy) are combined: capacity is added up, and utilization and Building Experience Score are weighted by building capacity.
- **Explorer enrollment** is BPS's own October count from the facilities planning file, and **Current utilization** divides it by building capacity. **Projected utilization** starts from the BPS count and follows the school's straight-line trend in the state's yearly counts since 2020–21 for three years, then divides by building capacity. It is a trend line, not a forecast, and does not account for closures, mergers, grade reconfigurations, new housing or assignment policy.
- **Matching gaps:** Frederick Elementary appears in the facilities file but not in the state's 2025–26 records. Clap, Community Academy, Dever, Excel High, Lyon High and Winthrop have state records but no building record because they have closed, so the explorer leaves them out and they don't count toward district averages. Margarita Muñiz Academy has no listed capacity.
- **Definitions change over time:** English learner counts shift in 2011, and low-income counts are missing from 2015 to 2021, when the state used a different measure.

## Built with

Plain HTML, CSS and JavaScript, with [Chart.js](https://www.chartjs.org/) bundled in `vendor/`. There's no build step or server. It's hosted on GitHub Pages and supports light and dark modes and phone layouts.

## Project files

```
index.html               Main page: header, school explorer, dot chart
trends.html              Enrollment history page (three decades of state data)
app.js                   Data loading, calculations, charts and filters
styles.css               Styling, including dark mode
data/district.json       District enrollment, 1994–present
data/facilities.json     BPS building metrics, keyed by state school code
data/school_types.json   School type lookup (edit to reclassify a school)
scripts/refresh_data.py  Downloads fresh enrollment data from the state
vendor/chart.umd.min.js  Chart.js
social-card.png          Preview image for LinkedIn and other link previews
```

## Run it locally

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## Update the data

```bash
python scripts/refresh_data.py            # district history
python scripts/refresh_data.py --schools  # also save school records to data/schools.json
```

If `data/schools.json` exists, the site uses it instead of calling the state's API.

## Roadmap

- Map of schools by neighborhood, colored by utilization
- Building condition (Building Experience Score) compared with demand and utilization
- Special education capacity: buildings that provide a continuum of services compared with where students with disabilities are enrolled

---
Built by John Cancilla · [LinkedIn](https://www.linkedin.com/in/john-cancilla/) · Data: Massachusetts DESE and Boston Public Schools
