"""Black-box acceptance check of TASK.md against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import build_unique, call, is_date


def create_book(copies: int = 1) -> dict:
    return call("POST", "/books", {"title": "Dune", "author": "Frank Herbert", "isbn": build_unique(), "copies": copies})[1]


def create_member() -> dict:
    return call("POST", "/members", {"name": "Ada", "email": f"ada{build_unique()}@example.org"})[1]


def lend(book_id: str, member_id: str) -> tuple[int, object]:
    return call("POST", "/loans", {"bookId": book_id, "memberId": member_id})


def contains(actual: dict, expected: dict) -> bool:
    return isinstance(actual, dict) and all(actual.get(key) == value for key, value in expected.items())


class TestBooks:
    def test_create_answers_201_with_the_book_and_available_equal_copies(self):
        status, book = call("POST", "/books", {"title": "Dune", "author": "Frank Herbert", "isbn": build_unique(), "copies": 2})
        assert status == 201
        assert isinstance(book["id"], str)
        assert contains(book, {"title": "Dune", "author": "Frank Herbert", "copies": 2, "available": 2})

    def test_13_digit_isbn_is_accepted(self):
        assert call("POST", "/books", {"title": "A", "author": "B", "isbn": f"123{build_unique()}", "copies": 1})[0] == 201

    def test_duplicate_isbn_answers_409(self):
        isbn = build_unique()
        call("POST", "/books", {"title": "A", "author": "B", "isbn": isbn, "copies": 1})
        assert call("POST", "/books", {"title": "C", "author": "D", "isbn": isbn, "copies": 1})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"title": "", "author": "B", "isbn": "1234567890", "copies": 1}, id="empty title"),
        pytest.param({"title": "A", "isbn": "1234567890", "copies": 1}, id="missing author"),
        pytest.param({"title": "A", "author": "B", "isbn": "12345678901", "copies": 1}, id="isbn with 11 digits"),
        pytest.param({"title": "A", "author": "B", "isbn": "12345678X0", "copies": 1}, id="isbn with letters"),
        pytest.param({"title": "A", "author": "B", "isbn": "1234567890", "copies": 0}, id="copies 0"),
        pytest.param({"title": "A", "author": "B", "isbn": "1234567890", "copies": 1.5}, id="copies not an integer"),
        pytest.param({"title": "A", "author": "B", "isbn": "1234567890", "copies": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/books", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_book(self):
        created = create_book()
        status, books = call("GET", "/books")
        assert status == 200
        assert isinstance(books, list)
        assert any(book["id"] == created["id"] for book in books)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_book()
        assert contains(call("GET", f"/books/{created['id']}")[1], {"id": created["id"], "isbn": created["isbn"]})
        assert call("GET", "/books/does-not-exist")[0] == 404

    def test_delete_answers_204_then_404(self):
        created = create_book()
        assert call("DELETE", f"/books/{created['id']}")[0] == 204
        assert call("GET", f"/books/{created['id']}")[0] == 404
        assert call("DELETE", f"/books/{created['id']}")[0] == 404


class TestMembers:
    def test_create_answers_201_with_id_name_email(self):
        status, member = call("POST", "/members", {"name": "Ada", "email": f"ada{build_unique()}@example.org"})
        assert status == 201
        assert isinstance(member["id"], str)
        assert member["name"] == "Ada"

    def test_duplicate_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/members", {"name": "A", "email": email})
        assert call("POST", "/members", {"name": "B", "email": email})[0] == 409

    def test_invalid_email_answers_400(self):
        assert call("POST", "/members", {"name": "A", "email": "not-an-email"})[0] == 400

    def test_get_by_id_answers_200_unknown_404(self):
        created = create_member()
        assert contains(call("GET", f"/members/{created['id']}")[1], {"id": created["id"], "email": created["email"]})
        assert call("GET", "/members/nope")[0] == 404

    def test_loans_of_an_unknown_member_answer_404(self):
        assert call("GET", "/members/nope/loans")[0] == 404


class TestLoans:
    def test_lend_answers_201_with_an_active_loan_and_lowers_available(self):
        book, member = create_book(2), create_member()
        status, loan = lend(book["id"], member["id"])
        assert status == 201
        assert contains(loan, {"bookId": book["id"], "memberId": member["id"], "returnedAt": None})
        assert is_date(loan["loanedAt"])
        assert call("GET", f"/books/{book['id']}")[1]["available"] == 1

    def test_unknown_book_or_member_answers_404(self):
        book, member = create_book(), create_member()
        assert lend("nope", member["id"])[0] == 404
        assert lend(book["id"], "nope")[0] == 404

    def test_missing_book_id_answers_400(self):
        assert call("POST", "/loans", {"memberId": "x"})[0] == 400

    def test_no_copy_left_answers_409(self):
        book, first, second = create_book(1), create_member(), create_member()
        assert lend(book["id"], first["id"])[0] == 201
        assert lend(book["id"], second["id"])[0] == 409

    def test_a_fourth_active_loan_answers_409(self):
        member = create_member()
        for _ in range(3):
            assert lend(create_book()["id"], member["id"])[0] == 201
        assert lend(create_book()["id"], member["id"])[0] == 409

    def test_member_loans_list_only_active_loans(self):
        member = create_member()
        kept = lend(create_book()["id"], member["id"])[1]
        returned = lend(create_book()["id"], member["id"])[1]
        call("POST", f"/loans/{returned['id']}/return")
        status, loans = call("GET", f"/members/{member['id']}/loans")
        assert status == 200
        assert [loan["id"] for loan in loans] == [kept["id"]]

    def test_return_answers_200_with_returned_at_frees_the_copy_second_return_409(self):
        book, member = create_book(1), create_member()
        loan = lend(book["id"], member["id"])[1]
        status, back = call("POST", f"/loans/{loan['id']}/return")
        assert status == 200
        assert is_date(back["returnedAt"])
        assert call("GET", f"/books/{book['id']}")[1]["available"] == 1
        assert call("POST", f"/loans/{loan['id']}/return")[0] == 409

    def test_return_of_an_unknown_loan_answers_404(self):
        assert call("POST", "/loans/nope/return")[0] == 404

    def test_a_book_with_an_active_loan_cannot_be_deleted(self):
        book, member = create_book(), create_member()
        lend(book["id"], member["id"])
        assert call("DELETE", f"/books/{book['id']}")[0] == 409


class TestOrderOfChecks:
    def test_a_broken_book_body_with_a_taken_isbn_answers_400(self):
        taken = create_book()
        assert call("POST", "/books", {"title": "", "author": "B", "isbn": taken["isbn"], "copies": 1})[0] == 400

    def test_a_broken_member_body_with_a_taken_email_answers_400(self):
        taken = create_member()
        assert call("POST", "/members", {"name": "", "email": taken["email"]})[0] == 400

    def test_an_unknown_book_for_a_member_with_three_active_loans_answers_404(self):
        member = create_member()
        for _ in range(3):
            lend(create_book()["id"], member["id"])
        assert lend("nope", member["id"])[0] == 404
