# Workforce Scenario Planner

A planning tool for HR. It shows who will be missing when part of a company grows, and whether to hire, retrain or move people, with the cost and the reasons.

HTML · CSS · JavaScript · Transformers.js (MiniLM) · Python · Playwright

**[Open the live app](https://zeniusz.github.io/workforce-scenario-planner/)**

![The plan: each line shows who fills a role, how, by when and at what cost](docs/plan.png)

> The company, its people and all figures are fictional. The results show the method, not real savings.

## The problem

A manufacturer wants its automation business to grow 15% in two years. It needs more robotics technicians and controls developers. At the same time people leave and retire, and work is ending in other teams.

HR has to answer three questions, usually from separate spreadsheets:

- Who will be missing?
- Should we hire, retrain or move people?
- What does it cost, and will they be ready in time?

Hiring for every role is the easy answer, but often not the best one. People whose work is ending may already have most of the skills.

## What it does

The scenario at the top is one sentence: "Automation grows 15% in 24 months with €500,000 in Austria, Germany and the United States". Change any part and every view updates at once.

- **Missing people:** the gap for each job, and who will need a new role in the same countries.
- **Options:** hiring only, retraining only and a combination, side by side. Drag the budget line to try another budget.
- **Plan:** who fills which role, by when and at what cost. Open a line for the reasons, or mark a role as urgent.
- **Ask about the plan:** "What if we get 6 more months?" or "Why are no controls developers filled?" The answer is calculated from the plan, and a "what if" can be applied with one click.
- **New role:** describe a job nobody has yet, or paste a job ad. See the skills it needs and who comes close.
- **Type it instead:** write "Hydrogen grows 20% in Germany with €1 million" and the app sets the controls. You can undo it.
- **Share:** a ready-made message with the main numbers and a link that opens the same plan, including added roles. Open it in your email app, copy it, or save a two-page PDF. The app sends nothing itself.

## Where the AI fits

| Task | Who does it |
|---|---|
| Find the skills in a description or job ad | AI. For an ad it shows the sentence behind each skill |
| Understand an unfamiliar name for a business in a typed scenario | AI, and it says how it understood it |
| Understand what a question about the plan is asking | AI. It says so when the plan can't answer |
| Read numbers, times, countries and job names | Fixed rules |
| Calculate the shortfall, plan, costs and every answer | Exact calculation, no AI |

The AI suggests and a person decides: every skill can be removed or added. The model runs in the browser, so what you type is never sent anywhere. If you add a role, its name is part of the link you share.

## Screenshots

| Missing people | Options |
|---|---|
| ![Missing people: today, leaving, needed and short for each job](docs/missing.png) | ![Options: three ways to fill the roles and what each budget achieves](docs/options.png) |
| **New role, from a job ad** | **Typed scenario, with the changes marked** |
| ![A job ad with its skills, their source sentences and the closest current jobs](docs/new-role.png) | ![A typed scenario: the changed controls are marked](docs/typed.png) |
| **A question about the plan** | **Share** |
| ![A typed question with its calculated answer](docs/ask.png) | ![The ready-made message with email, copy and PDF buttons](docs/share.png) |

**On a phone**

![The views on a phone](docs/phone.png)

**PDF report**

![The two-page PDF report](docs/report.png)

## Example

Automation grows 15% in Austria, Germany and the United States within 24 months, with €500,000 to spend. 68 people will be missing: 32 from growth, 34 from people leaving and 2 from retirement.

| Option | Roles filled | Cost | Jobs saved |
|---|---|---|---|
| **Combined** | **28 of 68** | €486,491 | 16 |
| Hiring only | 23 of 68 | €493,609 | 0 |
| Retraining only | 21 of 68 | €471,530 | 15 |

"Jobs saved" counts people whose current work is ending and who get a new role. Filling all 68 roles would cost about €1.6 million.

## Run it

You need [Python](https://www.python.org/downloads/). In the project folder, run:

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

Tests also need [Node.js](https://nodejs.org/) and Chrome or Edge:

```bash
pip install -r requirements-dev.txt
node --test tests/engine.test.mjs
python tests/test_solver.py
python tests/test_app.py
python tests/eval_skills.py
python tests/eval_reading.py
```

## Results

| Check | Result |
|---|---|
| Planner compared with SciPy's solver | 300 random scenarios, no differences |
| Skills found in 30 short job descriptions | 29 of 38 expected skills (22 with word matching alone) |
| Closest current job for the same 30 | First suggestion right for 19, in the top three for 24 |
| Skills found in 8 new job ads | 28 of 34 expected skills; 38 of the 40 skills listed make sense |
| 25 typed scenarios | 20 read fully right on the first try |
| 30 typed questions about the plan | 23 understood on the first try |
| App in a real browser | Every view at desktop and phone size, by keyboard, plus sharing, links and the PDF |
| Accessibility (axe) | No problems found on desktop or phone |

All test texts were written by the same author as the skill list, so real ones could score lower. Some gaps in the typed scenarios and questions were fixed after that first run, so running the check again gives a higher score.

## How it is built

- **Data:** a script creates 7,500 people in 691 teams, 150 sites and 40 countries, with 48 jobs and 73 skills.
- **Planner:** minimum-cost flow compares possible hires, moves and retraining together. It fills as many roles as the budget allows, at the lowest cost.
- **Design:** the scenario reads as a sentence, headings give the answer, details stay closed until you open them, and the plan looks like a production schedule. Green is move, blue is retrain, orange is hire, checked for colour blindness and always with a text label.

```
index.html          the page (with styles.css)
js/engine.js        shortfall and planner
js/skills.js        skills matching and reading job ads
js/scenario.js      reading typed scenarios
js/ask.js           questions about the plan
js/app.js           screens (with charts.js and report.js)
data/               fictional company and skill vectors
pipeline/           creates the data
tests/              all checks
docs/               screenshots
```

## Limits and next steps

**Limits:** costs cover recruiting, training and moving, not salaries. The app plans for teams, holds no names and never scores a person. Text must be in English. An unusual question can be misread and get the answer to a different one. The first use of the AI downloads about 23 MB from jsDelivr and Hugging Face.

**Before real use:** the company's own data, a data protection review and the works council's agreement.

**Next:** job ads in German, and a test with ads the author did not write.
