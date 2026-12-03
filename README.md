# UBVD portal

The published website for the **Unified Blood Virome Database**, served at
<https://aglucaci.github.io/ubvd-portal/>.

**Everything in this repository is generated.** Nothing here is edited by
hand, and a pull request against it would be overwritten by the next build.
The portal is produced by `ubvd publish-site` from a verified UBVD release;
the source that builds it, and every scientific decision it reports, live in
the UBVD repository.

## What this is a view of

A genome's presence in the catalogue is a statement about **sequence
identity**. Whether it has been detected in blood, and how strongly, is
recorded separately — and *no evidence recorded* never means *absent from
blood*.

The site reads a release directory, never the intermediate working tables.
Anything whose redistribution is not permitted is absent from the release by
construction, so it is absent from this site for the same reason, rather than
by a second filter that could drift away from the first.

## The current build

A human blood reference panel of 23 pinned RefSeq accessions, spanning the
recognised bloodborne pathogens, the persistent and commensal viruses found
in the blood of healthy people, and two bacteriophages carried as background
controls. Each record's curation note says which of those it is and why it
is here.

It is a reference panel, not a survey: **no blood detection evidence has been
curated into it yet**, so every genome sits at blood-association tier B0.
B0 means nobody has assessed it, never that the virus is absent from blood. `data/site.json` records the build time and the
release it was made from; `data/manifest.json` is the release manifest
verbatim.

## Layout

```
index.html        the page shell: no framework, no bundler, no build step
assets/           one stylesheet, one script, one logo, one icon
data/             catalog, clusters, manifest and one document per genome
.nojekyll         stops Pages hiding underscore-prefixed paths
```

Routing is hash-based, so a deep link such as `#/genome/UBVDG00000001`
survives a reload without a server rewrite rule.
