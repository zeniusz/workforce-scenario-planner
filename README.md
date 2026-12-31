# Workforce Scenario Planner

**See who will be missing when part of a company grows, and the cheapest way to fill the roles.**

[Open the live app](https://zeniusz.github.io/workforce-scenario-planner/)

![The plan: each line shows who fills a role, how, by when and at what cost](docs/plan.png)

## The problem

A manufacturer wants its automation business to grow 15% in two years. It needs more robotics technicians and controls developers. At the same time people leave and retire, and work is ending in other teams.

HR has to answer three questions, usually from separate spreadsheets:

- Who will be missing, where and why?
- Should we hire, retrain or move people?
- What does it cost, and will they be ready in time?

Hiring for every role is the easy answer, but often not the best one. People whose work is ending may already have most of the skills.

## The solution

One page that answers all three questions from the same numbers:

| Question | Answer in the app |
|---|---|
| Who will be missing? | **Missing people** shows the gap for each job, and who will need a new role |
| Hire, retrain or move? | **Options** compares three ways to fill the roles within the budget |
| What does it cost, and when is it ready? | **Plan** shows people, months and cost for every step |
| What if the job is new? | **New role** reads a description or job ad and finds who comes close |

## Where AI is used

| Task | Who does it |
|---|---|
| Find the skills in a job description or job ad | AI, and it shows the sentence behind each skill in an ad |
| Find the current jobs closest to a new role | Calculated from the skills the AI found |
| Understand an unfamiliar name for a business in a typed scenario | AI, and it says how it understood it |
| Read numbers, times and countries in a typed scenario | Fixed rules |
| Calculate the shortfall, plan and costs | Exact calculation, no AI |

The AI suggests and a person decides: every skill can be removed or added, and a typed scenario can be undone. The model (MiniLM) runs in the browser, so what you type is never sent anywhere.

## What the app does

Set the scenario at the top: business area, growth, time, budget and countries. Every change updates all views at once.

Or type it: "Hydrogen grows 20% in Germany with €1 million". The app fills in the controls and marks what it changed, so you can check it or undo it.

![A typed scenario: the changed controls are marked](docs/typed.png)

### Missing people

Which jobs will be short, and whose work is ending in the same countries.

![Missing people: today, leaving, needed and short for each job](docs/missing.png)

### Options

Hiring only, retraining only and a combination, side by side. Click the chart to try another budget.

![Options: three ways to fill the roles and what each budget achieves](docs/options.png)

### Plan

Who fills which role, by when and at what cost (first picture above). Open a line for its skills and cost calculation, or mark a role as urgent. Questions such as "What if we had €200,000 more?" are answered from the plan's own numbers.

### New role

Describe a job nobody has yet, or paste a job ad. The app suggests the skills it needs and shows the sentence each one came from. Then it lists the current jobs that come closest.

![A job ad with its skills, their source sentences and the closest current jobs](docs/new-role.png)

### PDF report and phone

Save the result as a two-page PDF. Everything also works on a phone.

![The two-page PDF report](docs/report.png)

![The three views on a phone](docs/phone.png)

### Example

Automation grows 15% in Austria, Germany and the United States within 24 months, with €500,000 to spend. 68 people will be missing: 32 from growth, 34 from people leaving and 2 from retirement.

| Option | Roles filled | Cost | Jobs saved |
|---|---|---|---|
| **Combined** | **28 of 68** | €486,491 | 16 |
| Hiring only | 23 of 68 | €493,609 | 0 |
| Retraining only | 21 of 68 | €471,530 | 15 |

"Jobs saved" counts people whose current work is ending and who get a new role. Filling all 68 roles would cost about €1.6 million.

## How it works

- **Data.** A script creates a fictional company with 7,500 people in 691 teams, 150 sites and 40 countries, with 48 jobs and 73 skills.
- **Planning.** The planner compares possible hires, moves and retraining together, using minimum-cost flow. It fills as many roles as the budget allows, at the lowest cost.
- **Reading text.** The language model compares each phrase with the 73 skills. Benefits and company texts in a job ad are skipped.

It is plain HTML, CSS and JavaScript, without a server.

## Design

The app is for an HR manager with a few minutes, so the answer comes first.

- **One place for the scenario.** The controls stay on top, and results change as you type. On a phone they fold into one line.
- **Headings give the answer**, for example "Automation will be 68 people short".
- **The plan looks like a production schedule**, a format people in manufacturing know. Every bar uses the same time scale.
- **Colour has a meaning.** Green is move, blue is retrain, orange is hire. The set was checked for colour blindness, and every bar also has a text label.
- **Details stay closed** until you open them.

The first version had more screens, a flow diagram and longer texts. It was hard to follow, so they were removed.

## How it was tested

| Check | Result |
|---|---|
| Planner compared with SciPy's solver | 300 random scenarios, no differences |
| Suggested skills for 30 job descriptions | 29 of 38 expected skills found (22 with word matching alone) |
| Closest current job for the same 30 | First suggestion right for 19, in the top three for 24 |
| Skills found in 8 new job ads | 28 of 34 expected skills; 38 of the 40 skills listed make sense |
| 25 typed scenarios | 20 read fully right on the first try |
| App in a real browser | Every view at desktop and phone size, by keyboard, and the PDF |
| Accessibility (axe) | No problems found on desktop or phone |

All test texts were written by the same author as the skill list, so real ones could score lower. The table shows the first run on the ads and scenarios. Some gaps it showed were then fixed, so running the check again gives a higher score for scenarios.

## Limits

- All people and figures are invented, including costs, pay and leaving rates. The results show the method, not real savings.
- Costs cover recruiting, training and moving, not salaries.
- It plans for teams. It holds no names and never scores a person.
- Real use needs the company's own data, a data protection review and the works council's agreement.
- Typed scenarios, descriptions and job ads work in English only. The first use downloads about 23 MB from jsDelivr and Hugging Face.

## Run it yourself

You need [Python](https://www.python.org/downloads/). In the project folder, run:

```
python -m http.server 8000
```

Then open http://localhost:8000.

To run the tests, you also need [Node.js](https://nodejs.org/):

```
pip install -r requirements-dev.txt
node --test tests/engine.test.mjs
python tests/test_solver.py
python tests/test_app.py
python tests/eval_skills.py
python tests/eval_reading.py
```

## Files

- `js/engine.js`: shortfall and planner
- `js/skills.js`: skills matching and reading job ads
- `js/scenario.js`: reading typed scenarios
- `js/app.js`, `js/charts.js`, `js/report.js`: screens, charts and PDF
- `pipeline/`: creates the fictional data
- `tests/`: all checks
