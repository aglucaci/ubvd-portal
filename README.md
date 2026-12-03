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

Thirteen blood detections are curated into it, all from one study: Moustafa
et al. 2017, *PLoS Pathog* 13(3):e1006292, the blood DNA virome of 8,240
people. The counts are the paper's own; the per-detection coverage, depth and
read fields are empty because the paper does not report them that way.

That study reports no blank controls, so every detection from it is capped at
**weak** — one study, uncontrolled, is tier B4. The remaining ten genomes are
**B0**, which means nobody has assessed them, never that the virus is absent
from blood. Human pegivirus 1 is B0 for a specific reason worth knowing: the
study sequenced DNA only, so an RNA virus was outside what it could have
found. `data/site.json` records the build time and the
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
