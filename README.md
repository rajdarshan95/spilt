# TripSplit — Group Expense Splitter

A lightweight, local-first Group Expense Splitter web app built with **FastAPI**, **SQLite**, and vanilla **HTML/CSS/JS**.

## Features

- Create multiple trips/groups and add or remove members.
- Log expenses with **payer**, **amount in INR (₹)**, **description**, and **split-among** checkboxes (defaults to all members).
- Exact integer-paise arithmetic (zero floating-point drift on uneven splits like `₹100 ÷ 3`).
- Automatic **net balances** and minimal **"who pays whom"** settlement list.
- On-disk SQLite persistence (`data/trip_split.db`) with a clean `ExpenseRepository` interface so **DuckDB** can be swapped in later.
- One-click **CSV summary export** (summary, net balances, settlements, and expense log).
- **Mobile App (PWA)** experience with bottom tab navigation (`Home`, `Settle`, `Add`, `History`, `Account`), installable on Android & iOS, safe-area insets, and offline app-shell caching.
- **User Login & Accounts** (Sign Up, Sign In, Change Password, Sign Out) with salted `scrypt` password hashing and per-user trip isolation.
- **Cloudflare Workers + D1** deployment bundle ready in `../cloudflare/`.

## Mobile & Web Login Details

On first run, a starter mobile login account is created automatically (any pre-existing trips are assigned to it so no data is lost):

- **Email:** `demo@tripsplit.app`
- **Password:** `SplitRight@2026`

You can change this password anytime in the **Account** tab (or click **Create Account** on the login screen to register your own user account). Override defaults with `TRIPSPLIT_DEFAULT_EMAIL`, `TRIPSPLIT_DEFAULT_PASSWORD`, and `TRIPSPLIT_DEFAULT_NAME`.

## Cloudflare Deployment

See [`../cloudflare/README.md`](../cloudflare/README.md) for the Cloudflare Workers + D1 deployment steps serving the exact same mobile PWA.

## Quick Start

Install dependencies and run the app:

```powershell
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

Then open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.

Interactive API docs are available at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

## Running Tests

```powershell
python -m pytest -v
```

## Project Structure

```text
trip_split/
├── app/
│   ├── __init__.py
│   ├── db.py           # ExpenseRepository ABC + SQLiteExpenseRepository
│   ├── settlement.py   # Integer-paise balance & minimal settlement logic
│   └── main.py         # FastAPI routes, CSV export, static frontend hosting
├── static/
│   ├── index.html      # Responsive UI layout
│   ├── styles.css      # Clean styling
│   └── app.js          # Fetch client & DOM rendering
├── tests/
│   └── test_app.py     # Unit + API integration + persistence tests
├── data/               # Created automatically; stores trip_split.db
└── requirements.txt
```

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `GET` | `/api/trips` | List trips with member/expense counts and totals |
| `POST` | `/api/trips` | Create a trip |
| `GET` | `/api/trips/{trip_id}` | Trip details, members, expenses, balances, settlements |
| `DELETE` | `/api/trips/{trip_id}` | Delete a trip and its data |
| `POST` | `/api/trips/{trip_id}/members` | Add a member to a trip |
| `DELETE` | `/api/trips/{trip_id}/members/{member_id}` | Remove an unused member |
| `POST` | `/api/trips/{trip_id}/expenses` | Add an expense (`participant_ids` defaults to all) |
| `DELETE` | `/api/trips/{trip_id}/expenses/{expense_id}` | Delete an expense |
| `GET` | `/api/trips/{trip_id}/export.csv` | Download a CSV summary of the trip |

## Swapping in DuckDB Later

All storage access goes through the `ExpenseRepository` abstract base class in [app/db.py](app/db.py). To use DuckDB later:

1. Implement a `DuckDBExpenseRepository(ExpenseRepository)` class using the same method signatures.
2. Add an `elif backend == "duckdb":` branch inside `create_repository()`.
3. Set `TRIP_SPLIT_DB_BACKEND=duckdb` (and optionally `TRIP_SPLIT_DB_PATH=/path/to/trip_split.duckdb`).

No changes are required in `app/main.py`, `app/settlement.py`, or the frontend.
