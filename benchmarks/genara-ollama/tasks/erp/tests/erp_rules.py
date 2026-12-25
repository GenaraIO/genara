"""Rules of the task erp that all hidden checks share. ERP_LEVEL is 1 for TASK.md and one more per change request. The agent never sees this file."""

import os

import pytest

from checks import build_ids, build_unique, call, contains, is_date

LEVEL = int(os.environ.get("ERP_LEVEL", "1"))
CHANGED = LEVEL >= 2
NOPE = "00000000-0000-4000-8000-000000000000"


def made(path: str, body) -> dict:
    """POSTs and returns the answer; a refusal here is a failure of the test that needs the thing."""
    status, answer = call("POST", path, body)
    assert status == 201, f"POST {path} {body} answered {status} {answer}"
    return answer


def act(path: str, body=None, method: str = "POST") -> dict:
    status, answer = call(method, path, body)
    assert status == 200, f"{method} {path} {body} answered {status} {answer}"
    return answer


def get(path: str):
    status, answer = call("GET", path)
    assert status == 200, f"GET {path} answered {status} {answer}"
    return answer


def code(method: str, path: str, body=None) -> int:
    return call(method, path, body)[0]


def u(prefix: str = "") -> str:
    return f"{prefix}{build_unique()}"


def letters() -> str:
    """Five letters a-z, unique within a run."""
    number, out = int(build_unique()[-7:]), ""
    for _ in range(5):
        number, rest = divmod(number, 26)
        out += chr(97 + rest)
    return out


def branch_code() -> str:
    digits, number, out = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", int(build_unique()[-8:]), ""
    for _ in range(6):
        number, rest = divmod(number, 36)
        out += digits[rest]
    return out


# Valid bodies: every call makes the things it names, so tests do not share data.
def branch(): return {"code": branch_code(), "name": "North", "city": "Kiel"}
def department(**o): return {"branchId": o.pop("branchId", None) or new("branches")["id"], "name": u("Dep "), **o}
def employee(**o): return {"departmentId": o.pop("departmentId", None) or new("departments")["id"], "name": "Ada", "email": u("ada") + "@example.org", "role": "clerk", "hourlyRate": 3000, **o}
def skill(): return {"name": u("Skill ")}
def absence(**o): return {"employeeId": o.pop("employeeId", None) or new("employees")["id"], "kind": "vacation", "from": "2027-03-01", "to": "2027-03-05", **o}
def category(**o): return {"name": u("Cat "), **o}
def unit(): return {"code": letters(), "name": "Piece"}
def tax_rate(**o): return {"name": u("Tax "), "percent": 19, **o}
def product(**o):
    return {"sku": u("SKU-"), "name": u("Saw "), "categoryId": o.pop("categoryId", None) or new("categories")["id"], "unitId": o.pop("unitId", None) or new("units")["id"],
            "taxRateId": o.pop("taxRateId", None) or new("tax-rates")["id"], "price": 1000, **o}
def price_list(**o): return {"name": u("List "), "validFrom": "2027-01-01", **o}
def group(**o): return {"name": u("Group "), "discountPercent": 10, **o}
def customer(**o): return {"name": u("Shop "), "email": u("shop") + "@example.org", "creditLimit": 100_000_000, **o}
def contact(**o): return {"customerId": o.pop("customerId", None) or new("customers")["id"], "name": "Grace", "email": "grace@example.org", **o}
def address(**o): return {"customerId": o.pop("customerId", None) or new("customers")["id"], "kind": "shipping", "street": "Road 1", "zip": "24103", "city": "Kiel", "country": "DE", **o}
def lead(): return {"name": "Lead", "email": u("lead") + "@example.org", "source": "web"}
def activity(**o): return {"customerId": o.pop("customerId", None) or new("customers")["id"], "employeeId": o.pop("employeeId", None) or new("employees")["id"], "kind": "call", "note": "Hello", "date": "2027-04-01", **o}
def supplier(**o): return {"name": u("Supply "), "email": "s@example.org", "leadDays": 5, **o}
def offer(**o): return {"supplierId": o.pop("supplierId", None) or new("suppliers")["id"], "productId": o.pop("productId", None) or new("products")["id"], "price": 700, **o}
def purchase(**o):
    supplier_id = o.pop("supplierId", None) or new("suppliers")["id"]
    lines = o.pop("lines", None) or [{"productId": new("offers", supplierId=supplier_id)["productId"], "quantity": 5, "price": 700}]
    return {"supplierId": supplier_id, "warehouseId": o.pop("warehouseId", None) or new("warehouses")["id"], "lines": lines, **o}
def warehouse(**o): return {"branchId": o.pop("branchId", None) or new("branches")["id"], "name": u("Hall "), **o}
def bin_(**o): return {"warehouseId": o.pop("warehouseId", None) or new("warehouses")["id"], "code": u("B"), "capacity": 100, **o}
def quote(**o): return {"customerId": o.pop("customerId", None) or new("customers")["id"], "date": "2027-05-01", "validUntil": "2027-05-31", "lines": o.pop("lines", None) or [{"productId": new("products")["id"], "quantity": 2}], **o}
def order(**o):
    customer_id = o.pop("customerId", None) or new("customers")["id"]
    return {"customerId": customer_id, "warehouseId": o.pop("warehouseId", None) or new("warehouses")["id"], "shippingAddressId": o.pop("shippingAddressId", None) or new("addresses", customerId=customer_id)["id"],
            "date": "2027-05-02", "lines": o.pop("lines", None) or [{"productId": new("products")["id"], "quantity": 2}], **o}
def invoice(**o): return {"orderId": o.pop("orderId", None) or shipped_order()["id"], "date": "2027-06-01", "dueDate": "2027-06-15", **o}
def payment(**o): return {"invoiceId": o.pop("invoiceId", None) or new("invoices")["id"], "amount": 100, "date": "2027-06-02", "method": "transfer", **o}
def credit(**o): return {"invoiceId": o.pop("invoiceId", None) or new("invoices")["id"], "amount": 100, "reason": "Scratch", **o}
def project(**o): return {"customerId": o.pop("customerId", None) or new("customers")["id"], "name": u("Project "), "budgetMinutes": 600, **o}
def milestone(**o): return {"projectId": o.pop("projectId", None) or new("projects")["id"], "name": "Alpha", "dueDate": "2027-09-01", **o}
def task(**o): return {"projectId": o.pop("projectId", None) or new("projects")["id"], "title": u("Task "), "estimateMinutes": 60, **o}
def time_entry(**o): return {"taskId": o.pop("taskId", None) or doing_task()["id"], "employeeId": o.pop("employeeId", None) or new("employees")["id"], "date": "2027-07-01", "minutes": 90, **o}
def equipment(**o): return {"serial": u("S"), "productId": o.pop("productId", None) or new("products")["id"], "customerId": o.pop("customerId", None) or new("customers")["id"], "installedOn": "2027-01-31", "warrantyMonths": 1, **o}
def plan(**o): return {"equipmentId": o.pop("equipmentId", None) or new("equipment")["id"], "name": "Oil", "everyDays": 30, "lastDoneOn": "2027-02-01", **o}
def ticket(**o): return {"customerId": o.pop("customerId", None) or new("customers")["id"], "subject": "Broken", "priority": "normal", "openedAt": "2027-03-01T08:00:00Z", **o}
def tag(): return {"name": u("Tag ")}


BODIES = {
    "branches": branch, "departments": department, "employees": employee, "skills": skill, "absences": absence, "categories": category, "units": unit, "tax-rates": tax_rate, "products": product,
    "price-lists": price_list, "customer-groups": group, "customers": customer, "contacts": contact, "addresses": address, "leads": lead, "activities": activity, "suppliers": supplier, "offers": offer,
    "purchase-orders": purchase, "warehouses": warehouse, "bins": bin_, "quotes": quote, "sales-orders": order, "invoices": invoice, "payments": payment, "credit-notes": credit, "projects": project,
    "milestones": milestone, "tasks": task, "time-entries": time_entry, "equipment": equipment, "maintenance-plans": plan, "support-tickets": ticket, "tags": tag,
}


def new(path: str, **over) -> dict:
    return made(f"/{path}", BODIES[path](**over))


def doing_task(**over) -> dict:
    row = new("tasks", assigneeId=over.pop("assigneeId", None) or new("employees")["id"], **over)
    return act(f"/tasks/{row['id']}/start")


BATCHES: dict[str, str] = {}


def goods(product_id: str) -> dict:
    """The batch a body names after the change: one per product, without an expiry date."""
    if not CHANGED:
        return {}
    if product_id not in BATCHES:
        BATCHES[product_id] = made("/batches", {"productId": product_id, "number": u("L")})["id"]
    return {"batchId": BATCHES[product_id]}


def movement(bin_id: str, product_id: str, quantity: int, reason: str = "found") -> dict:
    return {"binId": bin_id, "productId": product_id, "quantity": quantity, "reason": reason, **goods(product_id)}


def fill(bin_id: str, product_id: str, quantity: int) -> dict:
    return made("/stock-movements", movement(bin_id, product_id, quantity))


def shipment(order_row: dict, bin_id: str, quantity: int, line: int = 0) -> dict:
    entry = order_row["lines"][line]
    return {"orderId": order_row["id"], "lines": [{"orderLineId": entry["id"], "binId": bin_id, "quantity": quantity, **goods(entry["productId"])}], **({"date": "2027-05-03"} if CHANGED else {})}


def stocked_order(quantity: int = 2, stock: int = 10, price: int = 1000, percent: int = 19, **over) -> tuple[dict, dict]:
    """A draft order for one product and the bin of its warehouse that holds the stock."""
    place = new("bins")
    item = new("products", price=price, taxRateId=new("tax-rates", percent=percent)["id"])
    if stock:
        fill(place["id"], item["id"], stock)
    return new("sales-orders", warehouseId=place["warehouseId"], lines=[{"productId": item["id"], "quantity": quantity}], **over), place


def shipped_order(**over) -> dict:
    row, place = stocked_order(**over)
    act(f"/sales-orders/{row['id']}/confirm")
    made("/shipments", shipment(row, place["id"], row["lines"][0]["quantity"]))
    return get(f"/sales-orders/{row['id']}")


def ordered_purchase(**over) -> dict:
    row = new("purchase-orders", **over)
    if CHANGED:
        act(f"/purchase-orders/{row['id']}/approve", {"employeeId": new("employees", approvalLimit=1_000_000_000)["id"]})
    return act(f"/purchase-orders/{row['id']}/order")


def receipt(row: dict, bin_id: str, quantity: int) -> dict:
    entry = row["lines"][0]
    return {"lineId": entry["id"], "binId": bin_id, "quantity": quantity, **goods(entry["productId"])}


# bad: field and value that break a rule; patch: a valid change; refs: ids that must exist; unique: fields that may not repeat together; filters: fields to filter by; defaults: what an optional field becomes.
E_MAIL, TEXT, DAY = [("email", "no-mail"), ("email", None)], [("name", ""), ("name", 5), ("name", None)], "2027-02-30"
SPECS = {
    "branches": dict(bad=[("code", "A"), ("code", "ABCDEFG"), ("code", "ab"), ("city", ""), *TEXT], patch={"city": "Bonn"}, unique=["code"]),
    "departments": dict(bad=TEXT, patch={"name": "Sales"}, refs=["branchId"], unique=["branchId", "name"], filters=["branchId"]),
    "employees": dict(bad=[*TEXT, *E_MAIL, ("role", "boss"), ("hourlyRate", -1), ("hourlyRate", 1.5), ("active", "yes")], patch={"role": "driver", "hourlyRate": 1}, refs=["departmentId"], unique=["email"], filters=["departmentId"], defaults={"active": True}),
    "skills": dict(bad=TEXT, patch={"name": "Welding"}, unique=["name"]),
    "absences": dict(bad=[("kind", "party"), ("from", DAY), ("to", "2027-02-01"), ("to", "tomorrow")], refs=["employeeId"], filters=["employeeId"]),
    "categories": dict(bad=[*TEXT, ("parentId", "")], patch={"name": "Tools"}, refs=["parentId"], unique=["name"], defaults={"parentId": None}),
    "units": dict(bad=[*TEXT, ("code", "KG"), ("code", "abcdef"), ("code", "")], patch={"name": "Box"}, unique=["code"]),
    "tax-rates": dict(bad=[*TEXT, ("percent", 101), ("percent", -1), ("percent", "7")], patch={"percent": 7}, unique=["name"]),
    "products": dict(bad=[*TEXT, ("sku", "ab"), ("sku", "abc"), ("sku", "A" * 21), ("price", -1), ("price", "5"), ("minStock", -1)], patch={"price": 5, "minStock": 3}, refs=["categoryId", "unitId", "taxRateId"], unique=["sku"], filters=["categoryId"], defaults={"minStock": 0}),
    "price-lists": dict(bad=[*TEXT, ("validFrom", DAY), ("validTo", "2026-12-31"), ("validTo", "soon")], patch={"validTo": "2027-12-31"}, unique=["name"], defaults={"validTo": None}),
    "customer-groups": dict(bad=[*TEXT, ("discountPercent", 101), ("discountPercent", None)], patch={"discountPercent": 0}, refs=["priceListId"], unique=["name"], defaults={"priceListId": None}),
    "customers": dict(bad=[*TEXT, *E_MAIL, ("creditLimit", -1), ("blocked", 1)], patch={"creditLimit": 7}, refs=["groupId"], unique=["email"], defaults={"groupId": None, "blocked": False}),
    "contacts": dict(bad=[*TEXT, *E_MAIL, ("phone", ""), ("primary", "x")], patch={"phone": "123"}, refs=["customerId"], fixed=["customerId"], filters=["customerId"], defaults={"phone": None, "primary": False}),
    "addresses": dict(bad=[("kind", "home"), ("street", ""), ("zip", 24103), ("country", "de"), ("country", "DEU")], patch={"city": "Bonn"}, refs=["customerId"], fixed=["customerId"], filters=["customerId"]),
    "leads": dict(bad=[*TEXT, *E_MAIL, ("source", "tv")], patch={"source": "fair"}),
    "activities": dict(bad=[("kind", "chat"), ("note", ""), ("note", "x" * 501), ("date", DAY)], refs=["customerId", "employeeId"], filters=["customerId", "employeeId"]),
    "suppliers": dict(bad=[*TEXT, *E_MAIL, ("leadDays", 366), ("leadDays", -1)], patch={"leadDays": 0}, unique=["name"]),
    "offers": dict(bad=[("price", -1), ("minQuantity", 0)], patch={"price": 1}, refs=["supplierId", "productId"], fixed=["supplierId", "productId"], unique=["supplierId", "productId"], filters=["supplierId", "productId"], defaults={"minQuantity": 1}),
    "purchase-orders": dict(bad=[("lines", []), ("lines", None), ("lines", [{"productId": "x", "quantity": 0, "price": 1}]), ("lines", [{"productId": "x", "quantity": 1}]), ("lines", [{"productId": "x", "quantity": 1, "price": 1, "color": "red"}])], refs=["supplierId", "warehouseId"], filters=["supplierId"]),
    "warehouses": dict(bad=TEXT, patch={"name": "Hall"}, refs=["branchId"], unique=["branchId", "name"], filters=["branchId"]),
    "bins": dict(bad=[("code", ""), ("capacity", 0), ("capacity", "9")], patch={"capacity": 5}, refs=["warehouseId"], fixed=["warehouseId"], unique=["warehouseId", "code"], filters=["warehouseId"]),
    "quotes": dict(bad=[("date", DAY), ("validUntil", "2027-04-30"), ("lines", []), ("lines", [{"productId": "x", "quantity": 0}]), ("lines", [{"productId": "x", "quantity": 1, "price": 5}])], refs=["customerId"], filters=["customerId"]),
    "sales-orders": dict(bad=[("date", DAY), ("lines", []), ("lines", [{"quantity": 1}])], refs=["customerId", "warehouseId", "shippingAddressId"], filters=["customerId"]),
    "invoices": dict(bad=[("date", DAY), ("dueDate", "2027-05-31")], refs=["orderId"]),
    "payments": dict(bad=[("amount", 0), ("method", "gold"), ("date", DAY)], refs=["invoiceId"], filters=["invoiceId"]),
    "credit-notes": dict(bad=[("amount", 0), ("reason", "")], refs=["invoiceId"], filters=["invoiceId"]),
    "projects": dict(bad=[*TEXT, ("budgetMinutes", -1)], patch={"budgetMinutes": 0}, refs=["customerId"], fixed=["customerId"], unique=["customerId", "name"], filters=["customerId"]),
    "milestones": dict(bad=[*TEXT, ("dueDate", DAY)], patch={"dueDate": "2027-10-01"}, refs=["projectId"], fixed=["projectId"], filters=["projectId"]),
    "tasks": dict(bad=[("title", ""), ("estimateMinutes", -1), ("assigneeId", "")], patch={"title": "Paint"}, refs=["projectId", "milestoneId", "assigneeId"], fixed=["projectId"], filters=["projectId"], defaults={"milestoneId": None, "assigneeId": None}),
    "time-entries": dict(bad=[("minutes", 0), ("minutes", 1441), ("date", DAY), ("note", ""), ("note", "x" * 201)], patch={"minutes": 30}, refs=["taskId", "employeeId"], fixed=["taskId", "employeeId", "date"], filters=["taskId", "employeeId"], defaults={"note": None}),
    "equipment": dict(bad=[("serial", ""), ("installedOn", DAY), ("warrantyMonths", 121)], patch={"warrantyMonths": 0}, refs=["productId", "customerId"], fixed=["productId", "customerId"], unique=["serial"], filters=["customerId", "productId"]),
    "maintenance-plans": dict(bad=[*TEXT, ("everyDays", 0), ("everyDays", 3651), ("lastDoneOn", DAY)], patch={"everyDays": 7}, refs=["equipmentId"], fixed=["equipmentId"], filters=["equipmentId"]),
    "support-tickets": dict(bad=[("subject", ""), ("priority", "huge"), ("openedAt", "yesterday"), ("openedAt", None)], patch={"subject": "Fixed?"}, refs=["customerId", "equipmentId"], fixed=["customerId", "openedAt"], filters=["customerId"], defaults={"equipmentId": None}),
    "tags": dict(bad=TEXT, patch={"name": "Urgent"}, unique=["name"]),
}
if CHANGED:
    SPECS["employees"]["defaults"]["approvalLimit"] = 0
    SPECS["products"]["defaults"]["status"] = "active"
    SPECS["products"]["bad"] += [("status", "old"), ("discontinued", False)]
    BODIES["batches"] = lambda **o: {"productId": o.pop("productId", None) or new("products")["id"], "number": u("L"), **o}
    SPECS["batches"] = dict(bad=[("number", ""), ("expiresOn", DAY)], patch={"expiresOn": "2028-01-01"}, refs=["productId"], fixed=["productId"], unique=["productId", "number"], filters=["productId"], defaults={"expiresOn": None})
else:
    SPECS["products"]["defaults"]["discontinued"] = False
    SPECS["products"]["bad"] += [("discontinued", "no")]
if LEVEL >= 3:
    BODIES["carriers"] = lambda **o: {"name": u("Van "), "maxDays": 3, **o}
    BODIES["supplier-invoices"] = lambda **o: {"purchaseOrderId": o.pop("purchaseOrderId", None) or ordered_purchase()["id"], "number": u("R"), "date": "2027-05-10", "dueDate": "2027-05-20", "amount": 100, **o}
    SPECS["carriers"] = dict(bad=[*TEXT, ("maxDays", 0), ("maxDays", 61)], patch={"maxDays": 5}, unique=["name"])
    SPECS["supplier-invoices"] = dict(bad=[("number", ""), ("date", DAY), ("dueDate", "2027-05-09"), ("amount", 0)], refs=["purchaseOrderId"], unique=["purchaseOrderId", "number"], filters=["purchaseOrderId", "supplierId"])
    SPECS["customers"]["defaults"]["paymentDays"] = 30
    SPECS["customers"]["bad"] += [("paymentDays", 366), ("paymentDays", None)]
    # Every body names a dueDate, so this only says that it may be left out.
    SPECS["invoices"]["defaults"] = {"dueDate": None}
if LEVEL >= 4:
    BODIES["agreements"] = lambda **o: {"customerId": o.pop("customerId", None) or new("customers")["id"], "productId": o.pop("productId", None) or new("products")["id"], "price": 900, "validFrom": "2027-01-01", **o}
    SPECS["agreements"] = dict(bad=[("price", -1), ("validFrom", DAY), ("validTo", "2026-12-31")], patch={"price": 5}, refs=["customerId", "productId"], fixed=["customerId", "productId"], filters=["customerId", "productId"], defaults={"validTo": None})
    SPECS["time-entries"]["defaults"]["billable"] = True
    SPECS["time-entries"]["bad"] += [("billable", "yes")]
KEEPS = {"purchase-orders", "quotes", "sales-orders", "invoices", "credit-notes", "support-tickets"}  # no DELETE
ALL, PATCHED, DELETED = list(SPECS), [p for p in SPECS if "patch" in SPECS[p]], [p for p in SPECS if p not in KEEPS and p != "absences"]


class TestStandardEndpoints:
    @pytest.mark.parametrize("path", ALL)
    def test_post_answers_201_with_all_fields_and_defaults(self, path):
        body = BODIES[path]()
        row = made(f"/{path}", body)
        plain = {key: value for key, value in body.items() if key != "openedAt"}
        assert isinstance(row["id"], str) and contains(row, {**SPECS[path].get("defaults", {}), **plain})

    @pytest.mark.parametrize("path", ALL)
    def test_get_answers_the_same_thing_and_404_for_an_unknown_id(self, path):
        row = new(path)
        assert get(f"/{path}/{row['id']}") == row
        assert code("GET", f"/{path}/{NOPE}") == 404

    @pytest.mark.parametrize("path,field", [(p, f) for p in ALL for f in ["*missing", "*unknown", *dict.fromkeys(f for f, _ in SPECS[p]["bad"])]])
    def test_post_refuses_a_broken_body_with_400(self, path, field):
        body = BODIES[path]()
        if field == "*unknown":
            assert code("POST", f"/{path}", {**body, "color": "red"}) == 400
        elif field == "*missing":
            optional = SPECS[path].get("defaults", {})
            for key in body:
                if key not in optional:
                    assert code("POST", f"/{path}", {k: v for k, v in body.items() if k != key}) == 400, key
        else:
            for value in [v for f, v in SPECS[path]["bad"] if f == field]:
                assert code("POST", f"/{path}", {**body, field: value}) == 400, value

    @pytest.mark.parametrize("path", ALL)
    def test_post_refuses_a_body_that_is_no_object_with_400(self, path):
        assert [code("POST", f"/{path}", body) for body in ([], [BODIES[path]()], {})] == [400, 400, 400]

    @pytest.mark.parametrize("path,field", [(p, f) for p in ALL for f in SPECS[p].get("refs", [])])
    def test_post_answers_404_for_an_unknown_reference(self, path, field):
        assert code("POST", f"/{path}", {**BODIES[path](), field: NOPE}) == 404

    @pytest.mark.parametrize("path", [p for p in ALL if SPECS[p].get("unique")])
    def test_post_answers_409_for_a_repeated_unique_value(self, path):
        first = BODIES[path]()
        made(f"/{path}", first)
        assert code("POST", f"/{path}", {**BODIES[path](), **{key: first[key] for key in SPECS[path]["unique"]}}) == 409

    @pytest.mark.parametrize("path", ALL)
    def test_list_answers_pages_in_order_of_creation(self, path):
        # A foreign thing first, then two that share the first filter where there is one.
        key = (SPECS[path].get("filters") or [None])[0]
        first = new(path)
        share = {key: first[key]} if key and path not in ("offers",) else {}
        if path == "absences":
            second = new(path, **share, **{"from": "2027-04-01", "to": "2027-04-02"})
        else:
            second = new(path, **share)
        if share:
            answer = get(f"/{path}?{key}={first[key]}")
            assert build_ids(answer["items"]) == [first["id"], second["id"]] and answer["total"] == 2
            answer = get(f"/{path}?{key}={first[key]}&limit=1&offset=1")
            assert build_ids(answer["items"]) == [second["id"]] and answer["total"] == 2
        elif path != "invoices":
            total = get(f"/{path}?limit=1")["total"]
            answer = get(f"/{path}?limit=2&offset={total - 2}")
            assert build_ids(answer["items"]) == [first["id"], second["id"]] and answer["total"] == total
        assert len(get(f"/{path}")["items"]) <= 20
        assert contains(get(f"/{path}?offset=1000000"), {"items": []})

    @pytest.mark.parametrize("path", ALL)
    def test_list_refuses_a_broken_limit_or_offset_with_400(self, path):
        for query in ["limit=0", "limit=101", "limit=x", "offset=-1", "offset=1.5"]:
            assert code("GET", f"/{path}?{query}") == 400, query

    @pytest.mark.parametrize("path,field", [(p, f) for p in ALL for f in SPECS[p].get("filters", [])])
    def test_a_filter_keeps_the_matching_things(self, path, field):
        row, _other = new(path), new(path)
        assert row["id"] in build_ids(get(f"/{path}?{field}={row[field]}")["items"])
        assert all(item[field] == row[field] for item in get(f"/{path}?{field}={row[field]}")["items"])
        assert get(f"/{path}?{field}={NOPE}") == {"items": [], "total": 0}

    @pytest.mark.parametrize("path", PATCHED)
    def test_patch_changes_only_the_fields_it_names(self, path):
        row, change = new(path), dict(SPECS[path]["patch"])
        if "name" in change or "title" in change:
            change = {key: u(value + " ") for key, value in change.items()}
        assert contains(act(f"/{path}/{row['id']}", change, "PATCH"), change)
        after = get(f"/{path}/{row['id']}")
        assert contains(after, change) and all(after[key] == value for key, value in BODIES_SENT(path, row).items() if key not in change)
        assert act(f"/{path}/{row['id']}", {}, "PATCH") == after

    @pytest.mark.parametrize("path", PATCHED)
    def test_patch_refuses_broken_unknown_and_fixed_fields_with_400(self, path):
        row, spec = new(path), SPECS[path]
        assert code("PATCH", f"/{path}/{row['id']}", {"color": "red"}) == 400
        for field, value in spec["bad"]:
            assert code("PATCH", f"/{path}/{row['id']}", {field: value}) == 400, (field, value)
        for field in spec.get("fixed", []):
            assert code("PATCH", f"/{path}/{row['id']}", {field: row[field]}) == 400, field
        assert get(f"/{path}/{row['id']}") == row

    @pytest.mark.parametrize("path", PATCHED)
    def test_patch_answers_404_for_unknown_ids(self, path):
        row, spec = new(path), SPECS[path]
        assert code("PATCH", f"/{path}/{NOPE}", {}) == 404
        for field in spec.get("refs", []):
            if field not in spec.get("fixed", []):
                assert code("PATCH", f"/{path}/{row['id']}", {field: NOPE}) == 404, field

    @pytest.mark.parametrize("path", [p for p in PATCHED if SPECS[p].get("unique") and p not in ("offers",)])
    def test_patch_answers_409_for_a_repeated_unique_value(self, path):
        spec = SPECS[path]
        first = new(path)
        shared = {key: first[key] for key in spec["unique"][:-1]}
        second, last = new(path, **shared), spec["unique"][-1]
        assert code("PATCH", f"/{path}/{second['id']}", {last: first[last]}) == 409
        assert code("PATCH", f"/{path}/{second['id']}", {last: second[last]}) == 200

    @pytest.mark.parametrize("path", DELETED)
    def test_delete_answers_204_then_404(self, path):
        row = new(path)
        assert code("DELETE", f"/{path}/{row['id']}") == 204
        assert code("GET", f"/{path}/{row['id']}") == 404 and code("DELETE", f"/{path}/{row['id']}") == 404


def BODIES_SENT(path: str, row: dict) -> dict:
    """The fields of a thing that a client sets, without those that depend on others."""
    derived = {"path", "warrantyUntil", "nextDueOn", "free", "progress", "cost", "stock", "available", "dueAt"}
    return {key: value for key, value in row.items() if key not in derived}


def purchase_without_offer() -> dict:
    """A purchase order whose offer is gone, so only the order holds the supplier and the product."""
    row = new("purchase-orders")
    for offer_row in get(f"/offers?supplierId={row['supplierId']}")["items"]:
        assert code("DELETE", f"/offers/{offer_row['id']}") == 204
    return row


class TestDeleteWhileInUse:
    @pytest.mark.parametrize("path,build", [
        pytest.param("branches", lambda: new("departments")["branchId"], id="branch with a department"),
        pytest.param("branches", lambda: new("warehouses")["branchId"], id="branch with a warehouse"),
        pytest.param("departments", lambda: new("employees")["departmentId"], id="department with an employee"),
        pytest.param("employees", lambda: new("absences")["employeeId"], id="employee with an absence"),
        pytest.param("employees", lambda: new("activities")["employeeId"], id="employee with an activity"),
        pytest.param("employees", lambda: doing_task()["assigneeId"], id="employee with a task"),
        pytest.param("employees", lambda: new("time-entries")["employeeId"], id="employee with a time entry"),
        pytest.param("categories", lambda: new("categories", parentId=new("categories")["id"])["parentId"], id="category with a child"),
        pytest.param("categories", lambda: new("products")["categoryId"], id="category with a product"),
        pytest.param("units", lambda: new("products")["unitId"], id="unit of a product"),
        pytest.param("tax-rates", lambda: new("products")["taxRateId"], id="tax rate of a product"),
        pytest.param("products", lambda: new("offers")["productId"], id="product with an offer"),
        pytest.param("products", lambda: new("quotes")["lines"][0]["productId"], id="product in a quote"),
        pytest.param("products", lambda: new("sales-orders")["lines"][0]["productId"], id="product in a sales order"),
        pytest.param("products", lambda: new("equipment")["productId"], id="product of equipment"),
        pytest.param("price-lists", lambda: new("customer-groups", priceListId=new("price-lists")["id"])["priceListId"], id="price list of a group"),
        pytest.param("customer-groups", lambda: new("customers", groupId=new("customer-groups")["id"])["groupId"], id="group with a customer"),
        pytest.param("customers", lambda: new("quotes")["customerId"], id="customer with a quote"),
        pytest.param("customers", lambda: new("projects")["customerId"], id="customer with a project"),
        pytest.param("customers", lambda: new("support-tickets")["customerId"], id="customer with a support ticket"),
        pytest.param("customers", lambda: new("equipment")["customerId"], id="customer with equipment"),
        pytest.param("addresses", lambda: new("sales-orders")["shippingAddressId"], id="address of a sales order"),
        pytest.param("suppliers", lambda: new("offers")["supplierId"], id="supplier with an offer"),
        pytest.param("warehouses", lambda: new("bins")["warehouseId"], id="warehouse with a bin"),
        pytest.param("warehouses", lambda: new("purchase-orders")["warehouseId"], id="warehouse of a purchase order"),
        pytest.param("customers", lambda: new("sales-orders")["customerId"], id="customer with a sales order"),
        pytest.param("suppliers", lambda: purchase_without_offer()["supplierId"], id="supplier with a purchase order"),
        pytest.param("products", lambda: purchase_without_offer()["lines"][0]["productId"], id="product in a purchase order"),
        pytest.param("warehouses", lambda: new("sales-orders")["warehouseId"], id="warehouse of a sales order"),
        pytest.param("warehouses", lambda: made("/stocktakes", {"warehouseId": new("warehouses")["id"]})["warehouseId"], id="warehouse with a stocktake"),
        pytest.param("projects", lambda: new("milestones")["projectId"], id="project with a milestone"),
        pytest.param("projects", lambda: new("tasks")["projectId"], id="project with a task"),
        pytest.param("tasks", lambda: new("time-entries")["taskId"], id="task with a time entry"),
        pytest.param("equipment", lambda: new("maintenance-plans")["equipmentId"], id="equipment with a maintenance plan"),
    ])
    def test_answers_409(self, path, build):
        row_id = build()
        assert code("DELETE", f"/{path}/{row_id}") == 409 and code("GET", f"/{path}/{row_id}") == 200

    def test_a_customer_takes_contacts_addresses_and_activities_along(self):
        row = new("customers")["id"]
        parts = [f"/{path}/{new(path, customerId=row)['id']}" for path in ("contacts", "addresses", "activities")]
        assert code("DELETE", f"/customers/{row}") == 204
        assert [code("GET", part) for part in parts] == [404, 404, 404]


class TestOrganisation:
    def test_skills_of_an_employee(self):
        row, late, early = new("employees")["id"], made("/skills", {"name": u("Zinc ")}), made("/skills", {"name": u("Arc ")})
        assert act(f"/employees/{row}/skills/{late['id']}", {"level": 2}, "PUT") == {"skillId": late["id"], "name": late["name"], "level": 2}
        act(f"/employees/{row}/skills/{early['id']}", {"level": 1}, "PUT")
        act(f"/employees/{row}/skills/{late['id']}", {"level": 5}, "PUT")
        assert [(s["skillId"], s["level"]) for s in get(f"/employees/{row}/skills")] == [(early["id"], 1), (late["id"], 5)]
        assert code("DELETE", f"/skills/{late['id']}") == 409
        assert code("DELETE", f"/employees/{row}/skills/{late['id']}") == 204 and code("DELETE", f"/employees/{row}/skills/{late['id']}") == 404
        assert code("DELETE", f"/skills/{late['id']}") == 204

    def test_skill_levels_and_ids_are_checked(self):
        row, own = new("employees")["id"], new("skills")["id"]
        assert [code("PUT", f"/employees/{row}/skills/{own}", {"level": n}) for n in (0, 6, "1")] == [400, 400, 400]
        assert code("PUT", f"/employees/{row}/skills/{NOPE}", {"level": 1}) == 404 and code("PUT", f"/employees/{NOPE}/skills/{own}", {"level": 1}) == 404
        assert code("GET", f"/employees/{NOPE}/skills") == 404

    def test_employees_filter_by_role_and_department(self):
        first = new("employees", role="driver")
        new("employees", departmentId=first["departmentId"], role="clerk")
        assert build_ids(get(f"/employees?departmentId={first['departmentId']}&role=driver")["items"]) == [first["id"]]
        assert code("GET", "/employees?role=boss") == 400

    def test_absence_days_status_and_decision(self):
        row = new("absences", **{"from": "2028-02-27", "to": "2028-03-01"})
        assert contains(row, {"status": "requested", "days": 4})
        assert act(f"/absences/{row['id']}/approve")["status"] == "approved"
        assert code("POST", f"/absences/{row['id']}/reject") == 409 and code("DELETE", f"/absences/{row['id']}") == 409
        assert code("POST", f"/absences/{NOPE}/approve") == 404

    def test_sick_absence_is_approved_at_once(self):
        assert new("absences", kind="sick")["status"] == "approved"

    def test_absences_must_not_overlap_unless_rejected(self):
        first = new("absences")
        again = {"employeeId": first["employeeId"], "kind": "training", "from": "2027-03-05", "to": "2027-03-08"}
        assert code("POST", "/absences", again) == 409
        assert act(f"/absences/{first['id']}/reject")["status"] == "rejected"
        assert code("POST", "/absences", again) == 201
        assert build_ids(get(f"/absences?employeeId={first['employeeId']}&status=rejected")["items"]) == [first["id"]]
        assert code("DELETE", f"/absences/{first['id']}") == 204


class TestCatalog:
    def test_category_path_and_products_of_descendants(self):
        root = new("categories")
        child = new("categories", parentId=root["id"])
        leaf = new("categories", parentId=child["id"])
        assert leaf["path"] == f"{root['name']} / {child['name']} / {leaf['name']}"
        second, first = new("products", categoryId=leaf["id"], sku=u("Z")), new("products", categoryId=root["id"], sku=u("A"))
        assert build_ids(get(f"/categories/{root['id']}/products")) == [first["id"], second["id"]]
        assert build_ids(get(f"/categories/{child['id']}/products")) == [second["id"]] and code("GET", f"/categories/{NOPE}/products") == 404
        act(f"/categories/{root['id']}", {"name": "Neu " + root["name"]}, "PATCH")
        assert get(f"/categories/{leaf['id']}")["path"].startswith("Neu ")

    def test_a_circle_of_categories_answers_409(self):
        root = new("categories")
        leaf = new("categories", parentId=new("categories", parentId=root["id"])["id"])
        assert code("PATCH", f"/categories/{root['id']}", {"parentId": leaf["id"]}) == 409 and code("PATCH", f"/categories/{root['id']}", {"parentId": root["id"]}) == 409
        assert act(f"/categories/{leaf['id']}", {"parentId": None}, "PATCH")["path"] == leaf["name"]

    def test_a_category_name_may_repeat_below_another_parent(self):
        row = new("categories")
        assert code("POST", "/categories", {"name": row["name"], "parentId": row["id"]}) == 201 and code("POST", "/categories", {"name": row["name"], "parentId": row["id"]}) == 409

    def test_products_search_by_name_and_sku(self):
        mark = letters()
        first, second = new("products", name=f"Big {mark.upper()} saw"), new("products", sku=f"{mark.upper()}-1")
        new("products")
        assert build_ids(get(f"/products?q={mark}")["items"]) == [first["id"], second["id"]]
        assert build_ids(get(f"/products?q={mark}&categoryId={second['categoryId']}")["items"]) == [second["id"]]

    def test_price_list_validity_is_checked_with_the_stored_dates(self):
        row = new("price-lists", validTo="2027-06-30")
        assert code("PATCH", f"/price-lists/{row['id']}", {"validFrom": "2027-07-01"}) == 400
        assert act(f"/price-lists/{row['id']}", {"validTo": None}, "PATCH")["validTo"] is None

    def test_prices_of_a_list(self):
        row, late, early = new("price-lists")["id"], new("products", sku=u("Z")), new("products", sku=u("A"))
        act(f"/price-lists/{row}/prices/{late['id']}", {"price": 1}, "PUT")
        act(f"/price-lists/{row}/prices/{early['id']}", {"price": 5}, "PUT")
        assert act(f"/price-lists/{row}/prices/{late['id']}", {"price": 7}, "PUT") == {"productId": late["id"], "price": 7}
        assert get(f"/price-lists/{row}/prices") == [{"productId": early["id"], "price": 5}, {"productId": late["id"], "price": 7}]
        assert code("DELETE", f"/products/{late['id']}") == 409
        assert code("PUT", f"/price-lists/{row}/prices/{late['id']}", {"price": -1}) == 400 and code("PUT", f"/price-lists/{row}/prices/{NOPE}", {"price": 1}) == 404
        assert code("DELETE", f"/price-lists/{row}/prices/{late['id']}") == 204 and code("DELETE", f"/price-lists/{row}/prices/{late['id']}") == 404
        assert code("DELETE", f"/price-lists/{row}") == 204 and code("DELETE", f"/products/{early['id']}") == 204


class TestCustomers:
    def test_price_for_a_customer(self):
        item, prices = new("products", price=999), new("price-lists", validFrom="2027-01-01", validTo="2027-01-31")
        act(f"/price-lists/{prices['id']}/prices/{item['id']}", {"price": 555}, "PUT")
        row = new("customers", groupId=new("customer-groups", discountPercent=10, priceListId=prices["id"])["id"])["id"]
        ask = lambda who, day: get(f"/customers/{who}/price?productId={item['id']}&date={day}")
        assert ask(row, "2027-01-31") == {"productId": item["id"], "base": 555, "discountPercent": 10, "price": 499, "source": "list"}
        assert ask(row, "2027-02-01") == {"productId": item["id"], "base": 999, "discountPercent": 10, "price": 899, "source": "product"}
        assert ask(new("customers")["id"], "2027-01-31") == {"productId": item["id"], "base": 999, "discountPercent": 0, "price": 999, "source": "product"}

    def test_price_query_is_checked(self):
        row, item = new("customers")["id"], new("products")["id"]
        assert code("GET", f"/customers/{row}/price?productId={item}") == 400 and code("GET", f"/customers/{row}/price?productId={item}&date=2027-02-30") == 400
        assert code("GET", f"/customers/{row}/price?date=2027-01-01") == 400
        assert code("GET", f"/customers/{row}/price?productId={NOPE}&date=2027-01-01") == 404 and code("GET", f"/customers/{NOPE}/price?productId={item}&date=2027-01-01") == 404

    def test_customers_filter_by_group_blocked_and_text(self):
        mark = letters()
        first, second = new("customers", name=f"The {mark.upper()}", blocked=True), new("customers", email=f"{mark}@example.org")
        assert build_ids(get(f"/customers?q={mark}")["items"]) == [first["id"], second["id"]]
        assert build_ids(get(f"/customers?q={mark}&blocked=false")["items"]) == [second["id"]] and code("GET", "/customers?blocked=maybe") == 400

    def test_one_primary_contact_per_customer(self):
        first = new("contacts", primary=True)
        second = new("contacts", customerId=first["customerId"], primary=True)
        assert get(f"/contacts/{first['id']}")["primary"] is False
        act(f"/contacts/{first['id']}", {"primary": True}, "PATCH")
        assert get(f"/contacts/{second['id']}")["primary"] is False and get(f"/contacts/{first['id']}")["primary"] is True

    def test_one_billing_address_per_customer(self):
        first = new("addresses", kind="billing")
        second = new("addresses", customerId=first["customerId"])
        assert code("POST", "/addresses", address(customerId=first["customerId"], kind="billing")) == 409 and code("PATCH", f"/addresses/{second['id']}", {"kind": "billing"}) == 409
        assert build_ids(get(f"/addresses?customerId={first['customerId']}&kind=shipping")["items"]) == [second["id"]]

    def test_lead_becomes_a_customer(self):
        row = new("leads")
        assert contains(row, {"status": "new", "customerId": None}) and code("POST", f"/leads/{row['id']}/convert", {"creditLimit": 5}) == 409
        assert act(f"/leads/{row['id']}/qualify")["status"] == "qualified" and code("POST", f"/leads/{row['id']}/qualify") == 409
        assert code("POST", f"/leads/{row['id']}/convert", {}) == 400
        after = act(f"/leads/{row['id']}/convert", {"creditLimit": 5})
        assert after["status"] == "converted" and contains(get(f"/customers/{after['customerId']}"), {"name": row["name"], "email": row["email"], "creditLimit": 5, "groupId": None, "blocked": False})
        assert [code("PATCH", f"/leads/{row['id']}", {"name": "X"}), code("DELETE", f"/leads/{row['id']}"), code("POST", f"/leads/{row['id']}/lose")] == [409, 409, 409]

    def test_lead_with_the_email_of_a_customer_is_not_converted(self):
        row = made("/leads", {**lead(), "email": new("customers")["email"]})
        act(f"/leads/{row['id']}/qualify")
        assert code("POST", f"/leads/{row['id']}/convert", {"creditLimit": 5}) == 409 and get(f"/leads/{row['id']}")["status"] == "qualified"
        assert act(f"/leads/{row['id']}/lose")["status"] == "lost"

    def test_activities_list_the_newest_date_first(self):
        first = new("activities", date="2027-04-02")
        keep = {"customerId": first["customerId"], "employeeId": first["employeeId"]}
        old, new_, same = new("activities", **keep, date="2027-04-01"), new("activities", **keep, date="2027-04-03"), new("activities", **keep, date="2027-04-02")
        assert build_ids(get(f"/activities?customerId={first['customerId']}")["items"]) == [new_["id"], first["id"], same["id"], old["id"]]


class TestPurchasing:
    def test_best_offer(self):
        item = new("products")["id"]
        slow, fast = new("offers", productId=item, price=500, supplierId=new("suppliers", leadDays=9)["id"]), new("offers", productId=item, price=500, supplierId=new("suppliers", leadDays=2)["id"])
        bulk = new("offers", productId=item, price=300, minQuantity=10)
        assert get(f"/products/{item}/best-offer?quantity=9")["id"] == fast["id"] != slow["id"] and get(f"/products/{item}/best-offer?quantity=10")["id"] == bulk["id"]
        assert code("GET", f"/products/{item}/best-offer") == 400 and code("GET", f"/products/{item}/best-offer?quantity=0") == 400
        assert code("GET", f"/products/{new('products')['id']}/best-offer?quantity=1") == 404 and code("GET", f"/products/{NOPE}/best-offer?quantity=1") == 404

    def test_purchase_order_total_lines_and_missing_offer(self):
        seller = new("suppliers")["id"]
        items = [new("offers", supplierId=seller)["productId"] for _ in range(2)]
        row = new("purchase-orders", supplierId=seller, lines=[{"productId": items[1], "quantity": 2, "price": 50}, {"productId": items[0], "quantity": 3, "price": 7}])
        assert contains(row, {"status": "draft", "total": 121}) and [(l["productId"], l["received"]) for l in row["lines"]] == [(items[1], 0), (items[0], 0)] and all(isinstance(l["id"], str) for l in row["lines"])
        assert code("POST", "/purchase-orders", purchase(supplierId=seller, lines=[{"productId": new("products")["id"], "quantity": 1, "price": 1}])) == 409
        assert code("POST", "/purchase-orders", purchase(supplierId=seller, lines=[{"productId": NOPE, "quantity": 1, "price": 1}])) == 404
        assert code("POST", "/purchase-orders", purchase(supplierId=seller, lines=[{"productId": items[0], "quantity": 1, "price": 1}] * 2)) == 400

    def test_receipts_fill_the_bin_and_close_the_order(self):
        row = ordered_purchase()
        place = new("bins", warehouseId=row["warehouseId"])["id"]
        after = act(f"/purchase-orders/{row['id']}/receipts", receipt(row, place, 2))
        assert after["status"] == "ordered" and after["lines"][0]["received"] == 2 and get(f"/bins/{place}")["used"] == 2
        assert code("POST", f"/purchase-orders/{row['id']}/cancel") == 409 and code("POST", f"/purchase-orders/{row['id']}/receipts", receipt(row, place, 4)) == 409
        assert act(f"/purchase-orders/{row['id']}/receipts", receipt(row, place, 3))["status"] == "received"
        assert code("POST", f"/purchase-orders/{row['id']}/receipts", receipt(row, place, 1)) == 409
        moves = get(f"/stock-movements?binId={place}&reason=receipt")
        assert [m["quantity"] for m in moves["items"]] == [2, 3] and moves["total"] == 2

    def test_receipts_are_refused(self):
        draft = new("purchase-orders")
        place = new("bins", warehouseId=draft["warehouseId"], capacity=3)["id"]
        assert code("POST", f"/purchase-orders/{draft['id']}/receipts", receipt(draft, place, 1)) == 409
        row = ordered_purchase(warehouseId=draft["warehouseId"])
        assert code("POST", f"/purchase-orders/{row['id']}/receipts", receipt(row, new("bins")["id"], 1)) == 409, "bin of another warehouse"
        assert code("POST", f"/purchase-orders/{row['id']}/receipts", receipt(row, place, 4)) == 409, "bin too small"
        assert code("POST", f"/purchase-orders/{row['id']}/receipts", {**receipt(row, place, 1), "lineId": draft["lines"][0]["id"]}) == 404, "line of another order"
        assert code("POST", f"/purchase-orders/{row['id']}/receipts", receipt(row, NOPE, 1)) == 404 and code("POST", f"/purchase-orders/{row['id']}/receipts", receipt(row, place, 0)) == 400

    def test_cancel_a_purchase_order(self):
        assert act(f"/purchase-orders/{new('purchase-orders')['id']}/cancel")["status"] == "cancelled"
        row = ordered_purchase()
        assert act(f"/purchase-orders/{row['id']}/cancel")["status"] == "cancelled"
        assert code("POST", f"/purchase-orders/{row['id']}/cancel") == 409 and code("POST", f"/purchase-orders/{row['id']}/order") == 409
        assert build_ids(get(f"/purchase-orders?supplierId={row['supplierId']}&status=cancelled")["items"]) == [row["id"]]


class TestStock:
    def test_a_movement_changes_bin_product_and_warehouse(self):
        place, item = new("bins"), new("products")["id"]
        row = fill(place["id"], item, 7)
        assert contains(row, {"binId": place["id"], "productId": item, "quantity": 7, "reason": "found"}) and is_date(row["createdAt"])
        made("/stock-movements", movement(place["id"], item, -3, "damage"))
        assert contains(get(f"/bins/{place['id']}"), {"used": 4, "free": 96}) and contains(get(f"/products/{item}"), {"stock": 4, "reserved": 0, "available": 4})
        assert contains(get(f"/bins/{place['id']}/stock"), [{"productId": item, "quantity": 4}])
        assert get(f"/warehouses/{place['warehouseId']}/stock") == [{"productId": item, "quantity": 4, "reserved": 0, "available": 4}]
        assert code("DELETE", f"/bins/{place['id']}") == 409 and code("DELETE", f"/products/{item}") == 409

    def test_movement_bodies_are_checked(self):
        place, item = new("bins")["id"], new("products")["id"]
        good = movement(place, item, 1)
        assert [code("POST", "/stock-movements", {**good, **change}) for change in ({"quantity": 0}, {"quantity": 1.5}, {"reason": "receipt"}, {"color": 1})] == [400] * 4
        assert code("POST", "/stock-movements", {**good, "binId": NOPE}) == 404 and code("POST", "/stock-movements", {**good, "productId": NOPE}) == 404
        assert code("GET", "/stock-movements?reason=magic") == 400 and code("GET", "/stock-movements?limit=0") == 400

    def test_stock_never_falls_below_zero_and_never_exceeds_the_bin(self):
        place, item, other = new("bins", capacity=10)["id"], new("products")["id"], new("products")["id"]
        fill(place, item, 6)
        assert code("POST", "/stock-movements", movement(place, item, -7)) == 409 and code("POST", "/stock-movements", movement(place, other, 5)) == 409
        assert code("POST", "/stock-movements", movement(place, other, 4)) == 201 and code("PATCH", f"/bins/{place}", {"capacity": 9}) == 409
        assert get(f"/bins/{place}")["free"] == 0

    def test_stock_lists_are_ordered_by_sku_without_empty_products(self):
        place, late, early, none = new("bins"), new("products", sku=u("Z"))["id"], new("products", sku=u("A"))["id"], new("products")["id"]
        for item in (late, early, none):
            fill(place["id"], item, 2)
        made("/stock-movements", movement(place["id"], none, -2))
        assert [s["productId"] for s in get(f"/bins/{place['id']}/stock")] == [early, late] == [s["productId"] for s in get(f"/warehouses/{place['warehouseId']}/stock")]
        assert code("GET", f"/bins/{NOPE}/stock") == 404 and code("GET", f"/warehouses/{NOPE}/stock") == 404

    def test_reserved_stock_cannot_leave_the_warehouse(self):
        row, place = stocked_order(quantity=6, stock=8)
        item = row["lines"][0]["productId"]
        act(f"/sales-orders/{row['id']}/confirm")
        assert contains(get(f"/products/{item}"), {"stock": 8, "reserved": 6, "available": 2})
        assert code("POST", "/stock-movements", movement(place["id"], item, -3)) == 409
        near, far = new("bins", warehouseId=place["warehouseId"])["id"], new("bins")["id"]
        send = lambda target, quantity: code("POST", "/transfers", {"productId": item, "fromBinId": place["id"], "toBinId": target, "quantity": quantity, **goods(item)})
        assert [send(far, 3), send(far, 2), send(near, 6)] == [409, 201, 201]

    def test_transfer(self):
        source, target, item = new("bins")["id"], new("bins", capacity=5)["id"], new("products")["id"]
        fill(source, item, 9)
        body = {"productId": item, "fromBinId": source, "toBinId": target, "quantity": 4, **goods(item)}
        row = made("/transfers", body)
        assert contains(row, body) and is_date(row["createdAt"]) and get(f"/transfers/{row['id']}") == row and code("GET", f"/transfers/{NOPE}") == 404
        assert [m["quantity"] for m in get(f"/stock-movements?productId={item}&reason=transfer")["items"]] in ([-4, 4], [4, -4])
        assert code("POST", "/transfers", {**body, "quantity": 2}) == 409, "target too small"
        assert code("POST", "/transfers", {**body, "toBinId": new("bins")["id"], "quantity": 6}) == 409, "not enough stock"
        assert code("POST", "/transfers", {**body, "toBinId": source}) == 409 and code("POST", "/transfers", {**body, "toBinId": NOPE}) == 404 and code("POST", "/transfers", {**body, "quantity": 0}) == 400
        assert (get(f"/bins/{source}")["used"], get(f"/bins/{target}")["used"]) == (5, 4)

    def test_stocktake_books_the_differences(self):
        place, item, other = new("bins"), new("products")["id"], new("products")["id"]
        fill(place["id"], item, 5)
        row = made("/stocktakes", {"warehouseId": place["warehouseId"]})
        assert contains(row, {"status": "open", "counts": []}) and code("POST", "/stocktakes", {"warehouseId": place["warehouseId"]}) == 409
        put = lambda what, counted: act(f"/stocktakes/{row['id']}/counts", {"binId": place["id"], "productId": what, "counted": counted, **goods(what)}, "PUT")
        put(item, 9)
        put(other, 2)
        assert contains(put(item, 3)["counts"], [{"productId": item, "expected": 5, "counted": 3, "difference": -2}, {"productId": other, "expected": 0, "counted": 2, "difference": 2}])
        assert act(f"/stocktakes/{row['id']}/close")["status"] == "closed" and get(f"/stocktakes/{row['id']}")["status"] == "closed"
        assert get(f"/products/{item}")["stock"] == 3 and get(f"/products/{other}")["stock"] == 2 and get(f"/stock-movements?binId={place['id']}&reason=stocktake")["total"] == 2
        assert code("POST", f"/stocktakes/{row['id']}/close") == 409 and code("PUT", f"/stocktakes/{row['id']}/counts", {"binId": place["id"], "productId": item, "counted": 1, **goods(item)}) == 409
        assert code("POST", "/stocktakes", {"warehouseId": place["warehouseId"]}) == 201

    def test_stocktake_that_breaks_a_rule_books_nothing(self):
        place, item, other = new("bins", capacity=10), new("products")["id"], new("products")["id"]
        fill(place["id"], item, 5)
        row = made("/stocktakes", {"warehouseId": place["warehouseId"]})["id"]
        for what, counted in ((item, 4), (other, 7)):
            act(f"/stocktakes/{row}/counts", {"binId": place["id"], "productId": what, "counted": counted, **goods(what)}, "PUT")
        assert code("POST", f"/stocktakes/{row}/close") == 409 and get(f"/stocktakes/{row}")["status"] == "open" and get(f"/products/{item}")["stock"] == 5

    def test_stocktake_ids_and_bodies_are_checked(self):
        place, item = new("bins"), new("products")["id"]
        row = made("/stocktakes", {"warehouseId": place["warehouseId"]})["id"]
        good = {"binId": place["id"], "productId": item, "counted": 1, **goods(item)}
        assert code("PUT", f"/stocktakes/{row}/counts", {**good, "counted": -1}) == 400 and code("PUT", f"/stocktakes/{row}/counts", {**good, "productId": NOPE}) == 404
        assert code("PUT", f"/stocktakes/{row}/counts", {**good, "binId": new("bins")["id"]}) == 409 and code("PUT", f"/stocktakes/{NOPE}/counts", good) == 404
        assert code("POST", "/stocktakes", {"warehouseId": NOPE}) == 404 and code("POST", "/stocktakes", {}) == 400


class TestSales:
    def test_quote_prices_are_fixed(self):
        item = new("products", price=333)["id"]
        row = new("quotes", customerId=new("customers", groupId=new("customer-groups", discountPercent=50)["id"])["id"], lines=[{"productId": item, "quantity": 3}])
        assert contains(row, {"status": "open", "net": 498, "lines": [{"productId": item, "quantity": 3, "price": 166}]})
        act(f"/products/{item}", {"price": 1}, "PATCH")
        assert get(f"/quotes/{row['id']}")["net"] == 498
        assert code("POST", "/quotes", quote(lines=[{"productId": item, "quantity": 1}] * 2)) == 400 and code("POST", "/quotes", quote(lines=[{"productId": NOPE, "quantity": 1}])) == 404

    def test_accept_makes_a_sales_order(self):
        item = new("products", price=200)["id"]
        row = new("quotes", lines=[{"productId": item, "quantity": 3}])
        act(f"/products/{item}", {"price": 1}, "PATCH")
        body = {"date": "2027-05-31", "warehouseId": new("warehouses")["id"], "shippingAddressId": new("addresses", customerId=row["customerId"])["id"]}
        assert code("POST", f"/quotes/{row['id']}/accept", {**body, "date": "2027-06-01"}) == 409 and code("POST", f"/quotes/{row['id']}/accept", {**body, "warehouseId": NOPE}) == 404
        assert code("POST", f"/quotes/{row['id']}/accept", {**body, "shippingAddressId": new("addresses")["id"]}) == 409 and code("POST", f"/quotes/{row['id']}/accept", {}) == 400
        status, sale = call("POST", f"/quotes/{row['id']}/accept", body)
        assert status == 201 and contains(sale, {**body, "quoteId": row["id"], "customerId": row["customerId"], "status": "draft", "net": 600, "tax": 114, "gross": 714}) and get(f"/sales-orders/{sale['id']}") == sale
        assert get(f"/quotes/{row['id']}")["status"] == "accepted" and code("POST", f"/quotes/{row['id']}/accept", body) == 409 and code("POST", f"/quotes/{row['id']}/decline") == 409

    def test_decline_a_quote(self):
        row = new("quotes")
        assert act(f"/quotes/{row['id']}/decline")["status"] == "declined" and code("POST", f"/quotes/{NOPE}/decline") == 404
        assert build_ids(get(f"/quotes?customerId={row['customerId']}&status=declined")["items"]) == [row["id"]] and get(f"/quotes?customerId={row['customerId']}&status=open")["total"] == 0

    def test_tax_is_rounded_down_per_line_and_fixed(self):
        rate = new("tax-rates", percent=19)["id"]
        items = [new("products", price=99, taxRateId=rate)["id"] for _ in range(2)]
        row = new("sales-orders", lines=[{"productId": item, "quantity": 1} for item in items])
        assert contains(row, {"net": 198, "tax": 36, "gross": 234, "quoteId": None, "status": "draft"}) and contains(row["lines"][0], {"price": 99, "taxPercent": 19, "shipped": 0})
        act(f"/tax-rates/{rate}", {"percent": 0}, "PATCH")
        assert get(f"/sales-orders/{row['id']}")["tax"] == 36

    def test_sales_order_is_refused(self):
        assert code("POST", "/sales-orders", order(customerId=new("customers", blocked=True)["id"])) == 409, "blocked customer"
        assert code("POST", "/sales-orders", order(shippingAddressId=new("addresses")["id"])) == 409, "address of another customer"
        row = new("addresses", kind="billing")
        assert code("POST", "/sales-orders", order(customerId=row["customerId"], shippingAddressId=row["id"])) == 409, "billing address"
        item = new("products", **({"status": "discontinued"} if CHANGED else {"discontinued": True}))["id"]
        assert code("POST", "/sales-orders", order(lines=[{"productId": item, "quantity": 1}])) == 409, "discontinued product"
        assert code("POST", "/sales-orders", order(lines=[{"productId": new("products")["id"], "quantity": 1}] * 2)) == 400, "product twice"

    def test_confirm_reserves_and_cancel_releases(self):
        row, place = stocked_order(quantity=6, stock=10)
        item = row["lines"][0]["productId"]
        second = new("sales-orders", warehouseId=place["warehouseId"], lines=[{"productId": item, "quantity": 5}])
        assert act(f"/sales-orders/{row['id']}/confirm")["status"] == "confirmed" and code("POST", f"/sales-orders/{row['id']}/confirm") == 409
        assert get(f"/warehouses/{place['warehouseId']}/stock") == [{"productId": item, "quantity": 10, "reserved": 6, "available": 4}]
        assert code("POST", f"/sales-orders/{second['id']}/confirm") == 409
        assert act(f"/sales-orders/{row['id']}/cancel")["status"] == "cancelled" and act(f"/sales-orders/{second['id']}/confirm")["status"] == "confirmed"
        assert code("POST", f"/sales-orders/{row['id']}/cancel") == 409 and code("POST", f"/sales-orders/{NOPE}/confirm") == 404

    def test_confirm_counts_only_the_stock_of_its_warehouse(self):
        row, _place = stocked_order(quantity=2, stock=1)
        fill(new("bins")["id"], row["lines"][0]["productId"], 50)
        assert code("POST", f"/sales-orders/{row['id']}/confirm") == 409

    def test_confirm_respects_the_credit_limit(self):
        buyer = new("customers", creditLimit=2500)["id"]
        rows = [stocked_order(quantity=1, price=1000, percent=0, customerId=buyer) for _ in range(3)]
        act(f"/sales-orders/{rows[0][0]['id']}/confirm")
        act(f"/sales-orders/{rows[1][0]['id']}/confirm")
        assert code("POST", f"/sales-orders/{rows[2][0]['id']}/confirm") == 409
        made("/shipments", shipment(rows[0][0], rows[0][1]["id"], 1))
        assert code("POST", f"/sales-orders/{rows[2][0]['id']}/confirm") == 409, "a shipped order without an invoice counts"
        bill = new("invoices", orderId=rows[0][0]["id"])
        assert code("POST", f"/sales-orders/{rows[2][0]['id']}/confirm") == 409, "an open invoice counts"
        new("payments", invoiceId=bill["id"], amount=500)
        assert act(f"/sales-orders/{rows[2][0]['id']}/confirm")["status"] == "confirmed"

    def test_a_customer_blocked_later_cannot_confirm(self):
        row, _place = stocked_order()
        act(f"/customers/{row['customerId']}", {"blocked": True}, "PATCH")
        assert code("POST", f"/sales-orders/{row['id']}/confirm") == 409

    def test_shipment_in_parts(self):
        row, place = stocked_order(quantity=5, stock=10)
        item = row["lines"][0]["productId"]
        assert code("POST", "/shipments", shipment(row, place["id"], 1)) == 409, "draft"
        act(f"/sales-orders/{row['id']}/confirm")
        first = made("/shipments", shipment(row, place["id"], 2))
        assert contains(first, {"orderId": row["id"], "lines": [{"orderLineId": row["lines"][0]["id"], "productId": item, "binId": place["id"], "quantity": 2}]}) and is_date(first["createdAt"]) and get(f"/shipments/{first['id']}") == first
        after = get(f"/sales-orders/{row['id']}")
        assert after["status"] == "confirmed" and after["lines"][0]["shipped"] == 2 and contains(get(f"/products/{item}"), {"stock": 8, "reserved": 3})
        assert code("POST", f"/sales-orders/{row['id']}/cancel") == 409 and code("POST", "/shipments", shipment(row, place["id"], 4)) == 409
        second = made("/shipments", shipment(row, place["id"], 3))
        assert get(f"/sales-orders/{row['id']}")["status"] == "shipped" and contains(get(f"/products/{item}"), {"stock": 5, "reserved": 0})
        assert build_ids(get(f"/shipments?orderId={row['id']}")["items"]) == [first["id"], second["id"]] and get(f"/stock-movements?productId={item}&reason=shipment")["total"] == 2

    def test_a_shipment_can_empty_the_warehouse_from_two_bins(self):
        row, place = stocked_order(quantity=5, stock=3)
        entry, more = row["lines"][0], new("bins", warehouseId=place["warehouseId"])["id"]
        fill(more, entry["productId"], 2)
        act(f"/sales-orders/{row['id']}/confirm")
        body = shipment(row, place["id"], 3)
        body["lines"] += shipment(row, more, 2)["lines"]
        made("/shipments", body)
        assert get(f"/sales-orders/{row['id']}")["status"] == "shipped" and get(f"/warehouses/{place['warehouseId']}/stock") == []

    def test_shipment_is_refused(self):
        row, place = stocked_order(quantity=5, stock=3)
        entry = row["lines"][0]
        far, empty = new("bins")["id"], new("bins", warehouseId=place["warehouseId"])["id"]
        fill(far, entry["productId"], 9)
        fill(empty, entry["productId"], 2)
        act(f"/sales-orders/{row['id']}/confirm")
        assert code("POST", "/shipments", shipment(row, far, 1)) == 409, "bin of another warehouse"
        assert code("POST", "/shipments", shipment(row, place["id"], 4)) == 409, "too little in the bin"
        assert code("POST", "/shipments", shipment(row, NOPE, 1)) == 404 and code("POST", "/shipments", {**shipment(row, place["id"], 1), "orderId": NOPE}) == 404
        assert code("POST", "/shipments", {**shipment(row, place["id"], 1), "lines": shipment(stocked_order()[0], place["id"], 1)["lines"]}) == 404, "line of another order"
        twice = shipment(row, place["id"], 1)
        assert code("POST", "/shipments", {**twice, "lines": twice["lines"] * 2}) == 400 and code("POST", "/shipments", {**twice, "lines": []}) == 400
        split = {**twice, "lines": shipment(row, place["id"], 3)["lines"] + shipment(row, empty, 3)["lines"]}
        assert code("POST", "/shipments", split) == 409 and get(f"/bins/{place['id']}")["used"] == 3, "nothing is booked"

    def test_returns(self):
        row, place = stocked_order(quantity=3, stock=3)
        item = row["lines"][0]["productId"]
        act(f"/sales-orders/{row['id']}/confirm")
        sent = made("/shipments", shipment(row, place["id"], 3))["id"]
        body = {"shipmentId": sent, "productId": item, "binId": place["id"], "quantity": 2, "reason": "Too big", **goods(item)}
        back = made("/returns", body)
        assert contains(back, body) and get(f"/returns/{back['id']}") == back and code("GET", f"/returns/{NOPE}") == 404
        assert get(f"/products/{item}")["stock"] == 2 and get(f"/stock-movements?productId={item}&reason=return")["total"] == 1 and get(f"/sales-orders/{row['id']}")["status"] == "shipped"
        assert code("POST", "/returns", body) == 409, "more than shipped"
        other = new("products")["id"]
        assert code("POST", "/returns", {**body, "productId": other, "quantity": 1, **goods(other)}) == 409, "product not in the shipment"
        assert code("POST", "/returns", {**body, "quantity": 0}) == 400 and code("POST", "/returns", {**body, "shipmentId": NOPE}) == 404
        assert code("POST", "/returns", {**body, "quantity": 1, "binId": full_bin()}) == 409, "bin is full"


def full_bin() -> str:
    place = new("bins", capacity=1)["id"]
    fill(place, new("products")["id"], 1)
    return place


class TestInvoicing:
    def test_invoice_amounts_and_state(self):
        sale = shipped_order(quantity=3, price=105, percent=7)
        row = new("invoices", orderId=sale["id"])
        assert contains(row, {"orderId": sale["id"], "customerId": sale["customerId"], "net": 315, "tax": 22, "gross": 337, "paid": 0, "credited": 0, "open": 337, "status": "open"})
        assert get(f"/customers/{sale['customerId']}")["openBalance"] == 337 and code("POST", "/invoices", invoice(orderId=sale["id"])) == 409
        paid = new("payments", invoiceId=row["id"], amount=300)
        assert code("POST", "/payments", payment(invoiceId=row["id"], amount=38)) == 409 and code("POST", "/credit-notes", credit(invoiceId=row["id"], amount=38)) == 409
        new("credit-notes", invoiceId=row["id"], amount=37)
        assert contains(get(f"/invoices/{row['id']}"), {"paid": 300, "credited": 37, "open": 0, "status": "paid"}) and get(f"/customers/{sale['customerId']}")["openBalance"] == 0
        assert code("DELETE", f"/payments/{paid['id']}") == 204 and contains(get(f"/invoices/{row['id']}"), {"paid": 0, "open": 300, "status": "open"})

    def test_invoice_needs_a_shipped_order(self):
        assert code("POST", "/invoices", invoice(orderId=stocked_order()[0]["id"])) == 409

    def test_invoice_numbers_count_per_year(self):
        def bill(year):
            return new("invoices", date=f"{year}-02-01", dueDate=f"{year}-02-02")["number"]
        assert [bill(2041), bill(2042), bill(2041)] == ["INV-2041-0001", "INV-2042-0001", "INV-2041-0002"]

    def test_invoices_filter_by_customer_status_and_overdue(self):
        buyer = new("customers")["id"]
        first, second = (new("invoices", orderId=shipped_order(customerId=buyer)["id"], date="2027-06-01", dueDate=due) for due in ("2027-06-10", "2027-06-20"))
        ask = lambda query: build_ids(get(f"/invoices?customerId={buyer}{query}")["items"])
        assert ask("") == [first["id"], second["id"]] and ask("&overdueOn=2027-06-20") == [first["id"]] and ask("&overdueOn=2027-06-21") == [first["id"], second["id"]]
        new("payments", invoiceId=first["id"], amount=first["open"])
        assert ask("&status=paid") == [first["id"]] and ask("&overdueOn=2027-06-21") == [second["id"]] and code("GET", "/invoices?overdueOn=2027-02-30") == 400


class TestProjects:
    def test_project_states(self):
        row = new("projects")
        assert contains(row, {"status": "active", "spentMinutes": 0, "cost": 0})
        go = lambda verb: call("POST", f"/projects/{row['id']}/{verb}")
        assert go("resume")[0] == 409 and go("hold")[1]["status"] == "on_hold" and go("hold")[0] == 409
        assert code("POST", "/tasks", task(projectId=row["id"])) == 409 and go("resume")[1]["status"] == "active"
        new("tasks", projectId=row["id"])
        assert go("close")[0] == 409
        other = new("projects", customerId=row["customerId"])
        assert act(f"/projects/{other['id']}/close")["status"] == "closed" and code("POST", f"/projects/{other['id']}/hold") == 409
        assert build_ids(get(f"/projects?customerId={row['customerId']}&status=closed")["items"]) == [other["id"]]

    def test_task_states(self):
        row = new("tasks")
        go = lambda verb: call("POST", f"/tasks/{row['id']}/{verb}")
        assert row["status"] == "todo" and go("start")[0] == 409, "no assignee"
        act(f"/tasks/{row['id']}", {"assigneeId": new("employees")["id"]}, "PATCH")
        assert go("finish")[0] == 409 and go("start")[1]["status"] == "doing" and go("start")[0] == 409
        assert go("reopen")[0] == 409 and go("finish")[1]["status"] == "done" and go("reopen")[1]["status"] == "todo"
        act(f"/projects/{row['projectId']}/hold")
        assert go("start")[0] == 409 and code("POST", f"/tasks/{NOPE}/start") == 404

    def test_milestone_progress_and_foreign_milestone(self):
        row = new("milestones")
        keep = {"projectId": row["projectId"], "milestoneId": row["id"]}
        assert row["progress"] == 0
        first = doing_task(**keep)
        new("tasks", **keep), new("tasks", **keep)
        act(f"/tasks/{first['id']}/finish")
        assert get(f"/milestones/{row['id']}")["progress"] == 33 and code("DELETE", f"/milestones/{row['id']}") == 409
        assert code("POST", "/tasks", task(milestoneId=row["id"])) == 409 and code("PATCH", f"/tasks/{new('tasks')['id']}", {"milestoneId": row["id"]}) == 409

    def test_prerequisites(self):
        base = new("projects")["id"]
        worker = new("employees")["id"]
        last, zeta, alpha = (new("tasks", projectId=base, assigneeId=worker, title=title) for title in ("Last", "Zeta", "Alpha"))
        put = lambda one, two: call("PUT", f"/tasks/{one['id']}/prerequisites/{two['id']}")
        assert put(last, zeta)[0] == 200 and build_ids(put(last, alpha)[1]) == [alpha["id"], zeta["id"]] and build_ids(put(last, alpha)[1]) == [alpha["id"], zeta["id"]]
        assert put(zeta, alpha)[0] == 200 and [put(alpha, last)[0], put(alpha, alpha)[0], put(last, new("tasks"))[0], put(last, {"id": NOPE})[0]] == [409, 409, 409, 404]
        assert code("POST", f"/tasks/{last['id']}/start") == 409 and code("DELETE", f"/tasks/{alpha['id']}") == 409
        for row in (alpha, zeta):
            act(f"/tasks/{row['id']}/start"), act(f"/tasks/{row['id']}/finish")
        assert act(f"/tasks/{last['id']}/start")["status"] == "doing" and [t["status"] for t in get(f"/tasks/{last['id']}/prerequisites")] == ["done", "done"]
        assert code("DELETE", f"/tasks/{last['id']}/prerequisites/{zeta['id']}") == 204 and code("DELETE", f"/tasks/{last['id']}/prerequisites/{zeta['id']}") == 404
        assert code("GET", f"/tasks/{NOPE}/prerequisites") == 404

    def test_time_entry_cost_keeps_the_rate(self):
        worker = new("employees", hourlyRate=1001)["id"]
        row = new("time-entries", employeeId=worker, minutes=90)
        assert row["cost"] == 1501
        act(f"/employees/{worker}", {"hourlyRate": 1}, "PATCH")
        assert act(f"/time-entries/{row['id']}", {"minutes": 60}, "PATCH")["cost"] == 1001
        parent = get(f"/projects/{get('/tasks/' + row['taskId'])['projectId']}")
        assert (parent["spentMinutes"], parent["cost"]) == (60, 1001)

    def test_time_entry_is_refused(self):
        assert code("POST", "/time-entries", time_entry(taskId=new("tasks")["id"])) == 409, "task is not doing"
        first = new("time-entries", minutes=1000)
        keep = {"taskId": first["taskId"], "employeeId": first["employeeId"]}
        assert code("POST", "/time-entries", time_entry(**keep, minutes=441)) == 409 and code("POST", "/time-entries", time_entry(**keep, minutes=440)) == 201
        assert code("PATCH", f"/time-entries/{first['id']}", {"minutes": 1001}) == 409 and code("PATCH", f"/time-entries/{first['id']}", {"minutes": 1000}) == 200
        away = new("absences", employeeId=first["employeeId"], **{"from": "2027-07-05", "to": "2027-07-06"})
        assert code("POST", "/time-entries", time_entry(**keep, date="2027-07-05")) == 201, "only requested"
        act(f"/absences/{away['id']}/approve")
        assert code("POST", "/time-entries", time_entry(**keep, date="2027-07-06")) == 409, "approved absence"

    def test_time_entries_filter_by_dates(self):
        first = new("time-entries", date="2027-07-01")
        keep = {"taskId": first["taskId"], "employeeId": first["employeeId"]}
        second, third = new("time-entries", **keep, date="2027-07-02"), new("time-entries", **keep, date="2027-07-03")
        ask = lambda query: build_ids(get(f"/time-entries?taskId={first['taskId']}{query}")["items"])
        assert ask("&from=2027-07-02") == [second["id"], third["id"]] and ask("&from=2027-07-02&to=2027-07-02") == [second["id"]] and code("GET", "/time-entries?from=soon") == 400


def policy(priority: str, hours: int) -> dict:
    """Policies are few and shared: an old one for the priority goes first."""
    for old in get("/sla-policies?limit=100")["items"]:
        if old["priority"] == priority:
            assert code("DELETE", f"/sla-policies/{old['id']}") == 204
    return made("/sla-policies", {"priority": priority, "responseHours": hours})


def moment(text: str) -> str:
    """An instant without the fraction and the zone, so 08:00:00Z and 08:00:00.000Z are the same."""
    return str(text).replace("Z", "").replace("+00:00", "").split(".")[0]


class TestSupport:
    @pytest.mark.parametrize("start,months,until", [("2027-01-31", 1, "2027-02-28"), ("2027-10-31", 4, "2028-02-29"), ("2027-05-15", 0, "2027-05-15"), ("2027-12-01", 24, "2029-12-01")])
    def test_warranty(self, start, months, until):
        assert new("equipment", installedOn=start, warrantyMonths=months)["warrantyUntil"] == until

    def test_maintenance_plan(self):
        row = new("maintenance-plans", everyDays=30, lastDoneOn="2027-02-01")
        ask = lambda day: get(f"/maintenance-plans?equipmentId={row['equipmentId']}&dueOn={day}")["total"]
        assert row["nextDueOn"] == "2027-03-03" and (ask("2027-03-02"), ask("2027-03-03")) == (0, 1)
        assert contains(act(f"/maintenance-plans/{row['id']}/done", {"date": "2027-03-10"}), {"lastDoneOn": "2027-03-10", "nextDueOn": "2027-04-09"})
        assert code("POST", f"/maintenance-plans/{row['id']}/done", {"date": "2027-03-09"}) == 409 and code("POST", f"/maintenance-plans/{row['id']}/done", {}) == 400

    def test_sla_policy(self):
        row = policy("low", 5)
        assert code("POST", "/sla-policies", {"priority": "low", "responseHours": 9}) == 409 and code("POST", "/sla-policies", {"priority": "low", "responseHours": 0}) == 400
        assert act(f"/sla-policies/{row['id']}", {"responseHours": 6}, "PATCH")["responseHours"] == 6 and get(f"/sla-policies/{row['id']}")["priority"] == "low"
        assert code("DELETE", f"/sla-policies/{row['id']}") == 204 and new("support-tickets", priority="low")["dueAt"] is None

    def test_due_time_of_a_ticket(self):
        rule = policy("high", 20)
        policy("urgent", 2)
        row = new("support-tickets", priority="high")
        assert moment(row["openedAt"]) == "2027-03-01T08:00:00" and moment(row["dueAt"]) == "2027-03-02T04:00:00"
        act(f"/sla-policies/{rule['id']}", {"responseHours": 1}, "PATCH")
        assert moment(act(f"/support-tickets/{row['id']}", {"subject": "Still"}, "PATCH")["dueAt"]) == "2027-03-02T04:00:00"
        assert moment(act(f"/support-tickets/{row['id']}", {"priority": "urgent"}, "PATCH")["dueAt"]) == "2027-03-01T10:00:00"

    def test_ticket_states(self):
        row, worker = new("support-tickets"), new("employees")["id"]
        go = lambda verb, body=None: call("POST", f"/support-tickets/{row['id']}/{verb}", body)
        assert contains(row, {"status": "open", "assigneeId": None}) and go("resolve")[0] == 409
        assert go("assign", {"employeeId": new("employees", active=False)["id"]})[0] == 409 and go("assign", {"employeeId": NOPE})[0] == 404 and go("assign", {})[0] == 400
        assert contains(go("assign", {"employeeId": worker})[1], {"status": "in_progress", "assigneeId": worker}) and code("DELETE", f"/employees/{worker}") == 409
        assert build_ids(get(f"/support-tickets?assigneeId={worker}&status=in_progress&priority=normal")["items"]) == [row["id"]]
        assert go("close")[0] == 409 and go("resolve")[1]["status"] == "resolved" and go("assign", {"employeeId": worker})[0] == 409
        assert go("reopen")[1]["status"] == "in_progress" and go("resolve")[0] == 200 and go("close")[1]["status"] == "closed"
        assert code("PATCH", f"/support-tickets/{row['id']}", {"subject": "X"}) == 409 and go("comments", {"text": "Late"})[0] == 409 and go("reopen")[0] == 409

    def test_equipment_of_a_ticket(self):
        own = new("equipment")
        assert new("support-tickets", customerId=own["customerId"], equipmentId=own["id"])["equipmentId"] == own["id"] and code("DELETE", f"/equipment/{own['id']}") == 409
        assert code("POST", "/support-tickets", ticket(equipmentId=own["id"])) == 409

    def test_comments(self):
        row, worker = new("support-tickets")["id"], new("employees")["id"]
        first = made(f"/support-tickets/{row}/comments", {"text": "Hi"})
        second = made(f"/support-tickets/{row}/comments", {"text": "Look", "employeeId": worker, "internal": True})
        assert contains(first, {"ticketId": row, "text": "Hi", "employeeId": None, "internal": False}) and is_date(first["createdAt"]) and contains(second, {"employeeId": worker, "internal": True})
        assert get(f"/support-tickets/{row}/comments") == [first, second] and code("DELETE", f"/employees/{worker}") == 409
        assert [code("POST", f"/support-tickets/{row}/comments", body) for body in ({"text": ""}, {"text": "x" * 1001}, {}, {"text": "a", "color": 1})] == [400] * 4
        assert code("POST", f"/support-tickets/{row}/comments", {"text": "a", "employeeId": NOPE}) == 404 and code("POST", f"/support-tickets/{NOPE}/comments", {"text": "a"}) == 404 and code("GET", f"/support-tickets/{NOPE}/comments") == 404

    def test_tags(self):
        row, late, early = new("support-tickets"), made("/tags", {"name": u("Zoo ")}), made("/tags", {"name": u("Ant ")})
        put = lambda which: act(f"/support-tickets/{row['id']}/tags/{which['id']}", None, "PUT")
        put(late), put(early)
        assert build_ids(put(late)) == [early["id"], late["id"]] == build_ids(get(f"/support-tickets/{row['id']}/tags"))
        assert build_ids(get(f"/support-tickets?tagId={late['id']}")["items"]) == [row["id"]]
        assert code("DELETE", f"/support-tickets/{row['id']}/tags/{early['id']}") == 204 and code("DELETE", f"/support-tickets/{row['id']}/tags/{early['id']}") == 404
        assert code("DELETE", f"/tags/{late['id']}") == 204 and get(f"/support-tickets/{row['id']}/tags") == []
        assert code("PUT", f"/support-tickets/{row['id']}/tags/{NOPE}") == 404 and code("GET", f"/support-tickets/{NOPE}/tags") == 404


class TestReports:
    def test_revenue(self):
        big, small = shipped_order(quantity=2, price=5000, percent=10), shipped_order(quantity=1, price=300, percent=0)
        for sale in (small, big):
            new("invoices", orderId=sale["id"], date="2051-03-05", dueDate="2051-03-31")
        rows = get("/reports/revenue?from=2051-03-05&to=2051-03-05")
        assert [(r["customerId"], r["invoices"], r["net"], r["gross"]) for r in rows] == [(big["customerId"], 1, 10000, 11000), (small["customerId"], 1, 300, 300)] and rows[0]["name"] == get(f"/customers/{big['customerId']}")["name"]
        assert get("/reports/revenue?from=2051-03-06&to=2051-03-31") == []

    @pytest.mark.parametrize("path", ["revenue", "revenue?from=2027-01-01", "revenue?from=2027-02-01&to=2027-01-01", "receivables", "receivables?on=now", "stock-value", "workload?from=2027-01-01&to=2027-01-02", "workload?employeeId=x&from=2027-02-01&to=2027-01-01"])
    def test_a_missing_or_broken_query_answers_400(self, path):
        assert code("GET", f"/reports/{path}") == 400

    def test_receivables(self):
        buyer = new("customers")["id"]
        first, second = (new("invoices", orderId=shipped_order(customerId=buyer, percent=0)["id"], date="2027-06-01", dueDate=due) for due in ("2027-06-10", "2027-06-20"))
        new("payments", invoiceId=first["id"], amount=500)
        answer = get("/reports/receivables?on=2027-06-20")
        own = [c for c in answer["customers"] if c["customerId"] == buyer]
        assert len(own) == 1 and contains(own[0], {"open": 3500, "overdue": 1500}) and [c["name"] for c in answer["customers"]] == sorted(c["name"] for c in answer["customers"])
        assert (answer["open"], answer["overdue"]) == (sum(c["open"] for c in answer["customers"]), sum(c["overdue"] for c in answer["customers"]))
        new("payments", invoiceId=first["id"], amount=1500), new("payments", invoiceId=second["id"], amount=2000)
        assert buyer not in [c["customerId"] for c in get("/reports/receivables?on=2027-06-20")["customers"]]

    def test_low_stock_counts_what_is_available(self):
        row, place = stocked_order(quantity=4, stock=10)
        item = row["lines"][0]["productId"]
        act(f"/products/{item}", {"minStock": 8}, "PATCH")
        find = lambda: [p for p in get("/reports/low-stock") if p["productId"] == item]
        assert find() == []
        act(f"/sales-orders/{row['id']}/confirm")
        assert find() == [{"productId": item, "sku": get(f"/products/{item}")["sku"], "available": 6, "minStock": 8, "missing": 2}]
        skus = [p["sku"] for p in get("/reports/low-stock")]
        assert skus == sorted(skus)

    def test_stock_value(self):
        place, late, early = new("bins"), new("products", sku=u("Z"), price=5)["id"], new("products", sku=u("A"), price=7)["id"]
        fill(place["id"], late, 3), fill(place["id"], early, 2)
        assert get(f"/reports/stock-value?warehouseId={place['warehouseId']}") == {"warehouseId": place["warehouseId"], "items": [{"productId": early, "quantity": 2, "value": 14}, {"productId": late, "quantity": 3, "value": 15}], "total": 29}
        assert code("GET", f"/reports/stock-value?warehouseId={NOPE}") == 404

    def test_workload(self):
        worker = new("employees", hourlyRate=600)["id"]
        late, early = new("projects", name=u("Z")), new("projects", name=u("A"))
        for parent, day, minutes in ((late, "2027-08-01", 60), (early, "2027-08-02", 30), (late, "2027-08-03", 15), (late, "2027-08-04", 99)):
            new("time-entries", employeeId=worker, taskId=doing_task(projectId=parent["id"])["id"], date=day, minutes=minutes)
        assert get(f"/reports/workload?employeeId={worker}&from=2027-08-01&to=2027-08-03") == {"employeeId": worker, "minutes": 105, "cost": 1050, "projects": [{"projectId": early["id"], "name": early["name"], "minutes": 30}, {"projectId": late["id"], "name": late["name"], "minutes": 75}]}
        assert code("GET", f"/reports/workload?employeeId={NOPE}&from=2027-08-01&to=2027-08-03") == 404
