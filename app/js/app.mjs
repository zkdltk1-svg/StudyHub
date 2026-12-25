import {
  seedIfEmpty,
  getAllDataSnapshot,
  putItem,
  putMany,
  deleteItem,
} from "./db.mjs";
import {
  createBackupPayload,
  validateBackupPayload,
  restoreBackupPayload,
  triggerBackupDownload,
} from "./backup.mjs";
import {
  RATINGS,
  todayKey,
  createCard,
  reviewCard,
  getDueCards,
  getSrsSummary,
} from "./srs.mjs";
import {
  filterQuestions,
  createExamSession,
  recordAnswer,
  gradeExamSession,
  applySessionResultsToQuestions,
  createSrsCardFromQuestion,
} from "./cbt.mjs";
import { computeDashboardSummary } from "./analytics.mjs";
import { escapeHtml, renderMarkdown, filterTextbooks } from "./viewer.mjs";

const state = {
  tab: "dashboard",
  data: { textbooks: [], questions: [], cards: [], studyLogs: [], settings: [] },
  prefs: { key: "prefs", dailyCardGoal: 20, dailyCbtGoal: 10, theme: "dark", examMinutes: 20 },
  // Textbook UI state
  tbSubject: "ALL",
  tbQuery: "",
  selectedTbId: null,
  showNewTbForm: false,
  showScanImportForm: false,
  scanImportFolder: "",
  scanImportTitle: "",
  scanImportPerChapter: 50,
  scanImporting: false,
  localScanBooks: [],
  browserScanBooks: [],
  scanPageIdx: 0,
  scanSpread: false,
  scanZoom: 100,
  // CBT UI state
  cbtSubject: "ALL",
  cbtMode: "all",
  cbtCount: 5,
  examSession: null,
  examRemainingSec: 0,
  examTimerId: null,
  showNewQForm: false,
  // SRS UI state
  srsDeck: "ALL",
  srsQueue: [],
  srsIndex: 0,
  srsFlipped: false,
  srsShowHint: false,
  showNewCardForm: false,
  backupStatusMsg: "",
};

const viewRoot = document.getElementById("view-root");
const viewTitle = document.getElementById("view-title");
const viewSubtitle = document.getElementById("view-subtitle");
const topbarActions = document.getElementById("topbar-actions");
const navDueBadge = document.getElementById("nav-due-badge");
const offlineStatus = document.getElementById("offline-status");
const themeToggleBtn = document.getElementById("theme-toggle-btn");

function toast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

async function logStudy({ type, subject, count = 1, correctCount = 0, durationSec = 60 }) {
  const log = {
    id: uid("log"),
    date: todayKey(),
    type,
    subject: subject || "일반",
    count,
    correctCount,
    durationSec,
    createdAt: new Date().toISOString(),
  };
  await putItem("studyLogs", log);
  state.data.studyLogs.push(log);
}

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  if (themeToggleBtn) {
    themeToggleBtn.textContent = next === "dark" ? "☀️ 라이트 모드" : "🌙 다크 모드";
  }
}

function updateOfflineBadge() {
  if (!offlineStatus) return;
  if (navigator.onLine) {
    offlineStatus.textContent = "온라인 · 오프라인 캐시 활성";
    offlineStatus.classList.remove("offline");
  } else {
    offlineStatus.textContent = "오프라인 모드 (로컬 저장)";
    offlineStatus.classList.add("offline");
  }
}

function refreshDueBadge() {
  const summary = getSrsSummary(state.data.cards);
  if (navDueBadge) navDueBadge.textContent = String(summary.dueCount);
}

async function fetchLocalScanBooks() {
  try {
    const resp = await fetch("./api/local-books", { cache: "no-store" });
    if (!resp.ok) return [];
    const data = await resp.json();
    return Array.isArray(data?.books) ? data.books : [];
  } catch {
    return [];
  }
}

function getFolderBasename(folderPath) {
  const normalized = String(folderPath || "").replace(/[\\/]+$/, "");
  const parts = normalized.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "";
}

function mergeScanBooksIntoTextbooks(dbTextbooks, localScanBooks = [], browserScanBooks = []) {
  const allScanBooks = [...(localScanBooks || []), ...(browserScanBooks || [])];
  const byId = new Map(dbTextbooks.map((t) => [t.id, t]));
  const merged = [...dbTextbooks.filter((t) => !t.isScanBookMeta && !t.isScanBook)];
  let baseOrder = merged.length;

  for (const book of allScanBooks) {
    for (const ch of book.chapters || []) {
      const saved = byId.get(ch.id) || {};
      baseOrder += 1;
      merged.push({
        id: ch.id,
        subject: book.title,
        title: ch.title,
        order: ch.order ?? baseOrder,
        content: saved.content || "",
        tags: saved.tags || ["스캔교재", book.title],
        bookmarks: saved.bookmarks || [],
        highlights: saved.highlights || [],
        notes: saved.notes || "",
        images: [],
        readProgress: typeof saved.readProgress === "number" ? saved.readProgress : 0,
        lastPageIndex: typeof saved.lastPageIndex === "number" ? saved.lastPageIndex : 0,
        updatedAt: saved.updatedAt || book.importedAt || new Date().toISOString(),
        isScanBook: true,
        isBrowserScanBook: Boolean(book.isBrowserBook),
        scanBookId: book.id,
        scanPages: ch.pages || [],
        startPage: ch.startPage,
        endPage: ch.endPage,
        totalBookPages: book.totalPages,
      });
    }
  }
  return merged;
}

async function saveTextbookRecord(tb) {
  if (tb.isScanBook) {
    const meta = {
      id: tb.id,
      subject: tb.subject,
      title: tb.title,
      order: tb.order,
      content: tb.content || "",
      tags: tb.tags || [],
      bookmarks: tb.bookmarks || [],
      highlights: tb.highlights || [],
      notes: tb.notes || "",
      images: [],
      readProgress: tb.readProgress || 0,
      lastPageIndex: tb.lastPageIndex || 0,
      updatedAt: new Date().toISOString(),
      isScanBookMeta: true,
    };
    await putItem("textbooks", meta);
    return;
  }
  await putItem("textbooks", tb);
}

async function reloadData() {
  const snapshot = await getAllDataSnapshot();
  state.localScanBooks = await fetchLocalScanBooks();
  snapshot.textbooks = mergeScanBooksIntoTextbooks(
    snapshot.textbooks,
    state.localScanBooks,
    state.browserScanBooks
  );
  state.data = snapshot;
  const savedPrefs = state.data.settings.find((s) => s.key === "prefs");
  if (savedPrefs) {
    state.prefs = { ...state.prefs, ...savedPrefs };
  }
  applyTheme(state.prefs.theme);
  refreshDueBadge();
  if (!state.selectedTbId && state.data.textbooks.length > 0) {
    state.selectedTbId = state.data.textbooks[0].id;
    state.scanPageIdx = state.data.textbooks[0].lastPageIndex || 0;
  }
}

function stopExamTimer() {
  if (state.examTimerId) {
    clearInterval(state.examTimerId);
    state.examTimerId = null;
  }
}

function formatTimer(sec) {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.max(0, sec) % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  render();
}

function renderDashboard() {
  viewTitle.textContent = "학습 대시보드";
  viewSubtitle.textContent = "교재 · 기출 CBT · SM-2 망각곡선 복습 현황을 한눈에 확인합니다.";
  topbarActions.innerHTML = `
    <button class="btn btn-primary" id="quick-srs-btn" type="button">🧠 오늘의 복습 시작</button>
    <button class="btn" id="quick-cbt-btn" type="button">📝 기출 모의고사</button>
  `;

  const summary = computeDashboardSummary({ ...state.data, settings: state.prefs });
  const maxDaily = Math.max(1, ...summary.dailyActivity.map((d) => d.totalCount));

  viewRoot.innerHTML = `
    <div class="grid-4">
      <div class="card kpi-card">
        <span class="kpi-label">연속 학습일 (Streak)</span>
        <span class="kpi-value">${summary.streak.currentStreak}일</span>
        <span class="kpi-sub">최장 ${summary.streak.longestStreak}일 · ${summary.streak.studiedToday ? "오늘 학습 완료" : "오늘 아직 미학습"}</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">오늘 복습할 SRS 카드</span>
        <span class="kpi-value">${summary.srsSummary.dueCount}장</span>
        <span class="kpi-sub">전체 ${summary.srsSummary.total}장 중 숙달 ${summary.srsSummary.masteredCount}장</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">CBT 오답노트</span>
        <span class="kpi-value">${summary.wrongNoteCount}문항</span>
        <span class="kpi-sub">총 문제은행 ${summary.totalQuestions}문항</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">교재 평균 진도</span>
        <span class="kpi-value">${summary.avgReadProgress}%</span>
        <span class="kpi-sub">등록 교재 ${summary.textbookCount}챕터</span>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3 style="margin-top:0">최근 7일 학습량</h3>
        <div class="bar-chart">
          ${summary.dailyActivity
            .map((d) => {
              const h = Math.round((d.totalCount / maxDaily) * 100);
              return `
                <div class="bar-col">
                  <span class="bar-val">${d.totalCount}</span>
                  <div class="bar-fill" style="height:${Math.max(4, h)}%"></div>
                  <span class="bar-label">${escapeHtml(d.label)}</span>
                </div>
              `;
            })
            .join("")}
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0">과목별 정답률 & 취약 단원</h3>
        ${
          summary.subjectStats.length === 0
            ? `<div class="empty-box">등록된 CBT 문항이 없습니다.</div>`
            : summary.subjectStats
                .map(
                  (s) => `
              <div style="margin-bottom:12px">
                <div class="form-row" style="justify-content:space-between;margin-bottom:4px">
                  <strong>${escapeHtml(s.subject)}</strong>
                  <span class="tag ${s.needsAttention ? "tag-danger" : "tag-success"}">
                    ${s.attempted > 0 ? `정답률 ${s.accuracyPct}%` : "미풀이"} (${s.attempted}/${s.total})
                  </span>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width:${s.attempted > 0 ? s.accuracyPct : 0}%"></div>
                </div>
              </div>
            `
                )
                .join("")
        }
      </div>
    </div>
  `;

  document.getElementById("quick-srs-btn")?.addEventListener("click", () => {
    rebuildSrsQueue();
    setTab("srs");
  });
  document.getElementById("quick-cbt-btn")?.addEventListener("click", () => setTab("cbt"));
}

function renderTextbooks() {
  viewTitle.textContent = "오프라인 교재 뷰어";
  viewSubtitle.textContent = "마크다운 이론 · 스캔 이미지 · 하이라이트 · 본문에서 바로 SRS 카드 생성";
  topbarActions.innerHTML = `
    <button class="btn btn-primary" id="toggle-new-tb-btn" type="button">${state.showNewTbForm ? "닫기" : "+ 새 챕터 추가"}</button>
    <button class="btn btn-primary" id="toggle-scan-import-btn" type="button">${state.showScanImportForm ? "닫기" : "📂 스캔 교재 폴더 추가"}</button>
  `;

  const subjects = [...new Set(state.data.textbooks.map((t) => t.subject))];
  const filtered = filterTextbooks(state.data.textbooks, {
    subject: state.tbSubject,
    query: state.tbQuery,
  });
  const activeTb =
    filtered.find((t) => t.id === state.selectedTbId) || filtered[0] || null;
  if (activeTb) state.selectedTbId = activeTb.id;

  viewRoot.innerHTML = `
    ${
      state.showNewTbForm
        ? `
      <form class="card form-grid" id="new-tb-form">
        <h3 style="margin:0">새 교재 챕터 등록</h3>
        <div class="grid-2">
          <div class="field"><label>과목명</label><input class="input" name="subject" required placeholder="예: 전기기사 - KEC 규정"></div>
          <div class="field"><label>챕터 제목</label><input class="input" name="title" required placeholder="예: 4장. 과전류 보호장치"></div>
        </div>
        <div class="field"><label>태그 (쉼표 구분)</label><input class="input" name="tags" placeholder="KEC, 차단기, 핵심"></div>
        <div class="field"><label>본문 (Markdown 지원)</label><textarea class="textarea" name="content" required placeholder="## 핵심 요약&#10;- 내용을 입력하세요"></textarea></div>
        <div class="form-row">
          <button class="btn btn-primary" type="submit">저장</button>
        </div>
      </form>
    `
        : ""
    }

    ${
      state.showScanImportForm
        ? `
      <div class="card form-grid" id="scan-import-panel">
        <h3 style="margin:0">📂 스캔 교재 폴더 추가 및 관리</h3>

        <form class="form-grid" id="scan-import-form">
          <div>
            <strong>1. 로컬 서버 제로카피 등록</strong>
            <span class="muted"> (serve.py 실행 시 권장 · 대용량 1,000p+ 즉시 등록)</span>
          </div>
          <div class="field">
            <label for="scan-folder-input">스캔 이미지 폴더 경로</label>
            <div class="form-row">
              <input class="input" id="scan-folder-input" value="${escapeHtml(state.scanImportFolder)}" placeholder="예: D:\\Books\\전기기사_필기" style="flex:1" required>
              <button class="btn" id="pick-scan-folder-btn" type="button" ${state.scanImporting ? "disabled" : ""}>📁 폴더 찾아보기</button>
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label for="scan-title-input">교재 제목</label>
              <input class="input" id="scan-title-input" value="${escapeHtml(state.scanImportTitle)}" placeholder="비워두면 폴더 이름으로 자동 설정">
            </div>
            <div class="field">
              <label for="scan-per-ch-input">챕터당 페이지 수</label>
              <input class="input" id="scan-per-ch-input" type="number" min="1" max="500" value="${Number(state.scanImportPerChapter) || 50}">
            </div>
          </div>
          <div class="form-row">
            <button class="btn btn-primary" id="submit-scan-import-btn" type="submit" ${state.scanImporting ? "disabled" : ""}>${state.scanImporting ? "등록 중..." : "스캔 교재 등록"}</button>
          </div>
        </form>

        <hr style="border-color:var(--border);width:100%">

        <div class="form-grid">
          <div>
            <strong>2. 브라우저 직접 폴더 열기</strong>
            <span class="muted"> (GitHub Pages / 서버 없이 바로 보기)</span>
          </div>
          <div class="field">
            <label for="browser-scan-dir-input">이미지 폴더 선택 (브라우저 메모리에서 즉시 열람)</label>
            <input type="file" id="browser-scan-dir-input" webkitdirectory multiple accept="image/*" class="input">
          </div>
        </div>

        <hr style="border-color:var(--border);width:100%">

        <div class="form-grid">
          <div>
            <strong>3. 등록된 로컬 스캔 교재 관리</strong>
            <span class="muted"> (목록에서 제거해도 디스크의 원본 이미지 파일은 삭제되지 않습니다)</span>
          </div>
          ${
            state.localScanBooks.length === 0
              ? `<div class="muted">등록된 로컬 스캔 교재가 없습니다.</div>`
              : state.localScanBooks
                  .map(
                    (book) => `
              <div class="form-row" style="justify-content:space-between;padding:8px 10px;border:1px solid var(--border);border-radius:8px">
                <div>
                  <strong>${escapeHtml(book.title)}</strong>
                  <span class="tag">${Number(book.totalPages || 0)}페이지</span>
                </div>
                <button class="btn btn-sm btn-danger" data-delete-scan-book="${escapeHtml(book.id)}" type="button">목록에서 제거</button>
              </div>
            `
                  )
                  .join("")
          }
        </div>
      </div>
    `
        : ""
    }

    <div class="split-layout">
      <div class="card">
        <div class="form-grid" style="margin-bottom:12px">
          <select class="select" id="tb-subject-filter">
            <option value="ALL">전체 과목</option>
            ${subjects
              .map(
                (s) =>
                  `<option value="${escapeHtml(s)}" ${state.tbSubject === s ? "selected" : ""}>${escapeHtml(s)}</option>`
              )
              .join("")}
          </select>
          <input class="input" id="tb-search-input" type="search" placeholder="교재 검색..." value="${escapeHtml(state.tbQuery)}">
        </div>
        <div>
          ${
            filtered.length === 0
              ? `<div class="empty-box">조건에 맞는 교재가 없습니다.</div>`
              : filtered
                  .map(
                    (tb) => `
              <div class="list-item ${activeTb && tb.id === activeTb.id ? "active" : ""}" data-tb-id="${escapeHtml(tb.id)}">
                <div style="font-size:0.78rem;color:var(--text-muted)">${escapeHtml(tb.subject)}</div>
                <div style="font-weight:700;margin:2px 0 6px">${escapeHtml(tb.title)}</div>
                <div class="progress-track"><div class="progress-fill" style="width:${tb.readProgress || 0}%"></div></div>
              </div>
            `
                  )
                  .join("")
          }
        </div>
      </div>

      <div class="card">
        ${
          !activeTb
            ? `<div class="empty-box">왼쪽에서 교재를 선택하거나 새 챕터를 추가하세요.</div>`
            : `
          <div class="form-row" style="justify-content:space-between;margin-bottom:10px">
            <div>
              <span class="tag">${escapeHtml(activeTb.subject)}</span>
              ${(activeTb.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join(" ")}
            </div>
            <div class="form-row">
              <label style="font-size:0.82rem;color:var(--text-muted)">진도율 ${activeTb.readProgress || 0}%</label>
              <input type="range" min="0" max="100" step="10" value="${activeTb.readProgress || 0}" id="tb-progress-slider">
              <button class="btn btn-sm" id="tb-bookmark-btn" type="button">🔖 북마크 추가</button>
              <button class="btn btn-sm btn-primary" id="tb-to-srs-btn" type="button">🧠 선택/핵심 → SRS 카드</button>
            </div>
          </div>

          <h2 style="margin:6px 0 14px">${escapeHtml(activeTb.title)}</h2>
          ${
            activeTb.isScanBook && (activeTb.scanPages || []).length > 0
              ? (() => {
                  const pages = activeTb.scanPages;
                  const idx = Math.max(0, Math.min(state.scanPageIdx, pages.length - 1));
                  state.scanPageIdx = idx;
                  const currentPage = pages[idx];
                  const nextPage = state.scanSpread && idx + 1 < pages.length ? pages[idx + 1] : null;
                  const widthStyle = state.scanSpread ? `width:${Math.round(state.scanZoom * 0.48)}%` : `width:${state.scanZoom}%`;
                  return `
                    <div class="scan-reader">
                      <div class="scan-toolbar">
                        <div class="form-row">
                          <button class="btn btn-sm" id="scan-prev-btn" type="button" ${idx === 0 ? "disabled" : ""}>◀ 이전</button>
                          <span style="font-size:0.86rem;font-weight:700">p.${currentPage.pageNum}${nextPage ? `–${nextPage.pageNum}` : ""} / ${activeTb.endPage}</span>
                          <button class="btn btn-sm" id="scan-next-btn" type="button" ${idx >= pages.length - 1 ? "disabled" : ""}>다음 ▶</button>
                          <input class="input" id="scan-jump-input" type="number" min="${activeTb.startPage}" max="${activeTb.endPage}" value="${currentPage.pageNum}" style="width:84px;padding:5px 8px" title="페이지 번호로 이동">
                        </div>
                        <div class="form-row">
                          <button class="btn btn-sm" id="scan-spread-btn" type="button">${state.scanSpread ? "📄 1면 보기" : "📖 2면 펼침"}</button>
                          <button class="btn btn-sm" id="scan-zoom-out" type="button">−</button>
                          <span style="font-size:0.82rem;min-width:44px;text-align:center">${state.scanZoom}%</span>
                          <button class="btn btn-sm" id="scan-zoom-in" type="button">+</button>
                        </div>
                      </div>
                      <input type="range" min="0" max="${Math.max(0, pages.length - 1)}" value="${idx}" id="scan-page-slider">
                      <div class="scan-stage ${state.scanSpread ? "spread" : ""}" id="scan-stage">
                        <img class="scan-page-img" src="${escapeHtml(currentPage.url)}" alt="p.${currentPage.pageNum} (${escapeHtml(currentPage.name)})" style="${widthStyle}">
                        ${nextPage ? `<img class="scan-page-img" src="${escapeHtml(nextPage.url)}" alt="p.${nextPage.pageNum} (${escapeHtml(nextPage.name)})" style="${widthStyle}">` : ""}
                      </div>
                    </div>
                  `;
                })()
              : `<article class="markdown-body" id="tb-markdown-body">${renderMarkdown(activeTb.content)}</article>`
          }

          <hr style="border-color:var(--border);margin:18px 0">

          <div class="form-grid">
            ${
              activeTb.isScanBook
                ? ""
                : `
            <div class="field">
              <label>스캔 페이지 이미지 첨부 (오프라인 로컬 저장)</label>
              <input type="file" id="tb-image-input" accept="image/*" class="input">
              ${
                (activeTb.images || []).length > 0
                  ? `<div class="scan-gallery">${activeTb.images
                      .map(
                        (img) => `
                      <div class="scan-thumb">
                        <img src="${escapeHtml(img.dataUrl)}" alt="${escapeHtml(img.name)}">
                        <div style="padding:6px;font-size:0.75rem">${escapeHtml(img.name)}</div>
                      </div>
                    `
                      )
                      .join("")}</div>`
                  : ""
              }
            </div>
            `
            }

            <div class="field">
              <label>개인 학습 메모</label>
              <textarea class="textarea" id="tb-notes-area" placeholder="이 챕터의 암기 팁이나 메모를 적으세요...">${escapeHtml(activeTb.notes || "")}</textarea>
              <div style="margin-top:8px">
                <button class="btn btn-sm btn-primary" id="tb-save-notes-btn" type="button">메모 저장</button>
              </div>
            </div>

            ${
              (activeTb.bookmarks || []).length > 0
                ? `<div><strong>북마크 (${activeTb.bookmarks.length})</strong><ul>${activeTb.bookmarks
                    .map((b) => {
                      const label = typeof b === "string" ? b : (b?.label ?? "");
                      const dateStr = typeof b === "object" && b?.createdAt ? String(b.createdAt).slice(0, 10) : "";
                      return `<li>${escapeHtml(label)}${dateStr ? ` <span class="muted">(${escapeHtml(dateStr)})</span>` : ""}</li>`;
                    })
                    .join("")}</ul></div>`
                : ""
            }
          </div>
        `
        }
      </div>
    </div>
  `;

  document.getElementById("toggle-new-tb-btn")?.addEventListener("click", () => {
    state.showNewTbForm = !state.showNewTbForm;
    render();
  });

  document.getElementById("toggle-scan-import-btn")?.addEventListener("click", () => {
    state.showScanImportForm = !state.showScanImportForm;
    render();
  });

  document.getElementById("scan-folder-input")?.addEventListener("input", (e) => {
    state.scanImportFolder = e.target.value;
  });

  document.getElementById("scan-title-input")?.addEventListener("input", (e) => {
    state.scanImportTitle = e.target.value;
  });

  document.getElementById("scan-per-ch-input")?.addEventListener("input", (e) => {
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val >= 1) {
      state.scanImportPerChapter = Math.min(500, Math.floor(val));
    }
  });

  document.getElementById("pick-scan-folder-btn")?.addEventListener("click", async () => {
    try {
      const resp = await fetch("./api/local-books/pick-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        toast(data?.error || `폴더 선택기를 열 수 없습니다. (HTTP ${resp.status})`, "error");
        return;
      }
      if (data?.folder) {
        state.scanImportFolder = String(data.folder);
        if (!state.scanImportTitle.trim()) {
          state.scanImportTitle = getFolderBasename(state.scanImportFolder);
        }
        render();
      }
    } catch (err) {
      toast(`폴더 찾아보기 실패: ${err.message}`, "error");
    }
  });

  document.getElementById("scan-import-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.scanImporting) return;
    const folder = state.scanImportFolder.trim();
    const title = state.scanImportTitle.trim() || getFolderBasename(folder);
    const pagesPerChapter = Math.max(1, Math.min(500, Number(state.scanImportPerChapter) || 50));
    if (!folder) {
      toast("스캔 이미지 폴더 경로를 입력해 주세요.", "error");
      return;
    }

    state.scanImporting = true;
    render();
    try {
      const resp = await fetch("./api/local-books/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder, title, pagesPerChapter }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || data?.message || `서버 오류 (${resp.status})`);
      }
      const book = data?.book || data;
      await reloadData();
      if (book?.title) {
        state.tbSubject = book.title;
      }
      const firstChapterId =
        book?.chapters?.[0]?.id ||
        state.data.textbooks.find(
          (t) => (book?.id && t.scanBookId === book.id) || (book?.title && t.subject === book.title)
        )?.id ||
        null;
      if (firstChapterId) {
        state.selectedTbId = firstChapterId;
        state.scanPageIdx = 0;
      }
      state.showScanImportForm = false;
      state.scanImportFolder = "";
      state.scanImportTitle = "";
      toast(`"${book?.title || title}" 스캔 교재가 등록되었습니다.`, "success");
    } catch (err) {
      toast(`스캔 교재 등록 실패: ${err.message}`, "error");
    } finally {
      state.scanImporting = false;
      render();
    }
  });

  document.getElementById("browser-scan-dir-input")?.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    const imageFiles = files.filter(
      (f) =>
        (f.type && f.type.startsWith("image/")) ||
        /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name || "")
    );
    if (imageFiles.length === 0) {
      toast("선택한 폴더에 이미지 파일이 없습니다.", "error");
      return;
    }

    imageFiles.sort((a, b) =>
      (a.webkitRelativePath || a.name).localeCompare(
        b.webkitRelativePath || b.name,
        undefined,
        { numeric: true, sensitivity: "base" }
      )
    );

    const firstRel = imageFiles[0].webkitRelativePath || "";
    const folderName = firstRel.includes("/")
      ? firstRel.split("/")[0]
      : state.scanImportTitle.trim() || "브라우저 스캔 교재";
    const pagesPerChapter = Math.max(1, Math.min(500, Number(state.scanImportPerChapter) || 50));
    const bookId = uid("browser-scan");
    const chapters = [];

    for (let i = 0; i < imageFiles.length; i += pagesPerChapter) {
      const chunk = imageFiles.slice(i, i + pagesPerChapter);
      const startPage = i + 1;
      const endPage = i + chunk.length;
      const chOrder = chapters.length + 1;
      chapters.push({
        id: `${bookId}-ch-${chOrder}`,
        title: `${folderName} (p.${startPage}–${endPage})`,
        order: chOrder,
        startPage,
        endPage,
        pages: chunk.map((file, idx) => ({
          pageNum: startPage + idx,
          name: file.name,
          relPath: file.webkitRelativePath || file.name,
          url: URL.createObjectURL(file),
        })),
      });
    }

    const browserBook = {
      id: bookId,
      title: folderName,
      totalPages: imageFiles.length,
      importedAt: new Date().toISOString(),
      isBrowserBook: true,
      chapters,
    };

    state.browserScanBooks.push(browserBook);
    state.data.textbooks = mergeScanBooksIntoTextbooks(
      state.data.textbooks,
      state.localScanBooks,
      state.browserScanBooks
    );
    state.tbSubject = folderName;
    state.selectedTbId = chapters[0]?.id || null;
    state.scanPageIdx = 0;
    state.showScanImportForm = false;
    toast(`"${folderName}" (${imageFiles.length}페이지)를 브라우저에서 열었습니다.`, "success");
    render();
  });

  document.querySelectorAll("[data-delete-scan-book]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.deleteScanBook;
      if (!id) return;
      try {
        const resp = await fetch("./api/local-books/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(data?.error || data?.message || `서버 오류 (${resp.status})`);
        }
        await reloadData();
        if (
          state.selectedTbId &&
          !state.data.textbooks.some((t) => t.id === state.selectedTbId)
        ) {
          state.selectedTbId = state.data.textbooks[0]?.id || null;
          state.scanPageIdx = 0;
        }
        if (
          state.tbSubject !== "ALL" &&
          !state.data.textbooks.some((t) => t.subject === state.tbSubject)
        ) {
          state.tbSubject = "ALL";
        }
        toast("로컬 스캔 교재를 목록에서 제거했습니다. (원본 이미지 유지)", "info");
        render();
      } catch (err) {
        toast(`목록 제거 실패: ${err.message}`, "error");
      }
    });
  });

  document.getElementById("new-tb-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const tb = {
      id: uid("tb"),
      subject: String(fd.get("subject")).trim(),
      title: String(fd.get("title")).trim(),
      order: state.data.textbooks.length + 1,
      content: String(fd.get("content")).trim(),
      tags: String(fd.get("tags") || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      bookmarks: [],
      highlights: [],
      notes: "",
      images: [],
      readProgress: 0,
      updatedAt: new Date().toISOString(),
    };
    await putItem("textbooks", tb);
    state.data.textbooks.push(tb);
    state.selectedTbId = tb.id;
    state.showNewTbForm = false;
    toast("새 교재 챕터가 저장되었습니다.", "success");
    render();
  });

  document.getElementById("tb-subject-filter")?.addEventListener("change", (e) => {
    state.tbSubject = e.target.value;
    render();
  });

  document.getElementById("tb-search-input")?.addEventListener("input", (e) => {
    const pos = e.target.selectionStart ?? e.target.value.length;
    state.tbQuery = e.target.value;
    render();
    const nextInput = document.getElementById("tb-search-input");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  document.querySelectorAll("[data-tb-id]").forEach((el) => {
    el.addEventListener("click", () => {
      state.selectedTbId = el.dataset.tbId;
      const picked = state.data.textbooks.find((t) => t.id === state.selectedTbId);
      state.scanPageIdx = picked?.lastPageIndex || 0;
      render();
    });
  });

  if (activeTb) {
    const goScanPage = async (nextIdx) => {
      const pages = activeTb.scanPages || [];
      if (pages.length === 0) return;
      const clamped = Math.max(0, Math.min(nextIdx, pages.length - 1));
      state.scanPageIdx = clamped;
      activeTb.lastPageIndex = clamped;
      activeTb.readProgress = Math.max(
        activeTb.readProgress || 0,
        Math.round(((clamped + 1) / pages.length) * 100)
      );
      await saveTextbookRecord(activeTb);
      render();
    };

    document.getElementById("scan-prev-btn")?.addEventListener("click", () => {
      goScanPage(state.scanPageIdx - (state.scanSpread ? 2 : 1));
    });
    document.getElementById("scan-next-btn")?.addEventListener("click", () => {
      goScanPage(state.scanPageIdx + (state.scanSpread ? 2 : 1));
    });
    document.getElementById("scan-page-slider")?.addEventListener("change", (e) => {
      goScanPage(Number(e.target.value));
    });
    document.getElementById("scan-jump-input")?.addEventListener("change", (e) => {
      const targetPage = Number(e.target.value);
      const pages = activeTb.scanPages || [];
      const foundIdx = pages.findIndex((p) => p.pageNum === targetPage);
      if (foundIdx >= 0) goScanPage(foundIdx);
    });
    document.getElementById("scan-spread-btn")?.addEventListener("click", () => {
      state.scanSpread = !state.scanSpread;
      render();
    });
    document.getElementById("scan-zoom-out")?.addEventListener("click", () => {
      state.scanZoom = Math.max(50, state.scanZoom - 15);
      render();
    });
    document.getElementById("scan-zoom-in")?.addEventListener("click", () => {
      state.scanZoom = Math.min(200, state.scanZoom + 15);
      render();
    });

    document.getElementById("tb-progress-slider")?.addEventListener("change", async (e) => {
      activeTb.readProgress = Number(e.target.value);
      activeTb.updatedAt = new Date().toISOString();
      await saveTextbookRecord(activeTb);
      await logStudy({ type: "textbook", subject: activeTb.subject, count: 1, durationSec: 120 });
      toast(`진도율이 ${activeTb.readProgress}%로 저장되었습니다.`, "success");
      render();
    });

    document.getElementById("tb-save-notes-btn")?.addEventListener("click", async () => {
      activeTb.notes = document.getElementById("tb-notes-area").value;
      activeTb.updatedAt = new Date().toISOString();
      await saveTextbookRecord(activeTb);
      toast("메모가 저장되었습니다.", "success");
    });

    document.getElementById("tb-bookmark-btn")?.addEventListener("click", async () => {
      const sel = window.getSelection()?.toString().trim();
      const scanPage = activeTb.isScanBook ? activeTb.scanPages?.[state.scanPageIdx] : null;
      const label = sel
        ? sel.slice(0, 60)
        : scanPage
          ? `${activeTb.title} · p.${scanPage.pageNum} (${scanPage.name})`
          : `${activeTb.title} (${activeTb.readProgress || 0}%)`;
      activeTb.bookmarks = activeTb.bookmarks || [];
      activeTb.bookmarks.push({ id: uid("bm"), label, snippet: sel || "", createdAt: new Date().toISOString() });
      await saveTextbookRecord(activeTb);
      toast("북마크가 추가되었습니다.", "success");
      render();
    });

    document.getElementById("tb-to-srs-btn")?.addEventListener("click", async () => {
      const selectedText = window.getSelection()?.toString().trim();
      const scanPage = activeTb.isScanBook ? activeTb.scanPages?.[state.scanPageIdx] : null;
      const front = selectedText || (scanPage ? `${activeTb.subject} p.${scanPage.pageNum} 핵심 정리` : `${activeTb.title} 핵심 정리`);
      const back = activeTb.notes?.trim() || (scanPage ? `교재 ${activeTb.title} p.${scanPage.pageNum} (${scanPage.name}) 복습` : activeTb.content.slice(0, 220));
      const card = createCard({
        id: uid("card-tb"),
        deck: activeTb.subject,
        front,
        back,
        hint: scanPage ? `${activeTb.title} p.${scanPage.pageNum}` : activeTb.title,
        sourceType: "textbook",
        sourceId: activeTb.id,
        tags: [...(activeTb.tags || []), "교재발췌"],
      });
      await putItem("cards", card);
      state.data.cards.push(card);
      refreshDueBadge();
      toast("교재 내용으로 SRS 암기카드를 생성했습니다!", "success");
    });

    document.getElementById("tb-image-input")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        activeTb.images = activeTb.images || [];
        activeTb.images.push({ id: uid("img"), name: file.name, dataUrl: String(reader.result) });
        await saveTextbookRecord(activeTb);
        toast("스캔 페이지 이미지가 오프라인 저장소에 추가되었습니다.", "success");
        render();
      };
      reader.readAsDataURL(file);
    });
  }
}

function renderCbt() {
  viewTitle.textContent = "기출 CBT · 오답노트";
  viewSubtitle.textContent = "과목·오답노트 필터, 모의고사 타이머, 즉시 채점 및 오답→SRS 카드 원클릭 변환";
  topbarActions.innerHTML = `
    <button class="btn" id="toggle-new-q-btn" type="button">${state.showNewQForm ? "닫기" : "+ 문항 직접 추가"}</button>
  `;

  const subjects = [...new Set(state.data.questions.map((q) => q.subject))];

  if (state.examSession) {
    const sess = state.examSession;
    const isSubmitted = sess.submitted;
    const result = sess.result;

    viewRoot.innerHTML = `
      <div class="card form-row" style="justify-content:space-between">
        <div>
          <strong>진행 중인 CBT 세션</strong>
          <span class="tag">${sess.questions.length}문항</span>
          ${!isSubmitted ? `<span class="tag tag-warn" id="cbt-timer-badge">⏱ ${formatTimer(state.examRemainingSec)}</span>` : ""}
        </div>
        <div class="form-row">
          ${!isSubmitted ? `<button class="btn btn-primary" id="submit-exam-btn" type="button">채점 및 제출</button>` : ""}
          <button class="btn" id="exit-exam-btn" type="button">목록으로 돌아가기</button>
        </div>
      </div>

      ${
        isSubmitted && result
          ? `
        <div class="card" style="border-color:var(--primary)">
          <h3 style="margin-top:0">채점 결과: ${result.scorePct}점 (${result.correct}/${result.total} 정답)</h3>
          <div class="form-row">
            <span class="tag tag-success">정답 ${result.correct}</span>
            <span class="tag tag-danger">오답 ${result.wrong}</span>
            ${
              result.wrongQuestions.length > 0
                ? `<button class="btn btn-sm btn-primary" id="send-all-wrong-srs-btn" type="button">🧠 오답 ${result.wrongQuestions.length}문항 전체 SRS 카드 생성</button>`
                : ""
            }
          </div>
        </div>
      `
          : ""
      }

      ${sess.questions
        .map((q, idx) => {
          const selected = sess.answers[q.id];
          return `
            <div class="card">
              <div class="form-row" style="justify-content:space-between;margin-bottom:8px">
                <div>
                  <span class="tag">${escapeHtml(q.subject)}</span>
                  <strong>Q${idx + 1}.</strong>
                </div>
                <button class="btn btn-sm" data-bm-qid="${escapeHtml(q.id)}" type="button">${q.bookmarked ? "★ 북마크됨" : "☆ 북마크"}</button>
              </div>
              <p style="font-size:1rem;font-weight:600;margin:6px 0 12px">${escapeHtml(q.question)}</p>
              <div>
                ${q.choices
                  .map((choice, cIdx) => {
                    let cls = "choice-btn";
                    if (isSubmitted) {
                      if (cIdx === q.answerIndex) cls += " correct";
                      else if (selected === cIdx && cIdx !== q.answerIndex) cls += " wrong";
                    } else if (selected === cIdx) {
                      cls += " selected";
                    }
                    return `<button class="${cls}" data-qid="${escapeHtml(q.id)}" data-cidx="${cIdx}" type="button" ${isSubmitted ? "disabled" : ""}><span>${cIdx + 1})</span><span>${escapeHtml(choice)}</span></button>`;
                  })
                  .join("")}
              </div>
              ${
                isSubmitted
                  ? `
                <div style="margin-top:12px;padding:12px;border-radius:8px;background:var(--bg-elevated);border:1px solid var(--border)">
                  <div><strong>정답: ${q.answerIndex + 1}번</strong></div>
                  <p style="margin:6px 0 8px">${escapeHtml(q.explanation)}</p>
                  <button class="btn btn-sm btn-primary" data-to-srs-qid="${escapeHtml(q.id)}" type="button">🧠 이 문항 SRS 카드 만들기</button>
                </div>
              `
                  : ""
              }
            </div>
          `;
        })
        .join("")}
    `;

    document.querySelectorAll("[data-qid][data-cidx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.examSession = recordAnswer(state.examSession, btn.dataset.qid, Number(btn.dataset.cidx));
        render();
      });
    });

    document.querySelectorAll("[data-bm-qid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const q = state.data.questions.find((item) => item.id === btn.dataset.bmQid);
        if (!q) return;
        q.bookmarked = !q.bookmarked;
        const sq = state.examSession.questions.find((item) => item.id === q.id);
        if (sq) sq.bookmarked = q.bookmarked;
        await putItem("questions", q);
        render();
      });
    });

    const finalizeExam = async () => {
      stopExamTimer();
      const gradeResult = gradeExamSession(state.examSession);
      state.examSession = { ...state.examSession, submitted: true, result: gradeResult };
      state.data.questions = applySessionResultsToQuestions(state.data.questions, gradeResult);
      await putMany("questions", state.data.questions);
      await logStudy({
        type: "cbt",
        subject: state.cbtSubject === "ALL" ? "종합 모의고사" : state.cbtSubject,
        count: gradeResult.total,
        correctCount: gradeResult.correct,
        durationSec: Math.max(30, state.examSession.timeLimitSec - state.examRemainingSec),
      });
      toast(`채점 완료! 점수: ${gradeResult.scorePct}점`, "success");
      render();
    };

    document.getElementById("submit-exam-btn")?.addEventListener("click", finalizeExam);
    document.getElementById("exit-exam-btn")?.addEventListener("click", () => {
      stopExamTimer();
      state.examSession = null;
      render();
    });

    document.getElementById("send-all-wrong-srs-btn")?.addEventListener("click", async () => {
      const existingIds = new Set(state.data.cards.map((c) => c.id));
      const newCards = result.wrongQuestions
        .map((wq) => createSrsCardFromQuestion(wq))
        .filter((c) => !existingIds.has(c.id));
      if (newCards.length > 0) {
        await putMany("cards", newCards);
        await reloadData();
        rebuildSrsQueue();
        toast(`신규 오답 ${newCards.length}문항이 SRS 암기카드로 등록되었습니다!`, "success");
      } else {
        toast("모든 오답 문항이 이미 SRS 카드에 등록되어 있습니다.", "info");
      }
    });

    document.querySelectorAll("[data-to-srs-qid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const q = state.examSession.questions.find((item) => item.id === btn.dataset.toSrsQid);
        if (!q) return;
        const card = createSrsCardFromQuestion(q);
        if (state.data.cards.some((c) => c.id === card.id)) {
          toast("이미 SRS 카드에 등록된 문항입니다 (기존 복습 진도 보존).", "info");
          return;
        }
        await putItem("cards", card);
        await reloadData();
        rebuildSrsQueue();
        toast("SRS 암기카드로 등록되었습니다!", "success");
      });
    });
    return;
  }

  const filtered = filterQuestions(state.data.questions, {
    subject: state.cbtSubject,
    mode: state.cbtMode,
  });

  viewRoot.innerHTML = `
    ${
      state.showNewQForm
        ? `
      <form class="card form-grid" id="new-q-form">
        <h3 style="margin:0">새 기출 문항 등록</h3>
        <div class="grid-2">
          <div class="field"><label>과목</label><input class="input" name="subject" required placeholder="예: 전기기사 - KEC 규정"></div>
          <div class="field"><label>정답 번호 (1~4)</label><input class="input" name="answer" type="number" min="1" max="4" value="1" required></div>
        </div>
        <div class="field"><label>문제</label><textarea class="textarea" name="question" required></textarea></div>
        <div class="grid-2">
          <div class="field"><label>보기 1</label><input class="input" name="c1" required></div>
          <div class="field"><label>보기 2</label><input class="input" name="c2" required></div>
          <div class="field"><label>보기 3</label><input class="input" name="c3" required></div>
          <div class="field"><label>보기 4</label><input class="input" name="c4" required></div>
        </div>
        <div class="field"><label>해설</label><textarea class="textarea" name="explanation" required></textarea></div>
        <div><button class="btn btn-primary" type="submit">문항 저장</button></div>
      </form>
    `
        : ""
    }

    <div class="card form-grid">
      <h3 style="margin:0">모의고사 / 오답노트 설정</h3>
      <div class="grid-4">
        <div class="field">
          <label>과목</label>
          <select class="select" id="cbt-subject-select">
            <option value="ALL">전체 과목</option>
            ${subjects
              .map(
                (s) =>
                  `<option value="${escapeHtml(s)}" ${state.cbtSubject === s ? "selected" : ""}>${escapeHtml(s)}</option>`
              )
              .join("")}
          </select>
        </div>
        <div class="field">
          <label>출제 모드</label>
          <select class="select" id="cbt-mode-select">
            <option value="all" ${state.cbtMode === "all" ? "selected" : ""}>전체 문항</option>
            <option value="wrong" ${state.cbtMode === "wrong" ? "selected" : ""}>오답노트만</option>
            <option value="bookmarked" ${state.cbtMode === "bookmarked" ? "selected" : ""}>북마크만</option>
            <option value="unseen" ${state.cbtMode === "unseen" ? "selected" : ""}>미풀이 문항만</option>
          </select>
        </div>
        <div class="field">
          <label>문항 수 (가능: ${filtered.length})</label>
          <input class="input" id="cbt-count-input" type="number" min="1" max="50" value="${state.cbtCount}">
        </div>
        <div class="field" style="display:flex;align-items:flex-end">
          <button class="btn btn-primary" id="start-cbt-btn" type="button" style="width:100%" ${filtered.length === 0 ? "disabled" : ""}>시험 시작 (${Math.min(state.cbtCount, filtered.length)}문항)</button>
        </div>
      </div>
    </div>

    <div class="card">
      <h3 style="margin-top:0">문제은행 목록 (${filtered.length}문항)</h3>
      ${
        filtered.length === 0
          ? `<div class="empty-box">선택한 조건에 해당하는 문항이 없습니다.</div>`
          : filtered
              .map(
                (q) => `
          <div class="list-item" style="cursor:default">
            <div class="form-row" style="justify-content:space-between;margin-bottom:4px">
              <div>
                <span class="tag">${escapeHtml(q.subject)}</span>
                ${q.wrongCount > 0 ? `<span class="tag tag-danger">오답 ${q.wrongCount}회</span>` : ""}
                ${q.bookmarked ? `<span class="tag tag-warn">★ 북마크</span>` : ""}
              </div>
              <span class="muted">풀이 ${q.attempts || 0}회</span>
            </div>
            <div>${escapeHtml(q.question)}</div>
          </div>
        `
              )
              .join("")
      }
    </div>
  `;

  document.getElementById("toggle-new-q-btn")?.addEventListener("click", () => {
    state.showNewQForm = !state.showNewQForm;
    render();
  });

  document.getElementById("new-q-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const q = {
      id: uid("q"),
      subject: String(fd.get("subject")).trim(),
      chapterId: "",
      question: String(fd.get("question")).trim(),
      choices: [fd.get("c1"), fd.get("c2"), fd.get("c3"), fd.get("c4")].map((v) => String(v).trim()),
      answerIndex: Number(fd.get("answer")) - 1,
      explanation: String(fd.get("explanation")).trim(),
      tags: ["직접등록"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    };
    await putItem("questions", q);
    state.data.questions.push(q);
    state.showNewQForm = false;
    toast("새 문항이 등록되었습니다.", "success");
    render();
  });

  document.getElementById("cbt-subject-select")?.addEventListener("change", (e) => {
    state.cbtSubject = e.target.value;
    render();
  });

  document.getElementById("cbt-mode-select")?.addEventListener("change", (e) => {
    state.cbtMode = e.target.value;
    render();
  });

  document.getElementById("cbt-count-input")?.addEventListener("change", (e) => {
    state.cbtCount = Math.max(1, Number(e.target.value) || 5);
    render();
  });

  document.getElementById("start-cbt-btn")?.addEventListener("click", () => {
    const timeLimitSec = (state.prefs.examMinutes || 20) * 60;
    state.examSession = createExamSession(state.data.questions, {
      subject: state.cbtSubject,
      mode: state.cbtMode,
      count: state.cbtCount,
      shuffle: true,
      timeLimitSec,
    });
    state.examRemainingSec = timeLimitSec;
    stopExamTimer();
    state.examTimerId = setInterval(() => {
      state.examRemainingSec = Math.max(0, state.examRemainingSec - 1);
      const badge = document.getElementById("cbt-timer-badge");
      if (badge) badge.textContent = `⏱ ${formatTimer(state.examRemainingSec)}`;
      if (state.examRemainingSec === 0) {
        stopExamTimer();
        toast("시험 시간이 종료되었습니다. 채점을 눌러주세요.", "error");
      }
    }, 1000);
    render();
  });
}

function rebuildSrsQueue() {
  state.srsQueue = getDueCards(state.data.cards, { deck: state.srsDeck });
  state.srsIndex = 0;
  state.srsFlipped = false;
  state.srsShowHint = false;
}

async function handleSrsRate(rating) {
  const current = state.srsQueue[state.srsIndex];
  if (!current) return;
  const { card: updated, nextIntervalDays, isCorrect } = reviewCard(current, rating);
  await putItem("cards", updated);
  const idx = state.data.cards.findIndex((c) => c.id === updated.id);
  if (idx >= 0) state.data.cards[idx] = updated;
  await logStudy({
    type: "srs",
    subject: updated.deck,
    count: 1,
    correctCount: isCorrect ? 1 : 0,
    durationSec: 20,
  });
  refreshDueBadge();
  toast(`다음 복습 예정: ${nextIntervalDays}일 후 (${updated.dueDate})`, isCorrect ? "success" : "info");
  state.srsQueue.splice(state.srsIndex, 1);
  state.srsFlipped = false;
  state.srsShowHint = false;
  render();
}

function renderSrs() {
  viewTitle.textContent = "SM-2 망각곡선 암기카드";
  viewSubtitle.textContent = "스페이스바로 카드 뒤집기 · 숫자키 1~4로 난이도 평가 (Again / Hard / Good / Easy)";
  topbarActions.innerHTML = `
    <button class="btn btn-primary" id="toggle-new-card-btn" type="button">${state.showNewCardForm ? "닫기" : "+ 새 카드 추가"}</button>
  `;

  const summary = getSrsSummary(state.data.cards);
  const current = state.srsQueue[state.srsIndex] || null;

  viewRoot.innerHTML = `
    ${
      state.showNewCardForm
        ? `
      <form class="card form-grid" id="new-card-form">
        <h3 style="margin:0">새 SRS 암기카드 등록</h3>
        <div class="grid-2">
          <div class="field"><label>덱 이름</label><input class="input" name="deck" required placeholder="예: KEC 핵심 수치"></div>
          <div class="field"><label>힌트 (선택)</label><input class="input" name="hint" placeholder="연상 키워드"></div>
        </div>
        <div class="field"><label>앞면 (질문/단어)</label><textarea class="textarea" name="front" required></textarea></div>
        <div class="field"><label>뒷면 (정답/뜻)</label><textarea class="textarea" name="back" required></textarea></div>
        <div><button class="btn btn-primary" type="submit">카드 저장</button></div>
      </form>
    `
        : ""
    }

    <div class="card form-row" style="justify-content:space-between">
      <div class="form-row">
        <label style="font-size:0.85rem;color:var(--text-muted)">덱 선택</label>
        <select class="select" id="srs-deck-select" style="width:auto">
          <option value="ALL">전체 덱 (복습 ${summary.dueCount})</option>
          ${summary.decks
            .map(
              (d) =>
                `<option value="${escapeHtml(d.name)}" ${state.srsDeck === d.name ? "selected" : ""}>${escapeHtml(d.name)} (${d.dueCount}/${d.total})</option>`
            )
            .join("")}
        </select>
      </div>
      <div class="form-row">
        <span class="tag">남은 복습 ${state.srsQueue.length}장</span>
        <span class="tag tag-success">숙달 ${summary.masteredCount}장</span>
      </div>
    </div>

    ${
      !current
        ? `
      <div class="card empty-box">
        <h3 style="margin-top:0">🎉 오늘의 복습을 모두 마쳤습니다!</h3>
        <p class="muted">새 카드를 추가하거나 교재/CBT 오답노트에서 카드를 생성해 보세요.</p>
      </div>
    `
        : `
      <div class="card">
        <div class="form-row" style="justify-content:space-between;margin-bottom:10px">
          <div>
            <span class="tag">${escapeHtml(current.deck)}</span>
            <span class="tag">반복 ${current.repetitions}회 · EF ${current.easeFactor}</span>
          </div>
          <button class="btn btn-sm btn-danger" id="delete-card-btn" type="button">삭제</button>
        </div>

        <div class="flashcard" id="srs-flashcard" tabindex="0">
          <div class="flashcard-front">${escapeHtml(current.front)}</div>
          ${
            current.hint && !state.srsFlipped
              ? state.srsShowHint
                ? `<div class="muted" style="margin-top:12px">💡 힌트: ${escapeHtml(current.hint)}</div>`
                : `<button class="btn btn-sm" id="show-hint-btn" type="button" style="margin-top:12px">💡 힌트 보기</button>`
              : ""
          }
          ${
            state.srsFlipped
              ? `<div class="flashcard-back">${escapeHtml(current.back)}</div>`
              : `<div class="muted" style="margin-top:20px">카드를 클릭하거나 Space 키를 눌러 정답 확인</div>`
          }
        </div>

        ${
          state.srsFlipped
            ? `
          <div class="rating-grid">
            <button class="btn btn-danger" data-rate="${RATINGS.AGAIN}" type="button">1 · 다시 (1일)</button>
            <button class="btn btn-warning" data-rate="${RATINGS.HARD}" type="button">2 · 어려움</button>
            <button class="btn btn-primary" data-rate="${RATINGS.GOOD}" type="button">3 · 보통 (권장)</button>
            <button class="btn btn-success" data-rate="${RATINGS.EASY}" type="button">4 · 쉬움</button>
          </div>
        `
            : ""
        }
      </div>
    `
    }
  `;

  document.getElementById("toggle-new-card-btn")?.addEventListener("click", () => {
    state.showNewCardForm = !state.showNewCardForm;
    render();
  });

  document.getElementById("new-card-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const card = createCard({
      id: uid("card"),
      deck: String(fd.get("deck")).trim(),
      front: String(fd.get("front")).trim(),
      back: String(fd.get("back")).trim(),
      hint: String(fd.get("hint") || "").trim(),
      sourceType: "manual",
    });
    await putItem("cards", card);
    state.data.cards.push(card);
    state.showNewCardForm = false;
    rebuildSrsQueue();
    refreshDueBadge();
    toast("새 SRS 카드가 등록되었습니다.", "success");
    render();
  });

  document.getElementById("srs-deck-select")?.addEventListener("change", (e) => {
    state.srsDeck = e.target.value;
    rebuildSrsQueue();
    render();
  });

  document.getElementById("show-hint-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    state.srsShowHint = true;
    render();
  });

  document.getElementById("srs-flashcard")?.addEventListener("click", () => {
    state.srsFlipped = !state.srsFlipped;
    render();
  });

  document.querySelectorAll("[data-rate]").forEach((btn) => {
    btn.addEventListener("click", () => handleSrsRate(Number(btn.dataset.rate)));
  });

  document.getElementById("delete-card-btn")?.addEventListener("click", async () => {
    if (!current) return;
    await deleteItem("cards", current.id);
    state.data.cards = state.data.cards.filter((c) => c.id !== current.id);
    rebuildSrsQueue();
    refreshDueBadge();
    toast("카드가 삭제되었습니다.", "info");
    render();
  });
}

function renderStatsAndBackup() {
  viewTitle.textContent = "학습 통계 · JSON 백업/복원";
  viewSubtitle.textContent = "모든 데이터는 브라우저 IndexedDB에 오프라인 저장되며 JSON으로 안전하게 백업·복원할 수 있습니다.";
  topbarActions.innerHTML = "";

  const summary = computeDashboardSummary({ ...state.data, settings: state.prefs });

  viewRoot.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3 style="margin-top:0">SRS 카드 숙달도 분포</h3>
        <div class="form-grid">
          <div class="form-row" style="justify-content:space-between"><span>신규 (New)</span><strong>${summary.srsSummary.newCount}장</strong></div>
          <div class="form-row" style="justify-content:space-between"><span>학습 중 (Learning)</span><strong>${summary.srsSummary.learningCount}장</strong></div>
          <div class="form-row" style="justify-content:space-between"><span>복습 단계 (Review)</span><strong>${summary.srsSummary.reviewCount}장</strong></div>
          <div class="form-row" style="justify-content:space-between"><span>장기 숙달 (Mastered, 21일+)</span><strong style="color:var(--success)">${summary.srsSummary.masteredCount}장</strong></div>
        </div>
      </div>

      <div class="card form-grid">
        <h3 style="margin:0">JSON 전체 백업 및 복원 (체크섬 검증)</h3>
        <p class="muted">교재, 스캔 이미지, CBT 문제/오답 이력, SRS 카드, 학습 로그를 하나의 JSON 파일로 내보내거나 가져옵니다.</p>
        <div class="form-row">
          <button class="btn btn-primary" id="export-backup-btn" type="button">⬇ JSON 백업 다운로드</button>
        </div>
        <hr style="border-color:var(--border);width:100%">
        <div class="field">
          <label>복원 모드</label>
          <select class="select" id="restore-mode-select">
            <option value="merge">병합 (Merge) — 기존 데이터 보존 + 추가/갱신</option>
            <option value="replace">전체 덮어쓰기 (Replace) — 백업 파일로 교체</option>
          </select>
        </div>
        <div class="field">
          <label>백업 JSON 파일 선택</label>
          <input type="file" id="import-backup-input" accept="application/json,.json" class="input">
        </div>
        <div id="backup-status-msg" class="muted">${escapeHtml(state.backupStatusMsg)}</div>
      </div>
    </div>

    <div class="card form-grid">
      <h3 style="margin:0">학습 목표 & 환경 설정</h3>
      <form id="prefs-form" class="grid-4">
        <div class="field"><label>일일 SRS 목표 (장)</label><input class="input" type="number" name="dailyCardGoal" min="1" max="500" value="${state.prefs.dailyCardGoal}"></div>
        <div class="field"><label>일일 CBT 목표 (문항)</label><input class="input" type="number" name="dailyCbtGoal" min="1" max="200" value="${state.prefs.dailyCbtGoal}"></div>
        <div class="field"><label>모의고사 기본 시간 (분)</label><input class="input" type="number" name="examMinutes" min="1" max="180" value="${state.prefs.examMinutes}"></div>
        <div class="field" style="display:flex;align-items:flex-end"><button class="btn btn-primary" type="submit" style="width:100%">설정 저장</button></div>
      </form>
    </div>
  `;

  document.getElementById("export-backup-btn")?.addEventListener("click", async () => {
    const payload = await createBackupPayload();
    const filename = `studyhub-backup-${todayKey()}.json`;
    triggerBackupDownload(payload, filename);
    toast(`백업 파일(${filename})을 다운로드했습니다.`, "success");
  });

  document.getElementById("import-backup-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    const statusEl = document.getElementById("backup-status-msg");
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const check = validateBackupPayload(payload);
      if (!check.valid) {
        statusEl.textContent = `검증 실패: ${check.errors.join(" / ")}`;
        toast("백업 파일 검증에 실패했습니다.", "error");
        return;
      }
      const mode = document.getElementById("restore-mode-select").value;
      const res = await restoreBackupPayload(payload, { mode });
      if (!res.ok) {
        statusEl.textContent = `복원 실패: ${res.errors.join(" / ")}`;
        toast("복원에 실패했습니다.", "error");
        return;
      }
      await reloadData();
      rebuildSrsQueue();
      state.backupStatusMsg = `복원 완료 (${mode}): 교재 ${res.restoredCounts.textbooks}, 문항 ${res.restoredCounts.questions}, 카드 ${res.restoredCounts.cards}`;
      toast("백업 데이터를 성공적으로 복원했습니다!", "success");
      render();
    } catch (err) {
      statusEl.textContent = `JSON 파싱 오류: ${err.message}`;
      toast("올바른 JSON 백업 파일이 아닙니다.", "error");
    }
  });

  document.getElementById("prefs-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.prefs = {
      ...state.prefs,
      dailyCardGoal: Number(fd.get("dailyCardGoal")) || 20,
      dailyCbtGoal: Number(fd.get("dailyCbtGoal")) || 10,
      examMinutes: Number(fd.get("examMinutes")) || 20,
    };
    await putItem("settings", state.prefs);
    toast("학습 설정이 저장되었습니다.", "success");
  });
}

function render() {
  if (state.tab === "dashboard") renderDashboard();
  else if (state.tab === "textbooks") renderTextbooks();
  else if (state.tab === "cbt") renderCbt();
  else if (state.tab === "srs") renderSrs();
  else if (state.tab === "stats") renderStatsAndBackup();
}

function setupGlobalEvents() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.tab === "srs") rebuildSrsQueue();
      setTab(btn.dataset.tab);
    });
  });

  themeToggleBtn?.addEventListener("click", async () => {
    state.prefs.theme = state.prefs.theme === "dark" ? "light" : "dark";
    applyTheme(state.prefs.theme);
    await putItem("settings", state.prefs);
  });

  window.addEventListener("online", updateOfflineBadge);
  window.addEventListener("offline", updateOfflineBadge);

  window.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (state.tab === "textbooks") {
      if (e.code === "ArrowLeft") {
        document.getElementById("scan-prev-btn")?.click();
      } else if (e.code === "ArrowRight") {
        document.getElementById("scan-next-btn")?.click();
      }
      return;
    }
    if (state.tab !== "srs") return;
    if (!state.srsQueue[state.srsIndex]) return;
    if (e.code === "Space") {
      e.preventDefault();
      state.srsFlipped = !state.srsFlipped;
      render();
    } else if (state.srsFlipped && ["Digit1", "Digit2", "Digit3", "Digit4"].includes(e.code)) {
      e.preventDefault();
      handleSrsRate(Number(e.code.slice(-1)));
    }
  });
}

async function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("./sw.js");
    } catch {
      // Local file:// or restricted context may reject SW registration silently
    }
  }
}

async function boot() {
  setupGlobalEvents();
  updateOfflineBadge();
  await seedIfEmpty();
  await reloadData();
  rebuildSrsQueue();
  render();
  registerServiceWorker();
}

boot().catch((err) => {
  viewRoot.innerHTML = `<div class="card empty-box">초기화 오류: ${escapeHtml(err.message)}</div>`;
});
