import express from 'express';
import OpenAI from 'openai';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile), root=path.dirname(fileURLToPath(import.meta.url)), out=path.join(root,'outputs');
const app=express(), jobs=new Map(); let busy=false;
app.use(express.json({limit:'32kb'}));
app.get('/api/health',(_,r)=>r.json({ok:true,version:'3.0.0'}));
app.use((q,r,n)=>{const secret=process.env.APP_PASSWORD;if(!secret)return r.status(503).send('APP_PASSWORD 설정 필요');const a=Buffer.from(q.headers.authorization||''), b=Buffer.from('Basic '+Buffer.from('admin:'+secret).toString('base64'));if(a.length!==b.length||!timingSafeEqual(a,b)){r.set('WWW-Authenticate','Basic realm="Shorts Factory"');return r.status(401).send('로그인 필요');}n();});
app.use(express.static(path.join(root,'public')));app.use('/outputs',express.static(out));
function client(){if(!process.env.OPENAI_API_KEY)throw Error('OPENAI_API_KEY 설정 필요');return new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:120000,maxRetries:1});}
function error(e){
  if(!process.env.OPENAI_API_KEY)return 'OPENAI_API_KEY 설정 누락';
  if(e.status===401)return 'API 키 인증 실패';
  if(e.status===429)return 'API 사용량 또는 결제 한도 확인 필요';
  return [e.name,e.status,e.code,e.cause?.code,e.cause?.cause?.code].filter(Boolean).join(' / ')+' / '+(e.name==='Error'?'SDK 초기화 또는 내부 오류':'API 요청 실패');
}
async function json(prompt,input){
  const x=await client().chat.completions.create({
    model:'gpt-4o-mini',
    response_format:{type:'json_object'},
    messages:[
      {role:'system',content:prompt+' 반드시 JSON 형식으로 응답하세요.'},
      {role:'user',content:JSON.stringify(input)}
    ]
  });
  return JSON.parse(x.choices[0].message.content);
}
app.get('/api/check',async(_,r)=>{try{await client().models.retrieve('gpt-4o-mini');r.json({ok:true});}catch(e){r.status(502).json({error:error(e)});}});
app.post('/api/recommend',async(q,r)=>{try{const d=await json('한국 쇼츠용 상품 아이디어 5개를 items 배열로 반환. 각 항목 name, reason, hook. 실제 판매량, 가격, 인기 순위, 재고를 확인했다고 주장하지 말 것.',String(q.body.category||'생활용품').slice(0,80));r.json(d);}catch(e){r.status(502).json({error:error(e)});}});
function stamp(s){let m=Math.round(s*1000);return new Date(m).toISOString().slice(11,23).replace('.',',');}
async function produce(id,input){const j=jobs.get(id), dir=path.join(out,id);try{await fs.mkdir(dir,{recursive:true});j.stage='대본 생성';const d=await json('한국어 쇼츠 작가. JSON title, description, hashtags 배열, scenes 배열 정확히 3개. 각 scene은 narration (한국어 2문장 이내, 40~65자), image (영어 이미지 설명). 직접 사용한 척하거나 검증되지 않은 효능, 가격, 할인 주장 금지. 제품 이미지가 아닌 경우 예시 이미지로 표시하도록 description에 안내. 전체 25~35초 목표.',input);if(!Array.isArray(d.scenes)||d.scenes.length!==3||d.scenes.some(s=>typeof s.narration!=='string'||!s.narration.trim()||s.narration.length>180))throw Error('Invalid script');const c=client();for(let i=0;i<3;i++){const s=d.scenes[i];j.stage=`장면 ${i+1}/3 이미지 생성`;const img=await c.images.generate({model:'gpt-image-1',size:'1024x1536',quality:'low',prompt:`Illustrative vertical commercial photo, no text or logos. ${input.product}. ${s.image}`});await fs.writeFile(path.join(dir,`i${i}.png`),Buffer.from(img.data[0].b64_json,'base64'));j.stage=`장면 ${i+1}/3 음성 및 자막`;const a=await c.audio.speech.create({model:'tts-1',voice:'nova',input:s.narration,response_format:'mp3'});await fs.writeFile(path.join(dir,`a${i}.mp3`),Buffer.from(await a.arrayBuffer()));const p=await run('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',`a${i}.mp3`],{cwd:dir});const dur=Number(p.stdout);if(!Number.isFinite(dur)||dur<=0)throw Error('Invalid audio duration');const lines=s.narration.match(/.{1,19}/gu)||[s.narration];const subs=lines.map((l,k)=>`${k+1}\n${stamp(dur*k/lines.length)} --> ${stamp(dur*(k+1)/lines.length)}\n${l}\n`).join('\n');await fs.writeFile(path.join(dir,`s${i}.srt`),subs);await run('ffmpeg',['-y','-loop','1','-i',`i${i}.png`,'-i',`a${i}.mp3`,'-vf',`scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,zoompan=z='min(zoom+0.0008,1.1)':d=1:s=720x1280:fps=24,subtitles=s${i}.srt:force_style='FontName=Noto Sans CJK KR,FontSize=18,Outline=2,Alignment=2,MarginV=100',format=yuv420p`,'-t',String(dur),'-c:v','libx264','-threads','2','-preset','ultrafast','-c:a','aac','-ar','44100','-ac','2',`v${i}.mp4`],{cwd:dir,timeout:180000,maxBuffer:4e6});}j.stage='최종 영상 합성';await fs.writeFile(path.join(dir,'concat.txt'),[0,1,2].map(i=>`file 'v${i}.mp4'`).join('\n'));await run('ffmpeg',['-y','-f','concat','-safe','0','-i','concat.txt','-c','copy','-movflags','+faststart','shorts.mp4'],{cwd:dir});j.result={title:d.title,description:(input.link?'이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.\n':'')+String(d.description||'')+'\nAI 생성 예시 이미지 및 AI 음성 사용.\n'+input.link,hashtags:d.hashtags,narration:d.scenes.map(s=>s.narration).join('\n'),videoUrl:`/outputs/${id}/shorts.mp4`};j.stage='완료';j.state='done';}catch(e){j.state='error';j.error=error(e);console.error('JOB_ERROR',id,j.stage,j.error);}finally{busy=false;}}
app.post('/api/create',(q,r)=>{if(busy)return r.status(409).json({error:'다른 영상 제작 중'});const product=String(q.body.product||'').trim().slice(0,100),style=String(q.body.style||'').slice(0,80),link=String(q.body.link||'').trim().slice(0,500);if(!product|| (link&&!/^https:\/\/(link\.coupang\.com|www\.coupang\.com)\//i.test(link)))return r.status(400).json({error:'상품명 또는 쿠팡 링크 확인'});const id=randomUUID();busy=true;jobs.set(id,{state:'running',stage:'준비'});r.status(202).json({id});void produce(id,{product,style,link});});
app.get('/api/jobs/:id',(q,r)=>{const j=jobs.get(q.params.id);return j?r.json(j):r.status(404).json({error:'작업 없음: 서버 재시작 가능'});});
app.listen(process.env.PORT||10000,'0.0.0.0');
