# SHORTS AI FACTORY

## 현재 구현된 기능
- 상품명/상품 설명 입력
- 상품 원본 사진 업로드
- OpenAI로 한국어 쇼츠 대본과 자막 문구 생성
- 상품 사진을 참고한 AI 세로형 장면 이미지 생성
- OpenAI TTS 한국어 음성 생성
- FFmpeg로 1080x1920 MP4, 줌 움직임, 자막 합성
- 완성 MP4 다운로드

## 아직 구현되지 않은 기능
현재 버전은 AI가 생성한 정지 장면 1장에 카메라 움직임을 적용합니다.
실제 AI 동영상 클립 생성(인물/제품 동작이 프레임마다 생성되는 기능)은 영상 생성 제공업체와 모델을 선택한 뒤 별도 연결해야 합니다. 이를 완료한 것처럼 표시하지 않습니다.

## 필요한 것
- Node.js 20 이상
- FFmpeg 및 ffprobe 설치
- OpenAI API 키 (텍스트, 이미지, 음성 API 사용료 발생 가능)

## 실행
```bash
npm install
cp .env.example .env
# .env 파일에 OPENAI_API_KEY 입력
npm start
```
브라우저에서 `http://localhost:3000` 접속.

## 배포 환경 변수
배포 서비스의 Secrets / Environment Variables에 `OPENAI_API_KEY`를 등록하세요.
키를 GitHub 코드, README, 공개 이슈에 올리지 마세요.

## 주의
무료 GitHub 저장소는 소스코드 보관용입니다. GitHub 자체가 영상 제작 서버나 AI API 사용료를 제공하지 않습니다.
