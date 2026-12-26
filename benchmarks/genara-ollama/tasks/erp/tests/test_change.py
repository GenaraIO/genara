"""Black-box acceptance check of task/CHANGE.md, with the rules of TASK.md that stay. The agent never sees this file."""

import os

os.environ.setdefault("ERP_LEVEL", "2")
# The star brings the shared tests in; pytest collects them here.
from erp_rules import *


def batch(product_id: str, **over) -> str:
    return new("batches", productId=product_id, **over)["id"]


def put_in(bin_id: str, product_id: str, batch_id: str, quantity: int) -> dict:
    return made("/stock-movements", {"binId": bin_id, "productId": product_id, "batchId": batch_id, "quantity": quantity, "reason": "found"})


class TestBatches:
    def test_stock_per_batch(self):
        place, item = new("bins"), new("products")["id"]
        late, early = batch(item, number="Z1"), batch(item, number="A1")
        row = put_in(place["id"], item, late, 5)
        put_in(place["id"], item, early, 3)
        assert row["batchId"] == late and get(f"/batches/{late}")["stock"] == 5
        assert get(f"/bins/{place['id']}/stock") == [{"productId": item, "batchId": early, "quantity": 3}, {"productId": item, "batchId": late, "quantity": 5}]
        assert get(f"/warehouses/{place['warehouseId']}/stock") == [{"productId": item, "quantity": 8, "reserved": 0, "available": 8}]
        assert code("POST", "/stock-movements", {"binId": place["id"], "productId": item, "batchId": early, "quantity": -4, "reason": "damage"}) == 409
        assert get(f"/stock-movements?batchId={early}")["total"] == 1 and code("DELETE", f"/batches/{early}") == 409

    def test_a_product_with_a_batch_stays(self):
        assert code("DELETE", f"/products/{new('batches')['productId']}") == 409

    def test_the_batch_is_required_known_and_of_the_product(self):
        place, item = new("bins")["id"], new("products")["id"]
        good, other = movement(place, item, 5), new("batches")["id"]
        made("/stock-movements", good)
        send = {"productId": item, "fromBinId": place, "toBinId": new("bins")["id"], "quantity": 1, **goods(item)}
        for path, body in (("/stock-movements", good), ("/transfers", send)):
            assert [code("POST", path, {k: v for k, v in body.items() if k != "batchId"}), code("POST", path, {**body, "batchId": NOPE}), code("POST", path, {**body, "batchId": other})] == [400, 404, 409], path

    def test_receipt_names_a_batch(self):
        row = ordered_purchase()
        place = new("bins", warehouseId=row["warehouseId"])["id"]
        body, path = receipt(row, place, 2), f"/purchase-orders/{row['id']}/receipts"
        assert code("POST", path, {k: v for k, v in body.items() if k != "batchId"}) == 400 and code("POST", path, {**body, "batchId": new("batches")["id"]}) == 409 and code("POST", path, {**body, "batchId": NOPE}) == 404
        act(path, body)
        assert get(f"/batches/{body['batchId']}")["stock"] == 2

    def test_stocktake_counts_per_batch(self):
        place, item = new("bins"), new("products")["id"]
        one, two = batch(item), batch(item)
        put_in(place["id"], item, one, 5), put_in(place["id"], item, two, 5)
        take = made("/stocktakes", {"warehouseId": place["warehouseId"]})["id"]
        put = lambda which, counted: call("PUT", f"/stocktakes/{take}/counts", {"binId": place["id"], "productId": item, "batchId": which, "counted": counted})
        put(one, 4)
        assert contains(put(two, 7)[1]["counts"], [{"batchId": one, "expected": 5, "difference": -1}, {"batchId": two, "expected": 5, "difference": 2}]) and put(new("batches")["id"], 1)[0] == 409
        empty = batch(item)
        put(empty, 0)
        assert code("DELETE", f"/batches/{empty}") == 409, "a count names it"
        act(f"/stocktakes/{take}/close")
        assert (get(f"/batches/{one}")["stock"], get(f"/batches/{two}")["stock"]) == (4, 7)

    def test_shipment_from_two_batches_of_one_bin(self):
        place, item = new("bins"), new("products")["id"]
        one, two = batch(item), batch(item)
        put_in(place["id"], item, one, 2), put_in(place["id"], item, two, 9)
        row = new("sales-orders", warehouseId=place["warehouseId"], lines=[{"productId": item, "quantity": 5}])
        act(f"/sales-orders/{row['id']}/confirm")
        entry = lambda which, quantity: {"orderLineId": row["lines"][0]["id"], "binId": place["id"], "batchId": which, "quantity": quantity}
        send = lambda *lines: call("POST", "/shipments", {"orderId": row["id"], "date": "2027-05-03", "lines": list(lines)})
        assert send(entry(one, 3))[0] == 409, "the batch has too little"
        assert send(entry(one, 1), entry(one, 1))[0] == 400 and send(entry(new("batches")["id"], 1))[0] == 409 and send(entry(NOPE, 1))[0] == 404
        status, sent = send(entry(one, 2), entry(two, 3))
        assert status == 201 and sent["date"] == "2027-05-03" and [l["batchId"] for l in sent["lines"]] == [one, two] and get(f"/sales-orders/{row['id']}")["status"] == "shipped"
        back = lambda which, quantity: code("POST", "/returns", {"shipmentId": sent["id"], "productId": item, "binId": place["id"], "batchId": which, "quantity": quantity, "reason": "x"})
        assert [back(one, 3), back(one, 2), back(one, 1), back(two, 3)] == [409, 201, 409, 201]

    def test_an_expired_batch_is_not_shipped(self):
        row, place = stocked_order(quantity=1, stock=5)
        item = row["lines"][0]["productId"]
        old = batch(item, expiresOn="2027-05-03")
        put_in(place["id"], item, old, 1)
        act(f"/sales-orders/{row['id']}/confirm")
        body = shipment(row, place["id"], 1)
        body["lines"][0]["batchId"] = old
        assert code("POST", "/shipments", {k: v for k, v in body.items() if k != "date"}) == 400
        assert code("POST", "/shipments", {**body, "date": "2027-05-04"}) == 409 and code("POST", "/shipments", {**body, "date": "2027-05-03"}) == 201

    def test_expiring_report(self):
        place, late, early = new("bins")["id"], new("products", sku=u("Z"))["id"], new("products", sku=u("A"))["id"]
        rows = [batch(late, expiresOn="1999-01-02"), batch(early, expiresOn="1999-01-02"), batch(late, expiresOn="1999-01-01"), batch(early, expiresOn="1999-01-04")]
        batch(early, expiresOn="1999-01-01")
        for item, which in zip((late, early, late, early), rows):
            put_in(place, item, which, 2)
        found = get("/reports/expiring?on=1999-01-03")
        assert [r["batchId"] for r in found] == [rows[2], rows[1], rows[0]] and contains(found[0], {"productId": late, "expiresOn": "1999-01-01", "stock": 2}) and found[0]["sku"].startswith("Z") and code("GET", "/reports/expiring") == 400

    def test_trace(self):
        item, place = new("products")["id"], new("bins")
        which = goods(item)["batchId"]
        put_in(place["id"], item, which, 20)
        late, early = new("customers", name=u("Z"))["id"], new("customers", name=u("A"))["id"]
        sent = []
        for buyer, quantity in ((late, 2), (early, 3), (late, 4)):
            row = new("sales-orders", customerId=buyer, warehouseId=place["warehouseId"], lines=[{"productId": item, "quantity": quantity}])
            act(f"/sales-orders/{row['id']}/confirm")
            sent.append(made("/shipments", shipment(row, place["id"], quantity))["id"])
        made("/returns", {"shipmentId": sent[2], "productId": item, "binId": place["id"], "batchId": which, "quantity": 1, "reason": "x"})
        assert [(t["customerId"], t["shipped"], t["returned"]) for t in get(f"/batches/{which}/trace")] == [(early, 3, 0), (late, 6, 1)] and get(f"/batches/{new('batches')['id']}/trace") == [] and code("GET", f"/batches/{NOPE}/trace") == 404


class TestApprovals:
    def test_approve_within_the_limit(self):
        row = new("purchase-orders")
        go = lambda verb, body=None: call("POST", f"/purchase-orders/{row['id']}/{verb}", body)
        assert row["approvedById"] is None and go("order")[0] == 409
        boss, small, gone = new("employees", approvalLimit=row["total"])["id"], new("employees", approvalLimit=row["total"] - 1)["id"], new("employees", approvalLimit=row["total"], active=False)["id"]
        assert [go("approve", {"employeeId": who})[0] for who in (small, gone, NOPE)] == [409, 409, 404] and go("approve", {})[0] == 400
        assert contains(go("approve", {"employeeId": boss})[1], {"status": "approved", "approvedById": boss}) and go("approve", {"employeeId": boss})[0] == 409
        assert build_ids(get(f"/purchase-orders?supplierId={row['supplierId']}&status=approved")["items"]) == [row["id"]] and code("DELETE", f"/employees/{boss}") == 409
        assert go("order")[1]["status"] == "ordered"

    def test_an_approved_purchase_order_can_be_cancelled(self):
        row = new("purchase-orders")
        act(f"/purchase-orders/{row['id']}/approve", {"employeeId": new("employees", approvalLimit=1_000_000)["id"]})
        assert act(f"/purchase-orders/{row['id']}/cancel")["status"] == "cancelled"


class TestReminders:
    def test_levels_fees_and_open_amount(self):
        sale = shipped_order(quantity=1, price=1000, percent=0)
        row = new("invoices", orderId=sale["id"], date="2027-06-01", dueDate="2027-06-10")
        remind = lambda day: call("POST", f"/invoices/{row['id']}/reminders", {"date": day})
        assert contains(row, {"fees": 0, "reminderLevel": 0, "open": 1000}) and remind("2027-06-10")[0] == 409, "not overdue"
        first = remind("2027-06-11")
        assert first[0] == 201 and contains(first[1], {"invoiceId": row["id"], "level": 1, "date": "2027-06-11", "fee": 0}) and remind("2027-06-17")[0] == 409
        assert contains(remind("2027-06-18")[1], {"level": 2, "fee": 500}) and contains(remind("2027-06-25")[1], {"level": 3, "fee": 1000}) and remind("2027-08-01")[0] == 409
        assert contains(get(f"/invoices/{row['id']}"), {"gross": 1000, "fees": 1500, "reminderLevel": 3, "open": 2500, "status": "open"}) and [r["level"] for r in get(f"/invoices/{row['id']}/reminders")] == [1, 2, 3]
        assert get(f"/customers/{sale['customerId']}")["openBalance"] == 2500
        assert [c["overdue"] for c in get("/reports/receivables?on=2027-07-01")["customers"] if c["customerId"] == sale["customerId"]] == [2500]
        new("payments", invoiceId=row["id"], amount=1000)
        assert get(f"/invoices/{row['id']}")["status"] == "open" and code("POST", "/payments", payment(invoiceId=row["id"], amount=1501)) == 409
        new("payments", invoiceId=row["id"], amount=1500)
        assert get(f"/invoices/{row['id']}")["status"] == "paid"

    def test_a_reminder_is_refused(self):
        row = new("invoices", dueDate="2027-06-10")
        path = f"/invoices/{row['id']}/reminders"
        new("payments", invoiceId=row["id"], amount=row["open"])
        assert code("POST", path, {"date": "2027-07-01"}) == 409 and code("POST", path, {}) == 400 and code("POST", path, {"date": "2027-02-30"}) == 400
        assert code("POST", f"/invoices/{NOPE}/reminders", {"date": "2027-07-01"}) == 404 and code("GET", f"/invoices/{NOPE}/reminders") == 404 and get(path) == []

    def test_level_3_stops_new_orders_until_it_is_paid(self):
        sale = shipped_order(percent=0)
        row = new("invoices", orderId=sale["id"], date="2027-06-01", dueDate="2027-06-02")
        for day in ("2027-06-10", "2027-06-20"):
            made(f"/invoices/{row['id']}/reminders", {"date": day})
        first, second = (stocked_order(customerId=sale["customerId"])[0]["id"] for _ in range(2))
        assert code("POST", f"/sales-orders/{first}/confirm") == 200
        made(f"/invoices/{row['id']}/reminders", {"date": "2027-06-30"})
        assert code("POST", f"/sales-orders/{second}/confirm") == 409
        new("payments", invoiceId=row["id"], amount=get(f"/invoices/{row['id']}")["open"])
        assert code("POST", f"/sales-orders/{second}/confirm") == 200


class TestProductStatus:
    def test_products_filter_by_status(self):
        row = new("products", status="phase_out")
        assert get(f"/products?categoryId={row['categoryId']}&status=phase_out")["total"] == 1 and get(f"/products?categoryId={row['categoryId']}&status=active")["total"] == 0 and code("GET", "/products?status=x") == 400
        assert "discontinued" not in row

    def test_what_each_status_allows(self):
        lines = lambda status: [{"productId": new("products", status=status)["id"], "quantity": 1}]
        assert [code("POST", "/quotes", quote(lines=lines(s))) for s in ("phase_out", "discontinued")] == [201, 409] == [code("POST", "/sales-orders", order(lines=lines(s))) for s in ("phase_out", "discontinued")]
        seller = new("suppliers")["id"]
        for status in ("phase_out", "discontinued"):
            item = new("offers", supplierId=seller)["productId"]
            act(f"/products/{item}", {"status": status}, "PATCH")
            assert code("POST", "/purchase-orders", purchase(supplierId=seller, lines=[{"productId": item, "quantity": 1, "price": 1}])) == 409, status

    def test_a_product_with_stock_cannot_be_discontinued(self):
        place, item = new("bins")["id"], new("products")["id"]
        made("/stock-movements", movement(place, item, 1))
        assert code("PATCH", f"/products/{item}", {"status": "discontinued"}) == 409 and act(f"/products/{item}", {"status": "phase_out"}, "PATCH")["status"] == "phase_out"
        made("/stock-movements", movement(place, item, -1))
        assert act(f"/products/{item}", {"status": "discontinued"}, "PATCH")["status"] == "discontinued"

    def test_low_stock_lists_active_products_only(self):
        rows = {status: new("products", minStock=5, status=status)["id"] for status in ("active", "phase_out", "discontinued")}
        found = [p["productId"] for p in get("/reports/low-stock")]
        assert [rows[status] in found for status in rows] == [True, False, False]
