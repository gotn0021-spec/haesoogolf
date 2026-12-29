v1.6.13-cloud test apk (versionCode 31)

- 클라우드 판독(cloudv2-bridge)이 기기에서 처음으로 실제 실행되게 수정: V.frameImgs 의 네이티브 절대경로(/data/user/0/...)를 Capacitor.convertFileSrc 로 감싸 Image.src 에 넣음 → low_frames_missing(가짜 fetch 0건) 해결. 실패 사유를 V.cloudError 에 구체 코드로 남김 (low_frames_missing 0/48 img:48(img_load) 등)
- 카드 화면 맨 위에 클라우드 상태 한 줄 추가: 완료 "AI 정밀 분석 완료" / 실패 "기기 간이 분석 (AI 분석 실패: {코드})" + "다시 분석" 버튼 (6개 언어)
- 마무리 스피치 고정문 제거: 클라우드 판독 ok 인 회원은 회원별 closing 원고를 그대로 사용, 없을 때만 기존 고정 격려문
- 질문 4줄 마이크: 마이크를 켜는 순간 그 칸의 이전 글을 지우고 새로 말한 내용만 등록. 실수 탭·무음 취소 대비 직전 값은 보관했다가 인식된 말이 하나도 없을 때만 복원
