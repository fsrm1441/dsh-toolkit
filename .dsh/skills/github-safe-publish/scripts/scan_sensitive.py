#!/usr/bin/env python3
"""Scan files for PII, credentials, and infrastructure data without echoing secrets.

The scanner prints only a category/length placeholder and a stable fingerprint.
Exit codes: 0 clean, 1 findings, 2 scan incomplete or invalid invocation.
"""

from __future__ import annotations

import argparse
import hashlib
import ipaddress
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Iterator, Optional

SKIP_DIRS = {
    ".git", ".hg", ".svn", "node_modules", "bower_components", "dist", "build",
    "out", "coverage", ".venv", "venv", "env", "__pycache__", ".mypy_cache",
    ".pytest_cache", ".ruff_cache", ".idea", ".vscode", ".next", ".nuxt",
    "target", "vendor", "Pods", ".gradle", ".terraform",
}

SENSITIVE_FILE_PATTERNS = [
    (re.compile(r"(?i)^\.env(?:\..+)?$"), "environment-file", "blocker"),
    (re.compile(r"(?i).*\.(?:pem|key|p12|pfx|p8|jks|keystore)$"), "private-key-or-certificate", "blocker"),
    (re.compile(r"(?i)^(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.pub)?$"), "ssh-key", "blocker"),
    (re.compile(r"(?i)^(?:credentials?|secrets?|passwords?|tokens?)(?:\..*)?$"), "credential-file", "blocker"),
    (re.compile(r"(?i).*\.(?:sql|dump|bak|backup|log|db|sqlite|sqlite3|mdb|accdb)$"), "database-or-log-file", "high"),
    (re.compile(r"(?i).*\.(?:csv|tsv|xlsx|xls|parquet|jsonl|ndjson|har)$"), "data-export", "high"),
    (re.compile(r"(?i).*\.(?:ipynb)$"), "notebook-with-possible-output", "review"),
]

DATABASE_ENV_RE = re.compile(
    r"(?i)\b(?:DB_|DATABASE_|MYSQL_|MARIADB_|POSTGRES_|PG|REDIS_|MONGO(?:DB)?_|SQLSERVER_|ORACLE_)"
    r"[A-Z0-9_]*(?:HOST|PORT|NAME|USER|PASSWORD|PASS|URL|URI|DSN|SCHEMA|INSTANCE)\b\s*[:=]\s*"
    r"(?P<value>[^\s#]+)"
)

PASSWORD_ASSIGNMENT_RE = re.compile(
    r"(?i)\b(?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|access[_-]?token|"
    r"auth[_-]?token|private[_-]?key|signing[_-]?key)\b\s*[:=]\s*"
    r"(?P<value>[\"']?[^\s\"',;]{4,}[\"']?)"
)

PRIVATE_KEY_MARKER_RE = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----")
CREDENTIAL_URL_RE = re.compile(r"(?i)\b[a-z][a-z0-9+.-]*://[^\s:/@]+:[^\s/@]+@[^\s]+")
JDBC_URL_RE = re.compile(r"(?i)\bjdbc:[a-z0-9]+://[^\s\"'<>]+")
DATABASE_CONFIG_RE = re.compile(
    r"(?i)\b(?:db|database|mysql|mariadb|postgres(?:ql)?|oracle|sqlserver|redis|mongo(?:db)?)"
    r"[_.-]?(?:host|port|name|user|password|schema|dsn|url)\b\s*[:=]\s*(?P<value>[^\s#]+)"
)
GITHUB_TOKEN_RE = re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b")
AWS_KEY_RE = re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")
COMMON_TOKEN_RE = re.compile(r"(?i)\b(?:sk-[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,})\b")
CHINESE_ID_RE = re.compile(
    r"(?<!\d)[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])"
    r"(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)"
)
ID_LABEL_RE = re.compile(r"(?i)(?:身份证号?|证件号|id\s*(?:number|no\.?))\s*[:：=]\s*(?P<value>[0-9Xx]{15,18})")
MOBILE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
LANDLINE_RE = re.compile(r"(?<!\d)0\d{2,3}[-\s]?\d{7,8}(?:-\d{1,6})?(?!\d)")
PHONE_LABEL_RE = re.compile(
    r"(?i)(?:手机号?|电话|联系方式|telephone|phone|mobile|tel)\s*[:：=]\s*"
    r"(?P<value>\+?[0-9][0-9()\-\s]{6,20}[0-9])"
)
IPV4_RE = re.compile(
    r"(?<![\d.])(?:25[0-5]|2[0-4]\d|1?\d?\d)"
    r"(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?![\d.])"
)
IPV6_RE = re.compile(
    r"(?i)(?<![0-9a-f:])(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}(?![0-9a-f:])"
)
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
CN_NAME_LABEL_RE = re.compile(
    r"(?:姓名|名字|联系人|负责人|经办人|客户姓名|员工姓名|患者姓名|真实姓名)\s*[:：=]\s*"
    r"(?P<value>[一-龥]{2,4})"
)
EN_NAME_LABEL_RE = re.compile(
    r"(?i)\b(?:full[_-]?name|real[_-]?name|person[_-]?name|contact[_-]?name|"
    r"customer[_-]?name|employee[_-]?name|patient[_-]?name|owner[_-]?name)\b\s*[:=]\s*"
    r"(?P<value>[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3})"
)
ADDRESS_LABEL_RE = re.compile(
    r"(?:地址|住址|家庭住址|联系地址|收货地址)\s*[:：=]\s*(?P<value>[^\n]{4,100})"
)
BANK_LABEL_RE = re.compile(
    r"(?i)(?:银行卡|卡号|bank\s*card|account\s*(?:number|no\.?))\s*[:：=]\s*"
    r"(?P<value>[\d -]{12,30})"
)
INTERNAL_HOST_RE = re.compile(r"(?i)\b(?:[A-Za-z0-9-]+\.)+(?:internal|corp|local|lan|intranet|private)\b")
PRIVATE_URL_RE = re.compile(r"(?i)\bhttps?://(?:localhost|127\.0\.0\.1|0\.0\.0\.0|[^\s/]+\.(?:internal|corp|local|lan|intranet|private))\b")
WINDOWS_PATH_RE = re.compile(r"(?i)\b[A-Z]:\\(?:[^\\\s\"'<>]+\\)*[^\\\s\"'<>]*")
POSIX_HOME_RE = re.compile(r"(?<![\w.])/(?:Users|home)/[A-Za-z0-9._-]+(?:/[^\s\"'<>]*)?")

PLACEHOLDER_RE = re.compile(
    r"(?i)(?:<[^>]+>|\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\{\{[^}]+\}\}|"
    r"process\.env\.|os\.environ|getenv\(|env\(|"
    r"example\.(?:com|org|net)|localhost|127\.0\.0\.1|0\.0\.0\.0|"
    r"change[_-]?me|dummy|placeholder|redacted|masked|xxx+)"
)
DOCUMENTATION_NETWORKS = [
    ipaddress.ip_network("192.0.2.0/24"),
    ipaddress.ip_network("198.51.100.0/24"),
    ipaddress.ip_network("203.0.113.0/24"),
    ipaddress.ip_network("2001:db8::/32"),
]

SEVERITY_ORDER = {"blocker": 0, "high": 1, "review": 2}


@dataclass(frozen=True)
class Pattern:
    name: str
    category: str
    severity: str
    regex: re.Pattern[str]
    group: Optional[int] = None


PATTERNS = [
    Pattern("private-key", "private-key", "blocker", PRIVATE_KEY_MARKER_RE),
    Pattern("credential-url", "credential-url", "blocker", CREDENTIAL_URL_RE),
    Pattern("github-token", "github-token", "blocker", GITHUB_TOKEN_RE),
    Pattern("aws-access-key", "cloud-access-key", "blocker", AWS_KEY_RE),
    Pattern("common-token", "api-token", "blocker", COMMON_TOKEN_RE),
    Pattern("password-assignment", "password-or-secret", "blocker", PASSWORD_ASSIGNMENT_RE, 1),
    Pattern("jdbc-url", "database-connection", "high", JDBC_URL_RE),
    Pattern("database-env", "database-connection", "high", DATABASE_ENV_RE, 1),
    Pattern("database-config", "database-connection", "high", DATABASE_CONFIG_RE, 1),
    Pattern("chinese-id", "id-number", "high", CHINESE_ID_RE),
    Pattern("id-label", "id-number", "high", ID_LABEL_RE, 1),
    Pattern("mobile-phone", "mobile-phone", "high", MOBILE_RE),
    Pattern("landline-phone", "landline-phone", "high", LANDLINE_RE),
    Pattern("phone-label", "phone-number", "high", PHONE_LABEL_RE, 1),
    Pattern("ipv4", "ip-address", "high", IPV4_RE),
    Pattern("ipv6", "ip-address", "high", IPV6_RE),
    Pattern("cn-person-name", "person-name", "high", CN_NAME_LABEL_RE, 1),
    Pattern("en-person-name", "person-name", "high", EN_NAME_LABEL_RE, 1),
    Pattern("postal-address", "postal-address", "high", ADDRESS_LABEL_RE, 1),
    Pattern("bank-account", "bank-account", "high", BANK_LABEL_RE, 1),
    Pattern("internal-host", "internal-host", "high", INTERNAL_HOST_RE),
    Pattern("private-url", "internal-url", "high", PRIVATE_URL_RE),
    Pattern("git-remote-credentials", "credential-url", "high", re.compile(r"(?i)\bhttps?://[^/\s]+@[^\s]+")),
    Pattern("email", "email", "review", EMAIL_RE),
    Pattern("windows-path", "local-path", "review", WINDOWS_PATH_RE),
    Pattern("posix-home", "local-path", "review", POSIX_HOME_RE),
]


def fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8", errors="replace")).hexdigest()[:16]


def placeholder(value: str) -> str:
    label = re.sub(r"[^A-Z0-9]+", "_", value.upper()).strip("_") or "VALUE"
    return f"<{label}>"


def is_placeholder(value: str) -> bool:
    stripped = value.strip().strip("\"'")
    if stripped == "":
        return True
    return PLACEHOLDER_RE.search(stripped) is not None


def ip_category(value: str) -> tuple[str, str]:
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return "ip-address", "high"
    if address.is_loopback or address.is_unspecified:
        return "ip-non-sensitive", "review"
    if any(address in network for network in DOCUMENTATION_NETWORKS):
        return "ip-documentation", "review"
    if address.is_private or address.is_link_local:
        return "ip-private", "high"
    return "ip-public", "review"


def line_findings(path: str, line_number: int, line: str, extra: Optional[dict] = None) -> list[dict]:
    findings: list[dict] = []
    seen: set[tuple[str, int, str, str]] = set()
    for pattern in PATTERNS:
        for match in pattern.regex.finditer(line):
            if pattern.group is None:
                value = match.group(0)
                start = match.start(0)
            else:
                value = match.group(pattern.group) or ""
                start = match.start(pattern.group)
            if value == "" or is_placeholder(value):
                continue
            category = pattern.category
            severity = pattern.severity
            if pattern.name == "ipv4" or pattern.name == "ipv6":
                category, severity = ip_category(value)
                if category in {"ip-non-sensitive", "ip-documentation"}:
                    continue
            if pattern.name == "email":
                domain = value.rsplit("@", 1)[-1].lower()
                if domain in {"example.com", "example.org", "example.net"}:
                    category, severity = "email-example", "review"
            key = (category, start, fingerprint(value), severity)
            if key in seen:
                continue
            seen.add(key)
            finding = {
                "path": path,
                "line": line_number,
                "column": start + 1,
                "category": category,
                "severity": severity,
                "fingerprint": fingerprint(value),
                "evidence": placeholder(category),
            }
            if extra:
                finding.update(extra)
            findings.append(finding)
    return findings


def filename_findings(path: str, root: str) -> list[dict]:
    name = os.path.basename(path)
    findings: list[dict] = []
    for regex, category, severity in SENSITIVE_FILE_PATTERNS:
        if regex.search(name):
            findings.append({
                "path": path,
                "line": 0,
                "column": 0,
                "category": category,
                "severity": severity,
                "fingerprint": fingerprint(os.path.relpath(path, root)),
                "evidence": placeholder(category),
            })
            break
    return findings


def iter_files(root: Path) -> Iterator[Path]:
    if root.is_file():
        yield root
        return
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(
            name for name in dirnames
            if name not in SKIP_DIRS and not name.startswith(".git")
        )
        for name in sorted(filenames):
            candidate = Path(dirpath) / name
            if candidate.is_symlink():
                continue
            yield candidate


def decode_text(path: Path, max_file_bytes: int, diagnostics: list[str]) -> Optional[str]:
    try:
        size = path.stat().st_size
    except OSError as error:
        diagnostics.append(f"{path}: cannot stat: {error}")
        return None
    if size > max_file_bytes:
        diagnostics.append(f"{path}: skipped, {size} bytes exceeds --max-file-bytes {max_file_bytes}")
        return None
    try:
        raw = path.read_bytes()
    except OSError as error:
        diagnostics.append(f"{path}: cannot read: {error}")
        return None
    if b"\x00" in raw[:8192]:
        return None
    return raw.decode("utf-8", errors="replace")


def scan_paths(paths: list[str], max_file_bytes: int) -> tuple[list[dict], list[str], int]:
    findings: list[dict] = []
    diagnostics: list[str] = []
    scanned = 0
    for raw_path in paths:
        root = Path(raw_path).resolve()
        if not root.exists():
            diagnostics.append(f"{raw_path}: path does not exist")
            continue
        for path in iter_files(root):
            name = path.name
            findings.extend(filename_findings(str(path), str(root)))
            if any(regex.search(name) for regex, _, _ in SENSITIVE_FILE_PATTERNS[4:]):
                continue
            text = decode_text(path, max_file_bytes, diagnostics)
            if text is None:
                continue
            scanned += 1
            for line_number, line in enumerate(text.splitlines(), start=1):
                findings.extend(line_findings(str(path), line_number, line))
    return findings, diagnostics, scanned

def scan_git_history(start: str, max_commits: int) -> tuple[list[dict], list[str], int]:
    findings: list[dict] = []
    diagnostics: list[str] = []
    start_path = Path(start).resolve()
    root = start_path if start_path.is_dir() else start_path.parent
    try:
        probe = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--is-inside-work-tree"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", check=False,
        )
    except OSError as error:
        return findings, [f"git history scan unavailable: {error}"], 0
    if probe.returncode != 0 or probe.stdout.strip() != "true":
        return findings, [f"git history scan unavailable: {start} is not inside a Git working tree"], 0

    command = [
        "git", "-C", str(root), "log", "-p", "--all", "--no-color",
        "--unified=0", f"--max-count={max_commits}",
    ]
    try:
        process = subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding="utf-8", errors="replace",
        )
    except OSError as error:
        return findings, [f"git history scan failed: {error}"], 0

    assert process.stdout is not None
    commit = ""
    path = ""
    lines_seen = 0
    seen: set[tuple[str, str, int, str, str]] = set()
    for raw_line in process.stdout:
        lines_seen += 1
        line = raw_line.rstrip("\n")
        if line.startswith("commit "):
            commit = line.split(" ", 1)[1].strip()[:12]
            path = ""
            continue
        if line.startswith("+++ b/"):
            path = line[6:]
            continue
        if line.startswith("+++ /dev/null"):
            path = ""
            continue
        if line.startswith("+") and not line.startswith("+++"):
            if not path:
                continue
            content = line[1:]
            for finding in line_findings(path, 0, content, {"commit": commit}):
                key = (
                    finding.get("commit", ""),
                    finding["path"],
                    finding["line"],
                    finding["category"],
                    finding["fingerprint"],
                )
                if key in seen:
                    continue
                seen.add(key)
                findings.append(finding)
    message_process = subprocess.run(
        ["git", "-C", str(root), "log", "--all", "--format=%H%x00%B%x00", f"--max-count={max_commits}"],
        capture_output=True, text=True, encoding="utf-8", errors="replace", check=False,
    )
    if message_process.returncode == 0:
        parts = message_process.stdout.split("\x00")
        for index in range(0, len(parts) - 1, 2):
            commit = parts[index].strip()[:12]
            body = parts[index + 1]
            for message_line in body.splitlines():
                for finding in line_findings("<commit-message>", 0, message_line, {"commit": commit}):
                    key = (
                        finding.get("commit", ""),
                        finding["path"],
                        finding["line"],
                        finding["category"],
                        finding["fingerprint"],
                    )
                    if key in seen:
                        continue
                    seen.add(key)
                    findings.append(finding)
    else:
        diagnostics.append("git commit-message scan failed")

    stderr = process.stderr.read() if process.stderr is not None else ""
    returncode = process.wait()
    if returncode != 0:
        diagnostics.append(f"git history scan exited {returncode}: {stderr.strip()[:500]}")
    if lines_seen == 0:
        diagnostics.append("git history scan produced no diff content")
    return findings, diagnostics, lines_seen


def load_allowlist(path: Optional[str], diagnostics: list[str]) -> set[str]:
    if path is None:
        return set()
    try:
        parsed = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        diagnostics.append(f"allowlist could not be read: {error}")
        return set()
    values: object
    if isinstance(parsed, dict):
        values = parsed.get("fingerprints", [])
    else:
        values = parsed
    if not isinstance(values, list) or not all(isinstance(item, str) for item in values):
        diagnostics.append("allowlist must be a JSON array of fingerprints or an object with a fingerprints array")
        return set()
    return set(values)


def deduplicate(findings: Iterable[dict]) -> list[dict]:
    result: list[dict] = []
    seen: set[tuple] = set()
    for finding in findings:
        key = (
            finding.get("commit", ""),
            finding.get("path", ""),
            finding.get("line", 0),
            finding.get("column", 0),
            finding.get("category", ""),
            finding.get("fingerprint", ""),
        )
        if key in seen:
            continue
        seen.add(key)
        result.append(finding)
    result.sort(key=lambda item: (
        SEVERITY_ORDER.get(item.get("severity", "review"), 9),
        item.get("path", ""),
        item.get("line", 0),
        item.get("column", 0),
        item.get("category", ""),
    ))
    return result


def summarize(findings: list[dict]) -> dict:
    by_severity = {"blocker": 0, "high": 0, "review": 0}
    by_category: dict[str, int] = {}
    for finding in findings:
        severity = finding.get("severity", "review")
        by_severity[severity] = by_severity.get(severity, 0) + 1
        category = finding.get("category", "unknown")
        by_category[category] = by_category.get(category, 0) + 1
    return {
        "total": len(findings),
        "bySeverity": by_severity,
        "byCategory": dict(sorted(by_category.items())),
    }


def format_human(findings: list[dict], summary: dict, diagnostics: list[str], scanned: int, suppressed: int) -> str:
    lines: list[str] = []
    for finding in findings:
        location = f"{finding['path']}:{finding['line']}:{finding['column']}"
        commit = f" commit={finding['commit']}" if finding.get("commit") else ""
        lines.append(
            f"[{finding['severity'].upper():7}] {location} "
            f"{finding['category']} fingerprint={finding['fingerprint']} "
            f"evidence={finding['evidence']}{commit}"
        )
    if lines:
        lines.append("")
    lines.append(
        f"Scanned {scanned} file(s); {summary['total']} finding(s): "
        f"{summary['bySeverity'].get('blocker', 0)} blocker, "
        f"{summary['bySeverity'].get('high', 0)} high, "
        f"{summary['bySeverity'].get('review', 0)} review. "
        f"Suppressed by allowlist: {suppressed}."
    )
    for diagnostic in diagnostics:
        lines.append(f"[WARN] {diagnostic}")
    if diagnostics:
        lines.append("Scan is INCOMPLETE. Do not publish until the warnings are resolved or explicitly reviewed.")
    elif summary["total"] == 0:
        lines.append("No findings. Continue with staged-diff review and the remaining upload checklist.")
    else:
        lines.append("Do not publish until blockers and high-severity findings are removed or explicitly accepted.")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Scan files for PII, credentials, and database details without printing raw values.",
    )
    parser.add_argument("paths", nargs="*", help="files or directories to scan; defaults to the current directory")
    parser.add_argument("--json", action="store_true", help="emit machine-readable JSON with masked evidence")
    parser.add_argument(
        "--include-git-history", action="store_true",
        help="also scan added lines in reachable Git history",
    )
    parser.add_argument(
        "--max-commits", type=int, default=200,
        help="maximum commits inspected when --include-git-history is set (default: 200)",
    )
    parser.add_argument(
        "--max-file-bytes", type=int, default=2 * 1024 * 1024,
        help="skip files larger than this and mark the scan incomplete (default: 2097152)",
    )
    parser.add_argument("--allowlist", help="JSON file containing safe finding fingerprints")
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.max_commits < 1:
        parser.error("--max-commits must be positive")
    if args.max_file_bytes < 1024:
        parser.error("--max-file-bytes must be at least 1024")

    paths = args.paths or ["."]
    diagnostics: list[str] = []
    findings, scan_diagnostics, scanned = scan_paths(paths, args.max_file_bytes)
    diagnostics.extend(scan_diagnostics)

    if args.include_git_history:
        history_root = paths[0] if paths else "."
        history_findings, history_diagnostics, _ = scan_git_history(history_root, args.max_commits)
        findings.extend(history_findings)
        diagnostics.extend(history_diagnostics)

    findings = deduplicate(findings)
    allowlist = load_allowlist(args.allowlist, diagnostics)
    if allowlist:
        before = len(findings)
        findings = [finding for finding in findings if finding["fingerprint"] not in allowlist]
        suppressed = before - len(findings)
    else:
        suppressed = 0

    summary = summarize(findings)
    if args.json:
        payload = {
            "findings": findings,
            "summary": summary,
            "diagnostics": diagnostics,
            "scannedFiles": scanned,
            "suppressedByAllowlist": suppressed,
            "complete": not diagnostics,
        }
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    else:
        print(format_human(findings, summary, diagnostics, scanned, suppressed))

    if diagnostics:
        return 2
    if findings:
        return 1
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("scan interrupted", file=sys.stderr)
        raise SystemExit(130)