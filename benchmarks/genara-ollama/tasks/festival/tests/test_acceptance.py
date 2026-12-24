"""Black-box acceptance check of task/TASK.md against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import build_unique, call, is_date, same, contains, build_ids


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


def create_ticket_type(price: int = 1000, quota: int = 10) -> tuple[int, object]:
    return call("POST", "/ticket-types", {"name": f"Pass {build_unique()}", "price": price, "quota": quota})


def create_order(attendee_id=None) -> tuple[int, object]:
    attendee_id = attendee_id if attendee_id is not None else create_attendee()[1]["id"]
    return call("POST", "/orders", {"attendeeId": attendee_id})


def create_ticket(order_id: str, ticket_type_id: str) -> tuple[int, object]:
    return call("POST", "/tickets", {"orderId": order_id, "ticketTypeId": ticket_type_id})


def create_voucher(percent: int = 20, max_uses: int = 1) -> tuple[int, object]:
    return call("POST", "/vouchers", {"code": f"V{build_unique()}", "percent": percent, "maxUses": max_uses})


def create_volunteer() -> tuple[int, object]:
    return call("POST", "/volunteers", {"name": "Grace", "email": f"grace{build_unique()}@example.org"})


def create_shift(needed: int = 2) -> tuple[int, object]:
    return call("POST", "/shifts", {"stageId": create_stage()[1]["id"], "day": 1, "needed": needed})


def create_review(performance_id: str, attendee_id: str, rating: int = 4) -> tuple[int, object]:
    return call("POST", "/reviews", {"performanceId": performance_id, "attendeeId": attendee_id, "rating": rating, "comment": "Loud."})


def create_paid_order_with_ticket() -> tuple[dict, dict]:
    order = create_order()[1]
    ticket = create_ticket(order["id"], create_ticket_type()[1]["id"])[1]
    call("POST", f"/orders/{order['id']}/pay")
    return order, ticket


class TestVenues:
    def test_create_answers_201_with_the_venue_and_free_capacity_equal_capacity(self):
        status, venue = create_venue(500)
        assert status == 201
        assert isinstance(venue["id"], str)
        assert contains(venue, {"city": "Berlin", "capacity": 500, "freeCapacity": 500})

    def test_duplicate_name_answers_409(self):
        name = f"Dup {build_unique()}"
        call("POST", "/venues", {"name": name, "city": "A", "capacity": 1})
        assert call("POST", "/venues", {"name": name, "city": "B", "capacity": 1})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "city": "A", "capacity": 1}, id="empty name"),
        pytest.param({"name": "A", "capacity": 1}, id="missing city"),
        pytest.param({"name": "A", "city": "B", "capacity": 0}, id="capacity 0"),
        pytest.param({"name": "A", "city": "B", "capacity": 2.5}, id="capacity not an integer"),
        pytest.param({"name": "A", "city": "B", "capacity": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/venues", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_venue()[1]
        assert contains(call("GET", f"/venues/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/venues/does-not-exist")[0] == 404

    def test_delete_answers_204_then_404(self):
        created = create_venue()[1]
        assert call("DELETE", f"/venues/{created['id']}")[0] == 204
        assert call("GET", f"/venues/{created['id']}")[0] == 404
        assert call("DELETE", f"/venues/{created['id']}")[0] == 404


class TestStages:
    def test_create_answers_201_with_the_stage_and_lowers_free_capacity(self):
        venue = create_venue(300)[1]
        status, stage = create_stage(120, venue["id"])
        assert status == 201
        assert isinstance(stage["id"], str)
        assert contains(stage, {"venueId": venue["id"], "capacity": 120})
        assert same(call("GET", f"/venues/{venue['id']}")[1].get("freeCapacity"), 180)

    def test_unknown_venue_answers_404(self):
        assert call("POST", "/stages", {"venueId": "nope", "name": "Main", "capacity": 1})[0] == 404

    def test_capacity_above_free_capacity_answers_409(self):
        venue = create_venue(100)[1]
        assert create_stage(60, venue["id"])[0] == 201
        assert create_stage(41, venue["id"])[0] == 409
        assert create_stage(40, venue["id"])[0] == 201

    def test_duplicate_name_in_the_same_venue_answers_409_another_venue_may_reuse_it(self):
        venue = create_venue()[1]
        assert call("POST", "/stages", {"venueId": venue["id"], "name": "Main", "capacity": 1})[0] == 201
        assert call("POST", "/stages", {"venueId": venue["id"], "name": "Main", "capacity": 1})[0] == 409
        assert call("POST", "/stages", {"venueId": create_venue()[1]["id"], "name": "Main", "capacity": 1})[0] == 201

    @pytest.mark.parametrize("body", [
        pytest.param({"venueId": "x", "name": "", "capacity": 1}, id="empty name"),
        pytest.param({"venueId": "x", "name": "A", "capacity": 0}, id="capacity 0"),
        pytest.param({"venueId": "x", "name": "A", "capacity": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/stages", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_stage()[1]
        assert contains(call("GET", f"/stages/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/stages/nope")[0] == 404

    def test_a_venue_with_a_stage_cannot_be_deleted_after_the_stage_is_deleted_it_can(self):
        venue = create_venue()[1]
        stage = create_stage(10, venue["id"])[1]
        assert call("DELETE", f"/venues/{venue['id']}")[0] == 409
        assert call("DELETE", f"/stages/{stage['id']}")[0] == 204
        assert call("GET", f"/stages/{stage['id']}")[0] == 404
        assert call("DELETE", f"/venues/{venue['id']}")[0] == 204


class TestArtists:
    def test_create_answers_201_with_id_name_genre(self):
        status, artist = create_artist()
        assert status == 201
        assert isinstance(artist["id"], str)
        assert artist.get("genre") == "rock"

    def test_every_listed_genre_is_accepted(self):
        for genre in ("rock", "pop", "jazz", "electronic", "folk"):
            assert call("POST", "/artists", {"name": f"Act {build_unique()}", "genre": genre})[0] == 201

    def test_duplicate_name_answers_409(self):
        name = f"Dup {build_unique()}"
        call("POST", "/artists", {"name": name, "genre": "pop"})
        assert call("POST", "/artists", {"name": name, "genre": "jazz"})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "genre": "rock"}, id="empty name"),
        pytest.param({"name": "A", "genre": "polka"}, id="genre not in the list"),
        pytest.param({"name": "A"}, id="missing genre"),
        pytest.param({"name": "A", "genre": "rock", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/artists", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_artist(self):
        created = create_artist()[1]
        status, artists = call("GET", "/artists")
        assert status == 200
        assert isinstance(artists, list)
        assert any(artist["id"] == created["id"] for artist in artists)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_artist()[1]
        assert contains(call("GET", f"/artists/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/artists/nope")[0] == 404


class TestPerformances:
    def test_create_answers_201_with_a_scheduled_performance_and_rating_null(self):
        stage = create_stage()[1]
        status, performance = create_performance(stage["id"], 2, 5)
        assert status == 201
        assert isinstance(performance["id"], str)
        assert contains(performance, {"stageId": stage["id"], "day": 2, "slot": 5, "status": "scheduled", "rating": None})

    def test_unknown_stage_or_artist_answers_404(self):
        stage, artist = create_stage()[1], create_artist()[1]
        assert call("POST", "/performances", {"stageId": "nope", "artistId": artist["id"], "day": 1, "slot": 1})[0] == 404
        assert call("POST", "/performances", {"stageId": stage["id"], "artistId": "nope", "day": 1, "slot": 1})[0] == 404

    def test_a_taken_slot_on_the_same_stage_and_day_answers_409(self):
        stage = create_stage()[1]
        assert create_performance(stage["id"], 1, 3)[0] == 201
        assert create_performance(stage["id"], 1, 3)[0] == 409
        assert create_performance(stage["id"], 2, 3)[0] == 201

    @pytest.mark.parametrize("body", [
        pytest.param({"stageId": "x", "artistId": "y", "day": 0, "slot": 1}, id="day 0"),
        pytest.param({"stageId": "x", "artistId": "y", "day": 1, "slot": 9}, id="slot 9"),
        pytest.param({"stageId": "x", "artistId": "y", "day": 1, "slot": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/performances", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_performance()[1]
        assert contains(call("GET", f"/performances/{created['id']}")[1], {"id": created["id"], "artistId": created["artistId"]})
        assert call("GET", "/performances/nope")[0] == 404

    def test_cancel_answers_200_frees_the_slot_second_cancel_409_unknown_404(self):
        stage = create_stage()[1]
        created = create_performance(stage["id"], 3, 8)[1]
        status, cancelled = call("POST", f"/performances/{created['id']}/cancel")
        assert status == 200
        assert cancelled.get("status") == "cancelled"
        assert create_performance(stage["id"], 3, 8)[0] == 201
        assert call("POST", f"/performances/{created['id']}/cancel")[0] == 409
        assert call("POST", "/performances/nope/cancel")[0] == 404

    def test_a_stage_with_a_scheduled_performance_cannot_be_deleted(self):
        stage = create_stage()[1]
        created = create_performance(stage["id"])[1]
        assert call("DELETE", f"/stages/{stage['id']}")[0] == 409
        call("POST", f"/performances/{created['id']}/cancel")
        assert call("DELETE", f"/stages/{stage['id']}")[0] == 204


class TestAttendees:
    def test_create_answers_201_with_id_name_email_age(self):
        status, attendee = create_attendee()
        assert status == 201
        assert isinstance(attendee["id"], str)
        assert contains(attendee, {"name": "Ada", "age": 30})

    def test_duplicate_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/attendees", {"name": "A", "email": email, "age": 20})
        assert call("POST", "/attendees", {"name": "B", "email": email, "age": 21})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "A", "email": "not-an-email", "age": 20}, id="invalid email"),
        pytest.param({"name": "A", "email": "a@example.org", "age": -1}, id="age -1"),
        pytest.param({"name": "A", "email": "a@example.org", "age": 121}, id="age 121"),
        pytest.param({"name": "A", "email": "a@example.org", "age": 30.5}, id="age not an integer"),
        pytest.param({"email": "a@example.org", "age": 20}, id="missing name"),
        pytest.param({"name": "A", "email": "a@example.org", "age": 20, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/attendees", body)[0] == 400

    def test_get_by_id_answers_200_unknown_404(self):
        created = create_attendee()[1]
        assert contains(call("GET", f"/attendees/{created['id']}")[1], {"id": created["id"], "email": created["email"]})
        assert call("GET", "/attendees/nope")[0] == 404


class TestTicketTypes:
    def test_create_answers_201_with_the_ticket_type_and_remaining_equal_quota(self):
        status, ticket_type = create_ticket_type(4900, 7)
        assert status == 201
        assert isinstance(ticket_type["id"], str)
        assert contains(ticket_type, {"price": 4900, "quota": 7, "remaining": 7})

    def test_price_0_is_accepted(self):
        assert create_ticket_type(0)[0] == 201

    def test_duplicate_name_answers_409(self):
        name = f"Dup {build_unique()}"
        call("POST", "/ticket-types", {"name": name, "price": 1, "quota": 1})
        assert call("POST", "/ticket-types", {"name": name, "price": 2, "quota": 2})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "A", "price": -1, "quota": 1}, id="negative price"),
        pytest.param({"name": "A", "price": 9.99, "quota": 1}, id="price not an integer"),
        pytest.param({"name": "A", "price": 1, "quota": 0}, id="quota 0"),
        pytest.param({"name": "A", "price": 1, "quota": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/ticket-types", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_ticket_type(self):
        created = create_ticket_type()[1]
        status, ticket_types = call("GET", "/ticket-types")
        assert status == 200
        assert isinstance(ticket_types, list)
        assert any(ticket_type["id"] == created["id"] for ticket_type in ticket_types)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_ticket_type()[1]
        assert contains(call("GET", f"/ticket-types/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/ticket-types/nope")[0] == 404


class TestOrders:
    def test_create_answers_201_with_an_open_order_total_0_voucher_id_null(self):
        attendee = create_attendee()[1]
        status, order = create_order(attendee["id"])
        assert status == 201
        assert isinstance(order["id"], str)
        assert contains(order, {"attendeeId": attendee["id"], "status": "open", "total": 0, "voucherId": None})

    def test_unknown_attendee_answers_404(self):
        assert call("POST", "/orders", {"attendeeId": "nope"})[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({}, id="missing attendeeId"),
        pytest.param({"attendeeId": "x", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/orders", body)[0] == 400

    def test_get_by_id_answers_200_with_total_equal_sum_of_ticket_prices_unknown_404(self):
        order = create_order()[1]
        create_ticket(order["id"], create_ticket_type(1000)[1]["id"])
        create_ticket(order["id"], create_ticket_type(2500)[1]["id"])
        assert contains(call("GET", f"/orders/{order['id']}")[1], {"id": order["id"], "total": 3500})
        assert call("GET", "/orders/nope")[0] == 404

    def test_pay_answers_200_with_status_paid(self):
        order = create_order()[1]
        create_ticket(order["id"], create_ticket_type()[1]["id"])
        status, paid = call("POST", f"/orders/{order['id']}/pay")
        assert status == 200
        assert paid.get("status") == "paid"

    def test_pay_of_an_order_without_tickets_answers_409(self):
        order = create_order()[1]
        assert call("POST", f"/orders/{order['id']}/pay")[0] == 409

    def test_second_pay_answers_409(self):
        order, _ = create_paid_order_with_ticket()
        assert call("POST", f"/orders/{order['id']}/pay")[0] == 409

    def test_pay_of_an_unknown_order_answers_404(self):
        assert call("POST", "/orders/nope/pay")[0] == 404


class TestTickets:
    def test_add_answers_201_with_an_unscanned_ticket_and_lowers_remaining(self):
        order, ticket_type = create_order()[1], create_ticket_type(1000, 3)[1]
        status, ticket = create_ticket(order["id"], ticket_type["id"])
        assert status == 201
        assert contains(ticket, {"orderId": order["id"], "ticketTypeId": ticket_type["id"], "scannedAt": None})
        assert contains(call("GET", f"/tickets/{ticket['id']}")[1], {"id": ticket["id"], "orderId": order["id"]})
        assert same(call("GET", f"/ticket-types/{ticket_type['id']}")[1].get("remaining"), 2)

    def test_unknown_order_or_ticket_type_answers_404(self):
        order, ticket_type = create_order()[1], create_ticket_type()[1]
        assert create_ticket("nope", ticket_type["id"])[0] == 404
        assert create_ticket(order["id"], "nope")[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"ticketTypeId": "x"}, id="missing orderId"),
        pytest.param({"orderId": "x", "ticketTypeId": "y", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/tickets", body)[0] == 400

    def test_no_ticket_remaining_answers_409(self):
        ticket_type = create_ticket_type(1000, 1)[1]
        assert create_ticket(create_order()[1]["id"], ticket_type["id"])[0] == 201
        assert create_ticket(create_order()[1]["id"], ticket_type["id"])[0] == 409

    def test_adding_to_a_paid_order_answers_409(self):
        order, _ = create_paid_order_with_ticket()
        assert create_ticket(order["id"], create_ticket_type()[1]["id"])[0] == 409

    def test_scan_answers_200_with_scanned_at_second_scan_409(self):
        _, ticket = create_paid_order_with_ticket()
        status, scanned = call("POST", f"/tickets/{ticket['id']}/scan")
        assert status == 200
        assert is_date(scanned["scannedAt"])
        assert call("POST", f"/tickets/{ticket['id']}/scan")[0] == 409

    def test_scan_of_a_ticket_in_an_unpaid_order_answers_409_unknown_ticket_404(self):
        order = create_order()[1]
        ticket = create_ticket(order["id"], create_ticket_type()[1]["id"])[1]
        assert call("POST", f"/tickets/{ticket['id']}/scan")[0] == 409
        assert call("POST", "/tickets/nope/scan")[0] == 404
        assert call("GET", "/tickets/nope")[0] == 404

    def test_attendee_tickets_list_the_tickets_of_their_orders_only(self):
        attendee, ticket_type = create_attendee()[1], create_ticket_type()[1]
        mine = create_ticket(create_order(attendee["id"])[1]["id"], ticket_type["id"])[1]
        create_ticket(create_order()[1]["id"], ticket_type["id"])
        status, tickets = call("GET", f"/attendees/{attendee['id']}/tickets")
        assert status == 200
        assert build_ids(tickets) == [mine["id"]]

    def test_tickets_of_an_unknown_attendee_answer_404(self):
        assert call("GET", "/attendees/nope/tickets")[0] == 404


class TestVouchers:
    def test_create_answers_201_with_the_voucher_and_remaining_uses_equal_max_uses(self):
        status, voucher = create_voucher(15, 3)
        assert status == 201
        assert isinstance(voucher["id"], str)
        assert contains(voucher, {"percent": 15, "maxUses": 3, "remainingUses": 3})

    def test_duplicate_code_answers_409(self):
        code = f"D{build_unique()}"
        call("POST", "/vouchers", {"code": code, "percent": 10, "maxUses": 1})
        assert call("POST", "/vouchers", {"code": code, "percent": 20, "maxUses": 2})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"code": "summer26", "percent": 10, "maxUses": 1}, id="lowercase code"),
        pytest.param({"code": "SUMMER26", "percent": 101, "maxUses": 1}, id="percent 101"),
        pytest.param({"code": "SUMMER26", "percent": 10, "maxUses": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/vouchers", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_voucher()[1]
        assert contains(call("GET", f"/vouchers/{created['id']}")[1], {"id": created["id"], "code": created["code"]})
        assert call("GET", "/vouchers/nope")[0] == 404

    def test_redeem_answers_200_with_the_reduced_total_and_lowers_remaining_uses(self):
        voucher, order = create_voucher(20, 2)[1], create_order()[1]
        create_ticket(order["id"], create_ticket_type(1000)[1]["id"])
        create_ticket(order["id"], create_ticket_type(2500)[1]["id"])
        status, redeemed = call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": order["id"]})
        assert status == 200
        assert contains(redeemed, {"id": order["id"], "voucherId": voucher["id"], "total": 2800})
        assert same(call("GET", f"/vouchers/{voucher['id']}")[1].get("remainingUses"), 1)

    def test_no_uses_left_answers_409(self):
        voucher = create_voucher(10, 1)[1]
        assert call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": create_order()[1]["id"]})[0] == 200
        assert call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": create_order()[1]["id"]})[0] == 409

    def test_an_order_with_a_voucher_answers_409_for_a_second_voucher(self):
        order = create_order()[1]
        assert call("POST", f"/vouchers/{create_voucher()[1]['id']}/redeem", {"orderId": order["id"]})[0] == 200
        assert call("POST", f"/vouchers/{create_voucher()[1]['id']}/redeem", {"orderId": order["id"]})[0] == 409

    def test_unknown_voucher_or_order_answers_404(self):
        voucher = create_voucher()[1]
        assert call("POST", "/vouchers/nope/redeem", {"orderId": create_order()[1]["id"]})[0] == 404
        assert call("POST", f"/vouchers/{voucher['id']}/redeem", {"orderId": "nope"})[0] == 404


class TestVolunteers:
    def test_create_answers_201_with_id_name_email(self):
        status, volunteer = create_volunteer()
        assert status == 201
        assert isinstance(volunteer["id"], str)
        assert volunteer.get("name") == "Grace"

    def test_duplicate_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/volunteers", {"name": "A", "email": email})
        assert call("POST", "/volunteers", {"name": "B", "email": email})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "email": "a@example.org"}, id="empty name"),
        pytest.param({"name": "A", "email": "not-an-email"}, id="invalid email"),
        pytest.param({"name": "A", "email": "a@example.org", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/volunteers", body)[0] == 400

    def test_get_by_id_answers_200_unknown_404(self):
        created = create_volunteer()[1]
        assert contains(call("GET", f"/volunteers/{created['id']}")[1], {"id": created["id"], "email": created["email"]})
        assert call("GET", "/volunteers/nope")[0] == 404

    def test_volunteer_shifts_list_only_assigned_shifts(self):
        volunteer = create_volunteer()[1]
        assigned = create_shift()[1]
        create_shift()
        call("POST", f"/shifts/{assigned['id']}/assign", {"volunteerId": volunteer["id"]})
        status, shifts = call("GET", f"/volunteers/{volunteer['id']}/shifts")
        assert status == 200
        assert build_ids(shifts) == [assigned["id"]]

    def test_shifts_of_an_unknown_volunteer_answer_404(self):
        assert call("GET", "/volunteers/nope/shifts")[0] == 404


class TestShifts:
    def test_create_answers_201_with_the_shift_and_open_equal_needed(self):
        stage = create_stage()[1]
        status, shift = call("POST", "/shifts", {"stageId": stage["id"], "day": 3, "needed": 4})
        assert status == 201
        assert isinstance(shift["id"], str)
        assert contains(shift, {"stageId": stage["id"], "day": 3, "needed": 4, "open": 4})

    def test_unknown_stage_answers_404(self):
        assert call("POST", "/shifts", {"stageId": "nope", "day": 1, "needed": 1})[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"stageId": "x", "day": 4, "needed": 1}, id="day 4"),
        pytest.param({"stageId": "x", "day": 1, "needed": 0}, id="needed 0"),
        pytest.param({"stageId": "x", "day": 1, "needed": 21}, id="needed 21"),
        pytest.param({"stageId": "x", "day": 1, "needed": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/shifts", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_shift()[1]
        assert contains(call("GET", f"/shifts/{created['id']}")[1], {"id": created["id"], "stageId": created["stageId"]})
        assert call("GET", "/shifts/nope")[0] == 404

    def test_assign_answers_200_and_lowers_open_the_same_volunteer_twice_answers_409(self):
        shift, volunteer = create_shift(2)[1], create_volunteer()[1]
        status, assigned = call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": volunteer["id"]})
        assert status == 200
        assert contains(assigned, {"id": shift["id"], "open": 1})
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": volunteer["id"]})[0] == 409

    def test_a_full_shift_answers_409(self):
        shift = create_shift(1)[1]
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": create_volunteer()[1]["id"]})[0] == 200
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": create_volunteer()[1]["id"]})[0] == 409

    def test_unknown_shift_or_volunteer_answers_404(self):
        shift, volunteer = create_shift()[1], create_volunteer()[1]
        assert call("POST", "/shifts/nope/assign", {"volunteerId": volunteer["id"]})[0] == 404
        assert call("POST", f"/shifts/{shift['id']}/assign", {"volunteerId": "nope"})[0] == 404


class TestReviews:
    def test_create_answers_201_and_the_performance_rating_is_the_average(self):
        performance = create_performance()[1]
        status, review = create_review(performance["id"], create_attendee()[1]["id"], 4)
        assert status == 201
        assert isinstance(review["id"], str)
        assert contains(review, {"performanceId": performance["id"], "rating": 4, "comment": "Loud."})
        create_review(performance["id"], create_attendee()[1]["id"], 5)
        assert same(call("GET", f"/performances/{performance['id']}")[1].get("rating"), 4.5)

    def test_unknown_performance_or_attendee_answers_404(self):
        performance, attendee = create_performance()[1], create_attendee()[1]
        assert create_review("nope", attendee["id"])[0] == 404
        assert create_review(performance["id"], "nope")[0] == 404

    def test_a_second_review_of_the_same_attendee_answers_409(self):
        performance, attendee = create_performance()[1], create_attendee()[1]
        assert create_review(performance["id"], attendee["id"])[0] == 201
        assert create_review(performance["id"], attendee["id"])[0] == 409

    def test_a_review_of_a_cancelled_performance_answers_409(self):
        performance = create_performance()[1]
        call("POST", f"/performances/{performance['id']}/cancel")
        assert create_review(performance["id"], create_attendee()[1]["id"])[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"performanceId": "x", "attendeeId": "y", "rating": 0, "comment": ""}, id="rating 0"),
        pytest.param({"performanceId": "x", "attendeeId": "y", "rating": 6, "comment": ""}, id="rating 6"),
        pytest.param({"performanceId": "x", "attendeeId": "y", "rating": 4.5, "comment": ""}, id="rating not an integer"),
        pytest.param({"performanceId": "x", "attendeeId": "y", "rating": 3, "comment": "a" * 281}, id="comment over 280 characters"),
        pytest.param({"performanceId": "x", "attendeeId": "y", "rating": 3, "comment": "", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/reviews", body)[0] == 400

    def test_get_by_id_answers_200_delete_answers_204_then_404_and_the_rating_is_null_again(self):
        performance = create_performance()[1]
        review = create_review(performance["id"], create_attendee()[1]["id"], 3)[1]
        assert contains(call("GET", f"/reviews/{review['id']}")[1], {"id": review["id"], "rating": 3})
        assert call("DELETE", f"/reviews/{review['id']}")[0] == 204
        assert call("GET", f"/reviews/{review['id']}")[0] == 404
        assert call("DELETE", f"/reviews/{review['id']}")[0] == 404
        assert contains(call("GET", f"/performances/{performance['id']}")[1], {"rating": None})
