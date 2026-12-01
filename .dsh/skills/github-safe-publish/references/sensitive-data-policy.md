# Sensitive-data policy for GitHub publication

This reference defines what must be reviewed before content is committed or pushed.
It is intentionally conservative: a false positive costs time, while a leaked
credential or personal record can cause irreversible harm.

## Categories

### 1. Credentials and secrets — always blockers

- Passwords, password hashes, database passwords, and connection strings that
  contain credentials.
- API keys, access tokens, refresh tokens, bearer tokens, session cookies, OAuth
  client secrets, webhook secrets, signing keys, and encryption keys.
- Private keys and certificate bundles.
- Cloud credentials and role/session tokens.
- CI/CD secrets, registry tokens, SSH private keys, and `.npmrc`/`.pypirc` auth.
- Kubernetes Secrets, Terraform state, and environment files.

**Response:** remove from the upload set. If the value was ever committed, pushed,
included in a build artifact, or shared in a log, rotate it. Deletion from the
working tree does not undo exposure.

### 2. Personal data — usually blockers in public repositories

- Full names when linked to a person, account, customer, employee, patient, or
  candidate record.
- Mobile numbers, landline numbers, fax numbers, and extensions.
- National ID numbers, passport numbers, driver-license numbers, and similar
  government identifiers.
- Home addresses, precise locations, dates of birth, and personal account IDs.
- Email addresses and usernames when they identify a real person.
- Bank card numbers, financial account numbers, and payment identifiers.
- Faces, signatures, and screenshots that expose any of the above.

**Response:** remove the record or replace the value with a stable placeholder.
Do not keep a partial real value merely because it "looks masked"; use a
placeholder that contains no original digits or characters.

### 3. Network and infrastructure data — high risk

- Private IPv4 and IPv6 addresses.
- Internal DNS names, VPN endpoints, jump-host names, and intranet URLs.
- Firewall rules, allowlists, topology diagrams, and port mappings.
- Cloud account IDs, subscription IDs, tenant IDs, resource names, bucket names,
  and ARNs that reveal an organization.
- Database hosts, ports, names, schemas, users, and connection strings.
- Message-broker, cache, object-storage, and search-cluster endpoints.
- Kubernetes contexts, cluster names, namespaces, and service-account details.

**Response:** replace with placeholders such as `<DB_HOST>` or
`<INTERNAL_HOST>`, and keep real values in a secret manager or local-only file.

### 4. Business and customer data — high risk

- Customer, employee, supplier, or partner exports.
- Order, transaction, invoice, payroll, health, or CRM records.
- Internal pricing, margins, contracts, and unpublished plans.
- Production query results, table samples, and report screenshots.
- Database dumps, CSV exports, Excel workbooks, PDFs, and log archives.
- Internal project codes, tenant identifiers, and organization-specific names
  when disclosure would be harmful.

**Response:** do not upload. Replace with synthetic data or aggregate, approved
examples when documentation needs a sample.

### 5. Location and local environment data — review

- Absolute local paths such as user-home directories.
- Computer names, usernames, device IDs, and IDE/workspace metadata.
- Browser profiles, cookies, and localStorage dumps.
- Screenshots with desktop notifications, tabs, or file paths.
- Git configuration with a personal email or credential-bearing remote URL.

**Response:** remove or replace with `<LOCAL_PATH>`, `<USER>`, or `<HOSTNAME>`.

## Safe placeholders

Use placeholders that are obviously synthetic:

```text
<PERSON_NAME_1>
<MOBILE_PHONE_1>
<LANDLINE_PHONE_1>
<IP_PRIVATE_1>
<IP_PUBLIC_1>
<ID_NUMBER_1>
<EMAIL_1>
<DB_HOST>
<DB_PORT>
<DB_NAME>
<DB_USER>
<DB_PASSWORD>
<INTERNAL_HOST>
<INTERNAL_URL>
<REDACTED_SECRET>
<LOCAL_PATH>
```

For code fixtures, use documentation-only domains and reserved ranges, and label
them as examples. Never copy a real value and change one digit.

## Database information in particular

A database reference is sensitive when it includes any of:

- a hostname, IP, port, instance name, cluster name, or endpoint;
- a database or schema name that identifies a business system;
- a username, role, tenant, account, or connection option;
- a password, token, certificate, or integrated-auth identity;
- a JDBC/ODBC/ORM URL, even if the password is absent.

Replace the entire connection value, not only the password. Example shape:

```text
jdbc:mysql://<DB_HOST>:<DB_PORT>/<DB_NAME>?user=<DB_USER>&password=<DB_PASSWORD>
```

Do not put the real connection string in a comment, test, README, issue, CI log,
or error message. Test with a local disposable database or an approved mock.

## Names and free text

Names are difficult to detect from shape alone. The scanner uses high-confidence
label context such as `name`, `contact`, `owner`, `customer`, `employee`,
`姓名`, `联系人`, `负责人`, and `客户`. It intentionally does not attempt to
classify every Chinese or English word as a person name.

For free text:

- use role descriptions when identity is unnecessary;
- replace personal examples with synthetic names;
- remove signatures, email footers, and support transcripts;
- review screenshots and rendered documents, not just source code.

## History and artifacts

The working tree can be clean while history still contains secrets. Before a first
public upload:

1. scan the current tree;
2. scan reachable Git history;
3. inspect release artifacts, archives, generated docs, and container images;
4. prefer a clean archive or orphan snapshot when history is not required.

If a secret is found in history, assume it is compromised and rotate it. A history
rewrite is a separate, destructive operation that needs explicit approval.

## Allowlisting

An allowlist is appropriate only for verified false positives, such as a public
project contact address that the owner explicitly wants published. Never allowlist
a raw value in a repository. Use the scanner's stable fingerprint, document why it
is safe, and keep the allowlist free of the underlying secret.

## Reporting rules

- Mask values in terminal output, chat, pull requests, issues, and CI logs.
- Report the file, line, category, and fingerprint.
- Do not include raw secrets in screenshots or attachments.
- Treat scanner errors, unreadable files, and truncated scans as blockers.