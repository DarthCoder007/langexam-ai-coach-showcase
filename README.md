# 🎓 LangExam AI Coach

An AI-powered exam coach for **IELTS Academic, TOEFL iBT, TestDaF and Goethe-Zertifikat**, covering reading, listening, writing and speaking. Mobile app with its own backend, currently **preparing for release** by SHEVODESIGN LTD.

> This is a **showcase repository**: product overview, architecture and selected code. The full source code is private. I am happy to walk through it in an interview.

## ✨ What It Does

- **Adaptive placement test:** estimates a learner's level in 12 questions with a statistical model
- **Writing and speaking feedback:** scored against each exam's own criteria, including photos of handwritten answers and voice recordings
- **Spaced-repetition vocabulary:** schedules each card for the day it is about to be forgotten
- **Personal coach:** daily plan, mistake notebook, remedial tests and progress trends
- **Full offline mode:** the app keeps working without a server or an AI provider

## 🏗 Architecture

```mermaid
flowchart LR
  A[React Native app<br/>Expo, TypeScript] -->|HTTPS| B[Node.js API]
  A --> C[(On-device storage<br/>and offline engine)]
  B --> D[(SQLite)]
  B --> E[Claude API<br/>evaluation, OCR, content]
  B --> F[OpenAI API<br/>transcription, voice]
```

## 🧠 Engineering Highlights

- **Two model tiers:** a fast model for short tasks and a stronger one for evaluations, to balance quality and cost
- **Cost control:** daily quotas per user and a server-wide cap on paid AI calls
- **Shared content pool:** generated exercises are reused before new ones are paid for
- **Privacy:** photos and recordings leave the device only after consent, and users can delete their account and data in the app
- **Quality checks:** strict TypeScript, linting, and automated tests for the app and the server

## 📐 Selected Code

| File | What it shows |
|---|---|
| [adaptive-placement.ts](samples/adaptive-placement.ts) | Ability estimation with a **3-parameter logistic model** (item response theory): guessing floor, Bayesian prior and MAP estimate on a grid |
| [spaced-repetition.ts](samples/spaced-repetition.ts) | **FSRS** scheduler: forgetting curve, memory stability and migration from an older algorithm |

The files are excerpts from the app. They import private modules, so they are for reading and do not run on their own.

## 🛠 Tech Stack

React Native · Expo · TypeScript · Node.js · SQLite · Zod · Claude API · OpenAI API · Vitest

## © License

Copyright © 2026 Necati Mehmet Yerdelen. **All rights reserved.** See [LICENSE](LICENSE). Published for portfolio review only.
