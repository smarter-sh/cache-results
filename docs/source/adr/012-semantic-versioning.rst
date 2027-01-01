ADR-012: Semantic Versioning
============================

Status
------
Accepted

Context
-------
Users decide whether an upgrade is safe from its version number, which must
therefore follow the changes, and the changelog must say what they were.

Decision
--------
Versions are semantic, and computed by semantic-release from the conventional
commit messages since the last tag: ``fix`` and ``perf`` make a patch release,
``feat`` a minor one, a ``BREAKING CHANGE:`` footer a major one.
On ``main``, ``release.config.js`` writes the version into
``src/cache_results/__version__.py``, which ``pyproject.toml`` reads, updates
``CHANGELOG.md``, commits both, tags ``v<version>``, and publishes a GitHub
release. So every release on ``main`` carries its version in the source.

``alpha`` and ``beta`` make prereleases, which commit nothing: semantic-release
tags the pushed commit as it is, and the Release workflow's ``dist`` job writes
the prerelease's version into ``__version__.py`` (``scripts/write_version.sh``,
which ``release.config.js`` also runs) before it builds. A prerelease's tag
therefore doesn't carry its version; the packages built from it do. Only
``main`` commits release files because, when both did, each release on ``main``
and each prerelease on ``alpha`` changed the same lines of ``CHANGELOG.md`` and
``__version__.py``, and every pull request from ``alpha`` to ``main`` conflicted
on them. With only ``main`` changing them, the merge of ``main`` back into
``alpha`` and ``beta`` after a release is a plain merge, which fails for a person
to resolve on any conflict instead of choosing a side.

Commit messages are checked by commitlint at commit time.

Alternatives Considered
-----------------------
- Bump versions by hand.
- Read the version from git tags at build time, which leaves the source without its version.
  Prereleases do get their version at build time, but from semantic-release's output, not
  from the tag, and ``main``'s source still carries every release's version.
- Commit the version and changelog on every branch, and resolve the conflicts they cause in
  the merge back from ``main``, which made every ``alpha`` to ``main`` pull request
  conflict, and risked resolving a real conflict by picking a side.

Consequences
------------
- **Positive:**

  - The version and changelog can't drift from the commits.
  - Contributors learn one convention, which commitlint checks before each commit.

- **Negative:**

  - A mislabeled commit type makes a wrong release, so types must be chosen carefully.
  - ``alpha``'s and ``beta``'s ``__version__.py`` shows the last release from ``main``, not
    their latest prerelease, and a prerelease's version is only in its tag's name and its
    packages.

Related ADRs
------------
- `Smarter ADR-020: Semantic Versioning <https://github.com/smarter-sh/smarter/blob/main/docs/source/adr/020-semantic-versioning.rst>`__
- :doc:`ADR-009: Compatibility <009-compatibility>`
