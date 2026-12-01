import express from "express";
import OpenAI from "openai";
import { v4 as uuid } from "uuid";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 10000;
const OUT = path.join(__dirname, "outputs");

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/outputs", express.static(OUT));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "SHORTS AI FACTORY", version: "2.0.0" });
});

function getClient() {
  if (!process.env.OPENAI_API_KEY) {
    const err = new Error("서버에 OPENAI_API_KEY 환경변수가 설정되지 않았습니다.");
    err.status = 503;
    throw err;
  }
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

function srtTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  const milli = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${s},${milli}`;
}

app.post("/api/create", async (req, res) => {
  const title = String(req.body?.product || "").trim().slice(0, 100);
  const style = String(req.body?.style || "현실적인 제품 사용 후기").slice(0, 80);
  if (!title) return res.status(400).json({ error: "상품명 또는 주제를 입력해 주세요." });

  const id = uuid();
  const workDir = path.join(OUT, id);
  await fs.mkdir(workDir, { recursive: true });

  try {
    const openai = getClient();

    const scriptResponse = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "당신은 한국어 유튜브 쇼츠 광고 대본 작가입니다. 과장된 효능이나 검증되지 않은 사실을 만들지 마세요. 25~35초 분량. JSON으로 title, narration, captions 배열을 반환하세요. captions는 짧은 한국어 자막 문장 5~8개입니다." },
        { role: "user", content: `상품/주제: ${title}\n영상 분위기: ${style}\n구매를 강요하지 않는 자연스러운 쇼츠 대본을 작성하세요.` }
      ]
    });

    const raw = scriptResponse.choices?.[0]?.message?.content || "{}";
    const script = JSON.parse(raw);
    if (!script.narration) throw new Error("대본 생성 결과가 비어 있습니다.");

    const imageResult = await openai.images.generate({
      model: "gpt-image-1",
      prompt: `세로형 9:16의 현실적인 상업 사진. 주제는 "${title}". ${style}. 자연스러운 한국 라이프스타일 광고 사진, 고품질 조명, 실제 촬영 같은 질감. 이미지 안에 글자나 로고를 넣지 마세요.`,
      size: "1024x1536"
    });
    const b64 = imageResult.data?.[0]?.b64_json;
    if (!b64) throw new Error("이미지 생성 결과를 받지 못했습니다.");
    const imagePath = path.join(workDir, "scene.png");
    await fs.writeFile(imagePath, Buffer.from(b64, "base64"));

    const speech = await openai.audio.speech.create({
      model: "tts-1-hd",
      voice: "nova",
      input: script.narration,
      response_format: "mp3"
    });
    const audioPath = path.join(workDir, "voice.mp3");
    await fs.writeFile(audioPath, Buffer.from(await speech.arrayBuffer()));

    const captionLines = Array.isArray(script.captions) && script.captions.length
      ? script.captions : [script.narration];
    const audioProbe = await execFileAsync("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", audioPath
    ]);
    const duration = Math.max(8, Number(audioProbe.stdout.trim()) || 25);
    const segment = duration / captionLines.length;
    const srt = captionLines.map((line, i) =>
      `${i + 1}\n${srtTime(i * segment)} --> ${srtTime(Math.min(duration, (i + 1) * segment))}\n${String(line).replace(/[\\r\\n]+/g, " ")}\n`
    ).join("\n");
    const srtPath = path.join(workDir, "captions.srt");
    await fs.writeFile(srtPath, srt, "utf8");

    const videoPath = path.join(workDir, "shorts.mp4");
    const subtitleFilter = `subtitles=${srtPath}:force_style='FontName=Noto Sans CJK KR,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=150'`;
    await execFileAsync("ffmpeg", [
      "-y", "-loop", "1", "-i", imagePath, "-i", audioPath,
      "-vf", `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.0007,1.12)':d=1:s=1080x1920:fps=30,${subtitleFilter},format=yuv420p`,
      "-t", String(duration), "-r", "30", "-c:v", "libx264", "-preset", "veryfast",
      "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", videoPath
    ], { maxBuffer: 10 * 1024 * 1024 });

    res.json({
      ok: true,
      title: script.title || title,
      narration: script.narration,
      captions: captionLines,
      videoUrl: `/outputs/${id}/shorts.mp4`,
      note: "현재 버전은 AI 생성 이미지에 움직임 효과를 적용하는 방식이며, 실제 생성형 동영상 클립은 포함하지 않습니다."
    });
  } catch (error) {
    console.error("CREATE_ERROR", error);
    const status = error.status || 500;
    res.status(status).json({
      error: status === 503 ? error.message : `제작 중 오류가 발생했습니다: ${error.message}`
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`SHORTS AI FACTORY listening on ${PORT}`);
});