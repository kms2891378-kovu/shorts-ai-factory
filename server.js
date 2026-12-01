import express from "express";
import multer from "multer";
import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
app.use(express.static(path.join(__dirname, "public")));
app.use("/outputs", express.static(path.join(__dirname, "public", "outputs")));

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args);
    let stderr = "";
    child.stderr.on("data", d => stderr += d.toString());
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(stderr.slice(-2500) || `${command} failed (${code})`)));
  });
}
function srtTime(seconds) {
  const ms = Math.max(0, Math.floor(seconds * 1000));
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor(ms / 60000) % 60).padStart(2, "0");
  const s = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  const milli = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${s},${milli}`;
}
function makeSrt(lines, duration) {
  const usable = lines.filter(Boolean).slice(0, 12);
  const span = duration / Math.max(1, usable.length);
  return usable.map((line, i) =>
    `${i + 1}\n${srtTime(i * span)} --> ${srtTime((i + 1) * span)}\n${line}\n`
  ).join("\n");
}
function cleanLine(s) {
  return String(s || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 90);
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
    ffmpegConfigured: true,
    videoMode: "AI-generated product scene + animated still-image edit"
  });
});

app.post("/api/create-video", upload.single("productImage"), async (req, res) => {
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), "shorts-factory-"));
  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(400).json({ error: "서버에 OPENAI_API_KEY가 설정되지 않았습니다. 배포 서비스의 Secrets/Environment Variables에 등록해 주세요." });
    }
    if (!req.file) return res.status(400).json({ error: "상품 사진을 선택해 주세요." });

    const productName = cleanLine(req.body.productName);
    const productInfo = cleanLine(req.body.productInfo || "상품의 장점과 실제 사용 상황을 자연스럽게 소개");
    if (!productName) return res.status(400).json({ error: "상품명을 입력해 주세요." });

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const scriptResult = await openai.chat.completions.create({
      model: process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "너는 한국어 유튜브 쇼츠 광고 대본 작가다. 과장된 효능이나 검증되지 않은 사실을 만들지 말고, 35~45초 분량의 자연스럽고 몰입감 있는 대본을 작성한다. JSON만 출력한다." },
        { role: "user", content: `상품명: ${productName}\n상품 정보: ${productInfo}\n반드시 다음 JSON 형식: {"title":"짧은 제목","narration":"전체 내레이션","captions":["짧은 자막1","짧은 자막2",...],"image_prompt":"세로형 9:16 현실적인 라이프스타일 제품 광고 장면 설명. 첨부된 실제 상품의 형태, 색상, 로고, 구성은 최대한 유지하고 배경과 사용 환경만 자연스럽게 연출. 이미지 안에 글자나 워터마크 금지."}` }
      ]
    });
    const script = JSON.parse(scriptResult.choices?.[0]?.message?.content || "{}");
    if (!script.narration || !script.image_prompt) throw new Error("AI 대본 응답을 해석하지 못했습니다.");

    const productPath = path.join(jobDir, "product-image");
    fs.writeFileSync(productPath, req.file.buffer);

    const imageResult = await openai.images.edit({
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
      image: fs.createReadStream(productPath),
      prompt: script.image_prompt,
      size: "1024x1536"
    });
    const b64 = imageResult.data?.[0]?.b64_json;
    if (!b64) throw new Error("AI 이미지 생성 결과가 비어 있습니다. 이미지 API 권한과 결제를 확인해 주세요.");
    const scenePath = path.join(jobDir, "scene.png");
    fs.writeFileSync(scenePath, Buffer.from(b64, "base64"));

    const speech = await openai.audio.speech.create({
      model: process.env.OPENAI_TTS_MODEL || "tts-1-hd",
      voice: process.env.OPENAI_TTS_VOICE || "alloy",
      input: script.narration,
      response_format: "mp3"
    });
    const audioPath = path.join(jobDir, "voice.mp3");
    fs.writeFileSync(audioPath, Buffer.from(await speech.arrayBuffer()));

    const probe = await new Promise((resolve, reject) => {
      const p = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", audioPath]);
      let out = "";
      p.stdout.on("data", d => out += d.toString());
      p.on("error", reject);
      p.on("close", c => c === 0 ? resolve(parseFloat(out.trim())) : reject(new Error("ffprobe 실행 실패")));
    });
    const duration = Math.max(8, Math.min(60, Number(probe) || 35));
    const captions = (Array.isArray(script.captions) ? script.captions : [script.narration])
      .map(cleanLine).filter(Boolean);
    const srtPath = path.join(jobDir, "captions.srt");
    fs.writeFileSync(srtPath, makeSrt(captions, duration), "utf8");

    const id = crypto.randomUUID();
    const outputPath = path.join(__dirname, "public", "outputs", `${id}.mp4`);
    const vf = `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.0007,1.12)':d=1:s=1080x1920:fps=30,subtitles=${srtPath}:force_style='FontName=Arial,FontSize=22,PrimaryColour=&H00FFFFFF,OutlineColour=&H00101010,BorderStyle=1,Outline=3,Shadow=1,Alignment=2,MarginV=170'`;
    await run("ffmpeg", [
      "-y", "-loop", "1", "-i", scenePath, "-i", audioPath,
      "-vf", vf, "-t", String(duration), "-r", "30",
      "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "192k", "-shortest", outputPath
    ]);

    res.json({
      ok: true,
      title: script.title || productName,
      narration: script.narration,
      captions,
      videoUrl: `/outputs/${id}.mp4`,
      note: "현재 엔진은 AI 상품 장면 1장을 생성한 뒤 움직임·음성·자막을 합성합니다. 실제 AI 동영상 클립 생성은 별도 영상 모델 연결 단계입니다."
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || "영상 제작 중 오류가 발생했습니다." });
  } finally {
    // Keep only the final MP4 in public/outputs.
    fs.rmSync(jobDir, { recursive: true, force: true });
  }
});

app.listen(PORT, () => console.log(`SHORTS AI FACTORY listening on ${PORT}`));
