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
  onValue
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
  role: null,
  profile: null,
  classes: [],
  usersMap: {},
  examsMap: {},
  submissionsMap: {},
  draftQuestions: [],
  currentTakingExam: null,
  reviewExamId: null,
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
  el.className = `toast ${type === "success" ? "toast-success" : type === "error" ? "toast-error" : ""}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function switchView(viewId) {
  document.querySelectorAll(".view-section").forEach((sec) => sec.classList.add("hidden"));
  showEl(viewId);
  if (viewId === "view-login") {
    hideEl("app-header");
  } else {
    showEl("app-header");
  }
}

function openModal(id) {
  showEl(id);
}

function closeModal(id) {
  hideEl(id);
}

function formatDateTime(ts) {
  if (!ts) return "-";
  const d = new Date(ts);
  return d.toLocaleString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function generateId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
    const classesSnap = await get(ref(db, "classes"));
    state.classes = classesSnap.exists() ? Object.values(classesSnap.val()) : [];

    const userSnap = await get(ref(db, `users/${user.uid}`));
    if (!userSnap.exists()) {
      hideLoading();
      if (isTeacher) {
        setupTeacherHeader(user.displayName || email, "教師");
        $("tea-reg-email").value = user.email;
        $("tea-reg-name").value = user.displayName || "";
        switchView("view-teacher-register");
      } else {
        setupStudentHeader(user.displayName || email, "新註冊");
        $("stu-reg-email").value = user.email;
        $("stu-reg-name").value = user.displayName || "";
        populateClassSelect($("stu-reg-class"), state.classes, true);
        switchView("view-student-register");
      }
      return;
    }

    const profile = userSnap.val();
    state.profile = profile;

    if (profile.role === "teacher" || isTeacher) {
      setupTeacherHeader(profile.name, "教師");
      switchView("view-teacher-dashboard");
      initTeacherDashboard();
    } else if (profile.status !== "approved") {
      setupStudentHeader(profile.name, "待審核");
      renderPendingStudentInfo(profile);
      switchView("view-student-pending");
    } else {
      setupStudentHeader(profile.name, `${profile.className} 班`);
      switchView("view-student-dashboard");
      initStudentDashboard();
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
    rawClasses.split(/[\n,，、;；]+/).map((s) => s.trim()).filter(Boolean)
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
    await set(ref(db, `users/${state.user.uid}`), profile);

    const merged = [...new Set([...state.classes, ...classArr])];
    await set(ref(db, "classes"), merged);
    state.classes = merged;
    state.profile = profile;

    setupTeacherHeader(name, "教師");
    switchView("view-teacher-dashboard");
    initTeacherDashboard();
    showToast("教師帳號與班級建立完成！", "success");
  } catch (err) {
    console.error(err);
    showToast("建立失敗：" + err.message, "error");
  } finally {
    hideLoading();
  }
});

// ==================== 學生初次註冊與等待審核 ====================
$("form-student-register").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("stu-reg-name").value.trim();
  const selectCls = $("stu-reg-class").value.trim();
  const customCls = $("stu-reg-class-custom").value.trim();
  const className = customCls || selectCls;
  const seat = parseInt($("stu-reg-seat").value, 10);

  if (!name || !className || Number.isNaN(seat)) {
    showToast("請完整填寫姓名、班級與座號", "error");
    return;
  }

  try {
    showLoading("正在送出審核申請...");
    const profile = {
      uid: state.user.uid,
      email: state.user.email,
      role: "student",
      name,
      className,
      seat,
      status: "pending",
      createdAt: Date.now()
    };
    await set(ref(db, `users/${state.user.uid}`), profile);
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
    const snap = await get(ref(db, `users/${state.user.uid}`));
    if (!snap.exists()) {
      showToast("查無註冊資料，請重新登入", "error");
      return;
    }
    const profile = snap.val();
    state.profile = profile;
    if (profile.status === "approved") {
      setupStudentHeader(profile.name, `${profile.className} 班`);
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
    showEl(`stu-tab-${target}`);
  });
});

document.querySelectorAll("[data-tea-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-tea-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.teaTab;
    ["exams", "review", "students", "stats"].forEach((t) => hideEl(`tea-tab-${t}`));
    showEl(`tea-tab-${target}`);
  });
});

document.querySelectorAll("[data-close-modal]").forEach((el) => {
  el.addEventListener("click", () => closeModal(el.dataset.closeModal));
});

// ==================== 學生端功能 ====================
function initStudentDashboard() {
  const p = state.profile;
  $("stu-avatar-initial").textContent = (p.name || "S").charAt(0).toUpperCase();
  $("stu-profile-name").textContent = p.name;
  $("stu-profile-meta").textContent = `${p.className} 班・${p.seat} 號・${p.email}`;

  if (state.studentListenersAttached) return;
  state.studentListenersAttached = true;

  onValue(ref(db, "exams"), (snap) => {
    state.examsMap = snap.exists() ? snap.val() : {};
    renderStudentOpenExams();
  });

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
      const exam = state.examsMap[btn.dataset.startExam];
      if (!exam) return;
      startExamTaking({
        id: btn.dataset.startExam,
        title: exam.title,
        questions: exam.questions || [],
        isRetry: false
      });
    });
  });
}

function renderStudentHistoryAndStats() {
  const mySubs = getMySubmissions();

  $("stu-stat-count").textContent = mySubs.length;
  if (mySubs.length > 0) {
    const avg = mySubs.reduce(
      (sum, s) => sum + (s.totalPoints > 0 ? (s.earnedPoints / s.totalPoints) * 100 : 0),
      0
    ) / mySubs.length;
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
          <td><strong>${s.earnedPoints}</strong> / ${s.totalPoints}</td>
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

$("btn-view-single-detail").addEventListener("click", () => {
  const ids = getSelectedHistoryIds();
  if (ids.length !== 1) return;
  const sub = state.submissionsMap[ids[0]];
  if (!sub) return;

  const p = state.profile;
  $("exam-detail-content").innerHTML = `
    <div style="border-bottom:2px solid #3a5a40; padding-bottom:12px; margin-bottom:16px;">
      <h2 class="serif-title">${escapeHtml(sub.examTitle)}</h2>
      <p style="margin-top:6px; color:#555; font-size:0.92rem;">
        學生：${escapeHtml(p.name)}（${escapeHtml(p.className)} 班 ${escapeHtml(p.seat)} 號）｜
        時間：${formatDateTime(sub.submittedAt)}｜
        得分：<strong>${sub.earnedPoints} / ${sub.totalPoints}</strong>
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
        cls = "is-pending";
        statusText = `待老師複查（目前 ${a.earnedPoints} / ${a.points}）`;
      }
      return `
        <div class="detail-q-item ${cls}">
          <p><strong>${idx + 1}. [${a.type === "mcq" ? "選擇題" : "填充題"}]</strong> ${escapeHtml(a.questionText)}</p>
          <p class="text-sm mt-xs">你的作答：<strong>${escapeHtml(a.studentAnswer || "(未作答)")}</strong></p>
          <p class="text-sm">參考正解：<strong style="color:#3a5a40;">${escapeHtml(a.correctAnswer)}</strong></p>
          <p class="text-sm mt-xs text-muted">結果：${statusText}</p>
        </div>
      `;
    }).join("")}
  `;
  openModal("modal-exam-detail");
});

$("btn-export-pdf").addEventListener("click", () => {
  const opt = {
    margin: 10,
    filename: `英語測驗詳情_${state.profile.name}_${Date.now()}.pdf`,
    image: { type: "jpeg", quality: 0.98 },
    html2canvas: { scale: 2 },
    jsPDF: { unit: "mm", format: "a4", orientation: "portrait" }
  };
  html2pdf().set(opt).from($("pdf-export-area")).save();
});

$("btn-start-wrong-retry").addEventListener("click", () => {
  const ids = getSelectedHistoryIds();
  if (ids.length === 0) return;

  const wrongMap = new Map();
  ids.forEach((id) => {
    const sub = state.submissionsMap[id];
    if (!sub || !sub.answers) return;
    sub.answers.forEach((a) => {
      if (a.status !== "correct") {
        const key = `${a.type}::${a.questionText}`;
        if (!wrongMap.has(key)) {
          wrongMap.set(key, {
            id: generateId("rq"),
            type: a.type,
            text: a.questionText,
            options: a.options || [],
            answer: a.correctAnswer,
            points: a.points || 10
          });
        }
      }
    });
  });

  const wrongQuestions = [...wrongMap.values()];
  if (wrongQuestions.length === 0) {
    showToast("太棒了！您勾選的測驗中沒有錯題需要重測！", "success");
    return;
  }

  startExamTaking({
    id: generateId("retry"),
    title: `錯題重測卷（共 ${wrongQuestions.length} 題）`,
    questions: wrongQuestions,
    isRetry: true
  });
});

function startExamTaking(examObj) {
  state.currentTakingExam = examObj;
  $("taking-exam-badge").textContent = examObj.isRetry ? "錯題重測模式" : "隨堂測驗";
  $("taking-exam-title").textContent = examObj.title;
  const totalPts = examObj.questions.reduce((s, q) => s + Number(q.points || 0), 0);
  $("taking-exam-meta").textContent = `共 ${examObj.questions.length} 題・總分 ${totalPts} 分`;

  $("form-exam-taking").innerHTML = examObj.questions
    .map((q, idx) => {
      if (q.type === "mcq") {
        const optsHtml = (q.options || [])
          .map((opt, oIdx) => {
            const letter = String.fromCharCode(65 + oIdx);
            return `
              <label class="mcq-option-label">
                <input type="radio" name="q_${idx}" value="${escapeHtml(letter)}" />
                <span><strong>${letter}.</strong> ${escapeHtml(opt)}</span>
              </label>
            `;
          })
          .join("");
        return `
          <div class="question-block">
            <p class="question-title">${idx + 1}. ${escapeHtml(q.text)} <span class="badge">${q.points} 分</span></p>
            <div class="mcq-options">${optsHtml}</div>
          </div>
        `;
      }
      return `
        <div class="question-block">
          <p class="question-title">${idx + 1}. [填充] ${escapeHtml(q.text)} <span class="badge">${q.points} 分</span></p>
          <input type="text" name="q_${idx}" placeholder="請輸入英文答案..." autocomplete="off" />
        </div>
      `;
    })
    .join("");

  switchView("view-student-exam-taking");
}

$("btn-cancel-exam").addEventListener("click", () => {
  state.currentTakingExam = null;
  switchView("view-student-dashboard");
});

$("btn-submit-exam").addEventListener("click", async () => {
  const exam = state.currentTakingExam;
  if (!exam) return;

  const form = $("form-exam-taking");
  const answers = [];
  let totalPoints = 0;
  let earnedPoints = 0;
  let hasPending = false;

  exam.questions.forEach((q, idx) => {
    const pts = Number(q.points || 0);
    totalPoints += pts;
    const stuAns = (form.elements[`q_${idx}`]?.value || "").trim();
    const corrAns = String(q.answer || "").trim();

    let status = "wrong";
    let qEarned = 0;

    if (q.type === "mcq") {
      if (stuAns.toUpperCase() === corrAns.toUpperCase() && stuAns !== "") {
        status = "correct";
        qEarned = pts;
      }
    } else if (stuAns !== "" && stuAns === corrAns) {
      status = "correct";
      qEarned = pts;
    } else if (stuAns !== "") {
      status = "pending_review";
      qEarned = 0;
      hasPending = true;
    }

    earnedPoints += qEarned;
    answers.push({
      questionId: q.id || `q_${idx}`,
      type: q.type,
      questionText: q.text,
      options: q.options || [],
      points: pts,
      correctAnswer: corrAns,
      studentAnswer: stuAns,
      status,
      earnedPoints: qEarned
    });
  });

  try {
    showLoading("正在交卷並送出評分...");
    await set(push(ref(db, "submissions")), {
      examId: exam.id,
      examTitle: exam.title,
      isRetry: !!exam.isRetry,
      studentUid: state.user.uid,
      studentName: state.profile.name,
      studentClass: state.profile.className,
      studentSeat: state.profile.seat,
      totalPoints,
      earnedPoints,
      hasPendingReview: hasPending,
      answers,
      submittedAt: Date.now()
    });

    state.currentTakingExam = null;
    switchView("view-student-dashboard");
    showToast(
      hasPending
        ? "交卷成功！部分填充題已送交老師複查。"
        : `交卷成功！本次得分 ${earnedPoints} / ${totalPoints}`,
      "success"
    );
  } catch (err) {
    console.error(err);
    showToast("交卷失敗：" + err.message, "error");
  } finally {
    hideLoading();
  }
});

// ==================== 教師端功能 ====================
function initTeacherDashboard() {
  $("tea-welcome-title").textContent = `${state.profile.name} 老師，您好`;
  $("tea-welcome-meta").textContent = `${state.profile.school || ""}・管理後台`;

  if (state.teacherListenersAttached) return;
  state.teacherListenersAttached = true;

  onValue(ref(db, "classes"), (snap) => {
    state.classes = snap.exists() ? Object.values(snap.val()) : [];
    renderTeacherClassesUI();
  });

  onValue(ref(db, "users"), (snap) => {
    state.usersMap = snap.exists() ? snap.val() : {};
    renderTeacherStudentsUI();
    renderStatsFiltersAndData();
  });

  onValue(ref(db, "exams"), (snap) => {
    state.examsMap = snap.exists() ? snap.val() : {};
    renderTeacherExamsList();
    renderStatsFiltersAndData();
  });

  onValue(ref(db, "submissions"), (snap) => {
    state.submissionsMap = snap.exists() ? snap.val() : {};
    renderTeacherReviewQueue();
    renderStatsFiltersAndData();
    if (state.reviewExamId && !$("modal-exam-review").classList.contains("hidden")) {
      renderExamReviewPaper();
    }
  });

  renderQuestionsEditor();
}

$("tea-quick-review-btn").addEventListener("click", () => {
  document.querySelector('[data-tea-tab="review"]').click();
});

function renderTeacherClassesUI() {
  const tagBox = $("tea-classes-list");
  if (state.classes.length === 0) {
    tagBox.innerHTML = `<span class="text-muted text-sm">尚未建立班級</span>`;
  } else {
    tagBox.innerHTML = state.classes
      .map((cls) => `
        <span class="class-tag">
          ${escapeHtml(cls)}
          <button type="button" data-del-class="${escapeHtml(cls)}" title="刪除班級">×</button>
        </span>
      `)
      .join("");
    tagBox.querySelectorAll("[data-del-class]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = btn.dataset.delClass;
        const next = state.classes.filter((c) => c !== target);
        await set(ref(db, "classes"), next);
        showToast(`已移除班級 ${target}`);
      });
    });
  }

  $("exam-classes-checkboxes").innerHTML = state.classes
    .map((cls) => `
      <label class="pill-checkbox">
        <input type="checkbox" class="exam-target-class-chk" value="${escapeHtml(cls)}" />
        <span>${escapeHtml(cls)}</span>
      </label>
    `)
    .join("");

  const filterSel = $("filter-student-class");
  const prevFilter = filterSel.value;
  filterSel.innerHTML = `<option value="ALL">全部班級</option>`;
  state.classes.forEach((cls) => {
    filterSel.innerHTML += `<option value="${escapeHtml(cls)}">${escapeHtml(cls)}</option>`;
  });
  filterSel.value = prevFilter || "ALL";

  populateClassSelect($("stats-select-class"), state.classes);
  populateClassSelect($("edit-stu-class"), state.classes);
}

$("form-add-class").addEventListener("submit", async (e) => {
  e.preventDefault();
  const val = $("input-new-class").value.trim();
  if (!val) return;
  if (state.classes.includes(val)) {
    showToast("此班級已存在", "error");
    return;
  }
  await set(ref(db, "classes"), [...state.classes, val]);
  $("input-new-class").value = "";
  showToast(`已新增班級 ${val}`, "success");
});

function renderTeacherStudentsUI() {
  const allUsers = Object.values(state.usersMap).filter((u) => u.role === "student");
  const pending = allUsers.filter((u) => u.status === "pending");
  const approved = allUsers.filter((u) => u.status === "approved");

  $("tea-stat-pending-stu").textContent = pending.length;

  const pendingBox = $("tea-pending-students-list");
  if (pending.length === 0) {
    pendingBox.innerHTML = `<div class="empty-state" style="padding:1rem;">目前沒有待審核的新註冊學生</div>`;
  } else {
    pendingBox.innerHTML = pending
      .map((stu) => `
        <div class="list-item-card flex-between">
          <div>
            <strong>${escapeHtml(stu.name)}</strong>
            <span class="badge badge-primary">${escapeHtml(stu.className)} 班 ${escapeHtml(stu.seat)} 號</span>
            <p class="text-sm text-muted">${escapeHtml(stu.email)}</p>
          </div>
          <div class="btn-group">
            <button class="btn btn-primary btn-sm" data-approve-uid="${stu.uid}">核准</button>
            <button class="btn btn-danger btn-sm" data-reject-uid="${stu.uid}">退回</button>
          </div>
        </div>
      `)
      .join("");

    pendingBox.querySelectorAll("[data-approve-uid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = btn.dataset.approveUid;
        await update(ref(db, `users/${uid}`), { status: "approved" });
        const stuCls = state.usersMap[uid]?.className;
        if (stuCls && !state.classes.includes(stuCls)) {
          await set(ref(db, "classes"), [...state.classes, stuCls]);
        }
        showToast("已核准學生帳號", "success");
      });
    });

    pendingBox.querySelectorAll("[data-reject-uid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await update(ref(db, `users/${btn.dataset.rejectUid}`), { status: "rejected" });
        showToast("已退回申請");
      });
    });
  }

  const filterCls = $("filter-student-class").value;
  const filtered = approved
    .filter((s) => filterCls === "ALL" || s.className === filterCls)
    .sort((a, b) => a.className.localeCompare(b.className) || Number(a.seat) - Number(b.seat));

  const tbody = $("tea-approved-students-tbody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">查無學生資料</td></tr>`;
  } else {
    tbody.innerHTML = filtered
      .map((s) => `
        <tr>
          <td>${escapeHtml(s.className)}</td>
          <td>${escapeHtml(s.seat)}</td>
          <td><strong>${escapeHtml(s.name)}</strong></td>
          <td class="text-sm text-muted">${escapeHtml(s.email)}</td>
          <td><button class="btn btn-outline btn-sm" data-edit-stu="${s.uid}">修改</button></td>
        </tr>
      `)
      .join("");

    tbody.querySelectorAll("[data-edit-stu]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = state.usersMap[btn.dataset.editStu];
        if (!s) return;
        $("edit-stu-uid").value = s.uid;
        $("edit-stu-name").value = s.name;
        $("edit-stu-class").value = s.className;
        $("edit-stu-seat").value = s.seat;
        openModal("modal-edit-student");
      });
    });
  }
}

$("filter-student-class").addEventListener("change", renderTeacherStudentsUI);

$("form-edit-student").addEventListener("submit", async (e) => {
  e.preventDefault();
  const uid = $("edit-stu-uid").value;
  const name = $("edit-stu-name").value.trim();
  const className = $("edit-stu-class").value;
  const seat = parseInt($("edit-stu-seat").value, 10);
  await update(ref(db, `users/${uid}`), { name, className, seat });
  closeModal("modal-edit-student");
  showToast("學生資料已更新", "success");
});

// ----- 出題與 Excel 批量匯入 -----
$("btn-add-mcq").addEventListener("click", () => {
  state.draftQuestions.push({
    id: generateId("q"),
    type: "mcq",
    text: "",
    options: ["", "", "", ""],
    answer: "A",
    points: 10
  });
  renderQuestionsEditor();
});

$("btn-add-fill").addEventListener("click", () => {
  state.draftQuestions.push({
    id: generateId("q"),
    type: "fill",
    text: "",
    options: [],
    answer: "",
    points: 10
  });
  renderQuestionsEditor();
});

$("btn-reset-exam-form").addEventListener("click", () => {
  $("edit-exam-id").value = "";
  $("exam-title-input").value = "";
  document.querySelectorAll(".exam-target-class-chk").forEach((c) => (c.checked = false));
  state.draftQuestions = [];
  renderQuestionsEditor();
});

function renderQuestionsEditor() {
  const container = $("exam-questions-editor");
  const totalPts = state.draftQuestions.reduce((s, q) => s + Number(q.points || 0), 0);
  $("exam-q-count").textContent = state.draftQuestions.length;
  $("exam-total-points").textContent = totalPts;

  if (state.draftQuestions.length === 0) {
    container.innerHTML = `<div class="empty-state" style="padding:1.2rem; border:1px dashed var(--border-color); border-radius:8px;">尚未新增題目，請點擊上方按鈕新增或直接匯入 Excel。</div>`;
    return;
  }

  container.innerHTML = state.draftQuestions
    .map((q, idx) => {
      const typeLabel = q.type === "mcq" ? "選擇題" : "填充題";
      const bodyHtml =
        q.type === "mcq"
          ? `
            <div class="form-row mt-xs">
              <input type="text" placeholder="選項 A" value="${escapeHtml(q.options[0] || "")}" data-q-opt="${idx}-0" />
              <input type="text" placeholder="選項 B" value="${escapeHtml(q.options[1] || "")}" data-q-opt="${idx}-1" />
              <input type="text" placeholder="選項 C" value="${escapeHtml(q.options[2] || "")}" data-q-opt="${idx}-2" />
              <input type="text" placeholder="選項 D" value="${escapeHtml(q.options[3] || "")}" data-q-opt="${idx}-3" />
            </div>
            <div class="form-row mt-xs">
              <select data-q-ans="${idx}">
                <option value="A" ${q.answer === "A" ? "selected" : ""}>正解：A</option>
                <option value="B" ${q.answer === "B" ? "selected" : ""}>正解：B</option>
                <option value="C" ${q.answer === "C" ? "selected" : ""}>正解：C</option>
                <option value="D" ${q.answer === "D" ? "selected" : ""}>正解：D</option>
              </select>
              <input type="number" min="1" placeholder="配分" value="${q.points}" data-q-pts="${idx}" />
            </div>
          `
          : `
            <div class="form-row mt-xs">
              <input type="text" placeholder="正確英文答案（供系統比對）" value="${escapeHtml(q.answer)}" data-q-ans="${idx}" />
              <input type="number" min="1" placeholder="配分" value="${q.points}" data-q-pts="${idx}" />
            </div>
          `;

      return `
        <div class="q-editor-card">
          <div class="q-editor-header">
            <span class="badge badge-accent">第 ${idx + 1} 題・${typeLabel}</span>
            <button type="button" class="btn btn-text btn-sm" data-q-del="${idx}" style="color:var(--danger);">刪除</button>
          </div>
          <input type="text" placeholder="請輸入題目內容..." value="${escapeHtml(q.text)}" data-q-text="${idx}" />
          ${bodyHtml}
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-q-text]").forEach((el) => {
    el.addEventListener("input", () => (state.draftQuestions[el.dataset.qText].text = el.value));
  });
  container.querySelectorAll("[data-q-opt]").forEach((el) => {
    el.addEventListener("input", () => {
      const [qi, oi] = el.dataset.qOpt.split("-").map(Number);
      state.draftQuestions[qi].options[oi] = el.value;
    });
  });
  container.querySelectorAll("[data-q-ans]").forEach((el) => {
    el.addEventListener("input", () => (state.draftQuestions[el.dataset.qAns].answer = el.value));
  });
  container.querySelectorAll("[data-q-pts]").forEach((el) => {
    el.addEventListener("input", () => {
      state.draftQuestions[el.dataset.qPts].points = Number(el.value || 0);
      $("exam-total-points").textContent = state.draftQuestions.reduce((s, q) => s + Number(q.points || 0), 0);
    });
  });
  container.querySelectorAll("[data-q-del]").forEach((el) => {
    el.addEventListener("click", () => {
      state.draftQuestions.splice(Number(el.dataset.qDel), 1);
      renderQuestionsEditor();
    });
  });
}

$("btn-download-excel-template").addEventListener("click", () => {
  const rows = [
    {
      題型: "選擇題",
      題目: "He ___ to school by bus every morning.",
      選項A: "go",
      選項B: "goes",
      選項C: "going",
      選項D: "went",
      正解: "B",
      配分: 10
    },
    {
      題型: "填充題",
      題目: "Please open your ___ (書本).",
      選項A: "",
      選項B: "",
      選項C: "",
      選項D: "",
      正解: "book",
      配分: 10
    }
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "題庫範本");
  XLSX.writeFile(wb, "英語隨堂考題庫範本.xlsx");
});

$("input-excel-upload").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      const wb = XLSX.read(new Uint8Array(evt.target.result), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws);
      let imported = 0;

      rows.forEach((r) => {
        const rawType = String(r["題型"] || "").trim();
        const text = String(r["題目"] || "").trim();
        if (!text) return;

        const isMcq = rawType.includes("選擇");
        state.draftQuestions.push({
          id: generateId("q"),
          type: isMcq ? "mcq" : "fill",
          text,
          options: isMcq
            ? [
                String(r["選項A"] || ""),
                String(r["選項B"] || ""),
                String(r["選項C"] || ""),
                String(r["選項D"] || "")
              ]
            : [],
          answer: String(r["正解"] || "").trim(),
          points: Number(r["配分"] || 10)
        });
        imported++;
      });

      renderQuestionsEditor();
      showToast(`成功匯入 ${imported} 題！`, "success");
    } catch (err) {
      console.error(err);
      showToast("Excel 解析失敗，請確認欄位格式與範本一致", "error");
    } finally {
      e.target.value = "";
    }
  };
  reader.readAsArrayBuffer(file);
});

$("btn-save-exam").addEventListener("click", async () => {
  const title = $("exam-title-input").value.trim();
  const targetClasses = [...document.querySelectorAll(".exam-target-class-chk:checked")].map((c) => c.value);

  if (!title) {
    showToast("請輸入考卷名稱", "error");
    return;
  }
  if (targetClasses.length === 0) {
    showToast("請至少勾選一個派發班級", "error");
    return;
  }
  if (state.draftQuestions.length === 0) {
    showToast("請至少新增一題題目", "error");
    return;
  }

  const editId = $("edit-exam-id").value;
  const examData = {
    title,
    targetClasses,
    questions: state.draftQuestions,
    isOpen: editId ? !!state.examsMap[editId]?.isOpen : false,
    updatedAt: Date.now()
  };

  try {
    if (editId) {
      await update(ref(db, `exams/${editId}`), examData);
      showToast("考卷已更新", "success");
    } else {
      examData.createdAt = Date.now();
      await set(push(ref(db, "exams")), examData);
      showToast("考卷已建立！可在右側列表切換開放作答", "success");
    }
    $("btn-reset-exam-form").click();
  } catch (err) {
    showToast("儲存失敗：" + err.message, "error");
  }
});

function renderTeacherExamsList() {
  const container = $("tea-exams-list");
  const exams = Object.entries(state.examsMap)
    .map(([id, e]) => ({ id, ...e }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  if (exams.length === 0) {
    container.innerHTML = `<div class="empty-state">尚未建立任何考卷</div>`;
    return;
  }

  container.innerHTML = exams
    .map((e) => {
      const qCount = e.questions ? e.questions.length : 0;
      const classesStr = (e.targetClasses || []).join(", ");
      const statusBadge = e.isOpen
        ? `<span class="badge badge-success">開放作答中</span>`
        : `<span class="badge">已關閉</span>`;
      return `
        <div class="list-item-card">
          <div class="flex-between">
            <strong>${escapeHtml(e.title)}</strong>
            ${statusBadge}
          </div>
          <p class="text-sm text-muted mt-xs">班級：${escapeHtml(classesStr)}｜共 ${qCount} 題</p>
          <div class="btn-group mt-sm">
            <button class="btn ${e.isOpen ? "btn-outline" : "btn-primary"} btn-sm" data-toggle-exam="${e.id}">
              ${e.isOpen ? "關閉考試" : "開放作答"}
            </button>
            <button class="btn btn-secondary btn-sm" data-review-exam="${e.id}">檢討模式</button>
            <button class="btn btn-outline btn-sm" data-edit-exam="${e.id}">編輯</button>
            <button class="btn btn-text btn-sm" style="color:var(--danger);" data-del-exam="${e.id}">刪除</button>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-toggle-exam]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.toggleExam;
      const next = !state.examsMap[id].isOpen;
      await update(ref(db, `exams/${id}`), { isOpen: next });
      showToast(next ? "已開放作答" : "已關閉考試", "success");
    });
  });

  container.querySelectorAll("[data-review-exam]").forEach((btn) => {
    btn.addEventListener("click", () => openExamReviewModal(btn.dataset.reviewExam));
  });

  container.querySelectorAll("[data-edit-exam]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.editExam;
      const e = state.examsMap[id];
      $("edit-exam-id").value = id;
      $("exam-title-input").value = e.title;
      document.querySelectorAll(".exam-target-class-chk").forEach((c) => {
        c.checked = (e.targetClasses || []).includes(c.value);
      });
      state.draftQuestions = JSON.parse(JSON.stringify(e.questions || []));
      renderQuestionsEditor();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  container.querySelectorAll("[data-del-exam]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("確定要刪除此考卷嗎？")) return;
      await remove(ref(db, `exams/${btn.dataset.delExam}`));
      showToast("已刪除考卷");
    });
  });
}

// ----- 填充題即時與事後人工批改 -----
function renderTeacherReviewQueue() {
  const pendingItems = [];
  Object.entries(state.submissionsMap).forEach(([subId, sub]) => {
    (sub.answers || []).forEach((ans, qIdx) => {
      if (ans.status === "pending_review") {
        pendingItems.push({ subId, qIdx, sub, ans, key: `${subId}__${qIdx}` });
      }
    });
  });

  $("tea-stat-pending-review").textContent = pendingItems.length;

  if (state.initialReviewLoaded && $("chk-auto-popup-review").checked) {
    const newItem = pendingItems.find((item) => !state.seenReviewKeys.has(item.key));
    if (newItem) openLiveReviewModal(newItem);
  }
  pendingItems.forEach((item) => state.seenReviewKeys.add(item.key));
  state.initialReviewLoaded = true;

  const container = $("tea-review-queue-list");
  if (pendingItems.length === 0) {
    container.innerHTML = `<div class="empty-state">太棒了！目前沒有待複查的填充題。</div>`;
    return;
  }

  container.innerHTML = pendingItems
    .map((item) => `
      <div class="list-item-card">
        <div class="flex-between">
          <div>
            <span class="badge badge-warning">待複查</span>
            <strong>${escapeHtml(item.sub.studentName)}</strong>
            <span class="text-muted text-sm">（${escapeHtml(item.sub.studentClass)} 班 ${escapeHtml(item.sub.studentSeat)} 號）</span>
          </div>
          <span class="text-sm text-muted">${escapeHtml(item.sub.examTitle)}</span>
        </div>
        <p class="mt-xs"><strong>題目：</strong>${escapeHtml(item.ans.questionText)}</p>
        <p class="text-sm">學生作答：<strong style="color:var(--danger);">${escapeHtml(item.ans.studentAnswer)}</strong> ｜ 系統正解：<strong style="color:var(--primary);">${escapeHtml(item.ans.correctAnswer)}</strong>（滿分 ${item.ans.points} 分）</p>
        <div class="btn-group mt-sm">
          <button class="btn btn-primary btn-sm" data-grade="${item.subId}|${item.qIdx}|correct|${item.ans.points}">給滿分 (${item.ans.points})</button>
          <button class="btn btn-secondary btn-sm" data-grade-partial="${item.subId}|${item.qIdx}|${item.ans.points}">給部分分數</button>
          <button class="btn btn-outline btn-sm" data-grade="${item.subId}|${item.qIdx}|wrong|0">維持錯誤 (0)</button>
        </div>
      </div>
    `)
    .join("");

  bindGradeButtons(container);
}

function openLiveReviewModal(item) {
  const body = $("live-review-body");
  body.innerHTML = `
    <p><strong>${escapeHtml(item.sub.studentName)}</strong>（${escapeHtml(item.sub.studentClass)} 班 ${escapeHtml(item.sub.studentSeat)} 號）剛剛交卷：</p>
    <div class="info-pill-box">
      <p><strong>考卷：</strong>${escapeHtml(item.sub.examTitle)}</p>
      <p><strong>題目：</strong>${escapeHtml(item.ans.questionText)}</p>
      <p><strong>學生作答：</strong><span style="color:var(--danger); font-weight:700;">${escapeHtml(item.ans.studentAnswer)}</span></p>
      <p><strong>系統正解：</strong><span style="color:var(--primary); font-weight:700;">${escapeHtml(item.ans.correctAnswer)}</span>（滿分 ${item.ans.points} 分）</p>
    </div>
    <div class="btn-group mt-md" style="justify-content:flex-end;">
      <button class="btn btn-primary btn-sm" data-grade="${item.subId}|${item.qIdx}|correct|${item.ans.points}">給滿分 (${item.ans.points})</button>
      <button class="btn btn-secondary btn-sm" data-grade-partial="${item.subId}|${item.qIdx}|${item.ans.points}">給部分分數</button>
      <button class="btn btn-outline btn-sm" data-grade="${item.subId}|${item.qIdx}|wrong|0">維持錯誤 (0)</button>
    </div>
  `;
  bindGradeButtons(body, true);
  openModal("modal-live-review");
}

function bindGradeButtons(rootEl, closeOnDone = false) {
  rootEl.querySelectorAll("[data-grade]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [subId, qIdx, status, pts] = btn.dataset.grade.split("|");
      await applyManualGrade(subId, Number(qIdx), status, Number(pts));
      if (closeOnDone) closeModal("modal-live-review");
    });
  });

  rootEl.querySelectorAll("[data-grade-partial]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [subId, qIdx, maxPts] = btn.dataset.gradePartial.split("|");
      const val = prompt(`請輸入要給予的分數（0 ~ ${maxPts}）：`, String(Math.floor(Number(maxPts) / 2)));
      if (val === null) return;
      const num = Math.max(0, Math.min(Number(maxPts), Number(val)));
      if (Number.isNaN(num)) return;
      await applyManualGrade(
        subId,
        Number(qIdx),
        num === Number(maxPts) ? "correct" : num === 0 ? "wrong" : "partial",
        num
      );
      if (closeOnDone) closeModal("modal-live-review");
    });
  });
}

async function applyManualGrade(subId, qIdx, newStatus, newPoints) {
  const sub = state.submissionsMap[subId];
  if (!sub || !sub.answers || !sub.answers[qIdx]) return;

  const updatedAnswers = [...sub.answers];
  updatedAnswers[qIdx] = {
    ...updatedAnswers[qIdx],
    status: newStatus,
    earnedPoints: newPoints
  };
  const newTotalEarned = updatedAnswers.reduce((sum, a) => sum + Number(a.earnedPoints || 0), 0);
  const stillPending = updatedAnswers.some((a) => a.status === "pending_review");

  await update(ref(db, `submissions/${subId}`), {
    answers: updatedAnswers,
    earnedPoints: newTotalEarned,
    hasPendingReview: stillPending
  });
  showToast("已更新學生分數！", "success");
}

// ----- 成績統計總覽 -----
$("btn-stats-mode-class").addEventListener("click", () => {
  $("btn-stats-mode-class").className = "btn btn-primary btn-sm";
  $("btn-stats-mode-student").className = "btn btn-outline btn-sm";
  showEl("stats-panel-class");
  hideEl("stats-panel-student");
});

$("btn-stats-mode-student").addEventListener("click", () => {
  $("btn-stats-mode-student").className = "btn btn-primary btn-sm";
  $("btn-stats-mode-class").className = "btn btn-outline btn-sm";
  hideEl("stats-panel-class");
  showEl("stats-panel-student");
});

$("stats-select-class").addEventListener("change", renderClassStats);
$("stats-select-exam").addEventListener("change", renderClassStats);
$("stats-select-student").addEventListener("change", renderSingleStudentStats);

function renderStatsFiltersAndData() {
  const examSel = $("stats-select-exam");
  const prevExam = examSel.value;
  examSel.innerHTML = `<option value="ALL">全部考卷平均</option>`;
  Object.entries(state.examsMap).forEach(([id, e]) => {
    examSel.innerHTML += `<option value="${id}">${escapeHtml(e.title)}</option>`;
  });
  examSel.value = prevExam || "ALL";

  const stuSel = $("stats-select-student");
  const prevStu = stuSel.value;
  const students = Object.values(state.usersMap)
    .filter((u) => u.role === "student" && u.status === "approved")
    .sort((a, b) => a.className.localeCompare(b.className) || Number(a.seat) - Number(b.seat));
  stuSel.innerHTML = students
    .map((s) => `<option value="${s.uid}">${escapeHtml(s.className)} 班 ${escapeHtml(s.seat)} 號 ${escapeHtml(s.name)}</option>`)
    .join("");
  if (prevStu) stuSel.value = prevStu;

  renderClassStats();
  renderSingleStudentStats();
}

function renderClassStats() {
  const cls = $("stats-select-class").value;
  const examId = $("stats-select-exam").value;

  const subs = Object.values(state.submissionsMap).filter(
    (s) => !s.isRetry && (!cls || s.studentClass === cls) && (examId === "ALL" || s.examId === examId)
  );

  const avgPct = subs.length > 0
    ? Math.round(subs.reduce((sum, s) => sum + (s.totalPoints > 0 ? (s.earnedPoints / s.totalPoints) * 100 : 0), 0) / subs.length)
    : 0;
  const maxPct = subs.length > 0
    ? Math.round(Math.max(...subs.map((s) => (s.totalPoints > 0 ? (s.earnedPoints / s.totalPoints) * 100 : 0))))
    : 0;

  $("stats-class-summary").innerHTML = `
    <div class="summary-box"><div class="num">${subs.length}</div><div class="lbl">繳交人次</div></div>
    <div class="summary-box"><div class="num">${avgPct}</div><div class="lbl">平均得分率 (%)</div></div>
    <div class="summary-box"><div class="num">${maxPct}</div><div class="lbl">最高得分率 (%)</div></div>
  `;

  const tbody = $("stats-class-tbody");
  if (subs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">尚無符合條件的作答紀錄</td></tr>`;
    return;
  }

  tbody.innerHTML = subs
    .sort((a, b) => Number(a.studentSeat) - Number(b.studentSeat))
    .map((s) => `
      <tr>
        <td>${escapeHtml(s.studentSeat)}</td>
        <td><strong>${escapeHtml(s.studentName)}</strong></td>
        <td>${escapeHtml(s.examTitle)}</td>
        <td><strong>${s.earnedPoints}</strong> / ${s.totalPoints}</td>
        <td>${s.hasPendingReview ? `<span class="badge badge-warning">待複查</span>` : `<span class="badge badge-success">已完成</span>`}</td>
      </tr>
    `)
    .join("");
}

function renderSingleStudentStats() {
  const uid = $("stats-select-student").value;
  const subs = Object.values(state.submissionsMap)
    .filter((s) => s.studentUid === uid)
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));

  const avgPct = subs.length > 0
    ? Math.round(subs.reduce((sum, s) => sum + (s.totalPoints > 0 ? (s.earnedPoints / s.totalPoints) * 100 : 0), 0) / subs.length)
    : 0;

  $("stats-student-summary").innerHTML = `
    <div class="summary-box"><div class="num">${subs.length}</div><div class="lbl">完成測驗數</div></div>
    <div class="summary-box"><div class="num">${avgPct}%</div><div class="lbl">歷次平均正確率</div></div>
  `;

  const tbody = $("stats-student-tbody");
  if (subs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">該學生尚無作答紀錄</td></tr>`;
    return;
  }

  tbody.innerHTML = subs
    .map((s) => {
      const pct = s.totalPoints > 0 ? Math.round((s.earnedPoints / s.totalPoints) * 100) : 0;
      return `
        <tr>
          <td>${s.isRetry ? `<span class="badge badge-accent">錯題重測</span> ` : ""}<strong>${escapeHtml(s.examTitle)}</strong></td>
          <td>${formatDateTime(s.submittedAt)}</td>
          <td><strong>${s.earnedPoints}</strong> / ${s.totalPoints}</td>
          <td>${pct}%</td>
          <td>${s.hasPendingReview ? `<span class="badge badge-warning">待複查</span>` : `<span class="badge badge-success">已完成</span>`}</td>
        </tr>
      `;
    })
    .join("");
}

// ==================== 教師端：考卷檢討模式 ====================
function openExamReviewModal(examId) {
  const exam = state.examsMap[examId];
  if (!exam) return;

  state.reviewExamId = examId;
  $("review-modal-title").textContent = `檢討模式｜${exam.title}`;

  const classSel = $("review-class-filter");
  const targetClasses = exam.targetClasses || state.classes || [];
  classSel.innerHTML =
    `<option value="ALL">全部派發班級</option>` +
    targetClasses.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)} 班</option>`).join("");
  classSel.value = "ALL";

  $("chk-review-show-stats").checked = true;
  renderExamReviewPaper();
  openModal("modal-exam-review");
}

$("review-class-filter").addEventListener("change", renderExamReviewPaper);

$("chk-review-show-stats").addEventListener("change", () => {
  $("review-pdf-area").classList.toggle("hide-stats", !$("chk-review-show-stats").checked);
});

$("btn-export-review-pdf").addEventListener("click", () => {
  const exam = state.examsMap[state.reviewExamId];
  const title = exam ? exam.title : "考卷檢討";
  const opt = {
    margin: [8, 8, 8, 8],
    filename: `檢討模式_${title}_${Date.now()}.pdf`,
    image: { type: "jpeg", quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true },
    jsPDF: { unit: "mm", format: "a4", orientation: "portrait" }
  };
  html2pdf().set(opt).from($("review-pdf-area")).save();
});

function renderExamReviewPaper() {
  const examId = state.reviewExamId;
  const exam = state.examsMap[examId];
  const paper = $("review-pdf-area");
  if (!exam || !paper) return;

  const selectedClass = $("review-class-filter").value;
  const subs = Object.values(state.submissionsMap).filter(
    (s) =>
      s.examId === examId &&
      !s.isRetry &&
      (selectedClass === "ALL" || s.studentClass === selectedClass)
  );

  const subCount = subs.length;
  const avgPct = subCount > 0
    ? Math.round(
        subs.reduce((sum, s) => sum + (s.totalPoints > 0 ? (s.earnedPoints / s.totalPoints) * 100 : 0), 0) / subCount
      )
    : 0;
  const pendingSubCount = subs.filter((s) => s.hasPendingReview).length;
  const questions = exam.questions || [];
  const totalPts = questions.reduce((sum, q) => sum + Number(q.points || 0), 0);

  const qCardsHtml = questions.map((q, qIdx) => {
    const qPts = Number(q.points || 0);
    const matchedAnswers = subs
      .map((s) => (s.answers || []).find((a, idx) => a.questionId === q.id || idx === qIdx))
      .filter(Boolean);

    const attempts = matchedAnswers.length;
    const correctCount = matchedAnswers.filter((a) => a.status === "correct").length;
    const partialCount = matchedAnswers.filter((a) => a.status === "partial").length;
    const pendingCount = matchedAnswers.filter((a) => a.status === "pending_review").length;
    const rate = attempts > 0 ? Math.round(((correctCount + partialCount * 0.5) / attempts) * 100) : 0;
    const rateBadgeClass = rate >= 80 ? "badge-success" : rate >= 50 ? "badge-warning" : "badge-alert";

    let bodyHtml = "";
    if (q.type === "mcq") {
      const letters = ["A", "B", "C", "D"];
      const counts = { A: 0, B: 0, C: 0, D: 0 };
      let unanswered = 0;

      matchedAnswers.forEach((a) => {
        const ans = String(a.studentAnswer || "").trim().toUpperCase();
        if (counts[ans] !== undefined) counts[ans]++;
        else unanswered++;
      });

      const correctLetter = String(q.answer || "").trim().toUpperCase();
      const optionsHtml = (q.options || []).map((optText, oIdx) => {
        const letter = letters[oIdx] || String.fromCharCode(65 + oIdx);
        const cnt = counts[letter] || 0;
        const pct = attempts > 0 ? Math.round((cnt / attempts) * 100) : 0;
        const isCorrect = letter === correctLetter;
        return `
          <div class="review-option-row ${isCorrect ? "is-answer" : ""}">
            <div class="review-option-bar" style="width:${pct}%;"></div>
            <div class="review-option-text">
              <strong>${letter}.</strong> ${escapeHtml(optText)}
              ${isCorrect ? ` <span class="badge badge-success">正解</span>` : ""}
            </div>
            <div class="review-option-meta">${cnt} 人（${pct}%）</div>
          </div>
        `;
      }).join("");

      bodyHtml = `
        <div class="mt-xs">${optionsHtml}</div>
        ${unanswered > 0 ? `<p class="text-sm text-muted mt-xs">未作答：${unanswered} 人</p>` : ""}
      `;
    } else {
      const freqMap = new Map();
      matchedAnswers.forEach((a) => {
        const raw = String(a.studentAnswer || "(未作答)").trim();
        const key = raw.toLowerCase();
        const prev = freqMap.get(key) || { label: raw, count: 0, isCorrect: false, isPending: false };
        prev.count++;
        if (a.status === "correct") prev.isCorrect = true;
        if (a.status === "pending_review") prev.isPending = true;
        freqMap.set(key, prev);
      });

      const chipsHtml = [...freqMap.values()]
        .sort((a, b) => b.count - a.count)
        .map((item) => {
          const pct = attempts > 0 ? Math.round((item.count / attempts) * 100) : 0;
          const cls = item.isCorrect ? "is-correct" : item.isPending ? "is-pending" : "";
          return `<span class="review-ans-chip ${cls}">${escapeHtml(item.label)}：${item.count} 人（${pct}%）</span>`;
        })
        .join("");

      bodyHtml = `
        <div class="review-fill-box">
          <div>參考正解：<strong style="color:var(--primary);">${escapeHtml(q.answer)}</strong></div>
          <div class="review-fill-stats mt-xs">
            <span class="text-sm text-muted">作答分佈：</span>
            <div class="review-chip-list">${chipsHtml || `<span class="text-sm text-muted">尚無作答</span>`}</div>
          </div>
        </div>
      `;
    }

    return `
      <div class="review-q-card">
        <div class="review-q-top">
          <div>
            <span class="badge badge-accent">${q.type === "mcq" ? "選擇題" : "填充題"}</span>
            <strong style="margin-left:0.35rem;">第 ${qIdx + 1} 題.</strong> ${escapeHtml(q.text)}
            <span class="text-muted text-sm">（${qPts} 分）</span>
          </div>
          <div class="review-q-stats">
            <span class="badge ${rateBadgeClass}">答對率 ${rate}%</span>
            <span class="badge">${correctCount}/${attempts} 全對</span>
            ${pendingCount > 0 ? `<span class="badge badge-warning">${pendingCount} 待複查</span>` : ""}
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;
  }).join("");

  paper.innerHTML = `
    <div class="review-sheet-header">
      <h2 class="serif-title">${escapeHtml(exam.title)} — 檢討講義</h2>
      <p class="text-muted text-sm mt-xs">
        派發班級：${escapeHtml((exam.targetClasses || []).join(", ") || "-")} ｜ 
        檢討範圍：${selectedClass === "ALL" ? "全部班級" : `${escapeHtml(selectedClass)} 班`} ｜ 
        滿分：${totalPts} 分
      </p>
    </div>

    <div class="review-kpi-grid">
      <div class="review-kpi-box"><div class="val">${subCount}</div><div class="lbl">已交卷份數</div></div>
      <div class="review-kpi-box"><div class="val">${avgPct}%</div><div class="lbl">平均得分率</div></div>
      <div class="review-kpi-box"><div class="val">${questions.length}</div><div class="lbl">題目總數</div></div>
      <div class="review-kpi-box"><div class="val">${pendingSubCount}</div><div class="lbl">含待複查考卷</div></div>
    </div>

    ${qCardsHtml || `<div class="empty-state">此考卷尚無題目</div>`}
  `;
  paper.classList.toggle("hide-stats", !$("chk-review-show-stats").checked);
}