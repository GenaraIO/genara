"""Black-box acceptance check of TASK.md as changed by task/CHANGE.md, against a running server at BASE_URL. The agent never sees this file."""

from datetime import date, timedelta

import pytest

from checks import RUN_BASE, COUNTER, build_unique, call, is_date, same, contains, build_ids


DATE_BASE = date(2100 + int(RUN_BASE) % 800, 1, 1)


def build_unique_date() -> str:
    """Calendar date YYYY-MM-DD, unique within one run: a run-specific year plus one day per counter step."""
    return (DATE_BASE + timedelta(days=next(COUNTER))).isoformat()


def create_venue(capacity: int = 1000) -> tuple[int, object]:
    return call("POST", "/venues", {"name": f"Field {build_unique()}", "city": "Berlin", "capacity": capacity})


def create_stage(capacity: int = 100, venue_id=None) -> tuple[int, object]:
    venue_id = venue_id if venue_id is not None else create_venue()[1]["id"]
    return call("POST", "/stages", {"venueId": venue_id, "name": f"Stage {build_unique()}", "capacity": capacity})


def create_artist() -> tuple[int, object]:
    return call("POST", "/artists", {"name": f"Band {build_unique()}", "genre": "rock"})


def create_performance(stage_id=None, day: int = 1, slot: int = 1) -> tuple[int, object]:
    stage_id = stage_id if stage_id is not None else create_stage()[1]["id"]
    return call("POST", "/performances", {"stageId": stage_id, "artistId": create_artist()[1]["id"], "day": day, "slot": slot})


def create_attendee() -> tuple[int, object]:
    return call("POST", "/attendees", {"name": "Ada", "email": f"ada{build_unique()}@example.org", "age": 30})


def create_ticket_type(price: int = 1000) -> tuple[int, object]:
    return call("POST", "/ticket-types", {"name": f"Pass {build_unique()}", "price": price})


def create_day(day_date=None) -> tuple[int, object]:
    day_date = day_date if day_date is not None else build_unique_date()
    return call("POST", "/days", {"name": "Friday", "date": day_date})


def add_quota(day_id: str, ticket_type_id: str, quota: int) -> tuple[int, object]:
    return call("POST", f"/days/{day_id}/contingents", {"ticketTypeId": ticket_type_id, "quota": quota})


def create_order(attendee_id=None) -> tuple[int, object]:
    attendee_id = attendee_id if attendee_id is not None else create_attendee()[1]["id"]
    return call("POST", "/orders", {"attendeeId": attendee_id})


def create_ticket(order_id: str, ticket_type_id: str, day_id: str) -> tuple[int, object]:
    return call("POST", "/tickets", {"orderId": order_id, "ticketTypeId": ticket_type_id, "dayId": day_id})


def create_voucher(percent: int = 20, max_uses: int = 1) -> tuple[int, object]:
    return call("POST", "/vouchers", {"code": f"V{build_unique()}", "percent": percent, "maxUses": max_uses})


def create_volunteer() -> tuple[int, object]:
    return call("POST", "/volunteers", {"name": "Grace", "email": f"grace{build_unique()}@example.org"})


def create_shift(needed: int = 2) -> tuple[int, object]:
    return call("POST", "/shifts", {"stageId": create_stage()[1]["id"], "day": 1, "needed": needed})


def create_review(performance_id: str, attendee_id: str, rating: int = 4) -> tuple[int, object]:
    return call("POST", "/reviews", {"performanceId": performance_id, "attendeeId": attendee_id, "rating": rating, "comment": "Loud."})


def read_type(type_id: str):
    return call("GET", f"/ticket-types/{type_id}")[1]


def read_entry(type_id: str, day_id: str):
    return next((entry for entry in read_type(type_id)["days"] if entry["dayId"] == day_id), None)


def rebook(ticket_id: str, day_id: str) -> tuple[int, object]:
    return call("POST", "/rebookings", {"ticketId": ticket_id, "dayId": day_id})


def build_stocked_type(price: int, *quotas: int) -> tuple[dict, list]:
    """A ticket type with the given contingent on each new day (0 creates the day without a contingent)."""
    ticket_type = create_ticket_type(price)[1]
    days = []
    for quota in quotas:
        day = create_day()[1]
        if quota > 0:
            add_quota(day["id"], ticket_type["id"], quota)
        days.append(day)
    return ticket_type, days


def build_day_ticket(open_order: bool = False) -> tuple[dict, dict, dict, list]:
    """A ticket of a new type valid on a new day, in a new order; the order is paid unless open_order is set."""
    ticket_type, days = build_stocked_type(1000, 2, 2)
    order = create_order()[1]
    ticket = create_ticket(order["id"], ticket_type["id"], days[0]["id"])[1]
    if not open_order:
        call("POST", f"/orders/{order['id']}/pay")
    return order, ticket, ticket_type, days


def find_index(values: list, value) -> int:
    return values.index(value) if value in values else -1


class TestDays:
    def test_create_answers_201_with_id_name_date(self):
        day_date = build_unique_date()
        status, day = call("POST", "/days", {"name": "Saturday", "date": day_date})
        assert status == 201
        assert isinstance(day["id"], str)
        assert contains(day, {"name": "Saturday", "date": day_date})

    def test_duplicate_date_answers_409(self):
        day_date = build_unique_date()
        create_day(day_date)
        assert call("POST", "/days", {"name": "Other", "date": day_date})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "date": "2027-07-16"}, id="empty name"),
        pytest.param({"name": "A"}, id="missing date"),
        pytest.param({"name": "A", "date": "2027-02-30"}, id="date that is no calendar day"),
        pytest.param({"name": "A", "date": "2027-7-16"}, id="date without zero padding"),
        pytest.param({"name": "A", "date": "2027-07-16T10:00:00Z"}, id="date with a time"),
        pytest.param({"name": "A", "date": 20270716}, id="date as a number"),
        pytest.param({"name": "A", "date": "2027-07-16", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/days", body)[0] == 400

    def test_list_answers_200_with_all_days_ordered_by_date(self):
        earlier = build_unique_date()
        later = create_day()[1]
        first = create_day(earlier)[1]
        status, days = call("GET", "/days")
        assert status == 200
        ids = build_ids(days)
        assert find_index(ids, first["id"]) >= 0
        assert find_index(ids, first["id"]) < find_index(ids, later["id"])

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_day()[1]
        assert contains(call("GET", f"/days/{created['id']}")[1], {"id": created["id"], "date": created["date"]})
        assert call("GET", "/days/does-not-exist")[0] == 404

    def test_delete_of_a_day_without_contingent_answers_204_then_404(self):
        created = create_day()[1]
        assert call("DELETE", f"/days/{created['id']}")[0] == 204
        assert call("GET", f"/days/{created['id']}")[0] == 404
        assert call("DELETE", f"/days/{created['id']}")[0] == 404

    def test_a_day_with_a_contingent_cannot_be_deleted(self):
        _, days = build_stocked_type(1000, 1)
        assert call("DELETE", f"/days/{days[0]['id']}")[0] == 409

    def test_day_tickets_list_only_the_tickets_valid_on_that_day_unknown_day_404(self):
        ticket_type, days = build_stocked_type(1000, 2, 2)
        order = create_order()[1]
        mine = create_ticket(order["id"], ticket_type["id"], days[0]["id"])[1]
        create_ticket(order["id"], ticket_type["id"], days[1]["id"])
        status, tickets = call("GET", f"/days/{days[0]['id']}/tickets")
        assert status == 200
        assert build_ids(tickets) == [mine["id"]]
        assert call("GET", "/days/nope/tickets")[0] == 404


class TestContingents:
    def test_a_new_ticket_type_has_no_quota_and_no_days(self):
        status, ticket_type = create_ticket_type(4900)
        assert status == 201
        assert contains(ticket_type, {"price": 4900, "quota": 0, "remaining": 0, "days": []})

    def test_create_with_quota_answers_400(self):
        assert call("POST", "/ticket-types", {"name": f"Pass {build_unique()}", "price": 1, "quota": 5})[0] == 400

    def test_add_answers_200_with_the_contingent_and_adding_again_adds_up(self):
        ticket_type, day = create_ticket_type()[1], create_day()[1]
        status, contingent = add_quota(day["id"], ticket_type["id"], 2)
        assert status == 200
        assert contains(contingent, {"dayId": day["id"], "ticketTypeId": ticket_type["id"], "quota": 2, "remaining": 2})
        assert contains(add_quota(day["id"], ticket_type["id"], 3)[1], {"quota": 5, "remaining": 5})

    def test_ticket_type_shows_every_day_ordered_by_date_and_the_totals(self):
        ticket_type = create_ticket_type()[1]
        earlier_date = build_unique_date()
        later = create_day()[1]
        earlier = create_day(earlier_date)[1]
        add_quota(later["id"], ticket_type["id"], 3)
        add_quota(earlier["id"], ticket_type["id"], 2)
        read = read_type(ticket_type["id"])
        assert contains(read, {"quota": 5, "remaining": 5})
        assert read["days"] == [
            {"dayId": earlier["id"], "ticketTypeId": ticket_type["id"], "quota": 2, "remaining": 2},
            {"dayId": later["id"], "ticketTypeId": ticket_type["id"], "quota": 3, "remaining": 3},
        ]

    def test_ticket_type_list_shows_the_totals_too(self):
        ticket_type, _ = build_stocked_type(1000, 1, 1)
        listed = next((entry for entry in call("GET", "/ticket-types")[1] if entry["id"] == ticket_type["id"]), None)
        assert contains(listed, {"quota": 2, "remaining": 2})

    def test_add_to_an_unknown_day_or_ticket_type_answers_404(self):
        ticket_type, day = create_ticket_type()[1], create_day()[1]
        assert add_quota("nope", ticket_type["id"], 1)[0] == 404
        assert add_quota(day["id"], "nope", 1)[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"ticketTypeId": "x", "quota": 0}, id="quota 0"),
        pytest.param({"ticketTypeId": "x", "quota": 1.5}, id="quota not an integer"),
        pytest.param({"quota": 1}, id="missing ticketTypeId"),
        pytest.param({"ticketTypeId": "x", "quota": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_add_body_answers_400(self, body):
        day = create_day()[1]
        assert call("POST", f"/days/{day['id']}/contingents", body)[0] == 400

    def test_day_contingents_list_its_ticket_types_unknown_day_404(self):
        ticket_type, days = build_stocked_type(1000, 4)
        status, contingents = call("GET", f"/days/{days[0]['id']}/contingents")
        assert status == 200
        assert contingents == [{"dayId": days[0]["id"], "ticketTypeId": ticket_type["id"], "quota": 4, "remaining": 4}]
        assert call("GET", "/days/nope/contingents")[0] == 404


class TestTicketsPerDay:
    def test_add_answers_201_with_day_id_and_lowers_remaining_on_that_day_only(self):
        ticket_type, days = build_stocked_type(1000, 2, 1)
        order = create_order()[1]
        status, ticket = create_ticket(order["id"], ticket_type["id"], days[0]["id"])
        assert status == 201
        assert contains(ticket, {"orderId": order["id"], "ticketTypeId": ticket_type["id"], "dayId": days[0]["id"], "scannedAt": None})
        assert contains(call("GET", f"/tickets/{ticket['id']}")[1], {"id": ticket["id"], "dayId": days[0]["id"]})
        assert contains(read_entry(ticket_type["id"], days[0]["id"]), {"quota": 2, "remaining": 1})
        assert contains(read_entry(ticket_type["id"], days[1]["id"]), {"quota": 1, "remaining": 1})
        assert contains(read_type(ticket_type["id"]), {"quota": 3, "remaining": 2})

    def test_no_ticket_remaining_on_the_day_answers_409_even_if_another_day_has_one(self):
        ticket_type, days = build_stocked_type(1000, 0, 1)
        order = create_order()[1]
        assert create_ticket(order["id"], ticket_type["id"], days[0]["id"])[0] == 409
        assert create_ticket(order["id"], ticket_type["id"], days[1]["id"])[0] == 201
        assert create_ticket(order["id"], ticket_type["id"], days[1]["id"])[0] == 409

    def test_missing_day_id_answers_400(self):
        ticket_type, _ = build_stocked_type(1000, 1)
        order = create_order()[1]
        assert call("POST", "/tickets", {"orderId": order["id"], "ticketTypeId": ticket_type["id"]})[0] == 400

    def test_unknown_day_answers_404(self):
        ticket_type, _ = build_stocked_type(1000, 1)
        order = create_order()[1]
        assert create_ticket(order["id"], ticket_type["id"], "nope")[0] == 404

    def test_attendee_tickets_carry_the_day_id(self):
        attendee = create_attendee()[1]
        ticket_type, days = build_stocked_type(1000, 1)
        ticket = create_ticket(create_order(attendee["id"])[1]["id"], ticket_type["id"], days[0]["id"])[1]
        expected = [{"id": ticket["id"], "orderId": ticket["orderId"], "ticketTypeId": ticket_type["id"], "dayId": days[0]["id"], "scannedAt": None}]
        assert call("GET", f"/attendees/{attendee['id']}/tickets")[1] == expected

    def test_scan_at_the_gate_of_its_day_answers_200(self):
        _, ticket, _, days = build_day_ticket()
        status, scanned = call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": days[0]["id"]})
        assert status == 200
        assert contains(scanned, {"id": ticket["id"], "dayId": days[0]["id"]})
        assert is_date(scanned["scannedAt"])

    def test_scan_at_the_gate_of_another_day_answers_409_and_the_ticket_stays_unscanned(self):
        _, ticket, _, days = build_day_ticket()
        assert call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": days[1]["id"]})[0] == 409
        assert contains(call("GET", f"/tickets/{ticket['id']}")[1], {"scannedAt": None})
        assert call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": days[0]["id"]})[0] == 200

    def test_scan_with_an_unknown_day_answers_404_and_the_ticket_stays_unscanned(self):
        _, ticket, _, _ = build_day_ticket()
        assert call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": "nope"})[0] == 404
        assert contains(call("GET", f"/tickets/{ticket['id']}")[1], {"scannedAt": None})

    def test_scan_with_an_empty_body_works_as_without_a_body(self):
        _, ticket, _, _ = build_day_ticket()
        assert call("POST", f"/tickets/{ticket['id']}/scan", {})[0] == 200

    def test_scan_with_an_unknown_field_answers_400(self):
        _, ticket, _, days = build_day_ticket()
        assert call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": days[0]["id"], "extra": True})[0] == 400


class TestRebookings:
    def test_rebook_answers_201_and_moves_the_ticket_to_the_new_day(self):
        _, ticket, ticket_type, days = build_day_ticket(True)
        status, rebooking = rebook(ticket["id"], days[1]["id"])
        assert status == 201
        assert isinstance(rebooking["id"], str)
        assert contains(rebooking, {"ticketId": ticket["id"], "fromDayId": days[0]["id"], "toDayId": days[1]["id"]})
        assert is_date(rebooking["rebookedAt"])
        assert call("GET", f"/tickets/{ticket['id']}")[1].get("dayId") == days[1]["id"]
        assert contains(read_entry(ticket_type["id"], days[0]["id"]), {"quota": 2, "remaining": 2})
        assert contains(read_entry(ticket_type["id"], days[1]["id"]), {"quota": 2, "remaining": 1})
        assert contains(read_type(ticket_type["id"]), {"quota": 4, "remaining": 3})

    def test_a_rebooked_ticket_scans_at_the_gate_of_its_new_day_only(self):
        _, ticket, _, days = build_day_ticket()
        rebook(ticket["id"], days[1]["id"])
        assert call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": days[0]["id"]})[0] == 409
        assert call("POST", f"/tickets/{ticket['id']}/scan", {"dayId": days[1]["id"]})[0] == 200

    def test_ticket_rebookings_list_oldest_first_unknown_ticket_404(self):
        _, ticket, _, days = build_day_ticket()
        there = rebook(ticket["id"], days[1]["id"])[1]
        back = rebook(ticket["id"], days[0]["id"])[1]
        status, rebookings = call("GET", f"/tickets/{ticket['id']}/rebookings")
        assert status == 200
        assert build_ids(rebookings) == [there["id"], back["id"]]
        assert contains(rebookings[1], {"fromDayId": days[1]["id"], "toDayId": days[0]["id"]})
        assert call("GET", "/tickets/nope/rebookings")[0] == 404

    def test_a_scanned_ticket_cannot_be_rebooked(self):
        _, ticket, _, days = build_day_ticket()
        call("POST", f"/tickets/{ticket['id']}/scan")
        assert rebook(ticket["id"], days[1]["id"])[0] == 409

    def test_rebooking_to_the_day_of_the_ticket_answers_409(self):
        _, ticket, _, days = build_day_ticket()
        assert rebook(ticket["id"], days[0]["id"])[0] == 409

    def test_no_ticket_of_its_type_remaining_on_the_new_day_answers_409(self):
        ticket_type, days = build_stocked_type(1000, 1, 1)
        ticket = create_ticket(create_order()[1]["id"], ticket_type["id"], days[0]["id"])[1]
        create_ticket(create_order()[1]["id"], ticket_type["id"], days[1]["id"])
        assert rebook(ticket["id"], days[1]["id"])[0] == 409
        empty = create_day()[1]
        assert rebook(ticket["id"], empty["id"])[0] == 409

    def test_unknown_ticket_or_day_answers_404(self):
        _, ticket, _, days = build_day_ticket()
        assert rebook("nope", days[1]["id"])[0] == 404
        assert rebook(ticket["id"], "nope")[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"ticketId": "x"}, id="missing dayId"),
        pytest.param({"ticketId": "", "dayId": "y"}, id="empty ticketId"),
        pytest.param({"ticketId": "x", "dayId": "y", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/rebookings", body)[0] == 400


class TestRegression:
    """Phase-1 checks that still hold; only the setup follows the change (no quota on create, contingents per day, dayId on tickets)."""

    def test_venue_create_answers_201_with_free_capacity_equal_capacity(self):
        status, venue = create_venue(500)
        assert status == 201
        assert contains(venue, {"city": "Berlin", "capacity": 500, "freeCapacity": 500})

    def test_duplicate_venue_name_answers_409(self):
        name = f"Dup {build_unique()}"
        call("POST", "/venues", {"name": name, "city": "A", "capacity": 1})
        assert call("POST", "/venues", {"name": name, "city": "B", "capacity": 1})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "city": "A", "capacity": 1}, id="empty name"),
        pytest.param({"name": "A", "city": "B", "capacity": 0}, id="capacity 0"),
        pytest.param({"name": "A", "city": "B", "capacity": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_venue_body_answers_400(self, body):
        assert call("POST", "/venues", body)[0] == 400

    def test_stage_create_lowers_free_capacity_capacity_above_it_answers_409(self):
        venue = create_venue(100)[1]
        assert create_stage(60, venue["id"])[0] == 201
        assert same(call("GET", f"/venues/{venue['id']}")[1].get("freeCapacity"), 40)
        assert create_stage(41, venue["id"])[0] == 409

    def test_a_venue_with_a_stage_cannot_be_deleted_after_the_stage_is_deleted_it_can(self):
        venue = create_venue()[1]
        stage = create_stage(10, venue["id"])[1]
        assert call("DELETE", f"/venues/{venue['id']}")[0] == 409
        assert call("DELETE", f"/stages/{stage['id']}")[0] == 204
        assert call("DELETE", f"/venues/{venue['id']}")[0] == 204

    def test_every_listed_genre_is_accepted_another_answers_400(self):
        for genre in ("rock", "pop", "jazz", "electronic", "folk"):
            assert call("POST", "/artists", {"name": f"Act {build_unique()}", "genre": genre})[0] == 201
        assert call("POST", "/artists", {"name": f"Act {build_unique()}", "genre": "metal"})[0] == 400

    def test_performance_in_a_taken_slot_answers_409_cancel_frees_the_slot(self):
        stage = create_stage()[1]
        first = create_performance(stage["id"], 2, 5)[1]
        assert create_performance(stage["id"], 2, 5)[0] == 409
        assert call("POST", f"/performances/{first['id']}/cancel")[1].get("status") == "cancelled"
        assert call("POST", f"/performances/{first['id']}/cancel")[0] == 409
        assert create_performance(stage["id"], 2, 5)[0] == 201

    def test_duplicate_attendee_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/attendees", {"name": "A", "email": email, "age": 20})
        assert call("POST", "/attendees", {"name": "B", "email": email, "age": 21})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "A", "email": "not-an-email", "age": 20}, id="invalid email"),
        pytest.param({"name": "A", "email": "a@example.org", "age": 121}, id="age 121"),
    ])
    def test_invalid_attendee_body_answers_400(self, body):
        assert call("POST", "/attendees", body)[0] == 400

    def test_ticket_type_price_0_is_accepted(self):
        assert create_ticket_type(0)[0] == 201

    def test_duplicate_ticket_type_name_answers_409(self):
        name = f"Dup {build_unique()}"
        call("POST", "/ticket-types", {"name": name, "price": 1})
        assert call("POST", "/ticket-types", {"name": name, "price": 2})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "A", "price": -1}, id="negative price"),
        pytest.param({"name": "A", "price": 9.99}, id="price not an integer"),
        pytest.param({"name": "A", "price": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_ticket_type_body_answers_400(self, body):
        assert call("POST", "/ticket-types", body)[0] == 400

    def test_ticket_type_get_by_id_answers_200_unknown_id_404(self):
        created = create_ticket_type()[1]
        assert contains(call("GET", f"/ticket-types/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/ticket-types/nope")[0] == 404

    def test_order_create_answers_201_with_an_open_order_total_0_voucher_id_null(self):
        attendee = create_attendee()[1]
        status, order = create_order(attendee["id"])
        assert status == 201
        assert contains(order, {"attendeeId": attendee["id"], "status": "open", "total": 0, "voucherId": None})

    def test_order_total_is_the_sum_of_ticket_prices(self):
        order = create_order()[1]
        cheap_type, cheap_days = build_stocked_type(1000, 1)
        dear_type, dear_days = build_stocked_type(2500, 1)
        create_ticket(order["id"], cheap_type["id"], cheap_days[0]["id"])
        create_ticket(order["id"], dear_type["id"], dear_days[0]["id"])
        assert contains(call("GET", f"/orders/{order['id']}")[1], {"id": order["id"], "total": 3500})

    def test_pay_answers_200_with_status_paid_second_pay_409(self):
        order, _, _, _ = build_day_ticket(True)
        status, paid = call("POST", f"/orders/{order['id']}/pay")
        assert status == 200
        assert paid.get("status") == "paid"
        assert call("POST", f"/orders/{order['id']}/pay")[0] == 409

    def test_pay_of_an_order_without_tickets_answers_409_unknown_order_404(self):
        order = create_order()[1]
        assert call("POST", f"/orders/{order['id']}/pay")[0] == 409
        assert call("POST", "/orders/nope/pay")[0] == 404

    def test_adding_a_ticket_to_a_paid_order_answers_409(self):
        order, _, ticket_type, days = build_day_ticket()
        assert create_ticket(order["id"], ticket_type["id"], days[1]["id"])[0] == 409

    def test_scan_without_a_body_answers_200_with_scanned_at_second_scan_409(self):
        _, ticket, _, _ = build_day_ticket()
        status, scanned = call("POST", f"/tickets/{ticket['id']}/scan")
        assert status == 200
        assert is_date(scanned["scannedAt"])
        assert call("POST", f"/tickets/{ticket['id']}/scan")[0] == 409

    def test_scan_of_a_ticket_in_an_unpaid_order_answers_409_unknown_ticket_404(self):
        _, ticket, _, _ = build_day_ticket(True)
        assert call("POST", f"/tickets/{ticket['id']}/scan")[0] == 409
        assert call("POST", "/tickets/nope/scan")[0] == 404
        assert call("GET", "/tickets/nope")[0] == 404

    def test_attendee_tickets_list_the_tickets_of_their_orders_only_unknown_attendee_404(self):
        attendee = create_attendee()[1]
        ticket_type, days = build_stocked_type(1000, 2)
        mine = create_ticket(create_order(attendee["id"])[1]["id"], ticket_type["id"], days[0]["id"])[1]
        create_ticket(create_order()[1]["id"], ticket_type["id"], days[0]["id"])
        assert build_ids(call("GET", f"/attendees/{attendee['id']}/tickets")[1]) == [mine["id"]]
        assert call("GET", "/attendees/nope/tickets")[0] == 404

    def test_redeem_answers_200_with_the_reduced_total_and_lowers_remaining_uses(self):
        voucher, order = create_voucher(20, 2)[1], create_order()[1]
        cheap_type, cheap_days = build_stocked_type(1000, 1)
        dear_type, dear_days = build_stocked_type(2500, 1)
        create_ticket(order["id"], cheap_type["id"], cheap_days[0]["id"])
        create_ticket(order["id"], dear_type["id"], dear_days[0]["id"])
        status, redeemed = call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": order["id"]})
        assert status == 200
        assert contains(redeemed, {"id": order["id"], "voucherId": voucher["id"], "total": 2800})
        assert same(call("GET", f"/vouchers/{voucher['id']}")[1].get("remainingUses"), 1)

    def test_voucher_with_no_uses_left_answers_409(self):
        voucher = create_voucher(10, 1)[1]
        assert call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": create_order()[1]["id"]})[0] == 200
        assert call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": create_order()[1]["id"]})[0] == 409

    def test_lowercase_voucher_code_answers_400(self):
        assert call("POST", "/vouchers", {"code": "summer26", "percent": 10, "maxUses": 1})[0] == 400

    def test_assign_lowers_open_the_same_volunteer_twice_answers_409(self):
        shift, volunteer = create_shift(2)[1], create_volunteer()[1]
        status, assigned = call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": volunteer["id"]})
        assert status == 200
        assert contains(assigned, {"id": shift["id"], "open": 1})
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": volunteer["id"]})[0] == 409

    def test_a_full_shift_answers_409(self):
        shift = create_shift(1)[1]
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": create_volunteer()[1]["id"]})[0] == 200
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": create_volunteer()[1]["id"]})[0] == 409

    def test_volunteer_shifts_list_only_assigned_shifts(self):
        volunteer = create_volunteer()[1]
        assigned = create_shift()[1]
        create_shift()
        call("POST", f"/shifts/{assigned['id']}/assign", {"volunteerId": volunteer["id"]})
        assert build_ids(call("GET", f"/volunteers/{volunteer['id']}/shifts")[1]) == [assigned["id"]]

    def test_review_create_answers_201_and_the_performance_rating_is_the_average(self):
        performance = create_performance()[1]
        assert create_review(performance["id"], create_attendee()[1]["id"], 4)[0] == 201
        create_review(performance["id"], create_attendee()[1]["id"], 5)
        assert same(call("GET", f"/performances/{performance['id']}")[1].get("rating"), 4.5)

    def test_a_review_of_a_cancelled_performance_answers_409(self):
        performance = create_performance()[1]
        call("POST", f"/performances/{performance['id']}/cancel")
        assert create_review(performance["id"], create_attendee()[1]["id"])[0] == 409

    def test_comment_over_280_characters_answers_400(self):
        assert call("POST", "/reviews", {"performanceId": "x", "attendeeId": "y", "rating": 3, "comment": "a" * 281})[0] == 400
