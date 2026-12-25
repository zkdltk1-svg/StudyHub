# StudyHub — 오프라인 통합 학습 허브 PWA

교재 뷰어(`CertTheoryViewer` 계열), 기출 CBT·오답노트(`CBT-Study` 계열), SM-2 망각곡선 암기카드(`VocaMaster` 계열)를 하나로 통합한 **무설치·오프라인 우선(IndexedDB + Service Worker) PWA**입니다.

## 주요 기능
- **학습 대시보드**: 연속 학습일(Streak), 오늘의 SRS 복습 수, 오답노트 수, 교재 평균 진도율, 최근 7일 학습량 차트, 과목별 정답률
- **오프라인 교재 뷰어**: 마크다운·표·콜아웃 렌더링, 스캔 페이지 이미지 로컬 첨부, 북마크·메모·진도율 관리, 본문에서 원클릭 SRS 카드 생성
- **기출 CBT · 오답노트**: 과목/오답/북마크/미풀이 필터, 모의고사 타이머, 즉시 채점·해설, 오답 문항 원클릭 SRS 카드 변환
- **SM-2 망각곡선 암기카드**: 덱별 복습 큐, 4단계 난이도 평가(`Again / Hard / Good / Easy`), 키보드 단축키(`Space`, `1~4`)
- **JSON 백업 및 복원**: FNV-1a 체크섬 무결성 검증, 병합(`Merge`) 및 전체 덮어쓰기(`Replace`) 복원 지원

## 실행 방법 (Windows / 로컬)
Node.js 빌드 도구 없이 Python 3 표준 라이브러리만으로 즉시 실행됩니다.

```powershell
# 방법 1: 원클릭 실행
.\Start-StudyHub.cmd

# 방법 2: 직접 실행
python serve.py --host 127.0.0.1 --port 8765 --open
```

또는 GitHub Pages(`.nojekyll` 포함)에 정적 배포하여 모바일/PC에서 PWA로 설치해 오프라인 사용할 수 있습니다.

## 스캔 교재 폴더 일괄 등록 (대용량 이미지 제로카피)
로컬 스캔 이미지 폴더(JPG/PNG/WebP 등 수백~수천 장)를 복사 없이 StudyHub에 등록해 1면/2면 펼침·확대/축소·페이지 점프·북마크·메모·SRS 카드 생성을 바로 사용할 수 있습니다.

```powershell
python tools\import_scan_book.py "C:\경로\스캔교재폴더" --title "공학수학" --pages-per-chapter 50
```
- 등록 정보는 `.gitignore` 처리된 `local_books.json`에만 저장되므로 개인 스캔 파일이 GitHub에 업로드되지 않습니다.
- `Start-StudyHub.cmd` 또는 `python serve.py --open` 실행 시 `📚 교재 뷰어` 탭에 자동 표시됩니다.

## 테스트 실행
```powershell
python -m unittest discover -s tests -v
```
