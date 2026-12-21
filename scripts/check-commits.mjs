import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const pattern = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9][a-z0-9._-]*\))?!?: \S.*$/u;

function check(title, ref) {
  if (pattern.test(title) && [...title].length <= 72 && title === title.trimEnd() && !title.endsWith(".")) return;
  console.error(`${ref} — invalid commit title. See AGENTS.md for the format and examples.`);
  process.exitCode = 1;
}

function checkCommits(revisions) {
  if (!revisions.length) return;
  const log = execFileSync("git", ["log", "--no-merges", "--format=%h %s", ...revisions, "--"], { encoding: "utf8" });
  for (const line of log.split("\n")) {
    if (!line) continue;
    const space = line.indexOf(" ");
    check(line.slice(space + 1), line.slice(0, space));
  }
}

const [arg, title] = process.argv.slice(2);
if (arg === "--title") {
  check(title ?? "", "Proposed commit");
} else if (arg === "--event") {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  if (event.pull_request) {
    const { base, head } = event.pull_request;
    checkCommits([`${base.sha}..${head.sha}`]);
  } else if (!event.deleted) {
    // New branches and force pushes may have no reachable previous tip.
    if (event.created || event.forced) {
      if (event.commits.length) checkCommits(["--no-walk", ...event.commits.map(commit => commit.id)]);
    } else {
      checkCommits([`${event.before}..${event.after}`]);
    }
  }
} else {
  checkCommits(["--no-walk", arg ?? "HEAD"]);
}
