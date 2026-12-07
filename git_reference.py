"""Import commit history and reference dates from a local Git repository."""

import argparse
import os
import re
import subprocess
from datetime import datetime
from pathlib import Path


def configured_repositories():
    return [Path(path) for path in os.environ.get("TASK_GANTT_REPORT_GIT_REPOS", "").split(os.pathsep) if path]


def read_commits(repository, *options, timeout=60):
    result = subprocess.run(
        ["git", "-C", str(repository), "log", "--all", "-z", "--format=%H%x00%cI%x00%an%x00%B", *options],
        check=True, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
    )
    records = iter(result.stdout.split("\0"))
    for commit, stamp, author, message in zip(records, records, records, records):
        yield int(datetime.fromisoformat(stamp).timestamp()), commit, author, message.strip()


def build_reference(repositories, ticket, matches):
    matches = sorted(set(matches))
    reference = {"repository": ", ".join(path.name or str(path) for path in repositories),
                 "ticket": ticket, "commit_count": len(matches), "commits": matches}
    if matches:
        reference["first_at"], reference["first_hash"] = matches[0][:2]
        reference["last_at"], reference["last_hash"] = matches[-1][:2]
    return reference


def read_reference(repository, ticket):
    # Match a complete ticket token, so PROJ-12 does not include PROJ-123.
    key = re.compile(rf"(?<![\w-]){re.escape(ticket)}(?![\w-])")
    matches = [(stamp, commit, message) for stamp, commit, _, message in read_commits(repository)
               if key.search(message)]
    return build_reference([repository], ticket, matches)


def reference_for_title(title):
    repositories = configured_repositories()
    source = os.environ.get("TASK_GANTT_REPORT_TASK_ID_REGEX", "")
    if not repositories or not source:
        return None
    pattern = re.compile(source)
    match = pattern.search(title)
    if not match or not match[0]:
        return None
    ticket = match[0]
    matches = {}
    for repository in repositories:
        for stamp, commit, _, message in read_commits(repository):
            if commit not in matches and any(found[0] == ticket for found in pattern.finditer(message)):
                matches[commit] = (stamp, commit, message)
    return build_reference(repositories, ticket, matches.values())


def main():
    import tracker

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--task", required=True, type=int, help="タスクID")
    parser.add_argument("--repo", required=True, type=Path, help="ローカルGitリポジトリ")
    parser.add_argument("--ticket", required=True, help="コミットメッセージ内のチケットキー（例 PROJ-123）")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*", args.ticket) or len(args.ticket) > 80:
        parser.error("チケットキーは80文字以内の半角英数字、ハイフン、アンダースコアで入力してください。")
    tracker.initialize()
    try:
        with tracker.database() as connection:
            tracker.find_task(connection, args.task)
        reference = read_reference(args.repo.resolve(), args.ticket)
        tracker.update_git_reference(args.task, reference)
    except (tracker.Invalid, OSError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"取込失敗: {exc}\n")
    print(f"タスク #{args.task} に {reference['commit_count']} 件のコミットを取り込みました。")


if __name__ == "__main__":
    main()
