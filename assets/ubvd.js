/* UBVD reference portal — client.
 *
 * GitHub Pages serves static files only, so search runs in the browser over a
 * precomputed catalog. Detail records live in one file per genome and are
 * fetched on demand, which keeps the first load flat as the collection grows.
 *
 * Routing is hash-based on purpose: #/genome/UBVDG00000001 is a real, linkable
 * address that needs no server-side rewrite rule to survive a page reload.
 */
(function () {
  "use strict";

  var PAGE = 200;
  var state = {
    catalog: [],
    release: {},
    site: {},
    clusters: [],
    query: "",
    filters: {},
    sort: { key: "name", dir: 1 },
    shown: PAGE,
    detailCache: {}
  };

  var view = document.getElementById("view");

  /* ------------------------------------------------------------- utilities */

  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function num(value) {
    return value === null || value === undefined || value === "" ? null : Number(value);
  }

  function bp(value) {
    var n = num(value);
    if (n === null || isNaN(n)) return "—";
    return n.toLocaleString() + " bp";
  }

  function pct(value) {
    var n = num(value);
    if (n === null || isNaN(n)) return "—";
    return n.toFixed(1) + "%";
  }

  function bytes(value) {
    var n = Number(value) || 0;
    if (n < 1024) return n + " B";
    if (n < 1e6) return (n / 1024).toFixed(1) + " KB";
    return (n / 1e6).toFixed(2) + " MB";
  }

  function badge(value, extra) {
    var text = value || "none_recorded";
    return '<span class="badge ' + esc(text) + ' ' + esc(extra || "") + '">' +
      esc(String(text).replace(/_/g, " ")) + "</span>";
  }

  function json(path) {
    return fetch(path, { cache: "no-cache" }).then(function (response) {
      if (!response.ok) throw new Error(path + ": HTTP " + response.status);
      return response.json();
    });
  }

  /* --------------------------------------------------------------- filters */

  // Blood evidence, novelty and host category are filters here rather than
  // separate downloadable panels. Narrowing the catalogue is what the old
  // UBVD-Blood and UBVD-Expanded collections were for.
  var FILTERS = [
    ["panels", "Panel"],
    ["molecule_type", "Molecule"],
    ["quality_tier", "Quality"],
    ["novelty_status", "Novelty"],
    ["host_category", "Host"],
    ["blood_evidence", "Blood evidence"],
    ["blood_association_tier", "Blood tier"],
    ["contamination_tier", "Contamination tier"],
    ["inclusion_status", "Status"],
    ["family", "Family"]
  ];

  function matches(row) {
    var q = state.query.trim().toLowerCase();
    if (q) {
      var hay = [row.genome_id, row.name, row.common_name, row.original_id, row.original_accession,
        row.family, row.genus, row.species, row.realm, row.predicted_host,
        row.novelty_status, row.host_category,
        row.repository, row.panels, row.cluster_id].join(" ").toLowerCase();
      var terms = q.split(/\s+/);
      for (var i = 0; i < terms.length; i++) {
        if (hay.indexOf(terms[i]) === -1) return false;
      }
    }
    for (var key in state.filters) {
      var want = state.filters[key];
      if (!want) continue;
      if (key === "panels") {
        if (String(row.panels || "").split(";").indexOf(want) === -1) return false;
      } else if (String(row[key] || "") !== want) {
        return false;
      }
    }
    return true;
  }

  function sorted(rows) {
    var key = state.sort.key, dir = state.sort.dir;
    return rows.slice().sort(function (a, b) {
      var x = a[key], y = b[key];
      var nx = num(x), ny = num(y);
      if (nx !== null && ny !== null && !isNaN(nx) && !isNaN(ny)) return (nx - ny) * dir;
      return String(x || "").localeCompare(String(y || "")) * dir;
    });
  }

  /* ------------------------------------------------------------------ home */

  function renderHome() {
    var tpl = document.getElementById("tpl-home");
    view.innerHTML = "";
    view.appendChild(tpl.content.cloneNode(true));

    var release = state.release;
    var stats = view.querySelector("[data-stats]");
    stats.innerHTML = [
      ["Genomes", release.n_genomes, ""],
      ["Clusters", release.n_clusters, "species-level"],
      ["Blood evidence", release.n_with_blood_evidence,
        (release.n_without_blood_evidence || 0) + " not yet assessed"],
      ["Release", "v" + (release.release_version || "—"), release.git_commit
        ? release.git_commit.slice(0, 7) : ""]
    ].map(function (s) {
      return "<div><dt>" + esc(s[0]) + "</dt><dd>" +
        esc(s[1] === undefined || s[1] === null ? "—" : s[1]) +
        (s[2] ? "<small>" + esc(s[2]) + "</small>" : "") + "</dd></div>";
    }).join("");

    var facets = release.facets || {};
    view.querySelector("[data-filters]").innerHTML = FILTERS.map(function (f) {
      var values = facets[f[0]] || [];
      if (!values.length) return "";
      return '<label>' + esc(f[1]) +
        '<select data-filter="' + esc(f[0]) + '"><option value="">any</option>' +
        values.map(function (v) {
          return '<option value="' + esc(v) + '"' +
            (state.filters[f[0]] === v ? " selected" : "") + ">" +
            esc(String(v).replace(/_/g, " ")) + "</option>";
        }).join("") + "</select></label>";
    }).join("");

    var input = view.querySelector("#q");
    input.value = state.query;
    input.addEventListener("input", function () {
      state.query = input.value;
      state.shown = PAGE;
      renderRows();
    });

    Array.prototype.forEach.call(view.querySelectorAll("[data-filter]"), function (select) {
      select.addEventListener("change", function () {
        state.filters[select.getAttribute("data-filter")] = select.value;
        state.shown = PAGE;
        renderRows();
      });
    });

    Array.prototype.forEach.call(view.querySelectorAll("th[data-sort]"), function (th) {
      th.addEventListener("click", function () {
        var key = th.getAttribute("data-sort");
        state.sort = { key: key, dir: state.sort.key === key ? -state.sort.dir : 1 };
        renderRows();
      });
    });

    renderRows();
  }

  function renderRows() {
    var tbody = view.querySelector("[data-rows]");
    if (!tbody) return;

    Array.prototype.forEach.call(view.querySelectorAll("th[data-sort]"), function (th) {
      if (th.getAttribute("data-sort") === state.sort.key) {
        th.setAttribute("aria-sort", state.sort.dir > 0 ? "ascending" : "descending");
      } else {
        th.removeAttribute("aria-sort");
      }
    });

    var rows = sorted(state.catalog.filter(matches));
    var page = rows.slice(0, state.shown);

    view.querySelector("[data-count]").textContent =
      rows.length + " of " + state.catalog.length + " genomes";

    tbody.innerHTML = page.length ? page.map(function (row) {
      var accession = row.original_accession || row.original_id || "";
      return "<tr>" +
        '<td class="name"><a href="#/genome/' + esc(row.genome_id) + '">' +
          esc(row.name) + "</a>" +
          '<span class="acc">' + esc(row.genome_id) +
          (accession ? " · " + esc(accession) : "") + "</span></td>" +
        "<td>" + esc((row.molecule_type || "unknown").toUpperCase()) + "</td>" +
        '<td class="num">' + bp(row.length) + "</td>" +
        '<td class="num">' + pct(row.completeness) + "</td>" +
        "<td>" + badge(row.quality_tier) + "</td>" +
        "<td>" + badge(row.blood_evidence) +
          (row.blood_studies ? ' <span class="muted">' + esc(row.blood_studies) +
            " stud" + (row.blood_studies === 1 ? "y" : "ies") + "</span>" : "") + "</td>" +
        "<td>" + (String(row.panels || "").split(";").filter(Boolean).map(function (p) {
          return badge(p);
        }).join("") || '<span class="muted">—</span>') + "</td>" +
        "</tr>";
    }).join("") : '<tr><td colspan="7" class="muted">No genome matches these filters.</td></tr>';

    var more = view.querySelector("[data-more]");
    if (rows.length > state.shown) {
      more.hidden = false;
      more.innerHTML = 'Showing ' + state.shown + " of " + rows.length +
        ' — <a href="#" data-show-more>show ' + Math.min(PAGE, rows.length - state.shown) +
        " more</a>";
      more.querySelector("[data-show-more]").addEventListener("click", function (event) {
        event.preventDefault();
        state.shown += PAGE;
        renderRows();
      });
    } else {
      more.hidden = true;
    }
  }

  /* ---------------------------------------------------------- genome pages */

  function renderGenome(genomeId) {
    var cached = state.detailCache[genomeId];
    var load = cached ? Promise.resolve(cached)
      : json("data/genomes/" + encodeURIComponent(genomeId) + ".json");

    view.innerHTML = '<p class="loading">Loading ' + esc(genomeId) + "…</p>";
    load.then(function (record) {
      state.detailCache[genomeId] = record;
      view.innerHTML = genomeHtml(record);
    }).catch(function () {
      view.innerHTML = '<p class="error">No record for ' + esc(genomeId) +
        ' in this release. <a href="#/">Back to the catalog</a>.</p>';
    });
  }

  function genomeHtml(record) {
    var g = record.summary || {};
    var evidence = record.blood_evidence;
    var parts = [];

    parts.push('<div class="record"><a class="back" href="#/">← Catalog</a>' +
      "<h1>" + esc(g.name) + "</h1>" +
      '<p class="acc">' + esc(g.genome_id) +
      (g.original_accession ? " · " + esc(g.original_accession) : "") +
      (g.repository ? " · " + esc(g.repository) : "") + "</p></div>");

    if (g.curation_note) {
      parts.push('<div class="note"><p>' + esc(g.curation_note) + "</p></div>");
    }

    parts.push(section("Sequence", kv([
      ["Length", bp(g.length)],
      ["Molecule", (g.molecule_type || "unknown").toUpperCase()],
      ["Topology", g.topology || "unknown"],
      ["GC content", pct(g.gc_content)],
      ["Completeness", pct(g.completeness)],
      ["Quality tier", badge(g.quality_tier)],
      ["Inclusion status", badge(g.inclusion_status)],
      ["SHA-256", '<span class="mono">' + esc(g.sequence_sha256 || "—") + "</span>", true]
    ])));

    parts.push(section("Taxonomy", kv([
      ["Realm", g.realm || "—"],
      ["Family", g.family || "—"],
      ["Genus", g.genus || "—"],
      ["Species", g.species || "—"],
      ["Predicted host", g.predicted_host || "—"]
    ])));

    /* The distinction the whole resource is built around gets its own panel,
     * and says plainly what an empty record does and does not mean. */
    var blood = evidence ? kv([
      ["Best evidence", badge(evidence.best_evidence_strength)],
      ["Independent studies", evidence.n_studies],
      ["Detections", evidence.n_detections],
      ["Specimen types", (evidence.specimen_types || []).join(", ") || "—"],
      ["Max coverage breadth", pct(evidence.max_coverage_breadth)],
      ["Negative control checked", evidence.any_negative_control_checked || "unknown"],
      ["Longitudinal support", evidence.any_longitudinal_support || "unknown"]
    ]) : '<p class="muted">No blood detection has been recorded for this genome in ' +
      "this release. That is a statement about the evidence gathered so far, " +
      "not a finding that the virus is absent from blood.</p>";
    parts.push(section("Blood association",
      kv([
        ["Blood association tier", badge(g.blood_association_tier || "B0")],
        ["Contamination tier", badge(g.contamination_tier || "C0")],
        ["Background class", g.background_class || "not_background"]
      ]) +
      '<p class="muted" style="margin-top:10px">The two tiers are independent: ' +
      "a genome genuinely associated with blood can also arrive as carryover or " +
      "index misassignment, so neither tier overrides the other.</p>" +
      blood));

    if ((record.detections || []).length) {
      parts.push(section("Detections", table(record.detections,
        ["source_id", "specimen_type", "sequencing_strategy", "genome_coverage_breadth",
         "negative_control_checked", "negative_control_result", "evidence_strength"])));
    }

    if ((record.host_predictions || []).length) {
      parts.push(section("Host predictions", table(record.host_predictions,
        ["method", "evidence_type", "host_taxon", "host_rank", "confidence"])));
    }

    var cluster = g.cluster_id
      ? kv([
          ["Cluster", '<a href="#/cluster/' + esc(g.cluster_id) + '">' +
            esc(g.cluster_id) + "</a>"],
          ["Role", g.is_representative === "yes" ? "representative" : "member"],
          ["Members", g.cluster_size || 1],
          ["Panels", String(g.panels || "").split(";").filter(Boolean)
            .map(function (p) { return badge(p); }).join("") || "—"]
        ]) + ((record.cluster_siblings || []).length
          ? '<p class="muted" style="margin-top:10px">Also in this cluster: ' +
            record.cluster_siblings.map(function (s) {
              return '<a href="#/genome/' + esc(s) + '">' + esc(s) + "</a>";
            }).join(", ") + "</p>"
          : "")
      : '<p class="muted">Not assigned to a cluster in this release.</p>';
    parts.push(section("Clustering and panels", cluster));

    if ((record.ambiguity || []).length) {
      parts.push(section("Mapping ambiguity", table(record.ambiguity,
        ["start", "end", "ambiguity_type", "shared_with", "detail"])));
    }

    var source = record.source || {};
    if (source.source_id) {
      parts.push(section("Provenance", kv([
        ["Source", esc(source.source_id)],
        ["Repository", source.repository || "—"],
        ["Study accession", source.study_accession || "—"],
        ["Publication", source.publication_doi
          ? '<a href="https://doi.org/' + esc(source.publication_doi) + '">' +
            esc(source.publication_doi) + "</a>"
          : "—"],
        ["Source version", source.source_version || "—"],
        ["Acquired", source.acquisition_date || "—"],
        ["Availability", source.availability || "—"],
        ["Redistribution", source.redistribution || "—"]
      ])));
    }

    return parts.join("");
  }

  function section(title, body) {
    return '<section class="panel"><h2>' + esc(title) + "</h2>" + body + "</section>";
  }

  function kv(pairs) {
    return '<dl class="kv">' + pairs.map(function (p) {
      return "<dt>" + esc(p[0]) + '</dt><dd class="' + (p[2] ? "mono" : "") + '">' +
        p[1] + "</dd>";
    }).join("") + "</dl>";
  }

  function table(rows, columns) {
    var present = columns.filter(function (c) {
      return rows.some(function (r) { return r[c] !== undefined && r[c] !== ""; });
    });
    return '<div class="table-scroll"><table class="plain"><thead><tr>' +
      present.map(function (c) {
        return "<th>" + esc(c.replace(/_/g, " ")) + "</th>";
      }).join("") + "</tr></thead><tbody>" +
      rows.map(function (row) {
        return "<tr>" + present.map(function (c) {
          return "<td>" + esc(row[c] || "—") + "</td>";
        }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
  }

  /* -------------------------------------------------------------- clusters */

  function renderClusters() {
    var byId = {};
    state.catalog.forEach(function (row) {
      if (!row.cluster_id) return;
      (byId[row.cluster_id] = byId[row.cluster_id] || []).push(row);
    });
    var ids = Object.keys(byId).sort();

    view.innerHTML = '<div class="record"><h1>Clusters</h1>' +
      '<p class="lede">Species-level groups. One representative per cluster ' +
      "carries the cluster into the mapping panels; the other members stay in " +
      "the database and remain resolvable.</p></div>" +
      (ids.length ? '<div class="table-scroll"><table class="catalog"><thead><tr>' +
        "<th>Cluster</th><th>Representative</th><th class=num>Members</th><th>Method</th>" +
        "</tr></thead><tbody>" + ids.map(function (id) {
          var members = byId[id];
          var rep = members.filter(function (m) { return m.is_representative === "yes"; })[0]
            || members[0];
          var meta = state.clusters.filter(function (c) { return c.cluster_id === id; })[0] || {};
          return "<tr>" +
            '<td class="name"><a href="#/cluster/' + esc(id) + '">' + esc(id) + "</a></td>" +
            '<td><a href="#/genome/' + esc(rep.genome_id) + '">' + esc(rep.name) + "</a></td>" +
            '<td class="num">' + members.length + "</td>" +
            "<td>" + esc(meta.clustering_method || "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>"
        : '<p class="muted">This release defines no clusters.</p>');
  }

  function renderCluster(clusterId) {
    var members = state.catalog.filter(function (row) { return row.cluster_id === clusterId; });
    if (!members.length) {
      view.innerHTML = '<p class="error">No cluster ' + esc(clusterId) +
        ' in this release. <a href="#/clusters">All clusters</a>.</p>';
      return;
    }
    var meta = state.clusters.filter(function (c) { return c.cluster_id === clusterId; })[0] || {};
    view.innerHTML = '<div class="record"><a class="back" href="#/clusters">← Clusters</a>' +
      "<h1>" + esc(clusterId) + "</h1></div>" +
      section("Definition", kv([
        ["Method", meta.clustering_method || "—"],
        ["Identity threshold", meta.identity_threshold ? meta.identity_threshold + "%" : "—"],
        ["Coverage threshold", meta.coverage_threshold ? meta.coverage_threshold + "%" : "—"],
        ["Lineage scope", meta.lineage_scope || "all"],
        ["Members", members.length]
      ])) +
      section("Members", '<div class="table-scroll"><table class="plain"><thead><tr>' +
        "<th>Genome</th><th>Role</th><th>Length</th><th>Quality</th><th>Blood evidence</th>" +
        "</tr></thead><tbody>" + members.map(function (m) {
          return "<tr><td><a href='#/genome/" + esc(m.genome_id) + "'>" + esc(m.name) +
            "</a></td><td>" + (m.is_representative === "yes" ? "representative" : "member") +
            "</td><td>" + bp(m.length) + "</td><td>" + badge(m.quality_tier) +
            "</td><td>" + badge(m.blood_evidence) + "</td></tr>";
        }).join("") + "</tbody></table></div>");
  }

  /* ------------------------------------------------------------- downloads */

  function renderDownloads() {
    var site = state.site || {};
    var downloads = (site.downloads || []);
    view.innerHTML = '<div class="record"><h1>Downloads</h1>' +
      '<p class="lede">Release v' + esc(state.release.release_version) +
      ". Every file is listed in <code>manifest.json</code> with its SHA-256, " +
      "so a download can be checked against the release that produced it.</p></div>" +
      section("Metadata", '<ul class="files">' +
        '<li><a href="data/catalog.csv">catalog.csv</a>' +
        '<span class="muted">one row per genome, spreadsheet-ready</span></li>' +
        '<li><a href="data/catalog.json">catalog.json</a>' +
        '<span class="muted">the same records the search uses</span></li>' +
        '<li><a href="data/manifest.json">manifest.json</a>' +
        '<span class="muted">release manifest with per-file checksums</span></li>' +
        "</ul>") +
      section("Sequences", downloads.length ? '<ul class="files">' + downloads.map(function (d) {
        return "<li>" + (d.hosted
          ? '<a href="' + esc(d.href) + '">' + esc(d.name) + "</a>"
          : "<span>" + esc(d.name) + "</span>") +
          '<span class="size">' + bytes(d.bytes) + "</span>" +
          (d.hosted ? "" : '<span class="muted">too large for Pages — ' +
            (site.release_url
              ? '<a href="' + esc(site.release_url) + '">download from GitHub Releases</a>'
              : "published as a GitHub Release asset") + "</span>") +
          "</li>";
      }).join("") + "</ul>" : '<p class="muted">This release publishes no FASTA panels.</p>') +
      section("Which panel?",
        "<p><strong>ubvd-representative</strong> — non-redundant, one or a few " +
        "genomes per lineage. Start here for routine detection and profiling.</p>" +
        "<p><strong>ubvd-comprehensive</strong> — every accepted genome, " +
        "including strain-level diversity. Use it when you need resolution " +
        "below the species cluster.</p>" +
        '<p class="muted">Reads mapping to the comprehensive panel may be ' +
        "assigned ambiguously between closely related strains. It is not a " +
        "strain-level identification method on its own.</p>" +
        "<p>Representative is a strict subset of comprehensive, so mapping " +
        "against both is never necessary. For a blood-supported or " +
        "quality-filtered subset, filter the catalogue and take the genome " +
        "ids &mdash; those are metadata, not separate downloads.</p>") +
      (site.release_url ? section("Release", '<p><a href="' + esc(site.release_url) +
        '">Full release assets, including mapping indices</a></p>') : "");
  }

  /* --------------------------------------------------------------- methods */

  function renderMethods() {
    var r = state.release;
    view.innerHTML = '<div class="record prose"><h1>Methods</h1>' +
      "<p>UBVD is a reference database, not an analysis pipeline. It exists so " +
      "that three questions can be answered separately instead of being " +
      "collapsed into one:</p>" +
      "<ul><li><strong>Identity</strong> — what a sequence is, and how confident " +
      "that assignment is.</li>" +
      "<li><strong>Detection</strong> — whether it has been observed in a blood " +
      "specimen, in how many independent studies, and with what controls.</li>" +
      "<li><strong>Interpretation</strong> — what that observation means " +
      "biologically. UBVD deliberately stops short of this one.</li></ul>" +

      "<h2>Inclusion</h2><p>Every genome carries an explicit inclusion status. " +
      "<code>accepted</code> met the curation criteria; <code>candidate</code> " +
      "passed validation but no viral-identification tool has assessed it yet; " +
      "<code>excluded</code> records are kept with a reason rather than deleted.</p>" +

      "<h2>Clustering</h2><p>Species-level clusters follow the MIUViG " +
      "convention (95% ANI over 85% alignment fraction) unless a lineage-specific " +
      "override applies. One representative per cluster is the default; a lineage " +
      "with unusually high strain diversity may contribute a few, but only for " +
      "members whose divergence from the primary has actually been measured.</p>" +

      "<h2>The two panels</h2><p>UBVD publishes one curated catalogue and two " +
      "mapping panels generated from it. <strong>Representative</strong> is " +
      "non-redundant and is the default for routine detection and profiling. " +
      "<strong>Comprehensive</strong> keeps every accepted genome, including " +
      "strain-level diversity, for higher-resolution work.</p>" +
      '<p class="muted">Reads mapping to the comprehensive panel may be ' +
      "assigned ambiguously between closely related strains. It is not a " +
      "strain-level identification method on its own.</p>" +
      "<p>Blood association, novelty and quality are <em>fields on a genome</em>, " +
      "not separate collections: a blood-supported subset is a filter over the " +
      "catalogue, which is why there is no UBVD-Blood download to keep in step " +
      "with the evidence behind it.</p>" +

      "<h2>Blood evidence</h2><p>Detection is recorded one row per observation " +
      "and aggregated by counting <em>independent studies</em>, so a virus " +
      "reported many times in a single cohort does not outrank one seen across " +
      "several. Reagent-associated viruses are flagged rather than removed: " +
      "contamination is a property of a detection, not of a sequence.</p>" +

      "<h2>Governance</h2><p>Controlled-access material and anything whose " +
      "redistribution is not permitted is withheld from the public release, " +
      "along with every row referencing it. " +
      (r.withheld_genomes ? "This release withholds " + esc(r.withheld_genomes) +
        " genome(s)." : "This release withholds nothing.") + "</p>" +

      "<h2>This release</h2>" +
      kv([
        ["Version", "v" + esc(r.release_version || "—")],
        ["Schema", esc(r.schema_version || "—")],
        ["Built", esc(r.generated_at || "—")],
        ["Commit", '<span class="mono">' + esc(r.git_commit || "—") + "</span>"]
      ]) + "</div>";
  }

  /* ------------------------------------------------------------------ docs */

  // The documents themselves live in the repository, where they are reviewed
  // and versioned with the code. Copying them onto the site would create a
  // second, drifting copy of exactly the material that must not drift.
  var DOCUMENTS = [
    ["Getting started", [
      ["README.md", "What UBVD is, how to install it, and a laptop quick start"],
      ["docs/commands.md", "The five commands: install, run, serve, status, clean"],
      ["docs/prototype.md", "Build the whole resource on three real accessions"],
      ["docs/portal.md", "How this website is generated and deployed"]
    ]],
    ["Using the data", [
      ["docs/panels.md", "The two mapping panels, and metadata instead of collections"],
      ["DATA_DICTIONARY.md", "Every field of every table: type, accepted values, meaning"],
      ["docs/data-model.md", "The entities, and why they are split this way"],
      ["DATA_SOURCES.md", "Where the sequences come from, and what may be redistributed"],
      ["RELEASING.md", "Version numbering, quality gates, release artifacts, rollback"],
      ["CHANGELOG.md", "What changed in each release, and why"]
    ]],
    ["Scientific policy", [
      ["CURATION_POLICY.md", "What is accepted or rejected, and the evidence required"],
      ["GOVERNANCE.md", "Who reviews, who approves, and how disagreement is resolved"],
      ["docs/data-governance.md", "How controlled-access material is withheld, in code"]
    ]],
    ["Contributing and upkeep", [
      ["CONTRIBUTING.md", "Propose a genome, a source, a correction or a code change"],
      ["ARCHITECTURE.md", "Components, data flow, and the boundaries between them"],
      ["docs/workflow.md", "The workflow, process by process"],
      ["MAINTENANCE.md", "Routine checks, backups, and maintainer handoff"],
      ["SECURITY.md", "Reporting a vulnerability or exposed restricted data"],
      ["CODE_OF_CONDUCT.md", "Collaboration standards"]
    ]]
  ];

  function linkRow(hrefA, labelA, hrefB, labelB) {
    return '<p><a href="' + esc(hrefA) + '">' + esc(labelA) + "</a> · " +
      '<a href="' + esc(hrefB) + '">' + esc(labelB) + "</a></p>";
  }

  function renderDocs() {
    var repo = (state.site && state.site.repository_url) || "";
    var base = repo ? repo.replace(/\/$/, "") + "/blob/main/" : "";

    var groups = DOCUMENTS.map(function (group) {
      var rows = group[1].map(function (entry) {
        var name = entry[0];
        var label = base
          ? '<a href="' + esc(base + name) + '">' + esc(name) + "</a>"
          : "<span class=\"mono\">" + esc(name) + "</span>";
        return "<tr><td>" + label + "</td><td>" + esc(entry[1]) + "</td></tr>";
      }).join("");
      return "<h2>" + esc(group[0]) + "</h2>" +
        '<table class="records"><tbody>' + rows + "</tbody></table>";
    }).join("");

    view.innerHTML = '<div class="record prose"><h1>Documentation</h1>' +
      "<p>UBVD is documented in three layers: how to <strong>use</strong> the " +
      "database, how to <strong>contribute</strong> to it, and how scientific " +
      "decisions about it are <strong>made and reviewed</strong>. Everything " +
      "below lives in the repository, versioned and reviewed alongside the " +
      "code it describes.</p>" +
      (repo ? "" : '<p class="muted">This build was published without a ' +
        "repository URL, so the documents are listed by path rather than " +
        "linked.</p>") +
      groups +
      "<h2>Contributing a genome</h2>" +
      "<p>A genome does not enter a release because someone submitted a " +
      "sequence file. Automated checks establish that a submission is " +
      "well-formed — accession syntax and resolution, metadata conformance, " +
      "duplicate detection. A scientific reviewer who is not the contributor " +
      "decides whether it belongs, and records the reason.</p>" +
      (repo ? linkRow(base + "CONTRIBUTING.md", "How to contribute",
                      repo.replace(/\/$/, "") + "/issues/new/choose",
                      "Open a curation request") : "") +
      "</div>";
  }

  /* ---------------------------------------------------------------- router */

  function route() {
    var hash = (location.hash || "#/").replace(/^#/, "");
    var parts = hash.split("/").filter(Boolean);
    var page = parts[0] || "";

    Array.prototype.forEach.call(document.querySelectorAll(".masthead nav a"), function (a) {
      var target = a.getAttribute("href").replace(/^#\//, "");
      if ((target === "" && page === "") || (target && page === target.split("/")[0])) {
        a.setAttribute("aria-current", "page");
      } else {
        a.removeAttribute("aria-current");
      }
    });

    if (page === "genome" && parts[1]) return renderGenome(decodeURIComponent(parts[1]));
    if (page === "cluster" && parts[1]) return renderCluster(decodeURIComponent(parts[1]));
    if (page === "clusters") return renderClusters();
    if (page === "downloads") return renderDownloads();
    if (page === "methods") return renderMethods();
    if (page === "docs") return renderDocs();
    return renderHome();
  }

  /* ----------------------------------------------------------------- theme */

  var toggle = document.getElementById("theme-toggle");
  var stored = null;
  try { stored = localStorage.getItem("ubvd-theme"); } catch (e) { /* private mode */ }
  if (stored) document.documentElement.setAttribute("data-theme", stored);
  toggle.addEventListener("click", function () {
    var current = document.documentElement.getAttribute("data-theme");
    var next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("ubvd-theme", next); } catch (e) { /* ignore */ }
  });

  /* ------------------------------------------------------------------ boot */

  Promise.all([
    json("data/catalog.json"),
    json("data/site.json").catch(function () { return {}; }),
    json("data/clusters.json").catch(function () { return []; })
  ]).then(function (loaded) {
    state.catalog = loaded[0].genomes || [];
    state.release = loaded[0].release || {};
    state.site = loaded[1] || {};
    state.clusters = loaded[2] || [];

    document.getElementById("footer-meta").textContent =
      "UBVD v" + (state.release.release_version || "—") +
      " · schema " + (state.release.schema_version || "—") +
      " · built " + (state.release.generated_at || "—");

    window.addEventListener("hashchange", route);
    route();
  }).catch(function (error) {
    view.innerHTML = '<p class="error">Could not load the catalog: ' +
      esc(error.message) + "</p>" +
      '<p class="muted">If you are viewing this page from the filesystem, ' +
      "serve it over HTTP instead: <code>python3 -m http.server 8000</code>.</p>";
  });
})();
