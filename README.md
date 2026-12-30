# 🏋 Fitness Life — by Coach John Kamel

A premium, mobile-first **Progressive Web App (PWA)** for **Coach John Kamel** and his gym
members. Performance gauges, live coach chat, and workouts presented as a clean training table.

Hosted on **GitHub Pages**. Data lives in **Firebase Realtime Database** and updates live on
every device. Access is enforced by `database.rules.json`.

---

## 🔑 Logging in

- **Members** tap **Member Login** and enter their personal 4-digit code. The coach sees
  and changes codes in the coach dashboard. Codes are never stored in this repository.
- **The coach** taps **Coach Login** and uses his own email and password.

> A member can change their name and photo, mark a workout day complete, and chat.
> Everything else is read-only — the coach controls all stats and content.

---

## 🏋 The workout table

A **workout** is a training day (e.g. "Pull 1"). When a member taps a workout day it
opens as the coach's table:

```
#  |  Sets & Reps  |  Exercise  |  Rest  |  Tools  |  Weight
```

- A highlighted **day-banner** row spans the table (e.g. "PULL 1").
- Rows are auto-numbered down the left.
- **Any cell may be left blank** — warm-ups and stretches (e.g. "Dynamic Stretch")
  simply show a dash.
- The **Tools** column accepts free text, including **Arabic notes**
  (e.g. `سرعة بطيئة مشي بس`). Right-to-left text is handled automatically.
- On phones the table **scrolls sideways** so no column gets crushed.

The coach builds workouts in this exact structure: **Coach Login → Manage → Workout
Days → Add Workout Day**. Each row has the same six fields, rows can be reordered
(↑ / ↓) or deleted, and there's a **Preview** button to see it exactly as the member will.

---

## 💬 Chat

Members message the coach from their dashboard; the coach replies from **Messages**.
Messages appear on the other side straight away while the app is open.

---

## 📊 Stats & ranking

- Each member has **Strength**, **Endurance** and **Mobility** (0–100).
- **Overall = (Strength + Endurance + Mobility) / 3** — computed live, never stored.
- **Rank** is derived by sorting members by Overall (descending) and updates the moment
  any score changes.
- **Progress %** = completed workout days ÷ total workout days.

---

## 🚀 Updating the site

The repository is flat: upload changed files to `main` and GitHub Pages publishes them.
When a JS or CSS file changes, bump `?v=` in `index.html` and `service-worker.js`, and
`CACHE_VERSION` in `service-worker.js`.

| File | Job |
| ---- | --- |
| `cloud-store.js` | All reads and writes to the online database |
| `database.rules.json` | Security rules. Publish in Firebase console → Realtime Database → Rules |
| `firebase-config.js` | Public project identifiers (not secrets) |
| `auth.js`, `chat.js`, `trainee.js`, `trainer.js`, `ui.js`, `app.js` | Screens |
| `data.js` | Optional sample members for an empty gym |

**Add another coach:** create the user in Firebase → Authentication, then add their UID
under `coaches` in Realtime Database with the value `true`.

---

*Fitness Life · by Coach John Kamel*
