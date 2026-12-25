/**
 * StudyHub initial sample data module.
 * Pure ES2022 browser module with zero external dependencies.
 */

export const SAMPLE_VERSION = 1;

/**
 * Format a Date object into local YYYY-MM-DD string.
 * @param {Date} date
 * @returns {string}
 */
function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Return local YYYY-MM-DD date string shifted by deltaDays from today.
 * @param {number} deltaDays
 * @returns {string}
 */
function getRelativeDateString(deltaDays = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + deltaDays);
  return formatLocalDate(d);
}

/**
 * Return ISO timestamp shifted by deltaDays from now.
 * @param {number} deltaDays
 * @returns {string}
 */
function getRelativeIsoTimestamp(deltaDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString();
}

/**
 * Returns a fresh copy of the initial sample dataset for StudyHub.
 * @returns {{
 *   textbooks: Array<object>,
 *   questions: Array<object>,
 *   cards: Array<object>,
 *   studyLogs: Array<object>,
 *   settings: Array<object>
 * }}
 */
export function getSampleData() {
  const today = getRelativeDateString(0);
  const nowIso = getRelativeIsoTimestamp(0);

  const textbooks = [
    {
      id: "tb-kec-01",
      subject: "KEC 전기설비기술기준",
      title: "1장. KEC 접지시스템과 보호도체",
      order: 1,
      content: `# 1장. KEC 접지시스템과 보호도체

## 1. 접지시스템의 분류 (KEC 142)
한국전기설비규정(KEC)에서는 기존의 제1종·제2종·제3종·특별제3종 접지공사 구분을 폐지하고, 국제표준(IEC 60364)에 맞춰 접지시스템을 **계통접지**, **보호접지**, **피뢰시스템 접지**로 구분한다.

> 핵심: 공통접지 또는 통합접지를 적용할 경우, 모든 접지극은 등전위본딩 도체로 상호 접속하여 전위차를 최소화해야 한다.

- **단독접지**: 고압·특고압 설비와 저압 설비의 접지극을 분리하여 시설
- **공통접지**: 고압·특고압 계통과 저압 계통의 접지극을 공유하여 시설
- **통합접지**: 전기설비 접지, 통신설비 접지, 피뢰설비 접지를 하나로 통합

## 2. 저압 계통접지 방식 (TN / TT / IT)
| 계통 방식 | 전원측 접지 | 설비 노출도전부 | 특징 및 주의사항 |
| :--- | :--- | :--- | :--- |
| TN-C | 직접 접지 | PEN 도체 공용 | 보호도체(PE)와 중성선(N) 겸용 |
| TN-S | 직접 접지 | 별도 PE 도체 | 노이즈 저감, 국내 표준 권장 |
| TN-C-S | 직접 접지 | 일부 구간 공용 | 분기점 이후 N과 PE 재결합 금지 |
| TT | 직접 접지 | 독립 접지극 | 누전차단기(RCD) 설치 필수 |
| IT | 비접지/고임피던스 | 독립 접지극 | 1선 지락 시 연속 운전 가능 |

## 3. 보호도체(PE) 최소 단면적 기준
선도체 단면적(S)에 따른 보호도체(구리 기준) 최소 단면적은 다음과 같다.

| 선도체 단면적 S (mm²) | 보호도체 최소 단면적 (mm²) |
| :--- | :--- |
| S ≤ 16 | S |
| 16 < S ≤ 35 | 16 |
| S > 35 | S / 2 |

> 핵심: 선도체와 재질이 다른 보호도체를 사용하는 경우, 도전율 보정계수(k₁ / k₂)를 곱하여 단면적을 산정한다.

- 기계적 보호가 **있는** 별도 포설 보호도체 최소 단면적: **2.5 mm²** (구리)
- 기계적 보호가 **없는** 별도 포설 보호도체 최소 단면적: **4 mm²** (구리)
- 주 보호본딩 도체 최소 단면적: 주 보호도체 단면적의 1/2 이상이며 구리 **6 mm²** 이상 (최대 25 mm² 초과 불필요)`,
      tags: ["KEC", "접지시스템", "보호도체", "TN계통", "등전위본딩"],
      bookmarks: [
        {
          id: "bm-kec-01",
          label: "2. 저압 계통접지 방식 (TN / TT / IT)",
          snippet: "TN-C-S 계통 분기점 이후 N/PE 재결합 금지",
          createdAt: getRelativeIsoTimestamp(-1),
        },
      ],
      highlights: [
        "TN-C-S 계통에서는 분기점 이후 N도체와 PE도체를 다시 결합해서는 안 된다.",
      ],
      notes: "보호도체 최소 단면적 표(16 이하 S, 16~35는 16, 35 초과는 S/2)와 기계적 보호 유무(2.5 / 4 mm²) 암기 필수.",
      images: [],
      readProgress: 70,
      updatedAt: getRelativeIsoTimestamp(-1),
    },
    {
      id: "tb-kec-02",
      subject: "KEC 전기설비기술기준",
      title: "2장. 전선 굵기 및 전압강하 허용기준",
      order: 2,
      content: `# 2장. 전선 굵기 및 전압강하 허용기준

## 1. 저압 옥내배선 전압강하 허용기준 (KEC 232.3.10)
전원 공급 지점(저압 수전 또는 구내 변압기 2차측)에서 부하 말단까지의 전압강하는 부하 종류와 수전 방식에 따라 다르게 제한된다.

> 핵심: 저압 수전은 **조명 3% / 기타 5%**, 고압·특고압 수전(구내 변압기 설치)은 **조명 6% / 기타 8%**가 기본 기준이다.

| 공급 방식 | 조명 설비 | 기타 용도 (동력 등) | 비고 |
| :--- | :--- | :--- | :--- |
| 저압 수전 (일반 배전망) | 3% 이하 | 5% 이하 | 배선 길이 100 m 이하 기준 |
| 고압·특고압 수전 (변압기 시설) | 6% 이하 | 8% 이하 | 구내 변압기 2차측부터 산정 |

- 배선 길이가 **100 m를 초과**하는 경우: 초과 길이 1 m당 **0.005%**씩 허용 전압강하를 가산할 수 있으며, 최대 가산 한도는 **0.5%**이다.

## 2. 단상 및 3상 전압강하 약식 계산식
실무 및 기사 시험에서 자주 사용하는 구리 전선(ρ ≈ 1/56 ≈ 0.0178) 기준 전압강하 공식:

- **단상 2선식**: \`e = (35.6 × L × I) / (1000 × A)\`
- **3상 3선식**: \`e = (30.8 × L × I) / (1000 × A)\`
- **3상 4선식 / 단상 3선식**: \`e = (17.8 × L × I) / (1000 × A)\`

> 핵심: 계수 암기 팁 — 단상 2선 **35.6**, 3상 3선 **30.8**, 3상 4선 **17.8** (\`17.8 × 2 = 35.6\`, \`17.8 × √3 ≈ 30.8\`).

## 3. 절연전선 및 배선 최소 굵기
- 조명 회로 연동선 최소 단면적: **1.5 mm²**
- 동력 및 콘센트 회로 연동선 최소 단면적: **2.5 mm²**
- 제어·신호 회로 연동선 최소 단면적: **0.5 mm²** (일반 신호) / **0.75 mm²** (다심 케이블 외)
- 전선의 허용전류는 주위온도 보정계수 및 다조 포설 저감계수를 반드시 반영하여 과부하 보호장치 정격전류 이상으로 선정한다.`,
      tags: ["KEC", "전압강하", "전선굵기", "허용전류", "옥내배선"],
      bookmarks: [
        {
          id: "bm-kec-02",
          label: "1. 저압 옥내배선 전압강하 허용기준 (KEC 232.3.10)",
          snippet: "저압 수전 조명 3% / 기타 5%, 고압 수전 6% / 8%",
          createdAt: getRelativeIsoTimestamp(-2),
        },
      ],
      highlights: [
        "배선 길이 100 m 초과 시 1 m당 0.005% 가산, 최대 0.5% 한도",
      ],
      notes: "저압 수전 3%/5%, 구내 변압기 6%/8% 구분과 35.6 / 30.8 / 17.8 계수 반복 복습.",
      images: [],
      readProgress: 45,
      updatedAt: getRelativeIsoTimestamp(-2),
    },
    {
      id: "tb-toeic-01",
      subject: "TOEIC 핵심",
      title: "3장. TOEIC Part 5 핵심 문법·어휘 정리",
      order: 3,
      content: `# 3장. TOEIC Part 5 핵심 문법·어휘 정리

## 1. 품사 자리 및 수일치 핵심 패턴
Part 5(30문항)는 문장 구조를 빠르게 파악하여 **문항당 20초 이내**에 해결하는 것이 고득점의 핵심이다.

> 핵심: 전치사구(\`of + N\`, \`in + N\`)와 수식어구를 괄호로 묶어 제거하면 주어와 본동사의 수일치가 즉시 보인다.

- **주어 + 수식어구 + 동사**: \`The revised guidelines for all regional offices (require / requires) ...\` → 복수 주어 \`guidelines\`에 맞춰 **require**
- **A number of + 복수명사 + 복수동사** vs **The number of + 복수명사 + 단수동사**
- **관사 + (부사) + 형용사 + 명사**: 명사 앞 빈칸은 형용사, 형용사 앞 빈칸은 부사

## 2. 빈출 전치사 vs 접속사 구분
| 의미 | 전치사 (+ 명사/동명사) | 접속사 (+ 주어 + 동사) |
| :--- | :--- | :--- |
| ~에도 불구하고 | despite, in spite of | although, even though, though |
| ~때문에 | because of, due to, owing to | because, since, as |
| ~동안 | during, throughout | while |
| ~할 경우에 | in case of | in case, if, provided that |

> 핵심: \`despite of\`는 비문이다. \`despite\` 단독 또는 \`in spite of\`만 정답이 된다.

## 3. 가정법 및 시제·태 빈출 포인트
- **요구·제안·권고 동사 + that + S + (should) + 동사원형**:
  - \`recommend, suggest, request, require, insist, propose\`
  - 예: \`The auditor recommended that the department **submit** the invoice immediately.\`
- **자동사 vs 타동사 혼동 주의**:
  - 자동사(수동태 불가): \`occur, happen, consist of, comply with, respond to\`
  - 타동사(전치사 없이 목적어): \`discuss, attend, address, approach, reach\``,
      tags: ["TOEIC", "Part5", "품사", "전치사", "접속사", "수일치"],
      bookmarks: [
        {
          id: "bm-toeic-01",
          label: "2. 빈출 전치사 vs 접속사 구분",
          snippet: "despite + 명사 / although + 주어+동사",
          createdAt: getRelativeIsoTimestamp(-2),
        },
      ],
      highlights: [
        "요구·제안·권고 동사(recommend, request 등) 뒤 that절은 동사원형을 사용한다.",
      ],
      notes: "전치사/접속사 구분 표와 자동사·타동사 목록을 매일 5분씩 플래시카드로 암기.",
      images: [],
      readProgress: 35,
      updatedAt: nowIso,
    },
  ];

  const questions = [
    {
      id: "q-kec-01",
      subject: "KEC 전기설비기술기준",
      chapterId: "tb-kec-01",
      question:
        "KEC에서 저압 선도체(구리) 단면적이 50 mm²일 때, 동일 재질의 보호도체(PE) 최소 단면적은 얼마인가?",
      choices: ["16 mm²", "25 mm²", "35 mm²", "50 mm²"],
      answerIndex: 1,
      explanation:
        "KEC 142.3.2에 따라 선도체 단면적 S가 35 mm²를 초과하는 경우 동일 재질 보호도체의 최소 단면적은 S/2 이상이어야 한다. 따라서 50 / 2 = 25 mm²이다.",
      tags: ["KEC", "보호도체", "단면적"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-kec-02",
      subject: "KEC 전기설비기술기준",
      chapterId: "tb-kec-01",
      question:
        "KEC 저압 계통접지 방식 중 전원측 한 점을 직접 접지하고, 설비의 노출도전부를 계통 접지극과 독립된 별도의 접지극에 접속하는 방식은?",
      choices: ["TN-S 계통", "TN-C-S 계통", "TT 계통", "IT 계통"],
      answerIndex: 2,
      explanation:
        "TT 계통은 첫 번째 T(전원측 직접 접지)와 두 번째 T(설비 노출도전부를 전원측과 독립된 접지극에 직접 접지)를 의미한다. 지락 전류가 작을 수 있어 누전차단기(RCD) 설치가 필수적이다.",
      tags: ["KEC", "계통접지", "TT계통"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-kec-03",
      subject: "KEC 전기설비기술기준",
      chapterId: "tb-kec-01",
      question:
        "KEC에서 케이블의 일부가 아니며 외함에 수용되지 않고 기계적 보호도 없는 구리 보호도체(PE)의 최소 단면적은?",
      choices: ["1.5 mm²", "2.5 mm²", "4 mm²", "6 mm²"],
      answerIndex: 2,
      explanation:
        "별도로 포설하는 보호도체(구리 기준)는 기계적 보호가 있는 경우 2.5 mm² 이상, 기계적 보호가 없는 경우 4 mm² 이상이어야 한다.",
      tags: ["KEC", "보호도체", "기계적보호"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-kec-04",
      subject: "KEC 전기설비기술기준",
      chapterId: "tb-kec-02",
      question:
        "KEC 232.3.10에 따라 저압 배전망에서 직접 수전하는 경우(배선 길이 100 m 이하), 조명 설비와 기타 용도의 허용 전압강하 기준은?",
      choices: [
        "조명 2%, 기타 4%",
        "조명 3%, 기타 5%",
        "조명 5%, 기타 7%",
        "조명 6%, 기타 8%",
      ],
      answerIndex: 1,
      explanation:
        "저압 수전의 경우 조명 설비는 3% 이하, 기타 용도는 5% 이하이다. 구내 변압기(고압·특고압 수전)에서 공급하는 경우에는 조명 6%, 기타 8% 이하를 적용한다.",
      tags: ["KEC", "전압강하", "저압수전"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-kec-05",
      subject: "KEC 전기설비기술기준",
      chapterId: "tb-kec-02",
      question:
        "저압 옥내배선의 길이가 160 m일 때, KEC 규정에 따라 기본 허용 전압강하에 가산할 수 있는 전압강하 값은 얼마인가?",
      choices: ["0.2%", "0.3%", "0.5%", "0.6%"],
      answerIndex: 1,
      explanation:
        "배선 길이가 100 m를 초과하는 경우 초과 길이 1 m당 0.005%씩 가산할 수 있으며 최대 0.5%를 초과할 수 없다. 초과 길이는 60 m이므로 60 × 0.005% = 0.3%이다.",
      tags: ["KEC", "전압강하", "가산기준"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-kec-06",
      subject: "KEC 전기설비기술기준",
      chapterId: "tb-kec-02",
      question:
        "3상 3선식 구리 배선에서 선로 길이 L = 50 m, 부하 전류 I = 20 A, 전선 단면적 A = 10 mm²일 때 약식 전압강하는 약 몇 V인가?",
      choices: ["1.78 V", "3.08 V", "3.56 V", "6.16 V"],
      answerIndex: 1,
      explanation:
        "3상 3선식 약식 전압강하 공식은 e = (30.8 × L × I) / (1000 × A)이다. 대입하면 (30.8 × 50 × 20) / (1000 × 10) = 30800 / 10000 = 3.08 V이다.",
      tags: ["KEC", "전압강하", "계산문제"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-toeic-01",
      subject: "TOEIC 핵심",
      chapterId: "tb-toeic-01",
      question:
        "_______ the heavy snowfall in the northern region, all express trains operated on schedule.",
      choices: ["Although", "Despite", "Even though", "Because"],
      answerIndex: 1,
      explanation:
        "빈칸 뒤에 주어·동사 없이 명사구(the heavy snowfall in the northern region)만 왔으므로 전치사가 필요하다. 양보의 의미를 갖는 전치사 Despite가 정답이다.",
      tags: ["TOEIC", "전치사", "접속사"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-toeic-02",
      subject: "TOEIC 핵심",
      chapterId: "tb-toeic-01",
      question:
        "The safety committee strongly recommended that every technician _______ the updated inspection checklist before entering the plant.",
      choices: ["reviews", "reviewed", "review", "reviewing"],
      answerIndex: 2,
      explanation:
        "권고·제안 동사 recommend 뒤의 that절에는 당위성의 의미로 (should) + 동사원형을 사용한다. 따라서 단수 주어 every technician 뒤에도 동사원형 review가 온다.",
      tags: ["TOEIC", "가정법", "당위성"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-toeic-03",
      subject: "TOEIC 핵심",
      chapterId: "tb-toeic-01",
      question:
        "A number of software upgrades _______ scheduled to be deployed across the company network next Monday.",
      choices: ["is", "are", "was", "has been"],
      answerIndex: 1,
      explanation:
        "'A number of + 복수명사'는 '많은 ~'이라는 뜻으로 복수 취급하며, 문맥상 next Monday(미래 예정)이므로 복수 현재동사 are가 정답이다.",
      tags: ["TOEIC", "수일치", "문법"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
    {
      id: "q-toeic-04",
      subject: "TOEIC 핵심",
      chapterId: "tb-toeic-01",
      question:
        "All contractors must strictly comply _______ the municipal electrical safety regulations at the construction site.",
      choices: ["to", "with", "for", "at"],
      answerIndex: 1,
      explanation:
        "comply는 '~을 준수하다'라는 의미의 자동사로 전치사 with와 함께 쓰인다(comply with = adhere to = abide by).",
      tags: ["TOEIC", "어휘", "자동사", "전치사"],
      attempts: 0,
      wrongCount: 0,
      lastResult: null,
      lastAttemptAt: null,
      bookmarked: false,
    },
  ];

  const cards = [
    {
      id: "card-kec-01",
      deck: "KEC 핵심 수치",
      front: "선도체 단면적 S > 35 mm² 일 때 동일 재질 보호도체(PE) 최소 단면적은?",
      back: "S / 2 (mm²)",
      hint: "16 이하 S, 16~35는 16, 35 초과는 절반",
      sourceType: "manual",
      sourceId: null,
      tags: ["KEC", "보호도체"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-4),
    },
    {
      id: "card-kec-02",
      deck: "KEC 핵심 수치",
      front: "별도 포설 구리 보호도체(PE)의 최소 단면적 (기계적 보호 유 / 무)?",
      back: "기계적 보호 있음: 2.5 mm² / 기계적 보호 없음: 4 mm²",
      hint: "보호가 없으면 더 굵게(4 mm²)",
      sourceType: "manual",
      sourceId: null,
      tags: ["KEC", "보호도체"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-4),
    },
    {
      id: "card-kec-03",
      deck: "KEC 핵심 수치",
      front: "저압 수전 시 옥내배선 허용 전압강하 (조명 / 기타)?",
      back: "조명 3% 이하 / 기타 용도 5% 이하",
      hint: "구내 변압기 수전(6% / 8%)과 구분",
      sourceType: "manual",
      sourceId: null,
      tags: ["KEC", "전압강하"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-3),
    },
    {
      id: "card-kec-04",
      deck: "KEC 핵심 수치",
      front: "고압·특고압 수전(구내 변압기 시설) 시 허용 전압강하 (조명 / 기타)?",
      back: "조명 6% 이하 / 기타 용도 8% 이하",
      hint: "저압 수전보다 각각 +3% 여유",
      sourceType: "manual",
      sourceId: null,
      tags: ["KEC", "전압강하"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-3),
    },
    {
      id: "card-kec-05",
      deck: "KEC 핵심 수치",
      front: "배선 길이 100 m 초과 시 허용 전압강하 가산 기준 및 최대 한도는?",
      back: "초과 1 m당 0.005% 가산, 최대 0.5% 한도",
      hint: "100 m 더 길어지면 0.5% 도달",
      sourceType: "manual",
      sourceId: null,
      tags: ["KEC", "전압강하"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-2),
    },
    {
      id: "card-kec-06",
      deck: "KEC 핵심 수치",
      front: "전압강하 약식 계산 계수 (단상 2선 / 3상 3선 / 3상 4선)?",
      back: "단상 2선: 35.6 / 3상 3선: 30.8 / 3상 4선: 17.8",
      hint: "17.8을 기준으로 ×2, ×√3",
      sourceType: "manual",
      sourceId: null,
      tags: ["KEC", "전압강하", "공식"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-2),
    },
    {
      id: "card-toeic-01",
      deck: "TOEIC 필수 어휘",
      front: "comply with",
      back: "(규정·규칙 등을) 준수하다, 따르다 (= adhere to, abide by)",
      hint: "전치사 with 필수 결합",
      sourceType: "manual",
      sourceId: null,
      tags: ["TOEIC", "어휘", "숙어"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-4),
    },
    {
      id: "card-toeic-02",
      deck: "TOEIC 필수 어휘",
      front: "mandatory",
      back: "의무적인, 필수적인 (= obligatory, compulsory)",
      hint: "반의어: optional",
      sourceType: "manual",
      sourceId: null,
      tags: ["TOEIC", "어휘", "형용사"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-3),
    },
    {
      id: "card-toeic-03",
      deck: "TOEIC 필수 어휘",
      front: "notwithstanding",
      back: "~에도 불구하고 (전치사/부사, = despite, in spite of)",
      hint: "고급 양보 전치사",
      sourceType: "manual",
      sourceId: null,
      tags: ["TOEIC", "어휘", "전치사"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-3),
    },
    {
      id: "card-toeic-04",
      deck: "TOEIC 필수 어휘",
      front: "allocate",
      back: "(자원·예산 등을) 할당하다, 배분하다 (allocate A to B)",
      hint: "명사형: allocation",
      sourceType: "manual",
      sourceId: null,
      tags: ["TOEIC", "어휘", "동사"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-2),
    },
    {
      id: "card-toeic-05",
      deck: "TOEIC 필수 어휘",
      front: "reimburse",
      back: "(비용을) 변제하다, 환급하다 (reimburse A for B)",
      hint: "출장비 정산 문맥 빈출",
      sourceType: "manual",
      sourceId: null,
      tags: ["TOEIC", "어휘", "동사"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-1),
    },
    {
      id: "card-toeic-06",
      deck: "TOEIC 필수 어휘",
      front: "tentative",
      back: "임시의, 잠정적인 (예: tentative schedule)",
      hint: "확정 전 일정에 자주 사용",
      sourceType: "manual",
      sourceId: null,
      tags: ["TOEIC", "어휘", "형용사"],
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: getRelativeIsoTimestamp(-1),
    },
  ];

  const studyLogs = [
    {
      id: `log-${getRelativeDateString(-4)}-srs`,
      date: getRelativeDateString(-4),
      type: "srs",
      subject: "KEC 핵심 수치",
      count: 14,
      correctCount: 11,
      durationSec: 1200,
      createdAt: getRelativeIsoTimestamp(-4),
    },
    {
      id: `log-${getRelativeDateString(-3)}-cbt`,
      date: getRelativeDateString(-3),
      type: "cbt",
      subject: "KEC 전기설비기술기준",
      count: 10,
      correctCount: 8,
      durationSec: 1800,
      createdAt: getRelativeIsoTimestamp(-3),
    },
    {
      id: `log-${getRelativeDateString(-2)}-srs`,
      date: getRelativeDateString(-2),
      type: "srs",
      subject: "TOEIC 필수 어휘",
      count: 16,
      correctCount: 13,
      durationSec: 1500,
      createdAt: getRelativeIsoTimestamp(-2),
    },
    {
      id: `log-${getRelativeDateString(-1)}-cbt`,
      date: getRelativeDateString(-1),
      type: "cbt",
      subject: "TOEIC 핵심",
      count: 10,
      correctCount: 9,
      durationSec: 1400,
      createdAt: getRelativeIsoTimestamp(-1),
    },
    {
      id: `log-${today}-srs`,
      date: today,
      type: "srs",
      subject: "KEC 핵심 수치",
      count: 10,
      correctCount: 8,
      durationSec: 900,
      createdAt: nowIso,
    },
  ];

  const settings = [
    {
      key: "prefs",
      dailyCardGoal: 20,
      dailyCbtGoal: 10,
      theme: "dark",
      examMinutes: 20,
    },
  ];

  return {
    textbooks,
    questions,
    cards,
    studyLogs,
    settings,
  };
}
