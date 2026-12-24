"""Black-box acceptance check of task/TASK.md against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import build_unique, call, is_date, same, contains, build_ids


DATE = "2027-03-05"


def create_patient() -> tuple[int, object]:
    return call("POST", "/patients", {"name": "Ada", "insuranceNumber": f"P{build_unique()}", "birthYear": 1985})


def create_doctor() -> tuple[int, object]:
    return call("POST", "/doctors", {"name": "Grey", "email": f"grey{build_unique()}@example.org", "specialty": "general"})


def create_room() -> tuple[int, object]:
    return call("POST", "/rooms", {"name": f"Room {build_unique()}", "floor": 1})


def book(patient_id: str, doctor_id: str, room_id: str, hour: int = 9) -> tuple[int, object]:
    return call("POST", "/appointments", {"patientId": patient_id, "doctorId": doctor_id, "roomId": room_id, "date": DATE, "hour": hour})


def create_appointment(hour: int = 9):
    """A scheduled appointment with a fresh patient, doctor and room."""
    patient, doctor, room = create_patient()[1], create_doctor()[1], create_room()[1]
    return book(patient["id"], doctor["id"], room["id"], hour)[1]


def create_completed_appointment():
    """A completed appointment with a fresh patient, doctor and room."""
    appointment = create_appointment()
    return call("POST", f"/appointments/{appointment['id']}/complete")[1]


class TestPatients:
    def test_create_answers_201_with_the_patient(self):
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
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/patients", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_patient()[1]
        assert contains(call("GET", f"/patients/{created['id']}")[1], {"id": created["id"], "insuranceNumber": created["insuranceNumber"]})
        assert call("GET", "/patients/does-not-exist")[0] == 404

    def test_appointments_of_an_unknown_patient_answer_404(self):
        assert call("GET", "/patients/nope/appointments")[0] == 404


class TestDoctors:
    def test_create_answers_201_with_the_doctor_and_scheduled_0(self):
        status, doctor = create_doctor()
        assert status == 201
        assert isinstance(doctor["id"], str)
        assert contains(doctor, {"name": "Grey", "specialty": "general", "scheduled": 0})

    def test_duplicate_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/doctors", {"name": "A", "email": email, "specialty": "cardiology"})
        assert call("POST", "/doctors", {"name": "B", "email": email, "specialty": "pediatrics"})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "A", "email": "not-an-email", "specialty": "general"}, id="invalid email"),
        pytest.param({"name": "A", "email": "a@example.org", "specialty": "surgery"}, id="unknown specialty"),
        pytest.param({"name": "A", "email": "a@example.org", "specialty": "general", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/doctors", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_doctor(self):
        created = create_doctor()[1]
        status, doctors = call("GET", "/doctors")
        assert status == 200
        assert isinstance(doctors, list)
        assert any(doctor["id"] == created["id"] for doctor in doctors)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_doctor()[1]
        assert contains(call("GET", f"/doctors/{created['id']}")[1], {"id": created["id"], "email": created["email"]})
        assert call("GET", "/doctors/nope")[0] == 404


class TestRooms:
    def test_create_answers_201_with_id_name_floor(self):
        status, room = create_room()
        assert status == 201
        assert isinstance(room["id"], str)
        assert same(room.get("floor"), 1)

    def test_duplicate_name_answers_409(self):
        name = f"Dup {build_unique()}"
        call("POST", "/rooms", {"name": name, "floor": 0})
        assert call("POST", "/rooms", {"name": name, "floor": 2})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "floor": 1}, id="empty name"),
        pytest.param({"name": "A", "floor": 21}, id="floor 21"),
        pytest.param({"name": "A", "floor": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/rooms", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_room()[1]
        assert contains(call("GET", f"/rooms/{created['id']}")[1], {"id": created["id"], "name": created["name"]})
        assert call("GET", "/rooms/nope")[0] == 404

    def test_delete_answers_204_then_404(self):
        created = create_room()[1]
        assert call("DELETE", f"/rooms/{created['id']}")[0] == 204
        assert call("GET", f"/rooms/{created['id']}")[0] == 404
        assert call("DELETE", f"/rooms/{created['id']}")[0] == 404

    def test_a_room_with_a_scheduled_appointment_cannot_be_deleted_until_it_is_cancelled(self):
        appointment = create_appointment()
        assert call("DELETE", f"/rooms/{appointment['roomId']}")[0] == 409
        call("POST", f"/appointments/{appointment['id']}/cancel")
        assert call("DELETE", f"/rooms/{appointment['roomId']}")[0] == 204


class TestAppointments:
    def test_create_answers_201_with_a_scheduled_appointment_and_raises_scheduled_of_the_doctor(self):
        patient, doctor, room = create_patient()[1], create_doctor()[1], create_room()[1]
        status, appointment = book(patient["id"], doctor["id"], room["id"], 10)
        assert status == 201
        assert isinstance(appointment["id"], str)
        assert contains(appointment, {"patientId": patient["id"], "doctorId": doctor["id"], "roomId": room["id"], "date": DATE, "hour": 10, "status": "scheduled"})
        assert same(call("GET", f"/doctors/{doctor['id']}")[1].get("scheduled"), 1)

    def test_unknown_patient_doctor_or_room_answers_404(self):
        patient, doctor, room = create_patient()[1], create_doctor()[1], create_room()[1]
        assert book("nope", doctor["id"], room["id"])[0] == 404
        assert book(patient["id"], "nope", room["id"])[0] == 404
        assert book(patient["id"], doctor["id"], "nope")[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"patientId": "p", "doctorId": "d", "roomId": "r", "date": "2027-3-5", "hour": 9}, id="date without leading zeros"),
        pytest.param({"patientId": "p", "doctorId": "d", "roomId": "r", "date": DATE, "hour": 18}, id="hour 18"),
        pytest.param({"patientId": "p", "doctorId": "d", "roomId": "r", "date": DATE, "hour": 9, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/appointments", body)[0] == 400

    def test_a_doctor_busy_at_the_same_date_and_hour_answers_409_another_hour_201(self):
        doctor = create_doctor()[1]
        first, second = create_patient()[1], create_patient()[1]
        assert book(first["id"], doctor["id"], create_room()[1]["id"], 9)[0] == 201
        assert book(second["id"], doctor["id"], create_room()[1]["id"], 9)[0] == 409
        assert book(second["id"], doctor["id"], create_room()[1]["id"], 10)[0] == 201

    def test_a_room_busy_at_the_same_date_and_hour_answers_409(self):
        room = create_room()[1]
        assert book(create_patient()[1]["id"], create_doctor()[1]["id"], room["id"], 11)[0] == 201
        assert book(create_patient()[1]["id"], create_doctor()[1]["id"], room["id"], 11)[0] == 409

    def test_a_fourth_scheduled_appointment_of_a_patient_answers_409(self):
        patient, doctor, room = create_patient()[1], create_doctor()[1], create_room()[1]
        for hour in (8, 9, 10):
            assert book(patient["id"], doctor["id"], room["id"], hour)[0] == 201
        assert book(patient["id"], doctor["id"], room["id"], 11)[0] == 409

    def test_patient_appointments_list_only_scheduled_appointments(self):
        patient, doctor, room = create_patient()[1], create_doctor()[1], create_room()[1]
        kept = book(patient["id"], doctor["id"], room["id"], 8)[1]
        cancelled = book(patient["id"], doctor["id"], room["id"], 9)[1]
        completed = book(patient["id"], doctor["id"], room["id"], 10)[1]
        call("POST", f"/appointments/{cancelled['id']}/cancel")
        call("POST", f"/appointments/{completed['id']}/complete")
        status, appointments = call("GET", f"/patients/{patient['id']}/appointments")
        assert status == 200
        assert build_ids(appointments) == [kept["id"]]

    def test_cancel_answers_200_frees_the_slot_second_cancel_409(self):
        appointment = create_appointment(12)
        status, back = call("POST", f"/appointments/{appointment['id']}/cancel")
        assert status == 200
        assert back.get("status") == "cancelled"
        assert same(call("GET", f"/doctors/{appointment['doctorId']}")[1].get("scheduled"), 0)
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


class TestPrescriptions:
    def test_create_answers_201_with_refills_left_equal_refills(self):
        appointment = create_completed_appointment()
        status, prescription = call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "Ibuprofen", "dosageMg": 400, "refills": 2})
        assert status == 201
        assert isinstance(prescription["id"], str)
        assert contains(prescription, {"appointmentId": appointment["id"], "drug": "Ibuprofen", "dosageMg": 400, "refills": 2, "refillsLeft": 2})

    def test_an_appointment_that_is_not_completed_answers_409(self):
        appointment = create_appointment()
        assert call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "A", "dosageMg": 1, "refills": 0})[0] == 409

    def test_unknown_appointment_answers_404(self):
        assert call("POST", "/prescriptions", {"appointmentId": "nope", "drug": "A", "dosageMg": 1, "refills": 0})[0] == 404

    def test_the_same_drug_twice_for_one_appointment_answers_409(self):
        appointment = create_completed_appointment()
        assert call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "Aspirin", "dosageMg": 100, "refills": 0})[0] == 201
        assert call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "Aspirin", "dosageMg": 500, "refills": 1})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"appointmentId": "a", "drug": "A", "dosageMg": 0, "refills": 0}, id="dosageMg 0"),
        pytest.param({"appointmentId": "a", "drug": "A", "dosageMg": 100, "refills": 6}, id="refills 6"),
        pytest.param({"appointmentId": "a", "drug": "A", "dosageMg": 100, "refills": 0, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/prescriptions", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        appointment = create_completed_appointment()
        created = call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "B", "dosageMg": 50, "refills": 1})[1]
        assert contains(call("GET", f"/prescriptions/{created['id']}")[1], {"id": created["id"], "drug": "B"})
        assert call("GET", "/prescriptions/nope")[0] == 404

    def test_refill_lowers_refills_left_at_0_answers_409(self):
        appointment = create_completed_appointment()
        created = call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "C", "dosageMg": 10, "refills": 1})[1]
        status, refilled = call("POST", f"/prescriptions/{created['id']}/refill")
        assert status == 200
        assert same(refilled.get("refillsLeft"), 0)
        assert call("POST", f"/prescriptions/{created['id']}/refill")[0] == 409

    def test_refill_of_an_unknown_prescription_answers_404(self):
        assert call("POST", "/prescriptions/nope/refill")[0] == 404


class TestInvoices:
    def test_create_answers_201_with_an_unpaid_invoice(self):
        appointment = create_completed_appointment()
        status, invoice = call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 4500})
        assert status == 201
        assert isinstance(invoice["id"], str)
        assert contains(invoice, {"appointmentId": appointment["id"], "amountCents": 4500, "paidAt": None})
        assert is_date(invoice["issuedAt"])

    def test_an_appointment_that_is_not_completed_answers_409(self):
        appointment = create_appointment()
        assert call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 100})[0] == 409

    def test_a_second_invoice_for_the_same_appointment_answers_409(self):
        appointment = create_completed_appointment()
        assert call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 100})[0] == 201
        assert call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 200})[0] == 409

    def test_unknown_appointment_answers_404(self):
        assert call("POST", "/invoices", {"appointmentId": "nope", "amountCents": 100})[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"appointmentId": "a", "amountCents": 0}, id="amountCents 0"),
        pytest.param({"appointmentId": "a", "amountCents": 100, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/invoices", body)[0] == 400

    def test_get_by_id_answers_200_unknown_id_404(self):
        appointment = create_completed_appointment()
        created = call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 300})[1]
        assert contains(call("GET", f"/invoices/{created['id']}")[1], {"id": created["id"], "amountCents": 300})
        assert call("GET", "/invoices/nope")[0] == 404

    def test_pay_answers_200_with_paid_at_second_pay_409(self):
        appointment = create_completed_appointment()
        created = call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 900})[1]
        status, paid = call("POST", f"/invoices/{created['id']}/pay")
        assert status == 200
        assert is_date(paid["paidAt"])
        assert call("POST", f"/invoices/{created['id']}/pay")[0] == 409

    def test_pay_of_an_unknown_invoice_answers_404(self):
        assert call("POST", "/invoices/nope/pay")[0] == 404


class TestOrderOfChecks:
    """TASK.md: body rules (400) before unknown ids (404) before conflicts (409)."""

    def test_a_broken_patient_body_with_a_taken_insurance_number_answers_400(self):
        taken = create_patient()[1]
        assert call("POST", "/patients", {"name": "B", "insuranceNumber": taken["insuranceNumber"], "birthYear": 1899})[0] == 400

    def test_a_broken_doctor_body_with_a_taken_email_answers_400(self):
        taken = create_doctor()[1]
        assert call("POST", "/doctors", {"name": "B", "email": taken["email"], "specialty": "surgery"})[0] == 400

    def test_a_broken_room_body_with_a_taken_name_answers_400(self):
        taken = create_room()[1]
        assert call("POST", "/rooms", {"name": taken["name"], "floor": 21})[0] == 400

    def test_a_broken_appointment_body_for_a_busy_doctor_answers_400(self):
        appointment = create_appointment(9)
        room = create_room()[1]
        body = {"patientId": appointment["patientId"], "doctorId": appointment["doctorId"], "roomId": room["id"], "date": DATE, "hour": 9, "extra": True}
        assert call("POST", "/appointments", body)[0] == 400

    def test_an_unknown_room_for_a_busy_doctor_answers_404(self):
        appointment = create_appointment(9)
        assert book(create_patient()[1]["id"], appointment["doctorId"], "nope", 9)[0] == 404

    def test_a_broken_prescription_or_invoice_body_for_an_appointment_that_is_not_completed_answers_400(self):
        appointment = create_appointment()
        assert call("POST", "/prescriptions", {"appointmentId": appointment["id"], "drug": "A", "dosageMg": 0, "refills": 0})[0] == 400
        assert call("POST", "/invoices", {"appointmentId": appointment["id"], "amountCents": 0})[0] == 400
