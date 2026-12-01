# SHORTS AI FACTORY v2

## 포함 기능
- 한국어 쇼츠 대본 생성 (GPT-4o mini)
- 주제 기반 세로형 AI 이미지 생성 (gpt-image-1)
- 한국어 음성 생성 (tts-1-hd)
- 자막 및 9:16 MP4 자동 합성 (FFmpeg)

## 중요 제한
이 버전은 AI가 만든 정지 이미지에 줌/패닝 효과를 주는 방식입니다. 실제 생성형 동영상 모델로 움직이는 장면을 생성하는 기능은 포함하지 않습니다. 제품의 실제 외형을 정확히 재현하려면 상품 사진을 입력받아 이미지 편집 모델에 전달하는 별도 기능이 필요합니다.

## Render 배포
1. GitHub 저장소에 프로젝트 파일 전체를 올립니다.
2. Render에서 New > Blueprint를 선택해 저장소를 연결하면 `render.yaml` 설정을 읽습니다.
3. Render가 `OPENAI_API_KEY` 값을 입력하라고 요청하면 본인의 OpenAI API 키를 Render 화면에만 입력합니다. 채팅이나 GitHub에 올리지 않습니다.
4. Render의 배포 로그에서 성공 여부를 확인합니다.
5. 서비스 URL을 아이폰 Safari에서 열고 공유 > 홈 화면에 추가합니다.

## 비용
GitHub 저장소는 무료로 사용할 수 있지만, Render 호스팅 조건은 요금제에 따라 달라질 수 있습니다. OpenAI API 사용료는 ChatGPT 구독과 별도입니다. 무료 호스팅이 항상 켜져 있거나 영상 생성 비용까지 무료라는 뜻은 아닙니다.

## 보안
- `.env` 파일과 API 키를 GitHub에 올리지 마세요.
- API 키는 Render의 Environment 설정에만 저장하세요.
- 사용량 한도와 결제 설정을 확인한 뒤 API를 사용하세요.

## 로컬 실행
Node.js 20 이상과 FFmpeg가 필요합니다.
`npm install`
`OPENAI_API_KEY=... npm start`
