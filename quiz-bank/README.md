# Weekly quiz bank

The Worker loads one reviewed JSON file for the current Monday–Saturday story week:

`quiz-bank/YYYY-MM-DD.json`

The date is the Monday (IST) of the quiz week. For example, the week beginning 7 December 2026 uses `quiz-bank/2026-12-07.json`.

## Required format

```json
{
  "week_start": "2026-12-07",
  "title": "Weekly Quiz — Stories from 7 to 12 December 2026",
  "questions": [
    {
      "en": "English question",
      "te": "తెలుగు ప్రశ్న",
      "options": [
        { "en": "English option A", "te": "తెలుగు ఎంపిక A" },
        { "en": "English option B", "te": "తెలుగు ఎంపిక B" },
        { "en": "English option C", "te": "తెలుగు ఎంపిక C" },
        { "en": "English option D", "te": "తెలుగు ఎంపిక D" }
      ],
      "answer": 0
    }
  ]
}
```

The `questions` array must contain exactly 25 questions. `source_stories` should list the exact published Story titles used; the Worker does not require six daily Story posts. Every question and all four options must have non-empty English and Telugu text. `answer` is a zero-based integer from 0 to 3.

## Preparation and publishing

1. Prepare questions using only the Stories actually published during that week. Do not assume a Story exists for every calendar day; record the exact source Story titles in `source_stories`.
2. Review factual accuracy, Telugu/English meaning alignment, age suitability (8–15), and duplicate questions.
3. Add the dated JSON file to this folder before Sunday 4:00 PM IST.
4. At 4:00 PM IST, the Worker loads the bank and saves it as an Admin-reviewable D1 draft. The Admin's **Generate / Retry Draft** action can retry loading the same file after 4:00 PM.
5. Review the 25 questions in Admin and use **Publish Prepared Quiz** manually. Loading a bank never publishes the quiz.

The quiz preparation path does not call Workers AI and does not consume Workers AI neurons. If a dated file is missing or invalid, Admin reports the reason and publishing remains manual.
