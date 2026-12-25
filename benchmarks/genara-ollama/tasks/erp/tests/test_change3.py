"""Black-box acceptance check of task/CHANGE-3.md, with the rules of the files before it that stay. The agent never sees this file."""

import os

os.environ.setdefault("ERP_LEVEL", "4")
# The star brings the shared tests and those of the first two changes in; pytest collects them here.
from test_change2 import *


class TestAgreements:
    def test_validities_do_not_overlap(self):
        row = new("agreements", validFrom="2027-02-01", validTo="2027-02-28")
        same = {"customerId": row["customerId"], "productId": row["productId"]}
        add = lambda start, end=None: call("POST", "/agreements", {**same, "price": 1, "validFrom": start, "validTo": end})
        assert [add("2027-02-28")[0], add("2027-01-01", "2027-02-01")[0], add("2027-01-01")[0], add("2027-01-01", "2027-01-31")[0]] == [409, 409, 409, 201]
        status, last = add("2027-03-01")
        change = lambda body, which=row["id"]: code("PATCH", f"/agreements/{which}", body)
        assert status == 201 and add("2030-01-01")[0] == 409 and change({"validTo": "2027-03-01"}) == 409 and change({"validTo": None}) == 409 and change({"validFrom": "2027-03-01"}) == 400
        assert change({"validFrom": "2027-02-02"}) == 200 and change({"validTo": "2027-12-31"}, last["id"]) == 200 and add("2030-01-01")[0] == 201

    def test_an_agreement_wins_over_list_and_discount(self):
        item, prices = new("products", price=999)["id"], new("price-lists")["id"]
        act(f"/price-lists/{prices}/prices/{item}", {"price": 555}, "PUT")
        buyer = new("customers", groupId=new("customer-groups", priceListId=prices)["id"])["id"]
        new("agreements", customerId=buyer, productId=item, price=700, validFrom="2027-05-01", validTo="2027-05-31")
        ask = lambda day: get(f"/customers/{buyer}/price?productId={item}&date={day}")
        assert ask("2027-05-01") == ask("2027-05-31") == {"productId": item, "base": 700, "discountPercent": 0, "price": 700, "source": "agreement"} and contains(ask("2027-06-01"), {"base": 555, "price": 499, "source": "list"})
        lines = [{"productId": item, "quantity": 1}]
        assert new("quotes", customerId=buyer, lines=lines)["lines"][0]["price"] == 700 == new("sales-orders", customerId=buyer, lines=lines)["lines"][0]["price"]
        assert new("quotes", customerId=buyer, lines=lines, date="2027-06-01", validUntil="2027-06-02")["lines"][0]["price"] == 499

    def test_delete_of_product_and_customer(self):
        row = new("agreements")
        assert code("DELETE", f"/products/{row['productId']}") == 409 and code("DELETE", f"/customers/{row['customerId']}") == 204
        assert code("GET", f"/agreements/{row['id']}") == 404 and code("DELETE", f"/products/{row['productId']}") == 204


class TestDamagedReturns:
    def test_damaged_goods_stay_out_of_the_stock(self):
        row, place = stocked_order(quantity=5, stock=5)
        act(f"/sales-orders/{row['id']}/confirm")
        item, shipped = row["lines"][0]["productId"], made("/shipments", shipment(row, place["id"], 5))["id"]
        body = {"shipmentId": shipped, "productId": item, "binId": place["id"], "quantity": 2, "reason": "x", **goods(item)}
        damaged = made("/returns", {**body, "condition": "damaged"})
        assert damaged["condition"] == "damaged" and get(f"/returns/{damaged['id']}") == damaged and get(f"/bins/{place['id']}")["used"] == 0 and get(f"/stock-movements?productId={item}&reason=return")["total"] == 0
        good = made("/returns", body)
        assert good["condition"] == "good" and get(f"/bins/{place['id']}")["used"] == 2 and code("POST", "/returns", {**body, "condition": "damaged"}) == 409 and code("POST", "/returns", {**body, "condition": "old"}) == 400
        assert [t["returned"] for t in get(f"/batches/{body['batchId']}/trace")] == [4]
        ask = lambda more: build_ids(get(f"/returns?shipmentId={shipped}{more}")["items"])
        assert ask("") == [damaged["id"], good["id"]] and ask("&condition=good") == [good["id"]] and code("GET", "/returns?condition=x") == 400 and get(f"/returns?shipmentId={NOPE}") == {"items": [], "total": 0}

    def test_a_full_bin_takes_a_damaged_return(self):
        row, place = stocked_order(quantity=1)
        act(f"/sales-orders/{row['id']}/confirm")
        item, full = row["lines"][0]["productId"], new("bins", capacity=1)["id"]
        fill(full, new("products")["id"], 1)
        body = {"shipmentId": made("/shipments", shipment(row, place["id"], 1))["id"], "productId": item, "binId": full, "quantity": 1, "reason": "x", **goods(item)}
        assert [code("POST", "/returns", {**body, **more}) for more in ({}, {"condition": "damaged", "binId": NOPE}, {"condition": "damaged"})] == [409, 404, 201]


class TestProjectBills:
    def build(self) -> tuple[str, list[dict]]:
        work = doing_task()
        worker = new("employees", hourlyRate=1001)["id"]
        entries = [new("time-entries", taskId=work["id"], employeeId=worker, minutes=30, **more) for more in ({"date": "2027-07-01"}, {"date": "2027-07-02"}, {"date": "2027-07-02", "billable": False}, {"date": "2027-07-03"})]
        return work["projectId"], entries

    def test_bill_what_is_open_up_to_a_date(self):
        parent, entries = self.build()
        go = lambda until, which=parent: call("POST", f"/projects/{which}/bills", {"until": until})
        assert entries[0]["billId"] is None and go("2027-06-30")[0] == 409 and go("2027-02-30")[0] == 400 and go("2027-07-02", NOPE)[0] == 404 and code("POST", f"/projects/{parent}/bills", {}) == 400
        status, first = go("2027-07-02")
        assert status == 201 and contains(first, {"projectId": parent, "until": "2027-07-02", "entries": 2, "minutes": 60, "amount": 1000}) and go("2027-07-02")[0] == 409
        assert [get(f"/time-entries/{e['id']}")["billId"] for e in entries] == [first["id"], first["id"], None, None]
        second = go("2027-12-31")[1]
        assert second["entries"] == 1 and get(f"/projects/{parent}/bills") == [first, second] and get(f"/projects/{parent}")["billed"] == 1500 and code("GET", f"/projects/{NOPE}/bills") == 404

    def test_a_billed_time_entry_is_closed_until_the_bill_is_gone(self):
        parent, entries = self.build()
        bill = made(f"/projects/{parent}/bills", {"until": "2027-07-01"})["id"]
        path = f"/time-entries/{entries[0]['id']}"
        assert [code("PATCH", path, {"minutes": 5}), code("PATCH", path, {"minutes": 0}), code("DELETE", path), code("PATCH", f"/time-entries/{entries[1]['id']}", {"billable": False})] == [409, 400, 409, 200]
        assert [code("DELETE", f"/projects/{new('projects')['id']}/bills/{bill}"), code("DELETE", f"/projects/{parent}/bills/{NOPE}"), code("DELETE", f"/projects/{parent}/bills/{bill}"), code("DELETE", f"/projects/{parent}/bills/{bill}")] == [404, 404, 204, 404]
        assert get(path)["billId"] is None and get(f"/projects/{parent}")["billed"] == 0 and get(f"/projects/{parent}/bills") == [] and act(path, {"minutes": 60}, "PATCH")["cost"] == 1001
        assert contains(made(f"/projects/{parent}/bills", {"until": "2027-07-31"}), {"entries": 2, "amount": 1501}) and code("DELETE", path) == 409


class TestStockTargets:
    def test_targets_of_a_warehouse(self):
        hall, late, early = new("warehouses")["id"], new("products", sku=u("Z"))["id"], new("products", sku=u("A"))["id"]
        put = lambda item, body, where=hall: call("PUT", f"/warehouses/{where}/targets/{item}", body)
        assert put(late, {"minimum": 2, "target": 2}) == (200, {"productId": late, "minimum": 2, "target": 2})
        put(early, {"minimum": 1, "target": 9}), put(late, {"minimum": 3, "target": 5})
        assert get(f"/warehouses/{hall}/targets") == [{"productId": early, "minimum": 1, "target": 9}, {"productId": late, "minimum": 3, "target": 5}]
        assert [put(late, body)[0] for body in ({"minimum": 0, "target": 1}, {"minimum": 3, "target": 2}, {"minimum": 3}, {"minimum": 1, "target": 1, "color": 1})] == [400] * 4
        assert put(NOPE, {"minimum": 1, "target": 1})[0] == 404 and put(late, {"minimum": 1, "target": 1}, NOPE)[0] == 404 and code("GET", f"/warehouses/{NOPE}/targets") == 404 and code("DELETE", f"/products/{late}") == 409
        assert code("DELETE", f"/warehouses/{hall}/targets/{late}") == 204 and code("DELETE", f"/warehouses/{hall}/targets/{late}") == 404 and code("DELETE", f"/products/{late}") == 204
        assert code("DELETE", f"/warehouses/{hall}") == 204 and code("DELETE", f"/products/{early}") == 204

    def test_replenishment(self):
        place = new("bins")
        hall = place["warehouseId"]
        rows = [new("products", sku=u(letter)) for letter in "DCBA"]
        for row, stock in zip(rows, (4, 5, 0, 0)):
            if stock:
                fill(place["id"], row["id"], stock)
        fill(new("bins")["id"], rows[2]["id"], 50)
        for row in rows:
            act(f"/warehouses/{hall}/targets/{row['id']}", {"minimum": 5, "target": 12}, "PUT")
        act(f"/products/{rows[3]['id']}", {"status": "phase_out"}, "PATCH")
        ask = lambda: get(f"/warehouses/{hall}/replenishment")
        assert ask() == [{"productId": rows[2]["id"], "sku": rows[2]["sku"], "available": 0, "minimum": 5, "target": 12, "missing": 12}, {"productId": rows[0]["id"], "sku": rows[0]["sku"], "available": 4, "minimum": 5, "target": 12, "missing": 8}]
        sale = new("sales-orders", warehouseId=hall, lines=[{"productId": rows[1]["id"], "quantity": 2}])
        act(f"/sales-orders/{sale['id']}/confirm")
        assert [(r["productId"], r["available"], r["missing"]) for r in ask()][1] == (rows[1]["id"], 3, 9) and code("GET", f"/warehouses/{NOPE}/replenishment") == 404
