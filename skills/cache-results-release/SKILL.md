---
name: cache-results-release
description: Use when working on cache-results' CI/CD, dependencies or releases - the requirements files (requirements/in/constraints.in, base.in, local.in, compiled by make python-requirements), the CI workflow (lint, test matrix, Redis, build), Codecov, semantic-release (release.config.js, versions, the changelog, tags, prereleases from alpha and beta), the Release workflow and PyPI trusted publishing, supported Python and Django versions, and bumping Smarter's pin - or when asked why CI failed, what the next version will be, or how to cut a release.
---

# cache-results CI/CD and Releases

## CI (`.github/workflows/ci.yml`)

Runs on every pull request, and as the first job of every Release run, which
starts on every push to `main`, `alpha` and `beta`:

| Job     | What it does                                                                        |
| ------- | ----------------------------------------------------------------------------------- |
| `lint`  | `pre-commit run --all-files`: the same hooks as `make lint`                         |
| `test`  | `coverage run -m pytest` on six Python/Django pairs, against the local-memory cache |
| `redis` | the same on Python 3.14 with Django 6.0, against a Redis service                    |
| `build` | after the others: `python -m build`, `twine check --strict`, the `dist` artifact    |

Every `make` target has a CI counterpart, and the other way round: keep them
consistent when you change either.

```console
gh run list --limit 5
gh run view <id>            # jobs and annotations
gh run view <id> --log-failed
```

- Each test job uploads `coverage.xml` to **Codecov** (`codecov.yml`: 95%
  project and patch targets), flagged `locmem` or `redis`. Codecov merges them.
  The upload needs the repository secret `CODECOV_TOKEN`, and never fails CI.
- Action versions are pinned to a major (`actions/checkout@v7`). Look up the
  latest with `gh api repos/<owner>/<action>/releases/latest --jq .tag_name`
  rather than from memory; an old major shows a Node.js deprecation
  annotation.
- Lint workflows with actionlint before committing:
  `docker run --rm -v "$(pwd)":/repo --workdir /repo rhysd/actionlint:latest`.

## Versions come from commits: semantic-release

`release.config.js` configures semantic-release. From the conventional
commits since the last tag (`cache-results-git-commits`):

- `fix` and `perf` make a patch release, `feat` a minor one, a
  `BREAKING CHANGE:` footer a major one. Other types make none.
- On `main`, it writes the version into `src/cache_results/__version__.py`
  (`scripts/write_version.sh`, which `pyproject.toml` reads, through
  hatchling), updates `CHANGELOG.md`, commits both as
  `chore(release): <version> [skip ci]`, tags `v<version>`, and publishes a
  GitHub release.
- **Only `main` commits release files.** A prerelease from `alpha` or `beta`
  tags the pushed commit as it is, and the `dist` job writes its version before
  it builds. `release.config.js` leaves out the changelog and git plugins on
  any branch but `main`. If both branches committed `__version__.py` and
  `CHANGELOG.md`, each release on `main` and each prerelease on `alpha` would
  change the same lines, and every pull request from `alpha` to `main` would
  conflict on them. Don't add a release commit back to prereleases (ADR-012).
- **Never edit `__version__.py` or `CHANGELOG.md` by hand**, and never write a
  `chore(release)` commit.
- `main` makes releases. `alpha` and `beta` make prereleases, e.g.
  `0.2.0-alpha.1`, which Python's packaging normalizes to `0.2.0a1`.
- With no tags at all, semantic-release's first release is `1.0.0`. The
  project starts at `0.1.0` by tagging the first feature commit `v0.1.0`
  (the user does this; never run `git tag`).

## The Release workflow (`.github/workflows/release.yml`)

Runs on **every push to `main`, `alpha` and `beta`**: a push to `main` makes a
release, and a push to `alpha` or `beta` a prerelease. A push whose commits
since the last tag release nothing (`docs`, `ci`, `build`, `chore`, ...) runs CI
and stops. semantic-release's own commit ends in `[skip ci]`, so it starts no
run. Runs are one at a time per branch: a push during a release waits, then
releases everything since the last tag. It can also be started by hand:

```console
make release-dry-run     # gh workflow run release.yml -f dry_run=true: CI, then the next version
make release             # the same as a push, e.g. to re-run a release
gh run watch
```

1. `ci`: the whole CI workflow (`ci.yml` is also a reusable workflow). Nothing
   is released unless it passes.
2. `release`: semantic-release, as above. A dry run stops here, and the run's
   summary shows the last and next versions.
3. `dist`: checks out the new tag, writes the release's version into
   `__version__.py` (a prerelease's tag doesn't have it), builds,
   `twine check --strict`, and fails unless `__version__.py` is the release, and `dist/` holds exactly one wheel
   and one sdist of it, named with the PEP 440 spelling (`0.2.0-alpha.1` is
   `0.2.0a1`).
4. `attach`: uploads the distributions to the GitHub release.
5. `publish-testpypi`, then `verify-testpypi`: a rehearsal on TestPyPI, when
   the variable `PUBLISH_TO_TESTPYPI` is `"true"`. The verify job installs the
   upload back, its dependencies from PyPI and only cache-results from TestPyPI
   (anyone can upload a look-alike of a dependency there), and checks the
   installed `__version__`. It reads
   those dependencies from the uploaded package's own metadata
   (`importlib.metadata.requires`), so there is no list to keep in step with
   `pyproject.toml`: a hand-written one once missed a dependency, and the job
   failed with `ModuleNotFoundError`.
6. `publish-pypi`, then `verify-pypi`: PyPI, **from `main` only**, when
   `PUBLISH_TO_PYPI` is `"true"`, and only if the rehearsal passed or is off.
   Prereleases from `alpha` and `beta` stop at TestPyPI.
7. `publish-docs`: once `verify-pypi` passed, and when `PUBLISH_DOCS` is
   `"true"`, builds the Sphinx site from the release tag (warnings are errors),
   syncs it to the docs bucket, invalidates CloudFront, and waits until
   https://docs.cache-results.smarter.sh/ shows the new version. It runs in the
   `docs` environment and signs in to AWS with GitHub's OIDC token, as the
   role in `terraform/docs/github_actions.tf`, which only that environment can
   assume and which can only sync the bucket and invalidate the distribution.
   So the site always documents what PyPI serves, and prereleases never reach it.
8. `merge-main`: after a release on `main`, merges `main` into `alpha` and
   `beta` (when it exists) with a plain merge, so that they have its tag (the
   next prerelease counts from it) and its release commit. It can't conflict
   on the release files, which only `main` changes. A conflict in the code
   fails the job, for a person to resolve: it never picks a side.

- Releasing and publishing are **one workflow**, so that a tagged release
  can't miss PyPI. Don't split them.
- Uploads use **trusted publishing** (OIDC): there is no PyPI token anywhere.
  Each index needs `release.yml` registered as a trusted publisher of the
  `cache-results` project, for the `testpypi` and `pypi` environments.
- Uploads `skip-existing`, so a run that failed after an upload can be run
  again.

- The README's and docs' status badge is the Release workflow's, on `main`:
  `ci.yml` runs on pushes only inside it.

Secrets: `CODECOV_TOKEN` (coverage), and `PAT` only when `main` is protected
against `GITHUB_TOKEN`'s pushes. Variables: `PUBLISH_TO_TESTPYPI` and
`PUBLISH_TO_PYPI`, `"false"` until the trusted publishers are registered;
`PUBLISH_DOCS`, `"false"` until the publisher role exists; and
`DOCS_AWS_ROLE_ARN`, `DOCS_BUCKET` and `DOCS_DISTRIBUTION_ID`, which are
`terraform/docs`' outputs `publisher_role_arn`, `bucket_name` and
`distribution_id`. They are repository variables, not files, because this
public repository must not contain an account or distribution id. The `docs`
environment allows only `main`, as `pypi` does.

## When a release didn't happen

When the user says that a release didn't happen, they mean `main`, PyPI and
the docs site, unless they say otherwise. A prerelease on `alpha` or TestPyPI
is not an answer. Work down this list, stop at the first step that explains
it, and fix it or hand the user the one command or click that does:

1. **Did a Release run start?** `gh run list --workflow release.yml --branch main --limit 5`.
   A push to `alpha` or `beta` makes a prerelease, which stops at TestPyPI.
2. **Did CI pass?** `gh run view <id> --log-failed`. Nothing is released
   unless it does.
3. **Was anything releasable?**
   `git log --oneline "$(git describe --tags --abbrev=0 origin/main)"..origin/main`.
   Only `fix`, `perf`, `feat` and a `BREAKING CHANGE:` footer release;
   `docs`, `ci`, `build` and `chore` don't. The fix is a commit of the right
   type, never a hand-made tag or version. `origin/main` is only as fresh
   as the last fetch: compare it with `gh release list --limit 3`.
4. **Did it publish?** `gh variable list`: `publish-pypi` is skipped unless
   `PUBLISH_TO_PYPI` is `"true"`, and waits for `verify-testpypi` when the
   rehearsal is on. A failed upload can be re-run (`make release`): uploads
   `skip-existing`.
5. **Is the docs site behind?** `publish-docs` runs only after `verify-pypi`,
   and only when `PUBLISH_DOCS` is `"true"`.
6. **Is it on PyPI, but not in Smarter?** A release reaches Smarter only
   when its pin is bumped: see [Smarter's pin](#smarters-pin).

Changing a repository variable or re-running a release is the user's call:
give them the command rather than running it.

## Dependencies and requirements

Laid out as Smarter's (`../smarter/smarter/requirements/`), see ADR-013:

| File                                 | What it holds                                                           |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `pyproject.toml`                     | What the **published** package needs: Django, asgiref, and the extras   |
| `requirements/in/constraints.in`     | Global version constraints, with a reason each. Every `.in` includes it |
| `requirements/in/base.in`            | The runtime requirements, unpinned                                      |
| `requirements/in/local.in`           | `-r base.in`, plus every developer tool, unpinned and commented         |
| `requirements/base.txt`, `local.txt` | **Generated** by pip-compile: every version pinned. Never edit by hand  |

```console
make python-requirements   # pip-compile --upgrade both .in files, then install local.txt and the package
make init                  # rebuild venv/ from local.txt, install the package editable, and the git hooks
```

- A new development tool goes into `in/local.in`, with a comment saying what
  it is for, then `make python-requirements`. A new runtime dependency is a
  decision (ADR-001 allows only Django and asgiref): it goes into
  `pyproject.toml` **and** `in/base.in`, with the same lower bound in
  `constraints.in`.
- A version that must be avoided goes into `constraints.in`, with the reason,
  as Smarter's does (e.g. `pip-tools>=7.6.1`).
- `--no-strip-extras` keeps `coverage[toml]`'s extra in `local.txt`.
- The compiled files are committed, as a `build(deps):` commit.
- CI installs the package with its extras and an unpinned Django of each
  matrix version, not `local.txt`, so that it tests what users install.

## Supported versions

Python 3.10 and newer, Django 4.2 and newer. Each `ci.yml` matrix entry pairs a
Django release with Python versions it supports. When a Django or Python
release arrives or reaches end of life, change together: the matrix, the
`pyproject.toml` classifiers (and `requires-python`), the README's badges and
installation text, and `CLAUDE.md`. Dropping a version is a breaking change.

## Smarter's pin

Smarter (`../smarter`) installs this package from PyPI, pinned as
`cache-results==<version>` in `smarter/requirements/in/base.in`'s compiled
files (`base.txt`, `docker.txt`, `docs.txt`, `local.txt`). A release reaches
Smarter only when that pin is bumped, in a commit of Smarter's own
(`../smarter/skills/smarter-git-commits`, scope `cache`). Smarter's Docker
image runs `manage.py` while it builds, so a Smarter change that needs a new
api here can't be built until that version is on PyPI. To test it before
then, build a wheel (`python -m build --wheel`) and `pip install --no-deps`
it into the running `smarter-api` container
(`../smarter/skills/smarter-docker-environment`).
