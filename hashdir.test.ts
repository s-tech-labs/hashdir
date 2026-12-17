// Tests for hashdir: hashing, tree walking, the manifest formats and the command line.
//
// Copyright (c) 2026 S-Tech Solutions — https://stech-sol.com
// SPDX-License-Identifier: MIT

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { formatManifest, manifestLine, sha256File, walkDir } from "./hashdir.ts";

const CLI = path.join(import.meta.dir, "hashdir.ts");
const { version: VERSION } = JSON.parse(fs.readFileSync(path.join(import.meta.dir, "package.json"), "utf-8"));
const DESCRIPTION = "Recursive SHA256 hashing for every file in a directory tree. Generates a manifest.";
const HELLO_SHA256 = "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03"; // "hello\n"
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

let workDir = "";

/** Creates files under workDir: { "src/a.txt": "hello\n", ... }. */
function makeTree(files: Record<string, string | Buffer>): void {
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(workDir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

beforeAll(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "hashdir-test-"));
  makeTree({
    "src/a.txt": "hello\n",
    "src/B.txt": "",
    "src/lib/util.ts": "export const x = 1;\n",
    "backup/notes.txt": "hello\n",
    "release/app.bin": Buffer.from([0, 1, 2, 3]),
  });
});

afterAll(() => {
  fs.rmSync(workDir, { recursive: true, force: true });
});

/** Runs the CLI the way a user would: `hashdir <args...>`, from workDir. */
function hashdir(...args: string[]) {
  const proc = Bun.spawnSync([process.execPath, "--no-install", CLI, ...args], { cwd: workDir });
  return { code: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}

describe("library", () => {
  test("sha256File matches the standard SHA-256 digest", () => {
    expect(sha256File(path.join(workDir, "src/a.txt"))).toBe(HELLO_SHA256);
    expect(sha256File(path.join(workDir, "src/B.txt"))).toBe(EMPTY_SHA256);
  });

  test("large files are hashed in chunks and give the same digest", () => {
    // 5 MiB plus a remainder spans several 1 MiB read chunks.
    const big = Buffer.alloc(5 * 1024 * 1024 + 12345);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 0xff;
    const file = path.join(workDir, "big.bin");
    fs.writeFileSync(file, big);
    try {
      expect(sha256File(file)).toBe(createHash("sha256").update(big).digest("hex"));
    } finally {
      fs.rmSync(file);
    }
  });

  test("walkDir lists every file, sorted by byte order on every machine", () => {
    const { entries, symlinks, errors } = walkDir(path.join(workDir, "src"));
    const names = entries.map((e) => path.relative(workDir, e.path));
    // Upper case sorts before lower case, and directories sort with files by name.
    expect(names).toEqual(["src/B.txt", "src/a.txt", "src/lib/util.ts"]);
    expect(entries[1]!.hash).toBe(HELLO_SHA256);
    expect(symlinks).toBe(0);
    expect(errors).toBe(0);
  });

  test("symbolic links are not followed, so loops and escapes are harmless", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hashdir-links-"));
    try {
      fs.writeFileSync(path.join(dir, "real.txt"), "hello\n");
      fs.symlinkSync(".", path.join(dir, "loop")); // points back at itself
      fs.symlinkSync("/etc/hostname", path.join(dir, "outside")); // points out of the tree
      const { entries, symlinks } = walkDir(dir);
      expect(entries.map((e) => path.basename(e.path))).toEqual(["real.txt"]);
      expect(symlinks).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test.skipIf(process.getuid?.() === 0)("unreadable files are reported and counted, not fatal", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hashdir-perm-"));
    try {
      fs.writeFileSync(path.join(dir, "ok.txt"), "hello\n");
      fs.writeFileSync(path.join(dir, "secret.txt"), "x");
      fs.chmodSync(path.join(dir, "secret.txt"), 0o000);
      const warnings: string[] = [];
      const { entries, errors } = walkDir(dir, (m) => warnings.push(m));
      expect(entries.map((e) => path.basename(e.path))).toEqual(["ok.txt"]);
      expect(errors).toBe(1);
      expect(warnings[0]).toContain("Could not hash");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("manifest lines use the sha256sum format, escaping awkward names like sha256sum", () => {
    expect(manifestLine({ path: "src/a.txt", hash: HELLO_SHA256 })).toBe(`${HELLO_SHA256}  src/a.txt`);
    expect(manifestLine({ path: "odd\nname\\x", hash: HELLO_SHA256 })).toBe(`\\${HELLO_SHA256}  odd\\nname\\\\x`);
  });

  test("formatManifest writes text or JSON", () => {
    const entries = [{ path: "a", hash: HELLO_SHA256 }];
    expect(formatManifest(entries, false)).toBe(`${HELLO_SHA256}  a\n`);
    expect(JSON.parse(formatManifest(entries, true))).toEqual(entries);
  });
});

describe("CLI: website usage examples", () => {
  test("hashdir -p ./src prints a sorted manifest", () => {
    const { code, stdout } = hashdir("-p", "./src");
    expect(code).toBe(0);
    expect(stdout).toBe(
      `${EMPTY_SHA256}  src/B.txt\n` +
        `${HELLO_SHA256}  src/a.txt\n` +
        `${sha256File(path.join(workDir, "src/lib/util.ts"))}  src/lib/util.ts\n`,
    );
  });

  test("hashdir -p ./backup -o manifest.txt writes the manifest to a file", () => {
    const { code, stdout } = hashdir("-p", "./backup", "-o", "manifest.txt");
    expect(code).toBe(0);
    expect(stdout).toBe("Hashes written to manifest.txt (1 files)\n");
    expect(fs.readFileSync(path.join(workDir, "manifest.txt"), "utf-8")).toBe(
      `${HELLO_SHA256}  backup/notes.txt\n`,
    );
  });

  test("hashdir -p ./release --json prints machine-readable output", () => {
    const { code, stdout } = hashdir("-p", "./release", "--json");
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual([
      { path: "release/app.bin", hash: createHash("sha256").update(Buffer.from([0, 1, 2, 3])).digest("hex") },
    ]);
  });
});

describe("CLI: every flag", () => {
  test("with no -p it hashes the current directory", () => {
    const { code, stdout } = hashdir("--json");
    expect(code).toBe(0);
    const paths = JSON.parse(stdout).map((e: { path: string }) => e.path);
    expect(paths).toContain("src/a.txt");
    expect(paths).toContain("backup/notes.txt");
  });

  test("long and short forms are equivalent", () => {
    expect(hashdir("--path", "src", "--output", "long.txt").code).toBe(0);
    expect(hashdir("-p", "src", "-o", "short.txt").code).toBe(0);
    expect(fs.readFileSync(path.join(workDir, "long.txt"), "utf-8")).toBe(
      fs.readFileSync(path.join(workDir, "short.txt"), "utf-8"),
    );
    expect(hashdir("-p", "src", "-j").stdout).toBe(hashdir("-p", "src", "--json").stdout);
  });

  test("-V/--version prints the S-Tech Labs banner", () => {
    const banner =
      `==> S-Tech Labs / hashdir v${VERSION} <==\n` +
      "\n" +
      `  Description:  ${DESCRIPTION}\n` +
      "  Repo:         https://github.com/s-tech-labs/hashdir\n" +
      "  License:      MIT\n" +
      "  Copyright:    (c) 2026 S-Tech Solutions — https://stech-sol.com\n" +
      "\n" +
      "  Part of S-Tech Labs — https://labs.stech-sol.com\n";
    for (const flag of ["-V", "--version"]) {
      expect(hashdir(flag)).toEqual({ code: 0, stdout: banner, stderr: "" });
    }
  });

  test("-h/--help documents every option, the website examples and the manual", () => {
    const { code, stdout, stderr } = hashdir("--help");
    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(stdout.startsWith(`hashdir v${VERSION} — ${DESCRIPTION}\n\nUsage:\n`)).toBe(true);
    for (const option of ["-p, --path", "-o, --output", "-j, --json", "-h, --help", "-V, --version"]) {
      expect(stdout).toContain(`\n  ${option} `);
    }
    for (const example of ["hashdir -p ./src", "hashdir -p ./backup -o manifest.txt", "hashdir -p ./release --json"]) {
      expect(stdout).toContain(`\n  ${example}\n`);
    }
    expect(stdout).toContain("\n  2  Usage error (bad option or argument)\n");
    expect(stdout.endsWith("\n\nManual: https://labs.stech-sol.com/tools/hashdir\n")).toBe(true);
    expect(hashdir("-h").stdout).toBe(stdout);
  });

  test("usage errors exit with status 2 and point to --help", () => {
    expect(hashdir("--bogus")).toEqual({
      code: 2,
      stdout: "",
      stderr: "hashdir: unknown option: --bogus\nRun 'hashdir --help' for usage.\n",
    });
    expect(hashdir("src")).toMatchObject({
      code: 2,
      stderr: expect.stringContaining("hashdir: unexpected argument: src\n"),
    });
    expect(hashdir("-o")).toMatchObject({
      code: 2,
      stderr: expect.stringContaining("hashdir: -o requires a file name\n"),
    });
    expect(hashdir("--path")).toMatchObject({
      code: 2,
      stderr: expect.stringContaining("hashdir: --path requires a directory\n"),
    });
  });

  test("a path that is not a directory exits with status 1", () => {
    expect(hashdir("-p", "missing")).toEqual({
      code: 1,
      stdout: "",
      stderr: "Error: 'missing' is not a valid directory\n",
    });
  });
});
