"""Black-box acceptance check of task/CHANGE-2.md, with the rules of TASK.md and CHANGE.md that stay. The agent never sees this file."""

import os

os.environ.setdefault("ERP_LEVEL", "3")
# The star brings the shared tests and those of the first change in; pytest collects them here.
from test_change import *


def sent(date: str = "2027-05-03", **over) -> dict:
    """A shipment on a date, with the new fields given."""
    row, place = stocked_order(quantity=1)
    act(f"/sales-orders/{row['id']}/confirm")
    return made("/shipments", {**shipment(row, place["id"], 1), "date": date, **over})


def owed(**over) -> dict:
    """An open invoice over 1000 without tax."""
    return new("invoices", orderId=shipped_order(quantity=1, price=1000, percent=0, **over)["id"])


class TestDelivery:
    def test_a_shipment_names_its_carrier(self):
        carrier = new("carriers")["id"]
        row = sent(carrierId=carrier, trackingCode="T-1")
        assert contains(row, {"carrierId": carrier, "trackingCode": "T-1", "deliveredOn": None}) and contains(sent(), {"carrierId": None, "trackingCode": None, "deliveredOn": None})
        sent(carrierId=new("carriers")["id"])
        assert build_ids(get(f"/shipments?carrierId={carrier}")["items"]) == [row["id"]] and code("DELETE", f"/carriers/{carrier}") == 409

    def test_carrier_and_tracking_code_are_checked(self):
        row, place = stocked_order(quantity=1)
        act(f"/sales-orders/{row['id']}/confirm")
        body = shipment(row, place["id"], 1)
        assert [code("POST", "/shipments", {**body, **more}) for more in ({"trackingCode": "T"}, {"carrierId": NOPE}, {"carrierId": ""}, {"carrierId": None, "trackingCode": None})] == [400, 404, 400, 201]

    def test_deliver(self):
        row = sent()
        go = lambda body, which=row["id"]: call("POST", f"/shipments/{which}/deliver", body)
        assert [go({})[0], go({"date": "2027-02-30"})[0], go({"date": "2027-05-04"}, NOPE)[0], go({"date": "2027-05-02"})[0]] == [400, 400, 404, 409]
        status, answer = go({"date": "2027-05-03"})
        assert status == 200 and answer == {**row, "deliveredOn": "2027-05-03"} == get(f"/shipments/{row['id']}") and go({"date": "2027-05-09"})[0] == 409

    def test_late_deliveries(self):
        slow, fast, first = new("carriers", name=u("Z"), maxDays=4)["id"], new("carriers", name=u("B"), maxDays=2), new("carriers", name=u("A"), maxDays=4)["id"]
        rows = [sent("1998-03-03", carrierId=slow), sent("1998-03-03", carrierId=first), sent("1998-03-03", carrierId=fast["id"]), sent("1998-03-04", carrierId=slow), sent("1998-03-01", carrierId=slow)]
        sent("1998-03-01")
        act(f"/shipments/{rows[4]['id']}/deliver", {"date": "1998-03-30"})
        found = get("/reports/late-deliveries?on=1998-03-08")
        assert [r["shipmentId"] for r in found] == [rows[2]["id"], rows[1]["id"], rows[0]["id"]] and found[0] == {"shipmentId": rows[2]["id"], "orderId": rows[2]["orderId"], "carrier": fast["name"], "dueOn": "1998-03-05"}
        assert get("/reports/late-deliveries?on=1998-03-05") == [] and code("GET", "/reports/late-deliveries") == 400


class TestSupplierInvoices:
    def test_billed_up_to_the_total(self):
        order_row = ordered_purchase()
        first = new("supplier-invoices", purchaseOrderId=order_row["id"], amount=order_row["total"] - 1)
        assert order_row["billed"] == 0 and contains(first, {"supplierId": order_row["supplierId"], "status": "open", "paidOn": None}) and get(f"/purchase-orders/{order_row['id']}")["billed"] == order_row["total"] - 1
        again = lambda amount: code("POST", "/supplier-invoices", BODIES["supplier-invoices"](purchaseOrderId=order_row["id"], amount=amount))
        assert [again(2), again(1), again(1)] == [409, 201, 409]
        assert code("DELETE", f"/supplier-invoices/{first['id']}") == 204 and get(f"/purchase-orders/{order_row['id']}")["billed"] == 1 and code("POST", f"/purchase-orders/{order_row['id']}/cancel") == 409

    def test_only_for_an_ordered_or_received_purchase_order(self):
        draft = new("purchase-orders")
        assert code("POST", "/supplier-invoices", BODIES["supplier-invoices"](purchaseOrderId=draft["id"])) == 409
        row = ordered_purchase()
        act(f"/purchase-orders/{row['id']}/receipts", receipt(row, new("bins", warehouseId=row["warehouseId"])["id"], row["lines"][0]["quantity"]))
        assert get(f"/purchase-orders/{row['id']}")["status"] == "received" and code("POST", "/supplier-invoices", BODIES["supplier-invoices"](purchaseOrderId=row["id"])) == 201

    def test_the_number_is_unique_within_the_supplier(self):
        seller = new("suppliers")["id"]
        one, two = ordered_purchase(supplierId=seller)["id"], ordered_purchase(supplierId=seller)["id"]
        number = new("supplier-invoices", purchaseOrderId=one)["number"]
        assert code("POST", "/supplier-invoices", BODIES["supplier-invoices"](purchaseOrderId=two, number=number)) == 409 and new("supplier-invoices", number=number)["number"] == number

    def test_pay(self):
        row = new("supplier-invoices")
        go = lambda body, which=row["id"]: call("POST", f"/supplier-invoices/{which}/pay", body)
        assert go({})[0] == 400 and go({"date": "2027-05-20"}, NOPE)[0] == 404 and go({"date": "2027-05-20"})[1] == {**row, "status": "paid", "paidOn": "2027-05-20"} and go({"date": "2027-05-21"})[0] == 409
        assert code("DELETE", f"/supplier-invoices/{row['id']}") == 409
        ask = lambda status: build_ids(get(f"/supplier-invoices?purchaseOrderId={row['purchaseOrderId']}&status={status}")["items"])
        assert ask("paid") == [row["id"]] and ask("open") == [] and code("GET", "/supplier-invoices?status=x") == 400

    def test_payables(self):
        before = get("/reports/payables?on=2027-06-01")
        late, early = new("suppliers", name=u("Zz"))["id"], new("suppliers", name=u("Aa"))
        order_row = ordered_purchase(supplierId=late)["id"]
        bill = lambda **o: new("supplier-invoices", **o)["id"]
        bill(purchaseOrderId=order_row, amount=100, dueDate="2027-05-31"), bill(purchaseOrderId=order_row, amount=20, dueDate="2027-06-01")
        act(f"/supplier-invoices/{bill(purchaseOrderId=order_row, amount=3, dueDate='2027-05-11')}/pay", {"date": "2027-05-11"})
        bill(purchaseOrderId=ordered_purchase(supplierId=early["id"])["id"], amount=7, dueDate="2027-07-01")
        after = get("/reports/payables?on=2027-06-01")
        own = [s for s in after["suppliers"] if s["supplierId"] in (late, early["id"])]
        assert own[0] == {"supplierId": early["id"], "name": early["name"], "open": 7, "overdue": 0} and contains(own[1], {"supplierId": late, "open": 120, "overdue": 100})
        assert (after["open"] - before["open"], after["overdue"] - before["overdue"]) == (127, 100) and code("GET", "/reports/payables") == 400


class TestPaymentTerms:
    def test_due_date_by_the_terms_of_the_customer(self):
        buyer = new("customers", paymentDays=10)["id"]
        body = {"orderId": shipped_order(customerId=buyer)["id"], "date": "2027-06-25"}
        assert made("/invoices", body)["dueDate"] == "2027-07-05" and made("/invoices", {**body, "orderId": shipped_order()["id"]})["dueDate"] == "2027-07-25"
        assert made("/invoices", {**body, "orderId": shipped_order(customerId=buyer)["id"], "dueDate": "2027-06-26"})["dueDate"] == "2027-06-26"

    def test_a_converted_lead_has_30_days(self):
        row = new("leads")["id"]
        act(f"/leads/{row}/qualify")
        assert get(f"/customers/{act(f'/leads/{row}/convert', {'creditLimit': 5})['customerId']}")["paymentDays"] == 30

    def test_statement(self):
        first = owed()
        buyer = first["customerId"]
        second = new("invoices", orderId=shipped_order(quantity=1, price=300, percent=0, customerId=buyer)["id"], date="2027-06-30", dueDate="2027-07-30")
        reminders = [made(f"/invoices/{first['id']}/reminders", {"date": day}) for day in ("2027-06-20", "2027-06-30")]
        late, early = new("payments", invoiceId=first["id"], amount=50, date="2027-07-01"), new("payments", invoiceId=first["id"], amount=200, date="2027-06-30")
        new("credit-notes", invoiceId=first["id"], amount=10)
        owed()
        assert reminders[0]["fee"] == 0 and get(f"/customers/{buyer}/statement?from=2027-06-02&to=2027-06-30") == {
            "opening": 1000,
            "entries": [{"kind": "invoice", "id": second["id"], "date": "2027-06-30", "amount": 300}, {"kind": "reminder", "id": reminders[1]["id"], "date": "2027-06-30", "amount": 500}, {"kind": "payment", "id": early["id"], "date": "2027-06-30", "amount": -200}],
            "closing": 1600,
        }
        assert contains(get(f"/customers/{buyer}/statement?from=2027-07-01&to=2027-07-01"), {"opening": 1600, "entries": [{"id": late["id"]}], "closing": 1550})

    def test_statement_checks_its_query(self):
        buyer = new("customers")["id"]
        ask = lambda query, who=buyer: code("GET", f"/customers/{who}/statement?{query}")
        assert [ask("from=2027-01-01"), ask("to=2027-01-01"), ask("from=2027-01-02&to=2027-01-01"), ask("from=2027-02-30&to=2027-03-01"), ask("from=2027-01-01&to=2027-01-01", NOPE)] == [400, 400, 400, 400, 404]
        assert get(f"/customers/{buyer}/statement?from=2027-01-01&to=2027-01-01") == {"opening": 0, "entries": [], "closing": 0}


class TestWaitingTickets:
    def test_wait_and_resume(self):
        row = new("support-tickets")
        go = lambda verb, body=None: call("POST", f"/support-tickets/{row['id']}/{verb}", body)
        worker = {"employeeId": new("employees")["id"]}
        assert row["waitingUntil"] is None and go("wait", {"until": "2027-03-09"})[0] == 409 and go("resume")[0] == 409 and go("assign", worker)[0] == 200
        assert go("wait", {})[0] == 400 and contains(go("wait", {"until": "2027-03-09"})[1], {"status": "waiting", "waitingUntil": "2027-03-09"})
        assert [go("wait", {"until": "2027-03-09"})[0], go("assign", worker)[0], go("resolve")[0]] == [409, 409, 409]
        assert build_ids(get(f"/support-tickets?customerId={row['customerId']}&status=waiting")["items"]) == [row["id"]]
        assert contains(go("resume")[1], {"status": "in_progress", "waitingUntil": None}) and go("resolve")[0] == 200
        assert code("POST", f"/support-tickets/{NOPE}/wait", {"until": "2027-03-09"}) == 404 and code("POST", f"/support-tickets/{NOPE}/resume") == 404

    def test_a_comment_of_the_customer_resumes_the_ticket(self):
        row, worker = new("support-tickets")["id"], new("employees")["id"]
        act(f"/support-tickets/{row}/assign", {"employeeId": worker}), act(f"/support-tickets/{row}/wait", {"until": "2027-03-09"})
        made(f"/support-tickets/{row}/comments", {"employeeId": worker, "text": "Any news?"})
        assert get(f"/support-tickets/{row}")["status"] == "waiting"
        made(f"/support-tickets/{row}/comments", {"employeeId": None, "text": "Yes"})
        assert contains(get(f"/support-tickets/{row}"), {"status": "in_progress", "waitingUntil": None})
