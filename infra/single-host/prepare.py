#!/usr/bin/env python3
"""Create private single-host configuration once. Never prints generated secrets."""
import argparse
import base64
import os
from pathlib import Path
import re
import secrets
from urllib.parse import quote, urlencode, urlunsplit


def valid_domain(value):
    return (isinstance(value, str) and len(value) <= 253 and "." in value
            and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                    for label in value.split(".")))


def configuration(domain):
    if not valid_domain(domain):
        raise ValueError("Use a lowercase DNS hostname without a scheme, port or path.")
    root, app, backup, token, authz, postgres, redis, jwt = [secrets.token_hex(32) for _ in range(8)]
    def uri(user, password, database, auth_database):
        return urlunsplit(("mongodb", f"{user}:{quote(password, safe='')}@mongo:27017", "/" + database,
                          urlencode({"authSource": auth_database, "replicaSet": "rs0",
                                     "retryWrites": "true", "w": "majority"}), ""))
    app_uri = uri("vantory_app", app, "vantory", "vantory")
    backup_uri = uri("vantory_backup", backup, "", "admin")
    files = {
        "mongo-admin.env": f"MONGO_INITDB_ROOT_USERNAME=vantory_root\nMONGO_INITDB_ROOT_PASSWORD={root}\n",
        "mongo-init.env": (f"MONGO_ROOT_USER=vantory_root\nMONGO_ROOT_PASSWORD={root}\n"
                           f"MONGO_APP_PASSWORD={app}\nMONGO_BACKUP_PASSWORD={backup}\n"),
        "backup.env": f"MONGO_BACKUP_URI={backup_uri}\n",
        "judge-db.env": f"POSTGRES_DB=judge0\nPOSTGRES_USER=judge0\nPOSTGRES_PASSWORD={postgres}\n",
        "judge-redis.env": f"REDIS_PASSWORD={redis}\n",
        "owner.env": "# Complete owner enrollment privately before enabling managed access.\n",
        "app.env": (f"MONGODB_URI={app_uri}\n"
                    f"JWT_SECRET={jwt}\nAUTH_APP_URL=https://{domain}\nNEXT_PUBLIC_APP_URL=https://{domain}\n"
                    f"JUDGE0_URL=http://judge0-server:2358\nJUDGE0_TOKEN={token}\nJUDGE0_ALLOW_INTERNAL_HTTP=true\n"
                    "JUDGE0_PYTHON_LANGUAGE_ID=71\nJUDGE0_SQL_LANGUAGE_ID=82\n"
                    "MANAGED_ACCESS_ENABLED=false\nALLOW_DEMO_SEED=false\n"
                    "GEMINI_API_KEY=\nINTERVIEW_CLOUD_VOICE_ENABLED=false\n"
                    "NEXT_TELEMETRY_DISABLED=1\nNODE_OPTIONS=--max-old-space-size=1536\n"),
    }
    judge = {
        "JUDGE0_TELEMETRY_ENABLE": "false", "AUTHN_HEADER": "X-Auth-Token",
        "AUTHN_TOKEN": token, "AUTHZ_TOKEN": authz,
        "POSTGRES_HOST": "judge-db", "POSTGRES_DB": "judge0", "POSTGRES_USER": "judge0",
        "POSTGRES_PASSWORD": postgres, "REDIS_HOST": "judge-redis", "REDIS_PASSWORD": redis,
        "ENABLE_WAIT_RESULT": "true", "ENABLE_CALLBACKS": "false",
        "ENABLE_ADDITIONAL_FILES": "false", "ENABLE_BATCHED_SUBMISSIONS": "false",
        "ENABLE_COMPILER_OPTIONS": "false", "ENABLE_COMMAND_LINE_ARGUMENTS": "false",
        "ENABLE_SUBMISSION_DELETE": "false", "ALLOW_ENABLE_NETWORK": "false", "ENABLE_NETWORK": "false",
        "ALLOW_ENABLE_PER_PROCESS_AND_THREAD_TIME_LIMIT": "false",
        "ALLOW_ENABLE_PER_PROCESS_AND_THREAD_MEMORY_LIMIT": "false",
        "ENABLE_PER_PROCESS_AND_THREAD_TIME_LIMIT": "false",
        "ENABLE_PER_PROCESS_AND_THREAD_MEMORY_LIMIT": "false",
        "COUNT": "1", "MAX_QUEUE_SIZE": "10",
        "CPU_TIME_LIMIT": "2", "MAX_CPU_TIME_LIMIT": "2",
        "WALL_TIME_LIMIT": "5", "MAX_WALL_TIME_LIMIT": "5",
        "MEMORY_LIMIT": "128000", "MAX_MEMORY_LIMIT": "128000",
        "MAX_PROCESSES_AND_OR_THREADS": "8", "MAX_MAX_PROCESSES_AND_OR_THREADS": "8",
        "MAX_FILE_SIZE": "1024", "MAX_MAX_FILE_SIZE": "1024",
        "NUMBER_OF_RUNS": "1", "MAX_NUMBER_OF_RUNS": "1",
        "RAILS_MAX_THREADS": "2", "RAILS_SERVER_PROCESSES": "1",
        "SECRET_KEY_BASE": secrets.token_hex(64),
    }
    files["judge0.conf"] = "".join(f"{key}={value}\n" for key, value in judge.items())
    files["mongo-keyfile"] = base64.b64encode(secrets.token_bytes(512)).decode() + "\n"
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--domain", required=True)
    parser.add_argument("--config-dir", default="/etc/vantory-single-host")
    parser.add_argument("--backup-dir", default="/var/backups/vantory")
    args = parser.parse_args()
    if os.name != "posix" or os.geteuid() != 0:
        raise SystemExit("Run configuration preparation as root on the intended Linux host.")
    files = configuration(args.domain)
    directory, backups = Path(args.config_dir), Path(args.backup_dir)
    for path in [directory, backups]:
        if not path.is_absolute() or not re.fullmatch(r"/[a-zA-Z0-9_./-]+", str(path)):
            raise SystemExit("Use an absolute directory without spaces or shell characters.")
    if directory.exists():
        raise SystemExit("Configuration directory exists. Refusing to overwrite or rotate existing secrets.")
    os.umask(0o077)
    directory.mkdir(parents=True, mode=0o700)
    (directory / "owner").mkdir(mode=0o700)
    backups.mkdir(parents=True, exist_ok=True, mode=0o700)
    files["compose.env"] = f"APP_DOMAIN={args.domain}\nCONFIG_DIR={directory}\nBACKUP_DIR={backups}\nRELEASE_TAG=local\nMANAGED_ACCESS_ENABLED=false\n"
    for name, value in files.items():
        path = directory / name
        with path.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(value)
        path.chmod(0o600)
    # Official MongoDB/Judge0 images read their mounted files as these UIDs.
    os.chown(directory / "mongo-keyfile", 999, 999)
    (directory / "mongo-keyfile").chmod(0o400)
    os.chown(directory / "judge0.conf", 1000, 1000)
    (directory / "judge0.conf").chmod(0o400)
    print("Private configuration prepared. No services started. Complete server checks and migration before publication.")


if __name__ == "__main__":
    main()
