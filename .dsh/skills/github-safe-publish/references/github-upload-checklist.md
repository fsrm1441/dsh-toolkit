# GitHub upload checklist

Use the commands that fit the user's shell. Replace placeholders; never paste a
real secret into a command that will be logged.

## A. First public upload — recommended clean snapshot

1. Confirm the destination owner/repository, visibility, license, and approver.
2. Ensure the source tree is committed and tests pass.
3. Export only the committed snapshot:

```bash
mkdir ../clean-export
git archive HEAD | tar -x -C ../clean-export
```

4. Scan the export:

```bash
python <skill-base>/scripts/scan_sensitive.py ../clean-export --json
```

5. Remove generated or private files, then create a fresh repository:

```bash
cd ../clean-export
git init
git add .
git status --short
git diff --cached --stat
```

6. Review every staged file. In particular, open configuration, documentation,
   fixtures, notebooks, and any file that contains URLs or sample records.
7. Commit with a message that contains no personal or secret data.
8. Create the remote only after approval, then push one branch:

```bash
gh repo create <owner>/<repo> --<public|private> --source=. --remote=origin --push
```

9. Verify the remote contents with a fresh clone and scan the clone again.

## B. Existing repository

1. Fetch and inspect the branch that will be pushed.
2. Scan the working tree and reachable history:

```bash
python <skill-base>/scripts/scan_sensitive.py . --include-git-history --max-commits 200
```

3. Check tracked and untracked files:

```bash
git status --short
git ls-files
git ls-files --others --exclude-standard
```

4. Remove secrets from the index without deleting the local copy when needed:

```bash
git rm --cached <file>
```

5. Add local-only patterns to `.gitignore` and verify:

```bash
git check-ignore -v <file>
```

6. Stage only intentional files, then inspect:

```bash
git add <paths>
git diff --cached
```

7. Run the scanner against the staged snapshot if the repository supports it, or
   export the index to a temporary directory and scan that.
8. Push without force unless a reviewed history rewrite was approved.

## C. Suspected leak

1. Stop further pushes and revoke or rotate the exposed credential.
2. Preserve evidence for the incident process without copying secrets into chat.
3. Remove the value from the current tree.
4. Decide between:

   - a clean orphan snapshot for a fresh repository; or
   - a reviewed `git filter-repo` rewrite for an existing repository.

5. Coordinate with collaborators before any force-push.
6. Re-scan the rewritten history and a fresh clone.
7. Remember that forks, caches, releases, and search indexes may retain old data;
   follow the organization's incident and notification process.

## D. Pre-push gate

Every item must be true:

- [ ] Destination and visibility confirmed.
- [ ] Scanner exits `0` on the content to be uploaded.
- [ ] No blocker findings; high findings fixed or explicitly accepted by the owner.
- [ ] No `.env`, keys, dumps, logs, customer exports, or local databases staged.
- [ ] Staged diff inspected file by file.
- [ ] Tests/linters pass.
- [ ] Commit message and branch name contain no personal or secret data.
- [ ] Git history reviewed or a clean snapshot used.
- [ ] Remote URL uses HTTPS/SSH without embedded credentials.
- [ ] Push command contains no secret.
- [ ] Fresh clone inspected after push.

## E. Common mistakes

- Deleting a secret in a new commit but leaving it in history.
- Adding a secret file to `.gitignore` while it remains tracked.
- Replacing a password but leaving the database host, user, or database name.
- Putting real data in tests because "tests are not production".
- Committing screenshots, notebooks, query results, or generated reports.
- Posting the same value in a pull request, issue, or CI log.
- Assuming a private repository makes personal data safe to upload.
- Force-pushing without collaborator coordination.