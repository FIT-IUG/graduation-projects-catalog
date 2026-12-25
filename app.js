const translations = {
  pageTitle: "مشاريع التخرج",
  summary: "عدد المشاريع المفهرسة: {records}",
  resultsCount: "عرض {shown} من أصل {total} مشروع",
  noResults: "لم يتم العثور على مشاريع",
  abstractLabel: "ملخص المشروع",
  linksLabel: "روابط المشروع",
  githubLink: "المستودع على GitHub",
  youtubeLink: "الفيديو على YouTube",
  reviewTitle: "ملاحظات المراجعة",
  reviewReason: "تختلف نسخ الملخص وتحتاج إلى مقارنة.",
  reviewYearConflict: "تختلف سنوات تواريخ التقديم؛ السنة الأكاديمية غير موثقة.",
  reviewMissingYear: "لا تتوفر سنة من تاريخ التقديم.",
  reviewPossibleDuplicate: "قد يشير تشابه العنوان إلى تكرار؛ قارن السجلين قبل الدمج.",
  possibleDuplicateButton: "مقارنة التكرار المحتمل: {title}",
  relatedTitle: "مشاريع ذات صلة · كلمات مشتركة",
  relatedNone: "لا توجد اقتراحات قوية اعتماداً على الكلمات المشتركة.",
  relatedButton: "عرض المشروع ذي الصلة: {title}",
  relatedScore: "{count} كلمات مشتركة"
};

const pageSize = 24;
const searchInput = document.querySelector("#search-input");
const results = document.querySelector("#results");
const resultsCount = document.querySelector("#results-count");
const emptyState = document.querySelector("#empty-state");
const loadError = document.querySelector("#load-error");
const loadMore = document.querySelector("#load-more");
const catalogSummary = document.querySelector("#catalog-summary");

let projects = [];
let visibleCount = pageSize;
let relatedCache = new Map();

const englishStopWords = new Set("about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours".split(" "));
const arabicStopWords = new Set("في من على إلى عن أن إن كان كانت يكون تكون هذا هذه ذلك التي الذي ما لا لم لن مع هو هي هم هن كما قد بين بعد قبل عند كل بعض أكثر أقل ثم أو و ف ب ل ك".split(" "));

function t(key, vars = {}) {
  return Object.entries(vars).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), translations[key]);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[char]);
}

function normalizeText(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function projectText(project) {
  return [projectTitle(project), projectDescription(project)].join(" ");
}

function tokens(value) {
  return new Set(
    (String(value ?? "").normalize("NFKC").toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((token) => !englishStopWords.has(token) && !arabicStopWords.has(token))
  );
}

function updateCatalogMeta() {
  if (!projects.length) return;
  catalogSummary.textContent = t("summary", { records: new Set(projects.map((project) => project.id)).size });
}

function titleTerms(project) {
  return tokens(projectTitle(project));
}

function buildRelatedIndex() {
  const postings = new Map();
  const prepared = projects.map((project, index) => {
    const title = titleTerms(project);
    const all = tokens(projectText(project));
    all.forEach((word) => {
      if (!postings.has(word)) postings.set(word, []);
      postings.get(word).push(index);
    });
    return { title, all };
  });

  relatedCache = new Map();
  prepared.forEach((current, index) => {
    const scores = new Map();
    current.all.forEach((word) => {
      for (const candidateIndex of postings.get(word) ?? []) {
        if (candidateIndex === index) continue;
        const candidate = projects[candidateIndex];
        if (candidate.possibleDuplicateIds?.includes(projects[index].id)) continue;
        const candidateTerms = prepared[candidateIndex];
        const weight = current.title.has(word) && candidateTerms.title.has(word)
          ? 4
          : current.title.has(word) || candidateTerms.title.has(word) ? 2 : 1;
        const previous = scores.get(candidateIndex) ?? { score: 0, shared: 0 };
        previous.score += weight;
        previous.shared += 1;
        scores.set(candidateIndex, previous);
      }
    });
    const ranked = [...scores.entries()]
      .filter(([, value]) => value.score >= 2)
      .sort((a, b) => b[1].score - a[1].score || projects[a[0]].id.localeCompare(projects[b[0]].id))
      .slice(0, 2)
      .map(([candidateIndex, value]) => ({ project: projects[candidateIndex], shared: value.shared }));
    relatedCache.set(index, ranked);
  });
}

function projectTitle(project) {
  return project.titleAr || project.title || project.id;
}

function projectDescription(project) {
  return project.abstractAr || project.abstract || "";
}

function projectLinksMarkup(project) {
  const labels = {
    github: t("githubLink"),
    youtube: t("youtubeLink")
  };
  const links = Object.entries(labels).flatMap(([platform, label]) => {
    const values = Array.isArray(project.links?.[platform]) ? project.links[platform] : [];
    return values.flatMap((value) => {
      let url;
      try {
        url = new URL(value);
      } catch {
        return [];
      }
      const allowedHosts = platform === "github" ? ["github.com"] : ["www.youtube.com"];
      if (url.protocol !== "https:" || url.username || url.password || !allowedHosts.includes(url.hostname.toLowerCase())) {
        return [];
      }
      return [`<a class="project-link" href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`];
    });
  });
  if (!links.length) return "";
  return `<div class="project-links" aria-label="${escapeHtml(t("linksLabel"))}">${links.join("")}</div>`;
}

function relatedMarkup(project) {
  const index = projects.indexOf(project);
  const related = relatedCache.get(index) ?? [];
  if (!related.length) {
    return `<p class="related-empty">${escapeHtml(t("relatedNone"))}</p>`;
  }
  const items = related.map(({ project: candidate, shared }) => {
    const title = projectTitle(candidate);
    return `<li><button class="related-button" type="button" data-related-id="${escapeHtml(candidate.id)}" aria-label="${escapeHtml(t("relatedButton", { title }))}">${escapeHtml(title)} <span>(${escapeHtml(t("relatedScore", { count: shared }))})</span></button></li>`;
  }).join("");
  return `<ul class="related-list">${items}</ul>`;
}

function projectYear(project) {
  const years = project.provisionalYears?.length
    ? project.provisionalYears
    : project.provisionalYear ? [project.provisionalYear] : [];
  return years.join(", ");
}

function projectSortYear(project) {
  const years = project.provisionalYears?.length
    ? project.provisionalYears
    : project.provisionalYear ? [project.provisionalYear] : [];
  return years.reduce((latest, year) => {
    const numericYears = String(year).match(/\d{4}/g) ?? [];
    return numericYears.reduce((maximum, value) => Math.max(maximum, Number(value)), latest);
  }, 0);
}

function reviewReasonText(reason) {
  const key = {
    "abstract-versions-differ": "reviewReason",
    "conflicting-year-evidence": "reviewYearConflict",
    "missing-year-evidence": "reviewMissingYear",
    "possible-duplicate": "reviewPossibleDuplicate"
  }[reason];
  return key ? t(key) : reason;
}

function reviewMarkup(project) {
  if (project.reviewStatus !== "needs-review") return "";
  const reasons = (project.reviewReasons ?? []).map((reason) => `<li>${escapeHtml(reviewReasonText(reason))}</li>`).join("");
  const possibleDuplicates = (project.possibleDuplicateIds ?? []).map((id) => {
    const candidate = projects.find((item) => item.id === id);
    if (!candidate) return "";
    const title = projectTitle(candidate);
    return `<li><button class="related-button" type="button" data-related-id="${escapeHtml(id)}" aria-label="${escapeHtml(t("possibleDuplicateButton", { title }))}">${escapeHtml(title)}</button></li>`;
  }).join("");
  return `<details class="review-details">
    <summary>${escapeHtml(t("reviewTitle"))}</summary>
    <ul class="review-list">${reasons}${possibleDuplicates}</ul>
  </details>`;
}

function cardMarkup(project) {
  const language = project.language === "en" ? "en" : "ar";
  const direction = language === "en" ? "ltr" : "rtl";
  const textClass = language === "en" ? "text-en" : "text-ar";
  const title = projectTitle(project);
  const abstract = projectDescription(project);
  const titleMarkup = title
    ? `<h3 class="project-title ${textClass}" lang="${language}" dir="${direction}">${escapeHtml(title)}</h3>`
    : "";
  const abstractMarkup = abstract
    ? `<details><summary class="text-ar" lang="ar" dir="rtl">${escapeHtml(t("abstractLabel"))}</summary><p class="abstract-text ${textClass}" lang="${language}" dir="${direction}">${escapeHtml(abstract)}</p></details>`
    : "";
  const year = projectYear(project);
  return `<article class="project-card" id="${escapeHtml(project.id)}">
    <div class="badges">
      ${year ? `<span class="badge">${escapeHtml(year)}</span>` : ""}
    </div>
    ${titleMarkup}
    <div class="abstracts">${abstractMarkup}</div>
    ${projectLinksMarkup(project)}
    ${reviewMarkup(project)}
    <details class="related">
      <summary>${escapeHtml(t("relatedTitle"))}</summary>
      ${relatedMarkup(project)}
    </details>
  </article>`;
}

function projectYears(project) {
  return project.provisionalYears?.length
    ? project.provisionalYears
    : project.provisionalYear ? [project.provisionalYear] : [];
}

function filteredProjects() {
  const query = normalizeText(searchInput.value);
  const queryTerms = query.split(/\s+/).filter(Boolean);
  return projects.filter((project) => {
    const searchableText = normalizeText(projectText(project));
    return !query || queryTerms.every((term) => searchableText.includes(term));
  });
}

function render() {
  if (!projects.length) return;
  const matchingProjects = filteredProjects();
  const shownProjects = matchingProjects.slice(0, visibleCount);
  results.innerHTML = shownProjects.map(cardMarkup).join("");
  results.setAttribute("aria-busy", "false");
  emptyState.hidden = matchingProjects.length > 0;
  loadMore.hidden = matchingProjects.length <= shownProjects.length;
  resultsCount.textContent = matchingProjects.length
    ? t("resultsCount", { shown: shownProjects.length, total: matchingProjects.length })
    : t("noResults");
}

function resetPage() {
  visibleCount = pageSize;
  render();
}

function showProject(id) {
  const project = projects.find((item) => item.id === id);
  if (!project) return;
  searchInput.value = projectTitle(project);
  resetPage();
  searchInput.focus();
}

async function loadCatalog() {
  try {
    const embeddedCatalog = document.querySelector("#catalog-data");
    let data;
    if (embeddedCatalog) {
      data = JSON.parse(embeddedCatalog.textContent);
    } else {
      const response = await fetch(new URL("./data/projects.json", document.baseURI), { cache: "no-cache" });
      if (!response.ok) throw new Error(`Catalog request failed with status ${response.status}`);
      data = await response.json();
    }
    if (!Array.isArray(data.projects)) throw new Error("Catalog JSON is missing its records array");
    projects = [...data.projects].sort((a, b) =>
      projectSortYear(b) - projectSortYear(a) || String(a.id).localeCompare(String(b.id))
    );
    buildRelatedIndex();
    updateCatalogMeta();
    render();
  } catch (error) {
    console.error("Could not load the project catalog.", error);
    results.setAttribute("aria-busy", "false");
    loadError.hidden = false;
  }
}

searchInput.addEventListener("input", resetPage);
loadMore.addEventListener("click", () => {
  visibleCount += pageSize;
  render();
});
results.addEventListener("click", (event) => {
  const button = event.target.closest("[data-related-id]");
  if (button) showProject(button.dataset.relatedId);
});

loadCatalog();
