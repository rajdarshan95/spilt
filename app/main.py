"""FastAPI application for TripSplit - Group Expense Splitter."""

from __future__ import annotations

import csv
import io
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.db import (
    ConflictError,
    ExpenseRepository,
    NotFoundError,
    create_repository,
)
from app.settlement import (
    calculate_balances,
    calculate_settlements,
    inr_to_paise,
    paise_to_inr,
)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


class TripCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)


class MemberCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)


class PayerContribution(BaseModel):
    member_id: int = Field(..., gt=0)
    amount_inr: float = Field(..., gt=0)


class ExpenseCreate(BaseModel):
    payer_id: int | None = Field(default=None, gt=0)
    amount_inr: float | None = Field(default=None, gt=0)
    description: str = Field(..., min_length=1, max_length=200)
    participant_ids: list[int] | None = Field(
        default=None,
        description="Member IDs to split among. Defaults to all members in the trip.",
    )
    payers: list[PayerContribution] | None = Field(
        default=None,
        description="Optional list of multiple payer contributions for a single expense.",
    )


def _format_trip_summary(trip: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": trip["id"],
        "name": trip["name"],
        "created_at": trip["created_at"],
        "member_count": trip.get("member_count", 0),
        "expense_count": trip.get("expense_count", 0),
        "total_inr": paise_to_inr(int(trip.get("total_paise", 0))),
    }


def _format_expense(exp: dict[str, Any]) -> dict[str, Any]:
    raw_payers = exp.get("payers") or [
        {
            "member_id": exp["payer_id"],
            "name": exp["payer_name"],
            "amount_paise": int(exp["amount_paise"]),
        }
    ]
    formatted_payers = [
        {
            "member_id": int(p["member_id"]),
            "name": str(p["name"]),
            "amount_inr": paise_to_inr(int(p["amount_paise"])),
            "amount_paise": int(p["amount_paise"]),
        }
        for p in raw_payers
    ]
    return {
        "id": exp["id"],
        "trip_id": exp["trip_id"],
        "payer_id": exp["payer_id"],
        "payer_name": exp["payer_name"],
        "payers": formatted_payers,
        "amount_inr": paise_to_inr(int(exp["amount_paise"])),
        "amount_paise": int(exp["amount_paise"]),
        "description": exp["description"],
        "created_at": exp["created_at"],
        "participant_ids": exp["participant_ids"],
        "participant_names": exp["participant_names"],
    }


def _safe_filename(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", name.strip()).strip("_").lower()
    return slug or "trip"


def create_app(repo: ExpenseRepository | None = None) -> FastAPI:
    """App factory so tests can inject a temporary SQLite repository."""

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if not hasattr(app.state, "repo") or app.state.repo is None:
            app.state.repo = create_repository()
        yield

    app = FastAPI(
        title="TripSplit API",
        version="1.0.0",
        description="Group Expense Splitter with INR calculations and SQLite persistence.",
        lifespan=lifespan,
    )
    app.state.repo = repo

    def get_repo(request: Request) -> ExpenseRepository:
        if request.app.state.repo is None:
            request.app.state.repo = create_repository()
        return request.app.state.repo

    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/", include_in_schema=False)
    def serve_index():
        index_file = STATIC_DIR / "index.html"
        if not index_file.exists():
            raise HTTPException(status_code=404, detail="Frontend assets not found.")
        return FileResponse(str(index_file))

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/trips")
    def list_trips(repository: ExpenseRepository = Depends(get_repo)) -> list[dict[str, Any]]:
        return [_format_trip_summary(t) for t in repository.list_trips()]

    @app.post("/api/trips", status_code=status.HTTP_201_CREATED)
    def create_trip(
        payload: TripCreate,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> dict[str, Any]:
        if not payload.name.strip():
            raise HTTPException(status_code=400, detail="Trip name cannot be empty.")
        trip = repository.create_trip(payload.name)
        return _format_trip_summary(trip)

    @app.get("/api/trips/{trip_id}")
    def get_trip_detail(
        trip_id: int,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> dict[str, Any]:
        trip = repository.get_trip(trip_id)
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")

        members = repository.list_members(trip_id)
        expenses = repository.list_expenses(trip_id)
        balances = calculate_balances(members, expenses)
        settlements = calculate_settlements(balances)
        total_paise = sum(int(e["amount_paise"]) for e in expenses)

        return {
            "trip": trip,
            "summary": {
                "member_count": len(members),
                "expense_count": len(expenses),
                "total_inr": paise_to_inr(total_paise),
                "total_paise": total_paise,
            },
            "members": members,
            "expenses": [_format_expense(e) for e in expenses],
            "balances": [b.to_dict() for b in balances],
            "settlements": [s.to_dict() for s in settlements],
        }

    @app.delete("/api/trips/{trip_id}", status_code=status.HTTP_204_NO_CONTENT)
    def delete_trip(
        trip_id: int,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> None:
        if not repository.delete_trip(trip_id):
            raise HTTPException(status_code=404, detail="Trip not found.")

    @app.post("/api/trips/{trip_id}/members", status_code=status.HTTP_201_CREATED)
    def add_member(
        trip_id: int,
        payload: MemberCreate,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> dict[str, Any]:
        if not payload.name.strip():
            raise HTTPException(status_code=400, detail="Member name cannot be empty.")
        try:
            return repository.add_member(trip_id, payload.name)
        except NotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.delete(
        "/api/trips/{trip_id}/members/{member_id}",
        status_code=status.HTTP_204_NO_CONTENT,
    )
    def delete_member(
        trip_id: int,
        member_id: int,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> None:
        try:
            deleted = repository.delete_member(trip_id, member_id)
        except ConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        if not deleted:
            raise HTTPException(status_code=404, detail="Member not found.")

    @app.post("/api/trips/{trip_id}/expenses", status_code=status.HTTP_201_CREATED)
    def add_expense(
        trip_id: int,
        payload: ExpenseCreate,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> dict[str, Any]:
        if not payload.description.strip():
            raise HTTPException(status_code=400, detail="Description cannot be empty.")

        trip = repository.get_trip(trip_id)
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")

        normalized_payers: list[dict[str, int]] | None = None
        if payload.payers:
            try:
                normalized_payers = [
                    {
                        "member_id": int(p.member_id),
                        "amount_paise": inr_to_paise(p.amount_inr),
                    }
                    for p in payload.payers
                ]
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

            payers_sum_paise = sum(p["amount_paise"] for p in normalized_payers)
            if payload.amount_inr is not None:
                try:
                    amount_paise = inr_to_paise(payload.amount_inr)
                except ValueError as exc:
                    raise HTTPException(status_code=400, detail=str(exc)) from exc
                if payers_sum_paise != amount_paise:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Payer amounts (₹{paise_to_inr(payers_sum_paise):.2f}) must equal "
                            f"the total expense (₹{paise_to_inr(amount_paise):.2f})."
                        ),
                    )
            else:
                amount_paise = payers_sum_paise
            primary_payer_id = normalized_payers[0]["member_id"]
        else:
            if payload.payer_id is None:
                raise HTTPException(status_code=400, detail="Select at least one payer.")
            if payload.amount_inr is None:
                raise HTTPException(status_code=400, detail="Enter an expense amount.")
            try:
                amount_paise = inr_to_paise(payload.amount_inr)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            primary_payer_id = payload.payer_id

        participant_ids = payload.participant_ids
        if participant_ids is None:
            members = repository.list_members(trip_id)
            participant_ids = [m["id"] for m in members]

        try:
            expense = repository.add_expense(
                trip_id=trip_id,
                payer_id=primary_payer_id,
                amount_paise=amount_paise,
                description=payload.description,
                participant_ids=participant_ids,
                payers=normalized_payers,
            )
        except NotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

        return _format_expense(expense)

    @app.delete(
        "/api/trips/{trip_id}/expenses/{expense_id}",
        status_code=status.HTTP_204_NO_CONTENT,
    )
    def delete_expense(
        trip_id: int,
        expense_id: int,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> None:
        if not repository.delete_expense(trip_id, expense_id):
            raise HTTPException(status_code=404, detail="Expense not found.")

    @app.get("/api/trips/{trip_id}/export.csv")
    def export_trip_csv(
        trip_id: int,
        repository: ExpenseRepository = Depends(get_repo),
    ) -> StreamingResponse:
        trip = repository.get_trip(trip_id)
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")

        members = repository.list_members(trip_id)
        expenses = repository.list_expenses(trip_id)
        balances = calculate_balances(members, expenses)
        settlements = calculate_settlements(balances)
        total_inr = paise_to_inr(sum(int(e["amount_paise"]) for e in expenses))

        buffer = io.StringIO()
        writer = csv.writer(buffer)

        writer.writerow(["Trip Summary"])
        writer.writerow(["Trip Name", trip["name"]])
        writer.writerow(["Created At (UTC)", trip["created_at"]])
        writer.writerow(["Members", len(members)])
        writer.writerow(["Expenses", len(expenses)])
        writer.writerow(["Total Spent (INR)", f"{total_inr:.2f}"])
        writer.writerow([])

        writer.writerow(["Net Balances"])
        writer.writerow(["Member", "Paid (INR)", "Share (INR)", "Net Balance (INR)", "Status"])
        for b in balances:
            net = paise_to_inr(b.net_paise)
            status_label = "Gets back" if b.net_paise > 0 else ("Owes" if b.net_paise < 0 else "Settled")
            writer.writerow(
                [
                    b.name,
                    f"{paise_to_inr(b.paid_paise):.2f}",
                    f"{paise_to_inr(b.share_paise):.2f}",
                    f"{net:.2f}",
                    status_label,
                ]
            )
        writer.writerow([])

        writer.writerow(["Minimal Settlements (Who Pays Whom)"])
        writer.writerow(["From", "To", "Amount (INR)"])
        if settlements:
            for s in settlements:
                writer.writerow([s.from_name, s.to_name, f"{paise_to_inr(s.amount_paise):.2f}"])
        else:
            writer.writerow(["Everyone is settled up", "", "0.00"])
        writer.writerow([])

        writer.writerow(["Expenses"])
        writer.writerow(["ID", "Date (UTC)", "Description", "Paid By", "Amount (INR)", "Split Among"])
        for exp in expenses:
            payers = exp.get("payers") or []
            if len(payers) > 1:
                paid_by_str = ", ".join(
                    f"{p['name']} (₹{paise_to_inr(int(p['amount_paise'])):.2f})" for p in payers
                )
            else:
                paid_by_str = exp["payer_name"]
            writer.writerow(
                [
                    exp["id"],
                    exp["created_at"],
                    exp["description"],
                    paid_by_str,
                    f"{paise_to_inr(int(exp['amount_paise'])):.2f}",
                    ", ".join(exp["participant_names"]),
                ]
            )

        buffer.seek(0)
        filename = f"tripsplit_{_safe_filename(trip['name'])}.csv"
        return StreamingResponse(
            iter([buffer.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    return app


app = create_app()
