---
name: github-safe-publish
description: Use when preparing, committing, pushing, or publishing code or documents to GitHub, especially a public repository. Scans for and removes personal names, phone numbers, IP addresses, ID numbers, credentials, database connection details, internal hostnames, logs, and other sensitive data, then verifies the files and history before upload.
whenToUse: Before `git push`, creating a GitHub repository, publishing an open-source snapshot, uploading documentation, or reviewing a repository for accidental PII or secrets.
---

# GitHub safe publish

Prepare a GitHub upload that contains only intentional, non-sensitive content.
This skill is a gate: do not push until the scanner and staged-diff review are clean,
or the user explicitly accepts a documented residual risk.

## Non-negotiable rules

1. **Never print, copy into a report, or commit a raw secret or full PII value.**
   Show only a masked form or a fingerprint.
2. **A leaked credential is compromised.** If a token, password, private key, or
   database credential ever reached Git history or a remote, stop and instruct the
   user to rotate it. Removing it from the latest commit is not enough.
3. **Do not upload databases, database dumps, logs, `.env` files, backups,
   private keys, customer exports, or screenshots containing real data.**
4. **Use synthetic examples in code, tests, fixtures, and docs.** Placeholders such
   as `<PERSON_NAME_1>`, `<PHONE_1>`, `<IP_1>`, `<ID_NUMBER_1>`, `<DB_HOST>`, and
   `<REDACTED_SECRET>` are preferred over real-looking values.
5. **History matters.** A clean working tree does not mean a clean repository. Scan
   the history before the first upload and before making a repository public.
6. **Force-push, history rewrite, visibility changes, and repository creation need
   explicit user approval.**

## Workflow

### 1. Confirm the target

Establish:

- destination owner/repository and whether it is public or private;
- whether this is a first upload or an existing repository;
- whether Git history must be preserved;
- who can approve a history rewrite or a repository visibility change.

If the user is only asking for code changes, do not create or push a repository.

### 2. Inventory before staging

```bash
git status --short
git ls-files
git ls-files --others --exclude-standard
```

Look for files that should never be uploaded:

```text
.env  .env.*  *.pem  *.key  *.p12  *.pfx  id_rsa  id_ed25519
*.sql  *.dump  *.bak  *.log  *.db  *.sqlite  *.sqlite3
credentials*  secrets*  *password*  *token*  customer*  export*
```

Delete them from the upload set or add safe patterns to `.gitignore`. Ignoring an
already tracked file does not remove it; use `git rm --cached <file>` and review.

### 3. Run the sensitive-data scanner

Resolve this skill's base directory first, then run its bundled scanner:

```bash
python <skill-base>/scripts/scan_sensitive.py . --json
```

Before a first upload or public release, also scan reachable history:

```bash
python <skill-base>/scripts/scan_sensitive.py . --include-git-history --max-commits 200
```

Exit code `1` means findings exist. Exit code `2` means the scan could not run.
Treat an incomplete scan as blocked. The scanner masks evidence by default; never
re-run it with a verbosity option that prints raw values into chat or CI logs.

### 4. Classify every finding

| Severity | Examples | Action |
|---|---|---|
| **Blocker** | Passwords, API tokens, private keys, cloud keys, database passwords, session cookies, `.env` contents | Remove, rotate if exposed, rescan |
| **High** | ID card numbers, mobile/landline numbers, personal names tied to records, private IPs, internal hostnames, customer data, database host/user/schema | Redact or replace with placeholders |
| **Review** | Emails, company names, local absolute paths, public URLs, support contacts | Decide whether the value is intentional and safe |
| **Allowed** | Public project author, public support address, RFC 5737 documentation IPs, example domains | Keep only with a reason |

When in doubt, treat the value as sensitive.

### 5. Redact by meaning, not by deleting random characters

Use stable placeholders so code and tests remain coherent:

| Data | Placeholder example |
|---|---|
| Person name | `<PERSON_NAME_1>` |
| Mobile number | `<MOBILE_PHONE_1>` |
| Landline number | `<LANDLINE_PHONE_1>` |
| IP address | `<IP_PRIVATE_1>` or `<IP_PUBLIC_1>` |
| ID card number | `<ID_NUMBER_1>` |
| Email address | `<EMAIL_1>` |
| Database host | `<DB_HOST>` |
| Database port | `<DB_PORT>` |
| Database name | `<DB_NAME>` |
| Database user | `<DB_USER>` |
| Database password | `<DB_PASSWORD>` |
| API token / secret | `<REDACTED_SECRET>` |
| Internal URL | `<INTERNAL_URL>` |
| Internal hostname | `<INTERNAL_HOST>` |
| Absolute user path | `<LOCAL_PATH>` |

Rules:

- Replace the value, not only the variable name.
- Update tests and fixtures to use synthetic data.
- Do not put a real value into an example and then call it "fake".
- Keep a private, out-of-repository mapping only when the user needs to restore
  values locally. Never upload that mapping.
- If a document needs to refer to a real person, prefer a role description such
  as "the repository owner" if the name is not necessary.

### 6. Prefer a clean export for a first public upload

For a first public release, a fresh snapshot is safer than publishing existing
history:

```bash
mkdir ../clean-export
git archive HEAD | tar -x -C ../clean-export
```

Then scan the export, remove anything not intended for publication, initialize a
new repository there, and commit the sanitized snapshot. Do this only after the
user approves the destination and visibility.

### 7. Verify before push

```bash
python <skill-base>/scripts/scan_sensitive.py . --json
git diff --cached --stat
git diff --cached
git status --short
```

Also:

- run the project's tests and linters;
- check `.gitignore` covers local secrets and generated artifacts;
- confirm no secret has been interpolated into documentation, examples, commit
  messages, issue templates, or CI configuration;
- inspect the exact files that will be pushed, not just the working directory.

### 8. Push only after approval

Create or select the remote, then push only the intended branch. Do not use
`--force` unless the user explicitly approved a history rewrite. For a private
repository, still follow the same redaction rules unless the user has confirmed
the data is permitted there.

### 9. If sensitive data was already published

1. Stop pushing.
2. Rotate every exposed credential.
3. Treat personal data as exposed and follow the applicable incident process.
4. Remove the data from the current tree.
5. Rewrite history with a reviewed tool such as `git filter-repo`, or publish a
   clean orphan snapshot.
6. Force-push only with explicit approval and coordinate with all collaborators.
7. Re-scan the rewritten repository. GitHub caches and forks may retain old data;
   deletion does not guarantee erasure.

## What to report

Use this compact report shape:

```text
Upload status: BLOCKED | SAFE
Target: <owner/repo> (<public|private>)
Findings: <n> blockers, <n> high, <n> review
Files changed: <list>
Verification: scanner clean; staged diff reviewed; tests <pass/fail>
Residual risk: <none | description>
```

Do not include raw findings. Include masked values or fingerprints only when they
are needed to identify a location.

## Resources

- `references/sensitive-data-policy.md` — categories, false positives, history
  handling, and safe examples.
- `references/github-upload-checklist.md` — command-level checklist for first
  uploads, existing repositories, and incident response.
- `scripts/scan_sensitive.py` — dependency-free scanner with masked output,
  allowlisting by fingerprint, and optional Git-history inspection.