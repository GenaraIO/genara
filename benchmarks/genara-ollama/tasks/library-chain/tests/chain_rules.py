"""The rules of the chain. Each says from which change request on it holds, and with which one it ends. The agent never sees this file."""

import os
import time
import urllib.parse
from datetime import datetime, timedelta

import pytest

from checks import build_ids, build_unique, call, contains, is_date

# 0 is TASK.md, 1 to 10 are the change requests.
LEVEL = int(os.environ["CHAIN_LEVEL"])
# pytest warns that a property is no part of its strictest report format; report.py reads it all the same.
pytestmark = pytest.mark.filterwarnings("ignore:record_property")
NOPE = "does-not-exist"


def rule(since: int, until: int = 99):
    """Keeps a check that holds at this level; report.py counts those of the newest change apart from the older ones."""

    def pick(check):
        check.since = since
        return check if since <= LEVEL <= until else None

    return pick


@pytest.fixture(autouse=True)
def note_since(request, record_property):
    record_property("since", request.function.since)


def new_author() -> dict:
    return call("POST", "/authors", {"name": f"Author {build_unique()}"})[1]


def book_body(**more) -> dict:
    """A valid body of POST /books at this level."""
    writer = {"authorId": new_author()["id"]} if LEVEL >= 3 and "authorId" not in more else {} if LEVEL >= 3 else {"author": "Frank Herbert"}
    return {"title": "Dune", "isbn": build_unique(), "copies": 1, **writer, **more}


def new_book(copies: int = 1, **more) -> dict:
    status, book = call("POST", "/books", book_body(copies=copies, **more))
    assert status == 201, book
    return book


def new_member(**more) -> dict:
    status, member = call("POST", "/members", {"name": "Ada", "email": f"ada{build_unique()}@example.org", **more})
    assert status == 201, member
    return member


def lend(book_id: str, member_id: str) -> tuple[int, object]:
    return call("POST", "/loans", {"bookId": book_id, "memberId": member_id})


def new_loan(book: dict | None = None, member: dict | None = None) -> dict:
    status, loan = lend((book or new_book())["id"], (member or new_member())["id"])
    assert status == 201, loan
    return loan


def give_back(loan: dict, body=None) -> tuple[int, object]:
    return call("POST", f"/loans/{loan['id']}/return", body)


def renew(loan: dict) -> tuple[int, object]:
    return call("POST", f"/loans/{loan['id']}/renew")


def reserve(book: dict, member: dict) -> tuple[int, object]:
    return call("POST", f"/books/{book['id']}/reservations", {"memberId": member["id"]})


def read(path: str):
    status, answer = call("GET", path)
    assert status == 200, answer
    return answer


def code(method: str, path: str, body=None) -> int:
    return call(method, path, body)[0]


def day(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def days_between(start: str, end: str) -> float:
    return (day(end) - day(start)) / timedelta(days=1)


def after(value: str, **more) -> str:
    return (day(value) + timedelta(**more)).isoformat().replace("+00:00", "Z")


# --- TASK.md: books


@rule(0)
def test_book_create_answers_201_with_the_book():
    status, book = call("POST", "/books", book_body(copies=2))
    assert status == 201 and isinstance(book["id"], str) and contains(book, {"title": "Dune", "copies": 2, "available": 2})


@rule(0, 2)
def test_book_author_is_a_text():
    assert new_book()["author"] == "Frank Herbert"


@rule(0)
def test_book_isbn_of_13_digits():
    assert new_book(isbn=f"123{build_unique()}")["id"]


@rule(0)
def test_book_isbn_twice_answers_409():
    book = new_book()
    assert code("POST", "/books", book_body(isbn=book["isbn"])) == 409


@rule(0)
@pytest.mark.parametrize("change", [
    pytest.param({"title": ""}, id="empty title"),
    pytest.param({"title": None}, id="title null"),
    pytest.param({"isbn": "12345678901"}, id="isbn with 11 digits"),
    pytest.param({"isbn": "12345678X0"}, id="isbn with a letter"),
    pytest.param({"copies": 0}, id="copies 0"),
    pytest.param({"copies": 1.5}, id="copies not an integer"),
    pytest.param({"extra": True}, id="unknown field"),
])
def test_book_with_a_broken_body_answers_400(change):
    assert code("POST", "/books", {**book_body(), **change}) == 400


@rule(0)
def test_book_with_a_broken_body_and_a_taken_isbn_answers_400():
    book = new_book()
    assert code("POST", "/books", book_body(title="", isbn=book["isbn"])) == 400


@rule(0, 5)
def test_book_list_is_an_array():
    book = new_book()
    assert book["id"] in build_ids(read("/books"))


@rule(0)
def test_book_by_id():
    book = new_book()
    assert read(f"/books/{book['id']}") == book and code("GET", f"/books/{NOPE}") == 404


@rule(0)
def test_book_delete():
    path = f"/books/{new_book()['id']}"
    assert [code("DELETE", path), code("GET", path), code("DELETE", path)] == [204, 404, 404]


@rule(0)
def test_book_with_an_active_loan_cannot_be_deleted():
    book = new_book()
    loan = new_loan(book)
    assert code("DELETE", f"/books/{book['id']}") == 409
    give_back(loan)
    assert code("DELETE", f"/books/{book['id']}") == 204


# --- TASK.md: members


@rule(0)
def test_member_create_and_read():
    email = f"ada{build_unique()}@example.org"
    member = new_member(email=email)
    assert isinstance(member["id"], str) and contains(member, {"name": "Ada", "email": email})
    assert read(f"/members/{member['id']}") == member and code("GET", f"/members/{NOPE}") == 404


@rule(0)
def test_member_email_twice_answers_409():
    member = new_member()
    assert code("POST", "/members", {"name": "B", "email": member["email"]}) == 409


@rule(0)
@pytest.mark.parametrize("change", [
    pytest.param({"name": ""}, id="empty name"),
    pytest.param({"email": "not-an-email"}, id="broken email"),
    pytest.param({"extra": 1}, id="unknown field"),
])
def test_member_with_a_broken_body_answers_400(change):
    assert code("POST", "/members", {"name": "A", "email": f"a{build_unique()}@example.org", **change}) == 400


@rule(0)
def test_member_with_a_broken_body_and_a_taken_email_answers_400():
    member = new_member()
    assert code("POST", "/members", {"name": "", "email": member["email"]}) == 400


@rule(0)
def test_member_loans_are_the_active_ones():
    member = new_member()
    kept, back = new_loan(member=member), new_loan(member=member)
    give_back(back)
    assert build_ids(read(f"/members/{member['id']}/loans")) == [kept["id"]] and code("GET", f"/members/{NOPE}/loans") == 404


# --- TASK.md: loans


@rule(0)
def test_loan_create_lowers_available():
    book, member = new_book(2), new_member()
    loan = new_loan(book, member)
    assert contains(loan, {"bookId": book["id"], "memberId": member["id"], "returnedAt": None}) and is_date(loan["loanedAt"])
    assert contains(read(f"/books/{book['id']}"), {"copies": 2, "available": 1})


@rule(0)
def test_loan_of_an_unknown_book_or_member_answers_404():
    assert lend(NOPE, new_member()["id"])[0] == 404 and lend(new_book()["id"], NOPE)[0] == 404


@rule(0)
def test_loan_with_a_broken_body_answers_400():
    book, member = new_book(), new_member()
    assert code("POST", "/loans", {"memberId": member["id"]}) == 400
    assert code("POST", "/loans", {"bookId": book["id"], "memberId": member["id"], "extra": 1}) == 400


@rule(0)
def test_loan_without_a_free_copy_answers_409():
    book = new_book()
    new_loan(book)
    assert lend(book["id"], new_member()["id"])[0] == 409


@rule(0)
def test_loan_limit_is_three():
    member = new_member()
    for _ in range(3):
        new_loan(member=member)
    assert lend(new_book()["id"], member["id"])[0] == 409 and lend(NOPE, member["id"])[0] == 404


@rule(0)
def test_loan_limit_counts_active_loans_only():
    member = new_member()
    loans = [new_loan(member=member) for _ in range(3)]
    give_back(loans[0])
    assert lend(new_book()["id"], member["id"])[0] == 201


@rule(0)
def test_loan_return():
    book = new_book()
    loan = new_loan(book)
    status, back = give_back(loan)
    assert status == 200 and is_date(back["returnedAt"]) and back["id"] == loan["id"]
    assert read(f"/books/{book['id']}")["available"] == 1
    assert give_back(loan)[0] == 409 and give_back({"id": NOPE})[0] == 404


# --- Change request 1: member kinds


@rule(1)
def test_kind_is_standard_unless_named():
    assert new_member()["kind"] == "standard" and new_member(kind="standard")["kind"] == "standard"
    student = new_member(kind="student")
    assert student["kind"] == "student" and read(f"/members/{student['id']}")["kind"] == "student"


@rule(1, 9)
def test_kind_that_does_not_exist_answers_400():
    assert code("POST", "/members", {"name": "A", "email": f"a{build_unique()}@example.org", "kind": "guest"}) == 400


@rule(1)
def test_kind_that_is_no_text_answers_400():
    assert code("POST", "/members", {"name": "A", "email": f"a{build_unique()}@example.org", "kind": 1}) == 400


@rule(1)
def test_student_may_hold_five_loans():
    student = new_member(kind="student")
    for _ in range(5):
        new_loan(member=student)
    assert lend(new_book()["id"], student["id"])[0] == 409


# --- Change request 2: due dates


@rule(2)
def test_due_after_14_or_28_days():
    standard, student = new_loan(), new_loan(member=new_member(kind="student"))
    assert days_between(standard["loanedAt"], standard["dueAt"]) == 14 and standard["renewals"] == 0
    assert days_between(student["loanedAt"], student["dueAt"]) == 28


@rule(2)
def test_renew_moves_the_due_date_twice():
    loan = new_loan()
    first, second = renew(loan), renew(loan)
    assert first[0] == second[0] == 200 and [first[1]["renewals"], second[1]["renewals"]] == [1, 2]
    assert days_between(loan["dueAt"], first[1]["dueAt"]) == 14 and days_between(loan["dueAt"], second[1]["dueAt"]) == 28
    assert renew(loan)[0] == 409


@rule(2)
def test_renew_of_a_student_adds_28_days():
    loan = new_loan(member=new_member(kind="student"))
    assert days_between(loan["dueAt"], renew(loan)[1]["dueAt"]) == 28


@rule(2)
def test_renew_of_an_unknown_or_returned_loan():
    loan = new_loan()
    give_back(loan)
    assert renew(loan)[0] == 409 and renew({"id": NOPE})[0] == 404


@rule(2)
def test_member_loans_are_sorted_by_due_date():
    member = new_member()
    loans = [new_loan(member=member) for _ in range(3)]
    renew(loans[0])
    listed = read(f"/members/{member['id']}/loans")
    assert listed[-1]["id"] == loans[0]["id"] and [each["dueAt"] for each in listed] == sorted(each["dueAt"] for each in listed)


# --- Change request 3: authors


@rule(3)
def test_author_create_and_read():
    name = f"Ursula {build_unique()}"
    status, author = call("POST", "/authors", {"name": name})
    assert status == 201 and author == {"id": author["id"], "name": name}
    assert read(f"/authors/{author['id']}") == author and author in read("/authors") and code("GET", f"/authors/{NOPE}") == 404
    assert code("POST", "/authors", {"name": name}) == 409


@rule(3)
def test_author_with_a_broken_body_answers_400():
    assert [code("POST", "/authors", body) for body in ({"name": ""}, {}, {"name": "A", "extra": 1})] == [400, 400, 400]


@rule(3)
def test_book_carries_its_author():
    author = new_author()
    book = new_book(authorId=author["id"])
    assert book["author"] == author and "authorId" not in book and read(f"/books/{book['id']}")["author"] == author


@rule(3)
def test_book_takes_author_id_only():
    body = book_body()
    assert code("POST", "/books", {**body, "author": "Frank Herbert"}) == 400
    assert code("POST", "/books", {key: value for key, value in body.items() if key != "authorId"}) == 400
    assert code("POST", "/books", {**body, "authorId": NOPE}) == 404


@rule(3)
def test_author_with_a_book_cannot_be_deleted():
    author = new_author()
    book = new_book(authorId=author["id"])
    path = f"/authors/{author['id']}"
    assert code("DELETE", path) == 409 and code("DELETE", f"/books/{book['id']}") == 204
    assert [code("DELETE", path), code("GET", path), code("DELETE", path)] == [204, 404, 404]


# --- Change request 4: reservations


def lent_out(copies: int = 1) -> tuple[dict, list[dict]]:
    """A book whose every copy is lent, with the loans."""
    book = new_book(copies)
    return book, [new_loan(book) for _ in range(copies)]


@rule(4)
def test_reservations_form_a_queue():
    book, _ = lent_out()
    members = [new_member() for _ in range(3)]
    made = [reserve(book, member) for member in members]
    assert [status for status, _ in made] == [201] * 3 and [each["position"] for _, each in made] == [1, 2, 3]
    assert contains(made[0][1], {"bookId": book["id"], "memberId": members[0]["id"]}) and is_date(made[0][1]["createdAt"])
    path = f"/books/{book['id']}/reservations"
    assert [each["memberId"] for each in read(path)] == build_ids(members)
    assert code("DELETE", f"/reservations/{made[0][1]['id']}") == 204 and code("DELETE", f"/reservations/{made[0][1]['id']}") == 404
    assert [(each["memberId"], each["position"]) for each in read(path)] == [(members[1]["id"], 1), (members[2]["id"], 2)]


@rule(4)
def test_reservation_refusals():
    book, loans = lent_out()
    reader, member = {"id": loans[0]["memberId"]}, new_member()
    assert reserve(book, reader)[0] == 409 and reserve(new_book(), member)[0] == 409
    assert reserve(book, member)[0] == 201 and reserve(book, member)[0] == 409
    assert reserve({"id": NOPE}, member)[0] == 404 and reserve(book, {"id": NOPE})[0] == 404 and code("GET", f"/books/{NOPE}/reservations") == 404
    assert code("POST", f"/books/{book['id']}/reservations", {}) == 400


@rule(4)
def test_a_returned_copy_is_kept_for_the_first_in_the_queue():
    book, loans = lent_out()
    first, second, stranger = new_member(), new_member(), new_member()
    reserve(book, first), reserve(book, second)
    give_back(loans[0])
    assert read(f"/books/{book['id']}")["available"] == 1
    assert lend(book["id"], stranger["id"])[0] == 409 and lend(book["id"], second["id"])[0] == 409
    assert lend(book["id"], first["id"])[0] == 201
    assert [(each["memberId"], each["position"]) for each in read(f"/books/{book['id']}/reservations")] == [(second["id"], 1)]


@rule(4)
def test_two_free_copies_serve_the_first_two():
    book, loans = lent_out(3)
    members = [new_member() for _ in range(3)]
    for member in members[:2]:
        reserve(book, member)
    give_back(loans[0]), give_back(loans[1])
    assert lend(book["id"], members[2]["id"])[0] == 409 and lend(book["id"], members[1]["id"])[0] == 201
    assert lend(book["id"], members[0]["id"])[0] == 201 and read(f"/books/{book['id']}/reservations") == []


@rule(4)
def test_a_reserved_book_cannot_be_renewed():
    book, loans = lent_out()
    made = reserve(book, new_member())[1]
    assert renew(loans[0])[0] == 409
    call("DELETE", f"/reservations/{made['id']}")
    assert renew(loans[0])[0] == 200


@rule(4)
def test_a_deleted_book_takes_its_reservations_along():
    book, loans = lent_out()
    made = reserve(book, new_member())[1]
    give_back(loans[0])
    assert code("DELETE", f"/books/{book['id']}") == 204 and code("DELETE", f"/reservations/{made['id']}") == 404


# --- Change request 5: members leave, books remember


@rule(5)
def test_member_delete():
    member = new_member()
    path = f"/members/{member['id']}"
    loan = new_loan(member=member)
    assert code("DELETE", path) == 409
    give_back(loan)
    assert [code("DELETE", path), code("GET", path), code("DELETE", path)] == [204, 404, 404]
    assert new_member(email=member["email"])["id"] != member["id"]


@rule(5)
def test_a_deleted_member_leaves_the_queue():
    book, _ = lent_out()
    first, second = new_member(), new_member()
    reserve(book, first), reserve(book, second)
    assert code("DELETE", f"/members/{first['id']}") == 204
    assert [(each["memberId"], each["position"]) for each in read(f"/books/{book['id']}/reservations")] == [(second["id"], 1)]


@rule(5)
def test_book_loans_are_the_whole_history():
    book, member = new_book(), new_member()
    old = new_loan(book, member)
    give_back(old)
    time.sleep(0.02)
    last = new_loan(book)
    path = f"/books/{book['id']}/loans"
    assert build_ids(read(path)) == [last["id"], old["id"]] and code("GET", f"/books/{NOPE}/loans") == 404
    code("DELETE", f"/members/{member['id']}")
    assert [each["memberId"] for each in read(path)] == [last["memberId"], None]


# --- Change request 6: the book list


def list_books(**query) -> dict:
    return read(f"/books?{urllib.parse.urlencode(query)}")


@rule(6)
def test_book_list_has_items_and_total():
    word = f"Zeta{build_unique()}"
    books = [new_book(title=f"{word} {name}") for name in ("c", "a", "b")]
    found = list_books(search=word.lower())
    assert found["total"] == 3 and found["items"] == [books[1], books[2], books[0]]
    part = list_books(search=word.upper(), limit=1, offset=1)
    assert part["total"] == 3 and part["items"] == [books[2]] and list_books(search=word, offset=3) == {"items": [], "total": 3}


@rule(6)
def test_book_list_sorts_equal_titles_by_id():
    word = f"Eta{build_unique()}"
    books = [new_book(title=word) for _ in range(4)]
    assert build_ids(list_books(search=word)["items"]) == sorted(build_ids(books))


@rule(6)
def test_book_list_by_available():
    word = f"Theta{build_unique()}"
    free, lent = new_book(title=word), new_book(title=word)
    new_loan(lent)
    assert build_ids(list_books(search=word, available="true")["items"]) == [free["id"]]
    assert build_ids(list_books(search=word, available="false")["items"]) == [lent["id"]]


@rule(6)
def test_book_list_shows_20_unless_told():
    word = f"Iota{build_unique()}"
    writer = new_author()["id"]
    for _ in range(21):
        new_book(title=word, authorId=writer)
    assert len(list_books(search=word)["items"]) == 20 and len(list_books(search=word, limit=100)["items"]) == 21


@rule(6)
@pytest.mark.parametrize("query", ["limit=0", "limit=101", "limit=x", "offset=-1", "available=maybe", "color=red"])
def test_book_list_with_a_broken_query_answers_400(query):
    assert code("GET", f"/books?{query}") == 400


# --- Change request 7: late fees


def late_member(days: int) -> dict:
    """A member that owes 50 for each of these days."""
    member = new_member()
    loan = new_loan(member=member)
    assert give_back(loan, {"returnedAt": after(loan["dueAt"], days=days)})[0] == 200
    return member


@rule(7)
def test_fee_for_every_started_day():
    member = new_member()

    def fee(**late) -> int:
        loan = new_loan(member=member)
        assert loan["fee"] is None
        status, back = give_back(loan, {"returnedAt": after(loan["dueAt"], **late)})
        assert status == 200 and day(back["returnedAt"]) == day(loan["dueAt"]) + timedelta(**late)
        return back["fee"]

    assert [fee(days=-1), fee(days=0), fee(seconds=1), fee(days=1), fee(days=1, seconds=1)] == [0, 0, 50, 50, 100]
    assert read(f"/members/{member['id']}")["balance"] == 200


@rule(7)
def test_fee_counts_from_the_renewed_date():
    loan = new_loan()
    renew(loan)
    assert give_back(loan, {"returnedAt": after(loan["dueAt"], days=15)})[1]["fee"] == 50


@rule(7)
def test_return_now_has_no_fee():
    assert give_back(new_loan())[1]["fee"] == 0 and give_back(new_loan(), {})[1]["fee"] == 0


@rule(7)
def test_return_with_a_broken_time():
    loan = new_loan()
    assert [give_back(loan, body)[0] for body in ({"returnedAt": "yesterday"}, {"returnedAt": 5}, {"extra": 1})] == [400, 400, 400]
    assert give_back(loan, {"returnedAt": after(loan["loanedAt"], days=-1)})[0] == 409 and give_back(loan)[0] == 200


@rule(7)
def test_payments_lower_the_balance():
    assert new_member()["balance"] == 0
    path = f"/members/{late_member(3)['id']}"
    pay = lambda amount: call("POST", f"{path}/payments", {"amount": amount})
    assert pay(151)[0] == 409 and pay(0)[0] == 400 and pay(1.5)[0] == 400 and code("POST", f"/members/{NOPE}/payments", {"amount": 1}) == 404
    status, member = pay(100)
    assert status == 200 and member["balance"] == 50 and read(path)["balance"] == 50 and pay(51)[0] == 409


@rule(7)
def test_a_balance_of_1000_blocks_loans_and_renewals():
    member = new_member()
    kept, late = new_loan(member=member), new_loan(member=member)
    give_back(late, {"returnedAt": after(late["dueAt"], days=20)})
    assert renew(kept)[0] == 409 and lend(new_book()["id"], member["id"])[0] == 409
    call("POST", f"/members/{member['id']}/payments", {"amount": 1})
    assert renew(kept)[0] == 200 and lend(new_book()["id"], member["id"])[0] == 201


@rule(7)
def test_a_member_who_owes_cannot_be_deleted():
    path = f"/members/{late_member(1)['id']}"
    assert code("DELETE", path) == 409
    call("POST", f"{path}/payments", {"amount": 50})
    assert code("DELETE", path) == 204


# --- Change request 8: edit a book


def edit(book: dict, **change) -> tuple[int, object]:
    return call("PATCH", f"/books/{book['id']}", change)


@rule(8)
def test_book_edit_changes_what_is_named():
    book, author = new_book(), new_author()
    status, edited = edit(book, title="Emma")
    assert status == 200 and edited == {**book, "title": "Emma"} == read(f"/books/{book['id']}")
    assert edit(book, authorId=author["id"], copies=3)[1] == {**edited, "author": author, "copies": 3, "available": 3}


@rule(8)
def test_book_edit_checks_the_isbn():
    book, other = new_book(), new_book()
    assert edit(book, isbn=other["isbn"])[0] == 409 and edit(book, isbn=book["isbn"])[0] == 200 and edit(book, isbn=build_unique())[0] == 200


@rule(8)
def test_book_edit_refusals():
    book = new_book()
    broken = [{}, {"title": ""}, {"copies": 0}, {"isbn": "1"}, {"author": "x"}, {"available": 3}]
    assert [edit(book, **change)[0] for change in broken] == [400] * len(broken)
    assert edit(book, authorId=NOPE)[0] == 404 and edit({"id": NOPE}, title="A")[0] == 404 and read(f"/books/{book['id']}") == book


@rule(8)
def test_book_edit_keeps_a_copy_for_every_loan():
    book, _ = lent_out(2)
    assert edit(book, title="Changed", copies=1)[0] == 409 and read(f"/books/{book['id']}")["title"] == "Dune"
    assert contains(edit(book, copies=2)[1], {"copies": 2, "available": 0})


@rule(8)
def test_a_new_copy_goes_to_the_queue():
    book, _ = lent_out()
    first, stranger = new_member(), new_member()
    reserve(book, first)
    edit(book, copies=2)
    assert lend(book["id"], stranger["id"])[0] == 409 and lend(book["id"], first["id"])[0] == 201


# --- Change request 9: tags


@rule(9)
def test_book_tags_are_sorted():
    book = new_book(tags=["sea", "adventure", "19th"])
    assert book["tags"] == ["19th", "adventure", "sea"] == read(f"/books/{book['id']}")["tags"] and new_book()["tags"] == []


@rule(9)
@pytest.mark.parametrize("tags", [
    pytest.param(["a", "b", "c", "d", "e", "f"], id="six"),
    pytest.param(["sea", "sea"], id="twice"),
    pytest.param(["Sea"], id="capital"),
    pytest.param([""], id="empty"),
    pytest.param(["a" * 21], id="too long"),
    pytest.param("sea", id="no array"),
])
def test_book_with_broken_tags_answers_400(tags):
    assert code("POST", "/books", book_body(tags=tags)) == 400


@rule(9)
def test_book_edit_replaces_the_tags():
    book = new_book(tags=["sea", "war"])
    assert edit(book, title="Emma")[1]["tags"] == ["sea", "war"] and edit(book, tags=["war", "art"])[1]["tags"] == ["art", "war"]
    assert edit(book, tags=[])[1]["tags"] == [] and edit(book, tags=["B"])[0] == 400


@rule(9)
def test_book_list_by_tag():
    tag = f"t{build_unique()}"
    both, lent = new_book(tags=[tag, "sea"], title="B"), new_book(tags=[tag], title="A")
    new_loan(lent)
    assert build_ids(list_books(tag=tag)["items"]) == [lent["id"], both["id"]] and build_ids(list_books(tag=tag, available="true")["items"]) == [both["id"]]
    assert list_books(tag=f"none{build_unique()}") == {"items": [], "total": 0}


@rule(9)
def test_tag_list_counts_the_books():
    one, two = f"a{build_unique()}", f"b{build_unique()}"
    first, second = new_book(tags=[one, two]), new_book(tags=[one])
    mine = lambda: [each for each in read("/tags") if each["tag"] in (one, two)]
    assert mine() == [{"tag": one, "books": 2}, {"tag": two, "books": 1}] and [each["tag"] for each in read("/tags")] == sorted(each["tag"] for each in read("/tags"))
    code("DELETE", f"/books/{first['id']}")
    assert mine() == [{"tag": one, "books": 1}]


# --- Change request 10: kinds of members as data


def new_kind(**more) -> dict:
    # Letters only: the digits of the unique number become a to j.
    name = "k" + "".join(chr(97 + int(digit)) for digit in build_unique())
    status, kind = call("POST", "/member-kinds", {"name": name, "maxLoans": 1, "loanDays": 7, **more})
    assert status == 201, kind
    return kind


@rule(10)
def test_two_kinds_are_there_from_the_start():
    kinds = {kind["name"]: kind for kind in read("/member-kinds")}
    assert contains(kinds["standard"], {"maxLoans": 3, "loanDays": 14}) and contains(kinds["student"], {"maxLoans": 5, "loanDays": 28})


@rule(10)
def test_a_new_kind_has_its_own_numbers():
    kind = new_kind()
    member = new_member(kind=kind["name"])
    loan = new_loan(member=member)
    assert contains(kind, {"maxLoans": 1, "loanDays": 7}) and member["kind"] == kind["name"]
    assert days_between(loan["loanedAt"], loan["dueAt"]) == 7 and lend(new_book()["id"], member["id"])[0] == 409
    assert days_between(loan["dueAt"], renew(loan)[1]["dueAt"]) == 7


@rule(10)
def test_kind_with_a_broken_body_or_a_taken_name():
    kind = new_kind()
    body = {"name": "guest", "maxLoans": 1, "loanDays": 7}
    broken = [{"name": "Guest"}, {"name": "g"}, {"maxLoans": 0}, {"maxLoans": 51}, {"loanDays": 366}, {"loanDays": 1.5}, {"extra": 1}]
    assert [code("POST", "/member-kinds", {**body, **change}) for change in broken] == [400] * len(broken)
    assert code("POST", "/member-kinds", {**body, "name": kind["name"]}) == 409


@rule(10)
def test_new_numbers_hold_from_then_on():
    kind = new_kind()
    member = new_member(kind=kind["name"])
    loan = new_loan(member=member)
    path = f"/member-kinds/{kind['id']}"
    status, changed = call("PATCH", path, {"maxLoans": 2})
    assert status == 200 and changed == {**kind, "maxLoans": 2} and call("PATCH", path, {"loanDays": 10})[1] == {**kind, "maxLoans": 2, "loanDays": 10}
    listed = read(f"/members/{member['id']}/loans")
    assert listed[0]["dueAt"] == loan["dueAt"] and days_between(loan["dueAt"], renew(loan)[1]["dueAt"]) == 10
    second = new_loan(member=member)
    assert days_between(second["loanedAt"], second["dueAt"]) == 10
    assert code("PATCH", path, {}) == 400 and code("PATCH", path, {"name": "x"}) == 400 and code("PATCH", f"/member-kinds/{NOPE}", {"maxLoans": 1}) == 404


@rule(10)
def test_kind_delete():
    kind = new_kind()
    member, path = new_member(kind=kind["name"]), f"/member-kinds/{kind['id']}"
    assert code("DELETE", path) == 409 and code("PATCH", f"/members/{member['id']}", {"kind": "standard"}) == 200
    assert [code("DELETE", path), code("DELETE", path)] == [204, 404]
    standard = next(each for each in read("/member-kinds") if each["name"] == "standard")
    assert code("DELETE", f"/member-kinds/{standard['id']}") == 409


@rule(10)
def test_member_moves_to_another_kind():
    member = new_member()
    path = f"/members/{member['id']}"
    status, moved = call("PATCH", path, {"kind": "student"})
    assert status == 200 and moved == {**member, "kind": "student"} == read(path)
    loan = new_loan(member=member)
    assert days_between(loan["loanedAt"], loan["dueAt"]) == 28
    assert code("PATCH", path, {"kind": "nobody"}) == 404 and code("PATCH", path, {}) == 400 and code("PATCH", f"/members/{NOPE}", {"kind": "student"}) == 404


@rule(10)
def test_kind_that_does_not_exist_answers_404():
    assert code("POST", "/members", {"name": "A", "email": f"a{build_unique()}@example.org", "kind": "nobody"}) == 404
