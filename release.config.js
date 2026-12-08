// semantic-release, run by .github/workflows/release.yml.
//
// It reads the conventional commits since the last tag (fix: a patch release,
// feat: a minor release, BREAKING CHANGE: a major release), tags the commit
// v<version>, and publishes a GitHub release. alpha and beta make prereleases,
// e.g. 0.2.0-alpha.1, which Python's packaging normalizes to 0.2.0a1.
//
// Only main commits release files. On every branch, semantic-release writes the
// version into src/cache_results/__version__.py (scripts/write_version.sh),
// which pyproject.toml reads. On main, it also updates CHANGELOG.md, and
// commits both before it tags. A prerelease from alpha or beta commits nothing:
// it tags the pushed commit as it is, and the Release workflow's dist job
// writes the prerelease's version again before it builds. If both branches
// committed these files, each release on main and each prerelease on alpha
// would change the same lines, and every pull request from alpha to main would
// conflict on them. After a release, the workflow merges main back into alpha
// and beta, which can't conflict either: they never change those files.
const { execSync } = require("node:child_process");

const RELEASE_BRANCH = "main";

/**
 * The branch being released: the workflow's ref, or the checkout's branch, e.g. for a local dry run.
 */
function currentBranch() {
  if (process.env.GITHUB_REF_NAME) {
    return process.env.GITHUB_REF_NAME;
  }
  return execSync("git rev-parse --abbrev-ref HEAD").toString().trim();
}

const commitsReleaseFiles = currentBranch() === RELEASE_BRANCH;

const changelog = ["@semantic-release/changelog", { changelogFile: "CHANGELOG.md" }];
const commit = [
  "@semantic-release/git",
  {
    assets: ["CHANGELOG.md", "src/cache_results/__version__.py"],
    message: "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}",
  },
];

module.exports = {
  branches: [
    RELEASE_BRANCH,
    { name: "beta", prerelease: true },
    { name: "alpha", prerelease: true },
  ],
  plugins: [
    "@semantic-release/commit-analyzer",
    "@semantic-release/release-notes-generator",
    ...(commitsReleaseFiles ? [changelog] : []),
    ["@semantic-release/exec", { prepareCmd: "scripts/write_version.sh '${nextRelease.version}'" }],
    ...(commitsReleaseFiles ? [commit] : []),
    "@semantic-release/github",
  ],
};
