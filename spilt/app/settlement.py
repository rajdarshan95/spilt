"""Pure balance and minimal settlement calculation logic.

All arithmetic is performed in integer paise (1 INR = 100 paise) to avoid
floating-point drift when splitting amounts like ₹100 across 3 people it is also must needed thing.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Iterable


def inr_to_paise(amount: float | int | str | Decimal) -> int:
    """Convert an INR amount to integer paise with HALF_UP rounding."""
    try:
        dec = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid INR amount: {amount!r}") from exc
    if dec <= 0:
        raise ValueError("Amount must be greater than zero.")
    return int(dec * 100)


def paise_to_inr(paise: int) -> float:
    """Convert integer paise back to a 2-decimal float INR amount."""
    return round(paise / 100.0, 2)


def split_amount_paise(amount_paise: int, participant_ids: list[int]) -> dict[int, int]:
    """Split `amount_paise` evenly among `participant_ids`.

    Remainder paise (when amount is not evenly divisible) are distributed one
    paisa at a time in sorted participant_id order so the split is deterministic
    and always sums exactly to `amount_paise`.
    """
    unique_ids = sorted(set(participant_ids))
    if not unique_ids:
        raise ValueError("At least one participant is required to split an expense.")
    count = len(unique_ids)
    base, remainder = divmod(amount_paise, count)
    shares: dict[int, int] = {}
    for idx, member_id in enumerate(unique_ids):
        shares[member_id] = base + (1 if idx < remainder else 0)
    return shares


@dataclass(frozen=True)
class MemberBalance:
    member_id: int
    name: str
    paid_paise: int
    share_paise: int
    net_paise: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "member_id": self.member_id,
            "name": self.name,
            "paid_inr": paise_to_inr(self.paid_paise),
            "share_inr": paise_to_inr(self.share_paise),
            "net_inr": paise_to_inr(self.net_paise),
            "paid_paise": self.paid_paise,
            "share_paise": self.share_paise,
            "net_paise": self.net_paise,
        }


@dataclass(frozen=True)
class SettlementTransfer:
    from_member_id: int
    from_name: str
    to_member_id: int
    to_name: str
    amount_paise: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "from_member_id": self.from_member_id,
            "from_name": self.from_name,
            "to_member_id": self.to_member_id,
            "to_name": self.to_name,
            "amount_inr": paise_to_inr(self.amount_paise),
            "amount_paise": self.amount_paise,
        }


def calculate_balances(
    members: Iterable[dict[str, Any]],
    expenses: Iterable[dict[str, Any]],
) -> list[MemberBalance]:
    """Calculate total paid, fair share, and net balance per member.

    Positive `net_paise` means the member should receive money.
    Negative `net_paise` means the member owes money.
    """
    member_list = list(members)
    paid: dict[int, int] = {m["id"]: 0 for m in member_list}
    owed: dict[int, int] = {m["id"]: 0 for m in member_list}

    for exp in expenses:
        amount_paise = int(exp["amount_paise"])
        participant_ids = [int(pid) for pid in exp["participant_ids"]]

        payers = exp.get("payers")
        if payers:
            for payer in payers:
                pid = int(payer["member_id"])
                p_amt = int(payer["amount_paise"])
                if pid in paid:
                    paid[pid] += p_amt
        else:
            payer_id = int(exp["payer_id"])
            if payer_id in paid:
                paid[payer_id] += amount_paise

        shares = split_amount_paise(amount_paise, participant_ids)
        for member_id, share in shares.items():
            if member_id in owed:
                owed[member_id] += share

    return [
        MemberBalance(
            member_id=m["id"],
            name=m["name"],
            paid_paise=paid[m["id"]],
            share_paise=owed[m["id"]],
            net_paise=paid[m["id"]] - owed[m["id"]],
        )
        for m in member_list
    ]


def calculate_settlements(balances: Iterable[MemberBalance]) -> list[SettlementTransfer]:
    """Compute a minimal greedy 'who pays whom' settlement list.

    Repeatedly matches the largest debtor with the largest creditor, settling
    min(debt, credit) until all balances reach zero.
    """
    debtors: list[list[Any]] = []
    creditors: list[list[Any]] = []

    for b in balances:
        if b.net_paise < 0:
            debtors.append([b.member_id, b.name, -b.net_paise])
        elif b.net_paise > 0:
            creditors.append([b.member_id, b.name, b.net_paise])

    # Sort descending by remaining amount, breaking ties by name for determinism.
    debtors.sort(key=lambda item: (-item[2], item[1].lower()))
    creditors.sort(key=lambda item: (-item[2], item[1].lower()))

    transfers: list[SettlementTransfer] = []
    i = 0
    j = 0

    while i < len(debtors) and j < len(creditors):
        d_id, d_name, d_rem = debtors[i]
        c_id, c_name, c_rem = creditors[j]

        settled = min(d_rem, c_rem)
        if settled > 0:
            transfers.append(
                SettlementTransfer(
                    from_member_id=d_id,
                    from_name=d_name,
                    to_member_id=c_id,
                    to_name=c_name,
                    amount_paise=settled,
                )
            )

        debtors[i][2] -= settled
        creditors[j][2] -= settled

        if debtors[i][2] == 0:
            i += 1
        if creditors[j][2] == 0:
            j += 1

    return transfers
