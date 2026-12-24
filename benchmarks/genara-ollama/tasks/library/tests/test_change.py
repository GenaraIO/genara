"""Black-box acceptance check of TASK.md as changed by task/CHANGE.md, against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import build_unique, call, is_date, contains, build_ids


def build_unique_code() -> str:
    """Branch code: "B" plus the unique number in base 36, at most 8 uppercase letters or digits."""
    number, digits = int(build_unique()), ""
    while number:
        number, rest = divmod(number, 36)
        digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[rest] + digits
    return f"B{digits or '0'}"


def create_book() -> tuple[int, object]:
    return call("POST", "/books", {"title": "Dune", "author": "Frank Herbert", "isbn": build_unique()})


def create_member() -> tuple[int, object]:
    return call("POST", "/members", {"name": "Ada", "email": f"ada{build_unique()}@example.org"})


def create_branch() -> tuple[int, object]:
    return call("POST", "/branches", {"name": "Main", "code": build_unique_code()})


def add_stock(branch_id: str, book_id: str, copies: int) -> tuple[int, object]:
    return call("POST", f"/branches/{branch_id}/stock", {"bookId": book_id, "copies": copies})


def read_book(book_id: str):
    return call("GET", f"/books/{book_id}")[1]


def read_entry(book_id: str, branch_id: str):
    return next((entry for entry in read_book(book_id)["branches"] if entry["branchId"] == branch_id), None)


def build_stocked_book(*copies: int) -> tuple[dict, list]:
    """A book with the given number of copies at each new branch (0 creates the branch without copies)."""
    book = create_book()[1]
    branches = []
    for count in copies:
        branch = create_branch()[1]
        if count > 0:
            add_stock(branch["id"], book["id"], count)
        branches.append(branch)
    return book, branches


def lend(book_id: str, member_id: str, branch_id: str) -> tuple[int, object]:
    return call("POST", "/loans", {"bookId": book_id, "memberId": member_id, "branchId": branch_id})


def return_loan(loan_id: str, body=None) -> tuple[int, object]:
    return call("POST", f"/loans/{loan_id}/return", body)


class TestBranches:
    def test_create_answers_201_with_id_name_code(self):
        code = build_unique_code()
        status, branch = call("POST", "/branches", {"name": "North", "code": code})
        assert status == 201
        assert isinstance(branch["id"], str)
        assert contains(branch, {"name": "North", "code": code})

    def test_duplicate_code_answers_409(self):
        code = build_unique_code()
        call("POST", "/branches", {"name": "A", "code": code})
        assert call("POST", "/branches", {"name": "B", "code": code})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"name": "", "code": "AB12"}, id="empty name"),
        pytest.param({"name": "A"}, id="missing code"),
        pytest.param({"name": "A", "code": "ab12"}, id="lowercase code"),
        pytest.param({"name": "A", "code": "ABCDE1234"}, id="code with 9 characters"),
        pytest.param({"name": "A", "code": "A"}, id="code with 1 character"),
        pytest.param({"name": "A", "code": "AB12", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/branches", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_branch(self):
        created = create_branch()[1]
        status, branches = call("GET", "/branches")
        assert status == 200
        assert any(branch["id"] == created["id"] for branch in branches)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_branch()[1]
        assert contains(call("GET", f"/branches/{created['id']}")[1], {"id": created["id"], "code": created["code"]})
        assert call("GET", "/branches/does-not-exist")[0] == 404

    def test_delete_of_an_empty_branch_answers_204_then_404(self):
        created = create_branch()[1]
        assert call("DELETE", f"/branches/{created['id']}")[0] == 204
        assert call("GET", f"/branches/{created['id']}")[0] == 404
        assert call("DELETE", f"/branches/{created['id']}")[0] == 404

    def test_a_branch_that_holds_copies_cannot_be_deleted(self):
        _, branches = build_stocked_book(1)
        assert call("DELETE", f"/branches/{branches[0]['id']}")[0] == 409

    def test_a_branch_whose_only_copy_is_lent_out_cannot_be_deleted(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        assert lend(book["id"], member["id"], branches[0]["id"])[0] == 201
        assert call("DELETE", f"/branches/{branches[0]['id']}")[0] == 409


class TestStock:
    def test_a_new_book_has_no_copies_and_no_branches(self):
        status, book = create_book()
        assert status == 201
        assert contains(book, {"copies": 0, "available": 0, "branches": []})

    def test_create_with_copies_answers_400(self):
        assert call("POST", "/books", {"title": "A", "author": "B", "isbn": build_unique(), "copies": 2})[0] == 400

    def test_add_answers_200_with_the_entry_and_adding_again_adds_up(self):
        book, branch = create_book()[1], create_branch()[1]
        status, entry = add_stock(branch["id"], book["id"], 2)
        assert status == 200
        assert contains(entry, {"branchId": branch["id"], "bookId": book["id"], "copies": 2, "available": 2})
        assert contains(add_stock(branch["id"], book["id"], 3)[1], {"copies": 5, "available": 5})

    def test_book_shows_every_branch_and_the_totals(self):
        book, branches = build_stocked_book(2, 3)
        read = read_book(book["id"])
        assert contains(read, {"copies": 5, "available": 5})
        assert len(read["branches"]) == 2
        assert contains(read_entry(book["id"], branches[0]["id"]), {"copies": 2, "available": 2})
        assert contains(read_entry(book["id"], branches[1]["id"]), {"copies": 3, "available": 3})

    def test_book_list_shows_the_totals_too(self):
        book, _ = build_stocked_book(1, 1)
        listed = next((entry for entry in call("GET", "/books")[1] if entry["id"] == book["id"]), None)
        assert contains(listed, {"copies": 2, "available": 2})

    def test_add_to_an_unknown_branch_or_book_answers_404(self):
        book, branch = create_book()[1], create_branch()[1]
        assert add_stock("nope", book["id"], 1)[0] == 404
        assert add_stock(branch["id"], "nope", 1)[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"bookId": "x", "copies": 0}, id="copies 0"),
        pytest.param({"bookId": "x", "copies": 1.5}, id="copies not an integer"),
        pytest.param({"copies": 1}, id="missing bookId"),
        pytest.param({"bookId": "x", "copies": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_add_body_answers_400(self, body):
        branch = create_branch()[1]
        assert call("POST", f"/branches/{branch['id']}/stock", body)[0] == 400

    def test_branch_stock_lists_its_books_unknown_branch_404(self):
        book, branches = build_stocked_book(4)
        status, stock = call("GET", f"/branches/{branches[0]['id']}/stock")
        assert status == 200
        assert stock == [{"branchId": branches[0]["id"], "bookId": book["id"], "copies": 4, "available": 4}]
        assert call("GET", "/branches/nope/stock")[0] == 404

    def test_delete_of_a_book_removes_its_copies_the_branch_can_go_then(self):
        book, branches = build_stocked_book(2)
        assert call("DELETE", f"/books/{book['id']}")[0] == 204
        assert call("GET", f"/branches/{branches[0]['id']}/stock")[1] == []
        assert call("DELETE", f"/branches/{branches[0]['id']}")[0] == 204


class TestLoansAtABranch:
    def test_lend_answers_201_with_branch_id_and_lowers_available_at_that_branch_only(self):
        book, branches = build_stocked_book(2, 1)
        member = create_member()[1]
        status, loan = lend(book["id"], member["id"], branches[0]["id"])
        assert status == 201
        assert contains(loan, {"bookId": book["id"], "memberId": member["id"], "branchId": branches[0]["id"], "returnedAt": None, "returnBranchId": None})
        assert contains(read_entry(book["id"], branches[0]["id"]), {"copies": 2, "available": 1})
        assert contains(read_entry(book["id"], branches[1]["id"]), {"copies": 1, "available": 1})
        assert contains(read_book(book["id"]), {"copies": 3, "available": 2})

    def test_no_free_copy_at_the_branch_answers_409_even_if_another_branch_has_one(self):
        book, branches = build_stocked_book(0, 1)
        member = create_member()[1]
        assert lend(book["id"], member["id"], branches[0]["id"])[0] == 409
        assert lend(book["id"], member["id"], branches[1]["id"])[0] == 201

    def test_missing_branch_id_answers_400(self):
        book, _ = build_stocked_book(1)
        member = create_member()[1]
        assert call("POST", "/loans", {"bookId": book["id"], "memberId": member["id"]})[0] == 400

    def test_unknown_branch_answers_404(self):
        book, _ = build_stocked_book(1)
        member = create_member()[1]
        assert lend(book["id"], member["id"], "nope")[0] == 404

    def test_return_at_another_branch_moves_the_copy_there(self):
        book, branches = build_stocked_book(2, 0)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        status, back = return_loan(loan["id"], {"branchId": branches[1]["id"]})
        assert status == 200
        assert contains(back, {"branchId": branches[0]["id"], "returnBranchId": branches[1]["id"]})
        assert is_date(back["returnedAt"])
        assert contains(read_entry(book["id"], branches[0]["id"]), {"copies": 1, "available": 1})
        assert contains(read_entry(book["id"], branches[1]["id"]), {"copies": 1, "available": 1})
        assert contains(read_book(book["id"]), {"copies": 2, "available": 2})

    def test_a_returned_copy_can_be_lent_at_its_new_branch(self):
        book, branches = build_stocked_book(1, 0)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        return_loan(loan["id"], {"branchId": branches[1]["id"]})
        assert lend(book["id"], member["id"], branches[0]["id"])[0] == 409
        assert lend(book["id"], member["id"], branches[1]["id"])[0] == 201

    def test_return_without_a_body_goes_back_to_the_lending_branch(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        status, back = return_loan(loan["id"])
        assert status == 200
        assert back.get("returnBranchId") == branches[0]["id"]
        assert contains(read_entry(book["id"], branches[0]["id"]), {"copies": 1, "available": 1})

    def test_return_with_an_empty_body_goes_back_to_the_lending_branch(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        assert return_loan(loan["id"], {})[1].get("returnBranchId") == branches[0]["id"]

    def test_return_to_an_unknown_branch_answers_404_and_the_loan_stays_active(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        assert return_loan(loan["id"], {"branchId": "nope"})[0] == 404
        assert build_ids(call("GET", f"/members/{member['id']}/loans")[1]) == [loan["id"]]

    def test_return_with_an_unknown_field_answers_400(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        assert return_loan(loan["id"], {"branchId": branches[0]["id"], "extra": True})[0] == 400


class TestTransfers:
    def test_transfer_answers_201_and_moves_the_copies(self):
        book, branches = build_stocked_book(3, 0)
        status, transfer = call("POST", "/transfers", {"bookId": book["id"], "fromBranchId": branches[0]["id"], "toBranchId": branches[1]["id"], "copies": 2})
        assert status == 201
        assert isinstance(transfer["id"], str)
        assert contains(transfer, {"bookId": book["id"], "fromBranchId": branches[0]["id"], "toBranchId": branches[1]["id"], "copies": 2})
        assert is_date(transfer["transferredAt"])
        assert contains(read_entry(book["id"], branches[0]["id"]), {"copies": 1, "available": 1})
        assert contains(read_entry(book["id"], branches[1]["id"]), {"copies": 2, "available": 2})
        assert contains(read_book(book["id"]), {"copies": 3, "available": 3})

    def test_more_than_the_available_copies_answers_409_lent_copies_do_not_move(self):
        book, branches = build_stocked_book(2, 0)
        member = create_member()[1]
        lend(book["id"], member["id"], branches[0]["id"])

        def move(copies: int) -> tuple[int, object]:
            return call("POST", "/transfers", {"bookId": book["id"], "fromBranchId": branches[0]["id"], "toBranchId": branches[1]["id"], "copies": copies})

        assert move(2)[0] == 409
        assert move(1)[0] == 201

    def test_a_moved_copy_can_be_lent_at_the_target_branch(self):
        book, branches = build_stocked_book(1, 0)
        member = create_member()[1]
        call("POST", "/transfers", {"bookId": book["id"], "fromBranchId": branches[0]["id"], "toBranchId": branches[1]["id"], "copies": 1})
        assert lend(book["id"], member["id"], branches[0]["id"])[0] == 409
        assert lend(book["id"], member["id"], branches[1]["id"])[0] == 201

    def test_unknown_book_or_branch_answers_404(self):
        book, branches = build_stocked_book(1, 0)
        assert call("POST", "/transfers", {"bookId": "nope", "fromBranchId": branches[0]["id"], "toBranchId": branches[1]["id"], "copies": 1})[0] == 404
        assert call("POST", "/transfers", {"bookId": book["id"], "fromBranchId": "nope", "toBranchId": branches[1]["id"], "copies": 1})[0] == 404
        assert call("POST", "/transfers", {"bookId": book["id"], "fromBranchId": branches[0]["id"], "toBranchId": "nope", "copies": 1})[0] == 404

    @pytest.mark.parametrize("body", [
        pytest.param({"fromBranchId": "same", "toBranchId": "same", "copies": 1}, id="same branch twice"),
        pytest.param({"fromBranchId": "a", "toBranchId": "b", "copies": 0}, id="copies 0"),
        pytest.param({"fromBranchId": "a", "copies": 1}, id="missing toBranchId"),
        pytest.param({"fromBranchId": "a", "toBranchId": "b", "copies": 1, "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/transfers", {"bookId": "x", **body})[0] == 400


class TestRegression:
    """Phase-1 checks that still hold; only the setup follows the change (no copies on create, stock per branch, branchId on lend)."""

    def test_13_digit_isbn_is_accepted(self):
        assert call("POST", "/books", {"title": "A", "author": "B", "isbn": f"123{build_unique()}"})[0] == 201

    def test_duplicate_isbn_answers_409(self):
        isbn = build_unique()
        call("POST", "/books", {"title": "A", "author": "B", "isbn": isbn})
        assert call("POST", "/books", {"title": "C", "author": "D", "isbn": isbn})[0] == 409

    @pytest.mark.parametrize("body", [
        pytest.param({"title": "", "author": "B", "isbn": "1234567890"}, id="empty title"),
        pytest.param({"title": "A", "isbn": "1234567890"}, id="missing author"),
        pytest.param({"title": "A", "author": "B", "isbn": "12345678901"}, id="isbn with 11 digits"),
        pytest.param({"title": "A", "author": "B", "isbn": "12345678X0"}, id="isbn with letters"),
        pytest.param({"title": "A", "author": "B", "isbn": "1234567890", "extra": True}, id="unknown field"),
    ])
    def test_invalid_book_body_answers_400(self, body):
        assert call("POST", "/books", body)[0] == 400

    def test_book_list_answers_200_with_an_array_containing_the_book(self):
        created = create_book()[1]
        status, books = call("GET", "/books")
        assert status == 200
        assert isinstance(books, list)
        assert any(book["id"] == created["id"] for book in books)

    def test_book_get_by_id_answers_200_unknown_id_404(self):
        created = create_book()[1]
        assert contains(call("GET", f"/books/{created['id']}")[1], {"id": created["id"], "isbn": created["isbn"]})
        assert call("GET", "/books/does-not-exist")[0] == 404

    def test_book_delete_answers_204_then_404(self):
        created = create_book()[1]
        assert call("DELETE", f"/books/{created['id']}")[0] == 204
        assert call("GET", f"/books/{created['id']}")[0] == 404
        assert call("DELETE", f"/books/{created['id']}")[0] == 404

    def test_member_create_answers_201_with_id_name_email(self):
        status, member = create_member()
        assert status == 201
        assert isinstance(member["id"], str)
        assert member["name"] == "Ada"

    def test_duplicate_email_answers_409(self):
        email = f"dup{build_unique()}@example.org"
        call("POST", "/members", {"name": "A", "email": email})
        assert call("POST", "/members", {"name": "B", "email": email})[0] == 409

    def test_invalid_email_answers_400(self):
        assert call("POST", "/members", {"name": "A", "email": "not-an-email"})[0] == 400

    def test_member_get_by_id_answers_200_unknown_404(self):
        created = create_member()[1]
        assert contains(call("GET", f"/members/{created['id']}")[1], {"id": created["id"], "email": created["email"]})
        assert call("GET", "/members/nope")[0] == 404

    def test_loans_of_an_unknown_member_answer_404(self):
        assert call("GET", "/members/nope/loans")[0] == 404

    def test_lend_answers_201_with_an_active_loan_and_lowers_available(self):
        book, branches = build_stocked_book(2)
        member = create_member()[1]
        status, loan = lend(book["id"], member["id"], branches[0]["id"])
        assert status == 201
        assert contains(loan, {"bookId": book["id"], "memberId": member["id"], "returnedAt": None})
        assert is_date(loan["loanedAt"])
        assert read_book(book["id"])["available"] == 1

    def test_unknown_book_or_member_answers_404(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        assert lend("nope", member["id"], branches[0]["id"])[0] == 404
        assert lend(book["id"], "nope", branches[0]["id"])[0] == 404

    def test_missing_book_id_answers_400(self):
        assert call("POST", "/loans", {"memberId": "x", "branchId": "y"})[0] == 400

    def test_no_copy_left_answers_409(self):
        book, branches = build_stocked_book(1)
        first, second = create_member()[1], create_member()[1]
        assert lend(book["id"], first["id"], branches[0]["id"])[0] == 201
        assert lend(book["id"], second["id"], branches[0]["id"])[0] == 409

    def test_a_fourth_active_loan_answers_409(self):
        member = create_member()[1]
        for _ in range(3):
            book, branches = build_stocked_book(1)
            assert lend(book["id"], member["id"], branches[0]["id"])[0] == 201
        book, branches = build_stocked_book(1)
        assert lend(book["id"], member["id"], branches[0]["id"])[0] == 409

    def test_member_loans_list_only_active_loans(self):
        member = create_member()[1]
        kept_book, kept_branches = build_stocked_book(1)
        returned_book, returned_branches = build_stocked_book(1)
        kept = lend(kept_book["id"], member["id"], kept_branches[0]["id"])[1]
        returned = lend(returned_book["id"], member["id"], returned_branches[0]["id"])[1]
        return_loan(returned["id"])
        status, loans = call("GET", f"/members/{member['id']}/loans")
        assert status == 200
        assert build_ids(loans) == [kept["id"]]

    def test_return_answers_200_with_returned_at_frees_the_copy_second_return_409(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        loan = lend(book["id"], member["id"], branches[0]["id"])[1]
        status, back = return_loan(loan["id"])
        assert status == 200
        assert is_date(back["returnedAt"])
        assert read_book(book["id"])["available"] == 1
        assert return_loan(loan["id"])[0] == 409

    def test_return_of_an_unknown_loan_answers_404(self):
        assert return_loan("nope")[0] == 404

    def test_a_book_with_an_active_loan_cannot_be_deleted(self):
        book, branches = build_stocked_book(1)
        member = create_member()[1]
        lend(book["id"], member["id"], branches[0]["id"])
        assert call("DELETE", f"/books/{book['id']}")[0] == 409
