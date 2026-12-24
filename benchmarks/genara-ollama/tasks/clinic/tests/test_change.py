"""Black-box acceptance check of TASK.md as changed by task/CHANGE.md, against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import build_unique, call, is_date, same, contains, build_ids


def build_unique_code() -> str:
    """Site code: the unique number written with the letters A-Z as base-26 digits, 3 to 8 uppercase letters."""
    rest, code = int(build_unique()) + 26 * 26, ""
    while rest > 0:
        rest, digit = divmod(rest, 26)
        code = chr(65 + digit) + code
    return code


DATE = "2027-03-05"
OTHER_DATE = "2027-03-06"


def create_patient() -> tuple[int, object]:
    return call("POST", "/patients", {"name": "Ada", "insuranceNumber": f"P{build_unique()}", "birthYear": 1985})


def create_doctor() -> tuple[int, object]:
    return call("POST", "/doctors", {"name": "Grey", "email": f"grey{build_unique()}@example.org", "specialty": "general"})


def create_site() -> tuple[int, object]:
    return call("POST", "/sites", {"name": "North", "code": build_unique_code()})


def create_room(site_id: str) -> tuple[int, object]:
    return call("POST", "/rooms", {"name": f"Room {build_unique()}", "floor": 1, "siteId": site_id})


def create_shift(doctor_id: str, site_id: str, start_hour: int = 8, end_hour: int = 18, date: str = DATE) -> tuple[int, object]:
    return call("POST", "/shifts", {"doctorId": doctor_id, "siteId": site_id, "date": date, "startHour": start_hour, "endHour": end_hour})


def book(patient_id: str, doctor_id: str, room_id: str, hour: int = 9, date: str = DATE) -> tuple[int, object]:
    return call("POST", "/appointments", {"patientId": patient_id, "doctorId": doctor_id, "roomId": room_id, "date": date, "hour": hour})


def read_doctor(doctor_id: str):
    return call("GET", f"/doctors/{doctor_id}")[1]


def build_staffed() -> tuple[dict, dict, dict]:
    """A doctor with a shift from 8 to 18 on DATE at a new site, and a room at that site."""
    doctor, site = create_doctor()[1], create_site()[1]
    room = create_room(site["id"])[1]
    create_shift(doctor["id"], site["id"])
    return doctor, site, room


def create_appointment(hour: int = 9):
    """A scheduled appointment with a fresh patient, a staffed doctor and a room at the doctor's site."""
    patient = create_patient()[1]
    doctor, _, room = build_staffed()
    return book(patient["id"], doctor["id"], room["id"], hour)[1]


def create_completed_appointment():
    """A completed appointment with a fresh patient, doctor, site and room."""
    appointment = create_appointment()
    return call("POST", f"/appointments/{appointment['id']}/complete")[1]


class TestSites:
    def test_create_answers_201_with_id_name_code(self):
        code = build_unique_code()
        status, site = call("POST", "/sites", {"name": "East", "code": code})
        assert status == 201
        assert isinstance(site["id"], str)
        assert contains(site, {"name": "East", "code": code})

    def test_duplicate_code_answers_409(self):
        code = build_unique_code()
        call("POST", "/sites", {"name": "A", "code": code})
        assert call("POST", "/sites", {"name": "B", "code": code})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "code": "ABC"}, id="empty name"),
        pytest.param({"name": "A"}, id="missing code"),
        pytest.param({"name": "A", "code": "abc"}, id="lowercase code"),
        pytest.param({"name": "A", "code": "AB1"}, id="code with a digit"),
        pytest.param({"name": "A", "code": "AB"}, id="code with 2 characters"),
        pytest.param({"name": "A", "code": "ABCDEFGHI"}, id="code with 9 characters"),
        pytest.param({"name": "A", "code": "ABC", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/sites", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_site(self):
        created = create_site()[1]
        status, sites = call("GET", "/sites")
        assert status == 200
        assert any(site["id"] == created["id"] for site in sites)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_site()[1]
        assert contains(call("GET", f"/sites/{created['id']}")[1], {"id": created["id"], "code": created["code"]})
        assert call("GET", "/sites/does-not-exist")[0] == 404

    def test_site_rooms_list_the_rooms_of_that_site_only_unknown_site_404(self):
        site, other = create_site()[1], create_site()[1]
        room = create_room(site["id"])[1]
        create_room(other["id"])
        status, rooms = call("GET", f"/sites/{site['id']}/rooms")
        assert status == 200
        assert rooms == [{"id": room["id"], "name": room["name"], "floor": 1, "siteId": site["id"]}]
        assert call("GET", "/sites/nope/rooms")[0] == 404

    def test_delete_of_an_empty_site_answers_204_then_404(self):
        created = create_site()[1]
        assert call("DELETE", f"/sites/{created['id']}")[0] == 204
        assert call("GET", f"/sites/{created['id']}")[0] == 404
        assert call("DELETE", f"/sites/{created['id']}")[0] == 404

    def test_a_site_with_a_room_cannot_be_deleted_until_the_room_is_gone(self):
        site = create_site()[1]
        room = create_room(site["id"])[1]
        assert call("DELETE", f"/sites/{site['id']}")[0] == 409
        call("DELETE", f"/rooms/{room['id']}")
        assert call("DELETE", f"/sites/{site['id']}")[0] == 204

    def test_a_site_with_a_shift_cannot_be_deleted_until_the_shift_is_gone(self):
        site, doctor = create_site()[1], create_doctor()[1]
        shift = create_shift(doctor["id"], site["id"])[1]
        assert call("DELETE", f"/sites/{site['id']}")[0] == 409
        call("DELETE", f"/shifts/{shift['id']}")
        assert call("DELETE", f"/sites/{site['id']}")[0] == 204


class TestRoomsAtASite:
    def test_create_answers_201_with_site_id(self):
        site = create_site()[1]
        status, room = call("POST", "/rooms", {"name": "A1", "floor": 2, "siteId": site["id"]})
        assert status == 201
        assert contains(room, {"name": "A1", "floor": 2, "siteId": site["id"]})
        assert contains(call("GET", f"/rooms/{room['id']}")[1], {"siteId": site["id"]})

    def test_missing_site_id_answers_400(self):
        assert call("POST", "/rooms", {"name": f"R {build_unique()}", "floor": 1})[0] == 400

    def test_unknown_site_answers_404(self):
        assert create_room("nope")[0] == 404

    def test_the_same_name_answers_409_at_the_same_site_and_201_at_another_site(self):
        site, other = create_site()[1], create_site()[1]
        assert call("POST", "/rooms", {"name": "A1", "floor": 0, "siteId": site["id"]})[0] == 201
        assert call("POST", "/rooms", {"name": "A1", "floor": 1, "siteId": site["id"]})[0] == 409
        assert call("POST", "/rooms", {"name": "A1", "floor": 1, "siteId": other["id"]})[0] == 201

    def test_a_broken_body_answers_400_before_an_unknown_site(self):
        assert call("POST", "/rooms", {"name": "A", "floor": 21, "siteId": "nope"})[0] == 400


class TestShifts:
    def test_create_answers_201_with_the_shift(self):
        doctor, site = create_doctor()[1], create_site()[1]
        status, shift = create_shift(doctor["id"], site["id"], 9, 12)
        assert status == 201
        assert isinstance(shift["id"], str)
        assert contains(shift, {"doctorId": doctor["id"], "siteId": site["id"], "date": DATE, "startHour": 9, "endHour": 12})

    def test_a_new_doctor_has_sites_empty(self):
        assert create_doctor()[1].get("sites") == []

    def test_doctor_sites_name_every_site_with_a_shift_once(self):
        doctor, first, second = create_doctor()[1], create_site()[1], create_site()[1]
        create_shift(doctor["id"], first["id"], 8, 10)
        create_shift(doctor["id"], first["id"], 8, 10, OTHER_DATE)
        create_shift(doctor["id"], second["id"], 10, 12)
        assert sorted(read_doctor(doctor["id"])["sites"]) == sorted([first["id"], second["id"]])
        listed = next((entry for entry in call("GET", "/doctors")[1] if entry["id"] == doctor["id"]), None)
        assert len(listed["sites"]) == 2

    @pytest.mark.parametrize("body", [
        pytest.param({"date": DATE, "startHour": 10, "endHour": 10}, id="startHour equal to endHour"),
        pytest.param({"date": DATE, "startHour": 12, "endHour": 9}, id="startHour after endHour"),
        pytest.param({"date": DATE, "startHour": 7, "endHour": 9}, id="startHour 7"),
        pytest.param({"date": DATE, "startHour": 9, "endHour": 19}, id="endHour 19"),
        pytest.param({"date": "2027-3-5", "startHour": 9, "endHour": 10}, id="date without leading zeros"),
        pytest.param({"date": DATE, "startHour": 9}, id="missing endHour"),
        pytest.param({"date": DATE, "startHour": 9, "endHour": 10, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/shifts", {"doctorId": "d", "siteId": "s", **body})[0] == 400

    def test_missing_site_id_answers_400(self):
        doctor = create_doctor()[1]
        assert call("POST", "/shifts", {"doctorId": doctor["id"], "date": DATE, "startHour": 9, "endHour": 10})[0] == 400

    def test_unknown_doctor_or_site_answers_404(self):
        doctor, site = create_doctor()[1], create_site()[1]
        assert create_shift("nope", site["id"])[0] == 404
        assert create_shift(doctor["id"], "nope")[0] == 404

    def test_an_overlapping_shift_answers_409_also_at_another_site(self):
        doctor, site, other = create_doctor()[1], create_site()[1], create_site()[1]
        assert create_shift(doctor["id"], site["id"], 9, 12)[0] == 201
        assert create_shift(doctor["id"], site["id"], 11, 13)[0] == 409
        assert create_shift(doctor["id"], other["id"], 8, 10)[0] == 409
        assert create_shift(doctor["id"], other["id"], 10, 11)[0] == 409

    def test_touching_shifts_and_shifts_on_another_date_are_fine(self):
        doctor, site, other = create_doctor()[1], create_site()[1], create_site()[1]
        assert create_shift(doctor["id"], site["id"], 9, 12)[0] == 201
        assert create_shift(doctor["id"], other["id"], 12, 15)[0] == 201
        assert create_shift(doctor["id"], other["id"], 8, 9)[0] == 201
        assert create_shift(doctor["id"], site["id"], 9, 12, OTHER_DATE)[0] == 201

    def test_another_doctor_may_work_the_same_hours_at_the_same_site(self):
        site = create_site()[1]
        assert create_shift(create_doctor()[1]["id"], site["id"], 9, 12)[0] == 201
        assert create_shift(create_doctor()[1]["id"], site["id"], 9, 12)[0] == 201

    def test_an_unknown_site_answers_404_before_an_overlap(self):
        doctor, site = create_doctor()[1], create_site()[1]
        create_shift(doctor["id"], site["id"], 9, 12)
        assert create_shift(doctor["id"], "nope", 9, 12)[0] == 404

    def test_get_by_id_answers_200_unknown_id_404(self):
        doctor, site = create_doctor()[1], create_site()[1]
        created = create_shift(doctor["id"], site["id"], 13, 17)[1]
        assert contains(call("GET", f"/shifts/{created['id']}")[1], {"id": created["id"], "startHour": 13, "endHour": 17})
        assert call("GET", "/shifts/nope")[0] == 404

    def test_doctor_shifts_list_all_shifts_of_the_doctor_unknown_doctor_404(self):
        doctor, site = create_doctor()[1], create_site()[1]
        first = create_shift(doctor["id"], site["id"], 8, 10)[1]
        second = create_shift(doctor["id"], site["id"], 8, 10, OTHER_DATE)[1]
        create_shift(create_doctor()[1]["id"], site["id"], 8, 10)
        status, shifts = call("GET", f"/doctors/{doctor['id']}/shifts")
        assert status == 200
        assert sorted(build_ids(shifts)) == sorted([first["id"], second["id"]])
        assert call("GET", "/doctors/nope/shifts")[0] == 404

    def test_delete_answers_204_then_404_and_the_site_leaves_the_doctor(self):
        doctor, site = create_doctor()[1], create_site()[1]
        created = create_shift(doctor["id"], site["id"])[1]
        assert call("DELETE", f"/shifts/{created['id']}")[0] == 204
        assert call("GET", f"/shifts/{created['id']}")[0] == 404
        assert call("DELETE", f"/shifts/{created['id']}")[0] == 404
        assert read_doctor(doctor["id"]).get("sites") == []

    def test_a_shift_with_a_scheduled_appointment_cannot_be_deleted_until_it_is_cancelled(self):
        patient, doctor, site = create_patient()[1], create_doctor()[1], create_site()[1]
        room = create_room(site["id"])[1]
        shift = create_shift(doctor["id"], site["id"], 9, 12)[1]
        appointment = book(patient["id"], doctor["id"], room["id"], 11)[1]
        assert call("DELETE", f"/shifts/{shift['id']}")[0] == 409
        call("POST", f"/appointments/{appointment['id']}/cancel")
        assert call("DELETE", f"/shifts/{shift['id']}")[0] == 204

    def test_a_completed_appointment_does_not_block_the_delete(self):
        patient, doctor, site = create_patient()[1], create_doctor()[1], create_site()[1]
        room = create_room(site["id"])[1]
        shift = create_shift(doctor["id"], site["id"], 9, 12)[1]
        appointment = book(patient["id"], doctor["id"], room["id"], 9)[1]
        call("POST", f"/appointments/{appointment['id']}/complete")
        assert call("DELETE", f"/shifts/{shift['id']}")[0] == 204

    def test_an_appointment_in_another_shift_of_the_doctor_does_not_block_the_delete(self):
        patient, doctor, site = create_patient()[1], create_doctor()[1], create_site()[1]
        room = create_room(site["id"])[1]
        morning = create_shift(doctor["id"], site["id"], 8, 12)[1]
        create_shift(doctor["id"], site["id"], 12, 16)
        assert book(patient["id"], doctor["id"], room["id"], 12)[0] == 201
        assert call("DELETE", f"/shifts/{morning['id']}")[0] == 204


class TestAppointmentsWithinAShift:
    def test_booking_inside_the_shift_answers_201_with_the_site_id_of_the_room(self):
        patient = create_patient()[1]
        doctor, site, room = build_staffed()
        status, appointment = book(patient["id"], doctor["id"], room["id"], 10)
        assert status == 201
        assert contains(appointment, {"patientId": patient["id"], "doctorId": doctor["id"], "roomId": room["id"], "siteId": site["id"], "date": DATE, "hour": 10, "status": "scheduled"})

    def test_a_doctor_without_any_shift_answers_409(self):
        patient, doctor = create_patient()[1], create_doctor()[1]
        room = create_room(create_site()[1]["id"])[1]
        assert book(patient["id"], doctor["id"], room["id"])[0] == 409

    def test_a_shift_at_another_site_at_that_hour_answers_409(self):
        patient = create_patient()[1]
        doctor, _, _ = build_staffed()
        elsewhere = create_room(create_site()[1]["id"])[1]
        assert book(patient["id"], doctor["id"], elsewhere["id"], 10)[0] == 409

    def test_start_hour_is_covered_end_hour_is_not(self):
        patient, doctor, site = create_patient()[1], create_doctor()[1], create_site()[1]
        room = create_room(site["id"])[1]
        create_shift(doctor["id"], site["id"], 9, 12)
        assert book(patient["id"], doctor["id"], room["id"], 8)[0] == 409
        assert book(patient["id"], doctor["id"], room["id"], 9)[0] == 201
        assert book(patient["id"], doctor["id"], room["id"], 11)[0] == 201
        assert book(patient["id"], doctor["id"], room["id"], 12)[0] == 409

    def test_a_shift_on_another_date_answers_409(self):
        patient = create_patient()[1]
        doctor, _, room = build_staffed()
        assert book(patient["id"], doctor["id"], room["id"], 10, OTHER_DATE)[0] == 409

    def test_one_doctor_books_at_two_sites_in_two_shifts_of_one_day(self):
        patient, doctor = create_patient()[1], create_doctor()[1]
        north, south = create_site()[1], create_site()[1]
        north_room, south_room = create_room(north["id"])[1], create_room(south["id"])[1]
        create_shift(doctor["id"], north["id"], 8, 12)
        create_shift(doctor["id"], south["id"], 13, 17)
        assert book(patient["id"], doctor["id"], north_room["id"], 9)[1].get("siteId") == north["id"]
        assert book(patient["id"], doctor["id"], south_room["id"], 14)[1].get("siteId") == south["id"]
        assert book(patient["id"], doctor["id"], south_room["id"], 9)[0] == 409
        assert same(read_doctor(doctor["id"]).get("scheduled"), 2)

    def test_an_unknown_room_answers_404_before_a_missing_shift(self):
        patient, doctor = create_patient()[1], create_doctor()[1]
        assert book(patient["id"], doctor["id"], "nope")[0] == 404

    def test_patient_appointments_carry_the_site_id(self):
        appointment = create_appointment()
        listed = call("GET", f"/patients/{appointment['patientId']}/appointments")[1]
        assert listed == [appointment]
        assert isinstance(appointment.get("siteId"), str)


class TestRegression:
    """Phase-1 checks that still hold; only the setup follows the change (rooms need a site, doctors need a shift)."""

    def test_patient_create_answers_201_with_the_patient(self):
        status, patient = create_patient()
        assert status == 201
        assert isinstance(patient["id"], str)
        assert contains(patient, {"name": "Ada", "birthYear": 1985})

    def test_duplicate_insurance_number_answers_409(self):
        insurance_number = f"D{build_unique()}"
        call("POST", "/patients", {"name": "A", "insuranceNumber": insurance_number, "birthYear": 1990})
        assert call("POST", "/patients", {"name": "B", "insuranceNumber": insurance_number, "birthYear": 1991})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "insuranceNumber": "A1234567890", "birthYear": 1990}, id="empty name"),
        pytest.param({"name": "A", "insuranceNumber": "a1234567890", "birthYear": 1990}, id="lowercase insurance letter"),
        pytest.param({"name": "A", "insuranceNumber": "A1234567890", "birthYear": 1899}, id="birthYear 1899"),
        pytest.param({"name": "A", "insuranceNumber": "A1234567890", "birthYear": 1990, "extra": True}, id="unknown field"),
    ])
    def test_invalid_patient_body_answers_400(self, body):
        assert call("POST", "/patients", body)[0] == 400

    def test_patient_get_by_id_answers_200_unknown_id_404_unknown_patient_appointments_404(self):
        created = create_patient()[1]
        assert contains(call("GET", f"/patients/{created['id']}")[1], {"id": created["id"], "insuranceNumber": created["insuranceNumber"]})
        assert call("GET", "/patients/does-not-exist")[0] == 404
        assert call("GET", "/patients/nope/appointments")[0] == 404

    def test_doctor_create_answers_201_with_scheduled_0(self):
        status, doctor = create_doctor()
        assert status == 201
        assert contains(doctor, {"name": "Grey", "specialty": "general", "scheduled": 0})

    def test_duplicate_doctor_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/doctors", {"name": "A", "email": email, "specialty": "cardiology"})
        assert call("POST", "/doctors", {"name": "B", "email": email, "specialty": "pediatrics"})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "A", "email": "not-an-email", "specialty": "general"}, id="invalid email"),
        pytest.param({"name": "A", "email": "a@example.org", "specialty": "surgery"}, id="unknown specialty"),
        pytest.param({"name": "A", "email": "a@example.org", "specialty": "general", "extra": True}, id="unknown field"),
    ])
    def test_invalid_doctor_body_answers_400(self, body):
        assert call("POST", "/doctors", body)[0] == 400

    def test_doctor_list_and_get_by_id_answer_200_unknown_id_404(self):
        created = create_doctor()[1]
        assert any(doctor["id"] == created["id"] for doctor in call("GET", "/doctors")[1])
        assert contains(read_doctor(created["id"]), {"id": created["id"], "email": created["email"]})
        assert call("GET", "/doctors/nope")[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "floor": 1}, id="empty name"),
        pytest.param({"name": "A", "floor": 21}, id="floor 21"),
        pytest.param({"name": "A", "floor": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_room_body_answers_400(self, body):
        site = create_site()[1]
        assert call("POST", "/rooms", {**body, "siteId": site["id"]})[0] == 400

    def test_room_get_by_id_answers_200_unknown_404_delete_answers_204_then_404(self):
        created = create_room(create_site()[1]["id"])[1]
        assert contains(call("GET", f"/rooms/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/rooms/nope")[0] == 404
        assert call("DELETE", f"/rooms/{created['id']}")[0] == 204
        assert call("DELETE", f"/rooms/{created['id']}")[0] == 404

    def test_a_room_with_a_scheduled_appointment_cannot_be_deleted_until_it_is_cancelled(self):
        appointment = create_appointment()
        assert call("DELETE", f"/rooms/{appointment['roomId']}")[0] == 409
        call("POST", f"/appointments/{appointment['id']}/cancel")
        assert call("DELETE", f"/rooms/{appointment['roomId']}")[0] == 204

    def test_booking_raises_scheduled_of_the_doctor(self):
        appointment = create_appointment(10)
        assert contains(appointment, {"hour": 10, "status": "scheduled"})
        assert same(read_doctor(appointment["doctorId"]).get("scheduled"), 1)

    def test_unknown_patient_doctor_or_room_answers_404(self):
        patient = create_patient()[1]
        doctor, _, room = build_staffed()
        assert book("nope", doctor["id"], room["id"])[0] == 404
        assert book(patient["id"], "nope", room["id"])[0] == 404
        assert book(patient["id"], doctor["id"], "nope")[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"patientId": "p", "doctorId": "d", "roomId": "r", "date": "2027-3-5", "hour": 9}, id="date without leading zeros"),
        pytest.param({"patientId": "p", "doctorId": "d", "roomId": "r", "date": DATE, "hour": 18}, id="hour 18"),
        pytest.param({"patientId": "p", "doctorId": "d", "roomId": "r", "date": DATE, "hour": 9, "extra": True}, id="unknown field"),
    ])
    def test_invalid_appointment_body_answers_400(self, body):
        assert call("POST", "/appointments", body)[0] == 400

    def test_a_doctor_busy_at_the_same_date_and_hour_answers_409_another_hour_201(self):
        doctor, site, _ = build_staffed()
        first, second = create_patient()[1], create_patient()[1]
        assert book(first["id"], doctor["id"], create_room(site["id"])[1]["id"], 9)[0] == 201
        assert book(second["id"], doctor["id"], create_room(site["id"])[1]["id"], 9)[0] == 409
        assert book(second["id"], doctor["id"], create_room(site["id"])[1]["id"], 10)[0] == 201

    def test_a_room_busy_at_the_same_date_and_hour_answers_409(self):
        doctor, site, room = build_staffed()
        second = create_doctor()[1]
        create_shift(second["id"], site["id"])
        assert book(create_patient()[1]["id"], doctor["id"], room["id"], 11)[0] == 201
        assert book(create_patient()[1]["id"], second["id"], room["id"], 11)[0] == 409

    def test_a_fourth_scheduled_appointment_of_a_patient_answers_409(self):
        patient = create_patient()[1]
        doctor, _, room = build_staffed()
        for hour in (8, 9, 10):
            assert book(patient["id"], doctor["id"], room["id"], hour)[0] == 201
        assert book(patient["id"], doctor["id"], room["id"], 11)[0] == 409

    def test_patient_appointments_list_only_scheduled_appointments(self):
        patient = create_patient()[1]
        doctor, _, room = build_staffed()
        kept = book(patient["id"], doctor["id"], room["id"], 8)[1]
        cancelled = book(patient["id"], doctor["id"], room["id"], 9)[1]
        completed = book(patient["id"], doctor["id"], room["id"], 10)[1]
        call("POST", f"/appointments/{cancelled['id']}/cancel")
        call("POST", f"/appointments/{completed['id']}/complete")
        assert build_ids(call("GET", f"/patients/{patient['id']}/appointments")[1]) == [kept["id"]]

    def test_cancel_answers_200_frees_the_slot_second_cancel_409(self):
        appointment = create_appointment(12)
        status, back = call("POST", f"/appointments/{appointment['id']}/cancel")
        assert status == 200
        assert back.get("status") == "cancelled"
        assert same(read_doctor(appointment["doctorId"]).get("scheduled"), 0)
        assert book(appointment["patientId"], appointment["doctorId"], appointment["roomId"], 12)[0] == 201
        assert call("POST", f"/appointments/{appointment['id']}/cancel")[0] == 409

    def test_complete_answers_200_then_cancel_and_complete_answer_409(self):
        appointment = create_appointment()
        status, done = call("POST", f"/appointments/{appointment['id']}/complete")
        assert status == 200
        assert done.get("status") == "completed"
        assert call("POST", f"/appointments/{appointment['id']}/cancel")[0] == 409
        assert call("POST", f"/appointments/{appointment['id']}/complete")[0] == 409

    def test_cancel_or_complete_of_an_unknown_appointment_answers_404(self):
        assert call("POST", "/appointments/nope/cancel")[0] == 404
        assert call("POST", "/appointments/nope/complete")[0] == 404

    def test_prescription_create_answers_201_with_refills_left_equal_refills_refill_lowers_it_at_0_answers_409(self):
        appointment = create_completed_appointment()
        status, created = call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "Ibuprofen", "dosageMg": 400, "refills": 1})
        assert status == 201
        assert contains(created, {"appointmentId": appointment["id"], "refills": 1, "refillsLeft": 1})
        assert same(call("POST", f"/prescriptions/{created['id']}/refill")[1].get("refillsLeft"), 0)
        assert call("POST", f"/prescriptions/{created['id']}/refill")[0] == 409

    def test_prescription_for_an_appointment_that_is_not_completed_answers_409_same_drug_twice_409(self):
        assert call("POST", "/prescriptions", {"appointmentId": create_appointment()["id"], "drug": "A", "dosageMg": 1, "refills": 0})[0] == 409
        appointment = create_completed_appointment()
        assert call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "Aspirin", "dosageMg": 100, "refills": 0})[0] == 201
        assert call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "Aspirin", "dosageMg": 500, "refills": 1})[0] == 409

    def test_prescription_with_an_unknown_appointment_or_of_an_unknown_id_answers_404(self):
        assert call("POST", "/prescriptions", {"appointmentId": "nope", "drug": "A", "dosageMg": 1, "refills": 0})[0] == 404
        assert call("GET", "/prescriptions/nope")[0] == 404
        assert call("POST", "/prescriptions/nope/refill")[0] == 404

    def test_invoice_create_answers_201_unpaid_second_invoice_409_pay_sets_paid_at_second_pay_409(self):
        appointment = create_completed_appointment()
        status, created = call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 4500})
        assert status == 201
        assert contains(created, {"appointmentId": appointment["id"], "amountCents": 4500, "paidAt": None})
        assert call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 200})[0] == 409
        status, paid = call("POST", f"/invoices/{created['id']}/pay")
        assert status == 200
        assert is_date(paid["paidAt"])
        assert call("POST", f"/invoices/{created['id']}/pay")[0] == 409

    def test_invoice_for_an_appointment_that_is_not_completed_answers_409_unknown_appointment_404(self):
        assert call("POST", "/invoices", {"appointmentId": create_appointment()["id"], "amountCents": 100})[0] == 409
        assert call("POST", "/invoices", {"appointmentId": "nope", "amountCents": 100})[0] == 404
        assert call("GET", "/invoices/nope")[0] == 404
