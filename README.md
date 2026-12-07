# Boston Public Schools Enrollment Trends

An interactive web app that looks at three decades of Boston Public Schools (BPS) enrollment by grade level, student group and school, using Massachusetts open data.

**Live site:** `https://<your-username>.github.io/bps-enrollment/`

## Why this project

BPS is planning for a smaller district. Enrollment has fallen from about 63,800 students in 1997–98 to about 44,400 in 2025–26, and the district has voted to close more schools. Decisions about buildings, staffing and budgets depend on knowing **where** enrollment is falling and **who** is still enrolled. This tool puts that picture in one place.

## Key findings (2025–26 data)

- **30% fewer students than in 1998**, and **17% fewer than ten years ago**.
- **Elementary grades are shrinking fastest.** Grades 1–5 are down about 21% since 2015–16. Smaller elementary classes now mean smaller middle and high school classes later.
- **Needs are not shrinking at the same rate.** Total enrollment fell 17% over the decade, but the number of students with disabilities went *up* about 3%. Their share rose from 19.7% to 24.4%. That matters for special education staffing, specialized classroom space and transportation.

## What's in the app

| Section | What it shows |
|---|---|
| Headline figures | Current enrollment, 1-year and 10-year change, share of students with disabilities |
| Three decades of enrollment | District total since 1994, with a 10-year view and a data table |
| Where the losses are | Grade bands (Pre-K/K, 1–5, 6–8, 9–12) indexed to a common base year |
| Who is enrolled | Shares of high-needs students, English learners and students with disabilities |
| School explorer | Every school since 2015–16: searchable, sortable, with each school's trend |

## Data

- **Source:** Massachusetts DESE, *Enrollment: Grade, Race/Ethnicity, Gender, and Selected Populations* ([Education-to-Career data hub](https://educationtocareer.data.mass.gov/), dataset `t8td-gens`). Counts are as of October 1.
- **District history** (1994–present) is stored in `data/district.json`.
- **School records** load in the browser from the state's open data API, so new years show up automatically. To work offline, run `python scripts/refresh_data.py --schools` to save `data/schools.json`, which the app uses first if it's present.
- **Caveats:** English learner definitions change in 2011. "High needs" begins in 2013 and drops in 2015 because the low-income measure changed. Low-income counts are missing from 2015 to 2021. Schools that closed, merged or got new state codes appear as separate records. Commonwealth charter schools are not included.

## Built with

Plain HTML, CSS and JavaScript, with [Chart.js](https://www.chartjs.org/) (bundled in `vendor/`). There's no build step or server. It's hosted on GitHub Pages and supports light and dark modes and phone layouts.

## Run it locally

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## Update the data

```bash
python scripts/refresh_data.py            # district history
python scripts/refresh_data.py --schools  # also cache school records
```

## Roadmap

- **v2:** Add building capacity and utilization (enrollment vs. seats) with a map by neighborhood.
- **v3:** Add 5-year projections from grade progression and birth data, and compare them with the schools on the closure list.

---
Built by [Your Name] · [LinkedIn](https://www.linkedin.com/) · Data: Massachusetts DESE
