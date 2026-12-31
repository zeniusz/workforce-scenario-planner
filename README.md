# Workforce Scenario Planner

Do we have the people for where the business is going? Set a growth scenario and see whether to hire, retrain or move people, what it costs and why.

All companies, people and figures are made up. It plans for teams and never scores a person.

## Run it

```
python -m http.server 8000
```

Then open http://localhost:8000

## Screens

- **Overview**: how many people are missing, how many the budget covers, and the recommendation
- **Compare**: combined, hiring only and retraining only
- **Plan**: who moves where, with each cost calculation
- **New role**: describe a job in English; a small AI model in the browser finds the closest current jobs
- **Scenario**: growth, countries, time, budget and assumptions

## Limits

- Data and costs are invented; real use needs the company's own figures, a data protection review and works council agreement.
- The AI matching is English only and was tested on a small set written by the same author as the skill descriptions.
- The AI library and model are downloaded from jsdelivr and Hugging Face on first use.
