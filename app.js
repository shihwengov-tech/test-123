// =========================================================
// WordSmith Studio｜國中英語隨堂測驗平台主程式 (app.js)
// Firebase Modular SDK v10+
// =========================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  push,
  remove,
  onValue,
  child
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// ==================== Firebase 初始化設定 ====================
const firebaseConfig = {
  apiKey: "AIzaSyDYNXtVNST-K9JKLkzhTOF7Ybwe-2CIGG8",
  authDomain: "test-123-6cc90.firebaseapp.com",
  databaseURL: "https://test-123-6cc90-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "test-123-6cc90",
  storageBucket: "test-123-6cc90.firebasestorage.app",
  messagingSenderId: "69542702591",
  appId: "1:69542702591:web:c7c858a3c1390a99df4bca"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
const provider = new GoogleAuthProvider();

const TEACHER_DOMAIN = "@mail.sljh.ylc.edu.tw";

// ==================== 全域狀態管理 ====================
const state = {
  user: null,
  role: null,           // "teacher" | "student"
  profile: null,
  classes: [],          // ["701", "702", ...]
  usersMap: {},         // uid -> user profile
  examsMap: {},         // examId -> exam obj
  submissionsMap: {},   // subId -> submission obj
  draftQuestions: [],   // 教師正在編輯的題目陣列
  currentTakingExam: null, // 學生正在作答的考卷 ({ id, title, questions, isRetry })
  seenReviewKeys: new Set(),
  initialReviewLoaded: false,
  teacherListenersAttached: false,
  studentListenersAttached: false
};

// ==================== DOM 工具函式 ====================
const $ = (id) => document.getElementById(id);
const showEl = (id) => $(id)?.classList.remove("hidden");
const hideEl = (id) => $(id)?.classList.add("hidden");

function showLoading(text = "載入中，請稍候...") {
  $("loading-text").textContent = text;
  showEl("loading-overlay");
}

function hideLoading() {
  hideEl("loading-overlay");
}

function showToast(msg, type = "info") {
  const container = $("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type === "success" ? "toast-success" : type === "error" ? "toast-error" : ""}`; el.textContent = msg; container.appendChild(el); setTimeout(() => el.remove(), 3500); }  function switchView(viewId) { document.querySelectorAll(".view-section").forEach((sec) => sec.classList.add("hidden")); showEl(viewId); if (viewId === "view-login") { hideEl("app-header"); } else { showEl("app-header"); } }  function openModal(id) { showEl(id); }  function closeModal(id) { hideEl(id); }  function formatDateTime(ts) { if (!ts) return "-"; const d = new Date(ts); return d.toLocaleString("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); }  function escapeHtml(str) { if (str == null) return ""; return String(str) .replaceAll("&", "&amp;") .replaceAll("<", "&lt;") .replaceAll(">", "&gt;") .replaceAll('"', "&quot;") .replaceAll("'", "&#39;"); }  function generateId(prefix = "id") { return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// ==================== 帳號登入與自動分流 ====================
$("btn-google-login").addEventListener("click", async () => {
  try {
    showLoading("正在開啟 Google 登入...");
    await signInWithPopup(auth, provider);
  } catch (err) {
    hideLoading();
    console.error(err);
    showToast("登入失敗：" + (err.message || "請稍後再試"), "error");
  }
});

$("btn-logout").addEventListener("click", async () => {
  await signOut(auth);
  window.location.reload();
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    state.user = null;
    switchView("view-login");
    hideLoading();
    return;
  }

  state.user = user;
  const email = (user.email || "").toLowerCase();
  const isTeacher = email.endsWith(TEACHER_DOMAIN);
  state.role = isTeacher ? "teacher" : "student";

  showLoading("正在讀取帳號資料...");
  try {
    // 讀取班級清單供註冊選單使用
    const classesSnap = await get(ref(db, "classes"));
    state.classes = classesSnap.exists() ? Object.values(classesSnap.val()) : [];

    // 檢查使用者資料
    const userSnap = await get(ref(db, `users/${user.uid}`)); if (!userSnap.exists()) { hideLoading(); if (isTeacher) { setupTeacherHeader(user.displayName \vert{}\vert{} email, "教師"); $("tea-reg-email").value = user.email; $("tea-reg-name").value = user.displayName \vert{}\vert{} ""; switchView("view-teacher-register"); } else { setupStudentHeader(user.displayName \vert{}\vert{} email, "新註冊"); $("stu-reg-email").value = user.email; $("stu-reg-name").value = user.displayName \vert{}\vert{} ""; populateClassSelect($("stu-reg-class"), state.classes, true); switchView("view-student-register"); } return; }  const profile = userSnap.val(); state.profile = profile;  if (profile.role === "teacher" \vert{}\vert{} isTeacher) { setupTeacherHeader(profile.name, "教師"); switchView("view-teacher-dashboard"); initTeacherDashboard(); } else { if (profile.status !== "approved") { setupStudentHeader(profile.name, "待審核"); renderPendingStudentInfo(profile); switchView("view-student-pending"); } else { setupStudentHeader(profile.name, `${profile.className} 班`);
        switchView("view-student-dashboard");
        initStudentDashboard();
      }
    }
  } catch (err) {
    console.error(err);
    showToast("讀取資料失敗：" + err.message, "error");
  } finally {
    hideLoading();
  }
});

function setupTeacherHeader(name, badgeText) {
  $("header-user-name").textContent = name;
  const badge = $("header-role-badge");
  badge.textContent = badgeText;
  badge.className = "badge badge-accent";
}

function setupStudentHeader(name, badgeText) {
  $("header-user-name").textContent = name;
  const badge = $("header-role-badge");
  badge.textContent = badgeText;
  badge.className = "badge badge-primary";
}

function populateClassSelect(selectEl, classList, includePlaceholder = false) {
  if (!selectEl) return;
  selectEl.innerHTML = includePlaceholder ? `<option value="">請選擇班級...</option>` : "";
  classList.forEach((cls) => {
    const opt = document.createElement("option");
    opt.value = cls;
    opt.textContent = cls;
    selectEl.appendChild(opt);
  });
}

// ==================== 教師初次註冊 ====================
$("form-teacher-register").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("tea-reg-name").value.trim();
  const school = $("tea-reg-school").value.trim();
  const rawClasses = $("tea-reg-classes").value;
  const classArr = [...new Set(
    rawClasses
      .split(/[\n,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  )];

  if (!name || !school || classArr.length === 0) {
    showToast("請完整填寫姓名、學校與至少一個任教班級", "error");
    return;
  }

  try {
    showLoading("正在建立教師帳號與班級清單...");
    const profile = {
      uid: state.user.uid,
      email: state.user.email,
      role: "teacher",
      name,
      school,
      classes: classArr,
      status: "approved",
      createdAt: Date.now()
    };
    await set(ref(db, `users/${state.user.uid}`), profile);  // 自動建立/合併全域班級清單 const merged = [...new Set([...state.classes, ...classArr])]; await set(ref(db, "classes"), merged); state.classes = merged; state.profile = profile;  setupTeacherHeader(name, "教師"); switchView("view-teacher-dashboard"); initTeacherDashboard(); showToast("教師帳號與班級建立完成！", "success"); } catch (err) { console.error(err); showToast("建立失敗：" + err.message, "error"); } finally { hideLoading(); } });  // ==================== 學生初次註冊與等待審核 ==================== $("form-student-register").addEventListener("submit", async (e) => { e.preventDefault(); const name = $("stu-reg-name").value.trim(); const selectCls = $("stu-reg-class").value.trim(); const customCls = $("stu-reg-class-custom").value.trim(); const className = customCls \vert{}\vert{} selectCls; const seat = parseInt($("stu-reg-seat").value, 10);  if (!name \vert{}\vert{} !className \vert{}\vert{} isNaN(seat)) { showToast("請完整填寫姓名、班級與座號", "error"); return; }  try { showLoading("正在送出審核申請..."); const profile = { uid: state.user.uid, email: state.user.email, role: "student", name, className, seat, status: "pending", createdAt: Date.now() }; await set(ref(db, `users/${state.user.uid}`), profile);
    state.profile = profile;

    renderPendingStudentInfo(profile);
    switchView("view-student-pending");
    showToast("已送出註冊申請，請等待老師核准", "success");
  } catch (err) {
    console.error(err);
    showToast("送出失敗：" + err.message, "error");
  } finally {
    hideLoading();
  }
});

function renderPendingStudentInfo(profile) {
  $("pending-student-info").innerHTML = `
    <p><strong>姓名：</strong>${escapeHtml(profile.name)}</p>
    <p><strong>班級：</strong>${escapeHtml(profile.className)} <strong>座號：</strong>${escapeHtml(profile.seat)}</p>
    <p><strong>帳號：</strong>${escapeHtml(profile.email)}</p>
  `;
}

$("btn-check-approval").addEventListener("click", async () => {
  showLoading("檢查審核狀態中...");
  try {
    const snap = await get(ref(db, `users/${state.user.uid}`)); if (!snap.exists()) { showToast("查無註冊資料，請重新登入", "error"); return; } const profile = snap.val(); state.profile = profile; if (profile.status === "approved") { setupStudentHeader(profile.name, `${profile.className} 班`);
      switchView("view-student-dashboard");
      initStudentDashboard();
      showToast("帳號已核准，歡迎開始測驗！", "success");
    } else if (profile.status === "rejected") {
      showToast("您的申請已被老師退回，請聯繫老師確認", "error");
    } else {
      showToast("仍在等待老師審核中，請稍後再試");
    }
  } finally {
    hideLoading();
  }
});

// ==================== 分頁切換與 Modal 關閉事件 ====================
document.querySelectorAll("[data-stu-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-stu-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.stuTab;
    hideEl("stu-tab-exams");
    hideEl("stu-tab-history");
    showEl(`stu-tab-${target}`); }); });  document.querySelectorAll("[data-tea-tab]").forEach((btn) => { btn.addEventListener("click", () => { document.querySelectorAll("[data-tea-tab]").forEach((b) => b.classList.remove("active")); btn.classList.add("active"); const target = btn.dataset.teaTab; ["exams", "review", "students", "stats"].forEach((t) => hideEl(`tea-tab-${t}`));
    showEl(`tea-tab-${target}`); }); });  document.querySelectorAll("[data-close-modal]").forEach((el) => { el.addEventListener("click", () => closeModal(el.dataset.closeModal)); });  // ==================== 學生端功能 ==================== function initStudentDashboard() { const p = state.profile; $("stu-avatar-initial").textContent = (p.name \vert{}\vert{} "S").charAt(0).toUpperCase(); $("stu-profile-name").textContent = p.name; $("stu-profile-meta").textContent = `${p.className} 班・${p.seat} 號・${p.email}`;

  if (state.studentListenersAttached) return;
  state.studentListenersAttached = true;

  // 監聽考卷
  onValue(ref(db, "exams"), (snap) => {
    state.examsMap = snap.exists() ? snap.val() : {};
    renderStudentOpenExams();
  });

  // 監聽作答紀錄
  onValue(ref(db, "submissions"), (snap) => {
    state.submissionsMap = snap.exists() ? snap.val() : {};
    renderStudentHistoryAndStats();
  });
}

function getMySubmissions() {
  return Object.entries(state.submissionsMap)
    .map(([id, s]) => ({ id, ...s }))
    .filter((s) => s.studentUid === state.user.uid)
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
}

function renderStudentOpenExams() {
  const container = $("stu-open-exams-list");
  const myClass = state.profile.className;

  const openExams = Object.entries(state.examsMap)
    .map(([id, e]) => ({ id, ...e }))
    .filter((e) => e.isOpen && Array.isArray(e.targetClasses) && e.targetClasses.includes(myClass))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  if (openExams.length === 0) {
    container.innerHTML = `<div class="card empty-state" style="grid-column:1/-1;">目前沒有開放給 ${escapeHtml(myClass)} 班的隨堂考。</div>`;
    return;
  }

  container.innerHTML = openExams
    .map((exam) => {
      const qCount = exam.questions ? exam.questions.length : 0;
      const totalPts = (exam.questions || []).reduce((sum, q) => sum + Number(q.points || 0), 0);
      return `
        <div class="exam-card">
          <div>
            <span class="badge badge-success">開放作答中</span>
            <h4 class="serif-title mt-xs">${escapeHtml(exam.title)}</h4>
            <p class="text-muted text-sm mt-xs">共 ${qCount} 題・總分 ${totalPts} 分</p>
          </div>
          <button class="btn btn-primary btn-block" data-start-exam="${exam.id}">進入作答</button>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-start-exam]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const examId = btn.dataset.startExam;
      const exam = state.examsMap[examId];
      if (!exam) return;
      startExamTaking({
        id: examId,
        title: exam.title,
        questions: exam.questions || [],
        isRetry: false
      });
    });
  });
}

function renderStudentHistoryAndStats() {
  const mySubs = getMySubmissions();

  // 更新個人資料卡統計
  $("stu-stat-count").textContent = mySubs.length;
  if (mySubs.length > 0) {
    const avg = mySubs.reduce((sum, s) => sum + (s.totalPoints > 0 ? (s.earnedPoints / s.totalPoints) * 100 : 0), 0) / mySubs.length;
    $("stu-stat-avg").textContent = Math.round(avg);
  } else {
    $("stu-stat-avg").textContent = "0";
  }

  let pendingCount = 0;
  mySubs.forEach((s) => {
    (s.answers || []).forEach((a) => {
      if (a.status === "pending_review") pendingCount++;
    });
  });
  $("stu-stat-pending-review").textContent = pendingCount;

  // 渲染歷次紀錄表格
  const tbody = $("stu-history-tbody");
  if (mySubs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">尚無任何作答紀錄</td></tr>`;
    updateHistoryActionButtons();
    return;
  }

  tbody.innerHTML = mySubs
    .map((s) => {
      const hasPending = (s.answers || []).some((a) => a.status === "pending_review");
      const statusBadge = hasPending
        ? `<span class="badge badge-warning">待老師複查</span>`
        : `<span class="badge badge-success">已完成批改</span>`;
      const retryTag = s.isRetry ? `<span class="badge badge-accent">錯題重測</span> ` : "";
      return `
        <tr>
          <td><input type="checkbox" class="chk-history-item" value="${s.id}" /></td>
          <td>${retryTag}<strong>${escapeHtml(s.examTitle)}</strong></td>
          <td>${formatDateTime(s.submittedAt)}</td>
          <td><strong>${s.earnedPoints}</strong> /${s.totalPoints}</td>
          <td>${statusBadge}</td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".chk-history-item").forEach((chk) => {
    chk.addEventListener("change", updateHistoryActionButtons);
  });
  $("chk-history-all").checked = false;
  updateHistoryActionButtons();
}

$("chk-history-all").addEventListener("change", (e) => {
  document.querySelectorAll(".chk-history-item").forEach((chk) => {
    chk.checked = e.target.checked;
  });
  updateHistoryActionButtons();
});

function getSelectedHistoryIds() {
  return [...document.querySelectorAll(".chk-history-item:checked")].map((c) => c.value);
}

function updateHistoryActionButtons() {
  const ids = getSelectedHistoryIds();
  $("btn-view-single-detail").disabled = ids.length !== 1;
  $("btn-start-wrong-retry").disabled = ids.length < 1;
}

// 學生：檢視單次詳情並準備匯出 PDF
$("btn-view-single-detail").addEventListener("click", () => {
  const ids = getSelectedHistoryIds();
  if (ids.length !== 1) return;
  const sub = state.submissionsMap[ids[0]];
  if (!sub) return;

  const content = $("exam-detail-content");
  const p = state.profile;
  content.innerHTML = `
    <div style="border-bottom:2px solid #3a5a40; padding-bottom:12px; margin-bottom:16px;">
      <h2 class="serif-title">${escapeHtml(sub.examTitle)}</h2>
      <p style="margin-top:6px; color:#555; font-size:0.92rem;">
        學生：${escapeHtml(p.name)}（${escapeHtml(p.className)} 班 ${escapeHtml(p.seat)} 號）｜
        時間：${formatDateTime(sub.submittedAt)}｜
        得分：<strong>${sub.earnedPoints} /${sub.totalPoints}</strong>
      </p>
    </div>
    ${(sub.answers || []).map((a, idx) => {
      let cls = "is-wrong";
      let statusText = `錯誤（0 / ${a.points}）`;
      if (a.status === "correct") {
        cls = "is-correct";
        statusText = `正確（${a.earnedPoints} / ${a.points}）`;
      } else if (a.status === "partial") {
        cls = "is-pending";
        statusText = `部分給分（${a.earnedPoints} / ${a.points}）`;
      } else if (a.status === "pending_review") {
        cls = "is-