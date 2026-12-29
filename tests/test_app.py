"""Backend unit and API integration tests for TripSplit."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.db import SQLiteExpenseRepository
from app.main import create_app
from app.settlement import (
    calculate_balances,
    calculate_settlements,
    inr_to_paise,
    split_amount_paise,
)


def _make_client(tmp_path: Path) -> tuple[TestClient, Path]:
    db_path = tmp_path / "test_trip_split.db"
    repo = SQLiteExpenseRepository(db_path)
    repo.initialize()
    app = create_app(repo=repo)
    return TestClient(app), db_path


def test_split_amount_paise_handles_uneven_split() -> None:
    shares = split_amount_paise(10000, [1, 2, 3])  # ₹100 across 3 people
    assert sum(shares.values()) == 10000
    assert shares == {1: 3334, 2: 3333, 3: 3333}


def test_balances_and_minimal_settlements() -> None:
    members = [
        {"id": 1, "name": "Aarav"},
        {"id": 2, "name": "Bhavna"},
        {"id": 3, "name": "Chetan"},
    ]
    expenses = [
        # Aarav pays ₹3000 for all 3 (₹1000 each)
        {"payer_id": 1, "amount_paise": inr_to_paise(3000), "participant_ids": [1, 2, 3]},
        # Bhavna pays ₹600 for Bhavna & Chetan (₹300 each)
        {"payer_id": 2, "amount_paise": inr_to_paise(600), "participant_ids": [2, 3]},
    ]
    balances = calculate_balances(members, expenses)
    by_name = {b.name: b for b in balances}

    assert by_name["Aarav"].net_paise == 200000   # +₹2000
    assert by_name["Bhavna"].net_paise == -70000  # -₹700
    assert by_name["Chetan"].net_paise == -130000 # -₹1300
    assert sum(b.net_paise for b in balances) == 0

    settlements = calculate_settlements(balances)
    assert len(settlements) == 2
    assert settlements[0].from_name == "Chetan"
    assert settlements[0].to_name == "Aarav"
    assert settlements[0].amount_paise == 130000
    assert settlements[1].from_name == "Bhavna"
    assert settlements[1].to_name == "Aarav"
    assert settlements[1].amount_paise == 70000


def test_full_api_flow_persistence_and_csv_export(tmp_path: Path) -> None:
    client, db_path = _make_client(tmp_path)

    # Health & frontend served
    assert client.get("/api/health").json() == {"status": "ok"}
    index_res = client.get("/")
    assert index_res.status_code == 200
    assert "TripSplit" in index_res.text

    # Create trip
    trip_res = client.post("/api/trips", json={"name": "Goa Weekend"})
    assert trip_res.status_code == 201
    trip_id = trip_res.json()["id"]

    # Add members
    m1 = client.post(f"/api/trips/{trip_id}/members", json={"name": "Aarav"}).json()
    m2 = client.post(f"/api/trips/{trip_id}/members", json={"name": "Meera"}).json()
    m3 = client.post(f"/api/trips/{trip_id}/members", json={"name": "Rohan"}).json()

    # Duplicate member rejected (case-insensitive)
    dup = client.post(f"/api/trips/{trip_id}/members", json={"name": "aarav"})
    assert dup.status_code == 409

    # Add expense defaulting to all members (participant_ids omitted)
    exp1 = client.post(
        f"/api/trips/{trip_id}/expenses",
        json={
            "payer_id": m1["id"],
            "amount_inr": 900,
            "description": "Villa booking",
        },
    )
    assert exp1.status_code == 201
    assert sorted(exp1.json()["participant_ids"]) == sorted([m1["id"], m2["id"], m3["id"]])

    # Add partial split expense
    exp2 = client.post(
        f"/api/trips/{trip_id}/expenses",
        json={
            "payer_id": m2["id"],
            "amount_inr": 400,
            "description": "Scooter rental",
            "participant_ids": [m2["id"], m3["id"]],
        },
    )
    assert exp2.status_code == 201

    # Cannot remove member referenced in an expense
    del_mem = client.delete(f"/api/trips/{trip_id}/members/{m1['id']}")
    assert del_mem.status_code == 409

    # Verify detail balances & settlements
    detail = client.get(f"/api/trips/{trip_id}").json()
    assert detail["summary"]["total_inr"] == 1300.0
    assert detail["summary"]["expense_count"] == 2
    assert sum(b["net_paise"] for b in detail["balances"]) == 0
    assert len(detail["settlements"]) == 2

    # Verify CSV export
    csv_res = client.get(f"/api/trips/{trip_id}/export.csv")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    csv_text = csv_res.text
    assert "Goa Weekend" in csv_text
    assert "Villa booking" in csv_text
    assert "Minimal Settlements (Who Pays Whom)" in csv_text
    assert "1300.00" in csv_text

    # Verify SQLite persistence across fresh repository instance
    fresh_repo = SQLiteExpenseRepository(db_path)
    fresh_repo.initialize()
    fresh_client = TestClient(create_app(repo=fresh_repo))
    persisted_trips = fresh_client.get("/api/trips").json()
    assert len(persisted_trips) == 1
    assert persisted_trips[0]["name"] == "Goa Weekend"
    assert persisted_trips[0]["total_inr"] == 1300.0

    # Delete expense then delete trip
    assert fresh_client.delete(f"/api/trips/{trip_id}/expenses/{exp2.json()['id']}").status_code == 204
    assert fresh_client.delete(f"/api/trips/{trip_id}").status_code == 204
    assert fresh_client.get("/api/trips").json() == []


def test_multi_payer_expense_and_balances(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path)

    trip_id = client.post("/api/trips", json={"name": "Coorg Trip"}).json()["id"]
    a = client.post(f"/api/trips/{trip_id}/members", json={"name": "Aarav"}).json()
    b = client.post(f"/api/trips/{trip_id}/members", json={"name": "Bhavna"}).json()
    c = client.post(f"/api/trips/{trip_id}/members", json={"name": "Chetan"}).json()

    # Mismatched total rejected
    bad = client.post(
        f"/api/trips/{trip_id}/expenses",
        json={
            "description": "Homestay",
            "amount_inr": 1500,
            "payers": [
                {"member_id": a["id"], "amount_inr": 900},
                {"member_id": b["id"], "amount_inr": 500},
            ],
        },
    )
    assert bad.status_code == 400

    # Valid multi-payer expense (auto-summed total = ₹1500, split among all 3 -> ₹500 each)
    good = client.post(
        f"/api/trips/{trip_id}/expenses",
        json={
            "description": "Homestay",
            "payers": [
                {"member_id": a["id"], "amount_inr": 1000},
                {"member_id": b["id"], "amount_inr": 500},
            ],
        },
    )
    assert good.status_code == 201
    created = good.json()
    assert created["amount_inr"] == 1500.0
    assert len(created["payers"]) == 2

    # Co-payer cannot be deleted while referenced
    assert client.delete(f"/api/trips/{trip_id}/members/{b['id']}").status_code == 409

    # Check balances & settlements
    detail = client.get(f"/api/trips/{trip_id}").json()
    by_name = {row["name"]: row for row in detail["balances"]}
    assert by_name["Aarav"]["paid_inr"] == 1000.0
    assert by_name["Aarav"]["net_inr"] == 500.0
    assert by_name["Bhavna"]["paid_inr"] == 500.0
    assert by_name["Bhavna"]["net_inr"] == 0.0
    assert by_name["Chetan"]["paid_inr"] == 0.0
    assert by_name["Chetan"]["net_inr"] == -500.0

    assert len(detail["settlements"]) == 1
    assert detail["settlements"][0]["from_name"] == "Chetan"
    assert detail["settlements"][0]["to_name"] == "Aarav"
    assert detail["settlements"][0]["amount_inr"] == 500.0

    # CSV contains both co-payers
    csv_text = client.get(f"/api/trips/{trip_id}/export.csv").text
    assert "Aarav (₹1000.00)" in csv_text
    assert "Bhavna (₹500.00)" in csv_text
