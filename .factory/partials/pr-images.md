Save every image outside the repository, in the session's temp directory, and never commit one or push a branch only to link to it. Publish only images of test, seeded or local data: an image in a pull request body is readable by anyone who can open the pull request, and some hosts make it public.

<!-- factory:switch env.harness -->
<!-- factory:case opencode claude -->
Upload them with `gh`'s `--attach` flag, which needs `gh` 2.99 or later (`gh --version`). Reference each file by its local path in the body, then attach the same files:

```bash
# in <body>: ![The report tab, with three runs](/tmp/…/report.png)
gh pr edit <n> --body-file <body> --attach /tmp/…/report.png
```

`gh` uploads each file and rewrites the reference to the hosted URL, so later rounds keep the images without attaching them again; attach only a new or retaken image. If `gh` is older than 2.99, describe each image in words under its claim instead, and say in the brief to upgrade `gh`.

<!-- factory:case amp -->
Publish them instead of attaching them: an orb's GitHub token cannot upload attachments, so `gh … --attach` fails. Call `amp.thread_file_url` through `code_exec` (find it with `tool_search`) with `{ paths: [<image paths>], public: true }`, at most five images a minute, and write each returned URL into the body as `![caption](url)`. Then `gh pr edit <n> --body-file <body>`, with no `--attach`. Anyone with a published URL can open it.
<!-- factory:endswitch -->
