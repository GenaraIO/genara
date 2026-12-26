"""Black-box acceptance check of TASK.md against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import call


class TestGreetings:
    @pytest.mark.parametrize("name", ["Ada", "Grace"])
    def test_greeting_answers_200_with_the_name(self, name):
        assert call("GET", f"/greetings/{name}") == (200, {"message": f"Hello, {name}!"})


class TestSums:
    @pytest.mark.parametrize("a, b", [(2, 3), (-5, 5), (0, 0)])
    def test_sum_answers_200_with_the_sum(self, a, b):
        assert call("POST", "/sums", {"a": a, "b": b}) == (200, {"sum": a + b})

    @pytest.mark.parametrize("body", [
        pytest.param({"a": 1}, id="missing b"),
        pytest.param({"a": "1", "b": 2}, id="a is a string"),
        pytest.param({"a": 1.5, "b": 2}, id="a is not an integer"),
        pytest.param({"a": 1, "b": 2, "c": 3}, id="unknown field"),
        pytest.param({}, id="empty body"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/sums", body)[0] == 400
