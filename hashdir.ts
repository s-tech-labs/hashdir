#!/usr/bin/env bun
// hashdir — Recursive SHA256 hashing for every file in a directory tree. Generates a manifest.
//
// Copyright (c) 2026 S-Tech Solutions — https://stech-sol.com
// SPDX-License-Identifier: MIT
// https://github.com/s-tech-labs/hashdir · https://labs.stech-sol.com/tools/hashdir

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

const TOOL = "hashdir";
const VERSION = "0.1.1";
const DESCRIPTION = "Recursive SHA256 hashing for every file in a directory tree. Generates a manifest.";

// Files are hashed in chunks of this size, so memory use stays flat for any file size.
const CHUNK_SIZE = 1024 * 1024;

export interface Entry {
  path: string;
  hash: string;
}

export interface WalkResult {
  entries: Entry[];
  /** Symbolic links met while walking; they are listed, never followed. */
  symlinks: number;
  /** Files or directories that could not be read. */
  errors: number;
}

const VERSION_TEXT = `==> S-Tech Labs / ${TOOL} v${VERSION} <==

  Description:  ${DESCRIPTION}
  Repo:         https://github.com/s-tech-labs/${TOOL}
  License:      MIT
  Copyright:    (c) 2026 S-Tech Solutions — https://stech-sol.com

  Part of S-Tech Labs — https://labs.stech-sol.com`;

const HELP_TEXT = `${TOOL} v${VERSION} — ${DESCRIPTION}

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

Manual: https://labs.stech-sol.com/tools/${TOOL}`;

/** SHA-256 of a regular file, read in fixed-size chunks. Symlinks are refused. */
export function sha256File(filePath: string): string {
  const flags =
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
  const fd = fs.openSync(filePath, flags);
  try {
    if (!fs.fstatSync(fd).isFile()) {
      throw new Error("not a regular file");
    }
    const hash = createHash("sha256");
    const buf = Buffer.allocUnsafe(CHUNK_SIZE);
    let n: number;
    while ((n = fs.readSync(fd, buf, 0, CHUNK_SIZE, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
    return hash.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

// Byte order, not locale order, so the manifest is identical on every machine.
function byName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Walks a directory tree and hashes every regular file, sorted by path. */
export function walkDir(
  root: string,
  warn: (message: string) => void = (message) => console.error(message),
): WalkResult {
  const result: WalkResult = { entries: [], symlinks: 0, errors: 0 };
  const visited = new Set<string>();

  const walk = (dirPath: string): void => {
    let names: string[];
    try {
      const stat = fs.statSync(dirPath);
      // Bind mounts can make a directory contain itself; never enter one twice.
      const id = `${stat.dev}:${stat.ino}`;
      if (visited.has(id)) {
        warn(`Warning: Skipping ${dirPath}: directory already visited`);
        return;
      }
      visited.add(id);
      names = fs.readdirSync(dirPath).sort(byName);
    } catch (e) {
      warn(`Warning: Could not read ${dirPath}: ${(e as Error).message}`);
      result.errors++;
      return;
    }

    for (const name of names) {
      const fullPath = path.join(dirPath, name);
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(fullPath);
      } catch (e) {
        warn(`Warning: Could not stat ${fullPath}: ${(e as Error).message}`);
        result.errors++;
        continue;
      }
      if (stat.isSymbolicLink()) {
        result.symlinks++;
      } else if (stat.isDirectory()) {
        walk(fullPath);
      } else if (stat.isFile()) {
        try {
          result.entries.push({ path: fullPath, hash: sha256File(fullPath) });
        } catch (e) {
          warn(`Warning: Could not hash ${fullPath}: ${(e as Error).message}`);
          result.errors++;
        }
      }
    }
  };

  walk(root);
  return result;
}

/** One manifest line, escaped the way sha256sum does for names holding \, CR or LF. */
export function manifestLine(entry: Entry): string {
  if (!/[\\\n\r]/.test(entry.path)) {
    return `${entry.hash}  ${entry.path}`;
  }
  const escaped = entry.path.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
  return `\\${entry.hash}  ${escaped}`;
}

export function formatManifest(entries: Entry[], json: boolean): string {
  if (json) {
    return JSON.stringify(entries, null, 2) + "\n";
  }
  return entries.map((entry) => manifestLine(entry) + "\n").join("");
}

/** Reports a mistake on the command line and returns exit status 2. */
function usageError(message: string): number {
  console.error(`${TOOL}: ${message}`);
  console.error(`Run '${TOOL} --help' for usage.`);
  return 2;
}

/** Runs the command line and returns the exit status. */
export function main(args: string[]): number {
  let dirPath = ".";
  let outputFile = "";
  let jsonOutput = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    switch (arg) {
      case "-V":
      case "--version":
        console.log(VERSION_TEXT);
        return 0;
      case "-h":
      case "--help":
        console.log(HELP_TEXT);
        return 0;
      case "-p":
      case "--path": {
        const next = args[++i];
        if (!next) return usageError(`${arg} requires a directory`);
        dirPath = next;
        break;
      }
      case "-o":
      case "--output": {
        const next = args[++i];
        if (!next) return usageError(`${arg} requires a file name`);
        outputFile = next;
        break;
      }
      case "-j":
      case "--json":
        jsonOutput = true;
        break;
      default:
        return usageError(arg.startsWith("-") ? `unknown option: ${arg}` : `unexpected argument: ${arg}`);
    }
  }

  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    console.error(`Error: '${dirPath}' is not a valid directory`);
    return 1;
  }

  const result = walkDir(dirPath);
  if (result.symlinks > 0) {
    console.error(`Note: ${result.symlinks} symbolic link(s) not followed`);
  }

  const output = formatManifest(result.entries, jsonOutput);
  if (outputFile) {
    try {
      fs.writeFileSync(outputFile, output, "utf-8");
    } catch (e) {
      console.error(`Error: Could not write ${outputFile}: ${(e as Error).message}`);
      return 1;
    }
    console.log(`Hashes written to ${outputFile} (${result.entries.length} files)`);
  } else {
    process.stdout.write(output);
  }

  return result.errors > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
