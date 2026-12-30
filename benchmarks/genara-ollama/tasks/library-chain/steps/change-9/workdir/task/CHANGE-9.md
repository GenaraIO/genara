# Change request 9: tags

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

- `POST /books` takes an optional `tags`: an array of at most 5 different strings. A tag has 1 to 20 characters: `a` to `z`, `0` to `9` and `-`. Anything else, also a
  tag that stands twice, answers `400`. Without it the book has no tags.
- `PATCH /books/:id` takes `tags` too. They replace all tags of the book. `[]` removes them.
- A book in an answer has the new field `tags`, sorted by the alphabet, `[]` without any.
- `GET /books` takes the query parameter `tag`: only books with this tag. It works together with the others. A tag no book has answers an empty list.
- `GET /tags` answers `200` with an array of `{ "tag", "books" }`, sorted by `tag`. `books` is the number of books with the tag. A tag no book has any more is not listed.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
