# hashdir

> Recursive SHA256 hashing for every file in a directory tree. Generates a manifest.

Walks a directory tree and computes SHA256 hashes for every file, producing a sorted manifest of
hashes and paths. Useful for verifying file integrity across backups, detecting changes in directory
snapshots, or generating checksum manifests for release archives. Outputs in text or JSON format.

| Version | Language | Platform | Licence |
| --- | --- | --- | --- |
| 0.1.1 | TypeScript (Bun) | Linux, with the Bun runtime | MIT |

Manual, downloads and checksums: <https://labs.stech-sol.com/tools/hashdir>

## Features

- Recursive SHA256 hashing of all files in a directory
- Sorted output manifest with hash per file
- JSON output for machine consumption
- Output to file or stdout

## Install

```sh
curl -LO https://labs.stech-sol.com/downloads/hashdir/0.1.1/hashdir_linux_amd64
chmod +x hashdir_linux_amd64
sudo mv hashdir_linux_amd64 /usr/local/bin/hashdir
# needs the Bun runtime on PATH: https://bun.sh
```

Check the download against the published SHA-256 checksums:

```sh
curl -LO https://labs.stech-sol.com/downloads/hashdir/0.1.1/hashdir_0.1.1_checksums.txt
sha256sum --check --ignore-missing hashdir_0.1.1_checksums.txt
```

## Usage

```text
hashdir v0.1.1 — Recursive SHA256 hashing for every file in a directory tree. Generates a manifest.

Usage:
  hashdir [-p <DIR>] [-o <FILE>] [-j]

Options:
  -p, --path <DIR>      Directory to hash (default: .)
  -o, --output <FILE>   Write the manifest to a file (default: stdout)
  -j, --json            Output as JSON
  -h, --help            Show this help and exit
  -V, --version         Show version and licence and exit

Examples:
  hashdir -p ./src
  hashdir -p ./backup -o manifest.txt
  hashdir -p ./release --json

Notes:
  The text manifest uses the sha256sum format: check it with sha256sum -c.
  Symbolic links inside the tree are counted and skipped, never followed.

Exit status:
  0  Every file was hashed
  1  A file or directory could not be read, or the output could not be written
  2  Usage error (bad option or argument)

Manual: https://labs.stech-sol.com/tools/hashdir
```

## Requirements

- Bun (https://bun.sh). The download is a single bundled script with nothing to install from npm.
- Dependencies: Bun runtime — uses built-in crypto module for SHA256

## Build from source

```sh
git clone https://github.com/s-tech-labs/hashdir.git
cd hashdir
bun install --frozen-lockfile
bun build ./hashdir.ts --target=bun --outfile=dist/hashdir
./dist/hashdir --version
```

## Test

```sh
bun install --frozen-lockfile
bun test
```

## Licence

MIT. Copyright (c) 2026 S-Tech Solutions. See [LICENSE](LICENSE).

---

Part of [S-Tech Labs](https://labs.stech-sol.com), the open source side of [S-Tech Solutions](https://stech-sol.com).
For work bigger than a small tool, [Corporate IO](https://corporate-io.com) is S-Tech's custom software house.
