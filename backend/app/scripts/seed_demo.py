"""CLI entry point for seeding or cleaning DEVRECALL's isolated demo workspace.

Examples:
    python -m app.scripts.seed_demo
    python -m app.scripts.seed_demo --cleanup
    python -m app.scripts.seed_demo --seed-hindsight --confirm-hindsight
"""

from __future__ import annotations

import argparse
import sys

from app.services.demo_fixtures import DEMO_DEFAULT_PASSWORD, DEMO_USERS
from app.services.demo_seed import cleanup_demo_workspace, seed_demo_workspace


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.scripts.seed_demo",
        description=(
            "Seed or clean deterministic synthetic demo data in an isolated demo "
            "SQLite database (never touches devrecall.db)."
        ),
    )
    parser.add_argument(
        "--cleanup",
        action="store_true",
        help="Remove deterministic demo records from the demo database.",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional explicit demo SQLite URL (defaults to DEMO_DATABASE_URL, e.g. sqlite:///./demo.db).",
    )
    parser.add_argument(
        "--seed-hindsight",
        action="store_true",
        help="Opt in to syncing seeded demo experiences into isolated devrecall-demo-* banks.",
    )
    parser.add_argument(
        "--cleanup-hindsight",
        action="store_true",
        help="Opt in with --cleanup to delete isolated devrecall-demo-* Hindsight banks.",
    )
    parser.add_argument(
        "--confirm-hindsight",
        action="store_true",
        help="Required explicit confirmation when mutating isolated demo Hindsight banks.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if args.cleanup:
            summary = cleanup_demo_workspace(
                database_url=args.database_url,
                cleanup_hindsight=args.cleanup_hindsight,
                confirm_hindsight=args.confirm_hindsight,
            )
            print(f"[DEVRECALL Demo Cleanup] Database: {summary.database_url}")
            print(
                f"Removed: {summary.users_deleted} users, {summary.projects_deleted} projects, "
                f"{summary.experiences_deleted} experiences, {summary.runs_deleted} agent runs, "
                f"{summary.repo_links_deleted} demo links, {summary.code_chunks_deleted} code chunks."
            )
            if args.cleanup_hindsight:
                print(
                    f"Hindsight demo banks deleted: {summary.hindsight_banks_deleted}"
                    + (
                        f" | Errors: {'; '.join(summary.hindsight_errors)}"
                        if summary.hindsight_errors
                        else ""
                    )
                )
            return 0

        summary = seed_demo_workspace(
            database_url=args.database_url,
            seed_hindsight=args.seed_hindsight,
            confirm_hindsight=args.confirm_hindsight,
        )
        print(f"[DEVRECALL Demo Seeder] Isolated Database: {summary.database_url}")
        print(
            f"Seeded: {summary.users_seeded} demo users, {summary.projects_seeded} projects, "
            f"{summary.experiences_seeded} experiences, {summary.agent_runs_seeded} agent runs, "
            f"{summary.repo_links_seeded} local demo repo fixtures, {summary.code_chunks_seeded} code chunks."
        )
        if summary.hindsight_skipped_reason:
            print(f"Hindsight seeding: {summary.hindsight_skipped_reason}")
        else:
            print(
                f"Hindsight seeding: retained {summary.hindsight_seeded_experiences} demo memories "
                f"into isolated banks: {', '.join(summary.demo_bank_ids)}"
            )
        print("Synthetic demo login accounts:")
        for u in DEMO_USERS:
            print(f"  - {u.full_name}: {u.email} (username: {u.username}) / password: {DEMO_DEFAULT_PASSWORD}")
        return 0
    except RuntimeError as exc:
        print(f"[DEVRECALL Demo Safety Guardrail] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
