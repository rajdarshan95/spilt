"""Database abstraction layer for TripSplit.

The FastAPI routes depend only on `ExpenseRepository` (a clean abstract base
class). `SQLiteExpenseRepository` is the default on-disk implementation, and a
DuckDB backend can be swapped in later by implementing the same interface and
updating `create_repository()`.
"""

from __future__ import annotations

import os
import sqlite3
from abc import ABC, abstractmethod
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class NotFoundError(Exception):
    """Raised when a requested trip, member, or expense does not exist."""


class ConflictError(Exception):
    """Raised when an operation violates a domain constraint."""


class ExpenseRepository(ABC):
    """Abstract storage contract so SQLite can be swapped for DuckDB later."""

    @abstractmethod
    def initialize(self) -> None:
        """Create tables / indexes if they do not exist."""

    @abstractmethod
    def list_trips(self) -> list[dict[str, Any]]:
        """Return all trips with aggregate counts and total spend (paise)."""

    @abstractmethod
    def create_trip(self, name: str) -> dict[str, Any]:
        """Create a new trip and return its record."""

    @abstractmethod
    def get_trip(self, trip_id: int) -> dict[str, Any] | None:
        """Return a trip record by id, or None if not found."""

    @abstractmethod
    def delete_trip(self, trip_id: int) -> bool:
        """Delete a trip and its members/expenses. Return True if deleted."""

    @abstractmethod
    def list_members(self, trip_id: int) -> list[dict[str, Any]]:
        """Return all members of a trip ordered by creation."""

    @abstractmethod
    def add_member(self, trip_id: int, name: str) -> dict[str, Any]:
        """Add a member to a trip. Raises NotFoundError or ConflictError."""

    @abstractmethod
    def delete_member(self, trip_id: int, member_id: int) -> bool:
        """Delete a member if not referenced by any expense."""

    @abstractmethod
    def list_expenses(self, trip_id: int) -> list[dict[str, Any]]:
        """Return all expenses for a trip including `participant_ids`."""

    @abstractmethod
    def add_expense(
        self,
        trip_id: int,
        payer_id: int,
        amount_paise: int,
        description: str,
        participant_ids: list[int],
        payers: list[dict[str, int]] | None = None,
    ) -> dict[str, Any]:
        """Persist an expense, its payer contributions, and its split participants."""

    @abstractmethod
    def delete_expense(self, trip_id: int, expense_id: int) -> bool:
        """Delete an expense from a trip. Return True if deleted."""


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE,
    UNIQUE (trip_id, name COLLATE NOCASE)
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL,
    payer_id INTEGER NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    description TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE,
    FOREIGN KEY (payer_id) REFERENCES members(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS expense_participants (
    expense_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    PRIMARY KEY (expense_id, member_id),
    FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS expense_payers (
    expense_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    PRIMARY KEY (expense_id, member_id),
    FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_members_trip_id ON members(trip_id);
CREATE INDEX IF NOT EXISTS idx_expenses_trip_id ON expenses(trip_id);
CREATE INDEX IF NOT EXISTS idx_expense_participants_member_id ON expense_participants(member_id);
CREATE INDEX IF NOT EXISTS idx_expense_payers_member_id ON expense_payers(member_id);
"""


class SQLiteExpenseRepository(ExpenseRepository):
    """On-disk SQLite implementation of `ExpenseRepository`."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def initialize(self) -> None:
        with self._connect() as conn:
            conn.executescript(SCHEMA_SQL)
            # Backfill expense_payers for any pre-existing single-payer rows.
            conn.execute(
                """
                INSERT OR IGNORE INTO expense_payers (expense_id, member_id, amount_paise)
                SELECT e.id, e.payer_id, e.amount_paise
                FROM expenses e
                WHERE NOT EXISTS (
                    SELECT 1 FROM expense_payers ep WHERE ep.expense_id = e.id
                )
                """
            )

    def list_trips(self) -> list[dict[str, Any]]:
        query = """
            SELECT
                t.id,
                t.name,
                t.created_at,
                (SELECT COUNT(*) FROM members m WHERE m.trip_id = t.id) AS member_count,
                (SELECT COUNT(*) FROM expenses e WHERE e.trip_id = t.id) AS expense_count,
                COALESCE((SELECT SUM(e.amount_paise) FROM expenses e WHERE e.trip_id = t.id), 0) AS total_paise
            FROM trips t
            ORDER BY t.id DESC
        """
        with self._connect() as conn:
            rows = conn.execute(query).fetchall()
        return [dict(row) for row in rows]

    def create_trip(self, name: str) -> dict[str, Any]:
        clean_name = name.strip()
        created_at = _utc_now_iso()
        with self._connect() as conn:
            cursor = conn.execute(
                "INSERT INTO trips (name, created_at) VALUES (?, ?)",
                (clean_name, created_at),
            )
            trip_id = int(cursor.lastrowid)
        return {
            "id": trip_id,
            "name": clean_name,
            "created_at": created_at,
            "member_count": 0,
            "expense_count": 0,
            "total_paise": 0,
        }

    def get_trip(self, trip_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, name, created_at FROM trips WHERE id = ?",
                (trip_id,),
            ).fetchone()
        return dict(row) if row else None

    def delete_trip(self, trip_id: int) -> bool:
        with self._connect() as conn:
            cursor = conn.execute("DELETE FROM trips WHERE id = ?", (trip_id,))
            return cursor.rowcount > 0

    def list_members(self, trip_id: int) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, trip_id, name, created_at FROM members WHERE trip_id = ? ORDER BY id ASC",
                (trip_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def add_member(self, trip_id: int, name: str) -> dict[str, Any]:
        clean_name = name.strip()
        created_at = _utc_now_iso()
        with self._connect() as conn:
            trip = conn.execute("SELECT id FROM trips WHERE id = ?", (trip_id,)).fetchone()
            if not trip:
                raise NotFoundError(f"Trip {trip_id} not found.")
            try:
                cursor = conn.execute(
                    "INSERT INTO members (trip_id, name, created_at) VALUES (?, ?, ?)",
                    (trip_id, clean_name, created_at),
                )
            except sqlite3.IntegrityError as exc:
                raise ConflictError(f"Member '{clean_name}' already exists in this trip.") from exc
            member_id = int(cursor.lastrowid)
        return {
            "id": member_id,
            "trip_id": trip_id,
            "name": clean_name,
            "created_at": created_at,
        }

    def delete_member(self, trip_id: int, member_id: int) -> bool:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM members WHERE id = ? AND trip_id = ?",
                (member_id, trip_id),
            ).fetchone()
            if not existing:
                return False

            used_as_payer = conn.execute(
                """
                SELECT 1 FROM expenses WHERE trip_id = ? AND payer_id = ?
                UNION ALL
                SELECT 1
                FROM expense_payers ep
                JOIN expenses e ON e.id = ep.expense_id
                WHERE e.trip_id = ? AND ep.member_id = ?
                LIMIT 1
                """,
                (trip_id, member_id, trip_id, member_id),
            ).fetchone()
            used_in_split = conn.execute(
                """
                SELECT 1
                FROM expense_participants ep
                JOIN expenses e ON e.id = ep.expense_id
                WHERE e.trip_id = ? AND ep.member_id = ?
                LIMIT 1
                """,
                (trip_id, member_id),
            ).fetchone()
            if used_as_payer or used_in_split:
                raise ConflictError(
                    "Cannot remove a member who is part of existing expenses. Delete those expenses first."
                )

            cursor = conn.execute(
                "DELETE FROM members WHERE id = ? AND trip_id = ?",
                (member_id, trip_id),
            )
            return cursor.rowcount > 0

    def list_expenses(self, trip_id: int) -> list[dict[str, Any]]:
        with self._connect() as conn:
            expense_rows = conn.execute(
                """
                SELECT e.id, e.trip_id, e.payer_id, m.name AS payer_name,
                       e.amount_paise, e.description, e.created_at
                FROM expenses e
                JOIN members m ON m.id = e.payer_id
                WHERE e.trip_id = ?
                ORDER BY e.id DESC
                """,
                (trip_id,),
            ).fetchall()
            if not expense_rows:
                return []

            participant_rows = conn.execute(
                """
                SELECT ep.expense_id, ep.member_id, m.name
                FROM expense_participants ep
                JOIN expenses e ON e.id = ep.expense_id
                JOIN members m ON m.id = ep.member_id
                WHERE e.trip_id = ?
                ORDER BY ep.member_id ASC
                """,
                (trip_id,),
            ).fetchall()

            payer_rows = conn.execute(
                """
                SELECT ep.expense_id, ep.member_id, m.name, ep.amount_paise
                FROM expense_payers ep
                JOIN expenses e ON e.id = ep.expense_id
                JOIN members m ON m.id = ep.member_id
                WHERE e.trip_id = ?
                ORDER BY ep.amount_paise DESC, ep.member_id ASC
                """,
                (trip_id,),
            ).fetchall()

        participants_by_expense: dict[int, list[int]] = {}
        names_by_expense: dict[int, list[str]] = {}
        for row in participant_rows:
            eid = int(row["expense_id"])
            participants_by_expense.setdefault(eid, []).append(int(row["member_id"]))
            names_by_expense.setdefault(eid, []).append(str(row["name"]))

        payers_by_expense: dict[int, list[dict[str, Any]]] = {}
        for row in payer_rows:
            eid = int(row["expense_id"])
            payers_by_expense.setdefault(eid, []).append(
                {
                    "member_id": int(row["member_id"]),
                    "name": str(row["name"]),
                    "amount_paise": int(row["amount_paise"]),
                }
            )

        result: list[dict[str, Any]] = []
        for row in expense_rows:
            item = dict(row)
            eid = int(item["id"])
            item["participant_ids"] = participants_by_expense.get(eid, [])
            item["participant_names"] = names_by_expense.get(eid, [])
            item["payers"] = payers_by_expense.get(
                eid,
                [
                    {
                        "member_id": int(item["payer_id"]),
                        "name": str(item["payer_name"]),
                        "amount_paise": int(item["amount_paise"]),
                    }
                ],
            )
            result.append(item)
        return result

    def add_expense(
        self,
        trip_id: int,
        payer_id: int,
        amount_paise: int,
        description: str,
        participant_ids: list[int],
        payers: list[dict[str, int]] | None = None,
    ) -> dict[str, Any]:
        clean_desc = description.strip()
        unique_participants = sorted(set(int(pid) for pid in participant_ids))
        created_at = _utc_now_iso()

        with self._connect() as conn:
            trip = conn.execute("SELECT id FROM trips WHERE id = ?", (trip_id,)).fetchone()
            if not trip:
                raise NotFoundError(f"Trip {trip_id} not found.")

            member_rows = conn.execute(
                "SELECT id, name FROM members WHERE trip_id = ?",
                (trip_id,),
            ).fetchall()
            member_map = {int(r["id"]): str(r["name"]) for r in member_rows}

            if payers:
                merged: dict[int, int] = {}
                for entry in payers:
                    mid = int(entry["member_id"])
                    amt = int(entry["amount_paise"])
                    if amt <= 0:
                        raise ConflictError("Each payer's contribution must be greater than zero.")
                    if mid not in member_map:
                        raise ConflictError("One or more selected payers do not belong to this trip.")
                    merged[mid] = merged.get(mid, 0) + amt

                total_paid = sum(merged.values())
                if total_paid != amount_paise:
                    raise ConflictError(
                        f"Payer amounts (₹{total_paid / 100:.2f}) must equal the total expense (₹{amount_paise / 100:.2f})."
                    )
                normalized_payers = sorted(
                    merged.items(),
                    key=lambda kv: (-kv[1], kv[0]),
                )
                primary_payer_id = normalized_payers[0][0]
            else:
                if payer_id not in member_map:
                    raise ConflictError("Selected payer does not belong to this trip.")
                normalized_payers = [(payer_id, amount_paise)]
                primary_payer_id = payer_id

            invalid_ids = [pid for pid in unique_participants if pid not in member_map]
            if invalid_ids:
                raise ConflictError("One or more selected split participants do not belong to this trip.")

            if not unique_participants:
                raise ConflictError("Select at least one member to split the expense among.")

            cursor = conn.execute(
                """
                INSERT INTO expenses (trip_id, payer_id, amount_paise, description, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (trip_id, primary_payer_id, amount_paise, clean_desc, created_at),
            )
            expense_id = int(cursor.lastrowid)
            conn.executemany(
                "INSERT INTO expense_payers (expense_id, member_id, amount_paise) VALUES (?, ?, ?)",
                [(expense_id, mid, amt) for mid, amt in normalized_payers],
            )
            conn.executemany(
                "INSERT INTO expense_participants (expense_id, member_id) VALUES (?, ?)",
                [(expense_id, pid) for pid in unique_participants],
            )

        return {
            "id": expense_id,
            "trip_id": trip_id,
            "payer_id": primary_payer_id,
            "payer_name": member_map[primary_payer_id],
            "amount_paise": amount_paise,
            "description": clean_desc,
            "created_at": created_at,
            "participant_ids": unique_participants,
            "participant_names": [member_map[pid] for pid in unique_participants],
            "payers": [
                {
                    "member_id": mid,
                    "name": member_map[mid],
                    "amount_paise": amt,
                }
                for mid, amt in normalized_payers
            ],
        }

    def delete_expense(self, trip_id: int, expense_id: int) -> bool:
        with self._connect() as conn:
            cursor = conn.execute(
                "DELETE FROM expenses WHERE id = ? AND trip_id = ?",
                (expense_id, trip_id),
            )
            return cursor.rowcount > 0


def default_db_path() -> Path:
    env_path = os.getenv("TRIP_SPLIT_DB_PATH")
    if env_path:
        return Path(env_path)
    return Path(__file__).resolve().parent.parent / "data" / "trip_split.db"


def create_repository(db_path: str | Path | None = None) -> ExpenseRepository:
    """Factory for the active storage backend (default: SQLite)."""
    backend = os.getenv("TRIP_SPLIT_DB_BACKEND", "sqlite").lower()
    if backend == "sqlite":
        repo = SQLiteExpenseRepository(db_path or default_db_path())
        repo.initialize()
        return repo
    raise ValueError(f"Unsupported TRIP_SPLIT_DB_BACKEND: {backend!r}")
