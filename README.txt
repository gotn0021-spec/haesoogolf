v1.6.16-cloud test apk (versionCode 34)
- (실기기 「high_frames_9/11 cap:2」 원인) v1.6.15 실기기에서 서버 연결은 됐지만(21:03 cut·refine ok), 21:03:53~54 두 방향이 겹쳐 돌면서 low 48장 중 20·34장만 실렸고(띄엄띄엄한 프레임 번호), 그 얇은 클립에서 cut 이 컷 2개를 missing(frame:-1)으로 돌려주자 예전 코드는 그 컷을 버리고 11장이 안 된다며 judge(1분 스피치)를 부르지 않고 멈췄습니다.
- (수정 ①) high 11컷: captureAt(재시도·t±0.03/0.06초 오프셋·0..duration-0.05 클램프·직렬화) → 그래도 안 되면 기기 컷(V.cuts) 시각으로 한 번 더 → 그래도 안 되면 이미 떠 둔 low 프레임 중 가장 가까운 그림으로 대체. 8장 이상이면 대체·누락 컷 번호와 이유를 남기고 judge 로 갑니다(실제로는 거의 항상 11/11).
- (수정 ②) low 48장: frameImgs 로 실패한 칸만 captureAt 으로 채워 48/48 · 번호 0..47 연속으로 다시 매김(clip.n=48).
- (수정 ③) captureAt: 숨은 <video> 를 한 번에 하나만 seek 하도록 줄 세우고, seeked 타임아웃이면 이전 프레임을 그리지 않고 다음 오프셋으로 재시도. runForView 도 한 번에 한 방향만(자동 분석 + 「다시 분석」 + 다른 방향이 겹치지 않게).
- (수정 ④) refine(05·11): 라벨 연속 번호화 · 실제 프레임 시각으로 tRef · 실패 칸은 로그.
- (진단) high frames 11/11 cap_ok:9 sub:2(5,11) · 컷별 「high 05 device 대체 — cut frame -1 missing(-1) …」 · 「high 08 low 대체 — cap FAIL(seek_timeout) sub low i23@2.83s」 · low fill via captureAt missing N/48 등이 진단 패널에 남습니다.
- v1.6.15 의 진단 줄·진단 버튼·연결 테스트·v2.7 프롬프트·quotesMemo 완화·history 는 그대로.
