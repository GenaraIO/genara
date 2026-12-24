"""Black-box acceptance check of TASK.md against a running server at BASE_URL. The agent never sees this file."""

import pytest

from checks import build_ids, build_unique, call, is_date


def create_note(**extra) -> dict:
    return call("POST", "/notes", {"title": f"note {build_unique()}", **extra})[1]


class TestNotes:
    def test_create_answers_201_with_the_note(self):
        title = f"note {build_unique()}"
        status, note = call("POST", "/notes", {"title": title, "text": "milk"})
        assert status == 201
        assert isinstance(note["id"], str)
        assert note["title"] == title and note["text"] == "milk"
        assert is_date(note["createdAt"])
        assert note["archivedAt"] is None

    def test_text_is_null_when_it_was_not_given(self):
        note = create_note()
        assert "text" in note and note["text"] is None

    def test_duplicate_title_answers_409(self):
        note = create_note()
        assert call("POST", "/notes", {"title": note["title"]})[0] == 409

    def test_a_title_of_100_characters_is_accepted(self):
        assert call("POST", "/notes", {"title": build_unique().ljust(100, "x")})[0] == 201

    @pytest.mark.parametrize("body", [
        pytest.param({"title": ""}, id="empty title"),
        pytest.param({"text": "x"}, id="missing title"),
        pytest.param({"title": "x" * 101}, id="title with 101 characters"),
        pytest.param({"title": "A", "text": 5}, id="text is a number"),
        pytest.param({"title": "A", "extra": True}, id="unknown field"),
    ])
    def test_invalid_body_answers_400(self, body):
        assert call("POST", "/notes", body)[0] == 400

    def test_list_answers_200_with_an_array_containing_the_note(self):
        created = create_note()
        status, notes = call("GET", "/notes")
        assert status == 200
        assert created["id"] in build_ids(notes)

    def test_get_by_id_answers_200_unknown_id_404(self):
        created = create_note(text="milk")
        assert call("GET", f"/notes/{created['id']}") == (200, created)
        assert call("GET", "/notes/does-not-exist")[0] == 404

    def test_archive_answers_200_with_archived_at_a_second_time_409(self):
        created = create_note()
        status, note = call("POST", f"/notes/{created['id']}/archive")
        assert status == 200
        assert note["id"] == created["id"] and is_date(note["archivedAt"])
        assert is_date(call("GET", f"/notes/{created['id']}")[1]["archivedAt"])
        assert call("POST", f"/notes/{created['id']}/archive")[0] == 409

    def test_archive_of_an_unknown_note_answers_404(self):
        assert call("POST", "/notes/nope/archive")[0] == 404

    def test_delete_answers_204_then_404(self):
        created = create_note()
        assert call("DELETE", f"/notes/{created['id']}")[0] == 204
        assert call("GET", f"/notes/{created['id']}")[0] == 404

    def test_delete_of_an_unknown_note_answers_404(self):
        assert call("DELETE", "/notes/nope")[0] == 404
