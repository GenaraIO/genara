"""Black-box acceptance check of task/TASK.md against a running server at BASE_URL. The agent never sees this file."""

import os

os.environ.setdefault("ERP_LEVEL", "1")
# The star brings the shared tests in; pytest collects them here.
from erp_rules import *


class TestDiscontinued:
    def test_products_filter_by_discontinued(self):
        row = new("products", discontinued=True)
        assert get(f"/products?categoryId={row['categoryId']}&discontinued=true")["total"] == 1
        assert get(f"/products?categoryId={row['categoryId']}&discontinued=false")["total"] == 0 and code("GET", "/products?discontinued=2") == 400

    def test_low_stock_leaves_discontinued_products_out(self):
        row = new("products", minStock=5, discontinued=True)
        assert row["id"] not in [p["productId"] for p in get("/reports/low-stock")]

    def test_a_draft_purchase_order_can_be_ordered(self):
        row = new("purchase-orders")
        assert act(f"/purchase-orders/{row['id']}/order")["status"] == "ordered" and code("POST", f"/purchase-orders/{row['id']}/order") == 409
